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

import { collectSheetFeatures, readFeatureUses, type FeatureEntry, usesNotBegun } from '../../featureEntries';
import {
  costAmount,
  costPayerNames,
  dieActionFlat,
  dieActionFor,
  dieActionSides,
  poolRemaining,
  readFeaturePool,
  spendFromPool,
  dieRollsNone,
  GRANTED_PLUS_MAX,
  type DieAction,
  type RerollRollKind,
  restoreToPool,
} from '../fifthEdition';
import type { SourcedModifier } from './evaluate';
import { formulaValue } from './formula';
import type { Modifier } from './model';
import { baseFeatureName } from './srdFeatures';

/** A feature's dice action as the roll menu offers it. */
export interface DieChoice {
  /** The feature's place in the sheet's list (collectSheetFeatures), which a roll names it by. */
  index: number;
  name: string;
  action: DieAction;
  /** The die it rolls now; undefined for `set20`, `reroll` and `hit`. */
  sides: number | undefined;
  /** The number it adds or takes off in place of a die, for one pick. */
  flat?: number;
  /** How many times one use may take that number now: what it allows, and what it can pay for. Absent for one that is taken once. */
  picks?: number;
  /** What the feature has left to pay with (points, or uses); undefined where it counts none. */
  left: number | undefined;
  /** Why it cannot be used now, in words. */
  problem?: string;
}

/** The first feature on the sheet that goes by one of `names`, or a problem in words. */
function namedPayer(features: readonly FeatureEntry[], names: readonly string[]): { at: number; name: string } | string {
  const wanted = names.map(baseFeatureName);
  const at = features.findIndex((f) => wanted.includes(baseFeatureName(f.name)));
  return at < 0 ? `${names[0]} is not on the sheet` : { at, name: features[at].name };
}

/** The feature that pays for the action at `index`, with what it pays from: the feature itself, the one `from` names, or the one its `cost` names. */
function payerOf(features: readonly FeatureEntry[], index: number): { at: number; name: string } | string {
  const action = features[index]?.die;
  if (!action) return `${features[index]?.name ?? 'The feature'} rolls no die`;
  if (action.from) return namedPayer(features, [action.from]);
  const cost = features[index].cost;
  return cost ? namedPayer(features, costPayerNames(cost)) : { at: index, name: features[index].name };
}

/** `amount` charged to the payer at `at`: from its pool, else one use per point; a problem where it has too little left or counts nothing. */
function charge(features: readonly FeatureEntry[], payer: { at: number; name: string }, amount: number, sheet: unknown): FeatureEntry | { problem: string } | null {
  const entry = features[payer.at];
  const pool = readFeaturePool(entry.pool);
  if (pool) {
    const left = poolRemaining(pool, sheet);
    if (left < amount) return { problem: `${payer.name} has ${left} left, and this costs ${amount}` };
    return { ...entry, pool: spendFromPool(pool, amount, sheet).pool };
  }
  const uses = readFeatureUses(entry.uses);
  if (uses) {
    if (uses.max - uses.used < amount) return { problem: amount === 1 ? `No uses of ${payer.name} left` : `${payer.name} has ${uses.max - uses.used} ${uses.max - uses.used === 1 ? 'use' : 'uses'} left, and this costs ${amount}` };
    return { ...entry, uses: { ...uses, used: uses.used + amount } };
  }
  return usesNotBegun(entry) ? { problem: `${payer.name} has no uses yet` } : null;
}

/**
 * The sheet's features after feature `index` is used, where its `cost` names
 * another feature to pay (rules/fifthEdition.ts FeatureCost): the amount from
 * that feature's pool, else from its uses. A problem in words where the feature
 * has no cost, the payer is not on the sheet, counts nothing, or has too little left.
 */
export function featureCostAfter(features: readonly FeatureEntry[], index: number, sheet: unknown): { features: FeatureEntry[]; spent: { from: string; amount: number } } | { problem: string } {
  const cost = features[index]?.cost;
  if (!cost) return { problem: `${features[index]?.name ?? 'The feature'} costs nothing` };
  return namedCostAfter(features, costPayerNames(cost), costAmount(cost, sheet), sheet);
}

/**
 * The sheet's features after `amount` is spent by the first feature going by one of `names` (Metamagic's sorcery points:
 * castingOptions.ts): from its pool, else from its uses. A problem in words where it is not on the sheet, counts nothing,
 * or has too little left.
 */
