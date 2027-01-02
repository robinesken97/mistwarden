// Added for Mistwarden on 2027-01-01.
/**
 * The campaign's in-game date (Campaign.calendar, utils/calendar.ts): moved on wherever the DM lets time pass (`time.pass`,
 * a travel day, the days between adventures), where a calendar is kept. Every member is told, as `calendar.updated`.
 *
 * While a broken night waits (services/nightWatch.ts) the DMs' date alone moves, as its hour tells of an encounter: the players keep the date they
 * had, in what a page loads with too, and for everything that counts time the minutes wait (HeldClock). They pass once a fight begins, the night is over,
 * the DM sets a date or shows a creature on the group's map, and the players are told the date then. A night that goes on passes as one.
 */

import { prisma } from '../config/database';
import { advanceDate, gameDateOf } from '../utils/calendar';
import { toJson } from '../utils/prisma-json';
// A cycle (itemLore.ts reaches this file), used at call time only.
import { restMinds } from './itemLore';
import type { Token } from '../websocket/shared';
import { bestEffort, broadcastToCampaign } from '../websocket/utils';
import { beforeFight, changeBeforeFight, type BeforeFight, type HeldClock } from './beforeFight';
import { toGms } from './falls';
import { asHidden, FOG_SELECT, playedAmong } from './fogCover';
// Cycles, used at call time only.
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

/** The minutes that wait to pass. */
export const minutesWaiting = async (campaignId: string): Promise<number> => ((await heldClock(campaignId))?.waiting ?? []).reduce((sum, w) => sum + w.minutes, 0);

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
 * These tokens of a map have come into the players' view (shown by hand, put down, out of the painted fog): where one is a creature of the DM's on the map
 * the group is on, what waited may pass. Judged by what the players are sent (services/fogCover.ts), not by `visible` alone: a date that
 * moves would tell of a creature under the fog. Never throws.
 */
export async function releaseAsSeen(campaignId: string, mapId: string, tokens: readonly Token[]): Promise<void> {
  await bestEffort('calendar.seen', async () => {
    const shown = tokens.filter((t) => t.visible !== false && t.type !== 'object' && t.layer !== 'spirit');
    if (shown.length === 0 || !(await heldClock(campaignId))) return;
    const map = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMap: { select: { id: true, ...FOG_SELECT } } } }))?.currentMap;
    if (map?.id !== mapId) return;
    const played = await playedAmong(campaignId, shown);
    if ((await asHidden(campaignId, map, shown)).some((t) => t.visible !== false && !played(t))) await releaseClock(campaignId);
  });
}

/** The clock was let go: its minutes pass for all but the date, which they have passed for, and everybody is told that. Never throws. */
export async function passHeld(campaignId: string, { date, userId, waiting }: HeldClock): Promise<void> {
  await bestEffort('calendar.held', async () => { await passHours(campaignId, userId, 0, 'long', { over: false, waiting }); });
  await bestEffort('calendar.told', async () => {
    const now = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { calendar: true } }))?.calendar;
    sendCalendar(campaignId, now);
    await dawnAfter(campaignId, date, now);
  });
}

/** The dates a player's answer has in place of the stored ones, by campaign. */
export async function heldDates(campaignIds: readonly string[]): Promise<Map<string, HeldClock['date']>> {
  const rows = await prisma.campaign.findMany({ where: { id: { in: [...campaignIds] } }, select: { id: true, beforeFight: true } });
  return new Map(rows.flatMap((r) => { const held = (r.beforeFight as BeforeFight | null)?.night?.held; return held ? [[r.id, held.date] as const] : []; }));
}
