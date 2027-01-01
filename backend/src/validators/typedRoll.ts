// Added for Mistwarden on 2026-12-25.
/**
 * A roll made with real dice, as a player types it: the total with everything the player added, and, where they say so,
 * that the d20 showed a 1 or a 20. Used by combat.save, item.scroll.read, initiative.roll and the others a player throws by hand (services/typedRolls.ts).
 */

import { z } from 'zod';

export const TYPED_TOTAL = { min: -20, max: 99 } as const;
const wrong = { error: `The total is a whole number from ${TYPED_TOTAL.min} to ${TYPED_TOTAL.max}` };

/** Spread into an answer that is itself the typed roll (combat.save). */
export const typedRollFields = {
  total: z.number(wrong).int(wrong).min(TYPED_TOTAL.min, wrong).max(TYPED_TOTAL.max, wrong),
  natural: z.union([z.literal(1), z.literal(20)], { error: 'natural is 1 or 20' }).optional(),
};
export const TypedRollSchema = z.object(typedRollFields).strict();
export type TypedRoll = z.infer<typeof TypedRollSchema>;

const wrongFace = { error: 'A d20 shows 1 to 20' };
/** What an attack's d20s showed, in the order thrown: two with advantage or disadvantage, three where a feature adds one. */
export const typedFaces = z.array(z.number(wrongFace).int(wrongFace).min(1, wrongFace).max(20, wrongFace)).min(1).max(3);

/** A check the server rolls, thrown by hand instead (stealth.roll, effect.escape, effect.dispel): `ask` only answers what it would roll, `typed` is the total thrown. */
export const byHandFields = { ask: z.boolean().optional(), typed: TypedRollSchema.optional() };
