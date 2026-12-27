// Added for Mistwarden on 2026-12-25. Duplicated directory: see model.ts.
/**
 * A feature that heals when it is used (model.ts FeatureHeal): which one a listed feature has, what it has to give, and
 * what a use of it takes from the sheet. Pure; the server checks, rolls and heals (services/featureHeal.ts).
 */

import { readFeatureUses, usesNotBegun, type FeatureEntry } from '../../featureEntries';
import { costAmount, costPayerNames, poolRemaining, readFeaturePool, spendFromPool } from '../fifthEdition';
import { namedCostAfter } from './dice';
import { sheetModifiers } from './evaluate';
import { formulaValue } from './formula';
import { readEffects, type FeatureHeal } from './model';
import { baseFeatureName } from './srdFeatures';

/**
 * A use that costs one of the entry's own has nothing to pay with: its uses have not begun, or effects copied from an instance
 * mapping meet no count (removed by hand, or a sheet from before the mark). The SRD's are not copied and keep their own way.
 */
export const noCountToPay = (entry: Pick<FeatureEntry, 'uses' | 'blocksMode'>): boolean => usesNotBegun(entry) || (!entry.uses && entry.blocksMode?.effects === 'computed');

/** The healing of a feature the sheet lists: its own effects', else its mapping's; undefined for a feature that heals nobody. */
export function featureHealOf(sheet: unknown, entry: Pick<FeatureEntry, 'name' | 'effects' | 'uses' | 'blocksMode'>): FeatureHeal | undefined {
  const own = readEffects(entry.effects)?.flatMap((e) => (e.off ? [] : e.modifiers)).find((m) => m.kind === 'heal');
  if (own?.kind === 'heal') {
    const paidByUse = !own.cost && own.points !== 'pool' && !costsNothing(own);
    // Once per creature is the price of a feature without a count, not of one whose count has yet to begin.
    return paidByUse && (usesNotBegun(entry) || (!own.oncePerTarget && noCountToPay(entry))) ? undefined : own;
  }
  const name = baseFeatureName(entry.name);
  for (const { source, modifier } of sheetModifiers(sheet)) if (modifier.kind === 'heal' && baseFeatureName(source.name) === name) return modifier;
  return undefined;
}

/** Whether a use heals nothing and only gives an effect, or ends a condition (`cure` as a list) or a spell. */
export const healsNothing = (heal: FeatureHeal): boolean => (!!heal.gives || Array.isArray(heal.cure) || heal.cure === 'spell') && heal.points === undefined && !heal.dice && heal.amount === undefined;

/** Whether its action is a use's whole price: said so, or it only ends a condition (Stillness of Mind). */
export const costsNothing = (heal: FeatureHeal): boolean => !!heal.free || (Array.isArray(heal.cure) && healsNothing(heal));

/** How many creatures a use reaches at once, 1 at least; undefined for one that says no number. */
export const healAtMost = (heal: FeatureHeal, sheet: unknown): number | undefined => (heal.atMost === undefined ? undefined : Math.max(1, formulaValue(heal.atMost, sheet)));

/** The dice a use rolls ("1d10+7"), or the plain number where it rolls none; null for a feature whose user chooses the points. */
export function healExpression(heal: FeatureHeal, sheet: unknown): string | null {
  if (heal.points !== undefined) return null;
  const flat = heal.amount === undefined ? 0 : formulaValue(heal.amount, sheet);
  const count = heal.dice ? Math.min(100, Math.max(0, formulaValue(heal.dice.count, sheet))) : 0;
  if (count === 0) return String(Math.max(0, flat));
  return `${count}d${heal.dice!.sides}${flat ? `${flat > 0 ? '+' : '-'}${Math.abs(flat)}` : ''}`;
}

/** The points one use may give out: what is left in the pool, or the use's own share; null for a feature that has none to choose. */
export function healPointsLeft(heal: FeatureHeal, entry: Pick<FeatureEntry, 'pool'>, sheet: unknown): number | null {
  if (heal.points === undefined) return null;
  if (heal.points !== 'pool') return Math.max(0, formulaValue(heal.points, sheet));
  const pool = readFeaturePool(entry.pool);
  return pool ? poolRemaining(pool, sheet) : 0;
}

/**
 * The sheet's features after one use of feature `index` that gives `points`: `cost` from the feature that holds it, else
 * the points from its own pool, else one of its uses. A problem in words where there is too little left, unlike the sheet's
 * own counters, which a hand may take past their limit.
 */
export function healSpent(features: readonly FeatureEntry[], index: number, heal: FeatureHeal, points: number, sheet: unknown): { features: FeatureEntry[] } | { problem: string } {
  const entry = features[index];
  if (!entry) return { problem: 'That feature is not on the sheet' };
  const left = healPointsLeft(heal, entry, sheet);
  if (left !== null && points > left) return { problem: `${entry.name} has only ${left} ${left === 1 ? 'point' : 'points'} to give` };
  if (!heal.cost && costsNothing(heal)) return { features: [...features] };
  if (heal.cost) return namedCostAfter(features, costPayerNames(heal.cost), costAmount(heal.cost, sheet), sheet);
  const changed = (next: FeatureEntry) => ({ features: features.map((f, i) => (i === index ? next : f)) });
  if (heal.points === 'pool') return changed({ ...entry, pool: spendFromPool(readFeaturePool(entry.pool)!, points, sheet).pool });
  const uses = readFeatureUses(entry.uses);
  if (!uses && heal.oncePerTarget) return { features: [...features] };
  if (!uses) return { problem: `${entry.name} has no count of uses` };
  return uses.used >= uses.max ? { problem: `No uses of ${entry.name} left` } : changed({ ...entry, uses: { ...uses, used: uses.used + 1 } });
}
