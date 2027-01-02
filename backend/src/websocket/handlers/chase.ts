// Added for Mistwarden on 2027-01-02.
// ============================================
// A chase (services/chase.ts): chase.start, chase.add, chase.remove, chase.edit,
// chase.complication, chase.escape, chase.settle and chase.end are the GM's alone;
// chase.move, chase.endTurn, chase.search, chase.initiative and chase.undo also
// who plays the creature's; chase.request_state any member's.
//
// Each but the last answers through its acknowledgement: `{ ok: true, ... }` or
// `{ ok: false, error }`. The server's own event: chase.state, to each member
// as far as they know of it (services/chaseView.ts).
// ============================================

import { Server } from 'socket.io';
import type { ZodType } from 'zod';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { addToChase, CHASE_DM_ONLY, editChase, endChase, endChaseTurn, escapeNow, moveInChase, removeFromChase, resendChase, rollChaseInitiative, rollComplication, searchInChase, settleStep, startChase, undoChase } from '../../services/chase';
import { forgetChaseSent } from '../../services/chaseView';
import type { EconomyActor, Outcome } from '../../services/turnEconomy';
import { ChaseAddSchema, ChaseComplicationSchema, ChaseEditSchema, ChaseEndSchema, ChaseEndTurnSchema, ChaseInitiativeSchema, ChaseMoveSchema, ChaseOneSchema, ChaseSearchSchema, ChaseSettleSchema, ChaseStartSchema, ChaseUndoSchema } from '../../validators/chase';
import { ackFrom, refuseRequest } from '../ack';
import { stateRequestAllowed, withinCeiling, type CeilingEvent } from '../shared';

export function registerChaseHandlers(io: Server, socket: AuthenticatedSocket): void {
  const actor = (): EconomyActor => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  /** One acknowledged request: checked, parsed, run, answered. An event without fields may be sent with its acknowledgement alone. */
  async function handle<T>(event: CeilingEvent, schema: ZodType<T>, raw: unknown, ackArg: unknown, run: (data: T) => Promise<Outcome<object>>): Promise<void> {
    const [data, ack] = typeof raw === 'function' ? [{}, ackFrom(raw)] : [raw ?? {}, ackFrom(ackArg)];
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, event, ack)) return;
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
  /** Anyone but a GM gets one answer, whatever they sent. */
  const refused = (raw: unknown, ack: unknown): void => refuseRequest(socket, ackFrom(typeof raw === 'function' ? raw : ack), CHASE_DM_ONLY);

  socket.on('disconnect', () => forgetChaseSent(socket.id));

  /** CHASE.START — the GM starts a chase from tokens or sheets: who flees, who follows, the distances, speeds and the table of complications (ChaseStartSchema). Beside a fight that runs it takes its order; answered with the chase's `id`. */
  socket.on('chase.start', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('chase.start', ChaseStartSchema, data, ack, (d) => startChase(io, actor(), d));
  });

  /** CHASE.ADD — the GM takes more creatures into the chase (ChaseAddSchema). */
  socket.on('chase.add', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('chase.add', ChaseAddSchema, data, ack, (d) => addToChase(io, actor(), d));
  });

  /** CHASE.REMOVE — the GM takes a creature off the list (ChaseOneSchema). */
  socket.on('chase.remove', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('chase.remove', ChaseOneSchema, data, ack, (d) => removeFromChase(io, actor(), d.participantId));
  });

  /** CHASE.EDIT — the GM sets a creature's numbers, its way out, who knows of it, what helps it, the distances, the table or the note by hand (ChaseEditSchema). */
  socket.on('chase.edit', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('chase.edit', ChaseEditSchema, data, ack, (d) => editChase(io, actor(), d));
  });

  /** CHASE.COMPLICATION — the GM rolls on the chase's table for the next creature, or types the die; answered with `text`, `roll` and the `stepId` that waits (ChaseComplicationSchema). */
  socket.on('chase.complication', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('chase.complication', ChaseComplicationSchema, data, ack, (d) => rollComplication(io, actor(), d));
  });

  /** CHASE.ESCAPE — the GM has one that flees try to get away now (ChaseOneSchema). */
  socket.on('chase.escape', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('chase.escape', ChaseOneSchema, data, ack, (d) => escapeNow(io, actor(), d.participantId));
  });

  /** CHASE.SETTLE — the GM's word on a step that waits: dropped, asked, decided or applied (ChaseSettleSchema). */
  socket.on('chase.settle', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('chase.settle', ChaseSettleSchema, data, ack, (d) => settleStep(io, actor(), d));
  });

  /** CHASE.END — the GM ends the chase; with `fight` those still in it go into a fight in the same order (ChaseEndSchema). */
  socket.on('chase.end', (data?: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('chase.end', ChaseEndSchema, data, ack, (d) => endChase(io, actor(), d));
  });

  /** CHASE.MOVE — a creature goes on its turn, with `sprint` its speed once more; answered with the `feet` it went and has left (ChaseMoveSchema). */
  socket.on('chase.move', (data: unknown, ack?: unknown) => {
    void handle('chase.move', ChaseMoveSchema, data, ack, (d) => moveInChase(io, actor(), d));
  });

  /** CHASE.ENDTURN — a creature's turn ends: its sprint's check, what is in the way of the next one and, at the round's end, who gets away (ChaseEndTurnSchema). */
  socket.on('chase.endTurn', (data: unknown, ack?: unknown) => {
    void handle('chase.endTurn', ChaseEndTurnSchema, data, ack, (d) => endChaseTurn(io, actor(), d));
  });

  /** CHASE.SEARCH — one that follows uses its action to look for who flees; answered with its Perception `total` (ChaseSearchSchema). */
  socket.on('chase.search', (data: unknown, ack?: unknown) => {
    void handle('chase.search', ChaseSearchSchema, data, ack, (d) => searchInChase(io, actor(), d));
  });

  /** CHASE.INITIATIVE — a creature's initiative for a chase without a fight, rolled or typed (ChaseInitiativeSchema). */
  socket.on('chase.initiative', (data: unknown, ack?: unknown) => {
    void handle('chase.initiative', ChaseInitiativeSchema, data, ack, (d) => rollChaseInitiative(io, actor(), d));
  });

  /** CHASE.UNDO — the last step is taken back: any by the GM, by a player their own move while nothing came after it (ChaseUndoSchema). */
  socket.on('chase.undo', (data?: unknown, ack?: unknown) => {
    void handle('chase.undo', ChaseUndoSchema, data, ack, (d) => undoChase(io, actor(), d));
  });

  /** CHASE.REQUEST_STATE — a member asks for the chase as it is, on load and after a reconnect; answered with chase.state. */
  socket.on('chase.request_state', async () => {
    try {
      if (!socket.campaignId || !stateRequestAllowed(socket, 'chase.request_state')) return;
      await resendChase(io, socket.campaignId, socket);
    } catch (error) {
      logger.error('chase.request_state failed', { err: error });
    }
  });
}
