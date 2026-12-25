// Added for Mistwarden on 2026-12-25.
// ============================================
// The DM's roll requests (services/rollRequests.ts): check.request,
// check.answer, check.close.
//
// Each answers through its acknowledgement: `{ ok: true, ... }` or
// `{ ok: false, error }`. The request goes out as `check.state` to the GMs
// and as `check.prompt`, `check.answered` and `check.over` to the players
// of the creatures asked; the roll itself as any roll does.
// ============================================

import { Server } from 'socket.io';
import type { ZodType } from 'zod';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { canRollDice } from '../../services/permissions';
import { answerCheck, closeCheck, requestCheck } from '../../services/rollRequests';
import type { EconomyActor, Outcome } from '../../services/turnEconomy';
import { CheckAnswerSchema, CheckCloseSchema, CheckRequestSchema } from '../../validators/rollRequests';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling, type CeilingEvent } from '../shared';

export function registerRollRequestHandlers(io: Server, socket: AuthenticatedSocket): void {
  const actor = (): EconomyActor => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  /** One acknowledged request: checked, parsed, run, answered. */
  async function handle<T>(event: CeilingEvent, schema: ZodType<T>, data: unknown, ackArg: unknown, run: (data: T) => Promise<Outcome<object>>): Promise<void> {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, event, ack)) return;
      if (!canRollDice(socket.role)) return refuse('Spectators cannot roll dice');
      const parsed = schema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That request is not valid');
      const outcome = await run(parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error(`${event} failed`, { err: error });
      refuse('That did not work. Try again.');
    }
  }

  /** CHECK.REQUEST — the DM asks characters or tokens for an ability check, a skill check (with another ability if named) or a saving throw, with or without a DC (CheckRequestSchema); answered with the `request` as `check.state` sends it. */
  socket.on('check.request', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can ask for a check'); return; }
    void handle('check.request', CheckRequestSchema, data, ack, (d) => requestCheck(io, actor(), d));
  });

  /** CHECK.ANSWER — a creature's one roll for a request, made on the server or with the d20 rolled at the table (`face`), by its player or the DM (CheckAnswerSchema); answered with `total` and `rollId`, and `success` where the DM shows the DC. */
  socket.on('check.answer', (data: unknown, ack?: unknown) => handle('check.answer', CheckAnswerSchema, data, ack, (d) => answerCheck(io, actor(), d)));

  /** CHECK.CLOSE — the DM ends a request with what was rolled, or withdraws it (CheckCloseSchema); answered with the `request` as it ended. */
  socket.on('check.close', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can close a request'); return; }
    void handle('check.close', CheckCloseSchema, data, ack, (d) => closeCheck(io, actor(), d));
  });
}
