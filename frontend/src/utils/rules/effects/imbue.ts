// Added for Mistwarden on 2026-12-25. Duplicated directory: see model.ts.
/**
 * Known options put into items: a feature's choice (choices.ts) whose picks are not written as what their holder can do, but
 * each go into an item of the inventory, a limited number at once (`FeatureChoice.imbue`). Pure, on both sides.
 *
 * - An option's mapping says what the item gains (`FeatureMapping.imbue`): a magic bonus, effects, attunement.
 * - The item's row carries it (`imbued`), beside its own effects, which stay as they are: evaluate.ts reads both while the row
 *   is in use. A bonus or an attunement it gave the row goes with it.
 * - An option is in one item at a time: put into another, it leaves the first. Past the limit the oldest ends.
 * - "After a long rest": a feature whose entry counts uses pays one for each item; the rest that brings them back is theirs
 *   (`uses: { max, recharge: 'long' }`). One without uses is held by the table.
 */

import { readFeatureUses, type FeatureUses } from '../../featureEntries';
import { weaponBonus } from './attacks';
import { readEffects, type Effect, type Formula } from './model';

/** On a choice: how many of its options are in items at once. */
export interface ImbueLimit { active: Formula }
/** On an option's mapping: the kinds of item it goes into (any where absent), and what the item gains. */
export interface ImbueSpec { into?: string[]; bonus?: 1 | 2 | 3; attunement?: true; effects?: Effect[] }
/** On an inventory row: the option in it. `order`: when, against the feature's others; `bonus`, `attunement`: what it gave the row itself. */
export interface Imbued { feature: string; option: string; name: string; order: number; bonus?: number; attunement?: true; effects?: Effect[] }

type Row = Record<string, unknown>;
const rec = (value: unknown): Row => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {});

/** The option in an item, as stored, or undefined for none that reads. */
export function readImbued(row: unknown): Imbued | undefined {
  const i = rec(rec(row).imbued);
  if (typeof i.feature !== 'string' || typeof i.option !== 'string' || typeof i.name !== 'string') return undefined;
  const effects = readEffects(i.effects);
  return {
    feature: i.feature, option: i.option, name: i.name, order: typeof i.order === 'number' && Number.isFinite(i.order) ? i.order : 0,
    ...(typeof i.bonus === 'number' && { bonus: i.bonus }), ...(i.attunement === true && { attunement: true as const }), ...(effects && { effects }),
  };
}

/** What the option in an item does while the item is in use. */
export const imbuedEffects = (row: unknown): Effect[] => (readImbued(row)?.effects ?? []).map((e) => ({ ...e, source: { ...e.source, kind: 'item' as const } }));

/** The row without the option in it: its bonus and its attunement as they were. */
export function withoutImbued(row: Row): Row {
  const was = readImbued(row);
  if (!was) return row;
  const { imbued: _gone, ...rest } = row;
  const armor = rec(rest.armor);
  if (was.bonus !== undefined) {
    // Only where it is still the option's: a bonus the owner changed meanwhile is theirs.
    if (rest.bonus === was.bonus) delete rest.bonus;
    if (rest.armor && armor.bonus === was.bonus) { const { bonus: _b, ...plain } = armor; rest.armor = plain; }
  }
  if (was.attunement) Object.assign(rest, { requiresAttunement: false, attuned: false });
  return rest;
}

/** Why the option cannot go into this row, or null. */
export function imbueRefusal(row: Row, spec: ImbueSpec): string | null {
  const name = String(row.name);
  const { kind } = row;
  const armor = rec(row.armor);
  const kinds = [kind, armor.kind === 'shield' ? 'shield' : row.armor ? 'armor' : undefined].filter((k): k is string => typeof k === 'string');
  // A row typed by hand says no kind: the table knows what it is.
  if (spec.into && kinds.length > 0 && !kinds.some((k) => spec.into!.includes(k))) return `${name} is no ${spec.into.join(' or ')}`;
  if (typeof row.quantity === 'number' && row.quantity > 1) return `${name} is ${row.quantity} items in one row: put one in a row of its own first`;
  if (spec.bonus && ((typeof armor.bonus === 'number' && armor.bonus > 0) || (weaponBonus(name, row as { bonus?: number | null }) ?? 0) > 0)) return `${name} has a magic bonus of its own`;
  if (spec.attunement && row.requiresAttunement) return `${name} asks for attunement of its own`;
  return null;
}

/** The row with the option in it. */
export function withImbued(row: Row, mark: Pick<Imbued, 'feature' | 'option' | 'name' | 'order'>, spec: ImbueSpec): Row {
  const armor = rec(row.armor);
  return {
    ...row,
    ...(spec.bonus && (row.armor ? { armor: { ...armor, bonus: spec.bonus } } : { bonus: spec.bonus })),
    ...(spec.attunement && { requiresAttunement: true, attuned: false }),
    imbued: { ...mark, ...(spec.bonus && { bonus: spec.bonus }), ...(spec.attunement && { attunement: true }), ...(spec.effects?.length && { effects: JSON.parse(JSON.stringify(spec.effects)) as Effect[] }) },
  };
}

/**
 * `row` with the option that is in `from`, another row for the same item (what an unidentified item truly is), whatever the
 * item turns out to be: a bonus or an attunement of its own stays its own, and the option gives none beside it.
 */
export function withImbuedOf(row: Row, from: Row): Row {
  const mark = readImbued(from);
  if (!mark) return row;
  const { bonus, attunement, effects, ...at } = mark;
  const own = withoutImbued(row);
  const magic = imbueRefusal({ ...own, quantity: 1 }, { bonus: 1 }) !== null;
  return withImbued(own, at, {
    ...(bonus && !magic && { bonus: bonus as 1 | 2 | 3 }), ...(attunement && !own.requiresAttunement && { attunement }), ...(effects && { effects }),
  });
}

/** The uses with one more spent, or undefined where none is left. */
export function oneUse(uses: unknown): FeatureUses | undefined {
  const read = readFeatureUses(uses);
  return read && read.used < read.max ? { ...read, used: read.used + 1 } : undefined;
}
