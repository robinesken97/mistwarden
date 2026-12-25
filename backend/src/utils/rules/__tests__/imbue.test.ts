// Added for Mistwarden on 2026-12-25.
/** Known options put into items (rules/effects/imbue.ts, choices.ts imbueItem): the limit, moving one, what the item gains and loses. An invented class. */

import { changeChoices, collectModifiers, imbueItem, readImbued, sheetChoices, statTerms, withImbuedOf, withoutImbued, type MappingRow } from '../effects';
import { featureMappingSchema } from '../../../validators/featureMappings';

const KEY = 'class:wickwright:kindled craft';
const row = (name: string, mapping: object): MappingRow => ({ kind: 'class', owner: 'wickwright', name, mapping: featureMappingSchema.parse(mapping) });
const effect = (name: string, ...modifiers: object[]) => [{ name, source: { kind: 'feature', name }, modifiers }];
const ROWS: MappingRow[] = [
  row('kindled craft', {
    uses: { max: { class: 'wickwright', steps: [{ level: 2, value: 2 }, { level: 6, value: 3 }] }, recharge: 'long' },
    choice: { name: 'Kindled Craft', count: 4, options: ['Keen Wick', 'Warm Plate', 'Steady Flame', 'Odd Lamp'].map((name) => ({ name })), imbue: { active: 2 } },
  }),
  row('keen wick', { imbue: { into: ['weapon'], bonus: 1 } }),
  row('warm plate', { imbue: { into: ['armor', 'shield'], bonus: 1, effects: effect('Warm Plate', { kind: 'resist', damage: ['cold'], level: 'resistance' }) } }),
  row('steady flame', { imbue: { attunement: true, effects: effect('Steady Flame', { kind: 'bonus', target: 'save.all', amount: 1 }) } }),
];
const SWORD = { name: 'Longsword', kind: 'weapon', quantity: 1, equipped: true };
const MAIL = { name: 'Chain Mail', kind: 'armor', quantity: 1, equipped: true, armor: { kind: 'heavy', base: 16 } };
const RING = { name: 'Ring', kind: 'ring', quantity: 1, equipped: true };
const base = {
  classes: [{ name: 'Wickwright', level: 2 }], level: 2, inventory: [SWORD, MAIL, RING],
  featuresAndTraits: [{ name: 'Kindled Craft', description: '', uses: { max: 9, used: 0, recharge: 'long' } }],
};
type Sheet = typeof base & { inventory: Array<Record<string, unknown>> };
const picked = (options: string[] = ['Keen Wick', 'Warm Plate', 'Steady Flame', 'Odd Lamp']): Sheet => {
  const done = changeChoices(base, ROWS, options.map((option) => ({ action: 'pick', feature: KEY, option })) as never);
  if (!done.ok) throw new Error(done.error);
  return done.sheet as Sheet;
};
const put = (sheet: unknown, option: string, index: number, name = String((sheet as Sheet).inventory[index].name)) => imbueItem(sheet, ROWS, { feature: KEY, option, item: { index, name } });
const after = (result: ReturnType<typeof imbueItem>): Sheet => { if (!result.ok) throw new Error(result.error); return result.sheet as Sheet; };
const held = (sheet: unknown) => sheetChoices(sheet, ROWS).find((c) => c.feature === KEY)!.imbue!.items.map((i) => [i.name, i.item]);
const saves = (sheet: unknown) => statTerms(['save.all'], collectModifiers({ sheet }), {}).map((t) => [t.label, t.amount]);
const usesOf = (sheet: Sheet) => (sheet.featuresAndTraits[0] as { uses: { used: number } }).uses.used;

