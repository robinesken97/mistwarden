// Added for Mistwarden on 2027-01-02.
import { describe, it, expect } from 'vitest';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import { unpackPack } from '../unpackPack';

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

  it('changes nothing on a row that is no pack, or of which none is left', () => {
    const rows = [{ name: 'Backpack' }, { name: "Priest's pack", quantity: 0 }];
    expect(unpackPack(rows, 0, LIBRARY)).toBe(rows);
    expect(unpackPack(rows, 1, LIBRARY)).toBe(rows);
  });
});
