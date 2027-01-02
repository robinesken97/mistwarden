// Added for Mistwarden on 2027-01-02.
/**
 * Staying in the saddle (SRD 5.1, Mounted Combat; 5E alone).
 *
 * - "If an effect moves your mount against its will while you're on it, you must succeed on a DC 10 Dexterity saving throw or
 *   fall off the mount, landing prone in a space within 5 feet of it": a push of the mount (services/forcedMove.ts) carries its
 *   riders along and asks each. "If you're knocked prone while mounted, you must make the same saving throw": noticed in a fight.
 *   The save is a combat event of the mount's (services/combatEvents.ts, `feature.unseat`), so it is prompted, rolled, typed and, with
 *   `automation.effects` on `suggest`, applied by the DM as any other. A military saddle gives advantage (rules/dayRules.ts).
 * - "If your mount is knocked prone, you can use your reaction to dismount it as it falls and land on your feet. Otherwise, you
 *   are dismounted and fall prone in a space within 5 feet it": noticed in a fight. A reaction card asks the rider, unless
 *   `automation.reactions` is `manual`; let pass, `auto` brings the rider down, `suggest` asks the DM with a button (`effect.hook` with
 *   `ride`). A mount that falls from the air takes its riders down with it instead (services/landing.ts).
 * - `automation.effects` on `manual` only says each of them.
 * - Whoever comes off a mount that is up in the air falls from there.
 * - By hand (`token.unseat`, GM only): the save asked for, a rider off its mount on its feet or prone, and one put back.
 *   shortcut: a reaction spent on landing on the feet stays spent; the DM gives it back by hand.
 *
 * What is open, and what can be taken back, is held in memory, as falls are.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { inBackground } from '../utils/backgroundWork';
import { readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import { mount, mountRefusal } from '../utils/mounts';
import { staysMountedWithAdvantage } from '../utils/rules/dayRules';
import type { Effect } from '../utils/rules/effects/model';
import { tokenDisplayName, tokenPublicName } from '../utils/tokenDisplayName';
import type { TokenUnseat } from '../validators/falls';
import { economyOf, getState, type CombatState } from '../websocket/initiativeState';
import { broadcastMapData, type Token } from '../websocket/shared';
import { bestEffort, getSocketInstance } from '../websocket/utils';
// Cycles (each reaches this file through movement.ts), used at call time only.
import { oneAtATime, requestMomentSave } from './combatEvents';
import { gmRoller } from './dice';
import { applyEffect, campaignEffectsMode, endRows, inForce, sendEffectsState, sentToItsPlayers } from './effects';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { fallsNow, tellGms } from './falls';
import { placedTokens } from './fogCover';
import { resendInitiative, resendInitiativeState } from './initiative';
import { beginFalls, fallOpen } from './landing';
import { canReact, endOffer, offerOpen, offerReaction, reactionsBarred, reactionTimeoutMs, type EventCardClose } from './reactions';
import { afterRide, placeBeside, ridesByRules, tellMet, unseenTokens } from './riding';
import { afterTokenMoved } from './tokenMoved';
import { campaignSettings, changeEconomy, isProne, modeOf, surpriseRefusal, tokenSheet, type Outcome } from './turnEconomy';

/** The words and the id a line about a rider adds: `id` to bring it down, `undo` to put it back. */
export type RideTold = { id: string } | { undo: string };
type Why = 'pushed' | 'prone';

const SAVE_DC = 10;
export const STAY_MOUNTED = 'Stay mounted';
/** By its source an undo finds the Prone that came of it. */
const PRONE: Effect = { name: 'Prone', source: { kind: 'condition', name: 'Unseated' }, modifiers: [{ kind: 'condition', condition: 'prone' }], duration: { until: 'manual' }, tone: 'harmful' };
const LAND_KEY = 'land';

interface Unseated { campaignId: string; mapId: string; riderId: string; mountId: string; name: string; at: { x: number; y: number } }
/** Riders of a mount that went down, left to the DM. */
const waiting = new Map<string, { campaignId: string; mapId: string; riderId: string; mountId: string }>();
const done = new Map<string, Unseated>();
const KEPT_MAX = 500;

const refuse = (error: string) => ({ ok: false as const, error });
const say = (campaignId: string, tokenId: string, text: string, ride?: RideTold) => tellGms(campaignId, 'Mount', text, tokenId, ride && { ride });

// ── The save ──

