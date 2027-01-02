// Added for Mistwarden on 2027-01-01.
/**
 * The campaign's in-game date (Campaign.calendar, utils/calendar.ts): moved on wherever the DM lets time pass (`time.pass`,
 * a travel day, the days between adventures), where a calendar is kept. Every member is told, as `calendar.updated`: the
 * date is no secret.
 */

import { prisma } from '../config/database';
import { advanceDate, gameDateOf } from '../utils/calendar';
import { toJson } from '../utils/prisma-json';
// A cycle (itemLore.ts reaches this file), used at call time only.
import { restMinds } from './itemLore';
import { bestEffort, broadcastToCampaign } from '../websocket/utils';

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
    sendCalendar(campaignId, moved.next);
    await dawnAfter(campaignId, moved.was, moved.next);
  });
}
