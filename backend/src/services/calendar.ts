// Added for Mistwarden on 2027-01-01.
/**
 * The campaign's in-game date (Campaign.calendar, utils/calendar.ts): moved on wherever the DM lets time pass (`time.pass`,
 * a travel day, the days between adventures), where a calendar is kept. Every member is told, as `calendar.updated`.
 *
 * While a broken night waits (services/nightWatch.ts) the DMs' date alone moves, as its hour tells of an encounter: the players keep the date they
 * had, in what a page loads with too, and for everything that counts time the minutes wait (HeldClock). They pass once a fight begins, the night is over,
 * the DM sets a date or the group sees a creature on its map, and the players are told the date then. A night that goes on passes as one.
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { advanceDate, gameDateOf } from '../utils/calendar';
import { toJson } from '../utils/prisma-json';
// A cycle (itemLore.ts reaches this file), used at call time only.
import { restMinds } from './itemLore';
import type { Token } from '../websocket/shared';
import { bestEffort, broadcastToCampaign } from '../websocket/utils';
import { beforeFight, changeBeforeFight, releasePassed, type BeforeFight, type HeldClock, type Releasing } from './beforeFight';
import { toGms } from './falls';
import { playedAmong } from './fogCover';
// Cycles, used at call time only.
import { seenBy } from './effects';
import { lightsBurning } from './timePassing';
import { passHours } from './travelDay';

export function sendCalendar(campaignId: string, stored: unknown): void {
  broadcastToCampaign(campaignId, 'calendar.updated', { campaignId, calendar: gameDateOf(stored) });
}

/** A later day than before has its dawn: what may be done again then may (services/itemLore.ts). Never throws. */
export async function dawnAfter(campaignId: string, before: unknown, after: unknown): Promise<void> {
  const [was, now] = [gameDateOf(before), gameDateOf(after)];
  if (was && now && now.day > was.day) await bestEffort('calendar.dawn', () => restMinds(campaignId));
}

/** `minutes` have passed. Never throws: the time has passed. */
export async function passCalendar(campaignId: string, minutes: number): Promise<void> {
  if (minutes < 1) return;
  await bestEffort('calendar.passed', async () => {
    const moved = await prisma.$transaction(async (tx) => {
      // The row is held, so two passes of time at once both count.
      await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
      const date = gameDateOf((await tx.campaign.findUnique({ where: { id: campaignId }, select: { calendar: true } }))?.calendar);
      if (!date) return null;
      const next = advanceDate(date, minutes);
      await tx.campaign.update({ where: { id: campaignId }, data: { calendar: toJson(next) }, select: { id: true } });
      return { was: date, next };
    });
    if (!moved) return;
    // A held clock's dawn waits with its hours (passHeld).
    if (await heldClock(campaignId)) return toGms(campaignId, 'calendar.updated', (s) => s.emit('calendar.updated', { campaignId, calendar: moved.next }));
    sendCalendar(campaignId, moved.next);
    await dawnAfter(campaignId, moved.was, moved.next);
  });
}

// ── What the players know of it ──

const heldClock = async (campaignId: string): Promise<HeldClock | undefined> => (await beforeFight(campaignId)).night?.held;

/** `minutes` pass on the DM's date alone where the clock is held: they wait for the rest. True where they do. */
export async function holdMinutes(campaignId: string, minutes: number): Promise<boolean> {
  if (!(await heldClock(campaignId))) return false;
  const waiting = { at: Date.now(), minutes, lights: await lightsBurning(campaignId) };
  return changeBeforeFight(campaignId, ({ night, ...rest }) => (night?.held ? { ...rest, night: { ...night, held: { ...night.held, waiting: [...night.held.waiting, waiting] } } } : null));
}

const minutesOf = (held: HeldClock | undefined): number => (held?.waiting ?? []).reduce((sum, w) => sum + w.minutes, 0);
/** The minutes that wait to pass. */
export const minutesWaiting = async (campaignId: string): Promise<number> => minutesOf(await heldClock(campaignId));

