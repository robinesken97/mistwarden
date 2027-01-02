// Added for Mistwarden on 2027-01-02.
// ============================================
// Falls (services/landing.ts): token.fall. The DM's alone.
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { TokenFallSchema } from '../../validators/falls';
import { fallByHand } from '../../services/landing';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling } from '../shared';

export function registerFallHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * TOKEN.FALL — the GM lands a fall the server told of, lets a creature fall, or takes a fall back.
   * Takes `{ fallId, typed? }`, `{ mapId, tokenId, feet?, typed? }` or `{ undo }` (validators/falls.ts).
   * Answered `{ ok: true, fallId, waits?, taken?, prone? }` or `{ ok: false, error }`.
   */
  socket.on('token.fall', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'token.fall', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can let a creature fall'); return; }
      const parsed = TokenFallSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Name a fall, or the map and the token that falls');
      const outcome = await fallByHand(io, socket.campaignId, parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ...outcome });
    } catch (error) {
      logger.error('token.fall failed', { err: error });
      refuse('Failed to let the creature fall');
    }
  });
}
