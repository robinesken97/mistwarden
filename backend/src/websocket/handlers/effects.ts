// Added for Mistwarden on 2026-12-12.
// ============================================
// Effect handlers (services/effects.ts, services/effectClock.ts):
// effect.apply / end / accept, effects.request_state, time.pass.
//
// The effects are sent to each member as they may see them (`effects.state`).
// Each handler checks the socket and calls the service, which holds the
// rules of who may.
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { EffectApplySchema, EffectIdSchema, TimePassSchema } from '../../validators/effects';
import { acceptEffect, applyEffect, endEffect, sendEffectsState, type EffectMember, type EffectsRecipient } from '../../services/effects';
import { passTime } from '../../services/effectClock';
import { ackFrom, refuseRequest } from '../ack';
import { stateRequestAllowed, withinCeiling } from '../shared';

export function registerEffectHandlers(io: Server, socket: AuthenticatedSocket): void {
  const member = (): EffectMember => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  /**
   * EFFECT.APPLY — put an effect on characters or tokens: `{ targets, effect, sourceCharacterId?, concentration?, ... }`.
   * Answered through the acknowledgement: `{ ok: true, applied, pending }` or `{ ok: false, error }`.
   */
  socket.on('effect.apply', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'effect.apply', ack)) return;
      const parsed = EffectApplySchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That is not an effect to apply');
      const outcome = await applyEffect(io, member(), parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ok: true, applied: outcome.applied, pending: outcome.pending });
    } catch (error) {
      logger.error('effect.apply failed', { err: error });
      refuse('Failed to apply the effect');
    }
  });

  /**
   * EFFECT.END — end an effect, or decline a player's proposal: `{ id }`.
   */
  socket.on('effect.end', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'effect.end', ack)) return;
      const parsed = EffectIdSchema.safeParse(data);
      if (!parsed.success) return refuse('id (string) is required');
      const outcome = await endEffect(io, member(), parsed.data.id);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ok: true });
    } catch (error) {
      logger.error('effect.end failed', { err: error });
      refuse('Failed to end the effect');
    }
  });

  /**
   * EFFECT.ACCEPT — the GM puts a player's proposed effect in force: `{ id }`.
   */
  socket.on('effect.accept', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'effect.accept', ack)) return;
      if (socket.role !== 'GM') return refuse('Only the GM can accept an effect');
      const parsed = EffectIdSchema.safeParse(data);
      if (!parsed.success) return refuse('id (string) is required');
      const outcome = await acceptEffect(io, member(), parsed.data.id);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ok: true });
    } catch (error) {
      logger.error('effect.accept failed', { err: error });
      refuse('Failed to accept the effect');
    }
  });

  /**
   * EFFECTS.REQUEST_STATE — a client asks for the effects it may see, on (re)connect and when the tokens it is sent change.
   */
  socket.on('effects.request_state', async () => {
    try {
      if (!socket.campaignId) return;
      if (!stateRequestAllowed(socket, 'effects.request_state')) return;
      await sendEffectsState(io, socket.campaignId, [socket as unknown as EffectsRecipient]);
    } catch (error) {
      logger.error('effects.request_state failed', { err: error });
    }
  });

  /**
   * TIME.PASS — the GM lets time pass outside a fight: `{ minutes }` (1 to 1440) or `{ rest: 'short' | 'long' }`.
   * Round-counted effects lose ten rounds a minute, and a rest ends what lasts until it.
   */
  socket.on('time.pass', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'time.pass', ack)) return;
      if (socket.role !== 'GM') return refuse('Only the GM can let time pass');
      const parsed = TimePassSchema.safeParse(data);
      if (!parsed.success) return refuse('minutes (1 to 1440) or rest (short or long) is required');
      ack?.({ ok: true, ended: await passTime(io, socket.campaignId, parsed.data) });
    } catch (error) {
      logger.error('time.pass failed', { err: error });
      refuse('Failed to pass the time');
    }
  });
}
