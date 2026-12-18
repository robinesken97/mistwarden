// Added for Mistwarden on 2026-12-18.
/** The requests of /api/characters/:id/choices (services/characterChoices.ts). */

import { z } from 'zod';
import { CHOICE_TEXT_MAX } from '../utils/rules/effects/choices';

const feature = z.string().trim().min(1).max(220);
const option = z.string().trim().min(1).max(CHOICE_TEXT_MAX);
const detail = z.string().trim().min(1).max(CHOICE_TEXT_MAX).optional();

/** POST: pick an option, take one back, or replace one known (`out`) by another. `feature` is the choice's key from the list. */
export const ChoiceChangeSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('pick'), feature, option, detail }).strict(),
  z.object({ action: z.literal('unpick'), feature, option }).strict(),
  z.object({ action: z.literal('swap'), feature, out: option, option, detail }).strict(),
]);
export type ChoiceChange = z.infer<typeof ChoiceChangeSchema>;

/** GET: with a class and a level together, what taking the class to that level opens (the level-up's choice step). */
export const ChoicesQuerySchema = z.object({
  class: z.string().trim().min(1).max(100).optional(),
  level: z.coerce.number().int().min(1).max(20).optional(),
}).strict().refine((q) => (q.class === undefined) === (q.level === undefined), { message: 'class and level go together' });
