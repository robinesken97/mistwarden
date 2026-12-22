// Added for Mistwarden on 2026-12-14.
// ============================================
// Typed damage by hand: token.damage, and the weapon a hit names.
//
// A creature without a sheet (an NPC token) keeps its hit points on the
// token. The GM's damage to it goes through here with its types, so its stat
// block's defenses and the table's effects on it act (effects/res.ts), as a
// character's do through character.hp.update.
// ============================================

import { Server } from 'socket.io';
import type { Prisma } from '@prisma/client';
import { AuthenticatedSocket } from '../auth';
import { prisma } from '../../config/database';
import logger from '../../utils/logger';
import { readTokens, toJson } from '../../utils/prisma-json';
import { withMapsLocked } from '../../utils/mapTokens';
import { heldEffectsOn } from '../../utils/sheetConditions';
import { applyHitPointChange } from '../../utils/rules/hitPoints';
import { storedCreatureState, withDamageTaken } from '../../utils/creatureState';
import { defendedNpcHit } from '../../utils/rules/effects/evaluate';
import { defenseLines, type HitTraits, type PartDefense } from '../../utils/rules/effects/res';
import { itemHit } from '../../utils/rules/effects/attacks';
import type { DamageType } from '../../utils/rules/effects/model';
import { campaignItem, type ItemReader } from '../../services/itemLinks';
import { campaignEffectsMode, seenBy, sentTokenHp } from '../../services/effects';
import { controlSavesOnDamage } from '../../services/effectControl';
import { droppedToZero, mayNameAttacker, onReducedToZero } from '../../services/featureKill';
import { tokenPublicName } from '../../utils/tokenDisplayName';
import { TokenDamageSchema } from '../../validators/effects';
import { ackFrom, refuseRequest } from '../ack';
import { broadcastMapData, withinCeiling } from '../shared';
import { campaignSockets, stillInCampaign } from '../utils';
import { sendInitiativeState } from './initiative';
import { getState as getCombatState } from '../initiativeState';
import type { AuthenticatedFields } from '../auth';

/** A hit's weapon from the Item Library, as `reader` may see it in the campaign: its damage type and traits. Null for an item not there for them. */
export async function hitByItem(campaignId: string, reader: ItemReader, itemId: string): Promise<{ type: DamageType | null; traits: HitTraits; name: string } | null> {
  const item = await campaignItem(campaignId, reader, itemId);
  return item ? { ...itemHit(item), name: item.name } : null;
}

/** What a typed hit is made with: the item's traits, and any the sender sets on top. */
export const withTraits = (item: HitTraits | undefined, sent: { magical?: boolean; silvered?: boolean; adamantine?: boolean }): HitTraits => ({
  magical: item?.magical === true || sent.magical === true,
  silvered: item?.silvered === true || sent.silvered === true,
  adamantine: item?.adamantine === true || sent.adamantine === true,
});

/** What a hit on a token met: each typed part after the defenses, their result lines, and the stat block text the rules could not read. */
export interface TokenDefense { parts: PartDefense[]; lines: string[]; unread: string[] }

/**
 * `token.damaged`: who is told of a hit on a token. The GM, whole. A player
 * or spectator only where the map sends them the token, with the damage
 * taken; its defenses (`defense`) only where the campaign's
 * `playersSeeDefenses` is on and no DM-only effect is among their sources.
 * Where the token's hit points are kept back from them (sentTokenHp, the
 * token rule a sheet's hit points follow too: services/sheetHp.ts), the
 * amount would give a resistance away, so they are told nothing
 * unless they may see the defenses.
 */
async function sendTokenDamaged(io: Server, campaignId: string, payload: { tokenId: string; mapId: string; amount: number; applied: boolean }, defense: TokenDefense, secret: boolean): Promise<void> {
  const sockets = stillInCampaign(await campaignSockets(io, campaignId), campaignId);
  const others = sockets.filter((s) => (s as unknown as AuthenticatedFields).role !== 'GM');
  const open = !secret && (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { playersSeeDefenses: true } }))?.playersSeeDefenses === true;
  const members = new Map(others.map((s) => (s as unknown as AuthenticatedFields)).flatMap(({ userId, role }) => (userId ? [[userId, { userId, role: role ?? 'PLAYER' }] as const] : [])));
  const seen = await seenBy(campaignId, [...members.values()]);
  // The stat block text the rules could not read is the GM's note alone.
  const told = { parts: defense.parts, lines: defense.lines };
  for (const s of sockets) {
    const { userId, role } = s as unknown as AuthenticatedFields;
    if (role === 'GM') s.emit('token.damaged', { ...payload, defense });
    else if (userId && seen.get(userId)?.tokenIds.has(payload.tokenId)) {
      if (!open && !sentTokenHp(seen.get(userId), payload.tokenId)) continue;
      s.emit('token.damaged', { ...payload, ...(open && told.lines.length > 0 && { defense: told }) });
    }
  }
}

