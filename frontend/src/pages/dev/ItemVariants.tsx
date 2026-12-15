// Added for Mistwarden on 2026-12-14.
// ============================================
// The item-variants mock (p12) with sample data, for ui-check at the five
// widths: a dev-only route (/dev/items, App.tsx, never in a production
// build). The real Item Library and sheet inventory, with the API answered
// here and a campaign that does not track encumbrance. Each state has its
// own URL, as a dialog or slide-over covers the page:
//   /dev/items             Breastplate open, Give as +1 (mock 2 to 7)
//   /dev/items?adamantine  Adamantine Armor open on a Breastplate (mock 13, 14)
//   /dev/items?picker      the base picker, Chain Mail chosen (mock 12)
//   /dev/items?give        the Give dialog for +1 Chain Mail (mock 15 to 17)
//   /dev/items?inventory   the sheet's inventory (mock 18 to 21), with charges, attunement and armor worn without proficiency
//   /dev/items?openrow     the same, the wand's row open (its actions, the charges by hand)
//   /dev/items?reader      the same, read-only (no live actions)
//   /dev/items?rarities    the list, no row open: the ring is the rarity (tooltip on hover)
//   /dev/items?raritymenu  the Rarity filter open: each rarity with a dot in its ring colour
//   /dev/items?rules       Rules (campaign settings), Track encumbrance off
//   /dev/items?additem     the sheet's Add item from library (ItemPicker): the meta line of every kind with its price
//   ?weight                with any of them: a campaign that tracks encumbrance
//   /dev/items?spells      Library › Spells (its filter row, to compare with the Items one)
//   ?open=source           with the list or ?spells: the Source filter's menu open (imported books: a title and its tag)
//   /dev/items?creatures   Library › Creatures (no creatures, its filter row)
//   /dev/items?options     Library › Character Options; ?options=conditions on the Conditions tab
//   ?set=Level:Cantrip,…   with any library: each filter set to the choice named (filter name : choice words)
// Item names are SRD 5.1; the character and player names are invented.
// ============================================

import { useEffect, useState } from 'react';
import api from '@/services/api';
import { CampaignContext } from '@/contexts/CampaignContext';
import ItemLibrary from '@/components/campaign/ItemLibrary';
import SpellLibrary from '@/components/campaign/SpellLibrary';
import CreatureLibrary from '@/components/campaign/CreatureLibrary';
import OptionsLibrary from '@/components/campaign/OptionsLibrary';
import type { SpellSummary } from '@/types/spells';
import RulesSettings from '@/components/campaign/RulesSettings';
import { InventoryList } from '@/components/character-sheets/fifth-edition/components/InventoryList';
import { ItemPicker } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary, ItemTemplate } from '@/types/items';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';

const CAMPAIGN = 'dev-campaign';

const item = (id: string, name: string, over: Partial<ItemSummary>): ItemSummary => ({
  ...EMPTY_STRUCTURE, id, name, source: 'srd', gameSystem: null, campaignId: null, kind: 'gear', subtype: null, rarity: null, requiresAttunement: false,
  attunementNote: null, costCp: null, weightLb: null, damage: null, properties: [], armorClass: null, strengthReq: null, bonus: null,
  stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '2026-12-14T00:00:00.000Z', ...over,
});

