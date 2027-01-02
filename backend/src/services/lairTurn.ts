// Added for Mistwarden on 2026-12-25.
/**
 * A lair's turn at initiative count 20, and who still has legendary actions as a turn ends (SRD 5.1, Legendary
 * Creatures): on initiative count 20, losing ties, a legendary creature in its lair can take a lair action, not while
 * incapacitated, not before the end of its first turn when surprised, not the same effect two rounds in a row.
 *
 * The DM says which stat block creatures of the order are in their lair (`CombatState.lairs`). Where the next pass of the
 * turn would cross count 20 and one of them can act, passTurn (services/initiative.ts) holds it: it stores `lairStop` and
 * nothing else, so the last actor's turn goes on and no hook, clock or prompt runs until the next press. The stop is no
 * place in the order.
 *
 * All of it is the DMs' alone. Nothing here bumps the order's version or sends to the campaign (storeQuietly): a player
 * is told nothing of the stop, not even by an event more or less. A lair action the table sees is the DM's to play.
 */

import type { Server } from 'socket.io';
import { creatureView, formOfToken, INCAPACITATING, readCreatureState } from '../utils/creatureState';
import { lairOf, legendaryOf } from '../utils/creatureActions';
import { getState, storeQuietly, turnIdNow, type CombatantEntry, type CombatState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import { isStatBlockCreature } from './creatureCombat';
import { mapTokens } from './turnEconomy';
// A cycle (initiative.ts imports this file), used at call time only.
import { sendInitiativeState, type Recipient } from './initiative';

/** The initiative count a lair acts on, after every combatant of that count. */
export const LAIR_COUNT = 20;

/** `initiative.lair`: the lairs that may act on count 20 of `round`. `held`: the turn waits for it; else the DM passed over it, or the fight began below it. */
export interface LairNotice {
  round: number;
  held: boolean;
  /** `usedLast`: the action marked for the round before, not to be used again; `used`: the one marked for this round. */
  lairs: Array<{ tokenId: string; mapId: string; name: string; lairActions: Array<{ name: string; description: string }>; usedLast: string | null; used: string | null }>;
}

/** `initiative.legendary`: the creatures that may take a legendary action now that a turn has ended. */
export interface LegendaryNotice { creatures: Array<{ tokenId: string; mapId: string; name: string; left: number }> }

type Outcome<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };

type GmSocket = Recipient & { emit(event: 'initiative.lair', notice: LairNotice): unknown; emit(event: 'initiative.legendary', notice: LegendaryNotice): unknown };
async function gmSockets(io: Server, campaignId: string): Promise<GmSocket[]> {
  return stillInCampaign(await campaignSockets(io, campaignId), campaignId)
    .filter((s) => (s as unknown as AuthenticatedFields).role === 'GM')
    .map((s) => s as unknown as GmSocket);
}

/** The DMs' copy of the order again, after a change only they are told of. */
async function sendToGms(io: Server, campaignId: string): Promise<void> {
  await bestEffort('initiative.state to the DMs', async () => {
    const gms = await gmSockets(io, campaignId);
    if (gms.length > 0) await sendInitiativeState(io, campaignId, gms);
  });
}

const isBelow = (entry: CombatantEntry, count = LAIR_COUNT): boolean => entry.initiative === null || entry.initiative < count;

/**
 * The round whose count 20 a pass of the turn to `next` crosses, or null where it crosses none or it has passed already.
 * `wraps`: `next` begins a new round, as the first of that round's own order.
 */
export const lairRoundDue = (state: Pick<CombatState, 'round' | 'lairRound'>, next: CombatantEntry, wraps: boolean): number | null =>
  countRoundDue(LAIR_COUNT, state.round, state.lairRound ?? 0, next, wraps);

/** The same for any count: `passed` is the last round whose count has passed (services/trapTurns.ts). */
export function countRoundDue(count: number, now: number, passed: number, next: CombatantEntry, wraps: boolean): number | null {
  // Everyone acts on the count or higher: the round's count comes after the last of them.
  if (wraps && passed < now) return now;
  const round = wraps ? now + 1 : now;
  return isBelow(next, count) && passed < round ? round : null;
}