export interface TokenDamageOutcome { hp: { current: number; max: number; temp: number }; amount: number; applied: boolean; defense: TokenDefense }

/**
 * A typed hit on a token without a sheet, as `token.damage` deals it: its
 * stat block's defenses and the table's effects on it act unless the campaign
 * keeps effects by hand (`applied: false`); temporary hit points go first.
 * The table is told (`token.damaged`) and sent the map and order again. Also
 * the damage of a zone in `auto` (services/areaZones.ts).
 */
export async function damageToken(
  io: Server,
  campaignId: string,
  /** `attackerCharacterId`: the character whose hit it is, checked by the caller; a kill is theirs (services/featureKill.ts). */
  hit: { mapId: string; tokenId: string; parts: Array<{ amount: number; type: DamageType | null }>; traits: HitTraits; attackerCharacterId?: string | null },
  /** Called with the outcome once it is stored, before the table is told: a sender's answer comes first. */
  answer?: (outcome: TokenDamageOutcome) => void,
  /** Run last in the transaction that writes the hit: a throw takes it back (services/combatEvents.ts landed). */
  within?: (tx: Prisma.TransactionClient, amount: number) => Promise<void>,
): Promise<{ error: string } | TokenDamageOutcome> {
  const { mapId, tokenId, parts, traits } = hit;
  const acts = (await campaignEffectsMode(campaignId)) !== 'manual';
  const written = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
    if (!map) return { error: 'Map not found' } as const;
    const tokens = readTokens(map.tokens);
    const index = tokens.findIndex((t) => t.id === tokenId);
    if (index === -1) return { error: 'Token not found on this map' } as const;
    const token = tokens[index];
    if (token.characterId) return { error: 'A character\'s hit points are its sheet\'s: use character.hp.update' } as const;
    const hp = token.hp;
    if (!hp) return { error: 'That token keeps no hit points' } as const;
    const held = await heldEffectsOn(tx, campaignId, { tokenId });
    const hitBy = defendedNpcHit(token.statBlock, held.map((h) => h.effect), parts, traits);
    const sent = parts.reduce((sum, p) => sum + p.amount, 0);
    const amount = acts ? hitBy.amount : sent;
    const next = applyHitPointChange(hp, -amount);
    // The types it took, for a trait that stops on them (Regeneration; services/creatureCombat.ts).
    const takenTypes = token.statBlock ? hitBy.parts.flatMap((p) => (p.type && (acts ? p.amount : p.from) > 0 ? [p.type] : [])) : [];
    tokens[index] = { ...token, hp: next, ...(takenTypes.length && { creatureState: storedCreatureState(withDamageTaken(token.creatureState, takenTypes)) }) };
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    // A DM-only effect among the sources is never told to the table.
    const hidden = new Set(held.filter((h) => h.hidden).map((h) => h.effect.source.name));
    const secret = hitBy.parts.some((p) => [...p.sources, ...(p.bypassed?.sources ?? [])].some((name) => hidden.has(name)));
    const killed = droppedToZero(hp.current, next.current) ? { name: tokenPublicName(token), hostile: token.disposition === 'hostile' } : null;
    await within?.(tx, amount);
    return { hp: next, amount, token, defense: { parts: hitBy.parts, lines: defenseLines(hitBy.parts), unread: hitBy.unread }, secret, killed };
  });
  if ('error' in written) return { error: written.error as string };
  const outcome: TokenDamageOutcome = { hp: written.hp, amount: written.amount, applied: acts, defense: written.defense };
  answer?.(outcome);
  await sendTokenDamaged(io, campaignId, { tokenId, mapId, amount: written.amount, applied: acts }, written.defense, written.secret);
  // The map on screen and the initiative order carry the token's hit points as each member may see them.
  const current = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  if (current?.currentMapId === mapId) {
    const map = await prisma.map.findUnique({ where: { id: mapId } });
    if (map) await broadcastMapData(io, campaignId, map);
  }
  if (getCombatState(campaignId).combatants.some((c) => c.tokenId === tokenId)) await sendInitiativeState(io, campaignId);
  // Damage owes the save of an effect whose control ends on it (services/effectControl.ts).
  if (written.amount > 0) await controlSavesOnDamage(campaignId, { tokenId }, io);
  if (written.killed && hit.attackerCharacterId) await onReducedToZero(io, campaignId, hit.attackerCharacterId, { tokenId, ...written.killed });
  return outcome;
}

