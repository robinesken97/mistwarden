// Added for Mistwarden on 2026-12-25.
/** The payloads of hiding and surprise (services/stealth.ts). */

import { z } from 'zod';
import { MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE } from '../utils/rules/fifthEdition';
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

/** `stealth.clear`: forget a token's total; with no `tokenId` every one, the DM's alone. */
export const StealthClearSchema = z.object({ tokenId: id.optional() }).strict();
export type StealthClear = z.infer<typeof StealthClearSchema>;

/**
 * `stealth.compare` and `surprise.suggest`: `modes` names the creatures whose Perception has advantage or disadvantage by
 * what only the DM knows (dim light), counted with what their conditions and effects give.
 */
export const PerceptionSchema = z.object({
  modes: z.record(id, mode).refine((m) => Object.keys(m).length <= PERCEPTION_MODES_MAX, { error: `At most ${PERCEPTION_MODES_MAX} creatures` }).optional(),
}).strict();
export type PerceptionAsk = z.infer<typeof PerceptionSchema>;
