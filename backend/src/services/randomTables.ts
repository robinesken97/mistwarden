// Added for Mistwarden on 2026-12-25.
/**
 * A campaign's random tables as pure functions: the totals a die expression
 * can come to, whether the rows cover them, weights turned into ranges, and a
 * roll that follows a row to the table it names.
 */

import type { z } from 'zod';
import type { DamageType } from '../utils/rules/effects/model';
import { DiceParserError, parseDiceExpression, rollDice, type DiceRoll } from '../utils/dice-parser';
import { MAX_RESULT_EFFECTS, MAX_ROW_BOUND, type Amount, type Coin, type Hindrance, type LibraryRef, type RowGives, type TableEffect, type TableRowSchema } from '../validators/randomTables';

export interface TableRow {
  from: number;
  to: number;
  text: string;
  /** Another table of the same campaign that this row rolls on. */
  tableId?: string;
  /** Or a table of the instance's library, by its source and key: it stays named while no such table is stored. */
  libraryTable?: LibraryRef;
  /** What the row gives beside its text. */
  gives?: RowGives;
}

export type TableRowInput = z.infer<typeof TableRowSchema>;

export interface StoredTable {
  id: string;
  name: string;
  die: string;
  rows: TableRow[];
  /** A library table's own reference. */
  library?: LibraryRef;
}

/** The most tables one roll goes through, the first included; this ends a loop between tables. */
export const MAX_TABLE_DEPTH = 5;
/** The most rolls on tables one result takes, and the most different items, and creatures, it holds. */
export const MAX_TABLE_ROLLS = 100;
export const MAX_RESULT_ITEMS = 100;
/** The most the rows of a table that gives something or names a library table take as JSON, so that a campaign's tables fit its archive. */
export const MAX_ROWS_BYTES = 90_000;

/** A roll over one of the limits: refused as a whole. */
export class TableLimitError extends Error {}

type Checked<T> = ({ ok: true } & T) | { ok: false; error: string };

const DIE_REFUSAL = 'The die must be dice and whole numbers, added or subtracted, such as d100, 2d6 or 1d8+2';
const DIE_TERM = /^(?:(\d*)d(\d+)(?:(kh|kl|dl)(\d+))?|(\d+))$/i;

/** The lowest and highest total of a table's die expression. Only + and -, so every total between the two can come up. */
export function totalRange(die: string): Checked<{ min: number; max: number }> {
  try {
    parseDiceExpression(die);
  } catch (error) {
    if (error instanceof DiceParserError) return { ok: false, error: `Invalid die: ${error.message}` };
    throw error;
  }
  // Split before each sign: "2d6-1" is "2d6", "-1".
  const parts = die.replace(/\s*([+-])\s*/g, '$1').split(/(?=[+-])/);
  let min = 0;
  let max = 0;
  let dice = false;
  for (const part of parts) {
    const sign = part.startsWith('-') ? -1 : 1;
    const term = DIE_TERM.exec(part.replace(/^[+-]/, ''));
    if (!term) return { ok: false, error: DIE_REFUSAL };
    const [, count, sides, keep, keepCount, number] = term;
    let low: number;
    let high: number;
    if (number !== undefined) {
      low = high = Number(number);
    } else {
      dice = true;
      const rolled = count ? Number(count) : 1;
      const n = Number(keepCount);
      const kept = !keep ? rolled : keep.toLowerCase() === 'dl' ? Math.max(rolled - n, 0) : Math.min(n, rolled);
      low = kept;
      high = kept * Number(sides);
    }
    min += sign > 0 ? low : -high;
    max += sign > 0 ? high : -low;
  }
  if (!dice) return { ok: false, error: DIE_REFUSAL };
  if (min < -MAX_ROW_BOUND || max > MAX_ROW_BOUND) return { ok: false, error: `The die's totals must lie between -${MAX_ROW_BOUND} and ${MAX_ROW_BOUND}` };
  return { ok: true, min, max };
}

const span = (from: number, to: number) => (from === to ? `${from}` : `${from} to ${to}`);

