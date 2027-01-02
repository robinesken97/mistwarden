// Added for Mistwarden on 2027-01-02.
import { describe, it, expect } from 'vitest';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import { PACK_CHANGED, packedAgain, unpackPack } from '../unpackPack';

const item = (id: string, name: string, weightLb: number, over: Partial<ItemSummary> = {}): ItemSummary => ({
  ...EMPTY_STRUCTURE, id, name, source: 'srd', gameSystem: null, campaignId: null, kind: 'gear', subtype: null, rarity: null, requiresAttunement: false,
  attunementNote: null, costCp: 100, weightLb, damage: null, properties: [], armorClass: null, strengthReq: null, bonus: null, stealthDisadvantage: false,
  hidden: false, baseItemId: null, updatedAt: '2027-01-02T10:00:00.000Z', ...over,
});
const LIBRARY = [item('bp', 'Backpack', 5), item('t', 'Torch', 1), item('book-t', 'Torch', 9, { sameAs: 't' }), item('r', 'Hempen Rope (50 ft)', 10)];
const brief = (rows: FifthEditionInventoryItem[]) => rows.map((r) => `${r.quantity ?? 1} ${r.name}${r.libraryItemId ? ` #${r.libraryItemId}` : ''}${r.containedIn ? ` in ${r.containedIn}` : ''}`);

describe('a pack taken apart', () => {
  it('is its container in its place, and a row for each thing, linked where the library has one', () => {
    const rows = unpackPack([{ name: 'Dagger' }, { name: 'Explorer’s Pack', quantity: 1 }, { name: 'Shield' }], 1, LIBRARY);
    expect(brief(rows)).toEqual(['1 Dagger', '1 Backpack #bp', '1 Shield', '1 Bedroll', '1 Mess kit', '1 Tinderbox', '10 Torch #t', '10 Rations (1 day)', '1 Waterskin', '1 Hempen Rope (50 ft) #r']);
    expect(rows[6].weight).toBe(1);
  });

  it('takes one of several, adds to what is carried already and leaves a cursed row alone', () => {
    const curse = { text: 'Heavy.', bindsAttunement: false, bindsWearing: false };
    const rows = unpackPack([{ name: "Explorer's pack", quantity: 2 }, { name: 'bedroll', quantity: 1 }, { name: 'Mess kit', curse }], 0, []);
    expect(brief(rows).slice(0, 5)).toEqual(["1 Explorer's pack", '2 bedroll', '1 Mess kit', '1 Backpack', '1 Mess kit']);
  });

  it('is kept in the container where the campaign asks for it, but for what is strapped to the side', () => {
    const rows = brief(unpackPack([{ name: "Dungeoneer's pack" }], 0, LIBRARY, true));
    expect(rows).toContain('10 Piton in Backpack');
    expect(rows).toContain('1 Hempen Rope (50 ft) #r');
  });

  it('takes the exact name before another of the same word, and never a hidden one', () => {
    const torches = [item('a', 'Torch, pine', 1), item('t', 'Torch', 1), item('e', 'Torch (everburning)', 1)];
    expect(brief(unpackPack([{ name: "Explorer's pack" }], 0, torches))).toContain('10 Torch #t');
    expect(brief(unpackPack([{ name: "Explorer's pack" }], 0, [torches[2], item('h', 'Torch', 1, { hidden: true })]))).toContain('10 Torch');
  });

  it('leaves its contents in the chest it was kept in', () => {
    const chest = [{ name: 'Chest' }, { name: "Explorer's pack", containedIn: 'Chest' }];
    expect(brief(unpackPack(chest, 1, [])).slice(0, 3)).toEqual(['1 Chest', '1 Backpack in Chest', '1 Bedroll in Chest']);
    const kept = brief(unpackPack(chest, 1, [], true));
    expect(kept.slice(1, 3)).toEqual(['1 Backpack in Chest', '1 Bedroll in Backpack']);
    expect(kept).toContain('1 Rope, hempen (50 feet) in Chest');
    expect(brief(unpackPack([{ name: "Diplomat's pack", containedIn: 'Chest' }], 0, []))[0]).toBe('1 Chest');
  });

  it('changes nothing on a row that is no pack, or of which none is left', () => {
    const rows = [{ name: 'Backpack' }, { name: "Priest's pack", quantity: 0 }];
    expect(unpackPack(rows, 0, LIBRARY)).toBe(rows);
    expect(unpackPack(rows, 1, LIBRARY)).toBe(rows);
  });
});

describe('unpacking taken back', () => {
  const before = [{ name: 'Dagger' }, { name: "Explorer's pack" }, { name: 'Torch', quantity: 2 }];
  const after = unpackPack(before, 1, []);

  it('gives the pack back, and keeps what else changed on a row', () => {
    expect(packedAgain(after, before, after)).toEqual(before);
    const now = after.map((row) => (row.name === 'Dagger' ? { ...row, equipped: true } : row.name === 'Torch' ? { ...row, quantity: 11 } : row));
    expect(packedAgain(now, before, after)).toEqual([{ name: 'Dagger', equipped: true }, before[1], { name: 'Torch', quantity: 1 }]);
    const two = [{ name: "Explorer's pack", quantity: 2 }];
    expect(packedAgain(unpackPack(two, 0, []), two, unpackPack(two, 0, []))).toEqual(two);
  });

  it('refuses where a new thing was changed, or something else was put into the new container', () => {
    const on = (name: string, more: object) => after.map((row) => (row.name === name ? { ...row, ...more } : row));
    for (const now of [on('Bedroll', { notes: 'A map is sewn in.' }), on('Waterskin', { equipped: true }), on('Backpack', { notes: 'Torn.' }), on('Dagger', { containedIn: 'backpack' })]) {
      expect(() => packedAgain(now, before, after)).toThrow(PACK_CHANGED);
    }
    // What the server adds to a row, or writes out, is no change.
    expect(packedAgain(on('Bedroll', { equipped: false, notes: '', effects: [] }), before, after)).toEqual(before);
    // Another backpack was there already: what is in one stays.
    const two = [...before, { name: 'Backpack' }];
    const opened = unpackPack(two, 1, []);
    const kept = opened.map((row) => (row.name === 'Dagger' ? { ...row, containedIn: 'Backpack' } : row));
    expect(packedAgain(kept, two, opened)[0]).toEqual({ name: 'Dagger', containedIn: 'Backpack' });
  });

  it('refuses where a thing is gone or used, or a row came since', () => {
    const used = after.map((row) => (row.name === 'Rations (1 day)' ? { ...row, quantity: 9 } : row));
    for (const now of [after.slice(0, -1), used, [...after, { name: 'Shield' }]]) expect(() => packedAgain(now, before, after)).toThrow(PACK_CHANGED);
  });
});
