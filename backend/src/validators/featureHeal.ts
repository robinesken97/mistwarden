// Added for Mistwarden on 2026-12-25.
/** The payloads of `feature.heal` (services/featureHeal.ts), one use of a feature that heals (utils/rules/effects/heal.ts), and `feature.chance` (services/featureChance.ts). */

import { z } from 'zod';
import { FEATURE_POOL_MAX } from '../utils/rules/fifthEdition';

const id = z.string().min(1).max(100);
/** The most creatures one use names, and the most diseases and poisons it ends on one. */
export const HEAL_TARGETS_MAX = 30;
export const CURES_MAX = 20;

const target = z.object({
  tokenId: id.optional(),
  characterId: id.optional(),
  points: z.number().int().min(0).max(FEATURE_POOL_MAX).optional(),
  cures: z.number().int().min(1).max(CURES_MAX).optional(),
}).strict().refine((t) => !!t.tokenId !== !!t.characterId, { error: 'A target is a token or a character' });

/**
 * `requestId`: the client's own id of this use; sent again with it, nothing is spent or healed twice. The feature by its place on
 * the sheet and its name, as `character.die.grant` names it. No `targets`: the character itself. `points` and `cures` (each
 * worth `cure` points) where the feature's user chooses. `anyway`: the answer to a question asked back (`ask`). `spell`: the effect that ends, by its
 * id, for a feature that ends a spell. `spend` false
 * keeps the action in suggest mode, as for `economy.use`.
 */
export const FeatureHealSchema = z.object({
  requestId: id,
  characterId: id,
  featureIndex: z.number().int().min(0).max(10000),
  featureName: z.string().min(1).max(200),
  targets: z.array(target).min(1).max(HEAL_TARGETS_MAX).optional(),
  anyway: z.literal(true).optional(),
  spell: id.optional(),
  spend: z.boolean().optional(),
}).strict();
export type FeatureHealRequest = z.infer<typeof FeatureHealSchema>;

/** One use of a feature that works by chance (utils/rules/effects/chance.ts); its fields as above. */
export const FeatureChanceSchema = FeatureHealSchema.pick({ requestId: true, characterId: true, featureIndex: true, featureName: true, spend: true }).strict();
export type FeatureChanceRequest = z.infer<typeof FeatureChanceSchema>;