export function namedCostAfter(features: readonly FeatureEntry[], names: readonly string[], amount: number, sheet: unknown): { features: FeatureEntry[]; spent: { from: string; amount: number } } | { problem: string } {
  const payer = namedPayer(features, names);
  if (typeof payer === 'string') return { problem: payer };
  const charged = charge(features, payer, amount, sheet);
  if (!charged) return { problem: `${payer.name} counts no uses` };
  if ('problem' in charged) return charged;
  return { features: features.map((f, i) => (i === payer.at ? charged : f)), spent: { from: payer.name, amount } };
}

/** The features with `amount` given back to what `name` took it from (namedCostAfter's `spent`): its pool, else its uses, never above what they hold. */
export function namedCostBack(features: readonly FeatureEntry[], name: string, amount: number): FeatureEntry[] {
  const at = features.findIndex((f) => baseFeatureName(f.name) === baseFeatureName(name));
  return features.map((f, i) => {
    if (i !== at) return f;
    const pool = readFeaturePool(f.pool);
    if (pool) return { ...f, pool: restoreToPool(pool, amount).pool };
    const uses = readFeatureUses(f.uses);
    return uses ? { ...f, uses: { ...uses, used: Math.max(0, uses.used - amount) } } : f;
  });
}

/** What the first of `names` on the sheet has left to pay with (the sorcery points); undefined where it is not on the sheet or counts nothing. */
export function namedLeft(features: readonly FeatureEntry[], names: readonly string[], sheet: unknown): number | undefined {
  const payer = namedPayer(features, names);
  return typeof payer === 'string' ? undefined : leftOf(features[payer.at], sheet);
}

/** What a feature's cost leaves to pay with, as the sheet holds it now: "2 Sorcery Points (5 left)"; undefined for a feature without a cost. */
export function featureCostText(features: readonly FeatureEntry[], index: number, sheet: unknown): string | undefined {
  const cost = features[index]?.cost;
  if (!cost) return undefined;
  const payer = namedPayer(features, costPayerNames(cost));
  const amount = costAmount(cost, sheet);
  if (typeof payer === 'string') return `${amount} ${costPayerNames(cost)[0]} (not on the sheet)`;
  const left = leftOf(features[payer.at], sheet);
  return `${amount} ${payer.name}${left === undefined ? '' : ` (${left} left)`}`;
}

/** What a payer has left: pool points, else uses; undefined where it counts neither. */
function leftOf(entry: FeatureEntry, sheet: unknown): number | undefined {
  const pool = readFeaturePool(entry.pool);
  if (pool) return poolRemaining(pool, sheet);
  const uses = readFeatureUses(entry.uses);
  return uses ? uses.max - uses.used : usesNotBegun(entry) ? 0 : undefined;
}

/**
 * The sheet's features after the dice action of feature `index` is charged for:
 * `amount` points from the payer's pool (1 where the action gives none), else
 * one of its uses; nothing for a feature that counts neither, unless another
 * feature pays (`from`), which must count something. A problem in words when
 * the action is not there, the payer is not, or it has too little left.
 * `picks`: how many times the use takes the action's number. Each costs, but a use of the feature's own is one.
 */
export function dieCostAfter(features: readonly FeatureEntry[], index: number, sheet: unknown, picks = 1): { features: FeatureEntry[] } | { problem: string } {
  const payer = payerOf(features, index);
  if (typeof payer === 'string') return { problem: payer };
  const action = features[index].die!;
  const cost = !action.from ? features[index].cost : undefined;
  const entry = features[payer.at];
  // A pool pays the points; uses pay one, unless the feature's cost says how many.
  const usesAmount = cost ? costAmount(cost, sheet) : 1;
  const amount = action.amount ?? (cost ? costAmount(cost, sheet) : 1);
  const pool = !!readFeaturePool(entry.pool);
  const charged = charge(features, payer, (pool ? amount : usesAmount) * (pool || payer.at !== index ? picks : 1), sheet);
  if (charged === null) return payer.at !== index ? { problem: `${payer.name} counts no uses` } : { features: [...features] };
  if ('problem' in charged) return charged;
  return { features: features.map((f, i) => (i === payer.at ? charged : f)) };
}

