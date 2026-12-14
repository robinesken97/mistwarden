import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import { effectiveSort, groupInventory, inventorySortKey, useInventorySort, type InventoryEntry } from '../inventorySort';

const entries = (rows: FifthEditionInventoryItem[]): InventoryEntry[] => rows.map((item, index) => ({ item, index, linked: null }));
const names = (rows: FifthEditionInventoryItem[], sort: Parameters<typeof groupInventory>[1], showWeight = true) =>
  groupInventory(entries(rows), sort, showWeight).map((g) => [g.label, g.entries.map((e) => e.item.name)]);

const ROWS: FifthEditionInventoryItem[] = [
  { name: 'Torch', kind: 'gear', weight: 1, quantity: 10 },
  { name: 'Wand of Fire', kind: 'wand', weight: 1 },
  { name: 'Longsword', kind: 'weapon', weight: 3, equipped: true },
  { name: 'Lucky Coin', weight: 0.02 },
  { name: 'Shield', kind: 'shield', weight: 6, equipped: true },
  { name: 'Chain Mail', kind: 'armor', weight: 55 },
  { name: 'Potion of Healing', kind: 'potion', weight: 0.5, quantity: 4 },
  { name: 'Dagger', kind: 'weapon', weight: 1 },
  { name: 'Rope', kind: 'gear', weight: 10 },
];

describe('grouping the inventory by type', () => {
  it('puts Equipped first, then the kinds in their fixed order, by name inside, and what has no kind in Other, last', () => {
    expect(names(ROWS, 'type')).toEqual([
      ['Equipped', ['Longsword', 'Shield']],
      ['Weapons', ['Dagger']],
      ['Armor', ['Chain Mail']],
      ['Potions', ['Potion of Healing']],
      ['Wands, rods, staffs', ['Wand of Fire']],
      ['Gear', ['Rope', 'Torch']],
      ['Other', ['Lucky Coin']],
    ]);
  });

  it('sorts a magic item by its shown name: "+2 Longsword" is shown "Longsword +2", under L', () => {
    expect(names([{ name: 'Mace', kind: 'weapon' }, { name: '+2 Longsword', kind: 'weapon' }, { name: 'Dagger', kind: 'weapon' }], 'name'))
      .toEqual([['Backpack', ['Dagger', '+2 Longsword', 'Mace']]]);
  });

  it('shows an equipped item only under Equipped, and leaves out empty groups', () => {
    const groups = groupInventory(entries(ROWS), 'type', true);
    expect(groups.flatMap((g) => g.entries.map((e) => e.item.name)).filter((n) => n === 'Longsword')).toHaveLength(1);
    expect(groups.map((g) => g.label)).not.toContain('Rings');
  });

  it('joins shields to Armor and wands, rods and staffs to one group', () => {
    const rows: FifthEditionInventoryItem[] = [{ name: 'Buckler', kind: 'shield' }, { name: 'Plate', kind: 'armor' }, { name: 'Staff of Frost', kind: 'staff' }, { name: 'Rod of Rule', kind: 'rod' }];
    expect(names(rows, 'type')).toEqual([['Armor', ['Buckler', 'Plate']], ['Wands, rods, staffs', ['Rod of Rule', 'Staff of Frost']]]);
  });

  it('reads the kind from the link where the row has none of its own', () => {
    const groups = groupInventory([{ item: { name: 'Old Potion' }, index: 0, linked: { kind: 'potion' } as never }], 'type', true);
    expect(groups.map((g) => g.label)).toEqual(['Potions']);
  });

  it('marks kind groups, so their rows drop the kind word, and not Equipped or Other', () => {
    expect(groupInventory(entries(ROWS), 'type', true).map((g) => [g.label, g.byKind])).toEqual([
      ['Equipped', false], ['Weapons', true], ['Armor', true], ['Potions', true], ['Wands, rods, staffs', true], ['Gear', true], ['Other', false],
    ]);
  });
});

describe('the other sorts', () => {
  it('Name: Equipped, then the Backpack, A to Z', () => {
    expect(names(ROWS, 'name')).toEqual([
      ['Equipped', ['Longsword', 'Shield']],
      ['Backpack', ['Chain Mail', 'Dagger', 'Lucky Coin', 'Potion of Healing', 'Rope', 'Torch', 'Wand of Fire']],
    ]);
  });

  it('Weight: the heaviest row total first (weight times quantity), Equipped first', () => {
    expect(names(ROWS, 'weight')).toEqual([
      ['Equipped', ['Shield', 'Longsword']],
      // Torch is 1 lb x 10 = 10 and ties Rope (10): by name.
      ['Backpack', ['Chain Mail', 'Rope', 'Torch', 'Potion of Healing', 'Dagger', 'Wand of Fire', 'Lucky Coin']],
    ]);
  });

  it('Weight counts an item with no weight as nothing', () => {
    expect(names([{ name: 'A' }, { name: 'B', weight: 2 }], 'weight')).toEqual([['Backpack', ['B', 'A']]]);
  });

  it('Recent: the order the items were added, Equipped first', () => {
    expect(names(ROWS, 'recent')).toEqual([
      ['Equipped', ['Longsword', 'Shield']],
      ['Backpack', ['Torch', 'Wand of Fire', 'Lucky Coin', 'Chain Mail', 'Potion of Healing', 'Dagger', 'Rope']],
    ]);
  });

  it('keeps the place in the sheet\'s list on every entry', () => {
    const groups = groupInventory(entries(ROWS), 'name', true);
    expect(groups[0].entries.map((e) => e.index)).toEqual([2, 4]);
  });

  it('Weight is Type where the campaign does not track encumbrance', () => {
    expect(effectiveSort('weight', false)).toBe('type');
    expect(effectiveSort('weight', true)).toBe('weight');
    expect(groupInventory(entries(ROWS), 'weight', false).map((g) => g.label)).toEqual(groupInventory(entries(ROWS), 'type', false).map((g) => g.label));
  });
});

describe('the kept sort', () => {
  beforeEach(() => window.localStorage.clear());

  it('starts at Type, keeps a choice per sheet on this device, and reads it again', () => {
    const first = renderHook(() => useInventorySort('sheet-1'));
    expect(first.result.current[0]).toBe('type');
    act(() => first.result.current[1]('recent'));
    expect(first.result.current[0]).toBe('recent');
    expect(window.localStorage.getItem(inventorySortKey('sheet-1'))).toBe('recent');
    expect(renderHook(() => useInventorySort('sheet-1')).result.current[0]).toBe('recent');
    expect(renderHook(() => useInventorySort('sheet-2')).result.current[0]).toBe('type');
  });

  it('ignores a kept value that is no sort, and keeps nothing for a sheet with no id', () => {
    window.localStorage.setItem(inventorySortKey('sheet-1'), 'bogus');
    expect(renderHook(() => useInventorySort('sheet-1')).result.current[0]).toBe('type');
    const anon = renderHook(() => useInventorySort(null));
    act(() => anon.result.current[1]('name'));
    expect(anon.result.current[0]).toBe('name');
    expect(window.localStorage.length).toBe(1);
  });
});
