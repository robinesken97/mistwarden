// Added for Mistwarden on 2026-12-25.
// ============================================
// Hiding and surprise (services/stealth.ts, partyStealth.ts): stealth.roll,
// stealth.roll.group, stealth.ask.party, stealth.clear, stealth.compare,
// surprise.suggest.
//
// Each answers through its acknowledgement alone: `{ ok: true, ... }` or
// `{ ok: false, error }`. The roll's own event follows, and `stealth.kept` or
// `stealth.ended` for its roller's pages;
// stealth.ask.party sends what check.request does.
// ============================================

import { Server } from 'socket.io';
import type { ZodType } from 'zod';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { canRollDice } from '../../services/permissions';
import { askPartyStealth, rollStealthGroup } from '../../services/partyStealth';
import { clearStealthOf, compareStealth, rollStealth, suggestSurprise } from '../../services/stealth';
import type { EconomyActor, Outcome } from '../../services/turnEconomy';
import { PerceptionSchema, StealthAskPartySchema, StealthClearSchema, StealthRollGroupSchema, StealthRollSchema } from '../../validators/stealth';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling, type CeilingEvent } from '../shared';

export function registerStealthHandlers(io: Server, socket: AuthenticatedSocket): void {
  const actor = (): EconomyActor => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  /** One acknowledged request: checked, parsed, run, answered. */
  async function handle<T>(event: CeilingEvent, schema: ZodType<T>, data: unknown, ackArg: unknown, run: (data: T) => Promise<Outcome<object>>): Promise<void> {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, event, ack)) return;
      if (!canRollDice(socket.role)) return refuse('Spectators cannot act in a fight');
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

  /** STEALTH.ROLL — a token's Dexterity (Stealth) check, rolled on the server for its player or the DM, always secret, and its total kept for the comparison (StealthRollSchema); answered with `total` and `rollId`. Where an opponent sees the token clearly the GMs alone are told so (`effect.hook`), unless `standardActions` is manual. With `ask` only answered what it would roll (`expression`), for dice thrown by hand and sent as `typed`. */
  socket.on('stealth.roll', (data: unknown, ack?: unknown) => handle('stealth.roll', StealthRollSchema, data, ack, (d) => rollStealth(io, actor(), d)));

  /** STEALTH.CLEAR — a token hides no longer: its total is forgotten, by its player or the DM; the DM without `tokenId` clears every one, or with `party` those of the party's side on the map shown (StealthClearSchema). */
  socket.on('stealth.clear', (data: unknown, ack?: unknown) => handle('stealth.clear', StealthClearSchema, data, ack, (d) => clearStealthOf(actor(), d)));

  /** STEALTH.ROLL.GROUP — the DM rolls Stealth for up to 100 tokens of the map shown, each its own roll, secret and kept (StealthRollGroupSchema); answered with `rolls` and, for each it could not roll for, `failed`. */
  socket.on('stealth.roll.group', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can roll Stealth for a group'); return; }
    void handle('stealth.roll.group', StealthRollGroupSchema, data, ack, (d) => rollStealthGroup(io, actor(), d));
  });

  /** STEALTH.ASK.PARTY — the DM asks every player's character on the map shown for its own Stealth check, with no DC, as `check.request` does (StealthAskPartySchema); answered with the `request`, whose `unasked` are the DM's to roll. */
  socket.on('stealth.ask.party', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can ask for a check'); return; }
    void handle('stealth.ask.party', StealthAskPartySchema, data ?? {}, ack, () => askPartyStealth(io, actor()));
  });

  /** STEALTH.COMPARE — each hidden token's total against the passive Perception of every opponent on the map shown, the light on it as that opponent sees it and the map's scene conditions on sight counted, by their labels in an opponent's `reasons`; `hints` names those on hearing, which are not counted; on a map with dynamic lighting `inView` marks an opponent that sees the hidden one clearly, and `hiddenBy` names the feature that lets it hide there (PerceptionSchema); only answers. */
  socket.on('stealth.compare', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can compare Stealth and Perception'); return; }
    void handle('stealth.compare', PerceptionSchema, data ?? {}, ack, (d) => compareStealth(actor(), d));
  });

  /** SURPRISE.SUGGEST — the combatants that notice no opponent, as `initiative.start` takes them in `surprised`, and those whose passive Perception is unknown; `reasons` names the scene conditions counted (PerceptionSchema); only answers. */
  socket.on('surprise.suggest', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can ask who is surprised'); return; }
    void handle('surprise.suggest', PerceptionSchema, data ?? {}, ack, (d) => suggestSurprise(actor(), d));
  });
}