/** Why `rows` do not cover `min` to `max` each exactly once, or null when they do. */
export function coverageError(die: string, min: number, max: number, rows: readonly TableRow[]): string | null {
  for (const row of rows) {
    if (row.from > row.to) return `A row runs from ${row.from} to ${row.to}: from must not be above to`;
    if (row.from < min || row.to > max) return `The row ${span(row.from, row.to)} lies outside the totals of ${die}, ${span(min, max)}`;
  }
  let next = min;
  for (const row of [...rows].sort((a, b) => a.from - b.from || a.to - b.to)) {
    if (row.from > next) return `No row covers ${span(next, row.from - 1)}`;
    if (row.from < next) return `Two rows cover ${span(row.from, Math.min(next - 1, row.to))}`;
    next = row.to + 1;
  }
  return next <= max ? `No row covers ${span(next, max)}` : null;
}

/**
 * Weighted rows as ranges, in their order from `min`: a row of weight 3 takes
 * three totals. The weights add up to the number of totals. With more than one
 * die the middle totals come up more often, whatever the weight.
 */
export function weightedRows<T extends { weight: number }>(die: string, min: number, max: number, rows: readonly T[]): Checked<{ rows: Array<Omit<T, 'weight'> & { from: number; to: number }> }> {
  const sum = rows.reduce((total, row) => total + row.weight, 0);
  const totals = max - min + 1;
  if (sum !== totals) return { ok: false, error: `The weights add up to ${sum}, but ${die} has ${totals} totals (${span(min, max)})` };
  let next = min;
  return {
    ok: true,
    rows: rows.map(({ weight, ...row }) => {
      const from = next;
      next += weight;
      return { ...row, from, to: next - 1 };
    }),
  };
}

/** Why an amount cannot be rolled, or null. */
const amountError = (amount: Amount | undefined): string | null => {
  if (typeof amount !== 'string') return null;
  const range = totalRange(amount);
  return range.ok ? null : range.error;
};

/** Why what a row gives cannot be rolled, or null. */
function givesError(row: Pick<TableRowInput, 'text' | 'gives'>): string | null {
  const { coins = [], rolls = [], items = [], creatures = [], damage = [], healing = [] } = row.gives ?? {};
  const error = [...[...coins, ...damage, ...healing].map((c) => c.dice), ...[...rolls, ...items, ...creatures].map((part) => part.count)].map(amountError).find((e) => e !== null);
  return error ? `The row "${row.text}": ${error}` : null;
}

/** The library tables a table's rows name. */
export const libraryRefs = (rows: readonly TableRow[]): LibraryRef[] =>
  rows.flatMap((row) => [...(row.libraryTable ? [row.libraryTable] : []), ...(row.gives?.rolls ?? []).flatMap((r) => (r.libraryTable ? [r.libraryTable] : []))]);
/** The campaign's tables a table's rows name, by id. */
export const tableIds = (rows: readonly TableRow[]): string[] =>
  rows.flatMap((row) => [...(row.tableId ? [row.tableId] : []), ...(row.gives?.rolls ?? []).flatMap((r) => (r.tableId ? [r.tableId] : []))]);
export const refKey = ({ source, key }: LibraryRef): string => `${source}/${key}`;

/** The rows with each tableId as `to` turns it; one it answers undefined for is taken off, and a further roll on it with it. */
export function mapTableIds(rows: readonly TableRow[], to: (id: string) => string | undefined): TableRow[] {
  return rows.map(({ tableId, gives, ...row }) => {
    const named = tableId ? to(tableId) : undefined;
    const { rolls, ...parts } = gives ?? {};
    const kept = (rolls ?? []).flatMap((r) => {
      if (!r.tableId) return [r];
      const id = to(r.tableId);
      return id ? [{ ...r, tableId: id }] : [];
    });
    const given = { ...parts, ...(kept.length && { rolls: kept }) };
    return { ...row, ...(named && { tableId: named }), ...(Object.keys(given).length && { gives: given }) };
  });
}

