/**
 * Carrying a refused save's changes onto the newest version of a character.
 *
 * A save made from a version that has since changed is refused, so that it
 * cannot put back what changed. What the user changed is the difference
 * between the version their editor opened and what they tried to save; that
 * difference is put onto the newest version, and where the same field changed
 * in both, they choose.
 */

import { describe, it, expect } from 'vitest';
import { reapplyEdits, withChoices, describePath, describeValue } from '../reapplyEdits';

type Sheet = Record<string, unknown>;

const opened: Sheet = {
  characterName: 'Aldra',
  hp: { maximum: 12, current: 12, temporary: 0 },
  backstory: '',
  inventory: [
    { name: 'Rope', quantity: 1 },
    { name: 'Torch', quantity: 2 },
  ],
  hitDice: [{ class: 'Fighter', die: 'd10', remaining: 1 }],
  features: ['Second Wind'],
};

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('reapplyEdits', () => {
  it('puts the changes onto the newest version, keeping what changed there', () => {
    const edited = { ...copy(opened), backstory: 'Raised by wolves' };
    const latest = { ...copy(opened), hp: { maximum: 12, current: 7, temporary: 0 } };

    const result = reapplyEdits(opened, edited, latest);

    expect(result.merged).toEqual({ ...copy(opened), backstory: 'Raised by wolves', hp: { maximum: 12, current: 7, temporary: 0 } });
    expect(result.applied).toEqual([{ path: ['backstory'], mine: 'Raised by wolves' }]);
    expect(result.conflicts).toEqual([]);
  });

  it('reports a field changed on both sides, and keeps the newer one until told otherwise', () => {
    const edited = { ...copy(opened), hp: { maximum: 12, current: 10, temporary: 0 }, backstory: 'Raised by wolves' };
    const latest = { ...copy(opened), hp: { maximum: 12, current: 7, temporary: 0 } };

    const result = reapplyEdits(opened, edited, latest);

    expect(result.conflicts).toEqual([{ path: ['hp', 'current'], mine: 10, theirs: 7 }]);
    expect(result.applied).toEqual([{ path: ['backstory'], mine: 'Raised by wolves' }]);
    expect((result.merged as { hp: { current: number } }).hp.current).toBe(7);
    expect((withChoices(result, [true]) as { hp: { current: number } }).hp.current).toBe(10);
    expect((withChoices(result, [false]) as { hp: { current: number } }).hp.current).toBe(7);
    // Choosing never changes the result it was given.
    expect((result.merged as { hp: { current: number } }).hp.current).toBe(7);
  });

  it('follows list entries by position while no list has grown or shrunk', () => {
    const edited = copy(opened);
    (edited.inventory as { quantity: number }[])[1].quantity = 5;
    const latest = copy(opened);
    (latest.inventory as { name: string }[])[0].name = 'Silk rope';
    (latest.hitDice as { remaining: number }[])[0].remaining = 0;

    const result = reapplyEdits(opened, edited, latest);

    expect(result.merged).toEqual({
      ...copy(opened),
      inventory: [{ name: 'Silk rope', quantity: 1 }, { name: 'Torch', quantity: 5 }],
      hitDice: [{ class: 'Fighter', die: 'd10', remaining: 0 }],
    });
    expect(result.applied).toEqual([{ path: ['inventory', 1, 'quantity'], mine: 5 }]);
    expect(result.conflicts).toEqual([]);
  });

  it('takes a whole list the user added to, when it did not change elsewhere', () => {
    const edited = copy(opened);
    (edited.inventory as unknown[]).push({ name: 'Lantern', quantity: 1 });
    const latest = { ...copy(opened), hp: { maximum: 12, current: 7, temporary: 0 } };

    const result = reapplyEdits(opened, edited, latest);

    expect((result.merged as { inventory: unknown[] }).inventory).toEqual(edited.inventory);
    expect(result.applied).toEqual([{ path: ['inventory'], mine: edited.inventory }]);
    expect(result.conflicts).toEqual([]);
  });

  it('asks about a list whose length changed on both sides, rather than guess which entry is which', () => {
    const edited = copy(opened);
    (edited.inventory as unknown[]).push({ name: 'Lantern', quantity: 1 });
    const latest = copy(opened);
    (latest.inventory as unknown[]).splice(0, 1);

    const result = reapplyEdits(opened, edited, latest);

    expect(result.conflicts).toEqual([{ path: ['inventory'], mine: edited.inventory, theirs: latest.inventory }]);
    expect((result.merged as { inventory: unknown[] }).inventory).toEqual(latest.inventory);
  });

  it('reapplies a removed field as removed', () => {
    const edited = copy(opened);
    delete edited.features;
    const latest = { ...copy(opened), backstory: 'Changed elsewhere' };

    const result = reapplyEdits(opened, edited, latest);

    expect(result.merged).not.toHaveProperty('features');
    expect(result.merged).toHaveProperty('backstory', 'Changed elsewhere');
    expect(result.applied).toEqual([{ path: ['features'], mine: undefined }]);
  });

  it('lists nothing the newest version already has', () => {
    const edited = { ...copy(opened), backstory: 'Raised by wolves' };
    const latest = { ...copy(opened), backstory: 'Raised by wolves' };

    const result = reapplyEdits(opened, edited, latest);

    expect(result.applied).toEqual([]);
    expect(result.conflicts).toEqual([]);
    expect(result.merged).toEqual(latest);
  });

  it('nests: a list inside a list entry follows the same rules', () => {
    const sheet = { sections: [{ id: 'a', title: 'Notes', items: [{ id: 'i1', text: 'one' }, { id: 'i2', text: 'two' }] }] };
    const edited = copy(sheet);
    edited.sections[0].items[1].text = 'two, edited';
    const latest = copy(sheet);
    latest.sections[0].title = 'Journal';

    const result = reapplyEdits(sheet, edited, latest);

    expect(result.merged).toEqual({
      sections: [{ id: 'a', title: 'Journal', items: [{ id: 'i1', text: 'one' }, { id: 'i2', text: 'two, edited' }] }],
    });
    expect(result.applied).toEqual([{ path: ['sections', 0, 'items', 1, 'text'], mine: 'two, edited' }]);
  });
});