/** Whether the fight's first turn comes after the count. */
export const startsBelow = (state: CombatState, count = LAIR_COUNT): boolean => state.combatants.length > 0 && isBelow(state.combatants[0], count);

/** The tokens of the combatants `wanted` picks, as they are now. */
async function tokensOf(campaignId: string, state: CombatState, wanted: (entry: CombatantEntry) => boolean): Promise<Map<string, Token>> {
  const entries = state.combatants.filter(wanted);
  const maps = await Promise.all([...new Set(entries.map((c) => c.mapId))].map((mapId) => mapTokens(campaignId, mapId)));
  const ids = new Set(entries.map((c) => c.tokenId));
  return new Map(maps.flatMap((m) => m?.tokens ?? []).filter((t) => ids.has(t.id)).map((t) => [t.id, t]));
}

/** The tokens of the creatures in their lair; read before a pass decides, which then awaits nothing. */
export const lairTokens = (campaignId: string, state: CombatState): Promise<Map<string, Token>> =>
  tokensOf(campaignId, state, (c) => !!state.lairs?.[c.tokenId]);

/** Whether a stat block creature can act out of turn: not dead, not incapacitated, and not surprised, its turn that ends now aside (`endedId`). */
function canAct(entry: CombatantEntry, token: Token | undefined, endedId: string | null): token is Token {
  if (!isStatBlockCreature(token)) return false;
  if (token.hp && token.hp.current <= 0) return false;
  // "Or otherwise unable to take actions": a vampire's mist.
  if (formOfToken(token)?.noActions) return false;
  const held = (token.conditions ?? []).map((c) => c.trim().toLowerCase());
  return !INCAPACITATING.some((c) => held.includes(c)) && (!entry.surprised || entry.tokenId === endedId);
}

/** What the DMs are told of count 20 of `round`, or null where no creature in its lair can act. `endedId`: whose turn ends as it comes, null at the fight's start. */
export function lairNotice(state: CombatState, tokens: ReadonlyMap<string, Token>, round: number, held: boolean, endedId: string | null): LairNotice | null {
  const lairs = state.combatants.flatMap((entry) => {
    const mark = state.lairs?.[entry.tokenId];
    const token = tokens.get(entry.tokenId);
    if (!mark || !canAct(entry, token, endedId)) return [];
    const usedIn = (r: number) => mark.used?.find((u) => u.round === r)?.action ?? null;
    return [{
      tokenId: entry.tokenId, mapId: entry.mapId, name: token.name,
      lairActions: (lairOf(token.statBlock)?.lairActions ?? []).map(({ name, description }) => ({ name, description })),
      usedLast: usedIn(round - 1), used: usedIn(round),
    }];
  });
  return lairs.length > 0 ? { round, held, lairs } : null;
}

export async function sendLairNotice(io: Server, campaignId: string, notice: LairNotice): Promise<void> {
  await bestEffort('initiative.lair', async () => {
    for (const s of await gmSockets(io, campaignId)) s.emit('initiative.lair', notice);
  });
}

/**
 * After combatants left the order: where that ended a round whose count 20 was still to come (the last creature gone on
 * its own turn, everyone at 20 or higher), the DMs are told of it as Next round tells them. `before`: `lairRound` as the
 * order was before.
 */
export async function tellCountPassed(io: Server, campaignId: string, before: number | undefined): Promise<void> {
  await bestEffort('initiative.lair after a removal', async () => {
    const state = getState(campaignId);
    const round = state.lairRound;
    if (!state.active || !state.lairs || round === undefined || round <= (before ?? 0)) return;
    const notice = lairNotice(state, await lairTokens(campaignId, state), round, false, null);
    if (notice) await sendLairNotice(io, campaignId, notice);
  });
}

/** The DM's Previous turn while the turn is held: it goes on as before the stop, whose count 20 has passed. Told to the DMs alone, as the stop was. */
export async function liftStop(io: Server, campaignId: string): Promise<void> {
  delete getState(campaignId).lairStop;
  storeQuietly(campaignId);
  await sendToGms(io, campaignId);
}

