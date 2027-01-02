// Added for Mistwarden on 2027-01-02.
/**
 * Who is on watch in a long rest, and what an encounter in the night does (SRD 5.1, Long Rest; Unconscious; Surprise).
 *
 * `time.pass { rest: 'long', watch }`: `watch` names who is awake, in turns of equal length; an empty list: everybody sleeps. Left out, the
 * night passes as before and nothing here runs. The checks on the table "Random encounters" (services/timePassing.ts) then each have a
 * minute of the night, rolled within their four hours, and the DM's line says who is awake then. Where something comes up the rest is broken
 * off, no rest card is sent, and it waits (Campaign.beforeFight `night`).
 *
 * - The time up to it has passed on the DMs' date alone while it waits, for everything else it waits too (services/calendar.ts). A night broken off
 *   again is held in the same way, so the players learn of either only what the whole night tells them at its end.
 * - The sleepers notice nothing (services/stealth.ts isUnaware), so they are surprised. That they sleep is the DMs' alone until a fight
 *   starts: then those in it get the effect ASLEEP, which makes them unconscious and prone as 0 hit points do. Not where the campaign keeps
 *   effects by hand, nor on a sheet not every member reads: the DM is told.
 * - The night waits no longer once the DM ends it, a day of travel is stored, the DM passes another rest, or a character of a player takes a long rest from its sheet, where the players know the time.
 * - One wakes as it takes damage, also by hit points typed or saved lower, by another creature's action beside it (`rest.wake`), by the DM's word, and all do as the fight ends, however it does,
 *   and as the DM lets time pass outside one.
 * - The rest goes on with `time.pass { rest: 'long', resume: true }` for what was left of it. Not after an hour or more of strain, the rounds of
 *   the fights and the minutes the DM lets pass together: it is over, and has to begin anew.
 *
 * Who rests is who the DM's rest is offered to (services/restOffers.ts restingCharacters). A creature without a sheet, a familiar say, is the DM's.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { longRestInterrupted } from '../utils/rules/dayRules';
import type { Effect } from '../utils/rules/effects/model';
import { durationWords, restMinutes, tableRulesOf } from '../utils/rules/tableRules';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import type { RestWake } from '../validators/effects';
import { inBackground } from '../utils/backgroundWork';
import { getState, onFightEmptied } from '../websocket/initiativeState';
import { bestEffort } from '../websocket/utils';
import { beforeFight, changeBeforeFight, releasePassed, type Night, type NightCause, type Releasing } from './beforeFight';
import { passCalendar, releaseClock } from './calendar';
import { gameDateOf } from '../utils/calendar';
import { rollDice } from '../utils/dice-parser';
import { tellGms, toGms } from './falls';
import { placedTokens } from './fogCover';
import { canControlToken } from './permissions';
import { offerRests, restingCharacters } from './restOffers';
import { CHECK_MINUTES, encounterChecks, encounterTable, ENCOUNTER_TABLE_NAME, lightsBurning, rollCheck } from './timePassing';
import { clearPace } from './travelPace';
// Cycles (each reaches a file that imports this one), used at call time only.
import { endUnconsciousBy, layUnconscious } from './bindingConditions';
import { shownMap } from './stealth';
import { passHours } from './travelDay';
import { campaignEffectsMode } from './effects';
import { memberSent } from './forcedMove';
import { resendInitiativeState } from './initiative';
import { campaignSettings, changeEconomy, incapacitatedRefusal, mapTokens, modeOf, spendsSlot, surpriseRefusal, type EconomyActor, type Outcome } from './turnEconomy';

const refuse = (error: string) => ({ ok: false as const, error });

/** What keeps a sleeper unconscious in a fight. A rest that is finished ends it, should anything have left it standing. */
export const ASLEEP = {
  name: 'Asleep',
  source: { kind: 'condition', name: 'Sleep in a long rest' },
  modifiers: [{ kind: 'condition', condition: 'unconscious' }],
  duration: { until: 'long' },
  tone: 'harmful',
} as const satisfies Effect;