/** A table's rows as they are stored, lowest first, or why the die and rows cannot be. */
export function prepareRows(die: string, input: readonly TableRowInput[]): Checked<{ rows: TableRow[]; min: number; max: number }> {
  const range = totalRange(die);
  if (!range.ok) return range;
  const { min, max } = range;
  const weighted = input.filter((row) => row.weight !== undefined);
  let ranged: ReadonlyArray<Omit<TableRowInput, 'weight'>>;
  if (weighted.length > 0) {
    if (weighted.length !== input.length || input.some((row) => row.from !== undefined || row.to !== undefined)) {
      return { ok: false, error: 'Give every row a weight, or every row a from and a to, not both' };
    }
    const turned = weightedRows(die, min, max, input as ReadonlyArray<TableRowInput & { weight: number }>);
    if (!turned.ok) return turned;
    ranged = turned.rows;
  } else {
    ranged = input;
  }
  const rows: TableRow[] = [];
  for (const { from, to, text, tableId, libraryTable, gives } of ranged) {
    if (from === undefined || to === undefined) return { ok: false, error: 'Every row needs a from and a to, or a weight' };
    if (tableId && libraryTable) return { ok: false, error: `The row "${text}" names two tables: give it a tableId or a libraryTable` };
    const refused = givesError({ text, gives });
    if (refused) return { ok: false, error: refused };
    rows.push({ from, to, text, ...(tableId ? { tableId } : {}), ...(libraryTable ? { libraryTable } : {}), ...(gives ? { gives } : {}) });
  }
  if (rows.some((row) => row.gives || row.libraryTable) && Buffer.byteLength(JSON.stringify(rows)) > MAX_ROWS_BYTES) return { ok: false, error: `The rows are too large together: at most ${MAX_ROWS_BYTES.toLocaleString('en-US')} bytes` };
  const error = coverageError(die, min, max, rows);
  return error ? { ok: false, error } : { ok: true, rows: rows.sort((a, b) => a.from - b.from), min, max };
}

export interface TextRoll {
  expression: string;
  total: number;
  rolls: DiceRoll[];
}

const TEXT_DIE = String.raw`\d*d\d+(?:(?:kh|kl|dl)\d+)?`;
/** A number after a sign, its commas and points included: "1,500", "1.5". */
const TEXT_NUMBER = String.raw`\d+(?:[.,]\d+)*(?![\w]|[.,]\d)`;
const TEXT_OPERAND = `(?:${TEXT_DIE}|${TEXT_NUMBER})`;
/** A sign and what follows it. `*` and `x` have a space on both sides or on neither; `x` takes a number only. */
const TEXT_STEP = [
  String.raw`(?: ?[+×] ?|-| \* |\*)${TEXT_OPERAND}`,
  `(?: x |x)${TEXT_NUMBER}`,
].join('|');
/**
 * A dice expression inside a sentence: "2d4", "1d6+1", "2d6 + 3", "2d6 x 10".
 * A minus counts only with no space beside it: otherwise it is a dash.
 */
const DICE_IN_TEXT = new RegExp(String.raw`(?<![\w])${TEXT_DIE}(?:${TEXT_STEP})*(?![\w])`, 'gi');
/** A comma between thousands, the only mark a number may carry. */
const WHOLE_NUMBER = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/;

/**
 * A row's text with its dice rolled, never to less than 0: "2d4 wolves" becomes
 * "5 wolves". A sum with a fraction, or over the roller's limits, stays as written.
 */
export function rollTextDice(text: string, random: () => number = Math.random): { text: string; dice: TextRoll[] } {
  const dice: TextRoll[] = [];
  const rolled = text.replace(DICE_IN_TEXT, (expression) => {
    if ((expression.match(/\d+(?:[.,]\d+)+/g) ?? []).some((number) => !WHOLE_NUMBER.test(number))) return expression;
    try {
      const { total: sum, rolls } = rollDice(expression.replaceAll(',', '').replace(/[×x]/gi, '*'), random);
      const total = Math.max(sum, 0);
      dice.push({ expression, total, rolls });
      return String(total);
    } catch (error) {
      if (error instanceof DiceParserError) return expression;
      throw error;
    }
  });
  return { text: rolled, dice };
}

