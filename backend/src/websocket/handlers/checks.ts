// Added for Mistwarden on 2026-12-25.
// ============================================
// A skill check the server works out (services/stealth.ts rollCheck).
//
// It answers through its acknowledgement alone: `{ ok: true, ... }` or
// `{ ok: false, error }`. The one event that follows is the roll's own.
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { canRollDice } from '../../services/permissions';
import { rollCheck } from '../../services/stealth';
import { CheckRollSchema } from '../../validators/checks';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling } from '../shared';

export function registerCheckHandlers(io: Server, socket: AuthenticatedSocket): void {
  /** CHECK.ROLL — a skill check for a token, rolled on the server for its player or the DM; for Perception, `targetTokenId` counts the light on that token's square and the map's scene conditions on sight (CheckRollSchema); answered with `total`, `rollId`, `mode` and `reasons`; a `medicine` check on a dying character's token besides with `firstAid` (`stable`, which is then on its sheet, `failed` or `outOfReach`). */
  socket.on('check.roll', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'check.roll', ack)) return;
      if (!canRollDice(socket.role)) return refuse('Spectators cannot roll');
      const parsed = CheckRollSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That request is not valid');
      const outcome = await rollCheck(io, { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error('check.roll failed', { err: error });
      refuse('That did not work. Try again.');
    }
  });
}
