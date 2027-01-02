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
 * What the features of a character give the creatures it summoned, or that are bound to it by `growth.owner` or grow with it
 * (rules/effects/summonBuff.ts), is written the same way and lasts as long as the creature, also once its control has ended.
 *
 * A player is sent the map or the order again only where their own copy changed (websocket/changedOnly.ts): a companion they
 * are not sent grows without a sign of it.
 */

import { healingBar } from '../utils/rules/creatureTraits';
import { isDeepStrictEqual } from 'util';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { bondOf, grownStatBlock, growthOf, hitPointsAfter, hitPointsWithout, withoutBoons } from '../utils/companionGrowth';
import { printedStatBlock } from '../utils/companionPrinted';
import { boonWords, boonsOn, creatureBoons, type CreatureBoon } from '../utils/rules/effects/summonBuff';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { withMapsLocked } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { ChangedOnly } from '../websocket/changedOnly';
import { getState as getCombatState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { inBackground } from '../utils/backgroundWork';
import { bestEffort, getSocketInstance, onCharacterUpdated } from '../websocket/utils';
import { sendMapNow } from './creatureCombat';
import { campaignEffectsMode } from './effects';
import { remindOfBoons } from './eventPrompts';
import { resendInitiativeState } from './initiative';

type Db = Pick<Prisma.TransactionClient, 'character' | 'campaign'>;
type Owner = { id: string; sheet: unknown };

/** The character a stat block names as the one it is bound to. */
const boundTo = (statBlock: unknown): string | undefined => (statBlock as { growth?: { owner?: string } } | null | undefined)?.growth?.owner;
/** Whether a character may change this token's numbers: it has a stat block to write them in, and grows with one, is bound to one or was summoned by one, or was given something before. */
const follows = (t: Token): boolean => !t.characterId && !t.turned && !!t.statBlock && (!!growthOf(t.statBlock) || !!boundTo(t.statBlock) || !!t.summon || boonsOn(t.statBlock).length > 0);

/** The character a companion's numbers are read off, or null: the first of the three ways that finds one. Who controls it counts only for one that grows. */
export async function ownerOf(db: Db, campaignId: string, token: Token): Promise<Owner | null> {
  const ways: Prisma.CharacterWhereInput[] = [
    ...[boundTo(token.statBlock), token.summon?.casterCharacterId].flatMap((id) => (id ? [{ id }] : [])),
    ...(token.controlledBy && (growthOf(token.statBlock) || bondOf(token.statBlock)) ? [{ userId: token.controlledBy }] : []),
  ];
  for (const way of ways) {
    const found = await db.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION', ...way }, select: { id: true, gameSystem: true, data: true }, take: 2 });
    if (found.length === 1) return { id: found[0].id, sheet: sheetAsRead(found[0].gameSystem, found[0].data) };
  }
  // Two characters of one player: which of them it follows is the GM's to name.
  return null;
}

const boonsFor = (token: Token, owner: Owner): CreatureBoon[] => creatureBoons(owner.sheet, printedStatBlock(token.statBlock), token.summon?.spell ?? null);

/**
 * The token with its owner's numbers in its stat block and what the owner's features give it, its hit points with a changed maximum;
 * the same token where nothing changes. `before`: the stat block the token had, where it is saved with another (an editor saves the
 * printed numbers). `arrives`: it is placed, marked as summoned or switched on now, which is when temporary hit points are given.
 *
 * The features count as `token.boons` says, where it says nothing by the campaign's `effects` automation: `auto` switches them on,
 * `suggest` asks (askBoons), `manual` leaves them to the GM.
 */
export async function grownToken<T extends Token>(db: Db, campaignId: string, token: T, before: unknown = token.statBlock, arrives = false): Promise<T> {
  // In a spell's form the stat block is another creature's (services/transform.ts turnToken).
  const owner = follows(token) ? await ownerOf(db, campaignId, token) : null;
  if (!owner) {
    // Nobody's: what grew stays as it is, unless the GM edits it; what a summoner gave goes, of a stat block just edited or taken off too.
    if (boonsOn(token.statBlock).length > 0) return withoutBoons(token) as T;
    return token.hp && boonsOn(before).length > 0 ? { ...token, hp: hitPointsWithout(token.hp, before) } : token;
  }
  const offered = token.boons === 'off' ? [] : boonsFor(token, owner);
  const on = offered.length > 0 && (token.boons === 'on' || (await campaignEffectsMode(campaignId, db)) === 'auto');
  const boons = on ? offered : [];
  const statBlock = grownStatBlock(token.statBlock, owner.sheet, boons) as Token['statBlock'];
  const given = arrives ? Math.max(0, ...boons.map((b) => b.tempHp ?? 0)) : 0;
  const hp = token.hp && hitPointsAfter(token.hp, before, statBlock);
  const more = hp && given > (hp.temp ?? 0) && !healingBar(token.statBlock, token.name ?? '', true)?.sure ? { ...hp, temp: given } : hp;
  const stays = statBlock === token.statBlock && more === token.hp && (!on || token.boons === 'on');
  return stays ? token : { ...token, statBlock, ...(more && { hp: more }), ...(on && { boons: 'on' as const }) };
}

// ── Asked, and switched by hand ──

/** Creatures have just arrived (or were marked as summoned): where effects are suggested, one card to the GMs for those a feature would change. */
export async function askBoons(campaignId: string, mapId: string, tokens: readonly Token[]): Promise<void> {
  await bestEffort('companions.ask', async () => {
    const open = tokens.filter((t) => !t.boons && follows(t));
    if (open.length === 0 || (await campaignEffectsMode(campaignId)) !== 'suggest') return;
    const asked: Array<{ token: Token; boons: CreatureBoon[] }> = [];
    for (const token of open) {
      const owner = await ownerOf(prisma, campaignId, token);
      const boons = owner ? boonsFor(token, owner) : [];
      if (boons.length > 0) asked.push({ token, boons });
    }
    if (asked.length === 0) return;
    const [{ token, boons }] = asked;
    const same = asked.every((a) => isDeepStrictEqual(a.boons, boons));
    await remindOfBoons(getSocketInstance(), campaignId, {
      labels: [...new Set(asked.flatMap((a) => a.boons.map((b) => b.name)))],
      who: asked.length === 1 ? { name: tokenDisplayName(token), tokenId: token.id, mapId } : { name: `${asked.length} creatures`, mapId },
      ...(same && { note: boons.map(boonWords).join('. ') }),
      boons: { mapId, tokenIds: asked.map((a) => a.token.id) },
    });
  });
}

/** The GM's yes to such a card: the creatures of it that still stand have what their summoner gives them. */
export async function giveBoons(campaignId: string, { mapId, tokenIds }: { mapId: string; tokenIds: readonly string[] }): Promise<void> {
  await changeTokens(campaignId, mapId, async (t, db) => (tokenIds.includes(t.id) ? grownToken(db, campaignId, { ...t, boons: 'on' }, t.statBlock, true) : t));
}

/** Change a map's tokens as `change` says, under its lock, and send each member what changed of their own copy; nothing where none does. */
async function changeTokens(campaignId: string, mapId: string, change: (token: Token, db: Db) => Promise<Token>): Promise<void> {
  const io = getSocketInstance();
  const changed = new ChangedOnly();
  const send = async () => {
    await sendMapNow(io, campaignId, mapId, 'everyone', changed);
    if (getCombatState(campaignId).active) await resendInitiativeState(io, campaignId, changed);
  };
  await changed.prime(send);
  await withMapsLocked([mapId], async (tx) => {
    const fresh = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
    const next: Token[] = [];
    for (const t of readTokens(fresh?.tokens ?? null)) next.push(await change(t, tx));
    if (fresh) await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(next) } });
  });
  await send();
}

/** A character's sheet changed: the companions that grow with it and the creatures it summoned, on every map of the campaign. */
export async function companionsAfterCharacter(campaignId: string, characterId: string): Promise<void> {
  await bestEffort('companions.grow', async () => {
    // Any stat block with a growth: the empty object is held by each.
    const maps = await prisma.map.findMany({
      where: { campaignId, OR: [{ tokens: { array_contains: [{ statBlock: { growth: {} } }] } }, { tokens: { array_contains: [{ summon: { casterCharacterId: characterId } }] } }] }, select: { id: true, tokens: true },
    });
    for (const { id, tokens } of maps) {
      const grows = async (t: Token, db: Db) => (follows(t) && (await ownerOf(db, campaignId, t))?.id === characterId ? grownToken(db, campaignId, t) : t);
      const due = (await Promise.all(readTokens(tokens).map(async (t) => (await grows(t, prisma)) !== t))).some(Boolean);
      if (due) await changeTokens(campaignId, id, grows);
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
