// Added for Mistwarden on 2026-12-14.
// ============================================
// The inventory-sort mock (invsort) with sample data, for ui-check at the five
// widths: a dev-only route (/dev/inventory-sort, App.tsx, never in a production
// build). The sheet's inventory with the library answered here, encumbrance
// tracked. States by query:
//   /dev/inventory-sort               Type, the default
//   /dev/inventory-sort?sort=name     Name (also weight, recent)
//   /dev/inventory-sort?menu          the Sort menu open; check it with --scope "[data-select-menu]" (a menu over rows makes the ink checks read the covered controls)
//   /dev/inventory-sort?notrack       a campaign that does not track encumbrance
// Item names are SRD 5.1 or invented.
// ============================================

import { useEffect } from 'react';
import api from '@/services/api';
import { CampaignContext } from '@/contexts/CampaignContext';
import { InventoryList } from '@/components/character-sheets/fifth-edition/components/InventoryList';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary, ItemTemplate } from '@/types/items';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import { inventorySortKey } from '@/utils/inventorySort';
import { optionalStorage } from '@/utils/optionalStorage';

const CAMPAIGN = 'dev-campaign';
const SHEET_ID = 'dev-sheet';
const STATE = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const TRACK = !STATE.has('notrack');

const item = (id: string, name: string, over: Partial<ItemSummary>): ItemSummary => ({
  ...EMPTY_STRUCTURE, id, name, source: 'srd', gameSystem: null, campaignId: null, kind: 'gear', subtype: null, rarity: null, requiresAttunement: false,
  attunementNote: null, costCp: null, weightLb: null, damage: null, properties: [], armorClass: null, strengthReq: null, bonus: null,
  stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '2026-12-14T00:00:00.000Z', ...over,
});

const ITEMS: ItemSummary[] = [
  item('long', 'Longsword', { kind: 'weapon', subtype: 'Martial melee weapons', damage: '1d8 slashing', costCp: 1500, weightLb: 3 }),
  item('chain', 'Chain Mail', { kind: 'armor', subtype: 'Heavy armor', armorClass: '16', costCp: 7500, weightLb: 55 }),
  item('shield', 'Shield', { kind: 'shield', armorClass: '+2', costCp: 1000, weightLb: 6 }),
  item('ring', 'Ring of Protection', { kind: 'ring', rarity: 'rare', requiresAttunement: true }),
  item('bow', 'Shortbow', { kind: 'weapon', subtype: 'Simple ranged weapons', damage: '1d6 piercing', costCp: 2500, weightLb: 2 }),
  item('climb', 'Potion of Climbing', { kind: 'potion', rarity: 'common', weightLb: 0.5 }),
  item('great', 'Potion of Greater Healing', { kind: 'potion', rarity: 'uncommon', weightLb: 0.5 }),
  item('heal', 'Potion of Healing', { kind: 'potion', rarity: 'common', weightLb: 0.5 }),
  item('prot', 'Scroll of Protection', { kind: 'scroll', rarity: 'rare' }),
  item('fire', 'Spell Scroll (Fireball)', { kind: 'scroll', subtype: 'Level 3', rarity: 'uncommon' }),
  item('wand', 'Wand of Magic Missiles', { kind: 'wand', rarity: 'uncommon', weightLb: 1 }),
  item('bag', 'Bag of Holding', { kind: 'wondrous', rarity: 'uncommon', weightLb: 15 }),
  item('arrows', 'Arrows', { kind: 'gear', weightLb: 0.05 }),
  item('rations', 'Rations', { kind: 'gear', weightLb: 2 }),
  item('rope', 'Rope', { kind: 'gear', weightLb: 10 }),
  item('torch', 'Torch', { kind: 'gear', weightLb: 1 }),
  item('pack', 'Backpack', { kind: 'gear', weightLb: 5 }),
];

// Dev only: the API answered from the sample data, so the page needs no server or sign-in.
Object.assign(api, {
  listCampaignItems: async () => ITEMS,
  getCampaignItem: async (_campaign: string | null, id: string): Promise<ItemTemplate> => ({ ...ITEMS.find((i) => i.id === id)!, description: null } as ItemTemplate),
});

const CONTEXT = {
  campaign: { id: CAMPAIGN, name: 'Practice', gameSystem: 'FIFTH_EDITION', trackEncumbrance: TRACK, rules: {}, automation: {} },
  trackEncumbrance: TRACK, userRole: 'GM', refreshCampaign: async () => {},
} as never;

/** A row as the library gave it (the copied kind and weight, #302) and linked to it. */
const row = (id: string, quantity: number, over: Partial<FifthEditionInventoryItem> = {}): FifthEditionInventoryItem => {
  const lib = ITEMS.find((i) => i.id === id)!;
  return { name: lib.name, quantity, libraryItemId: id, kind: lib.kind as FifthEditionInventoryItem['kind'], weight: lib.weightLb ?? undefined, rarity: (lib.rarity ?? undefined) as FifthEditionInventoryItem['rarity'], ...over };
};

const INVENTORY: FifthEditionInventoryItem[] = [
  row('bag', 1),
  row('arrows', 20),
  row('long', 1, { name: 'Longsword +1', equipped: true, equippable: true, libraryBonus: 1, rarity: 'uncommon' }),
  row('chain', 1, { equipped: true, equippable: true, armor: { kind: 'heavy', base: 16 } }),
  row('shield', 1, { equipped: true, equippable: true, armor: { kind: 'shield', base: 2 } }),
  row('ring', 1, { equipped: true, requiresAttunement: true, attuned: true }),
  row('bow', 1, { equippable: true }),
  row('climb', 1, { consumable: true }),
  row('great', 1, { consumable: true, useRoll: '4d4+4' }),
  row('heal', 2, { consumable: true, useRoll: '2d4+2' }),
  row('prot', 1),
  row('fire', 1),
  row('wand', 1, { requiresAttunement: false, charges: { max: 7, used: 0, recharge: 'dawn' } }),
  row('rations', 5),
  row('rope', 1),
  row('torch', 10),
  row('pack', 1),
  // Typed by hand: no kind and no link, so it goes under Other.
  { name: 'Lucky Coin', quantity: 1, weight: 0.02, notes: 'A silver coin' },
];

const noop = () => {};
const LIVE = { toggleItemStatus: noop, setItemQuantity: noop, setItemHands: noop, drinkItem: noop, useItem: noop, setCharges: noop, changeCoins: noop } as unknown as SheetLive;

// A state is a kept sort, as a visit before would have left it (the sheet's own key).
const WANT = STATE.get('sort');
if (typeof window !== 'undefined' && WANT) optionalStorage.setItem(inventorySortKey(SHEET_ID), WANT);

export default function InventorySort() {
  useEffect(() => {
    if (!STATE.has('menu')) return undefined;
    const timer = window.setInterval(() => {
      const button = document.querySelector<HTMLElement>('[data-inventory-sort]');
      if (button) { button.click(); window.clearInterval(timer); }
    }, 150);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <CampaignContext.Provider value={CONTEXT}>
      <main className="min-h-page bg-canvas px-4 py-6 text-ink">
        <div data-sheet-root className="mx-auto max-w-[27.5rem] rounded-2xl bg-surface p-4" style={sheetAccentVariables(undefined)}>
          <InventoryList inventory={INVENTORY} campaignId={CAMPAIGN} characterId={SHEET_ID} showWeight={TRACK} strengthScore={10} live={LIVE} />
        </div>
      </main>
    </CampaignContext.Provider>
  );
}
