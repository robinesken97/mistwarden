// ============================================
// Suffocating (services/suffocating.ts): breath.out. The DM's alone.
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { BreathOutSchema } from '../../validators/suffocating';
import { markOutOfBreath } from '../../services/suffocating';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling } from '../shared';

export function registerSuffocatingHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * BREATH.OUT — the GM marks the creature on a token as out of breath: an effect that counts its last rounds.
   * Takes `{ tokenId }` (validators/suffocating.ts).
   * Answered `{ ok: true, id, hidden, constitutionModifier, rounds, holdBreathSeconds }` or `{ ok: false, error }`.
   */
  socket.on('breath.out', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'breath.out', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can mark a creature as out of breath'); return; }
      const parsed = BreathOutSchema.safeParse(data);
      if (!parsed.success) return refuse('tokenId (string) is required');
      const outcome = await markOutOfBreath(io, { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ...outcome });
    } catch (error) {
      logger.error('breath.out failed', { err: error });
      refuse('Failed to mark the creature');
    }
  });
}