const ITEMS: ItemSummary[] = [
  item('chain', 'Chain Mail', { kind: 'armor', subtype: 'Heavy armor', armorClass: '16', strengthReq: 13, stealthDisadvantage: true, costCp: 7500, weightLb: 55 }),
  item('breast', 'Breastplate', { kind: 'armor', subtype: 'Medium armor', armorClass: '14 + Dex modifier (max 2)', costCp: 40000, weightLb: 20 }),
  item('shirt', 'Chain Shirt', { kind: 'armor', subtype: 'Medium armor', armorClass: '13 + Dex modifier (max 2)', costCp: 5000, weightLb: 20 }),
  item('adam', 'Adamantine Armor', { kind: 'armor', subtype: 'Armor (medium or heavy, but not hide)', rarity: 'uncommon', costCp: 40000 }),
  item('long', 'Longsword', { kind: 'weapon', subtype: 'Martial melee weapons', damage: '1d8 slashing', properties: ['Versatile (1d10)'], costCp: 1500, weightLb: 3 }),
  item('shield', 'Shield', { kind: 'shield', armorClass: '+2', costCp: 1000, weightLb: 6 }),
  item('flame', 'Flame Tongue', { kind: 'weapon', subtype: 'Martial melee weapons', rarity: 'rare', damage: '1d8 slashing', costCp: 500000, source: 'custom:xgte' }),
  item('holy', 'Holy Avenger', { kind: 'weapon', subtype: 'Martial melee weapons', rarity: 'legendary', damage: '1d8 slashing', costCp: 2500000 }),
  item('potion', 'Potion of Healing', { kind: 'potion', rarity: 'common', costCp: 5000, weightLb: 0.5 }),
  // The longest weapon and armor lines (a d12, Half Plate), and one row per other kind of the meta schema (Robin 14.12.).
  item('greataxe', 'Greataxe', { kind: 'weapon', subtype: 'Martial melee weapons', damage: '1d12 slashing', properties: ['Heavy', 'Two-handed'], costCp: 3000, weightLb: 7 }),
  item('halfplate', 'Half Plate', { kind: 'armor', subtype: 'Medium armor', armorClass: '15 + Dex modifier (max 2)', stealthDisadvantage: true, costCp: 75000, weightLb: 40 }),
  item('mithral', 'Mithral Armor', { kind: 'armor', subtype: 'Armor (medium or heavy, but not hide)', rarity: 'uncommon', costCp: 80000 }),
  item('wand', 'Wand of Magic Missiles', { kind: 'wand', rarity: 'uncommon', costCp: 500000, weightLb: 1 }),
  item('scroll', 'Spell Scroll', { kind: 'scroll', rarity: 'varies' }),
  item('ring', 'Ring of Protection', { kind: 'ring', rarity: 'rare', requiresAttunement: true }),
  item('arrows', 'Arrows', { kind: 'gear', subtype: 'Ammunition', costCp: 100, weightLb: 1 }),
  // Imported books for the Source menu: tags with a known abbreviation (erlw, mtof) and unknown ones (scx, ttp), SRD item names.
  item('rope', 'Rope, hempen (50 feet)', { kind: 'gear', costCp: 100, weightLb: 10, source: 'custom:erlw' }),
  item('torch', 'Torch', { kind: 'gear', costCp: 1, weightLb: 1, source: 'custom:mtof' }),
  item('lamp', 'Lamp', { kind: 'gear', costCp: 50, weightLb: 1, source: 'custom:scx' }),
  item('bell', 'Bell', { kind: 'gear', costCp: 100, source: 'custom:ttp' }),
  item('chalk', 'Chalk', { kind: 'gear', costCp: 1, source: 'custom:sbl' }),
];
// Invented titles (no book's own): an administrator's names for the imports.
const SOURCES = [{ tag: 'custom:erlw', name: 'Sample Book One' }, { tag: 'custom:mtof', name: 'Sample Book Two' }, { tag: 'custom:scx', name: 'Sample Book Three' }, { tag: 'custom:sbl', name: 'A Sample Book With a Long Title That Wraps' }];

const spell = (id: string, name: string, level: number, school: string, range: string, source = 'srd'): SpellSummary => ({
  id, name, source, gameSystem: null, campaignId: null, level, school, castingTime: '1 action', range, components: 'V, S', duration: 'Instantaneous',
  concentration: false, ritual: false, area: null, element: null, updatedAt: '2026-12-14T00:00:00.000Z',
} as unknown as SpellSummary);
const SPELLS: SpellSummary[] = [
  spell('s1', 'Fire Bolt', 0, 'evocation', '120 feet'), spell('s2', 'Magic Missile', 1, 'evocation', '120 feet'), spell('s3', 'Cure Wounds', 1, 'evocation', 'Touch'),
  spell('s4', 'Fireball', 3, 'evocation', '150 feet'), spell('s5', 'Shield', 1, 'abjuration', 'Self'),
  spell('s6', 'Light', 0, 'evocation', 'Touch', 'custom:erlw'), spell('s7', 'Mage Hand', 0, 'conjuration', '30 feet', 'custom:scx'), spell('s8', 'Sleep', 1, 'enchantment', '90 feet', 'custom:ttp'), spell('s9', 'Thunderwave', 1, 'evocation', 'Self', 'custom:sbl'),
];

const DESCRIPTIONS: Record<string, string> = {
  breast: 'Medium armor with a stiff chest piece and flexible pieces for the rest of the body.',
  adam: 'This suit of armor is reinforced with adamantine. While you wear it, any critical hit against you becomes a normal hit.',
  chain: 'Interlocking metal rings over a layer of quilted fabric.',
};

