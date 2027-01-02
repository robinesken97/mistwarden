// Added for Mistwarden on 2026-12-14.
// ============================================
// Typed damage by hand: token.damage, and the weapon a hit names.
//
// A creature without a sheet (an NPC token) keeps its hit points on the
// token. The GM's damage to it goes through here with its types, so its stat
// block's defenses and the table's effects on it act (effects/res.ts), as a
// character's do through character.hp.update.
// ============================================

import { noteHitPoints } from '../../services/appliedChanges';
import { Server } from 'socket.io';
import type { Prisma } from '@prisma/client';
import { undoableEvent, type About } from '../../services/tableUndo';
import { AuthenticatedSocket } from '../auth';
import { prisma } from '../../config/database';
import logger from '../../utils/logger';
import { readTokens, toJson } from '../../utils/prisma-json';
import { withMapsLocked } from '../../utils/mapTokens';
import { heldEffectsOn, type HeldEffect } from '../../utils/sheetConditions';
import { applyHitPointChange } from '../../utils/rules/hitPoints';
import { formOfToken, readCreatureState, storedCreatureState, withDailyUse, withDamageTaken, withSaveOwed, withSpent, type CreatureCombatState } from '../../utils/creatureState';
import { formDefenses } from '../../utils/creatureForms';
import { afterFogEdited } from '../../services/fogChange';
import { FOG_SELECT } from '../../services/fogCover';
import { defendedNpcHit, type SourcedModifier } from '../../utils/rules/effects/evaluate';
import { defenseLines, type HitTraits, type PartDefense } from '../../utils/rules/effects/res';
import { itemHit } from '../../utils/rules/effects/attacks';
import { objectHit, objectOf } from '../../utils/rules/worldRules';
import { dailyEntries, rechargeEntries } from '../../utils/creatureActions';
import { fortitudeDc, healingBar, relentlessFor } from '../../utils/rules/creatureTraits';
import type { DamageType } from '../../utils/rules/effects/model';
import { campaignItem, type ItemReader } from '../../services/itemLinks';
import { campaignEffectsMode, seenBy, sentTokenHp } from '../../services/effects';
import { secretSources, type EndedRow } from '../../services/effectConditions';
import { afterWards, readWards, writeWards } from '../../services/pointWards';
import { settleIncapacitated } from '../../services/bindingConditions';
import { controlSavesOnDamage } from '../../services/effectControl';
import { promptTokenHit } from '../../services/eventPrompts';
import { creatureFormBroken } from '../../services/transform';
// A cycle (effectClock.ts heals through healToken), used at call time only.
import { rollRowSave, tell, type HookRow } from '../../services/effectClock';
// The same cycle.
import { throughForm } from '../../services/effectSize';
import { creatureAtZero, creatureBroken, formEndedAtZero, sendCreatureState } from '../../services/creatureCombat';
import { creatureHurt } from '../../services/creatureConcentration';
import { stirred } from '../../services/idleTurn';
import { droppedToZero, mayNameAttacker, onReducedToZero } from '../../services/featureKill';
// A cycle (it deals damage through this file), used at call time only.
import { characterModifiers, hindersConcentration } from '../../services/hitFollowUps';
import { onTraitDeath } from '../../services/monsterTraits';
import { afterDeath } from '../../services/moments';
import { tokenPublicName } from '../../utils/tokenDisplayName';
import { TokenDamageSchema } from '../../validators/effects';
import { ackFrom, refuseRequest } from '../ack';
import { broadcastMapData, withinCeiling, type Token } from '../shared';
import { bestEffort, campaignSockets, stillInCampaign } from '../utils';
import { sendInitiativeState } from './initiative';
import { getState as getCombatState } from '../initiativeState';
import type { AuthenticatedFields } from '../auth';
import type { ChangedOnly } from '../changedOnly';
import { SHARE_DEALT, claimShare, syncZones } from '../../services/areaZones';
import { immersedAgainst } from '../../services/immersion';

/** A hit's weapon from the Item Library, as `reader` may see it in the campaign: its damage type and traits. Null for an item not there for them. */
export async function hitByItem(campaignId: string, reader: ItemReader, itemId: string): Promise<{ type: DamageType | null; traits: HitTraits; name: string } | null> {
  const item = await campaignItem(campaignId, reader, itemId);
  return item ? { ...itemHit(item), name: item.name } : null;
}

