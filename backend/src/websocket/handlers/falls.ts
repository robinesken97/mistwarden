// Added for Mistwarden on 2027-01-02.
// ============================================
// Falls (services/landing.ts): token.fall; riders off their mounts (services/unseating.ts): token.unseat. The DM's alone.
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { TokenFallSchema, TokenUnseatSchema } from '../../validators/falls';
import { fallByHand } from '../../services/landing';
import { unseatByHand } from '../../services/unseating';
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

  /**
   * TOKEN.UNSEAT — the GM brings a rider off its mount, asks it for the save to stay on, or puts one back that came off.
   * Takes `{ id }`, `{ mapId, tokenId, prone?, save? }` or `{ undo }` (validators/falls.ts).
   * Answered `{ ok: true, undo? }` or `{ ok: false, error }`.
   */
  socket.on('token.unseat', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'token.unseat', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can bring a rider off its mount'); return; }
      const parsed = TokenUnseatSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Name the rider and its map, or what to take back');
      const outcome = await unseatByHand(io, socket.campaignId, parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ...outcome });
    } catch (error) {
      logger.error('token.unseat failed', { err: error });
      refuse('Failed to bring the rider off its mount');
    }
  });
}