// Dev only: the API answered from the sample data, so the page needs no server or sign-in.
Object.assign(api, {
  listCampaignItems: async () => ITEMS,
  getCampaignItem: async (_campaign: string | null, id: string): Promise<ItemTemplate> => ({ ...ITEMS.find((i) => i.id === id)!, description: DESCRIPTIONS[id] ?? null } as ItemTemplate),
  getCampaignSources: async () => ({ edition: '2014', sources: SOURCES }),
  listCampaignSpells: async () => SPELLS,
  getSpellSeedStatus: async () => ({ canSeed: false }),
  getClassSeedStatus: async () => ({ canSeed: false }),
  listCreatures: async () => ({ creatures: [], total: 0, limit: 50, offset: 0, importedSources: ['custom:scx', 'custom:sbl'], creatureKinds: ['beast', 'monstrosity', 'undead'] }),
  listCreatureFavorites: async () => ({ favoriteIds: [], creatures: [] }),
  getSeedStatus: async () => ({ srdCount: 0, customCount: 0, seedInProgress: false, canSeed: false }),
  listCampaignCharacterOptions: async () => ({ species: [], backgrounds: [], feats: [] }),
  listCampaignClasses: async () => ({ classes: [], subclasses: [] }),
  getCampaignCharacters: async () => ({ roster: [{ userName: 'Ilse', characters: [{ id: 'wren', name: 'Wren', gameSystem: 'FIFTH_EDITION' }] }, { userName: 'Odo', characters: [{ id: 'brann', name: 'Brann', gameSystem: 'FIFTH_EDITION' }] }] }),
  giveItem: async () => undefined,
});

// ?weight: a campaign that tracks encumbrance (the meta line adds the weight).
const WEIGHT = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('weight');
const CONTEXT = {
  campaign: { id: CAMPAIGN, name: 'Practice', gameSystem: 'FIFTH_EDITION', trackEncumbrance: WEIGHT, rules: {}, automation: {} },
  trackEncumbrance: WEIGHT, userRole: 'GM', refreshCampaign: async () => {},
} as never;

const INVENTORY: FifthEditionInventoryItem[] = [
  { name: '+1 Chain Mail', quantity: 1, equipped: true, equippable: true, armor: { kind: 'heavy', base: 16, bonus: 1 }, rarity: 'rare', libraryItemId: 'chain', libraryBonus: 1, weight: 55 },
  { name: '+2 Longsword', quantity: 1, equipped: true, equippable: true, rarity: 'very rare', libraryItemId: 'long', libraryBonus: 2, weight: 3 },
  { name: 'Adamantine Armor (Breastplate)', quantity: 1, equippable: true, armor: { kind: 'medium', base: 14 }, rarity: 'uncommon', libraryItemId: 'adam', libraryBaseItemId: 'breast', weight: 20 },
  { name: 'Potion of Healing', quantity: 3, libraryItemId: 'potion', useRoll: '2d4+2', consumable: true, weight: 0.5 },
  { name: 'Wand of Fire', quantity: 1, equipped: true, requiresAttunement: true, attuned: true, rarity: 'rare', charges: { max: 7, used: 2, recharge: 'dawn', rechargeRoll: '1d6+1' }, useRoll: '1d4+1', notes: 'A slender wand of red wood' },
  { name: 'Ring Mail', quantity: 1, equipped: true, equippable: true, armor: { kind: 'heavy', base: 14 }, weight: 40 },
  { name: 'Greataxe', quantity: 1, equippable: true, libraryItemId: 'greataxe', weight: 7 },
  { name: 'Half Plate', quantity: 1, equippable: true, armor: { kind: 'medium', base: 15 }, libraryItemId: 'halfplate', weight: 40 },
  { name: 'Wand of Magic Missiles', quantity: 1, rarity: 'uncommon', libraryItemId: 'wand', charges: { max: 7, used: 0, recharge: 'dawn', rechargeRoll: '1d6+1' }, useRoll: '3d4+3', useRollPerCharge: '1d4+1', useRollType: 'force' },
  { name: 'Spell Scroll', quantity: 1, libraryItemId: 'scroll', consumable: true },
  { name: 'Ring of Protection', quantity: 1, equipped: true, requiresAttunement: true, attuned: true, rarity: 'rare', libraryItemId: 'ring' },
];
/** The character knows light armor only: the Ring Mail is worn without proficiency. */
const PROFICIENCIES = { armor: 'Light armor', weapons: 'Simple weapons, martial weapons' };