interface Named { characterId: string; name: string }
/** The broken rest as the GMs are told it. */
export interface NightView { restMinutes: number; restedMinutes: number; /** The minutes of strain since. At 60 the rest is over. */ brokenMinutes: number; /** What broke it off. */ by?: NightCause; /** A fight has come since. */ fought?: true; awake: Named[]; asleep: Named[] }
/** Who can stand watch in a rest that begins now. `hidden`: its tokens on the table's map are kept from the players. */
interface CanWatch extends Named { hidden?: true }
/** `rest.night`: to the GMs alone; `night` null where no rest waits. */
export interface NightTold { night: NightView | null; canWatch: CanWatch[] }

/** Who rests, by name. */
const restersOf = async (campaignId: string) => (await restingCharacters(campaignId)).sort((a, b) => a.name.localeCompare(b.name));

const nightMinutes = (rules: unknown): number => restMinutes(tableRulesOf(rules).restVariant, 'long');

async function viewOf(campaignId: string, night: Night): Promise<NightView> {
  // In a fight the effect says who sleeps.
  const [resting, { rules }, fighting] = await Promise.all([restersOf(campaignId), campaignSettings(campaignId), endUnconsciousBy(campaignId, null, ASLEEP, true)]);
  const sleeping = new Set([...night.asleep, ...fighting]);
  const named = (asleep: boolean) => resting.filter((c) => sleeping.has(c.id) === asleep).map((c) => ({ characterId: c.id, name: c.name }));
  return { restMinutes: nightMinutes(rules), restedMinutes: night.rested, brokenMinutes: Math.floor(night.broken), ...(night.by && { by: night.by }), ...(night.fought && { fought: true }), awake: named(false), asleep: named(true) };
}

async function nightTold(campaignId: string): Promise<NightTold> {
  const [{ night }, resting, map] = await Promise.all([beforeFight(campaignId), restersOf(campaignId), shownMap(campaignId)]);
  const canWatch = resting.map((c): CanWatch => {
    const own = map?.tokens.filter((t) => t.characterId === c.id) ?? [];
    return { characterId: c.id, name: c.name, ...(own.length > 0 && own.every((t) => t.visible === false) && { hidden: true as const }) };
  });
  return { night: night ? await viewOf(campaignId, night) : null, canWatch };
}

/** Tell the GMs how the broken rest stands. */
async function tellNight(campaignId: string): Promise<void> {
  const view = await nightTold(campaignId);
  await toGms(campaignId, 'rest.night', (s) => s.emit('rest.night', view));
}

/** Send it to a GM's page that asks for the order, also where no rest waits, for who can stand watch; nothing to anybody else. */
export async function resendNight(campaignId: string, socket: { campaignId?: string; role?: string; emit(event: string, payload: unknown): unknown }): Promise<void> {
  if (socket.role !== 'GM') return;
  const view = await nightTold(campaignId);
  if (socket.campaignId === campaignId && socket.role === 'GM') socket.emit('rest.night', view);
}

// ── The rest ──

/** A night waits: beginning another gives up what was rested, so a request sent again does nothing. */
const ONE_WAITS = 'A long rest waits to go on. Begin another in its place?';
export const NO_REST_WAITS = 'No long rest waits to go on: begin one';
/** Campaigns whose night passes or ends now: a second press meanwhile would pass it twice, or pass one that is over. */
const passing = new Set<string>();
const PASSING = 'The night is passing already';

const list = (names: readonly string[]) => names.join(', ');

