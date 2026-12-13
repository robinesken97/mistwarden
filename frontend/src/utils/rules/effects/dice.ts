// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * Dice actions: what a feature does with a die after a roll is seen (the
 * `die` block of a feature entry, rules/fifthEdition.ts DieAction), and the
 * dice a cantrip gives.
 *
 * Pure, on both sides: the roll menu lists `dieChoices`, the server spends
 * what `dieCostAfter` says. A die action is a roll of its own (the log names
 * what it adds to or takes from), never an edit of a roll already made.
 */

import { collectSheetFeatures, readFeatureUses, type FeatureEntry } from '../../featureEntries';
import {
  dieActionSides,
  poolRemaining,
  readFeaturePool,
  spendFromPool,
  dieRollsNone,
  type DieAction,
  type RerollRollKind,
} from '../fifthEdition';
import { baseFeatureName } from './srdFeatures';

/** A feature's dice action as the roll menu offers it. */
export interface DieChoice {
  /** The feature's place in the sheet's list (collectSheetFeatures), which a roll names it by. */
  index: number;
  name: string;
  action: DieAction;
  /** The die it rolls now; undefined for `set20` and `reroll`. */
  sides: number | undefined;
  /** What the feature has left to pay with (points, or uses); undefined where it counts none. */
  left: number | undefined;
  /** Why it cannot be used now, in words. */
  problem?: string;
}

/** The feature that pays for the action at `index`, with what it pays from: the feature itself, or the one `from` names. */
function payerOf(features: readonly FeatureEntry[], index: number): { at: number; name: string } | string {
  const action = features[index]?.die;
  if (!action) return `${features[index]?.name ?? 'The feature'} rolls no die`;
  if (!action.from) return { at: index, name: features[index].name };
  const at = features.findIndex((f) => baseFeatureName(f.name) === baseFeatureName(action.from!));
  return at < 0 ? `${action.from} is not on the sheet` : { at, name: features[at].name };
}

/** What a payer has left: pool points, else uses; undefined where it counts neither. */
function leftOf(entry: FeatureEntry, sheet: unknown): number | undefined {
  const pool = readFeaturePool(entry.pool);
  if (pool) return poolRemaining(pool, sheet);
  const uses = readFeatureUses(entry.uses);
  return uses ? uses.max - uses.used : undefined;
}

/**
 * The sheet's features after the dice action of feature `index` is charged for:
 * `amount` points from the payer's pool (1 where the action gives none), else
 * one of its uses; nothing for a feature that counts neither, unless another
 * feature pays (`from`), which must count something. A problem in words when
 * the action is not there, the payer is not, or it has too little left.
 */
export function dieCostAfter(features: readonly FeatureEntry[], index: number, sheet: unknown): { features: FeatureEntry[] } | { problem: string } {
  const payer = payerOf(features, index);
  if (typeof payer === 'string') return { problem: payer };
  const action = features[index].die!;
  const entry = features[payer.at];
  const amount = action.amount ?? 1;
  const pool = readFeaturePool(entry.pool);
  const uses = readFeatureUses(entry.uses);
  let charged: FeatureEntry;
  if (pool) {
    const left = poolRemaining(pool, sheet);
    if (left < amount) return { problem: `${payer.name} has ${left} left, and this costs ${amount}` };
    charged = { ...entry, pool: spendFromPool(pool, amount, sheet).pool };
  } else if (uses) {
    if (uses.used >= uses.max) return { problem: `No uses of ${payer.name} left` };
    charged = { ...entry, uses: { ...uses, used: uses.used + 1 } };
  } else if (payer.at !== index) {
    return { problem: `${payer.name} counts no uses` };
  } else {
    return { features: [...features] };
  }
  return { features: features.map((f, i) => (i === payer.at ? charged : f)) };
}

/**
 * The sheet's dice actions that fit a roll of `kind` (null: a roll of no
 * kind, which fits none) and whose it is, each with what it rolls and what is
 * left, or why it cannot be used now.
 */
export function dieChoices(sheet: unknown, kind: string | null | undefined, whose: 'own' | 'other' = 'own'): DieChoice[] {
  const features = collectSheetFeatures(sheet);
  return features.flatMap((f, index): DieChoice[] => {
    const action = f.die;
    if (!action || action.whose !== whose || !action.on.includes(kind as RerollRollKind)) return [];
    const sides = dieActionSides(action, sheet);
    const payer = payerOf(features, index);
    const left = typeof payer === 'string' ? undefined : leftOf(features[payer.at], sheet);
    const charged = dieCostAfter(features, index, sheet);
    const problem = !dieRollsNone(action.do) && sides === undefined ? `${f.name} gives no die at this level` : 'problem' in charged ? charged.problem : undefined;
    return [{ index, name: f.name, action, sides, left, ...(problem && { problem }) }];
  });
}

/** What a choice does, as a line for the roll menu or a hint: "Add d10 to the roll", "The d20 counts as 20", "Subtract d6 from the roll". */
export function dieChoiceText(choice: Pick<DieChoice, 'action' | 'sides'>): string {
  const { action, sides } = choice;
  if (action.do === 'set20') return 'The d20 counts as 20';
  if (action.do === 'reroll') return 'Roll the d20 again, the new roll counts';
  return `${action.do === 'add' ? 'Add' : 'Subtract'} d${sides ?? '?'} ${action.do === 'add' ? 'to' : 'from'} the roll`;
}

// --- Cantrips that give a die ----------------------------------------------

/**
 * SRD 5.1 cantrips that give another creature a die to add to a roll, by lower
 * case name (the die and the rolls it fits as the spell words them: Guidance,
 * one ability check; Resistance, one saving throw). Held on the target's sheet
 * as a granted die (`GrantedDie.on`) until a roll spends it.
 */
export const SRD_SPELL_DICE: Readonly<Record<string, { name: string; die: number; on: RerollRollKind[] }>> = {
  guidance: { name: 'Guidance', die: 4, on: ['check'] },
  resistance: { name: 'Resistance', die: 4, on: ['save'] },
};

/** The SRD die cantrip a spell name is, or undefined. */
export const spellDie = (spell: string): { name: string; die: number; on: RerollRollKind[] } | undefined => SRD_SPELL_DICE[spell.trim().toLowerCase()];
