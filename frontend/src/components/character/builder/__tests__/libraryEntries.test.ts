// Added for Mistwarden on 2027-01-02.
import { describe, it, expect } from 'vitest';
import type { ItemSummary } from '@/types/items';
import { libraryItem } from '../libraryEntries';

const named = (id: string, name: string, over: Partial<ItemSummary> = {}) => ({ id, name, rarity: null, hidden: false, ...over }) as ItemSummary;
const ITEMS = [
  named('bare', 'Torch', { sameAs: 'torch' }), named('everburning', 'Torch (everburning)'), named('torch', 'Torch'), named('arrows', 'Arrows (20)'), named('bolts', 'Crossbow bolts (20)'),
  named('case', 'Case, crossbow bolt'), named('oil', 'Oil (flask)'), named('rope', 'Rope, hempen (50 feet)'), named('pack', "Priest's pack"), named('dart', 'Dart'), named('hidden', 'Totem', { hidden: true }),
];

describe("the builder's gear in the Item Library", () => {
  it.each([
    ['20 arrows', 'arrows'], ['Arrows', 'arrows'], ['20 bolts', 'bolts'], ['Crossbow bolts', 'bolts'], ['Oil (flask)', 'oil'], ['Hempen rope (50 feet)', 'rope'],
    ['Priest’s Pack', 'pack'], ['A torch', 'torch'], ['Ten torches', 'torch'], ['10 darts (spare)', 'dart'], ['Totem', undefined], ['Torch (everburning)', 'everburning'],
  ])('%s', (name, id) => expect(libraryItem(ITEMS, name)?.id).toBe(id));
});