export interface TableStep {
  tableId: string;
  tableName: string;
  die: string;
  roll: number;
  rolls: DiceRoll[];
  from: number;
  to: number;
  /** As the row is written. */
  text: string;
  /** With the dice in it rolled. */
  result: string;
  dice: TextRoll[];
  /** The library table's reference, where it was one. */
  library?: LibraryRef;
  /** What the row gave, its amounts rolled; `rolls` are how often it went on to a further table. */
  given?: {
    coins?: Array<{ coin: Coin; amount: number }>;
    items?: RolledItem[];
    creatures?: RolledCreature[];
    rolls?: Array<{ count: number; tableId?: string; libraryTable?: LibraryRef }>;
    damage?: RolledDamage[];
    healing?: number;
    effects?: TableEffect[];
    hindrance?: Hindrance;
  };
}

export interface RolledItem { name: string; count: number; /** In gold pieces, of an item that is not the library's. */ value?: number }
export interface RolledDamage { amount: number; type: DamageType | null }
export interface RolledCreature { name: string; count: number }

export interface TableResult {
  steps: TableStep[];
  /** The last row named a further table, which the depth limit left unrolled. */
  truncated: boolean;
  /** What the rows gave together; each left out where there is none. */
  coins?: Partial<Record<Coin, number>>;
  items?: RolledItem[];
  creatures?: RolledCreature[];
  /** What it does to each creature the DM applies it to (services/tableResults.ts). */
  damage?: RolledDamage[];
  healing?: number;
  effects?: TableEffect[];
  /** Library tables a row named that are not stored: nothing was rolled there. */
  missing?: LibraryRef[];
}

/** An amount rolled, never below 0. */
const rollAmount = (amount: Amount | undefined, random: () => number): number =>
  amount === undefined ? 1 : typeof amount === 'number' ? amount : Math.max(0, rollDice(amount, random).total);

/**
 * Roll on the table `tableId`, and on each table a rolled row names, at most
 * MAX_TABLE_DEPTH in all. `tables` are one campaign's: a row naming a table
 * that is not among them ends the roll there.
 */
export function rollOnTables(tables: ReadonlyMap<string, StoredTable>, tableId: string, random: () => number = Math.random): TableResult {
  const table = tables.get(tableId);
  return table ? rollFrom(table, tables, new Map(), random) : { steps: [], truncated: false };
}

/**
 * Roll on `start` and on what its rows name: the next table (tableId, of
 * `tables`, or libraryTable, of `library` by refKey), and the further rolls
 * they give. A chain of tableIds ends at MAX_TABLE_DEPTH, truncated; past it
 * by any other way, or over the rolls or items of one result, the whole roll
 * is refused (TableLimitError).
 */