/** `time.pass` of a long rest with a watch, or of one that goes on: to its end, or to the next encounter, where the answer has `night` and no cards were offered. */
export async function passNight(io: Server, member: { campaignId: string; userId: string }, rules: unknown, data: { watch?: string[][]; resume?: true; anyway?: true }): Promise<{ ok: true; ended: number; offered?: number; night?: NightView } | { ok: false; error: string; /** Goes on with `anyway`. */ anyway?: true }> {
  const { campaignId, userId } = member;
  if (getState(campaignId).active) return refuse('A fight is running: the rest goes on once it has ended');
  if (passing.has(campaignId)) return refuse(PASSING);
  passing.add(campaignId);
  try {
    const resting = await restersOf(campaignId);
    if (data.watch?.flat().some((id) => !resting.some((c) => c.id === id))) return refuse('Only a player\'s character that rests here can be on watch');
    const waits = (await beforeFight(campaignId)).night;
    if (data.resume && !waits) return refuse(NO_REST_WAITS);
    if (waits && !data.resume && !data.anyway) return { ...refuse(ONE_WAITS), anyway: true };
    const broken = data.resume ? waits : undefined;
    await clearPace(campaignId);
    if (waits && !broken) await endNight(campaignId);

    const length = nightMinutes(rules);
    const turns = data.watch ?? broken?.turns ?? [];
    let rested = broken?.rested ?? 0;
    const table = encounterChecks(length) > 0 ? await encounterTable(campaignId) : null;
    for (let check = broken?.checked ?? 0; table && check < encounterChecks(length); check += 1) {
      const from = check * CHECK_MINUTES;
      const at = from + rollDice(`1d${Math.min(CHECK_MINUTES, length - from)}`).total - 1;
      const { text, comesUp, by } = await rollCheck(campaignId, userId, table);
      const watching = turns[Math.floor(at / (length / turns.length))] ?? [];
      const [awake, asleep] = [true, false].map((on) => resting.filter((c) => watching.includes(c.id) === on));
      const who = `${awake.length ? `Awake: ${list(awake.map((c) => c.name))}.` : 'Nobody is on watch.'}${asleep.length ? ` Asleep: ${list(asleep.map((c) => c.name))}.` : ''}`;
      const say = (more = '') => tellGms(campaignId, ENCOUNTER_TABLE_NAME, `${ENCOUNTER_TABLE_NAME}: ${text}. After ${at === 0 ? 'the first minute' : clock(at)} of the long rest. ${who}${more}`);
      if (!comesUp) { await say(); continue; }
      const part = Math.max(0, at - rested);
      const { calendar } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { calendar: true } });
      rested += part;
      const waiting = { at: Date.now(), minutes: part, lights: await lightsBurning(campaignId) };
      let night!: Night;
      // Kept before the date moves: the players are not told. What waits since an earlier break goes on waiting.
      await changeBeforeFight(campaignId, (now) => {
        const held = broken && now.night?.held;
        night = { by, held: { ...held, date: held ? held.date : gameDateOf(calendar), userId, waiting: [...(held?.waiting ?? []), waiting] }, turns, rested, broken: now.night?.broken ?? 0, checked: check + 1, asleep: asleep.map((c) => c.id) };
        return { ...now, night };
      });
      await passCalendar(campaignId, part);
      // A fight that started meanwhile found nobody asleep.
      const fight = getState(campaignId);
      if (fight.active) await sleepersIntoFight(campaignId, fight.combatants);
      await say(' The long rest is broken.');
      await tellNight(campaignId);
      return { ok: true, ended: 0, night: await viewOf(campaignId, night) };
    }
    // All that waited passes with the rest of it, as one night: what came in between would tell the players that it was broken.
    let released: Releasing | undefined;
    await endNight(campaignId, { release: (taken) => { released = taken; } });
    let ended = 0;
    // Also after a failure, as where the clock is let go by itself (services/calendar.ts passHeld).
    try { ended = await passHours(campaignId, userId, length - rested, 'long', { over: true, held: released?.held }); } finally { if (released) await releasePassed(campaignId, released.id); }
    await passCalendar(campaignId, length - rested);
    return { ok: true, ended, offered: await offerRests(io, campaignId, 'long') };
  } finally {
    passing.delete(campaignId);
  }
}

/** "2 hours and 10 minutes". */
function clock(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return [...(hours ? [durationWords(hours * 60)] : []), ...(rest ? [durationWords(rest)] : [])].join(' and ');
}

