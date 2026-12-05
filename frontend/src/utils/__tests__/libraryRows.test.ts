/**
 * A 5E sheet's rows linked to the Item and Spell Library: what a pick
 * copies, one more of an item already held, the link resolved through the
 * campaign's override, when the library changed, and what applying keeps.
 * Every item and spell here is invented.
 */
import { describe, it, expect } from 'vitest';
import {
  appliedItem, appliedSpell, libraryChanged, linkedItem, linkedSpell, withLibraryItem, withLibrarySpell,
} from '../libraryRows';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';

function item(over: Partial<ItemSummary> = {}): ItemSummary {
  return {
    id: 'staff', name: 'Ironwood Staff', source: 'custom', gameSystem: null, campaignId: null, kind: 'weapon',
    subtype: 'Simple melee', rarity: null, requiresAttunement: false, attunementNote: null, costCp: 250, weightLb: 4,
    damage: '1d6 bludgeoning', properties: ['Versatile (1d8)'], armorClass: null, strengthReq: null,
    stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '2026-12-01T10:00:00.000Z', ...over,
  };
}

function spell(over: Partial<SpellSummary> = {}): SpellSummary {
  return {
    id: 'sleet', name: 'Sleet Lance', source: 'custom', gameSystem: null, campaignId: 'c1', level: 2, school: 'Evocation',
    castingTime: '1 action', range: '60 feet', components: 'V, S', duration: 'Instantaneous', concentration: true,
    ritual: false, area: { shape: 'line', sizeFt: 60, widthFt: 5 }, element: 'cold', updatedAt: '2026-12-01T10:00:00.000Z', ...over,
  };
}

describe('an item picked from the library', () => {
  it('is a new row copied from it, its cost in copper as gold pieces, linked to its root', () => {
    expect(withLibraryItem([], item())).toEqual([{
      name: 'Ironwood Staff', quantity: 1, weight: 4, value: 2.5, notes: '1d6 bludgeoning; Versatile (1d8)',
      equippable: true, equipped: false, requiresAttunement: false, attuned: false,
      libraryItemId: 'staff', libraryAppliedId: 'staff', librarySyncedAt: '2026-12-01T10:00:00.000Z',
    }]);
  });

  it('copied from a campaign override links to the base and records the override as applied', () => {
    const [row] = withLibraryItem([], item({ id: 'our-staff', baseItemId: 'staff', costCp: null, weightLb: null }));
    expect(row).toMatchObject({ libraryItemId: 'staff', libraryAppliedId: 'our-staff' });
    expect(row.value).toBeUndefined();
    expect(row.weight).toBeUndefined();
  });

  it('adds one to the row already linked to the same item, leaving the rest alone', () => {
    const held = [{ name: 'Rope', quantity: 1 }, { name: 'My staff', quantity: 2, notes: 'carved', libraryItemId: 'staff', libraryAppliedId: 'staff' }];
    const next = withLibraryItem(held, item({ id: 'our-staff', baseItemId: 'staff' }));
    expect(next).toHaveLength(2);
    expect(next[1]).toEqual({ ...held[1], quantity: 3 });
    expect(next[0]).toBe(held[0]);
  });
});

describe('a linked inventory row', () => {
  const row = {
    name: 'My staff', quantity: 3, notes: 'carved', equipped: true, attuned: true, weight: 4, value: 2.5,
    libraryItemId: 'staff', libraryAppliedId: 'staff', librarySyncedAt: '2026-12-01T10:00:00.000Z',
  };

  it('resolves to the campaign\'s override of its item, or to the row applied once the base is gone', () => {
    const override = item({ id: 'our-staff', baseItemId: 'staff' });
    expect(linkedItem([item({ id: 'other' }), override], row)).toBe(override);
    expect(linkedItem([item()], row)?.id).toBe('staff');
    const orphan = item({ id: 'our-staff', baseItemId: null });
    expect(linkedItem([orphan], { ...row, libraryAppliedId: 'our-staff' })).toBe(orphan);
    expect(linkedItem([item({ id: 'other' })], row)).toBeNull();
    expect(linkedItem([item()], { name: 'Free text' })).toBeNull();
  });

  it('is changed when its item was saved after it was copied, or another row now stands for it', () => {
    expect(libraryChanged(row, item())).toBe(false);
    expect(libraryChanged(row, item({ updatedAt: '2026-12-02T10:00:00.000Z' }))).toBe(true);
    expect(libraryChanged(row, item({ id: 'our-staff', baseItemId: 'staff', updatedAt: '2026-11-01T00:00:00.000Z' }))).toBe(true);
    expect(libraryChanged({ ...row, librarySyncedAt: undefined }, item())).toBe(true);
  });

  it('applied again takes the library\'s fields and keeps quantity, equipped, attuned and notes', () => {
    const changed = item({ id: 'our-staff', baseItemId: 'staff', name: 'Ironwood Staff +1', costCp: 50_000, weightLb: 3, requiresAttunement: true, updatedAt: '2026-12-03T00:00:00.000Z' });
    expect(appliedItem(row, changed)).toEqual({
      ...row, name: 'Ironwood Staff +1', value: 500, weight: 3, equippable: true, requiresAttunement: true,
      libraryItemId: 'staff', libraryAppliedId: 'our-staff', librarySyncedAt: '2026-12-03T00:00:00.000Z',
    });
  });
});

describe('a spell picked from the library', () => {
  it('is a new unprepared row with its level, ritual and concentration, linked to it; once only', () => {
    const rows = withLibrarySpell([], spell());
    expect(rows).toEqual([{
      name: 'Sleet Lance', level: 2, prepared: false, ritual: false, concentration: true,
      librarySpellId: 'sleet', libraryAppliedId: 'sleet', librarySyncedAt: '2026-12-01T10:00:00.000Z',
    }]);
    expect(withLibrarySpell(rows, spell())).toEqual(rows);
  });

  it('applied again keeps prepared, and resolves by its id', () => {
    const [row] = withLibrarySpell([], spell());
    const prepared = { ...row, prepared: true, name: 'My lance' };
    const changed = spell({ level: 3, ritual: true, updatedAt: '2026-12-04T00:00:00.000Z' });
    expect(linkedSpell([spell({ id: 'x' }), changed], prepared)).toBe(changed);
    expect(libraryChanged(prepared, changed)).toBe(true);
    expect(appliedSpell(prepared, changed)).toEqual({ ...row, prepared: true, level: 3, ritual: true, librarySyncedAt: '2026-12-04T00:00:00.000Z' });
  });
});