/** Whether what either of the two carries is a military saddle in use: on the mount's sheet, or equipped on the rider's. */
export async function saddleAdvantage(campaignId: string, rider: Token): Promise<string | undefined> {
  const mounted = (await placedTokens(campaignId)).find(({ token }) => token.id === rider.mountedOn)?.token;
  const military = async (token: Token | undefined, worn: boolean) => {
    const inventory = token && ((await tokenSheet(campaignId, token)) as { inventory?: unknown } | null)?.inventory;
    return (Array.isArray(inventory) ? inventory : []).some((row: { name?: unknown; equipped?: unknown; quantity?: unknown } | null) =>
      typeof row?.name === 'string' && /\bsaddle\b/i.test(row.name) && /\bmilitary\b/i.test(row.name) && row.quantity !== 0 && (!worn || row.equipped === true));
  };
  return staysMountedWithAdvantage((await military(mounted, false)) || (await military(rider, true)) ? 'military' : null) ? 'Military saddle' : undefined;
}

/** Ask these riders of a mount for the save, or only say it. */
export async function askToStay(io: Server, campaignId: string, mapId: string, mounted: Token, riders: readonly Token[], why: Why, byHand = false): Promise<void> {
  const because = why === 'pushed' ? `${tokenDisplayName(mounted)} was moved against its will` : 'it was knocked prone';
  const byGm = !byHand && (await campaignEffectsMode(campaignId)) === 'manual';
  const asked = !byGm && riders.length > 0 && await requestMomentSave(io, campaignId, { mapId, actor: mounted, targets: riders, name: STAY_MOUNTED, save: { ability: 'dex', dc: SAVE_DC, half: false }, damage: [], effect: PRONE, unseat: true });
  if (asked) return;
  for (const rider of riders) await say(campaignId, rider.id, `${tokenDisplayName(rider)}: Dexterity save, DC ${SAVE_DC}, or it falls off its mount and lies prone beside it (${because}).`);
}

/** That save failed, and the event is applied: the rider is off. Its Prone is the event's own effect. */
export async function unseatAfterSave(io: Server, campaignId: string, mapId: string, tokenId: string): Promise<void> {
  await bestEffort('unseating.save', async () => { await comeOff(io, campaignId, mapId, tokenId, { prone: false, words: 'falls off its mount and lies prone' }); });
}

// ── Coming off ──

/** The rider off its mount, beside it; `prone` puts that on it. From a mount in the air it falls. The id that takes it back, or null where it rides nothing now. */
export async function comeOff(io: Server, campaignId: string, mapId: string, riderId: string, { prone, words, quiet = false }: { prone: boolean; words: string; /** Something else tells of it. */ quiet?: boolean }): Promise<string | null> {
  const unseen = await unseenTokens(campaignId, riderId, (await placedTokens(campaignId)).map((p) => p.token));
  const written = await withMapsLocked([mapId], async (tx) => {
    const tokens = readTokens((await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } }))?.tokens ?? null);
    const rider = tokens.find((t) => t.id === riderId);
    const mounted = rider?.mountedOn ? tokens.find((t) => t.id === rider.mountedOn) : undefined;
    if (!rider || !mounted) return null;
    const { position, met } = await placeBeside(tx, campaignId, mapId, tokens, rider, mounted, unseen);
    const off = { ...rider, mountedOn: null, position };
    const row = await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens.map((t) => (t.id === riderId ? off : t))) } });
    return { rider, off, mounted, row, met };
  });
  if (!written) return null;
  const { rider, off, mounted, row, met } = written;
  const id = randomUUID();
  if (done.size >= KEPT_MAX) done.delete(done.keys().next().value!);
  done.set(id, { campaignId, mapId, riderId, mountId: mounted.id, name: tokenDisplayName(rider), at: off.position });
  await bestEffort('unseating.map', async () => { await broadcastMapData(io, campaignId, row); });
  await tellMet(campaignId, rider, met);
  // Not its own movement, so no reach is left by it.
  if (off.position.x !== rider.position.x || off.position.y !== rider.position.y) await afterTokenMoved({ campaignId, mapId, tokenId: riderId, from: rider.position, to: off.position, kind: 'push' });
  await afterRide(campaignId);
  await resendInitiative(campaignId);
  const gm = prone && !isProne(rider) ? await gmRoller(campaignId) : null;
  if (gm) await applyEffect(io, gm, { targets: [{ tokenId: riderId }], effect: PRONE, clockTokenId: riderId, ...(rider.visible === false && { hidden: true }) });
  if (!quiet) await say(campaignId, riderId, `${tokenDisplayName(rider)} ${words}.`, { undo: id });
  const height = mounted.elevation ?? 0;
  if (height > 0 && !quiet) await beginFalls(io, campaignId, [{ tokenId: riderId, feet: height, reason: 'it came off its mount in the air' }]);
  return id;
}

