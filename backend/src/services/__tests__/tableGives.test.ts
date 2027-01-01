/** What a table's row gives, further rolls and library tables, and the limits of one result (services/randomTables.ts). */
import { RowGivesSchema, TableSchema, type RowGives } from '../../validators/randomTables';
import { libraryRefs, mapTableIds, MAX_RESULT_ITEMS, MAX_TABLE_ROLLS, prepareRows, refKey, rollFrom, rollOnTables, tableIds, TableLimitError, type StoredTable, type TableRow } from '../randomTables';

const low = () => 0;
const table = (id: string, row: Partial<TableRow>, more: Partial<StoredTable> = {}): StoredTable => ({ id, name: id, die: 'd10', rows: [{ from: 1, to: 10, text: id, ...row }], ...more });
const ref = (key: string) => ({ source: 'custom:tests', key });
const libraryOf = (...tables: Array<[string, Partial<TableRow>]>) => new Map(tables.map(([key, row]) => [refKey(ref(key)), table(key, row, { library: ref(key) })]));
const ownOf = (...tables: StoredTable[]) => new Map(tables.map((t) => [t.id, t]));
const prepared = (gives: unknown) => prepareRows('d10', [{ from: 1, to: 10, text: 'a', gives: RowGivesSchema.parse(gives) }]);

describe('what a row gives', () => {
  it('is rolled and summed, with every step', () => {
    const hoard = table('hoard', { gives: {
      coins: [{ dice: '2d10', times: 10, coin: 'gp' }, { dice: 30, coin: 'gp' }, { dice: '1d4-4', coin: 'sp' }],
      items: [{ name: 'Rope', count: '1d4' }, { name: 'rope' }, { name: 'Blue stone', value: 20 }],
      creatures: [{ name: 'Wolf', count: '2d4' }],
      rolls: [{ count: 2, tableId: 'purse' }],
    } });
    const purse = table('purse', { gives: { coins: [{ dice: 10, coin: 'cp' }] } });
    const result = rollOnTables(ownOf(hoard, purse), 'hoard', low);
    expect(result).toMatchObject({
      truncated: false, coins: { gp: 50, cp: 20 },
      items: [{ name: 'Rope', count: 2 }, { name: 'Blue stone', count: 1, value: 20 }], creatures: [{ name: 'Wolf', count: 2 }],
    });
    // Below 0 is 0, and a coin there is none of is not named.
    expect(result.coins).not.toHaveProperty('sp');
    expect(result.steps.map((s) => s.tableName)).toEqual(['hoard', 'purse', 'purse']);
    expect(result.steps[0].given).toMatchObject({ coins: [{ coin: 'gp', amount: 20 }, { coin: 'gp', amount: 30 }, { coin: 'sp', amount: 0 }], rolls: [{ count: 2 }] });
  });

  it('is absent from the roll of a table that gives nothing', () => {
    expect(Object.keys(rollOnTables(ownOf(table('plain', {})), 'plain', low)).sort()).toEqual(['steps', 'truncated']);
  });

  it('is refused where it cannot be rolled', () => {
    expect(prepared({ coins: [{ dice: '2d6', times: 100, coin: 'gp' }] })).toMatchObject({ ok: true, rows: [{ gives: { coins: [{ dice: '2d6', times: 100, coin: 'gp' }] } }] });
    expect(prepared({ items: [{ name: 'Rope', count: 'many' }] })).toMatchObject({ ok: false, error: expect.stringContaining('The row "a"') });
    for (const gives of [
      {}, { coins: [{ dice: '1d4', coin: 'xp' }] }, { coins: [{ dice: '1d4', times: 1001, coin: 'gp' }] }, { rolls: [{ count: 1 }] },
      { rolls: [{ count: 1, tableId: 'a', libraryTable: ref('b') }] }, { items: Array.from({ length: 11 }, () => ({ name: 'Rope' })) }, { gems: [] },
    ]) expect(RowGivesSchema.safeParse(gives).success).toBe(false);
    // A row still needs its text.
    expect(TableSchema.safeParse({ name: 'a', die: 'd10', rows: [{ from: 1, to: 10, gives: { items: [{ name: 'Rope' }] } }] }).success).toBe(false);
    const wide: RowGives = { items: Array.from({ length: 10 }, (_, i) => ({ name: `${i}`.repeat(200) })) };
    expect(prepareRows('d100', Array.from({ length: 100 }, () => ({ weight: 1, text: 'a', gives: wide })))).toMatchObject({ ok: false, error: expect.stringContaining('too large') });
    // Rows that only name library tables count too.
    expect(prepareRows('d100', Array.from({ length: 100 }, () => ({ weight: 1, text: 'é'.repeat(300), libraryTable: { source: `custom:${'a'.repeat(32)}`, key: 'k'.repeat(64) } })))).toMatchObject({ ok: true });
    expect(prepareRows('d100', Array.from({ length: 100 }, () => ({ weight: 1, text: '狼'.repeat(300), libraryTable: { source: `custom:${'a'.repeat(32)}`, key: 'k'.repeat(64) } })))).toMatchObject({ ok: false, error: expect.stringContaining('too large') });
    expect(prepareRows('d10', [{ from: 1, to: 10, text: 'a', tableId: 'x', libraryTable: ref('b') }])).toMatchObject({ ok: false });
  });
});

