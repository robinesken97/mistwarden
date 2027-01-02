// ============================================
// Dice handlers: dice.roll, dice.hand, dice.clearHistory
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import { prisma } from '../../config/database';
import { DiceParserError } from '../../utils/dice-parser';
import logger from '../../utils/logger';
import { withinCeiling } from '../shared';
import { bestEffort } from '../utils';
import { rollForMember } from '../../services/dice';
import { controlsCharacter, fireShot, offerShot, type ItemActor } from '../../services/itemUse';
import { DiceHandSchema, DiceRollSchema } from '../../validators/dice';
import { spendRefusal } from '../../utils/featureSpend';
import { canRollDice } from '../../services/permissions';
import { ackFrom, refuseRequest } from '../ack';

/** What the ack of an attack roll says of its ammunition (services/itemUse.ts fireShot). The roll stands whatever becomes of it. */
async function firedBy(io: Server, data: unknown, roller: ItemActor) {
  const roll = DiceRollSchema.safeParse(data).data;
  if (roll?.kind !== 'attack' || !roll.shot || roll.extraD20 || roll.dieAction) return {};
  try {
    // Whoever controls the character fires its ammunition too, and is told nothing of it: a piece only suggested is offered to its player and the DM.
    const barred = await spendRefusal(roller, roll.shot.characterId, 'ammunition');
    if (barred && (barred.status === 404 || !(await controlsCharacter(roller, roll.shot.characterId)))) return {};
    const fired = await fireShot(roller, roll.shot.characterId, roll.shot.attack);
    if (barred) {
      const offer = fired?.ok && fired.offer;
      if (offer) void bestEffort('ammo.offer', () => offerShot(io, roller.campaignId, offer));
      return {};
    }
    return fired?.ok ? { ...(fired.warning && { warning: fired.warning }), ...(fired.offer && { ammo: fired.offer }) } : {};
  } catch (error) {
    logger.error('dice.roll ammunition failed', { err: error });
    return {};
  }
}

export function registerDiceHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * DICE.ROLL - User rolls dice
   * Validates expression, calculates result, saves to database, and broadcasts.
   * Under the per-user dice ceiling (SOCKET_CEILINGS). Answered through the
   * acknowledgement when one is passed (see ../ack.ts).
   * SECURITY: Uses server-authenticated socket.campaignId only.
   */
  socket.on('dice.roll', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) {
        refuse('Not authenticated to a campaign');
        return;
      }

      // Counted before anything else is checked, so a flood of rolls that
      // would be refused (malformed, or from a spectator) is held to the
      // same ceiling and does not draw an error apiece.
      if (!withinCeiling(socket, 'dice.roll', ack)) return;

      // Spectators watch: they may talk in chat, and they may not roll.
      if (!canRollDice(socket.role)) {
        refuse('Spectators cannot roll dice');
        return;
      }

      // The payload and the expression are checked in the service
      // (services/dice.ts), which the REST route shares.
      const outcome = await rollForMember(io, { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, data, socket);
      if (!outcome.ok) {
        refuse(outcome.error);
        return;
      }
      const { expression, result, secret } = outcome.roll;
      ack?.({ ok: true, id: outcome.roll.id, ...await firedBy(io, data, { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }) });

      logger.debug('dice.roll', { expression, result, userId: socket.userId, secret, campaignId: socket.campaignId });
    } catch (error) {
      logger.error('dice.roll failed', { err: error });
      refuse(error instanceof DiceParserError ? `Dice roll failed: ${error.message}` : 'Failed to roll dice');
    }
  });

  /**
   * DICE.HAND - the characters whose sheet has Roll real dice on here, all of them each time (services/realDice.ts). Sent as the
   * page joins and with each change; told to nobody. One that is not this member's to play counts for nothing.
   */
  socket.on('dice.hand', (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    if (!socket.campaignId) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
    if (!withinCeiling(socket, 'dice.hand', ack)) return;
    const parsed = DiceHandSchema.safeParse(data);
    if (!parsed.success) return refuseRequest(socket, ack, 'characterIds must be a list of ids');
    socket.handDice = new Set(parsed.data.characterIds);
    ack?.({ ok: true });
  });

  /**
   * DICE.CLEAR_HISTORY - GM clears dice roll history (GM-only).
   */
  socket.on('dice.clearHistory', async (ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) {
        refuse('Not authenticated to a campaign');
        return;
      }
      if (!withinCeiling(socket, 'dice.clearHistory', ack)) return;

      // Who is running the game, not who owns the campaign. These are separate
      // facts — `Campaign.ownerId` never moves, while the GM seat can — and they
      // only coincide in a campaign whose creator still runs it. Reading
      // ownership here refused the actual GM after a handover and let the former
      // GM, now a player, keep clearing the panel for everyone.
      if (socket.role !== 'GM') {
        refuse('Only the DM can clear roll history');
        return;
      }

      // Record the clear so it survives a reload. This used to be broadcast
      // only, which was invisible while history lived in browser memory — but
      // now that the panel loads from the database, a clear that changed
      // nothing server-side would undo itself on the next refresh.
      //
      // A watermark, not a delete: secret rolls are stored deliberately for
      // audit, and clearing the panel should not destroy that record.
      await prisma.campaign.update({
        where: { id: socket.campaignId },
        data: { rollHistoryClearedAt: new Date() },
      });

      // Broadcast to all campaign members (including GM)
      io.to(socket.campaignId).emit('dice.historyCleared');
      ack?.({ ok: true });

      logger.info('dice.clearHistory', { campaignId: socket.campaignId, userId: socket.userId });
    } catch (error) {
      logger.error('dice.clearHistory failed', { err: error });
      refuse('Failed to clear dice history');
    }
  });
}
