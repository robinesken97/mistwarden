// Added for Mistwarden on 2026-12-25.
/** A random table's die, rows, weights and rolls, without a database. */

import { coverageError, MAX_TABLE_DEPTH, prepareRows, rollOnTables, rollTextDice, totalRange, weightedRows, type StoredTable } from '../randomTables';

const row = (from: number, to: number, text = `${from}-${to}`, tableId?: string) => ({ from, to, text, ...(tableId && { tableId }) });
/** Every die shows the same share of its sides. */
const at = (share: number) => () => share;

describe('the totals of a die expression', () => {
  it.each([
    ['d6', 1, 6], ['2d6', 2, 12], ['d100', 1, 100], ['1d8+2', 3, 10], ['2d6 - 1', 1, 11],
    ['1d6-1d4', -3, 5], ['4d6kh3', 3, 18], ['4d6dl1', 3, 18], ['2d20kl1', 1, 20],
  ])('%s runs from %i to %i', (die, min, max) => {
    expect(totalRange(die)).toEqual({ ok: true, min, max });
  });

  it.each(['', '6', 'd6*2', '2d6/2', '2d6+', 'adv', 'wolf', 'd1001', '101d6'])('refuses %j', (die) => {
    expect(totalRange(die).ok).toBe(false);
  });
});

describe('the rows of a table', () => {
  const check = (rows: ReturnType<typeof row>[]) => coverageError('2d6', 2, 12, rows);

  it('cover the lowest to the highest total, in any order', () => {
    expect(check([row(7, 12), row(2, 6)])).toBeNull();
  });

  it('say which totals no row covers', () => {
    expect(check([row(3, 12)])).toBe('No row covers 2');
    expect(check([row(2, 4), row(8, 12)])).toBe('No row covers 5 to 7');
    expect(check([row(2, 10)])).toBe('No row covers 11 to 12');
  });

  it('say which totals two rows cover', () => {
    expect(check([row(2, 7), row(7, 12)])).toBe('Two rows cover 7');
    expect(check([row(2, 12), row(4, 5)])).toBe('Two rows cover 4 to 5');
  });

  it('stay inside the die and run upwards', () => {
    expect(check([row(1, 12)])).toBe('The row 1 to 12 lies outside the totals of 2d6, 2 to 12');
    expect(check([row(2, 13)])).toBe('The row 2 to 13 lies outside the totals of 2d6, 2 to 12');
    expect(check([row(6, 4)])).toBe('A row runs from 6 to 4: from must not be above to');
  });
});

describe('weighted rows', () => {
  it('become ranges in their order from the lowest total', () => {
    expect(weightedRows('2d6', 2, 12, [{ weight: 3, text: 'a' }, { weight: 7, text: 'b' }, { weight: 1, text: 'c' }])).toEqual({
      ok: true,
      rows: [{ text: 'a', from: 2, to: 4 }, { text: 'b', from: 5, to: 11 }, { text: 'c', from: 12, to: 12 }],
    });
  });

  it('add up to the number of totals', () => {
    expect(weightedRows('d6', 1, 6, [{ weight: 2, text: 'a' }])).toEqual({ ok: false, error: 'The weights add up to 2, but d6 has 6 totals (1 to 6)' });
  });

  it('are not mixed with ranges', () => {
    expect(prepareRows('d6', [{ weight: 3, text: 'a' }, { from: 4, to: 6, text: 'b' }]).ok).toBe(false);
    expect(prepareRows('d6', [{ weight: 6, from: 1, to: 6, text: 'a' }]).ok).toBe(false);
    expect(prepareRows('d6', [{ text: 'a' }]).ok).toBe(false);
  });
});

