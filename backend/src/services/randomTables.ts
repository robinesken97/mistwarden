// Added for Mistwarden on 2026-12-25.
/**
 * A campaign's random tables as pure functions: the totals a die expression
 * can come to, whether the rows cover them, weights turned into ranges, and a
 * roll that follows a row to the table it names.
 */

import type { z } from 'zod';
import { DiceParserError, parseDiceExpression, rollDice, type DiceRoll } from '../utils/dice-parser';
import { MAX_ROW_BOUND, type TableRowSchema } from '../validators/randomTables';

export interface TableRow {
  from: number;
  to: number;
  text: string;
  /** Another table of the same campaign that this row rolls on. */
  tableId?: string;
}

export type TableRowInput = z.infer<typeof TableRowSchema>;

export interface StoredTable {
  id: string;
  name: string;
  die: string;
  rows: TableRow[];
}

/** The most tables one roll goes through, the first included; this ends a loop between tables. */
export const MAX_TABLE_DEPTH = 5;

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
  for (const { from, to, text, tableId } of ranged) {
    if (from === undefined || to === undefined) return { ok: false, error: 'Every row needs a from and a to, or a weight' };
    rows.push({ from, to, text, ...(tableId ? { tableId } : {}) });
  }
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
}

export interface TableResult {
  steps: TableStep[];
  /** The last row named a further table, which the depth limit left unrolled. */
  truncated: boolean;
}

/**
 * Roll on the table `tableId`, and on each table a rolled row names, at most
 * MAX_TABLE_DEPTH in all. `tables` are one campaign's: a row naming a table
 * that is not among them ends the roll there.
 */
export function rollOnTables(tables: ReadonlyMap<string, StoredTable>, tableId: string, random: () => number = Math.random): TableResult {
  const steps: TableStep[] = [];
  let table = tables.get(tableId);
  while (table && steps.length < MAX_TABLE_DEPTH) {
    const { total, rolls } = rollDice(table.die, random);
    const row = table.rows.find((r) => total >= r.from && total <= r.to);
    if (!row) break;
    const { text, dice } = rollTextDice(row.text, random);
    steps.push({ tableId: table.id, tableName: table.name, die: table.die, roll: total, rolls, from: row.from, to: row.to, text: row.text, result: text, dice });
    table = row.tableId ? tables.get(row.tableId) : undefined;
  }
  return { steps, truncated: table !== undefined };
}
