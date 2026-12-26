// Added for Mistwarden on 2026-12-25.
/**
 * Companions whose numbers grow with their owner (utils/companionGrowth.ts): a token's stat block with a `growth` is written
 * with the owner's numbers as the token is placed or the GM changes its stat block, controller or summoner, and again whenever
 * the owner's sheet has changed them (a level gained).
 *
 * The owner is the character `growth.owner` names, else the one that summoned the creature, else the only character in the
 * campaign of the player who controls the token. One that is not in the campaign (any more) is passed over. With none of
 * these the stat block keeps the numbers it has, and one the GM edits then has the printed ones.
 *
 * A player is sent the map or the order again only where their own copy changed (websocket/changedOnly.ts): a companion they
 * are not sent grows without a sign of it.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { grownHitPoints, grownStatBlock, growthOf } from '../utils/companionGrowth';
import { withMapsLocked } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { ChangedOnly } from '../websocket/changedOnly';
import { getState as getCombatState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { inBackground } from '../utils/backgroundWork';
import { bestEffort, getSocketInstance, onCharacterUpdated } from '../websocket/utils';
import { sendMapNow } from './creatureCombat';
import { resendInitiativeState } from './initiative';

type Db = Pick<Prisma.TransactionClient, 'character'>;
type Owner = { id: string; sheet: unknown };

/** The character a companion's numbers are read off, or null: the first of the three ways that finds one. */
async function ownerOf(db: Db, campaignId: string, token: Token): Promise<Owner | null> {
  const ways: Prisma.CharacterWhereInput[] = [
    ...[growthOf(token.statBlock)?.owner, token.summon?.casterCharacterId].flatMap((id) => (id ? [{ id }] : [])),
    ...(token.controlledBy ? [{ userId: token.controlledBy }] : []),
  ];
  for (const way of ways) {
    const found = await db.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION', ...way }, select: { id: true, gameSystem: true, data: true }, take: 2 });
    if (found.length === 1) return { id: found[0].id, sheet: sheetAsRead(found[0].gameSystem, found[0].data) };
  }
  // Two characters of one player: which of them it follows is the GM's to name.
  return null;
}

/**
 * The token with its owner's numbers in its stat block, its hit points with a changed maximum; the same token where nothing
 * changes. `before`: the stat block the token had, where it is saved with another (an editor saves the printed numbers).
 */
export async function grownToken<T extends Token>(db: Db, campaignId: string, token: T, before: unknown = token.statBlock): Promise<T> {
  // In a spell's form the stat block is another creature's (services/transform.ts turnToken).
  if (token.characterId || token.turned || !growthOf(token.statBlock)) return token;
  const owner = await ownerOf(db, campaignId, token);
  const statBlock = owner ? grownStatBlock(token.statBlock, owner.sheet) : token.statBlock;
  if (statBlock === token.statBlock) return token;
  const max = (statBlock as { hpMax?: unknown }).hpMax;
  // A maximum the GM set by hand on the token stands until the stat block's own changes.
  const newMax = typeof max === 'number' && max !== (before as { hpMax?: unknown } | null)?.hpMax ? max : null;
  return { ...token, statBlock, ...(newMax !== null && token.hp && { hp: grownHitPoints(token.hp, newMax) }) };
}

/** A character's sheet changed: the companions that grow with it, on every map of the campaign. */
export async function companionsAfterCharacter(campaignId: string, characterId: string): Promise<void> {
  await bestEffort('companions.grow', async () => {
    // Any stat block with a growth: the empty object is held by each.
    const maps = await prisma.map.findMany({ where: { campaignId, tokens: { array_contains: [{ statBlock: { growth: {} } }] } }, select: { id: true, tokens: true } });
    for (const { id, tokens } of maps) {
      const grows = async (t: Token, db: Db) => (growthOf(t.statBlock) && (await ownerOf(db, campaignId, t))?.id === characterId ? grownToken(db, campaignId, t) : t);
      const now = readTokens(tokens);
      const due = (await Promise.all(now.map(async (t) => (await grows(t, prisma)) !== t))).some(Boolean);
      if (!due) continue;
      const io = getSocketInstance();
      const changed = new ChangedOnly();
      const send = async () => {
        await sendMapNow(io, campaignId, id, 'everyone', changed);
        if (getCombatState(campaignId).active) await resendInitiativeState(io, campaignId, changed);
      };
      await changed.prime(send);
      await withMapsLocked([id], async (tx) => {
        const fresh = await tx.map.findFirst({ where: { id, campaignId }, select: { tokens: true } });
        const next: Token[] = [];
        for (const t of readTokens(fresh?.tokens ?? null)) next.push(await grows(t, tx));
        if (fresh) await tx.map.update({ where: { id }, data: { tokens: toJson(next) } });
      });
      await send();
    }
  });
}

let unhook: (() => void) | null = null;

/** Follow every sheet that is sent (services/summons.ts listens the same way), once per process. */
export function registerCompanionHooks(): void {
  if (unhook) return;
  unhook = onCharacterUpdated((event) => {
    if (event.gameSystem === 'FIFTH_EDITION') inBackground('companions', async () => { await companionsAfterCharacter(event.campaignId, event.characterId); });
  });
}