describe('an option put into an item', () => {
  it('gives the item its bonus and its effects while it is in use, and pays a use', () => {
    const sheet = after(put(after(put(picked(), 'Keen Wick', 0)), 'Warm Plate', 1));
    expect(sheet.inventory[0]).toMatchObject({ bonus: 1, imbued: { name: 'Keen Wick', option: 'keen wick', feature: KEY } });
    expect(sheet.inventory[1]).toMatchObject({ armor: { kind: 'heavy', base: 16, bonus: 1 } });
    expect(collectModifiers({ sheet }).filter((m) => m.modifier.kind === 'resist')).toHaveLength(1);
    const off = { ...sheet, inventory: sheet.inventory.map((r) => ({ ...r, equipped: false })) };
    expect(collectModifiers({ sheet: off }).filter((m) => m.modifier.kind === 'resist')).toHaveLength(0);
    expect([usesOf(sheet), held(sheet)]).toEqual([2, [['Keen Wick', 'Longsword'], ['Warm Plate', 'Chain Mail']]]);
  });

  it('that asks for attunement works once the item is attuned', () => {
    const sheet = after(put(picked(), 'Steady Flame', 2));
    expect([sheet.inventory[2].requiresAttunement, saves(sheet)]).toEqual([true, []]);
    expect(saves({ ...sheet, inventory: sheet.inventory.map((r) => ({ ...r, attuned: true })) })).toEqual([['Steady Flame', 1]]);
  });

  it('leaves the first item as it was when it is moved, and the oldest ends past the limit', () => {
    const blade = { ...SWORD, name: 'Shortsword' };
    const two = after(put(after(put({ ...picked(), inventory: [SWORD, MAIL, RING, blade] }, 'Keen Wick', 0)), 'Warm Plate', 1));
    const moved = after(put(two, 'Keen Wick', 3));
    expect(moved.inventory[0]).toEqual(SWORD);
    expect(held(moved)).toEqual([['Warm Plate', 'Chain Mail'], ['Keen Wick', 'Shortsword']]);
    const third = after(put(moved, 'Steady Flame', 2));
    expect(third.inventory[1]).toEqual(MAIL);
    expect(held(third)).toEqual([['Keen Wick', 'Shortsword'], ['Steady Flame', 'Ring']]);
  });

  it('is taken out for nothing, and goes with the option when that is given up', () => {
    const sheet = after(put(picked(), 'Steady Flame', 2));
    const out = after(imbueItem(sheet, ROWS, { feature: KEY, option: 'Steady Flame' }));
    expect([out.inventory[2], usesOf(out)]).toEqual([{ ...RING, requiresAttunement: false, attuned: false }, 1]);
    const lost = changeChoices(sheet, ROWS, [{ action: 'unpick', feature: KEY, option: 'Steady Flame' }]);
    expect(lost.ok && (lost.sheet as Sheet).inventory[2]).toEqual({ ...RING, requiresAttunement: false, attuned: false });
  });

  it('keeps a bonus the owner changed meanwhile', () => {
    const sheet = after(put(picked(), 'Keen Wick', 0));
    const own = { ...sheet, inventory: sheet.inventory.map((r, i) => (i === 0 ? { ...r, bonus: 2 } : r)) };
    expect(after(imbueItem(own, ROWS, { feature: KEY, option: 'Keen Wick' })).inventory[0]).toEqual({ ...SWORD, bonus: 2 });
  });

  it.each([
    ['one not picked', () => put(picked(['Keen Wick']), 'Warm Plate', 1), 'Warm Plate is not picked for Kindled Craft.'],
    ['the wrong kind of item', () => put(picked(), 'Keen Wick', 2), 'Ring is no weapon.'],
    ['a magic item', () => put({ ...picked(), inventory: [{ ...SWORD, name: '+1 Longsword' }] }, 'Keen Wick', 0), '+1 Longsword has a magic bonus of its own.'],
    ['several in one row', () => put({ ...picked(), inventory: [{ ...SWORD, quantity: 3 }] }, 'Keen Wick', 0), 'Longsword is 3 items in one row: put one in a row of its own first.'],
    ['a list that changed', () => put(picked(), 'Keen Wick', 0, 'Dagger'), 'The inventory changed meanwhile: Dagger is no longer there.'],
    ['the item it is in', () => put(after(put(picked(), 'Keen Wick', 0)), 'Keen Wick', 0), 'Keen Wick is in Longsword already.'],
    ['one without a block', () => put(picked(), 'Odd Lamp', 0), 'Odd Lamp gives an item nothing the app knows: note it on the item by hand.'],
    ['one that is nowhere', () => imbueItem(picked(), ROWS, { feature: KEY, option: 'Keen Wick' }), 'Keen Wick is in no item.'],
    ['no use left', () => { const s = picked(); return put({ ...s, featuresAndTraits: s.featuresAndTraits.map((f, i) => (i === 0 ? { ...f, uses: { max: 2, used: 2, recharge: 'long' } } : f)) }, 'Keen Wick', 0); }, 'Kindled Craft has no use left: it comes back with a rest.'],
  ])('refuses %s', (_what, run, error) => { expect(run()).toEqual({ ok: false, error }); });

  it('goes over to what an unidentified item truly is, whose own bonus stays its own', () => {
    const odd = after(put(picked(), 'Keen Wick', 0)).inventory[0];
    const plain = withImbuedOf({ name: 'Greatsword', kind: 'weapon' }, odd);
    expect([plain.bonus, readImbued(plain)?.bonus]).toEqual([1, 1]);
    const magic = withImbuedOf({ name: 'Greatsword', kind: 'weapon', bonus: 2 }, odd);
    expect([magic.bonus, readImbued(magic)?.name, withoutImbued(magic)]).toEqual([2, 'Keen Wick', { name: 'Greatsword', kind: 'weapon', bonus: 2 }]);
    expect(withImbuedOf(SWORD, MAIL)).toBe(SWORD);
  });

  it('does nothing where the stored one does not read', () => {
    for (const imbued of [7, {}, { feature: KEY }, { feature: KEY, option: 'x', name: 'x', effects: 'many' }]) {
      const sheet = { ...picked(), inventory: [{ ...SWORD, imbued }] };
      expect(() => [collectModifiers({ sheet }), sheetChoices(sheet, ROWS)]).not.toThrow();
    }
  });
});
