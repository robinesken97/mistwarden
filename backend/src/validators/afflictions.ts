/** The DM's affliction events (websocket/handlers/afflictions.ts). */

import { z } from 'zod';
import { AFFLICTIONS } from '../utils/afflictions';
import { EffectApplySchema } from './effects';

/** `affliction.apply`: one disease, poison or madness on up to 20 characters or tokens. */
export const AfflictionApplySchema = z.object({
  affliction: z.enum(AFFLICTIONS.map((a) => a.id) as [string, ...string[]]),
  targets: EffectApplySchema.shape.targets,
  /** Kept from the players. Left out: true for a disease and Midnight Tears, false for the rest. */
  hidden: z.boolean().optional(),
  /** A disease before its symptoms show. */
  incubating: z.boolean().optional(),
  /** Drow poison: the save failed by 5 or more. */
  failedByFive: z.boolean().optional(),
  /** Madness: a d100 rolled at the table (100 for "00"); the server rolls each creature's where left out. */
  roll: z.number().int().min(1).max(100).optional(),
}).strict();
export type AfflictionApply = z.infer<typeof AfflictionApplySchema>;

/** `affliction.advance`: one step of one creature's affliction, after a rest or a repeated save. */
export const AfflictionAdvanceSchema = z.object({
  /** The effect row's id (`effects.state`). */
  id: z.string().min(1).max(100),
  /** A save made at the table; the server rolls it where left out. */
  result: z.enum(['success', 'failure']).optional(),
  /** Cackle Fever's d6 rolled at the table. */
  d6: z.number().int().min(1).max(6).optional(),
  /** Sight Rot: a dose of Eyebright ointment put on before this rest. */
  ointment: z.boolean().optional(),
}).strict();
export type AfflictionAdvance = z.infer<typeof AfflictionAdvanceSchema>;