// ── The mount goes down ──

/** Each rider is asked for its reaction; one that has none, or lets it pass, comes off prone, or is left to the DM. */
async function mountDown(io: Server, campaignId: string, mapId: string, mounted: Token, riders: readonly Token[]): Promise<void> {
  const mode = await campaignEffectsMode(campaignId);
  const name = tokenDisplayName(mounted);
  const goes = isProne(mounted) ? 'is knocked prone' : 'goes down';
  if (mode === 'manual') {
    for (const rider of riders) await say(campaignId, rider.id, `${name} ${goes}: ${tokenDisplayName(rider)} lands on its feet beside it with its reaction, or falls prone there.`);
    return;
  }
  const { automation, rules } = await campaignSettings(campaignId);
  const fight = getState(campaignId);
  const barred = await reactionsBarred(campaignId, riders);
  const goesDown = async (rider: Token) => {
    if (mode === 'auto') return void (await comeOff(io, campaignId, mapId, rider.id, { prone: true, words: `comes off ${name}, which ${goes}, and lies prone beside it` }));
    const id = randomUUID();
    if (waiting.size >= KEPT_MAX) waiting.delete(waiting.keys().next().value!);
    waiting.set(id, { campaignId, mapId, riderId: rider.id, mountId: mounted.id });
    await say(campaignId, rider.id, `${name} ${goes}: ${tokenDisplayName(rider)} comes off and falls prone beside it.`, { id });
  };
  for (const rider of riders) {
    const entry = fight.combatants.find((c) => c.tokenId === rider.id);
    const able = !!entry && modeOf(automation, 'reactions') !== 'manual' && canReact(rider) && !economyOf(entry).reaction && !surpriseRefusal(entry, rules, 'react') && !barred.has(rider.id);
    const close: EventCardClose = (_io, card, choice, by) => oneAtATime(card.id, async () => {
      if (!offerOpen(card.id)) return refuse('That reaction is over');
      if (choice === 'use') {
        const late = (getState(campaignId).turnsBegun?.[rider.id] ?? 0) !== (fight.turnsBegun?.[rider.id] ?? 0);
        const spent = late ? { ok: true as const } : changeEconomy(campaignId, rider.id, (e) => (e.reaction ? 'The reaction is used this round' : { ...e, reaction: true }));
        if (!spent.ok) return spent;
      }
      await endOffer(io, card.id, choice, by);
      if (choice === 'use') {
        await resendInitiativeState(io, campaignId);
        await comeOff(io, campaignId, mapId, rider.id, { prone: false, words: `lands on its feet beside ${name}, which ${goes}` });
      } else await goesDown(rider);
      return { ok: true };
    });
    // A card would tell the rider's player of a mount they are not sent: it is the DM's alone, as the save is (a hidden creature's event is secret).
    const shown = await sentToItsPlayers(campaignId, rider, mounted.id);
    const card = able && await offerReaction(io, campaignId, shown ? rider : null, {
      kind: 'event', eventId: randomUUID(), reactorTokenId: rider.id, mapId, reactorName: tokenPublicName(rider), triggerTokenId: mounted.id, triggerName: tokenPublicName(mounted),
      text: `${tokenPublicName(mounted)} ${goes}.`, mode: modeOf(automation, 'reactions'), options: [{ key: LAND_KEY, name: 'Dismount and land on your feet' }],
    }, reactionTimeoutMs(automation), close, { on: 'mount', turnId: fight.turnId, turnsBegun: fight.turnsBegun?.[rider.id] ?? 0 });
    if (!card) await goesDown(rider);
  }
}

/** By campaign: which tokens lay prone when last looked at. */
const lying = new Map<string, Set<string>>();
/** No condition says that a creature without a sheet is at 0 hit points. */
const down = (token: Token): boolean => isProne(token) || (token.conditions ?? []).some((c) => c.trim().toLowerCase() === 'unconscious')
  || (!token.characterId && !!token.hp && token.hp.max > 0 && token.hp.current <= 0);

/**
 * Notice each rider, and each mount under one, that lies prone now and did not when last looked at (services/movement.ts
 * budgetsOf, in a running fight). Reads and marks in one step, so two sends at once act once.
 * shortcut: what lay prone is held in memory: after a restart a creature knocked down meanwhile is not noticed.
 */