/** What a typed hit is made with: the item's traits, and any the sender sets on top. */
export const withTraits = (item: HitTraits | undefined, sent: { magical?: boolean; silvered?: boolean; adamantine?: boolean; attack?: boolean; spell?: boolean; trap?: boolean }): HitTraits => ({
  magical: item?.magical === true || sent.magical === true,
  silvered: item?.silvered === true || sent.silvered === true,
  adamantine: item?.adamantine === true || sent.adamantine === true,
  ...(sent.attack === false && { attack: false }),
  ...(sent.spell === true && { spell: true }),
  ...(sent.trap === true && { trap: true }),
});

/** What a hit on a token met: each typed part after the defenses, their result lines, and the stat block text the rules could not read. */
export interface TokenDefense { parts: PartDefense[]; lines: string[]; unread: string[] }

/**
 * `token.damaged`: who is told of a hit on a token. The GM, whole. A player
 * or spectator only where the map sends them the token and draws it (effects.ts seenBy), with the damage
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

const UNDEAD_FORTITUDE = 'Undead Fortitude';
/** A row for the trait's save and notice: hidden, so both are the GMs' alone, a controlling player never told the trait. */
const fortitudeRow = (tokenId: string): HookRow => ({ id: `statblock:${tokenId}:${UNDEAD_FORTITUDE}`, targetTokenId: tokenId, targetCharacterId: null, sourceCharacterId: null, sourceTokenId: null, hidden: true });

/** The Constitution save of Undead Fortitude, a secret roll of the GM's; no total and no result where it could not be rolled. */
async function rollFortitude(io: Server, campaignId: string, tokenId: string, dc: number): Promise<{ total: number | null; passed: boolean | null }> {
  try {
    const saved = await rollRowSave(io, campaignId, fortitudeRow(tokenId), 'con', UNDEAD_FORTITUDE, dc);
    return { total: saved?.total ?? null, passed: saved?.passed ?? null };
  } catch (err) {
    // The damage goes on all the same.
    logger.warn('undead fortitude not rolled', { err, campaignId, tokenId });
    return { total: null, passed: null };
  }
}

/** What the GMs are told of that save: owed (not rolled, or by hand), failed, or passed and who sets the 1 hit point. */
async function tellFortitude(io: Server, campaignId: string, tokenId: string, dc: number, saved: Awaited<ReturnType<typeof rollFortitude>> | null, kept: boolean): Promise<void> {
  const text = saved?.passed == null
    ? `make a Constitution saving throw, DC ${dc}. A success leaves it at 1 hit point.${saved ? ' (roll it by hand)' : ''}`
    : `Constitution saving throw, DC ${dc}: ${saved.total ?? (saved.passed ? 'succeeds' : 'fails')}, ${!saved.passed ? 'a failure.' : kept ? 'a success. It stays at 1 hit point.' : 'a success: set it to 1 hit point.'}`;
  await tell(io, campaignId, fortitudeRow(tokenId), { name: UNDEAD_FORTITUDE, source: { kind: 'feature', name: UNDEAD_FORTITUDE }, modifiers: [] }, `${UNDEAD_FORTITUDE}: ${text}`, null);
}

/**
 * Its trait that would keep it at 1 hit point after this much damage (creatureTraits.ts relentlessFor), not used up: `spend` counts its
 * use, and is missing where name and text give no limit that can be read, or a condition: then it is only said to the GM.
 */
function relentlessOf(token: Token, damage: number): { name: string; spend?: (stored: unknown) => CreatureCombatState } | null {
  const trait = relentlessFor(token.statBlock, token.name ?? '', damage);
  if (!trait) return null;
  const state = readCreatureState(token.creatureState);
  const own = (e: { list: string; name: string }) => e.list === 'traits' && e.name === trait.entry;
  const rest = rechargeEntries(token.statBlock).find(own);
  const daily = dailyEntries(token.statBlock).find(own);
  if ((rest && state.spent?.includes(rest.key)) || (daily && (state.dailyUsed?.[daily.key] ?? 0) >= daily.max)) return null;
  const spend = rest ? (stored: unknown) => withSpent(stored, rest.key) : daily ? (stored: unknown) => withDailyUse(stored, daily.key) : undefined;
  return { name: trait.name, ...(spend && !trait.unsure && { spend }) };
}