/** The turn is held at count 20, stored already: the DMs are sent the order with the stop, the lairs, and who has legendary actions left. */
export async function tellHeld(io: Server, campaignId: string, notice: LairNotice): Promise<void> {
  await sendToGms(io, campaignId);
  await sendLairNotice(io, campaignId, notice);
  await tellLegendary(io, campaignId, getState(campaignId).currentTokenId);
}

/**
 * The turn of `endedId` has ended: the DMs are told once who can take a legendary action now, and nothing where nobody
 * can. Never the one whose turn ended nor the one acting now. A creature whose number of them is not known is left out.
 */
export async function tellLegendary(io: Server, campaignId: string, endedId: string | null): Promise<void> {
  await bestEffort('initiative.legendary', async () => {
    const state = getState(campaignId);
    const turnId = turnIdNow(state);
    const others = (c: CombatantEntry) => !c.characterId && c.tokenId !== endedId && c.tokenId !== state.currentTokenId;
    if (!state.active || !state.combatants.some(others)) return;
    const tokens = await tokensOf(campaignId, state, others);
    // The turn passed while the tokens were read: that pass tells of its own.
    if (turnIdNow(getState(campaignId)) !== turnId) return;
    const creatures = state.combatants.filter(others).flatMap((entry) => {
      const token = tokens.get(entry.tokenId);
      if (!canAct(entry, token, null)) return [];
      if (!legendaryOf(token.statBlock).actions.length && !readCreatureState(token.creatureState).legendaryMax) return [];
      const left = creatureView(token.statBlock, token.creatureState).legendary?.left;
      return left ? [{ tokenId: entry.tokenId, mapId: entry.mapId, name: token.name, left }] : [];
    });
    if (creatures.length === 0) return;
    for (const s of await gmSockets(io, campaignId)) s.emit('initiative.legendary', { creatures });
  });
}

/** The DM says that a creature of the order is in its lair, or is not. Kept with the fight, gone with it or with the creature's place in it. */
export async function setInLair(io: Server, campaignId: string, data: { tokenId: string; inLair: boolean }): Promise<Outcome> {
  const inOrder = () => getState(campaignId).combatants.find((c) => c.tokenId === data.tokenId);
  const entry = inOrder();
  if (!entry) return { ok: false, error: 'That token is not in the initiative order' };
  if (data.inLair) {
    const token = (await mapTokens(campaignId, entry.mapId))?.tokens.find((t) => t.id === data.tokenId);
    if (!isStatBlockCreature(token)) return { ok: false, error: 'That token has no stat block of its own' };
    // Removed, or the fight ended, while the token was read.
    if (!inOrder()) return { ok: false, error: 'That token is not in the initiative order' };
  }
  const state = getState(campaignId);
  const { [data.tokenId]: mark, ...others } = state.lairs ?? {};
  if (data.inLair) state.lairs = { ...others, [data.tokenId]: mark ?? {} };
  else state.lairs = others;
  // Nothing left to wait for.
  if (Object.keys(state.lairs).length === 0) {
    delete state.lairs;
    delete state.lairStop;
  }
  storeQuietly(campaignId);
  await sendToGms(io, campaignId);
  return { ok: true };
}

const sameAction = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The DM marks the lair action used on the last count 20, in words; a second mark in the round replaces the first. The one of the round before is marked too, with a warning. */
export async function markLairAction(io: Server, campaignId: string, data: { tokenId: string; action: string }): Promise<Outcome<{ warning?: string }>> {
  const state = getState(campaignId);
  if (!state.active) return { ok: false, error: 'Combat is not active' };
  const mark = state.lairs?.[data.tokenId];
  if (!mark) return { ok: false, error: 'That creature is not marked as in its lair' };
  // Before the fight's first count 20 the mark is this round's.
  const round = state.lairRound || state.round;
  const before = mark.used?.find((u) => u.round === round - 1);
  mark.used = [...(before ? [before] : []), { round, action: data.action }];
  storeQuietly(campaignId);
  await sendToGms(io, campaignId);
  return { ok: true, ...(before && sameAction(before.action, data.action) && { warning: `"${data.action}" was used last round too: a lair can't use the same effect two rounds in a row` }) };
}
