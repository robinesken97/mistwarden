// Added for Mistwarden on 2027-01-02.
// ============================================
// undo.take: a member takes back what they did themselves, or does it again (services/tableUndo.ts). Any member, each for their own steps only.
//
// Answered through its acknowledgement: `{ ok: true, said }` or `{ ok: false, error, gone? }`; `gone`: that step can never be taken back any more.
// The server's own event: undo.step { id, label, sign }, to the page that acted alone.
// ============================================

import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from '../auth';
import { takeStep } from '../../services/tableUndo';
import logger from '../../utils/logger';
import { UndoTakeSchema } from '../../validators/undo';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling } from '../shared';

export function registerUndoHandlers(io: Server, socket: AuthenticatedSocket): void {
  /** UNDO.TAKE — takes the step `id` back, or with `again` does it again. */
  socket.on('undo.take', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    try {
      if (!socket.campaignId || !socket.userId || !socket.role) return refuseRequest(socket, ack, 'Not authenticated to a campaign');
      if (!withinCeiling(socket, 'undo.take', ack)) return;
      const parsed = UndoTakeSchema.safeParse(data);
      if (!parsed.success) return refuseRequest(socket, ack, 'That request is not valid');
      const answer = await takeStep(io, socket, parsed.data);
      if (ack) ack(answer);
      else if (!answer.ok) refuseRequest(socket, ack, answer.error);
    } catch (error) {
      logger.error('undo.take failed', { err: error });
      refuseRequest(socket, ack, 'That did not work. Try again.');
    }
  });
}