/**
 * A typed hit on a token without a sheet, as `token.damage` deals it: its
 * stat block's defenses and the table's effects on it act unless the campaign
 * keeps effects by hand (`applied: false`); temporary hit points go first.
 * The table is told (`token.damaged`) and sent the map and order again. Also
 * the damage of a zone in `auto` (services/areaZones.ts).
 *
 * Undead Fortitude (utils/rules/creatureTraits.ts) on a creature the hit takes to 0 follows the same setting: `auto` rolls
 * its save before the hit is written, a success leaving 1 hit point; `suggest` rolls it after, `manual` only says it is
 * owed, and both leave the 1 hit point to the GM. Relentless needs no save: `auto` leaves 1 hit point and marks it used,
 * the others say so to the GM.
 *
 * An object with a substance (utils/rules/worldRules.ts objectOf) then meets it as an object: immune to poison and psychic
 * damage, and below its damage threshold to all of it.
 */
export async function damageToken(
  io: Server,
  campaignId: string,
  /** `attackerCharacterId`: the character whose hit it is, checked by the caller; a kill is theirs (services/featureKill.ts). */
  hit: { mapId: string; tokenId: string; parts: Array<{ amount: number; type: DamageType | null }>; traits: HitTraits; attackerCharacterId?: string | null; /** A critical hit, where the caller knows (a combat event's): Undead Fortitude has no save against it. */ critical?: boolean; /** It drops to 0 hit points without taking damage (services/suffocating.ts): no save either. */ noDamage?: boolean; /** The attacker's modifiers, where it is no character: one may ignore a resistance. */ attacker?: readonly SourcedModifier[]; /** At 0 hit points it is knocked out, not dead: what it does as it dies does not come. */ knockOut?: boolean; /** What it has against this hit alone (services/markedFoes.ts). */ ofHit?: readonly HeldEffect[]; /** Damage it takes from sunlight, which mist is not immune to (utils/creatureForms.ts). */ sunlight?: true },
  /** Called with the outcome once it is stored, before the table is told: a sender's answer comes first. */
  answer?: (outcome: TokenDamageOutcome) => void,
  /** Run last in the transaction that writes the hit: a throw takes it back (services/combatEvents.ts landed). `keptBy`: the trait that left it at 1 hit point. */
  within?: (tx: Prisma.TransactionClient, amount: number, keptBy: string | null, warded: number) => Promise<void>,
  /** The map, the order and the effects go to a member only where their copy changed (websocket/changedOnly.ts). */
  changed?: ChangedOnly,
): Promise<{ error: string } | TokenDamageOutcome> {
  const { mapId, tokenId, parts, traits } = hit;
  const mode = await campaignEffectsMode(campaignId);
  const acts = mode !== 'manual';
  const attacker = await characterModifiers(campaignId, hit.attackerCharacterId);
  const hindered = hindersConcentration(attacker);
  const wardsEnded: EndedRow[] = [];
  const write = (saved: Awaited<ReturnType<typeof rollFortitude>> | null) => withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true, snapTokens: true, wallSegments: true, feetPerSquare: true, ...FOG_SELECT } });
    if (!map) return { error: 'Map not found' } as const;
    let tokens = readTokens(map.tokens);
    const was = { ...map, tokens: [...tokens] };
    const index = tokens.findIndex((t) => t.id === tokenId);
    if (index === -1) return { error: 'Token not found on this map' } as const;
    let token = tokens[index];
    if (token.characterId) return { error: 'A character\'s hit points are its sheet\'s: use character.hp.update' } as const;
    let hp = token.hp;
    if (!hp) return { error: 'That token keeps no hit points' } as const;
    const held = [...await heldEffectsOn(tx, campaignId, { tokenId }), ...(hit.ofHit ?? [])];
    const form = formOfToken(token);
    const own = hit.sunlight && form?.nonmagicalImmune?.exceptSunlight ? [] : formDefenses(form);
    const water = await immersedAgainst(tx, campaignId, { tokenId }, parts.map((p) => p.type));
    const defended = defendedNpcHit(token.statBlock, [...held.map((h) => h.effect), ...own, ...water], parts, traits, { attacker: hit.attacker ?? attacker, conditions: token.conditions });
    // An object the DM gave a substance: its immunities and damage threshold, after the resistances. Why nothing came through is the DM's alone.
    const object = objectOf(token);
    const asObject = object ? objectHit(defended.parts, object.damageThreshold) : null;
    const hitBy = asObject ? { ...defended, amount: asObject.amount, parts: asObject.parts } : defended;
    const sent = parts.reduce((sum, p) => sum + p.amount, 0);
    const amount = acts ? hitBy.amount : sent;
    // The form a spell gave it takes the damage first; from here on it is the creature it was, hit by what is left (services/creatureCombat.ts).
    // shortcut: Undead Fortitude's DC counts the whole hit, what the form took included; carry the part through where a table meets it.
    const wards = acts && !object ? await readWards(tx, campaignId, { tokenId }, amount) : null;
    const past = amount - (wards?.absorbed ?? 0);
    const broken = token.turned && past > 0 ? await throughForm(tx, campaignId, { tokenId }, map, tokens, (own) => creatureBroken(own, tokenId, past, map)) : null;
    if (broken) {
      tokens = broken.tokens;
      token = tokens[index];
      hp = token.hp ?? hp;
    }
    const met = broken ? broken.through : past;
    const after = applyHitPointChange(hp, -met);
    // An object at 0 hit points is broken: no Undead Fortitude, and nobody's kill.
    const falls = !object && droppedToZero(hp.current, after.current);
    const relentless = falls && !hit.noDamage ? relentlessOf(token, amount) : null;
    const stays = !!relentless?.spend && mode === 'auto';
    const dc = falls && !stays
      ? fortitudeDc(token.statBlock, hitBy.parts.map((p) => ({ amount: acts ? p.amount : p.from, type: p.type ?? null })), hit.critical === true || hit.noDamage === true) : null;
    // Rolled outside the lock, whose transaction must not wait for another connection; then all is read again.
    if (dc !== null && mode === 'auto' && !saved) return { owes: dc } as const;
    const kept = stays || (dc !== null && !!saved && (saved.total !== null ? saved.total >= dc : saved.passed === true));
    const next = kept ? { ...after, current: 1 } : after;
    // The types it took, for a trait that stops on them (Regeneration; services/creatureCombat.ts).
    const takenTypes = token.statBlock ? hitBy.parts.flatMap((p) => (p.type && (acts ? p.amount : p.from) > 0 ? [p.type] : [])) : [];
    tokens[index] = { ...token, hp: next, ...((takenTypes.length || stays) && { creatureState: storedCreatureState(withDamageTaken(stays ? relentless.spend!(token.creatureState) : token.creatureState, takenTypes)) }) };
    // The save its concentration owes for the damage (utils/concentrationSaves.ts), in the same write.
    const { token: hurt, owes: owesSave } = withSaveOwed({ ...token, hp: { ...hp, current: hp.current + past - met } }, tokens[index], hindered);
    tokens[index] = hurt;
    const atZero = droppedToZero(hp.current, next.current) ? await throughForm(tx, campaignId, { tokenId }, map, tokens, (own) => formEndedAtZero(own, tokenId, map)) : null;
    const now = { ...map, tokens: atZero?.tokens ?? tokens };
    if (!broken) noteHitPoints(tokenId, { amount: -amount, max: hp.max, ...(kept && { floor: 1 }) }, { wards: wards?.were ?? null });
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(now.tokens) } });
    // A DM-only effect among the sources is never told to the table.
    const hidden = secretSources(held, token.hiddenConditions);
    const secret = hitBy.amount !== defended.amount || hitBy.parts.some((p) => [...p.sources, ...(p.bypassed?.sources ?? [])].some((name) => hidden.has(name)));
    const killed = !object && droppedToZero(hp.current, next.current) ? { name: tokenPublicName(token), hostile: token.disposition === 'hostile' } : null;
    if (wards) await writeWards(tx, wards, wardsEnded);
    await within?.(tx, amount, kept ? (stays ? relentless.name : UNDEAD_FORTITUDE) : null, wards?.absorbed ?? 0);
    return { wards, was, now, hp: next, amount, met, broken, dc, kept, relentless, token, left: tokens[index], owesSave, dropped: atZero && { token: atZero.tokens[index], formEnded: atZero.ended }, defense: { parts: hitBy.parts, lines: [...defenseLines(hitBy.parts), ...(asObject?.reason ? [asObject.reason] : [])], unread: hitBy.unread }, secret, killed };
  });
  let saved: Awaited<ReturnType<typeof rollFortitude>> | null = null;
  let written = await write(null);
  if ('owes' in written) {
    saved = await rollFortitude(io, campaignId, tokenId, written.owes as number);
    written = await write(saved);
  }
  if ('error' in written) return { error: written.error as string };
  if ('owes' in written) throw new Error('a hit was not written');
  const outcome: TokenDamageOutcome = { hp: written.hp, amount: written.amount, applied: acts, defense: written.defense };
  if (written.amount > 0) stirred(campaignId, { tokenId });
  answer?.(outcome);
  if (written.wards) await afterWards(io, campaignId, written.wards, wardsEnded, tokenId);
  if (written.broken) await creatureFormBroken(io, campaignId, mapId, tokenId, written.broken.effectId);
  await sendTokenDamaged(io, campaignId, { tokenId, mapId, amount: written.amount, applied: acts }, written.defense, written.secret);
  // The map on screen and the initiative order carry the token's hit points as each member may see them.
  const current = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  if (current?.currentMapId === mapId) {
    const map = await prisma.map.findUnique({ where: { id: mapId } });
    if (map) await broadcastMapData(io, campaignId, map, 'everyone', changed);
  }
  if (getCombatState(campaignId).combatants.some((c) => c.tokenId === tokenId)) await sendInitiativeState(io, campaignId, undefined, changed);
  // A form it lost changes its size, which may take it across the fog.
  await afterFogEdited(io, campaignId, mapId, written.was, written.now);
  if (written.dc !== null) {
    if (mode === 'suggest') saved = await rollFortitude(io, campaignId, tokenId, written.dc);
    await tellFortitude(io, campaignId, tokenId, written.dc, saved, written.kept);
  }
  if (written.relentless) {
    const { name, spend } = written.relentless;
    await tell(io, campaignId, { ...fortitudeRow(tokenId), id: `statblock:${tokenId}:${name}` }, { name, source: { kind: 'feature', name }, modifiers: [] },
      `${name}: ${!spend ? 'it may stay at 1 hit point. Its text gives a condition or no limit the app can read: set the hit point by hand if the trait still holds.' : written.kept ? 'it stays at 1 hit point.' : 'this damage leaves it at 1 hit point: set it, and mark the trait used.'}`, null);
    if (spend && written.kept) await sendCreatureState(io, campaignId, mapId, written.left);
  }
  if (written.dropped) await creatureAtZero(io, campaignId, mapId, written.dropped.token, written.dropped.formEnded);
  if (written.hp.current <= 0) await settleIncapacitated(campaignId, { tokenId });
  if (written.owesSave) void creatureHurt(io, campaignId, mapId, tokenId);
  // Damage owes the save of an effect whose control ends on it (services/effectControl.ts).
  if (written.amount > 0) await controlSavesOnDamage(campaignId, { tokenId }, io, changed);
  if (written.killed && hit.attackerCharacterId) await onReducedToZero(io, campaignId, hit.attackerCharacterId, { tokenId, ...written.killed });
  const { token, hp: now } = written;
  await promptTokenHit(io, campaignId, mapId, token, { before: token.hp!.current, after: now.current, max: now.max, damage: Math.max(0, written.met - Math.max(0, token.hp!.temp - now.temp)), critical: hit.critical === true });
  // What it does as it dies (Death Burst: services/monsterTraits.ts).
  if (written.killed && !hit.knockOut) {
    await onTraitDeath(io, campaignId, mapId, written.token);
    // And what its death does for who is near (services/moments.ts).
    await afterDeath(io, campaignId, { token: written.token, mapId });
  }
  return outcome;
}