/**
 * The sheet's dice actions that fit a roll of `kind` (null: a roll of no
 * kind, which fits none) and whose it is, each with what it rolls and what is
 * left, or why it cannot be used now.
 */
export function dieChoices(sheet: unknown, kind: string | null | undefined, whose: DieAction['whose'] = 'own'): DieChoice[] {
  const features = collectSheetFeatures(sheet);
  return features.flatMap((f, index): DieChoice[] => {
    const action = dieActionFor(f, kind);
    if (!action || (action.whose !== whose && action.whose !== 'any')) return [];
    const sides = dieActionSides(action, sheet);
    const flat = dieActionFlat(action, sheet);
    const payer = payerOf(features, index);
    const left = typeof payer === 'string' ? undefined : leftOf(features[payer.at], sheet);
    const charged = dieCostAfter(features, index, sheet);
    const picks = Array.from({ length: action.picks ?? 0 }, (_, i) => i + 1).filter((n) => !('problem' in dieCostAfter(features, index, sheet, n))).length;
    const problem = flat === 0 ? `${f.name} adds nothing now` : !dieRollsNone(action.do) && sides === undefined && flat === undefined ? `${f.name} gives no die at this level` : 'problem' in charged ? charged.problem : undefined;
    return [{ index, name: f.name, action, sides, ...(flat !== undefined && { flat }), ...(picks > 0 && { picks }), left, ...(problem && { problem }) }];
  });
}

/** What a reroll is for, in words: a save's comes after a failed one (Indomitable, Diamond Soul), which the player or the DM knows and the roll does not. */
export const rerollText = (action: Pick<DieAction, 'on'>): string => (action.on.every((k) => k === 'save') ? 'Roll a failed save again' : 'Roll the d20 again');

/** What `hit` does, in the roll menu and the log. */
export const MISS_HITS = 'The missed attack hits';

/** What `straight` does, in the roll menu and the log. */
export const NO_DISADVANTAGE = 'No disadvantage, the first d20 counts';

/** What a choice adds or takes off with `picks` of it, as the menu and the log write it: "d10", "4". */
export const dieAmount = ({ sides, flat }: { sides?: number; flat?: number }, picks = 1): string => (flat === undefined ? `d${sides ?? '?'}` : String(flat * picks));

/** What a choice does, as a line for the roll menu or a hint: "Add d10 to the roll", "Add 2 to the roll, up to 3 times", "The d20 counts as 20", "Subtract d6 from the roll". */
export function dieChoiceText(choice: Pick<DieChoice, 'action' | 'sides' | 'flat' | 'picks'>): string {
  const { action } = choice;
  if (action.do === 'set20') return 'The d20 counts as 20';
  if (action.do === 'hit') return MISS_HITS;
  if (action.do === 'straight') return NO_DISADVANTAGE;
  if (action.do === 'reroll') return `${rerollText(action)}, the new roll counts`;
  return `${action.do === 'add' ? 'Add' : 'Subtract'} ${dieAmount(choice)} ${action.do === 'add' ? 'to' : 'from'} the roll${(choice.picks ?? 1) > 1 ? `, up to ${choice.picks} times` : ''}`;
}

/** What the holder's features add to a die it grants by the feature `granting` (model.ts `grantMore`): a number with the die, whether it may go on an Armor Class, and what comes at once for who gets it, each by its feature's name. `mods`: the holder's. */
export function grantExtras(mods: readonly SourcedModifier[], granting: string, sheet: unknown): { plus: number; ac: boolean; more: Array<Pick<Extract<Modifier, { kind: 'grantMore' }>, 'tempHp' | 'gives'> & { name: string }> } {
  const all = mods.flatMap(({ source, modifier: m }) => (m.kind === 'grantMore' && baseFeatureName(m.of) === baseFeatureName(granting) ? [{ name: source.name, m }] : []));
  return {
    plus: Math.min(GRANTED_PLUS_MAX, all.reduce((sum, { m }) => sum + (m.plus === undefined ? 0 : Math.max(0, formulaValue(m.plus, sheet))), 0)),
    ac: all.some(({ m }) => m.ac === true),
    more: all.flatMap(({ name, m }) => [...(m.tempHp !== undefined ? [{ name, tempHp: m.tempHp }] : []), ...(m.gives ? [{ name, gives: m.gives }] : [])]),
  };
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
