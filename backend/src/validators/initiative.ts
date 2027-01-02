// Added for Mistwarden on 2026-12-18.
/**
 * The initiative turn controls' socket payloads (services/initiative.ts): the GM's Start (who is surprised), Next and
 * Next round, and a combatant's own End turn. `turnId` is the turn the client saw (initiative.state `turnId`).
 */

import { z } from 'zod';

const id = z.string().min(1).max(100);

/** `initiative.start`: `surprised` names the combatants surprised at the fight's start; left out, the marks set before stand. With `beforeStart`, only an order whose fight has not begun is started. */
export const InitiativeStartSchema = z.object({
  surprised: z.array(id).max(500).optional(),
  beforeStart: z.boolean().optional(),
}).strict();
export type InitiativeStart = z.infer<typeof InitiativeStartSchema>;

/** `initiative.end`: with `beforeStart`, only an order whose fight has not begun is called off. */
export const InitiativeEndSchema = z.object({ beforeStart: z.boolean().optional() }).strict();
export type InitiativeEnd = z.infer<typeof InitiativeEndSchema>;

/** `initiative.next`, `initiative.previous` and `initiative.nextRound`: with `turnId`, only while that turn is the one now. */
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
  /** Where the player rolls: on screen, or real dice by hand (services/idleTurn.ts). */
  dice: z.enum(['screen', 'hand']).optional(),
}).strict();
export type InitiativeEndTurn = z.infer<typeof InitiativeEndTurnSchema>;

/** `initiative.lair.set`: the GM says that a creature of the order is in its lair, or is not (services/lairTurn.ts). */
/** `mapId`: the scene is its lair too, in a fight or not (services/regionalEffects.ts); left out, only the fight is told. */
export const InitiativeLairSetSchema = z.object({ tokenId: id, inLair: z.boolean(), mapId: id.optional() }).strict();
/** The regional effects of the lairs on a map, and one roll of one of them, by their places in the answer. */
export const LairRegionalGetSchema = z.object({ mapId: id }).strict();
export const LairRegionalRollSchema = z.object({ mapId: id, tokenId: id, effect: z.number().int().min(0).max(199), roll: z.number().int().min(0).max(199) }).strict();

/** `initiative.lair.use`: the lair action used on count 20, in the GM's words: an import keeps a lair's actions as one text without names. */
export const InitiativeLairUseSchema = z.object({ tokenId: id, action: z.string().trim().min(1).max(200) }).strict();

/** The most tokens one group roll takes. */
export const MAX_GROUP_ROLL = 100;

/** `initiative.rollGroup`: the GM rolls for these tokens of a map, identical creatures together; one named twice counts once. */
export const InitiativeRollGroupSchema = z.object({
  mapId: id,
  tokenIds: z.array(id).min(1, 'Choose at least one token').max(MAX_GROUP_ROLL, `A group roll takes ${MAX_GROUP_ROLL} tokens at most`),
  /** Leaves alone who has a value by the time the dice are placed. */
  unsetOnly: z.literal(true).optional(),
}).strict();