/**
 * Hit points back to a token without a sheet, as a turn hook's heal gives
 * them (services/effectClock.ts runHook: Regeneration, the Regenerate spell
 * on a creature) or a healing cast (services/combatEvents.ts), `gained` what it got: never above its maximum, under the map's lock. The table is
 * sent the map and order again, as after damage. Null where the token is on
 * no map of the campaign, is a character's, or keeps no hit points.
 */
export async function healToken(io: Server, campaignId: string, tokenId: string, amount: number, /** As damageToken's. */ within?: (tx: Prisma.TransactionClient, gained: number) => Promise<void>): Promise<{ hp: { current: number; max: number; temp: number }; gained: number; mapId: string } | null> {
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
  const mapId = maps.find((m) => readTokens(m.tokens).some((t) => t.id === tokenId))?.id;
  if (!mapId) return null;
  const healed = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
    const tokens = readTokens(map?.tokens ?? null);
    const index = tokens.findIndex((t) => t.id === tokenId);
    const token = tokens[index];
    if (!map || index === -1 || token.characterId || !token.hp) return null;
    const hp = applyHitPointChange(token.hp, Math.max(0, amount));
    tokens[index] = { ...token, hp };
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    const gained = Math.max(0, hp.current - token.hp.current);
    await within?.(tx, gained);
    return { hp, gained };
  });
  if (!healed) return null;
  const current = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  if (current?.currentMapId === mapId) {
    const map = await prisma.map.findUnique({ where: { id: mapId } });
    if (map) await broadcastMapData(io, campaignId, map);
  }
  if (getCombatState(campaignId).combatants.some((c) => c.tokenId === tokenId)) await sendInitiativeState(io, campaignId);
  return { ...healed, mapId };
}

export function registerDamageHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * TOKEN.DAMAGE — the GM deals typed damage to a token without a sheet.
   * Takes `{ mapId, tokenId, parts: [{ amount, type? }], itemId?, magical?, silvered?, adamantine?, attackerCharacterId? }`:
   * one hit, one part per damage type (a weapon and its riders). `itemId` is
   * the weapon from the Item Library: it gives a part without a type the
   * weapon's, and its magic, silvering and adamantine. The token's stat block
   * defenses and the table's effects on it change the damage, unless the
   * campaign keeps effects by hand (`applied: false`: said only). Damage
   * takes temporary hit points first. `attackerCharacterId` names the
   * character whose hit it is: a kill is told and its kill hooks act.
   * Answered `{ ok: true, hp, amount, applied, defense }` or `{ ok: false, error }`;
   * the table is told as `token.damaged` (sendTokenDamaged) and sent the map again.
   */
  socket.on('token.damage', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'token.damage', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can change a creature\'s hit points'); return; }
      const parsed = TokenDamageSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That is not damage to apply');
      const campaignId = socket.campaignId;
      const { mapId, tokenId, itemId, attackerCharacterId } = parsed.data;
      if (attackerCharacterId && !(await mayNameAttacker(campaignId, socket, attackerCharacterId))) return refuse('Attacker not found');

      const item = itemId ? await hitByItem(campaignId, { userId: socket.userId!, isGm: true }, itemId) : null;
      if (itemId && !item) return refuse('Item not found');
      const traits = withTraits(item?.traits, parsed.data);
      const parts = parsed.data.parts.map((p) => ({ amount: p.amount, type: p.type ?? item?.type ?? null }));
      const outcome = await damageToken(io, campaignId, { mapId, tokenId, parts, traits, attackerCharacterId }, (done) => ack?.({ ok: true, ...done }));
      if ('error' in outcome) return refuse(outcome.error);
    } catch (error) {
      logger.error('token.damage failed', { err: error });
      refuse('Failed to apply the damage');
    }
  });
}
