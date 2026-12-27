// Added for Mistwarden on 2026-12-14. Duplicated directory: see model.ts.
/**
 * Temporary hit points a sheet's own features give on a trigger: the `tempHp`
 * modifiers with `on` (model.ts FeatureTempHpOn), read the way every other
 * modifier is, from the SRD table, a listed feature's own effects or an
 * instance mapping's copy. Pure, on both sides; the dice are rolled by the
 * caller's `rollDie`.
 *
 * - `rest`: as a short or a long rest ends (featureUses.ts takeRest);
 * - `longRest`: as a long rest ends;
 * - `rageStart`: as a Rage is put on (sheetMechanics.ts addEffect);
 * - `turnStart`: as the holder's turn starts (services/featureTurn.ts);
 * - `reckless`: as the holder puts Reckless Attack on (services/effectTempHp.ts).
 *
 * Temporary hit points never add together (SRD 5.1, "Temporary Hit Points"):
 * the best grant counts, and only where it is more than the sheet holds.
 */

import { MAX_TEMPORARY_HIT_POINTS } from '../hitPoints';
import { collectModifiers } from './evaluate';
import { formulaValue } from './formula';
import type { Effect, FeatureTempHpOn } from './model';
import { tempHpValue } from './tempHp';

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** Whether a trigger fires a modifier's `on`: a long rest is a rest too. */
const fires = (on: FeatureTempHpOn, trigger: FeatureTempHpOn): boolean => on === trigger || (on === 'rest' && trigger === 'longRest');

/**
 * Each of the sheet's grants for `trigger`, rolled, with the feature it comes from; 0-point grants left out. `applied`: the
 * table's effects on the holder, asked only for the states they carry (a grant may wait for one): what they give is no feature's.
 */
export function featureTempHpGrants(sheet: unknown, trigger: FeatureTempHpOn, rollDie: (sides: number) => number, applied?: readonly Effect[]): Array<{ name: string; amount: number }> {
  return collectModifiers({ sheet, applied: applied?.map((e) => ({ ...e, modifiers: [] })) }).flatMap(({ source, modifier: m }) => {
    if (m.kind !== 'tempHp' || !m.on || !fires(m.on, trigger)) return [];
    const amount = Math.min(MAX_TEMPORARY_HIT_POINTS, (m.amount === undefined ? 0 : Math.max(0, formulaValue(m.amount, sheet))) + (m.dice ? tempHpValue(m.dice, sheet, rollDie) : 0));
    return amount > 0 ? [{ name: source.name, amount }] : [];
  });
}

/** The best grant for `trigger`, or null where the sheet's features give none. */
export function bestFeatureTempHp(sheet: unknown, trigger: FeatureTempHpOn, rollDie: (sides: number) => number, applied?: readonly Effect[]): { name: string; amount: number } | null {
  return featureTempHpGrants(sheet, trigger, rollDie, applied).reduce<{ name: string; amount: number } | null>((best, g) => (!best || g.amount > best.amount ? g : best), null);
}

/**
 * The sheet with the best grant for `trigger` taken, where it is more than the
 * temporary hit points held; `taken` says what was given, `kept` what the
 * sheet held instead. The same sheet (the same object) where nothing changes.
 */
export function withFeatureTempHp<T>(sheet: T, trigger: FeatureTempHpOn, rollDie: (sides: number) => number, applied?: readonly Effect[]): { sheet: T; taken: { name: string; amount: number } | null; kept: number | null } {
  const best = bestFeatureTempHp(sheet, trigger, rollDie, applied);
  const hp = rec(rec(sheet).hp);
  if (!best || typeof hp.current !== 'number') return { sheet, taken: null, kept: null };
  const held = typeof hp.temporary === 'number' && hp.temporary > 0 ? hp.temporary : 0;
  if (held >= best.amount) return { sheet, taken: null, kept: held };
  // A grant the features give is no effect's: an effect's mark on the old points goes with them.
  const { temporaryFrom: _mark, ...rest } = hp;
  return { sheet: { ...rec(sheet), hp: { ...rest, temporary: best.amount } } as T, taken: best, kept: null };
}

/** Whether the sheet's features give temporary hit points on `trigger` at all (no roll). */
export const givesFeatureTempHp = (sheet: unknown, trigger: FeatureTempHpOn): boolean =>
  collectModifiers({ sheet }).some(({ modifier: m }) => m.kind === 'tempHp' && !!m.on && fires(m.on, trigger));
