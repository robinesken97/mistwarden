// Added for Mistwarden on 2026-12-25. Duplicated directory: see model.ts.
/**
 * SRD 5.1, Half-Orc, Relentless Endurance: "When you are reduced to 0 hit points but not killed outright, you can drop to
 * 1 hit point instead. You can't use this feature again until you finish a long rest."
 *
 * A feature that does the same by its own effects (model.ts `zeroHpStay`), for its use or for what another feature pays. And one that
 * asks a save for it (`zeroHpSave`; Barbarian, Relentless Rage): which one a creature has now, and the saves its sheet counts since the
 * last rest (`zeroHpSaves`), by the feature's name. The server rolls (websocket/handlers/characters.ts).
 */

import { collectSheetFeatures, readFeatureUses, type FeatureEntry, usesNotBegun } from '../../featureEntries';
import type { SourcedModifier } from './evaluate';
import { costAmount, costPayerNames } from '../fifthEdition';
import { namedCostAfter } from './dice';
import type { AbilityKey, DamageType } from './model';
import { baseFeatureName } from './srdFeatures';

export const RELENTLESS_ENDURANCE = 'Relentless Endurance';

/** The most a use of the feature counts where the sheet lists it with none (srdFeatures.ts has the same). */
const ONE_USE = { max: 1, used: 0, recharge: 'long' as const };

/** SRD 5.1, Instant Death: at 0 hit points with damage left over that equals or exceeds the maximum. At 0 already, all of the damage is left over. */
export const killsOutright = ({ before, after, damage, max }: HitPointFall): boolean =>
  after <= 0 && max > 0 && damage > 0 && damage - Math.max(0, before) >= max;

/**
 * A change of a sheet's own hit points: from `before` to `after`, by `damage` that neither a pool, temporary hit points nor a form took.
 * `taken` is all the creature took of it, temporary hit points and a form included, `types` the damage types where they are known.
 */
export interface HitPointFall { before: number; after: number; damage: number; max: number; taken?: number; types?: readonly DamageType[]; critical?: boolean }

/** Whether this fall is to 0 from above it by damage, and does not kill outright (`outright`: or does). A maximum of 0 leaves no hit point to stand on. */
const fallsAlive = (fall: HitPointFall, outright = false): boolean => fall.before > 0 && fall.after <= 0 && fall.damage > 0 && fall.max > 0 && (outright || !killsOutright(fall));

/** The save that may keep a creature at 1 hit point, with its DC now: `counted` raises the next one's, `features` is the sheet's list after a success. */
export interface ZeroHpSave { name: string; ability: AbilityKey; dc: number; counted: boolean; features?: FeatureEntry[] }

/** The saves made so far, by feature: only whole numbers above 0. */
const savesMade = (sheet: unknown): Record<string, number> => {
  const raw = (sheet as { zeroHpSaves?: unknown } | null | undefined)?.zeroHpSaves;
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.fromEntries(Object.entries(raw).filter(([, n]) => Number.isInteger(n) && n > 0)) : {};
};

/**
 * The first save `mods` (the creature's collected modifiers) give against this fall; null for none. One feature listed twice is one.
 * shortcut: one save a fall, a second feature's is not asked where the first fails; ask in turn once a class mix has two.
 */
export function zeroHpSaveOf(mods: readonly SourcedModifier[], sheet: unknown, fall: HitPointFall): ZeroHpSave | null {
  for (const { source: { name }, modifier: m } of mods) {
    if (m.kind !== 'zeroHpSave' || !fallsAlive(fall, m.outright) || (m.notCritical && fall.critical) || m.notFrom?.some((type) => fall.types?.includes(type))) continue;
    const features = m.spends ? withUseSpent(collectSheetFeatures(sheet), name) : undefined;
    if (features === null) continue;
    return { name, ability: m.ability, dc: m.dc + (m.dcStep ?? 0) * (savesMade(sheet)[name] ?? 0) + (m.dcDamage ? fall.taken ?? fall.damage : 0), counted: m.dcStep !== undefined, ...(features && { features }) };
  }
  return null;
}

/** The sheet's count after one more of these saves. */
export const zeroHpSaveCounted = (sheet: unknown, name: string): Record<string, number> => ({ ...savesMade(sheet), [name]: (savesMade(sheet)[name] ?? 0) + 1 });

/** The features with a use of the one of this name spent; null where the sheet has none of it, or no use left. */
function withUseSpent(features: readonly FeatureEntry[], name: string): FeatureEntry[] | null {
  const index = features.findIndex((f) => baseFeatureName(f.name) === baseFeatureName(name));
  if (index === -1 || usesNotBegun(features[index])) return null;
  const uses = readFeatureUses(features[index].uses) ?? ONE_USE;
  if (uses.used >= uses.max) return null;
  return features.map((f, i) => (i === index ? { ...f, uses: { ...uses, used: uses.used + 1 } } : f));
}

/** How the use a list has just spent of the feature of this name is told: once it is gone, and as an offer. Only its one use has a rest to name. */
export function useSpentText(features: readonly FeatureEntry[], name: string): { spent: string; offered: string } {
  const uses = readFeatureUses(features.find((f) => baseFeatureName(f.name) === baseFeatureName(name))?.uses);
  if (uses?.max !== 1 || uses.recharge === 'none') return { spent: 'for one use', offered: 'for one use' };
  return uses.recharge === 'dawn' ? { spent: 'used until dawn', offered: 'once per day' } : { spent: `used until a ${uses.recharge} rest`, offered: `once per ${uses.recharge} rest` };
}

/** What keeps a creature at 1 hit point without a save: the feature, the sheet's list once that is spent, and what another feature pays for it. */
export interface Endures { name: string; features: FeatureEntry[]; cost?: { from: string; amount: number } }

/**
 * The feature that stops this fall, its cost taken off, or null: Relentless Endurance by its name, or one whose effects say so (`mods`: the
 * creature's collected modifiers), with a use left or the points another feature pays. Those that cost nothing come first.
 */
export function enduresFall(sheet: unknown, fall: HitPointFall, mods: readonly SourcedModifier[] = []): Endures | null {
  const own = mods.flatMap(({ source: { name }, modifier: m }) => (m.kind === 'zeroHpStay' ? [{ name, cost: m.cost, outright: m.outright }] : []));
  const all = [{ name: RELENTLESS_ENDURANCE, cost: undefined, outright: undefined }, ...own].filter((s) => fallsAlive(fall, s.outright));
  if (all.length === 0) return null;
  const list = collectSheetFeatures(sheet);
  for (const { name } of all.filter((s) => !s.cost)) {
    const features = withUseSpent(list, name);
    if (features) return { name, features };
  }
  for (const { name, cost } of all) {
    const after = cost && namedCostAfter(list, costPayerNames(cost), costAmount(cost, sheet), sheet);
    if (after && 'features' in after) return { name, features: after.features, cost: after.spent };
  }
  return null;
}