export function rollFrom(start: StoredTable, tables: ReadonlyMap<string, StoredTable>, library: ReadonlyMap<string, StoredTable>, random: () => number = Math.random): TableResult {
  const steps: TableStep[] = [];
  let truncated = false;
  const coins = new Map<Coin, number>();
  const items = new Map<string, RolledItem>();
  const creatures = new Map<string, RolledCreature>();
  const damage = new Map<DamageType | null, number>();
  let healing = 0;
  const effects = new Map<string, TableEffect>();
  const missing = new Map<string, LibraryRef>();
  const add = <T extends { count: number }>(to: Map<string, T>, key: string, part: T, what: string) => {
    if (part.count === 0) return;
    const held = to.get(key);
    if (!held && to.size >= MAX_RESULT_ITEMS) throw new TableLimitError(`The result would hold more than ${MAX_RESULT_ITEMS} different ${what}`);
    to.set(key, held ? { ...held, count: held.count + part.count } : { ...part });
  };
  const inLibrary = (ref: LibraryRef): StoredTable | undefined => {
    const table = library.get(refKey(ref));
    if (!table) missing.set(refKey(ref), ref);
    return table;
  };
  const deeper = (depth: number): number => {
    if (depth >= MAX_TABLE_DEPTH) throw new TableLimitError(`The tables lead on to each other more than ${MAX_TABLE_DEPTH} deep`);
    return depth + 1;
  };

  const roll = (table: StoredTable, depth: number): void => {
    if (steps.length >= MAX_TABLE_ROLLS) throw new TableLimitError(`The result would take more than ${MAX_TABLE_ROLLS} rolls on tables`);
    const { total, rolls } = rollDice(table.die, random);
    const row = table.rows.find((r) => total >= r.from && total <= r.to);
    if (!row) return;
    const { text, dice } = rollTextDice(row.text, random);
    const step: TableStep = { tableId: table.id, tableName: table.name, die: table.die, roll: total, rolls, from: row.from, to: row.to, text: row.text, result: text, dice, ...(table.library && { library: table.library }) };
    steps.push(step);
    if (row.gives) {
      const { gives } = row;
      step.given = {
        ...(gives.coins && { coins: gives.coins.map((c) => ({ coin: c.coin, amount: rollAmount(c.dice, random) * (c.times ?? 1) })) }),
        ...(gives.items && { items: gives.items.map((i) => ({ name: i.name, count: rollAmount(i.count, random), ...(i.value !== undefined && { value: i.value }) })) }),
        ...(gives.creatures && { creatures: gives.creatures.map((c) => ({ name: c.name, count: rollAmount(c.count, random) })) }),
        ...(gives.damage && { damage: gives.damage.map((d) => ({ amount: rollAmount(d.dice, random), type: d.type ?? null })) }),
        ...(gives.healing && { healing: gives.healing.reduce((sum, h) => sum + rollAmount(h.dice, random), 0) }),
        ...(gives.effects && { effects: gives.effects }),
        ...(gives.hindrance && { hindrance: gives.hindrance }),
        ...(gives.rolls && { rolls: gives.rolls.map((r) => ({ ...r, count: rollAmount(r.count, random) })) }),
      };
      for (const c of step.given.coins ?? []) if (c.amount > 0) coins.set(c.coin, (coins.get(c.coin) ?? 0) + c.amount);
      for (const i of step.given.items ?? []) add(items, `${i.name.toLowerCase()}\n${i.value ?? ''}`, i, 'items');
      for (const c of step.given.creatures ?? []) add(creatures, c.name.toLowerCase(), c, 'creatures');
      for (const d of step.given.damage ?? []) if (d.amount > 0) damage.set(d.type, (damage.get(d.type) ?? 0) + d.amount);
      healing += step.given.healing ?? 0;
      // The same effect twice is one: a creature has one of a name.
      for (const e of step.given.effects ?? []) effects.set(e.name.toLowerCase(), e);
      if (effects.size > MAX_RESULT_EFFECTS) throw new TableLimitError(`The result would hold more than ${MAX_RESULT_EFFECTS} different effects`);
      for (const r of step.given.rolls ?? []) {
        const next = r.libraryTable ? inLibrary(r.libraryTable) : tables.get(r.tableId!);
        if (next) for (let n = 0; n < r.count; n++) roll(next, deeper(depth));
      }
    }
    if (row.libraryTable) {
      const next = inLibrary(row.libraryTable);
      if (next) roll(next, deeper(depth));
    } else if (row.tableId) {
      const next = tables.get(row.tableId);
      if (next && depth >= MAX_TABLE_DEPTH) truncated = true;
      else if (next) roll(next, depth + 1);
    }
  };
  roll(start, 1);
  return {
    steps, truncated,
    ...(coins.size && { coins: Object.fromEntries(coins) }),
    ...(items.size && { items: [...items.values()] }),
    ...(creatures.size && { creatures: [...creatures.values()] }),
    ...(damage.size && { damage: [...damage].map(([type, amount]) => ({ amount, type })) }),
    ...(healing > 0 && { healing }),
    ...(effects.size && { effects: [...effects.values()] }),
    ...(missing.size && { missing: [...missing.values()] }),
  };
}