/** A sheet took a long rest: the minutes that wait were before it, and do not count as time since (services/longRest.ts). Never throws. */
export async function restedWhileHeld(campaignId: string, characterId: string): Promise<void> {
  await bestEffort('calendar.rested', async () => {
    await changeBeforeFight(campaignId, ({ night, ...rest }) => (night?.held ? { ...rest, night: { ...night, held: { ...night.held, rested: { ...night.held.rested, [characterId]: minutesOf(night.held) } } } } : null));
  });
}

/** What waited may pass, and the players know the time. Nothing where they do. Never throws. */
export async function releaseClock(campaignId: string): Promise<void> {
  await bestEffort('calendar.released', async () => {
    await changeBeforeFight(campaignId, ({ night, ...rest }) => {
      if (!night?.held) return null;
      const { held: _held, ...known } = night;
      return { ...rest, night: known };
    });
  });
}

/**
 * These tokens of a map were shown by hand, put down or came out of the painted fog: where a player is sent one that is a creature of the DM's, on the map
 * the group is on, what waited may pass. Asked of the stored map by the rule that sends it (services/effects.ts seenBy: fog, walls, light, invisibility), as
 * a date that moves would tell of a creature nobody sees. One who walks into sight of it later lets nothing pass: the fight or the end of the night does. Never throws.
 */
export async function releaseAsSeen(campaignId: string, mapId: string, tokens: readonly Token[]): Promise<void> {
  await bestEffort('calendar.seen', async () => {
    const shown = tokens.filter((t) => t.visible !== false && t.type !== 'object');
    if (shown.length === 0 || !(await heldClock(campaignId))) return;
    if ((await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }))?.currentMapId !== mapId) return;
    const played = await playedAmong(campaignId, shown);
    const creatures = shown.filter((t) => !played(t));
    if (creatures.length === 0) return;
    const players = await prisma.campaignMembership.findMany({ where: { campaignId, role: 'PLAYER' }, select: { userId: true, role: true } });
    const seen = await seenBy(campaignId, players);
    if (creatures.some((t) => [...seen.values()].some((s) => s.sent.has(t.id)))) await releaseClock(campaignId);
  });
}

/** The clock was let go: its minutes pass for all but the date, which they have passed for, and everybody is told that. Never throws. */
export async function passHeld(campaignId: string, { id, held }: Releasing): Promise<void> {
  const { date, userId } = held;
  // Also after a failure, which is logged: passed again at every start, what did pass would count each time.
  await bestEffort('calendar.held', async () => { try { await passHours(campaignId, userId, 0, 'long', { over: false, held }); } finally { await releasePassed(campaignId, id); } });
  await bestEffort('calendar.told', async () => {
    const now = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { calendar: true } }))?.calendar;
    sendCalendar(campaignId, now);
    await dawnAfter(campaignId, date, now);
  });
}

/**
 * At the start of the server: what was let go before it stopped and had not passed. Never throws.
 * shortcut: a clock whose hours had passed in part passes them whole, as each thing that runs with time writes on its own.
 */
export async function passReleased(): Promise<void> {
  await bestEffort('calendar.unpassed', async () => {
    for (const { id, beforeFight: kept } of await prisma.campaign.findMany({ where: { beforeFight: { not: Prisma.DbNull } }, select: { id: true, beforeFight: true } })) {
      for (const released of (kept as BeforeFight | null)?.releasing ?? []) await passHeld(id, released);
    }
  });
}

/** The dates a player's answer has in place of the stored ones, by campaign. */
export async function heldDates(campaignIds: readonly string[]): Promise<Map<string, HeldClock['date']>> {
  const rows = await prisma.campaign.findMany({ where: { id: { in: [...campaignIds] } }, select: { id: true, beforeFight: true } });
  return new Map(rows.flatMap((r) => { const held = (r.beforeFight as BeforeFight | null)?.night?.held; return held ? [[r.id, held.date] as const] : []; }));
}