describe('describePath', () => {
  it('names fields in words, and list entries by their own name where they have one', () => {
    expect(describePath(['hp', 'current'], opened)).toBe('Current HP');
    expect(describePath(['hp', 'temporary'], opened)).toBe('Temporary hit points');
    expect(describePath(['currency', 'gp'], opened)).toBe('Currency › gp');
    expect(describePath(['inventory', 1, 'quantity'], opened)).toBe('Inventory › Torch › Quantity');
    expect(describePath(['hitDice', 0, 'remaining'], { hitDice: [{ remaining: 1 }] })).toBe('Hit dice › Entry 1 › Remaining');
    expect(describePath(['characteristics', 'STR', 'regular'], {})).toBe('Characteristics › STR › Regular');
    expect(describePath(['spellcasting', 'slots', '1', 'expended'], {})).toBe('Spell slots › Level 1 › Expended');
    expect(describePath(['spellcasting', 'spellSaveDC'], {})).toBe('Spellcasting › Spell save DC');
    expect(describePath(['acMode'], {})).toBe('AC mode');
    expect(describePath(['zeroHpSaves'], {})).toBe('Zero HP saves');
  });

  // The word table was read as a plain object, so a field named like a
  // property every object has found Object's function.
  it('names a field called constructor in words, as any other', () => {
    expect(describePath(['constructor', 'toString'], {})).toBe('Constructor › To string');
  });
});

describe('describeValue', () => {
  it('shows short values as they are and summarises the rest', () => {
    expect(describeValue('Raised by wolves')).toBe('Raised by wolves');
    expect(describeValue('')).toBe('(empty)');
    expect(describeValue(undefined)).toBe('(removed)');
    expect(describeValue(7)).toBe('7');
    expect(describeValue(true)).toBe('Yes');
    expect(describeValue(['Fire Bolt', 'Light'])).toBe('Fire Bolt, Light');
    expect(describeValue([{ name: 'Rope' }, { name: 'Lantern' }])).toBe('Rope, Lantern');
    expect(describeValue([])).toBe('(empty list)');
    expect(describeValue('x'.repeat(200))).toHaveLength(121);
  });
});

describe('a 5E ability score both sides changed', () => {
  const sheet = (base: number, bonus: number, own = 0) => {
    const total = base + bonus + own;
    return { stats: { wisdom: { score: total, modifier: Math.floor((total - 10) / 2) } }, scoreParts: { wisdom: { base, bonuses: [{ kind: 'race' as const, source: 'Elf', amount: bonus }] } } };
  };
  const [opened, typed, corrected] = [sheet(15, 2), sheet(16, 2), sheet(15, 1)];

  it('asks once, with the score as it would be stored', () => {
    expect(reapplyEdits(opened, typed, corrected).conflicts).toEqual([{ path: ['stats', 'wisdom', 'score'], mine: 17, theirs: 16 }]);
  });

  it('mine keeps the base as typed under the DM\'s correction; the newest version is taken whole', () => {
    const result = reapplyEdits(opened, typed, corrected);
    expect(withChoices(result, [true])).toEqual(sheet(16, 1));
    expect(withChoices(result, [false])).toEqual(corrected);
  });

  it('the DM\'s correction goes over the base a player typed meanwhile', () => {
    expect(withChoices(reapplyEdits(opened, corrected, typed), [true])).toEqual(sheet(16, 1));
  });

  it('mine keeps the typed base also where both typed one', () => {
    const result = reapplyEdits(opened, typed, sheet(12, 1));
    expect(withChoices(result, result.conflicts.map(() => true))).toEqual(sheet(16, 1));
  });

  describe('on a sheet opened without parts', () => {
    const old = (total: number) => ({ stats: sheet(total, 0).stats }) as ReturnType<typeof sheet>;
    const tome = sheet(17, 2);

    it('the typed total is the base under what a Tome added meanwhile', () => {
      const result = reapplyEdits(old(17), old(15), tome);
      expect(result.conflicts).toEqual([{ path: ['stats', 'wisdom', 'score'], mine: 17, theirs: 19 }]);
      expect(withChoices(result, [true])).toEqual(sheet(15, 2));
      expect(withChoices(result, [false])).toEqual(tome);
    });

    it('asks also where the typed total happens to be the newest one', () => {
      const result = reapplyEdits(old(17), old(19), tome);
      expect(result.conflicts).toEqual([{ path: ['stats', 'wisdom', 'score'], mine: 21, theirs: 19 }]);
      expect(withChoices(result, [true])).toEqual(sheet(19, 2));
      expect(withChoices(result, [false])).toEqual(tome);
    });

    it('a score the user left alone is the newest', () => {
      const result = reapplyEdits(old(17), old(17), tome);
      expect(result.conflicts).toEqual([]);
      expect(withChoices(result, [])).toEqual(tome);
    });
  });

  it('both add up where the totals happen to be the same', () => {
    expect(withChoices(reapplyEdits(opened, typed, sheet(15, 3)), [])).toEqual(sheet(16, 3));
  });
});
