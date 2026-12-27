// Added for Mistwarden on 2026-12-25. Duplicated directory: see model.ts.
/**
 * SRD 5.1, Half-Orc, Relentless Endurance: "When you are reduced to 0 hit points but not killed outright, you can drop to
 * 1 hit point instead. You can't use this feature again until you finish a long rest."
 *
 * And a feature that asks a save for it (model.ts `zeroHpSave`; Barbarian, Relentless Rage): which one a creature has now, and the
 * saves its sheet counts since the last rest (`zeroHpSaves`), by the feature's name. The server rolls (websocket/handlers/characters.ts).
 */

import { collectSheetFeatures, readFeatureUses, type FeatureEntry, usesNotBegun } from '../../featureEntries';
import type { SourcedModifier } from './evaluate';
import type { AbilityKey } from './model';
import { baseFeatureName } from './srdFeatures';

export const RELENTLESS_ENDURANCE = 'Relentless Endurance';

/** The most a use of the feature counts where the sheet lists it with none (srdFeatures.ts has the same). */
const ONE_USE = { max: 1, used: 0, recharge: 'long' as const };

/** SRD 5.1, Instant Death: at 0 hit points with damage left over that equals or exceeds the maximum. At 0 already, all of the damage is left over. */
export const killsOutright = ({ before, after, damage, max }: HitPointFall): boolean =>
  after <= 0 && max > 0 && damage > 0 && damage - Math.max(0, before) >= max;

/** A change of a sheet's own hit points: from `before` to `after`, by `damage` that neither a pool, temporary hit points nor a form took. */
export interface HitPointFall { before: number; after: number; damage: number; max: number }

/** Whether this fall is to 0 from above it by damage, and does not kill outright. A maximum of 0 leaves no hit point to stand on. */
const fallsAlive = (fall: HitPointFall): boolean => fall.before > 0 && fall.after <= 0 && fall.damage > 0 && fall.max > 0 && !killsOutright(fall);

/** The save that may keep a creature at 1 hit point, with its DC now. */
export interface ZeroHpSave { name: string; ability: AbilityKey; dc: number }

/** The saves made so far, by feature: only whole numbers above 0. */
const savesMade = (sheet: unknown): Record<string, number> => {
  const raw = (sheet as { zeroHpSaves?: unknown } | null | undefined)?.zeroHpSaves;
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.fromEntries(Object.entries(raw).filter(([, n]) => Number.isInteger(n) && n > 0)) : {};
};

/** The first save `mods` (the creature's collected modifiers) give against this fall; null for none. One feature listed twice is one. */
export function zeroHpSaveOf(mods: readonly SourcedModifier[], sheet: unknown, fall: HitPointFall): ZeroHpSave | null {
  if (!fallsAlive(fall)) return null;
  for (const { source: { name }, modifier: m } of mods) if (m.kind === 'zeroHpSave') return { name, ability: m.ability, dc: m.dc + (m.dcStep ?? 0) * (savesMade(sheet)[name] ?? 0) };
  return null;
}

/** The sheet's count after one more of these saves. */
export const zeroHpSaveCounted = (sheet: unknown, name: string): Record<string, number> => ({ ...savesMade(sheet), [name]: (savesMade(sheet)[name] ?? 0) + 1 });

/**
 * The sheet's features with the use spent, where this fall is one the feature stops, or null: to 0 from above it, by damage
 * whose rest is below the maximum (else the creature is dead: SRD 5.1, Instant Death), with a use left. A maximum of 0
 * leaves no hit point to stand on.
 */
export function enduresFall(sheet: unknown, fall: HitPointFall): FeatureEntry[] | null {
  if (!fallsAlive(fall)) return null;
  const features = collectSheetFeatures(sheet);
  const index = features.findIndex((f) => baseFeatureName(f.name) === baseFeatureName(RELENTLESS_ENDURANCE));
  if (index === -1 || usesNotBegun(features[index])) return null;
  const uses = readFeatureUses(features[index].uses) ?? ONE_USE;
  if (uses.used >= uses.max) return null;
  return features.map((f, i) => (i === index ? { ...f, uses: { ...uses, used: uses.used + 1 } } : f));
}
