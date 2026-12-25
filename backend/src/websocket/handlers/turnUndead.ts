// Added for Mistwarden on 2026-12-25.
// ============================================
// Turn Undead and the weaknesses of undead (services/turnUndead.ts):
// undead.turn, undead.turn.resolve, undead.weakness.
//
// Each answers through its acknowledgement: `{ ok: true, ... }` or
// `{ ok: false, error }`. The DMs' card goes out as `undead.turn.card`, its
// close as `undead.turn.closed`, what came of it as `undead.turned`, each
// member's copy holding only the creatures they see.
// ============================================

import { Server } from 'socket.io';
import type { ZodType } from 'zod';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { canRollDice } from '../../services/permissions';
import { resolveTurning, setOffWeakness, turnUndead } from '../../services/turnUndead';
import type { EconomyActor, Outcome } from '../../services/turnEconomy';
import { UndeadTurnResolveSchema, UndeadTurnSchema, UndeadWeaknessSchema } from '../../validators/turnUndead';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling, type CeilingEvent } from '../shared';

export function registerTurnUndeadHandlers(io: Server, socket: AuthenticatedSocket): void {
  /** One acknowledged request: checked, parsed, run, answered once (`run` may answer before it is done). */
  async function handle<T>(event: CeilingEvent, schema: ZodType<T>, data: unknown, ackArg: unknown, run: (actor: EconomyActor, data: T, answer: (outcome: Outcome) => void) => Promise<void>): Promise<void> {
    const ack = ackFrom(ackArg);
    let answered = false;
    const answer = (outcome: Outcome) => {
      if (answered) return;
      answered = true;
      if (!outcome.ok) refuseRequest(socket, ack, outcome.error);
      else ack?.(outcome);
    };
    const refuse = (error: string) => answer({ ok: false, error });
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, event, ack)) return;
      if (!canRollDice(socket.role)) return refuse('Spectators cannot act in a fight');
      const parsed = schema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That request is not valid');
      await run({ campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, parsed.data, answer);
    } catch (error) {
      logger.error(`${event} failed`, { err: error });
      refuse('That did not work. Try again.');
    }
  }

  /** UNDEAD.TURN — a cleric's Turn Undead, or a paladin's Turn the Unholy (`feature`), by the token's player or the DM (UndeadTurnSchema); answered before the undead are looked for, the same whatever is there; `repeated: true` where it only repeats the last request and does nothing. */
  socket.on('undead.turn', (data: unknown, ack?: unknown) => handle('undead.turn', UndeadTurnSchema, data, ack, (actor, d, answer) => turnUndead(io, actor, d, answer)));

  /** UNDEAD.TURN.RESOLVE — the DM answers a Turn Undead card: roll the saves, less the creatures left out, or let it pass (UndeadTurnResolveSchema). */
  socket.on('undead.turn.resolve', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can answer a Turn Undead'); return; }
    void handle('undead.turn.resolve', UndeadTurnResolveSchema, data, ack, async (actor, d, answer) => answer(await resolveTurning(io, actor, d)));
  });

  /** UNDEAD.WEAKNESS — the DM says sunlight, running water or a stake befalls a creature (UndeadWeaknessSchema); answered with what it did. */
  socket.on('undead.weakness', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can set off a creature\'s weakness'); return; }
    void handle('undead.weakness', UndeadWeaknessSchema, data, ack, async (actor, d, answer) => answer(await setOffWeakness(io, actor, d)));
  });
}
