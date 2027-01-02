// Added for Mistwarden on 2027-01-02.
/** The payload of `feature.use` (services/featureUse.ts): one use of a feature whose effect says what it does (utils/rules/effects/model.ts), told apart by `do`. */

import { z } from 'zod';
import { FeatureHealSchema } from './featureHeal';

const base = {
  ...FeatureHealSchema.pick({ requestId: true, characterId: true, featureIndex: true, featureName: true, spend: true }).shape,
  /** Which one, where the feature has several of the kind: its place among them. */
  at: z.number().int().min(0).max(20).optional(),
};
const level = z.number().int().min(1).max(9);

export const FeatureUseSchema = z.discriminatedUnion('do', [
  /** Points or uses for a slot of `level` (`way` slot), or a slot of it for them (points). */
  z.object({ ...base, do: z.literal('trade'), way: z.enum(['slot', 'points']), level }).strict(),
]);
export type FeatureUseRequest = z.infer<typeof FeatureUseSchema>;
export type FeatureUseOf<D extends FeatureUseRequest['do']> = Extract<FeatureUseRequest, { do: D }>;
