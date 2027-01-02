// Added for Mistwarden on 2027-01-02.
/** The payload of `feature.use` (services/featureUse.ts): one use of a feature whose effect says what it does (utils/rules/effects/model.ts), told apart by `do`. */

import { z } from 'zod';
import { AHEAD_DICE_MAX } from '../utils/rules/effects/model';
import { FeatureHealSchema } from './featureHeal';
import { TypedRollSchema } from './typedRoll';

const base = {
  ...FeatureHealSchema.pick({ requestId: true, characterId: true, featureIndex: true, featureName: true, spend: true }).shape,
  /** Which one, where the feature has several of the kind: its place among them. */
  which: z.number().int().min(0).max(20).optional(),
};
/** One creature, by its token or its character. */
const creature = z.union([z.object({ tokenId: z.string().min(1).max(100) }).strict(), z.object({ characterId: z.string().min(1).max(100) }).strict()]);
const level = z.number().int().min(1).max(9);

export const FeatureUseSchema = z.discriminatedUnion('do', [
  /** Points or uses for a slot of `level` (`way` slot), or a slot of it for them (points). */
  z.object({ ...base, do: z.literal('trade'), way: z.enum(['slot', 'points']), level }).strict(),
  /** So many points of the price its user chooses, on `target` where it falls on another creature. `typed`: what its dice showed, thrown at the table, held to what they can show as it is used. */
  z.object({ ...base, do: z.literal('spend'), points: z.number().int().min(1).max(999), target: creature.optional(), typed: z.object({ total: z.number().int().min(0) }).strict().optional() }).strict(),
  /** The point the feature's aura or area is placed at, in map pixels as an area's anchor (validators/areas.ts). `typed`: what the dice of its temporary hit points showed, thrown at the table. */
  z.object({ ...base, do: z.literal('place'), mapId: z.string().min(1).max(100), at: z.object({ x: z.number().finite(), y: z.number().finite() }).strict(), typed: TypedRollSchema.optional() }).strict(),
  /** The creature whose defenses the feature shows. */
  z.object({ ...base, do: z.literal('study'), target: creature }).strict(),
  /** The item the feature makes. */
  z.object({ ...base, do: z.literal('make') }).strict(),
  /** The feature's dice rolled ahead of time, anew. `ask`: only answers what it rolls; `typed`: what each die showed at the table. */
  z.object({ ...base, do: z.literal('rollAhead'), ask: z.boolean().optional(), typed: z.array(z.number().int().min(1).max(20)).min(1).max(AHEAD_DICE_MAX).optional() }).strict(),
  /** One of them, by its id, for another creature's roll, which the DM changes by hand; one's own roll names it itself (validators/dice.ts `ahead`). */
  z.object({ ...base, do: z.literal('spendAhead'), die: z.string().min(1).max(100) }).strict(),
  /** The ally that may attack or move at once. */
  z.object({ ...base, do: z.literal('order'), target: creature }).strict(),
]);
export type FeatureUseRequest = z.infer<typeof FeatureUseSchema>;
export type FeatureUseOf<D extends FeatureUseRequest['do']> = Extract<FeatureUseRequest, { do: D }>;
