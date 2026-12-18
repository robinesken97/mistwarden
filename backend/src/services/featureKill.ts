// Added for Mistwarden on 2026-12-14.
/**
 * A creature reduced to 0 hit points by a character the server can name as
 * the attacker: `token.damage` or `character.hp.update` with an
 * `attackerCharacterId` (an attack's damage, or damage by hand on the
 * attacker's turn), a zone that follows its caster (services/areaZones.ts) and
 * an effect's damage hook from its source (services/effectClock.ts).
 *
 * - The table is told as `creature.reducedToZero` (the GM and the attacker's
 *   owner): the sheet says an `attackNote` with `after: 'critOrKill'` once its
 *   attack killed, as after a critical hit (effects/attacks.ts attackNotes).
 * - The attacker's kill hooks act (utils/rules/effects/kill.ts): temporary hit
 *   points (Dark One's Blessing) taken unless the campaign's `effectClock` is
 *   `manual` (the Table preset), as a feature's turn hooks are
 *   (services/featureTurn.ts); said either way as `effect.hook`.
 *
 * Never throws: the damage is already dealt.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { killTempHp } from '../utils/rules/effects/kill';
import { grantCharacterTemporaryHp } from '../websocket/handlers/characters';
import { bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import { clockWritesSheets } from './featureTurn';
import { sheetReadRule } from './sheetHp';
import { seenBy, sentTokenHp } from './effects';
import { tokenSentTo } from '../utils/tokenMask';
import { tokenDisplayName, UNKNOWN_CREATURE } from '../utils/tokenDisplayName';

/** The creature that dropped: its token or character, its name as the table sees it, and whether it was hostile. */
export interface KilledCreature { tokenId?: string; characterId?: string; name: string; hostile: boolean }

/** `creature.reducedToZero`, as the GM and the attacker's owner are sent it. */
export interface ReducedToZeroEvent { attackerCharacterId: string; targetTokenId?: string; targetCharacterId?: string; targetName: string; hostile: boolean }

/** Whether a change of hit points brought a creature that had some to 0. */
export const droppedToZero = (before: number | null | undefined, after: number): boolean => typeof before === 'number' && before > 0 && after <= 0;

/**
 * Whether `attackerCharacterId` may be named as the attacker by this member: a character of the campaign, and the
 * member's own unless they are the GM. A spectator names none.
 */
export async function mayNameAttacker(campaignId: string, member: { userId?: string; role?: string }, attackerCharacterId: string): Promise<boolean> {
  if (member.role === 'SPECTATOR') return false;
  const found = await prisma.character.findFirst({ where: { id: attackerCharacterId, campaignId }, select: { userId: true } });
  return !!found && (member.role === 'GM' || found.userId === member.userId);
}

/** The name of the token bound to this sheet that `reader` is sent with its hit points, as the map sends it them. */
async function tokenNameSentTo(campaignId: string, reader: AuthenticatedFields, characterId: string): Promise<string> {
  const seen = reader.userId ? (await seenBy(campaignId, [{ userId: reader.userId, role: reader.role ?? 'SPECTATOR' }])).get(reader.userId) : undefined;
  const id = seen && [...seen.tokenIds].find((t) => seen.raw.get(t)?.characterId === characterId && sentTokenHp(seen, t));
  const raw = seen && id ? seen.raw.get(id) : undefined;
  return raw && seen ? tokenDisplayName(tokenSentTo(raw, seen.controlled.has(raw.id), false, true)) : UNKNOWN_CREATURE;
}

/** `attacker` reduced `target` to 0 hit points: the table is told and the attacker's kill hooks act. */
export async function onReducedToZero(io: Server, campaignId: string, attackerCharacterId: string, target: KilledCreature): Promise<void> {
  await bestEffort('features.kill', async () => {
    const attacker = await prisma.character.findFirst({ where: { id: attackerCharacterId, campaignId } });
    if (!attacker) return;
    const event: ReducedToZeroEvent = {
      attackerCharacterId, targetName: target.name, hostile: target.hostile,
      ...(target.tokenId && { targetTokenId: target.tokenId }), ...(target.characterId && { targetCharacterId: target.characterId }),
    };
    const sockets = stillInCampaign(await campaignSockets(io, campaignId), campaignId);
    const told = sockets.filter((s) => {
      const { role, userId } = s as unknown as AuthenticatedFields;
      return role === 'GM' || (role !== 'SPECTATOR' && userId === attacker.userId);
    });
    // A sheet that dropped is down on the map only for who may read its hit points (a bound token keeps none of its
    // own): the attacker's owner is told the kill only then (services/sheetHp.ts). A token's own drop shows as `down`
    // to whoever is sent it. The kill hooks below act either way: they are the attacker's own feature.
    const sheet = target.characterId ? await prisma.character.findFirst({ where: { id: target.characterId, campaignId }, select: { id: true, userId: true } }) : null;
    const rule = sheet ? await sheetReadRule(campaignId, [sheet], told.map((s) => s as unknown as AuthenticatedFields)) : null;
    for (const s of told) {
      const reader = s as unknown as AuthenticatedFields;
      if (!sheet || !rule) { s.emit('creature.reducedToZero', event); continue; }
      if (!rule.hp(reader, sheet)) continue;
      // A reader who reads the sheet whole knows its name. Any other is sent the name of the token they are sent, never the sheet's.
      s.emit('creature.reducedToZero', rule.whole(reader, sheet) ? event : { ...event, targetName: await tokenNameSentTo(campaignId, reader, sheet.id) });
    }
    if (attacker.gameSystem !== 'FIFTH_EDITION') return;
    const grants = killTempHp(sheetAsRead(attacker.gameSystem, attacker.data), { hostile: target.hostile });
    if (!grants.length) return;
    const auto = await clockWritesSheets(campaignId);
    for (const { name, amount } of grants) {
      const done = auto ? await grantCharacterTemporaryHp(io, campaignId, attackerCharacterId, amount) : null;
      const text = !done
        ? `gains ${amount} temporary hit points (apply it by hand)`
        : done.kept ? `would give ${amount} temporary hit points, ${done.temp} kept` : `gains ${amount} temporary hit points`;
      const payload = { effect: name, text: `${name}: ${text}`, characterId: attackerCharacterId };
      for (const s of told) s.emit('effect.hook', payload);
    }
  });
}