const noop = () => {};
const LIVE = { toggleItemStatus: noop, setItemQuantity: noop, setItemHands: noop, drinkItem: noop, useItem: noop, setCharges: noop, changeCoins: noop } as unknown as SheetLive;
const SHEET = ['inventory', 'openrow', 'reader', 'hands'].some((k) => new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').has(k));

/** Presses the buttons named, one after another, as each appears: the harness opens a row, picks a bonus, opens a dialog. */
function usePresses(names: string[]) {
  useEffect(() => {
    // After the slide-over has come in: a menu opened while it moves is placed by where the panel still is.
    let step = -Math.ceil(800 / 150);
    const timer = window.setInterval(() => {
      if (step < 0) { step += 1; return; }
      if (step >= names.length) { window.clearInterval(timer); return; }
      const [role, name] = names[step].split(':');
      const hit = role === 'css' ? document.querySelector<HTMLElement>(name) : [...document.querySelectorAll<HTMLElement>(role === 'button' ? 'button' : `[role="${role}"]`)]
        .find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(name));
      if (hit) { hit.click(); step += 1; }
    }, 150);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

const STATE = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
// ?set=Level:Cantrip,Source:All imported: open each filter and choose (its button's label, then the row's words).
const SETS = (STATE.get('set') ?? '').split(',').filter(Boolean).flatMap((pair) => { const [f, c] = pair.split(':'); return [`button:${f}`, `option:${c}`]; });
const PRESSES: string[] = STATE.has('set') ? [...(STATE.get('options') === 'conditions' ? ['tab:Conditions'] : []), ...SETS, ...(STATE.get('open') === 'source' ? ['button:Source'] : [])]
  : STATE.get('options') === 'conditions' ? ['tab:Conditions']
  : STATE.has('adamantine') ? ['button:Adamantine Armor', 'button:Choose a base armor', 'button:Use Breastplate']
  : STATE.has('picker') ? ['button:Adamantine Armor', 'button:Choose a base armor', 'button:Use Chain Mail', 'css:.library-field']
  : STATE.has('give') ? ['button:Chain Mail', 'radio:+1', 'button:Give to a character']
  : STATE.has('openrow') ? ['button:Details of Wand of Fire', 'button:Change charges of Wand of Fire']
  // The weapon row's Two-handed switch (Mistwarden, 2026-12-14).
  : STATE.has('hands') ? ['button:Details of +2 Longsword']
  : STATE.has('raritymenu') ? ['button:Rarity']
  : STATE.get('open') === 'source' ? ['button:Source']
  : STATE.has('spells') || STATE.has('creatures') || STATE.has('options') ? []
  : SHEET || STATE.has('rules') || STATE.has('rarities') || STATE.has('additem') ? []
  : ['button:Breastplate', 'radio:+1'];

export default function ItemVariants() {
  usePresses(PRESSES);
  const [inventory] = useState(INVENTORY);
  return (
    <CampaignContext.Provider value={CONTEXT}>
      {SHEET ? (
        <main className="min-h-page bg-canvas px-4 py-6 text-ink">
          <div data-sheet-root className="mx-auto max-w-[36rem] rounded-2xl bg-surface p-4" style={sheetAccentVariables(undefined)}>
            <InventoryList inventory={inventory} campaignId={CAMPAIGN} showWeight={false} strengthScore={16} proficiencies={PROFICIENCIES}
              live={STATE.has('reader') ? undefined : LIVE} />
          </div>
        </main>
      ) : STATE.has('creatures') ? (
        <main className="min-h-page bg-canvas"><CreatureLibrary isOpen onClose={noop} /></main>
      ) : STATE.has('options') ? (
        <main className="min-h-page bg-canvas"><OptionsLibrary isOpen onClose={noop} /></main>
      ) : STATE.has('spells') ? (
        <main className="min-h-page bg-canvas"><SpellLibrary isOpen onClose={noop} /></main>
      ) : STATE.has('additem') ? (
        <main className="min-h-page bg-canvas"><ItemPicker campaignId={CAMPAIGN} onClose={noop} onPick={() => ''} /></main>
      ) : STATE.has('rules') ? (
        <main className="min-h-page bg-canvas px-4 py-6 text-ink"><div className="mx-auto max-w-[60rem]"><RulesSettings /></div></main>
      ) : (
        <main className="min-h-page bg-canvas">
          <ItemLibrary isOpen onClose={noop} />
        </main>
      )}
    </CampaignContext.Provider>
  );
}