/** No rest waits any more, and what waited with it passes, or goes to `release`. `held: false`: only where its hour is no secret. Never throws. */
export async function endNight(campaignId: string, { held = true, release }: { held?: boolean; release?: (released: Releasing) => void } = {}): Promise<void> {
  await bestEffort('rest.night', async () => {
    if (await changeBeforeFight(campaignId, ({ night, ...rest }) => (night && (held || !night.held) ? rest : null), release)) await tellNight(campaignId);
  });
}

/** Time passed beside a broken rest (`minutes`), or another rest took its place (null). Called for every time that passes: outside a fight all are awake by then. Never throws. */
export async function strainNight(campaignId: string, minutes: number | null, allWake = !getState(campaignId).active): Promise<void> {
  await bestEffort('rest.night', async () => {
    if (minutes === null) return endNight(campaignId);
    let over = false;
    const changed = await changeBeforeFight(campaignId, ({ night, ...rest }) => {
      if (!night) return null;
      const broken = night.broken + minutes;
      over = longRestInterrupted(broken / 60).restart;
      return over ? rest : { ...rest, night: { ...night, broken, ...(allWake && { asleep: [] }) } };
    });
    if (!changed) return;
    if (over) await tellGms(campaignId, 'Long rest', 'The long rest was broken for an hour or more: it starts over.');
    await tellNight(campaignId);
  });
}

// ── The sleepers ──

/** A fight runs, and these tokens are in it: what waited passes, everybody may know the time, and then who of them sleeps is unconscious. Never throws: the fight has started. */
export async function sleepersIntoFight(campaignId: string, combatants: ReadonlyArray<{ characterId: string | null }>): Promise<void> {
  await bestEffort('rest.sleepers', async () => {
    await releaseClock(campaignId);
    await changeBeforeFight(campaignId, (now) => (now.night && !now.night.fought ? { ...now, night: { ...now.night, fought: true } } : null));
    const { night } = await beforeFight(campaignId);
    const ids = [...new Set(combatants.flatMap((c) => c.characterId ?? []))].filter((id) => night?.asleep.includes(id));
    if (ids.length === 0) return;
    const characters = await prisma.character.findMany({ where: { id: { in: ids }, campaignId }, select: { id: true, userId: true, npc: true, name: true } });
    const byHand = (await campaignEffectsMode(campaignId)) === 'manual';
    const laid: string[] = [];
    for (const c of characters) {
      if (!byHand && (await layUnconscious(campaignId, c, ASLEEP))) laid.push(c.id);
      else await tellGms(campaignId, 'Asleep', `${c.name} is asleep: unconscious and prone until it takes damage or another creature spends an action to wake it. Set both by hand.`, undefined, { characterId: c.id });
    }
    await changeBeforeFight(campaignId, (now) => (now.night && laid.length > 0 ? { ...now, night: { ...now.night, asleep: now.night.asleep.filter((id) => !laid.includes(id)) } } : null));
  });
}

/** These characters wake, or every one that sleeps: who did. */
async function wake(campaignId: string, ids: readonly string[] | null): Promise<string[]> {
  const wakes = (id: string) => ids === null || ids.includes(id);
  let woken: string[] = [];
  const changed = await changeBeforeFight(campaignId, (now) => {
    woken = now.night?.asleep.filter(wakes) ?? [];
    return woken.length > 0 ? { ...now, night: { ...now.night!, asleep: now.night!.asleep.filter((id) => !wakes(id)) } } : null;
  });
  const ended = await endUnconsciousBy(campaignId, ids, ASLEEP);
  if (changed || ended.length > 0) await tellNight(campaignId);
  return [...new Set([...woken, ...ended])];
}

/** A character took damage: it is awake. True where it slept. Never throws: the damage is done. */
export async function wakeOnDamage(campaignId: string, characterId: string): Promise<boolean> {
  let slept = false;
  await bestEffort('rest.wake', async () => { slept = (await wake(campaignId, [characterId])).length > 0; });
  return slept;
}

