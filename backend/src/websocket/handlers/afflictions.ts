// ============================================
// Disease, poison and madness handlers (services/afflictions.ts):
// affliction.apply / advance. The DM's alone.
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { AfflictionAdvanceSchema, AfflictionApplySchema } from '../../validators/afflictions';
import { advanceAffliction, applyAffliction } from '../../services/afflictions';
import type { EffectMember } from '../../services/effects';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling } from '../shared';

export function registerAfflictionHandlers(io: Server, socket: AuthenticatedSocket): void {
  const member = (): EffectMember => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  /**
   * AFFLICTION.APPLY — the GM puts a disease, poison or madness on characters or tokens.
   * Takes `{ affliction, targets, hidden?, incubating?, failedByFive?, roll? }` (validators/afflictions.ts).
   * Answered `{ ok: true, targets: [{ target, id?, immune?, text }] }` or `{ ok: false, error }`.
   */
  socket.on('affliction.apply', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'affliction.apply', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can apply a disease, poison or madness'); return; }
      const parsed = AfflictionApplySchema.safeParse(data);
      if (!parsed.success) return refuse('affliction (a known id) and targets are required');
      const outcome = await applyAffliction(io, member(), parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ok: true, targets: outcome.targets });
    } catch (error) {
      logger.error('affliction.apply failed', { err: error });
      refuse('Failed to apply it');
    }
  });

  /**
   * AFFLICTION.ADVANCE — the GM steps a creature's disease or poison on, after a long rest or a repeated save.
   * Takes `{ id, result?, d6?, ointment? }`; a save without a `result` is rolled by the server.
   * Answered `{ ok: true, recovered, id?, save?, text }` or `{ ok: false, error }`.
   */
  socket.on('affliction.advance', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'affliction.advance', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can advance a disease or poison'); return; }
      const parsed = AfflictionAdvanceSchema.safeParse(data);
      if (!parsed.success) return refuse('id (string) is required');
      const outcome = await advanceAffliction(io, member(), parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ...outcome });
    } catch (error) {
      logger.error('affliction.advance failed', { err: error });
      refuse('Failed to advance it');
    }
  });
}
