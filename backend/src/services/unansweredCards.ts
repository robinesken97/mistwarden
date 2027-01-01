/**
 * The cards that wait for the DM or a player (an event's Apply, its saves, its damage; a trigger that went off) and that
 * nobody answered: older than the end of the campaign's last session, or than a day, they close as "not answered".
 * Nothing is rolled and nothing lands. An event stays in the log at its stage, marked `unansweredAt`; a trigger passes as by a Skip.
 * shortcut: oneAtATime holds within one server process; with two, a card answered in one while the other closes it needs a row lock.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import type { CombatEventSent } from '../utils/rules/effects/combatEvent';
import { bestEffort, campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { resolveTrigger } from './areaTriggers';
import { closedUnanswered } from './combatEventView';
import { oneAtATime, pastCombatEvents, readEvent } from './combatEvents';
import { endOffer, eventOffers } from './reactions';

const DAY_MS = 24 * 3_600_000;
const OPEN_STAGES = (['rolled', 'awaitingReaction', 'resolved'] as const).map((stage) => ({ data: { path: ['stage'], equals: stage } }));

/**
 * Tell the table that this event closed. A player hears it as the copy they were last sent, never as they would see the event
 * today: a creature revealed or a map changed since would name it in an old line, or take their own hit from it. Who has no copy,
 * one who joined since too, hears nothing.
 */
async function tellClosed(io: Server, campaignId: string, row: { id: string; data: unknown; told: unknown; unansweredAt: Date | null }): Promise<void> {
  const told = (row.told ?? {}) as Record<string, CombatEventSent | null>;
  const gms = (await prisma.campaignMembership.findMany({ where: { campaignId, role: 'GM' }, select: { userId: true } })).map((m) => m.userId);
  const whole = (await pastCombatEvents(campaignId, { userId: '', role: 'GM' }, [row])).sent.get(row.id);
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    const { userId = '', role } = s as unknown as { userId?: string; role?: string };
    const copy = Object.hasOwn(told, userId) ? told[userId] : null;
    const sent = role === 'GM' ? gms.includes(userId) && whole : copy && closedUnanswered(copy);
    // Without the mark there is nothing new to tell them.
    if (sent && sent.unanswered) s.emit('combat.event', sent);
  }
}

/** Close one event that waits. */
async function closeEvent(io: Server, campaignId: string, id: string, now: Date): Promise<void> {
  await bestEffort('combat.event unanswered', () => oneAtATime(id, async () => {
    const event = await readEvent(campaignId, id);
    // Answered meanwhile. One that waits before its roll has no card but the reactions', which time out.
    if (!event || event.stage === 'applied' || event.announced) return;
    // `updatedAt` stays: closing it is no play at the table (sessionEnd.ts lastActivity).
    const { updatedAt } = await prisma.combatEvent.findUniqueOrThrow({ where: { id }, select: { updatedAt: true } });
    const row = await prisma.combatEvent.update({ where: { id }, data: { unansweredAt: now, updatedAt }, select: { id: true, data: true, told: true, unansweredAt: true } });
    for (const card of eventOffers(campaignId, id)) await endOffer(io, card.id, 'skip', 'timeout');
    await tellClosed(io, campaignId, row);
  }));
}

/** Close every event of this campaign that waits, whatever its age: the practice fight starts again. */
export async function closeOpenEvents(campaignId: string): Promise<void> {
  const open = await prisma.combatEvent.findMany({ where: { campaignId, unansweredAt: null, OR: OPEN_STAGES }, select: { id: true } });
  for (const { id } of open) await closeEvent(getSocketInstance(), campaignId, id, new Date());
}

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
      where: { campaignId: only, unansweredAt: null, createdAt: { gte: since }, OR: OPEN_STAGES },
      select: { id: true, campaignId: true, createdAt: true },
    });
    // One just made may be stored and still on its way to its own step (resolveRequest): it closes with the next sweep.
    const settled = (row: { createdAt: Date }) => now.getTime() - row.createdAt.getTime() >= 60_000;
    // Each is read on its own: a week of whole events is too much at once.
    for (const { id, campaignId } of open.filter((row) => past(row) && settled(row))) {
      await closeEvent(io, campaignId, id, now);
    }

    const triggers = await prisma.triggerCard.findMany({ where: { campaignId: only }, select: { id: true, campaignId: true, createdAt: true } });
    for (const { id, campaignId } of triggers.filter(past)) {
      await bestEffort('trigger.unanswered', async () => { await resolveTrigger(io, { campaignId, role: 'GM' }, id, 'skip'); });
    }
  });
}
