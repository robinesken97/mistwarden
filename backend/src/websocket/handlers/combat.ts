// Added for Mistwarden on 2026-12-18.
// ============================================
// Combat events (services/combatEvents.ts): combat.request, combat.save,
// combat.damage, combat.resolve, combat.apply, combat.spare.
//
// Each answers through its acknowledgement: `{ ok: true, ... }` or
// `{ ok: false, error }`. The event itself goes out as `combat.event`, each
// member's copy filtered (services/combatEventView.ts); a pending save's card
// as `combat.save.prompt` to its creature's player and the GMs.
// ============================================

import { Server } from 'socket.io';
import type { ZodType } from 'zod';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { canRollDice } from '../../services/permissions';
import { acceptEvent, answerDamage, answerSave, requestCombat, resolveNow, spareTarget, type CombatMember, type CombatOutcomeOf } from '../../services/combatEvents';
import { castRange } from '../../services/castRange';
import { CombatDamageAnswerSchema, CombatEventIdSchema, CombatRequestSchema, CombatSaveAnswerSchema, CombatSpareSchema, CombatUndoSchema } from '../../validators/combatEvent';
import { undoEvent } from '../../services/takeBack';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling, type CeilingEvent } from '../shared';

/** The request ids that counted, so one sent again is answered from memory and not judged by where the creatures stand now. */
const counted = new Set<string>();
const COUNTED_MAX = 5000;

export function registerCombatHandlers(io: Server, socket: AuthenticatedSocket): void {
  const member = (): CombatMember => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  /** One acknowledged request: checked, parsed, run, answered. */
  async function handle<T>(event: CeilingEvent, schema: ZodType<T>, data: unknown, ackArg: unknown, run: (data: T) => Promise<CombatOutcomeOf<object>>): Promise<void> {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, event, ack)) return;
      if (!canRollDice(socket.role)) return refuse('Spectators cannot act in a fight');
      const parsed = schema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That request is not valid');
      const outcome = await run(parsed.data);
      if (!outcome.ok) return refuseRequest(socket, ack, outcome.error, outcome.anyway, 'range' in outcome && outcome.range === true ? true : undefined);
      ack?.(outcome);
    } catch (error) {
      logger.error(`${event} failed`, { err: error });
      refuse('That did not work. Try again.');
    }
  }

  /** COMBAT.REQUEST — an attack on one target, saves of several, darts that hit by themselves, or a cast with neither: healing, an effect, a cast only told (CombatRequestSchema); in a fight it takes its part of the turn; answered `{ ok, eventId, groupId }`, with a `warning` where the rules speak against it, or refused with `anyway: true` where the same request may be sent again with it, with `range: true` too where it is to be sent again with `beyondRange: true` instead. */
  socket.on('combat.request', (data: unknown, ack?: unknown) => handle('combat.request', CombatRequestSchema, data, ack, async (d) => {
    const by = member();
    const key = d.requestId && JSON.stringify([by.campaignId, by.userId, d.requestId]);
    const range = key && counted.has(key) ? null : await castRange(by, d);
    if (range && !range.ok) return range;
    const outcome = await requestCombat(io, by, d);
    if (!outcome.ok) return outcome;
    if (key) {
      if (counted.size >= COUNTED_MAX) counted.delete(counted.values().next().value!);
      counted.add(key);
    }
    const said = 'warning' in outcome && typeof outcome.warning === 'string' ? outcome.warning : null;
    return range?.warning ? { ...outcome, warning: said ? `${said}. ${range.warning}` : range.warning } : outcome;
  }));

  /** COMBAT.SAVE — a pending save answered by its creature's player or the GM: roll it, a d20 rolled at the table, or let it fail (CombatSaveAnswerSchema). */
  socket.on('combat.save', (data: unknown, ack?: unknown) => handle('combat.save', CombatSaveAnswerSchema, data, ack, (d) => answerSave(io, member(), d)));

  /** COMBAT.DAMAGE — the damage of a hit that stopped before it (`stopAfterHit`), with what is added to it, by the actor's player or the GM; answered once (CombatDamageAnswerSchema). */
  socket.on('combat.damage', (data: unknown, ack?: unknown) => handle('combat.damage', CombatDamageAnswerSchema, data, ack, (d) => answerDamage(io, member(), d)));

  /** COMBAT.RESOLVE — the GM resolves an event at once, rolling every save still pending and a waiting hit's own damage (CombatEventIdSchema). */
  socket.on('combat.resolve', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can resolve an event at once'); return; }
    void handle('combat.resolve', CombatEventIdSchema, data, ack, (d) => resolveNow(io, member(), d.eventId));
  });

  /** COMBAT.APPLY — the GM accepts a resolved event: its damage goes on (CombatEventIdSchema). */
  socket.on('combat.apply', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can apply an event'); return; }
    void handle('combat.apply', CombatEventIdSchema, data, ack, (d) => acceptEvent(io, member(), d.eventId));
  });

  /** COMBAT.SPARE — the GM corrects whom Sculpt Spells spares from a cast that is not applied yet (CombatSpareSchema). */
  socket.on('combat.spare', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can change whom a spell spares'); return; }
    void handle('combat.spare', CombatSpareSchema, data, ack, (d) => spareTarget(io, member(), d));
  });

  /** COMBAT.UNDO — the GM takes back what an applied event did to one target or to all, or puts it on `again` (services/takeBack.ts; CombatUndoSchema). */
  socket.on('combat.undo', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can take back an event'); return; }
    void handle('combat.undo', CombatUndoSchema, data, ack, (d) => undoEvent(io, member(), d));
  });
}