describe('library tables', () => {
  it('are rolled by reference, and one that is not stored is said to be missing', () => {
    const start = table('start', { libraryTable: ref('beasts'), gives: { rolls: [{ count: 2, libraryTable: ref('gone') }] } });
    const result = rollFrom(start, new Map(), libraryOf(['beasts', {}]), low);
    expect(result.steps.map((s) => [s.tableName, s.library])).toEqual([['start', undefined], ['beasts', ref('beasts')]]);
    expect(result.missing).toEqual([ref('gone')]);
  });

  it('are named by a table\'s rows, as its own campaign\'s are', () => {
    const rows: TableRow[] = [{ from: 1, to: 10, text: 'a', tableId: 'x', gives: { rolls: [{ count: 1, tableId: 'y' }, { count: 1, libraryTable: ref('b') }] } }];
    expect([tableIds(rows), libraryRefs(rows)]).toEqual([['x', 'y'], [ref('b')]]);
    expect(mapTableIds(rows, (id) => (id === 'x' ? 'z' : undefined))).toEqual([{ from: 1, to: 10, text: 'a', tableId: 'z', gives: { rolls: [{ count: 1, libraryTable: ref('b') }] } }]);
    expect(mapTableIds([{ from: 1, to: 10, text: 'a', gives: { rolls: [{ count: 1, tableId: 'y' }] } }], () => undefined)).toEqual([{ from: 1, to: 10, text: 'a' }]);
  });
});

describe('the limits of one result', () => {
  it('end a loop: a plain chain truncated, any other refused', () => {
    expect(rollOnTables(ownOf(table('a', { tableId: 'b' }), table('b', { tableId: 'a' })), 'a', low)).toMatchObject({ truncated: true, steps: { length: 5 } });
    const loop = libraryOf(['a', { libraryTable: ref('b') }], ['b', { libraryTable: ref('a') }]);
    expect(() => rollFrom(loop.get(refKey(ref('a')))!, new Map(), loop, low)).toThrow(TableLimitError);
    const self = table('a', { gives: { rolls: [{ count: 1, tableId: 'a' }] } });
    expect(() => rollOnTables(ownOf(self), 'a', low)).toThrow(TableLimitError);
  });

  it(`refuse more than ${MAX_TABLE_ROLLS} rolls and ${MAX_RESULT_ITEMS} different items`, () => {
    const many = (count: number) => ownOf(table('a', { gives: { rolls: [{ count, tableId: 'b' }] } }), table('b', {}));
    expect(rollOnTables(many(MAX_TABLE_ROLLS - 1), 'a', low).steps).toHaveLength(MAX_TABLE_ROLLS);
    expect(() => rollOnTables(many(MAX_TABLE_ROLLS), 'a', low)).toThrow(/more than 100 rolls/);
    // Eleven tables of ten different items each.
    const stalls = Array.from({ length: 11 }, (_, t) => table(`s${t}`, { gives: { items: Array.from({ length: 10 }, (_i, i) => ({ name: `Thing ${t}-${i}` })) } }));
    const fair = (n: number) => ownOf(table('p', { gives: { rolls: stalls.slice(0, Math.min(n, 10)).map((s) => ({ count: 1, tableId: s.id })) }, ...(n > 10 && { tableId: 's10' }) }), ...stalls);
    expect(rollOnTables(fair(10), 'p', low).items).toHaveLength(MAX_RESULT_ITEMS);
    expect(() => rollOnTables(fair(11), 'p', low)).toThrow(/more than 100 different items/);
  });
});

describe('what a row does to a creature', () => {
  const lung = { name: 'Spore Lung', conditions: ['poisoned'], rounds: 10 };

  it('is rolled and summed by its type, an effect of a name once', () => {
    const spores = table('spores', { gives: { damage: [{ dice: '2d6', type: 'poison' }, { dice: 3, type: 'poison' }, { dice: 2 }], healing: [{ dice: '1d4' }, { dice: 4 }], effects: [lung as never], rolls: [{ count: 2, tableId: 'more' }] } });
    const more = table('more', { gives: { damage: [{ dice: 1, type: 'fire' }], effects: [{ ...lung, name: 'spore lung' } as never] } });
    expect(rollOnTables(ownOf(spores, more), 'spores', low)).toMatchObject({
      damage: [{ amount: 5, type: 'poison' }, { amount: 2, type: null }, { amount: 2, type: 'fire' }], healing: 5, effects: [{ name: 'spore lung' }],
    });
  });

  it('is refused where it is no dice, type, condition or modifier of the rules', () => {
    expect(prepared({ damage: [{ dice: 'lots', type: 'fire' }] })).toMatchObject({ ok: false });
    expect(prepared({ effects: [{ ...lung, modifiers: [{ kind: 'bonus', target: 'ac', amount: -2 }] }] })).toMatchObject({ ok: true });
    for (const gives of [{ damage: [{ dice: 1, type: 'sonic' }] }, { healing: [{ dice: 1, type: 'fire' }] }, { effects: [{ conditions: ['poisoned'] }] }, { effects: [{ name: 'a', conditions: ['sad'] }] }, { effects: [{ name: 'a', modifiers: [{ kind: 'wish' }] }] }]) {
      expect(RowGivesSchema.safeParse(gives).success).toBe(false);
    }
  });
});
