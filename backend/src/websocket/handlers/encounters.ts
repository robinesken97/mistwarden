// Added for Mistwarden on 2027-01-01.
// ============================================
// An encounter in sight and the players' initiative (services/encounters.ts,
// services/initiativeAsks.ts): encounter.start, encounter.join, encounter.dismiss,
// encounter.reset, initiative.ask.all. All the GM's alone.
//
// Each answers through its acknowledgement: `{ ok: true, ... }` or
// `{ ok: false, error }`. The server's own events: encounter.spotted and
// encounter.closed to the GMs, initiative.ask to each player,
// initiative.missing to the GMs.
// ============================================

import { Server } from 'socket.io';
import type { ZodType } from 'zod';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { dismissEncounter, ENCOUNTER_DM_ONLY, joinEncounter, resetEncounters, startEncounter } from '../../services/encounters';
import { askInitiative } from '../../services/initiative';
import type { EconomyActor, Outcome } from '../../services/turnEconomy';
import { EncounterDismissSchema, EncounterStartSchema, NothingSchema } from '../../validators/encounters';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling, type CeilingEvent } from '../shared';

export function registerEncounterHandlers(io: Server, socket: AuthenticatedSocket): void {
  const actor = (): EconomyActor => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  /** One acknowledged request of a GM: checked, parsed, run, answered. An event without fields may be sent with its acknowledgement alone. */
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
  const refused = (raw: unknown, ack: unknown): void => refuseRequest(socket, ackFrom(typeof raw === 'function' ? raw : ack), ENCOUNTER_DM_ONLY);

  /** ENCOUNTER.START — the GM makes a fight ready in one step: shows the hidden creatures named, adds all to the order, marks who is surprised, rolls for those no player rolls for and asks the other players for initiative (EncounterStartSchema); answered with what was done and what `failed`. */
  socket.on('encounter.start', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('encounter.start', EncounterStartSchema, data, ack, (d) => startEncounter(io, actor(), d));
  });

  /** ENCOUNTER.JOIN — the GM adds creatures to the fight that runs, as encounter.start does before one: shown, added, marked and rolled for; nobody in it already is marked (EncounterStartSchema). */
  socket.on('encounter.join', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('encounter.join', EncounterStartSchema, data, ack, (d) => joinEncounter(io, actor(), d));
  });

  /** ENCOUNTER.DISMISS — the GM closes the open encounter without a fight; its pairs are told again only once they lost sight of each other (EncounterDismissSchema). */
  socket.on('encounter.dismiss', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('encounter.dismiss', EncounterDismissSchema, data, ack, (d) => dismissEncounter(io, actor(), d));
  });

  /** ENCOUNTER.RESET — the GM has everyone in sight told anew. */
  socket.on('encounter.reset', (data?: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('encounter.reset', NothingSchema, data, ack, () => resetEncounters(io, actor()));
  });

  /** INITIATIVE.ASK.ALL — the GM asks the players of every combatant without a value to roll initiative, before the fight starts; answered with `asked` and `unasked`. */
  socket.on('initiative.ask.all', (data?: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refused(data, ack); return; }
    void handle('initiative.ask.all', NothingSchema, data, ack, () => askInitiative(io, socket.campaignId!));
  });
}
