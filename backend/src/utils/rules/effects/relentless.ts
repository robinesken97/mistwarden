// Added for Mistwarden on 2026-12-25. Duplicated directory: see model.ts.
/**
 * SRD 5.1, Half-Orc, Relentless Endurance: "When you are reduced to 0 hit points but not killed outright, you can drop to
 * 1 hit point instead. You can't use this feature again until you finish a long rest."
 */

import { collectSheetFeatures, readFeatureUses, type FeatureEntry } from '../../featureEntries';
import { baseFeatureName } from './srdFeatures';

export const RELENTLESS_ENDURANCE = 'Relentless Endurance';

/** The most a use of the feature counts where the sheet lists it with none (srdFeatures.ts has the same). */
const ONE_USE = { max: 1, used: 0, recharge: 'long' as const };

/** A change of a sheet's own hit points: from `before` to `after`, by `damage` that neither a pool, temporary hit points nor a form took. */
export interface HitPointFall { before: number; after: number; damage: number; max: number }

/**
 * The sheet's features with the use spent, where this fall is one the feature stops, or null: to 0 from above it, by damage
 * whose rest is below the maximum (else the creature is dead: SRD 5.1, Instant Death), with a use left. A maximum of 0
 * leaves no hit point to stand on.
 */
export function enduresFall(sheet: unknown, { before, after, damage, max }: HitPointFall): FeatureEntry[] | null {
  if (before <= 0 || after > 0 || damage <= 0 || max <= 0 || damage - before >= max) return null;
  const features = collectSheetFeatures(sheet);
  const index = features.findIndex((f) => baseFeatureName(f.name) === baseFeatureName(RELENTLESS_ENDURANCE));
  if (index === -1) return null;
  const uses = readFeatureUses(features[index].uses) ?? ONE_USE;
  if (uses.used >= uses.max) return null;
  return features.map((f, i) => (i === index ? { ...f, uses: { ...uses, used: uses.used + 1 } } : f));
}