/**
 * Hit points back to a token without a sheet, as a turn hook's heal gives
 * them (services/effectClock.ts runHook: Regeneration, the Regenerate spell
 * on a creature) or a healing cast (services/combatEvents.ts), `gained` what it got: never above its maximum, under the map's lock. The table is
 * sent the map and order again, as after damage. Null where the token is on
 * no map of the campaign, is a character's, or keeps no hit points. `temp`: temporary ones instead, never added to what it has: the higher counts.
 */
export async function healToken(io: Server, campaignId: string, tokenId: string, amount: number, /** As damageToken's. */ within?: (tx: Prisma.TransactionClient, gained: number) => Promise<void>, temp = false): Promise<{ hp: { current: number; max: number; temp: number }; gained: number; mapId: string } | null> {
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
  const mapId = maps.find((m) => readTokens(m.tokens).some((t) => t.id === tokenId))?.id;
  if (!mapId) return null;
  let barred = false;
  let bar: ReturnType<typeof healingBar> = null;
  const healed = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
    const tokens = readTokens(map?.tokens ?? null);
    const index = tokens.findIndex((t) => t.id === tokenId);
    const token = tokens[index];
    if (!map || index === -1 || token.characterId || !token.hp) return null;
    // A swarm gains neither kind (creatureTraits.ts): the GMs are told, and may still set its hit points by hand.
    bar = amount > 0 ? healingBar(token.statBlock, token.name ?? '', temp) : null;
    barred = bar?.sure === true;
    const held = token.hp.temp ?? 0;
    const hp = barred ? token.hp : temp ? { ...token.hp, temp: Math.max(held, amount) } : applyHitPointChange(token.hp, Math.max(0, amount));
    tokens[index] = { ...token, hp };
    if (!temp) noteHitPoints(tokenId, { amount: Math.max(0, amount), max: token.hp.max });
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    const gained = temp ? hp.temp - held : Math.max(0, hp.current - token.hp.current);
    await within?.(tx, gained);
    return { hp, gained };
  });
  if (!healed) return null;
  if (barred) {
    await tell(io, campaignId, { ...fortitudeRow(tokenId), id: `statblock:${tokenId}:healing` }, { name: 'No healing', source: { kind: 'feature', name: 'No healing' }, modifiers: [] }, `No healing: its stat block says it can't ${temp ? 'gain temporary' : 'regain'} hit points.`, null);
    return { ...healed, mapId };
  }
  const doubt = bar as ReturnType<typeof healingBar>;
  if (doubt) {
    await tell(io, campaignId, { ...fortitudeRow(tokenId), id: `statblock:${tokenId}:healing` }, { name: doubt.name, source: { kind: 'feature', name: doubt.name }, modifiers: [] },
      `${doubt.name}: it was healed, though its text may bar that. Judge it by hand: "${doubt.text}"`, null);
  }
  // One that was down stands again: it takes the rows of the areas it is in.
  await bestEffort('zones after healing', async () => { await syncZones(io, campaignId, mapId); });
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
   * Takes `{ mapId, tokenId, parts: [{ amount, type? }], itemId?, magical?, silvered?, adamantine?, attack?, spell?, trap?, attackerCharacterId? }`:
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
  socket.on('token.damage', undoableEvent(socket, (d) => ((d as { shareId?: unknown } | null)?.shareId ? null : { tokenId: (d as About | null)?.tokenId }), async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    // A share of a trap's hit is given back where nothing was written, and only there: a throw after the write must not offer it twice.
    let release: (() => void) | null | undefined;
    let stored = false;
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'token.damage', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can change a creature\'s hit points'); return; }
      const parsed = TokenDamageSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That is not damage to apply');
      const campaignId = socket.campaignId;
      const { mapId, tokenId, itemId, attackerCharacterId, shareId } = parsed.data;
      if (attackerCharacterId && !(await mayNameAttacker(campaignId, socket, attackerCharacterId))) return refuse('Attacker not found');

      const item = itemId ? await hitByItem(campaignId, { userId: socket.userId!, isGm: true }, itemId) : null;
      if (itemId && !item) return refuse('Item not found');
      const traits = withTraits(item?.traits, parsed.data);
      const parts = parsed.data.parts.map((p) => ({ amount: p.amount, type: p.type ?? item?.type ?? null }));
      release = shareId ? claimShare(campaignId, shareId) : undefined;
      if (release === null) return refuse(SHARE_DEALT);
      const outcome = await damageToken(io, campaignId, { mapId, tokenId, parts, traits, attackerCharacterId }, (done) => {
        stored = true;
        if (attackerCharacterId) stirred(campaignId, { characterId: attackerCharacterId });
        ack?.({ ok: true, ...done });
      });
      if ('error' in outcome) { release?.(); return refuse(outcome.error); }
    } catch (error) {
      if (!stored) release?.();
      logger.error('token.damage failed', { err: error });
      refuse('Failed to apply the damage');
    }
  }));
}