describe('dice in a row\'s text', () => {
  it('are rolled where they stand', () => {
    const { text, dice } = rollTextDice('2d4 wolves and d6 + 1 goblins', at(0));
    expect(text).toBe('2 wolves and 2 goblins');
    expect(dice.map((d) => [d.expression, d.total])).toEqual([['2d4', 2], ['d6 + 1', 2]]);
  });

  it('never come to less than 0', () => {
    const { text, dice } = rollTextDice('1d4-2 wolves', at(0));
    expect(text).toBe('0 wolves');
    expect(dice.map((d) => d.total)).toEqual([0]);
  });

  it.each(['2d6*10 gp', '2d6 * 10 gp', '2d6×10 gp', '2d6 × 10 gp'])('are multiplied: %j', (written) => {
    expect(rollTextDice(written, at(0)).text).toBe('20 gp');
  });

  it.each([['*2d6* 3 wolves', '*2* 3 wolves'], ['2d6 *3', '2 *3'], ['2d6*3', '6'], ['2d6 * 3', '6']])('read `*` as times only with a space on both sides or on neither: %j', (written, rolled) => {
    expect(rollTextDice(written, at(0)).text).toBe(rolled);
  });

  it.each([['2d6 * 1,500 gp', '3000 gp'], ['2d6*1,500 gp', '3000 gp'], ['2d6 + 1, 2 rats', '3, 2 rats']])('read a comma between thousands: %j', (written, rolled) => {
    expect(rollTextDice(written, at(0)).text).toBe(rolled);
  });

  it.each(['2d6*1.5', '2d6 * 1.5 gp', '2d6*1,5 gp'])('leave a sum with a fraction as written: %j', (written) => {
    expect(rollTextDice(written, at(0))).toEqual({ text: written, dice: [] });
  });

  it.each([['2d6 x 10 gp', '20 gp'], ['2d6x10 gp', '20 gp'], ['2d6 x10', '2 x10'], ['2d6 xylophones', '2 xylophones']])('read `x` between dice and a number as times: %j', (written, rolled) => {
    expect(rollTextDice(written, at(0)).text).toBe(rolled);
  });

  it.each([['d6 - 3 of them', '6 - 3 of them'], ['d6 -3', '6 -3'], ['d6- 3', '6- 3'], ['d6-3', '3']])('subtract only where the minus has no spaces: %j', (written, rolled) => {
    expect(rollTextDice(written, at(0.99)).text).toBe(rolled);
  });

  it.each(['A 3rd door', 'Room d', 'No dice, 4 wolves', '500d6 rats'])('leaves %j as written', (text) => {
    expect(rollTextDice(text, at(0))).toEqual({ text, dice: [] });
  });
});

describe('a roll that follows rows to other tables', () => {
  const tables = (...list: StoredTable[]) => new Map(list.map((t) => [t.id, t]));
  const wood: StoredTable = { id: 'wood', name: 'Wood', die: 'd6', rows: [row(1, 3, 'Beasts', 'beasts'), row(4, 6, 'Nothing')] };
  const beasts: StoredTable = { id: 'beasts', name: 'Beasts', die: 'd4', rows: [row(1, 4, '1d4 wolves')] };

  it('answers every step', () => {
    const result = rollOnTables(tables(wood, beasts), 'wood', at(0));
    expect(result.truncated).toBe(false);
    expect(result.steps.map((s) => [s.tableName, s.roll, s.text, s.result])).toEqual([['Wood', 1, 'Beasts', 'Beasts'], ['Beasts', 1, '1d4 wolves', '1 wolves']]);
  });

  it('stops at the depth limit between tables that name each other', () => {
    const a: StoredTable = { id: 'a', name: 'A', die: 'd6', rows: [row(1, 6, 'to B', 'b')] };
    const b: StoredTable = { id: 'b', name: 'B', die: 'd6', rows: [row(1, 6, 'to A', 'a')] };
    const result = rollOnTables(tables(a, b), 'a', at(0.5));
    expect(result.steps).toHaveLength(MAX_TABLE_DEPTH);
    expect(result.truncated).toBe(true);
  });

  it('ends at a table that is not among them', () => {
    const result = rollOnTables(tables(wood), 'wood', at(0));
    expect(result.steps).toHaveLength(1);
    expect(result.truncated).toBe(false);
  });
});
