// Added for Mistwarden on 2026-12-26.
// ============================================
// Finding and disarming traps (services/trapDetection.ts): trap.notice,
// trap.state, trap.disarm, trap.sense, and door.notice for a secret door.
// The DM's alone.
//
// Each answers through its acknowledgement: `{ ok: true, ... }` or
// `{ ok: false, error }`. A member who is no DM is refused before the
// request is read, so every id gets the same words.
// ============================================

import { Server } from 'socket.io';
import type { ZodType } from 'zod';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { disarmTrap, DOOR_DM_ONLY, noticeDoor, noticeTrap, senseTraps, setTrapState, TRAP_DM_ONLY } from '../../services/trapDetection';
import { disarmSent } from '../../services/rollRequests';
import type { EconomyActor, Outcome } from '../../services/turnEconomy';
import { DoorNoticeSchema, TrapDisarmSchema, TrapNoticeSchema, TrapSenseSchema, TrapStateSchema } from '../../validators/traps';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling, type CeilingEvent } from '../shared';

export function registerTrapHandlers(io: Server, socket: AuthenticatedSocket): void {
  /** One acknowledged request: checked, parsed, run, answered. */
  async function handle<T>(event: CeilingEvent, schema: ZodType<T>, data: unknown, ackArg: unknown, run: (actor: EconomyActor, data: T) => Promise<Outcome<object>>): Promise<void> {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, event, ack)) return;
      const parsed = schema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That request is not valid');
      const outcome = await run({ campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error(`${event} failed`, { err: error });
      refuse('That did not work. Try again.');
    }
  }

  /** TRAP.NOTICE — who would notice a trap in passing: each character's passive Perception, the light on the trap's square as it sees it, its distance and whether a wall lies between (TrapNoticeSchema); only answers. */
  socket.on('trap.notice', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), TRAP_DM_ONLY); return; }
    void handle('trap.notice', TrapNoticeSchema, data, ack, noticeTrap);
  });

  /** DOOR.NOTICE — who would notice a secret door in passing, as trap.notice tells it of a trap (DoorNoticeSchema); only answers. */
  socket.on('door.notice', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), DOOR_DM_ONLY); return; }
    void handle('door.notice', DoorNoticeSchema, data, ack, noticeDoor);
  });

  /** TRAP.STATE — a trap found or hidden again, disabled or armed again (TrapStateSchema). Players are sent it, or that it is gone, only where that changes what they have. */
  socket.on('trap.state', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), TRAP_DM_ONLY); return; }
    void handle('trap.state', TrapStateSchema, data, ack, setTrapState);
  });

  /** TRAP.DISARM — the total of a check to disarm or dispel a trap: at its DC it is disabled; below, it stays armed, or goes off at the creature with `setsOff` (TrapDisarmSchema). */
  socket.on('trap.disarm', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), TRAP_DM_ONLY); return; }
    void handle('trap.disarm', TrapDisarmSchema, data, ack, async (actor, d) => {
      const done = await disarmTrap(io, actor, d);
      if (done.ok) await disarmSent(io, actor.campaignId, d.requestId, done);
      return done;
    });
  });

  /** TRAP.SENSE — Find Traps cast by a creature: the armed traps within 120 feet with no wall between, and a line to read out with their general nature alone (TrapSenseSchema); only answers. */
  socket.on('trap.sense', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), TRAP_DM_ONLY); return; }
    void handle('trap.sense', TrapSenseSchema, data, ack, senseTraps);
  });
}
