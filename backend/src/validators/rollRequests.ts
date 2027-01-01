// Added for Mistwarden on 2026-12-25.
/** The payloads of the DM's roll requests (services/rollRequests.ts). */

import { TypedRollSchema } from './typedRoll';
import { z } from 'zod';
import { ABILITY_KEYS, FIFTH_EDITION_SKILLS, MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE } from '../utils/rules/fifthEdition';
import { EffectApplySchema } from './effects';

const id = z.string().min(1).max(100);
const ability = z.enum(ABILITY_KEYS, { error: 'ability must be str, dex, con, int, wis or cha' });
const skill = z.string().refine((key) => FIFTH_EDITION_SKILLS.some((s) => s.key === key), { error: 'skill must be one of the eighteen skills' });

/** The highest DC a request may name. */
export const CHECK_DC_MAX = 99;

/** SRD 5.1, Blinded: "automatically fails any ability check that requires sight". */
const sight = z.literal(true).optional();

/** What is asked: an ability check, a skill check (`ability` in place of the skill's own) or a saving throw. `sight`: the check needs sight. */
export const AskedCheckSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ability'), ability, sight }).strict(),
  z.object({ kind: z.literal('skill'), skill, ability: ability.optional(), sight }).strict(),
  z.object({ kind: z.literal('save'), ability }).strict(),
], { error: 'check must be an ability check, a skill check or a saving throw' });
export type AskedCheck = z.infer<typeof AskedCheckSchema>;

/** `check.request`: the DM asks characters or tokens (as `effect.apply` names them, at most 20) for one roll each. `showDc`: the players asked are told the DC and how it went. */
export const CheckRequestSchema = z.object({
  targets: EffectApplySchema.shape.targets,
  check: AskedCheckSchema,
  dc: z.number().int().min(1).max(CHECK_DC_MAX).optional(),
  showDc: z.boolean().optional(),
}).strict().refine((r) => !r.showDc || r.dc !== undefined, { error: 'showDc needs a dc' });
export type CheckRequest = z.infer<typeof CheckRequestSchema>;

/**
 * `check.answer`: one creature's roll, made by the server, with `face`, the d20 rolled at the table, or with `typed`, the
 * total rolled with real dice (validators/typedRoll.ts). `mode` is what the roller picked, for a roll in the app only;
 * `bonus` the DM's alone, for a creature whose bonus the server cannot read. `told`: the keys of the prompt's `offers` that
 * are switched on, what the roller's features do in a situation the app cannot know; one that is not offered counts for nothing.
 */
export const CheckAnswerSchema = z.object({
  requestId: id,
  creatureId: id,
  face: z.number().int().min(1).max(20).optional(),
  typed: TypedRollSchema.optional(),
  mode: z.enum(['advantage', 'disadvantage'], { error: 'mode must be advantage or disadvantage' }).optional(),
  bonus: z.number().int().min(MIN_BONUS_OVERRIDE).max(MAX_BONUS_OVERRIDE).optional(),
  told: z.array(z.string().min(1).max(400)).min(1).max(20).optional(),
}).strict()
  .refine((a) => !a.told || !a.mode, { error: 'A situation brings its own advantage: give the mode or the situations, not both' })
  .refine((a) => (a.face === undefined && !a.typed) || !a.mode, { error: 'A d20 rolled at the table is the one that counts: advantage was rolled there' })
  .refine((a) => a.face === undefined || !a.typed, { error: 'Give the d20 or the total, not both' });
export type CheckAnswer = z.infer<typeof CheckAnswerSchema>;

/** `check.close`: the DM ends a request with what was rolled, or with `withdraw` as if it had not been asked. */
export const CheckCloseSchema = z.object({ requestId: id, withdraw: z.boolean().optional() }).strict();
export type CheckClose = z.infer<typeof CheckCloseSchema>;
