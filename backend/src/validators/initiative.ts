// Added for Mistwarden on 2026-12-18.
/**
 * The initiative turn controls' socket payloads (services/initiative.ts): the GM's Start (who is surprised), Next and
 * Next round, and a combatant's own End turn. `turnId` is the turn the client saw (initiative.state `turnId`).
 */

import { z } from 'zod';

const id = z.string().min(1).max(100);

/** `initiative.start`: `surprised` names the combatants surprised at the fight's start; left out, the marks set before stand. */
export const InitiativeStartSchema = z.object({
  surprised: z.array(id).max(500).optional(),
}).strict();
export type InitiativeStart = z.infer<typeof InitiativeStartSchema>;

/** `initiative.next` and `initiative.nextRound`: with `turnId`, only while that turn is the one now. */
export const InitiativePassSchema = z.object({
  turnId: id.optional(),
  /** The GM passes anyway: the turn's open reaction cards close as Skip (services/combatEvents.ts turnPassRefusal). */
  skipCards: z.boolean().optional(),
}).strict();
export type InitiativePass = z.infer<typeof InitiativePassSchema>;

/** `initiative.endTurn`: the acting combatant's token and the turn the client saw. */
export const InitiativeEndTurnSchema = z.object({
  tokenId: id,
  turnId: id,
  /** As InitiativePassSchema's: the GM's only, a player's is refused while a card is open anyway. */
  skipCards: z.boolean().optional(),
}).strict();
export type InitiativeEndTurn = z.infer<typeof InitiativeEndTurnSchema>;
