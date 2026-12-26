/**
 * How a session ends, by hand (routes/campaigns.ts) or by itself once nothing
 * has happened at the table for the campaign's `endSessionAfterHours`.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { toJson } from '../utils/prisma-json';
import { broadcastToCampaign, sendSystemMessage } from '../websocket/utils';
import { syncStandIns } from './standIn';
import { closeUnanswered } from './unansweredCards';
import { captureGameState, openSession, withSessionsHeld } from './sessionState';

/** Write the end of a session. The caller holds the campaign (withSessionsHeld). */
export async function closeSession(
  tx: Prisma.TransactionClient,
  campaignId: string,
  sessionId: string,
  data: Prisma.SessionUpdateInput,
): Promise<void> {
  await tx.session.update({ where: { id: sessionId }, data });
  // INACTIVE: the session formally ended, not just paused.
  await tx.campaign.update({ where: { id: campaignId }, data: { status: 'INACTIVE' } });
}

/** Tell the table a session has ended, once the hold is let go. */
export async function announceSessionEnded(
  campaignId: string,
  session: { id: string; sessionNumber: number },
  text: string,
  stateSaved: boolean,
): Promise<void> {
  const ids = { sessionId: session.id, sessionNumber: session.sessionNumber };
  await syncStandIns(campaignId);
  await sendSystemMessage(campaignId, text, { ...ids, action: 'session.ended', stateSaved });
  // So all connected clients update campaign status to INACTIVE.
  broadcastToCampaign(campaignId, 'session.ended', ids);
  await closeUnanswered(new Date(), campaignId);
}

/**
 * The last thing that happened at the table since the session began: a chat or
 * system message (every start, pause, resume and reopen sends one), a roll,
 * an attack or its damage, a sheet of the campaign, the current map (a token
 * moved) or the initiative tracker. An open tab writes none of these.
 */
async function lastActivity(
  db: Prisma.TransactionClient,
  campaignId: string,
  startedAt: Date,
): Promise<Date> {
  const where = { campaignId };
  const campaign = await db.campaign.findUniqueOrThrow({
    where: { id: campaignId },
    select: { lastPlayedAt: true, combatChangedAt: true, currentMap: { select: { updatedAt: true } } },
  });
  const message = await db.message.findFirst({ where, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  const roll = await db.diceRoll.findFirst({ where, orderBy: { rolledAt: 'desc' }, select: { rolledAt: true } });
  const combat = await db.combatEvent.findFirst({ where, orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } });
  const sheet = await db.character.findFirst({ where, orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } });
  const times = [
    startedAt,
    campaign.lastPlayedAt,
    campaign.combatChangedAt,
    campaign.currentMap?.updatedAt,
    message?.createdAt,
    roll?.rolledAt,
    combat?.updatedAt,
    sheet?.updatedAt,
  ];
  return new Date(Math.max(...times.map((time) => time?.getTime() ?? 0)));
}

/**
 * End every open session, running or paused, that has been quiet too long, at
 * the time of its last activity. Safe to run in several servers at once: each
 * ending is decided and written under the campaign's row lock. `only` limits
 * the check to one campaign (tests share a database). Cards nobody answered
 * for a day close with it, session or none.
 */
export async function endForgottenSessions(now: Date = new Date(), only?: string): Promise<void> {
  const quiet = (last: Date, hours: number) => now.getTime() - last.getTime() >= hours * 3_600_000;
  const open = await prisma.session.findMany({
    where: { campaignId: only, endedAt: null, campaign: { endSessionAfterHours: { gt: 0 } } },
    select: { campaignId: true, startedAt: true, campaign: { select: { endSessionAfterHours: true } } },
    // openSession's pick, should an older version have left two.
    orderBy: { startedAt: 'desc' },
    distinct: ['campaignId'],
  });
  for (const { campaignId, startedAt, campaign } of open) {
    try {
      // The first look holds nothing: a session in play stops here.
      if (!quiet(await lastActivity(prisma, campaignId, startedAt), campaign.endSessionAfterHours)) continue;
      const ended = await withSessionsHeld(campaignId, async (tx) => {
        const session = await openSession(tx, campaignId);
        const setting = await tx.campaign.findUnique({ where: { id: campaignId }, select: { endSessionAfterHours: true } });
        const hours = setting?.endSessionAfterHours;
        if (!session || !hours) return null;
        // Once more, held: a roll or a message may have come in since.
        const last = await lastActivity(tx, campaignId, session.startedAt);
        if (!quiet(last, hours)) return null;
        const savedState = toJson(await captureGameState(campaignId, session.id, tx));
        await closeSession(tx, campaignId, session.id, { endedAt: last, savedState });
        return { session, hours };
      });
      if (ended) {
        await announceSessionEnded(
          campaignId,
          ended.session,
          `Session ${ended.session.sessionNumber} ended by itself after ${ended.hours} hours without play.`,
          true,
        );
      }
    } catch (err) {
      logger.error('Could not end a forgotten session', { campaignId, err });
    }
  }
  await closeUnanswered(now, only);
}
