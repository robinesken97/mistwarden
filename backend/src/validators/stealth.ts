// Added for Mistwarden on 2026-12-25.
/** The payloads of hiding and surprise (services/stealth.ts). */

import { z } from 'zod';
import { MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE } from '../utils/rules/fifthEdition';
import { MAX_GROUP_ROLL } from './initiative';
import { byHandFields } from './typedRoll';

const id = z.string().min(1).max(100);
const mode = z.enum(['advantage', 'disadvantage'], { error: 'mode must be advantage or disadvantage' });

/** The most creatures one request may name a mode for. */
export const PERCEPTION_MODES_MAX = 500;

/**
 * `stealth.roll`: a Dexterity (Stealth) check for a token, its dice and bonus worked out by the server. `mode` is what the
 * roller picked; `bonus` the DM's alone, for a creature whose Stealth bonus the server cannot read.
 */
export const StealthRollSchema = z.object({
  tokenId: id,
  mode: mode.optional(),
  bonus: z.number().int().min(MIN_BONUS_OVERRIDE).max(MAX_BONUS_OVERRIDE).optional(),
  ...byHandFields,
}).strict();
export type StealthRoll = z.infer<typeof StealthRollSchema>;

/** `stealth.roll.group`: the DM rolls Stealth for these tokens, each its own; `mode` and `bonus` as in `stealth.roll`, for all of them. One named twice counts once. */
export const StealthRollGroupSchema = z.object({
  tokenIds: z.array(id).min(1, 'Choose at least one token').max(MAX_GROUP_ROLL, `A group roll takes ${MAX_GROUP_ROLL} tokens at most`),
  mode: StealthRollSchema.shape.mode,
  bonus: StealthRollSchema.shape.bonus,
}).strict();
export type StealthRollGroup = z.infer<typeof StealthRollGroupSchema>;

/** `stealth.ask.party`: nothing to say. */
export const StealthAskPartySchema = z.object({}).strict();

/** `stealth.clear`: forget a token's total; with no `tokenId` every one, or with `party` the party's, the DM's alone. */
export const StealthClearSchema = z.object({ tokenId: id.optional(), party: z.literal(true).optional() }).strict()
  .refine((c) => c.tokenId === undefined || !c.party, { error: 'Name the token or the party, not both' });
export type StealthClear = z.infer<typeof StealthClearSchema>;

/**
 * `stealth.compare` and `surprise.suggest`: `modes` names the creatures whose Perception has advantage or disadvantage by
 * what only the DM knows (dim light), counted with what their conditions and effects give.
 */
export const PerceptionSchema = z.object({
  modes: z.record(id, mode).refine((m) => Object.keys(m).length <= PERCEPTION_MODES_MAX, { error: `At most ${PERCEPTION_MODES_MAX} creatures` }).optional(),
}).strict();
export type PerceptionAsk = z.infer<typeof PerceptionSchema>;