export function noticeRiders(campaignId: string, state: CombatState, tokens: readonly Token[]): void {
  if (!state.active) return void lying.delete(campaignId);
  const before = lying.get(campaignId);
  lying.set(campaignId, new Set(tokens.filter(down).map((t) => t.id)));
  const fell = (t: Token) => down(t) && !!before && !before.has(t.id);
  for (const mounted of tokens) {
    // One that falls with its mount comes off as it lands.
    const riders = tokens.filter((t) => t.mountedOn === mounted.id && !fallOpen(campaignId, t));
    const mapId = riders.length > 0 ? state.combatants.find((c) => c.tokenId === mounted.id || riders.some((r) => r.id === c.tokenId))?.mapId : undefined;
    if (!mapId) continue;
    if (fell(mounted) && !fallsNow(campaignId, mounted.id)) inBackground('a mount knocked prone', async () => { if (await ridesByRules(campaignId)) await mountDown(getSocketInstance(), campaignId, mapId, mounted, riders); });
    else {
      const knocked = riders.filter(fell);
      if (knocked.length > 0) inBackground('a rider knocked prone', async () => { if (await ridesByRules(campaignId)) await askToStay(getSocketInstance(), campaignId, mapId, mounted, knocked, 'prone'); });
    }
  }
}

// ── By hand ──

/** The DM brings a rider down, asks it for the save or puts it back (validators/falls.ts). */
export async function unseatByHand(io: Server, campaignId: string, data: TokenUnseat): Promise<Outcome<{ undo?: string }>> {
  if ('undo' in data) return putBack(io, campaignId, data.undo);
  const held = 'id' in data ? waiting.get(data.id) : undefined;
  if ('id' in data && (!held || held.campaignId !== campaignId || !waiting.delete(data.id))) return refuse('That is settled already');
  const { mapId, riderId } = held ?? { mapId: (data as { mapId: string }).mapId, riderId: (data as { tokenId: string }).tokenId };
  const placed = await placedTokens(campaignId);
  const rider = placed.find((p) => p.mapId === mapId && p.token.id === riderId)?.token;
  const mounted = rider?.mountedOn ? placed.find((p) => p.token.id === rider.mountedOn)?.token : undefined;
  if (!rider || !mounted || (held && mounted.id !== held.mountId)) return refuse('That creature rides no mount');
  if ('save' in data && data.save) {
    await askToStay(io, campaignId, mapId, mounted, [rider], 'prone', true);
    return { ok: true };
  }
  const prone = held !== undefined || ('prone' in data && data.prone !== false);
  const undo = await comeOff(io, campaignId, mapId, riderId, { prone, words: prone ? 'comes off its mount and lies prone beside it' : 'comes off its mount and lands on its feet' });
  return undo ? { ok: true, undo } : refuse('That creature rides no mount');
}

async function putBack(io: Server, campaignId: string, id: string): Promise<Outcome> {
  const was = done.get(id);
  if (!was || was.campaignId !== campaignId) return refuse('That is taken back already, or too long ago');
  const written = await withMapsLocked([was.mapId], async (tx) => {
    const tokens = readTokens((await tx.map.findFirst({ where: { id: was.mapId, campaignId }, select: { tokens: true } }))?.tokens ?? null);
    const rider = tokens.find((t) => t.id === was.riderId);
    const refusal = rider && !rider.mountedOn ? mountRefusal(tokens, rider, tokens.find((t) => t.id === was.mountId)) : 'It rides a mount already';
    return refusal ? refuse(refusal) : { ok: true as const, row: await tx.map.update({ where: { id: was.mapId }, data: { tokens: toJson(mount(tokens, was.riderId, was.mountId)) } }) };
  });
  if (!written.ok) return written;
  done.delete(id);
  const characterId = readTokens(written.row.tokens).find((t) => t.id === was.riderId)?.characterId;
  const ended: EndedRow[] = [];
  await endRows(prisma, { ...inForce(campaignId), OR: [{ targetTokenId: was.riderId }, ...(characterId ? [{ targetCharacterId: characterId }] : [])], effect: { path: ['source', 'name'], equals: PRONE.source.name } }, ended);
  await broadcastMapData(io, campaignId, written.row);
  await clearEffectConditions(ended);
  if (ended.length > 0) await sendEffectsState(io, campaignId);
  await afterRide(campaignId);
  await resendInitiative(campaignId);
  await say(campaignId, was.riderId, `${was.name} is back on its mount.`);
  return { ok: true };
}

/** Forget everything held (tests). */
export function clearUnseated(): void {
  waiting.clear();
  done.clear();
  lying.clear();
}
