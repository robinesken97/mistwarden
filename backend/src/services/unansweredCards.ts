/**
 * The cards that wait for the DM or a player (an event's Apply, its saves, its damage; a trigger that went off) and that
 * nobody answered: older than the end of the campaign's last session, or than a day, they close as "not answered".
 * Nothing is rolled and nothing lands. An event stays in the log at its stage, marked `unanswered`; a trigger passes as by a Skip.
 */

import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import type { CombatEvent } from '../utils/rules/effects/combatEvent';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import { resolveTrigger } from './areaTriggers';
import { oneAtATime, readEvent, sendCombatEvent } from './combatEvents';
import { endOffer, eventOffers } from './reactions';

const DAY_MS = 24 * 3_600_000;

/** Close what is past its time in every campaign, or in `only`. */
export async function closeUnanswered(now: Date = new Date(), only?: string): Promise<void> {
  await bestEffort('cards.unanswered', async () => {
    const io = getSocketInstance();
    // shortcut: what a server that was off for a week left open older than that stays as it is; a reload brings none of it back (openCombatEvents, openSavePrompts).
    const since = new Date(now.getTime() - 7 * DAY_MS);
    const ended = new Map((await prisma.session.groupBy({ by: ['campaignId'], where: { campaignId: only, endedAt: { gte: since } }, _max: { endedAt: true } }))
      .map((s) => [s.campaignId, s._max.endedAt?.getTime() ?? 0]));
    const past = (row: { campaignId: string; createdAt: Date }) => row.createdAt.getTime() <= Math.max(now.getTime() - DAY_MS, ended.get(row.campaignId) ?? 0);

    const open = await prisma.combatEvent.findMany({
      where: { campaignId: only, createdAt: { gte: since }, OR: (['rolled', 'awaitingReaction', 'resolved'] as const).map((stage) => ({ data: { path: ['stage'], equals: stage } })) },
      select: { id: true, campaignId: true, createdAt: true, updatedAt: true, data: true },
    });
    // In JS: a `NOT` on a JSON path drops the rows without it. One that waits before its roll has no card but the reactions', which time out.
    const waits = ({ data }: { data: unknown }) => { const event = data as Partial<CombatEvent>; return !event.unanswered && !event.announced; };
    for (const { id, campaignId, updatedAt } of open.filter((row) => past(row) && waits(row))) {
      await bestEffort('combat.event unanswered', () => oneAtATime(id, async () => {
        const event = await readEvent(campaignId, id);
        // Answered meanwhile.
        if (!event || event.stage === 'applied' || event.announced) return;
        event.unanswered = true;
        // `updatedAt` stays: closing it is no play at the table (sessionEnd.ts lastActivity).
        await prisma.combatEvent.update({ where: { id }, data: { data: toJson(event), updatedAt } });
        for (const card of eventOffers(campaignId, id)) await endOffer(io, card.id, 'skip', 'timeout');
        await sendCombatEvent(io, campaignId, event);
      }));
    }

    const triggers = await prisma.triggerCard.findMany({ where: { campaignId: only }, select: { id: true, campaignId: true, createdAt: true } });
    for (const { id, campaignId } of triggers.filter(past)) {
      await bestEffort('trigger.unanswered', async () => { await resolveTrigger(io, { campaignId, role: 'GM' }, id, 'skip'); });
    }
  });
}
