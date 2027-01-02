// Added for Mistwarden on 2026-12-14.
/**
 * A creature reduced to 0 hit points by a character the server can name as
 * the attacker: `token.damage` or `character.hp.update` with an
 * `attackerCharacterId` (an attack's damage, or damage by hand on the
 * attacker's turn), a zone that follows its caster (services/areaZones.ts) and
 * an effect's damage hook from its source (services/effectClock.ts).
 *
 * - The table is told as `creature.reducedToZero` (the GM and the attacker's
 *   owner, where they are sent the creature and drawn it): the sheet says an `attackNote` with `after: 'critOrKill'` once its
 *   attack killed, as after a critical hit (effects/attacks.ts attackNotes).
 * - The attacker's kill hooks act (utils/rules/effects/kill.ts): temporary hit
 *   points (Dark One's Blessing) taken unless the campaign's `effectClock` is
 *   `manual` (the Table preset), as a feature's turn hooks are
 *   (services/featureTurn.ts); said either way as `effect.hook`. The table
 *   rule `unseenKillFeatures` off (Rules tab), they act only where the
 *   attacker's owner is sent the creature's token whole and drawn it, so nothing tells them
 *   an unseen creature dropped.
 *
 * - So do the attacker's triggers on `zeroHp`, a spell's kill among them (services/moments.ts).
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
import { sheetReadRule, tokenNamesSentTo } from './sheetHp';
import { seenBy, nameKept } from './effects';
import { UNKNOWN_CREATURE } from '../utils/tokenDisplayName';
import { tableRulesOf } from '../utils/rules/tableRules';
import { playsSheet } from '../utils/standIns';
// A cycle (moments.ts reaches this file), used at call time only.
import { atMoment, holderOfCharacter, landing } from './moments';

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
  return !!found && (member.role === 'GM' || playsSheet(member.userId, { id: attackerCharacterId, userId: found.userId }));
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
      return role === 'GM' || (role !== 'SPECTATOR' && playsSheet(userId, attacker));
    });
    // A sheet that dropped is down on the map only for who may read its hit points (a bound token keeps none of its
    // own): the attacker's owner is told the kill only then (services/sheetHp.ts). A token's own drop shows as `down`
    // to whoever is sent it. The kill hooks below act either way: they are the attacker's own feature.
    const sheet = target.characterId ? await prisma.character.findFirst({ where: { id: target.characterId, campaignId }, select: { id: true, userId: true } }) : null;
    // A token without a sheet: told to a player only where they are sent that token whole and drawn it (seenBy `tokenIds`), so the
    // drop of a creature out of their sight never reaches them, nor that of one they are sent only masked as obscured:
    // the mask carries neither `down` nor its disposition (utils/tokenMask.ts), and "hostile" and the drop would.
    // Of one with a sheet the same read says whether the token keeps its name: then neither the sheet nor its name goes beside it.
    const players = told.map((s) => s as unknown as AuthenticatedFields).filter((r) => r.role !== 'GM' && !!r.userId);
    const seen = await seenBy(campaignId, players.map((r) => ({ userId: r.userId!, role: r.role ?? 'PLAYER' })));
    // The sheet's hit points by the same sight: this is a notice, not the page's copy of them.
    const rule = sheet ? await sheetReadRule(campaignId, [sheet], players, seen) : null;
    for (const s of told) {
      const reader = s as unknown as AuthenticatedFields;
      if (!sheet || !rule) {
        if (reader.role === 'GM' || (target.tokenId && seen.get(reader.userId ?? '')?.tokenIds.has(target.tokenId))) s.emit('creature.reducedToZero', event);
        continue;
      }
      if (!rule.hp(reader, sheet)) continue;
      if (reader.role === 'GM') { s.emit('creature.reducedToZero', event); continue; }
      const { targetCharacterId, targetTokenId, ...rest } = event;
      const theirs = seen.get(reader.userId ?? '');
      const kept = !!targetTokenId && nameKept(theirs, targetTokenId);
      // Its token keeps its name from them: the token alone, or, where they are not sent it, the sheet alone.
      if (kept && theirs!.tokenIds.has(targetTokenId)) { s.emit('creature.reducedToZero', { ...rest, targetName: UNKNOWN_CREATURE, targetTokenId }); continue; }
      const token = targetTokenId && !kept && theirs?.tokenIds.has(targetTokenId) ? { targetTokenId } : {};
      // A reader who reads the sheet whole knows its name. Any other is sent the name of the token they are sent, never the sheet's.
      s.emit('creature.reducedToZero', rule.whole(reader, sheet) ? { ...rest, ...token, targetCharacterId } : {
        ...rest, ...token, ...(rule.named(reader, sheet) && { targetCharacterId }),
        targetName: (await tokenNamesSentTo(campaignId, [reader], sheet.id, { withHp: true, sight: seen })).get(reader.userId ?? '') ?? UNKNOWN_CREATURE,
      });
    }
    if (attacker.gameSystem !== 'FIFTH_EDITION') return;
    const holder = await holderOfCharacter(campaignId, attackerCharacterId);
    const { spell, secret } = landing();
    // Of a target with a sheet its token stands for it: what a player is sent of it is what they may be told of the drop.
    const fell = target.tokenId ?? (target.characterId && (await holderOfCharacter(campaignId, target.characterId))?.token.id);
    if (holder) await atMoment(io, campaignId, holder, { on: 'zeroHp', ...(spell && { spell }) }, { secret, ...(fell && { creature: { tokenId: fell } }) });
    if (target.tokenId && !tableRulesOf((await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true } }))?.rules).unseenKillFeatures) {
      const role = (await prisma.campaignMembership.findFirst({ where: { campaignId, userId: attacker.userId }, select: { role: true } }))?.role;
      if (role !== 'GM' && !(await seenBy(campaignId, [{ userId: attacker.userId, role: role ?? 'PLAYER' }])).get(attacker.userId)?.tokenIds.has(target.tokenId)) return;
    }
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