/** The fight is over after so many rounds: whoever slept through it is awake, and the rest it broke has worn down by its length. */
export async function nightAfterFight(campaignId: string, rounds: number): Promise<void> {
  await bestEffort('rest.wake', async () => { await endUnconsciousBy(campaignId, null, ASLEEP); });
  await strainNight(campaignId, rounds / 10, true);
}

let unhook: (() => void) | null = null;
/** A fight whose last combatant was deleted is over as one the DM ends; once per process. */
export function registerNightHooks(): void {
  unhook ??= onFightEmptied((campaignId, rounds) => inBackground('rest.wake', () => nightAfterFight(campaignId, rounds)));
}

const NOT_ASLEEP = 'That creature is not asleep';
/** How near a creature must be to shake another awake. */
const WAKE_FT = 5;

/**
 * `rest.wake`: the DM wakes one sleeper or, naming none, all, and with `end` nobody goes on with the rest. With `tokenId` that creature does it: it is beside the sleeper, and in a fight it takes
 * its action by the rule of the other standard actions. A player names a creature of theirs, and can wake only whom they are told is asleep,
 * which nobody is before the fight.
 */
export async function wakeSleeper(io: Server, actor: EconomyActor, data: RestWake): Promise<Outcome<{ woken: string[]; warning?: string }>> {
  const { campaignId } = actor;
  const gm = actor.role === 'GM';
  const { characterId, tokenId } = data;
  if (data.end) {
    if (!gm) return refuse('Only the DM can end the night');
    if (getState(campaignId).active) return refuse('A fight is running: end it first');
    if (passing.has(campaignId)) return refuse(PASSING);
    passing.add(campaignId);
    try {
      const woken = await wake(campaignId, null);
      await endNight(campaignId);
      return { ok: true, woken };
    } finally {
      passing.delete(campaignId);
    }
  }
  if (!characterId) return gm ? { ok: true, woken: await wake(campaignId, null) } : refuse('Name the creature to wake');
  const inFight = await endUnconsciousBy(campaignId, [characterId], ASLEEP, true);
  if (inFight.length === 0 && !(gm && (await beforeFight(campaignId)).night?.asleep.includes(characterId))) return refuse(NOT_ASLEEP);
  let warning: string | undefined;
  if (tokenId) {
    const placed = await placedTokens(campaignId);
    const helper = placed.find((p) => p.token.id === tokenId);
    const sleeper = helper && placed.find((p) => p.mapId === helper.mapId && p.token.characterId === characterId);
    const mine = helper && canControlToken(actor.role, helper.token, actor.userId) && (gm || (await memberSent(campaignId, actor, tokenId)));
    if (!helper || !mine || helper.token.type === 'object' || helper.token.characterId === characterId) return refuse('Another creature of yours has to wake it');
    if (!sleeper || (!gm && !(await memberSent(campaignId, actor, sleeper.token.id)))) return refuse(`It has to be within ${WAKE_FT} feet`);
    const map = await mapTokens(campaignId, helper.mapId, true);
    if (!map || tokenDistanceFt(helper.token, sleeper.token, map) > WAKE_FT) return refuse(`It has to be within ${WAKE_FT} feet`);
    const { automation, rules } = await campaignSettings(campaignId);
    const state = getState(campaignId);
    const combatant = state.active ? state.combatants.find((c) => c.tokenId === tokenId) : undefined;
    const surprised = surpriseRefusal(combatant, rules, 'act');
    if (surprised) return refuse(surprised);
    const able = await incapacitatedRefusal(campaignId, actor.role, helper.token);
    if (able.refusal) return refuse(able.refusal);
    warning = able.warning;
    if (combatant && spendsSlot(modeOf(automation, 'standardActions'), undefined)) {
      const spent = changeEconomy(campaignId, tokenId, (e) => (e.action ? 'The action is used this turn.' : { ...e, action: true }));
      if (!spent.ok) return spent;
      await resendInitiativeState(io, campaignId);
    }
  } else if (!gm) return refuse('Name your creature that wakes it');
  return { ok: true, woken: await wake(campaignId, [characterId]), ...(warning && { warning }) };
}
