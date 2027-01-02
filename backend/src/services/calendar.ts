// Added for Mistwarden on 2027-01-01.
/**
 * The campaign's in-game date (Campaign.calendar, utils/calendar.ts): moved on wherever the DM lets time pass (`time.pass`,
 * a travel day, the days between adventures), where a calendar is kept. Every member is told, as `calendar.updated`.
 *
 * While a broken night waits (services/nightWatch.ts) the new time is the DMs' alone, as its hour tells of an encounter: the players keep the date they
 * had, in what a page loads with too, and what is left of their effects and lights is said as of then. They are told once the night goes on or is over, a fight begins,
 * the DM sets a date or shows a creature on the map.
 * shortcut: an effect or a light that runs out in those hours still ends for them; hold its end too if a table minds.
 */

import { prisma } from '../config/database';
import { advanceDate, gameDateOf } from '../utils/calendar';
import { toJson } from '../utils/prisma-json';
import { bestEffort, broadcastToCampaign, getSocketInstance } from '../websocket/utils';
import { beforeFight, changeBeforeFight, type BeforeFight, type HeldClock } from './beforeFight';
import { toGms } from './falls';
// Cycles, used at call time only.
import { sendEffectsState } from './effects';
import { tellBurning } from './timePassing';

export function sendCalendar(campaignId: string, stored: unknown): void {
  broadcastToCampaign(campaignId, 'calendar.updated', { campaignId, calendar: gameDateOf(stored) });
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
      return next;
    });
    if (!moved) return;
    if (await heldClock(campaignId)) await toGms(campaignId, 'calendar.updated', (s) => s.emit('calendar.updated', { campaignId, calendar: moved }));
    else sendCalendar(campaignId, moved);
  });
}

// ── What the players know of it ──

const heldClock = async (campaignId: string): Promise<HeldClock | undefined> => (await beforeFight(campaignId)).night?.held;

/** `minutes` are about to pass: what the players are told runs behind by them where the clock is held. */
export async function holdMinutes(campaignId: string, minutes: number): Promise<void> {
  await changeBeforeFight(campaignId, ({ night, ...rest }) => (night?.held ? { ...rest, night: { ...night, held: { ...night.held, minutes: night.held.minutes + minutes } } } : null));
}

/** The players may know the time. Nothing where they do. Never throws. */
export async function releaseClock(campaignId: string): Promise<void> {
  await bestEffort('calendar.released', async () => {
    await changeBeforeFight(campaignId, ({ night, ...rest }) => {
      if (!night?.held) return null;
      const { held: _held, ...known } = night;
      return { ...rest, night: known };
    });
  });
}

/** Everybody is told the time as it is, and what is left of effects and lights. Never throws. */
export async function tellClock(campaignId: string): Promise<void> {
  await bestEffort('calendar.told', async () => {
    sendCalendar(campaignId, (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { calendar: true } }))?.calendar);
    await sendEffectsState(getSocketInstance(), campaignId);
    await tellBurning(getSocketInstance(), campaignId);
  });
}

/** The minutes an effect or a light is said to last longer to somebody who is not told the time; `since`: one that began later is not. */
export async function minutesHeld(campaignId: string): Promise<{ minutes: number; since: number }> {
  const held = await heldClock(campaignId);
  return { minutes: held?.minutes ?? 0, since: held?.at ?? 0 };
}

/** The dates a player's answer has in place of the stored ones, by campaign. */
export async function heldDates(campaignIds: readonly string[]): Promise<Map<string, HeldClock['date']>> {
  const rows = await prisma.campaign.findMany({ where: { id: { in: [...campaignIds] } }, select: { id: true, beforeFight: true } });
  return new Map(rows.flatMap((r) => { const held = (r.beforeFight as BeforeFight | null)?.night?.held; return held ? [[r.id, held.date] as const] : []; }));
}
