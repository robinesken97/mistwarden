// Added for Mistwarden on 2026-12-23.
/** Sample data of 5d S3 for /dev/sheet (./part.ts): the inventory sketch's Aldric. */

import { createElement, type ContextType } from 'react';
import { InstanceLibraryContext } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import InventoryTab from '@/components/sheet/tab-inventory';
import type { TabProps } from '@/components/sheet/types';
import { CampaignContext } from '@/contexts/CampaignContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { api } from '@/services/api';
import type { Character } from '@/types';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import type { ItemSecretEntry } from '@/types/itemSecrets';
import { equipFootOf } from '@/utils/equipChange';
import { EQUIP_RULE_DEFAULTS, type EquipChange } from '@/utils/rules/equipCosts';
import { DEV_LIVE } from './live';
import type { DevPart } from './part';

// The two rows the sketch opens are linked, for their text and source line; the page has no server, so they are answered here.
const LIBRARY = [
  { id: 'dev-ring', name: 'Ring of Jumping', kind: 'ring', rarity: 'uncommon', requiresAttunement: true, description: 'While wearing this ring, you can cast the jump spell from it as a bonus action at will, but can target only yourself when you do so.' },
  { id: 'dev-wand', name: 'Wand of Magic Missiles', kind: 'wand', requiresAttunement: false, weightLb: 1, description: 'A charge casts Magic Missile, three charges cast it at 3rd level.' },
  { id: 'dev-rope', name: 'Rope, hempen', kind: 'gear', requiresAttunement: false, weightLb: 10 },
  { id: 'dev-torch', name: 'Torch', kind: 'gear', requiresAttunement: false, weightLb: 1 },
].map((item) => ({ source: 'srd', campaignId: null, properties: [], updatedAt: '2026-12-22T00:00:00.000Z', ...item }) as unknown as ItemSummary);
Object.assign(api, {
  listCampaignItems: async () => LIBRARY,
  getCampaignItem: async (_campaign: string | null, id: string) => LIBRARY.find((item) => item.id === id),
  getCampaignSources: async () => ({ sources: [] }),
  getCharacter: async (id: string) => ({ character: { id, gameSystem: 'FIFTH_EDITION', data: {} } }),
});

// `kind` is what a linked library item would say: it picks the row's symbol. 'amulet' is no real kind: it writes the sketch's word.
const inventory: Array<Omit<FifthEditionInventoryItem, 'kind'> & { kind: string }> = [
  { name: 'Longsword', kind: 'weapon', weight: 3, equippable: true, equipped: true },
  { name: 'Shield', kind: 'shield', weight: 6, equippable: true, equipped: true },
  { name: 'Chain mail', kind: 'armor', weight: 55, equippable: true, equipped: true },
  { name: 'Leather armor', kind: 'armor', weight: 10, equippable: true, equipped: true },
  { name: 'Holy symbol', kind: 'amulet', weight: 1, equippable: true, equipped: true },
  { name: 'Ring of Jumping', kind: 'ring', requiresAttunement: true, attuned: true, equipped: true, rarity: 'uncommon', libraryItemId: 'dev-ring', libraryAppliedId: 'dev-ring', librarySyncedAt: '2026-12-22T00:00:00.000Z' },
  { name: 'Javelin', kind: 'weapon', quantity: 5, weight: 2 },
  { name: 'Potion of Healing', kind: 'potion', quantity: 2, weight: 0.5, useRoll: '2d4+2', consumable: true, heals: true },
  { name: 'Wand of Magic Missiles', kind: 'wand', weight: 1, libraryItemId: 'dev-wand', libraryAppliedId: 'dev-wand', librarySyncedAt: '2026-12-22T00:00:00.000Z', charges: { max: 7, used: 0, recharge: 'dawn', rechargeRoll: '1d6+1' } },
  { name: 'Greatsword', kind: 'weapon', weight: 6, equippable: true, properties: ['two-handed'] },
  { name: 'Explorer’s pack', kind: 'gear', weight: 59, quantity: 1 },
];

const attacks = [{ name: 'Longsword', damageRoll: '1d8+4', attackBonus: 7, damageType: 'slashing', range: 5 }];

const currency = { pp: 0, gp: 15, ep: 0, sp: 8, cp: 4 };
// A full pack with long names (?only=pack).
const pack = Array.from({ length: 24 }, (_, i) => ({ ...inventory[i % inventory.length], equipped: false, attuned: false }));
pack.unshift({ name: 'Adamantine Chain Mail of the Unyielding Northern Watch', kind: 'armor', weight: 55, quantity: 12, value: 120000 } as (typeof pack)[number]);

// The two cases below need a whole character, or the head reads "undefined".
const ABILITIES = { strength: 18, dexterity: 10, constitution: 14, intelligence: 9, wisdom: 12, charisma: 16 };
const stats = Object.fromEntries(Object.entries(ABILITIES).map(([key, score]) => [key, { score, modifier: Math.floor((score - 10) / 2) }]));
const aldric = {
  characterName: 'Aldric', race: 'Human', class: 'Paladin', level: 5, classes: [{ name: 'Paladin', level: 5 }], proficiencyBonus: 3, stats,
  savingThrows: Object.fromEntries(Object.entries(stats).map(([key, s]) => [key, { proficient: false, bonus: s.modifier }])),
  skills: {}, speed: 30, armorClass: 18, hp: { current: 38, maximum: 44, temporary: 0 },
};

// At a campaign's table (?only=items-owner, ?only=items-dm): gear for the server to use, an unidentified ring, a hidden and a shown curse.
const CURSE = { text: 'You are unwilling to part with it, and you hear it hum at night.', bindsAttunement: true, bindsWearing: false };
const tableItems = [
  { name: "Healer's Kit", kind: 'gear', quantity: 1, weight: 3, charges: { max: 10, used: 1, recharge: 'none' } },
  { name: 'Antitoxin (vial)', kind: 'gear', quantity: 2 },
  { name: 'Basic poison (vial)', kind: 'gear', quantity: 1 },
  { name: 'Longsword', kind: 'weapon', weight: 3, equippable: true, equipped: true },
  { name: 'Club', kind: 'weapon', weight: 2, equippable: true },
  { name: 'Odd Ring', kind: 'ring', requiresAttunement: true },
  { name: 'Black Shield', kind: 'shield', weight: 6, equippable: true, equipped: true, attuned: true, curse: CURSE },
  { name: 'Grey Shield', kind: 'shield', weight: 6, equippable: true, curse: { ...CURSE, lifted: true } },
  { name: 'Potion of Healing', kind: 'potion', quantity: 2 },
  { name: 'Torch', kind: 'gear', quantity: 3, weight: 1 },
  { name: 'Lantern, hooded', kind: 'gear', quantity: 1, weight: 2 },
];
const SECRETS: ItemSecretEntry[] = [
  { id: 's1', kind: 'unidentified', visibleName: 'Odd Ring', rows: [{ inventoryIndex: 5, quantity: 1 }], trueName: 'Ring of Evasion, rare', notCounted: ['charges not counted'], trueRow: { name: 'Ring of Evasion', curse: { ...CURSE, revealOn: 'attune' } } },
  { id: 's2', kind: 'curse', visibleName: 'Club', rows: [{ inventoryIndex: 4, quantity: 1 }], curse: { ...CURSE, revealOn: 'dm' } },
  { id: 's3', kind: 'unidentified', visibleName: 'Old Cloak', rows: [], trueName: 'Cloak of Protection, uncommon', notCounted: [], trueRow: { name: 'Cloak of Protection' } },
];
const yes = async () => ({ ok: true, done: true, spent: true, left: 8 });
Object.assign(api, {
  listItemSecrets: async () => SECRETS, identifyItem: async () => ({ item: { name: 'Ring of Evasion' }, typedAttacks: [] }),
  forgetItemSecret: async () => {}, setItemCurse: async () => {}, removeItemCurse: async () => {}, revealItemCurse: async () => {}, liftItemCurse: async () => {},
});
const TABLE_SOCKET = { socket: { on: () => {}, off: () => {}, onItemSecretsChanged: () => {}, applyItem: yes, askAboutItem: yes, burningLeft: async () => ({ ok: true, left: { torch: 38, candle: 60, lamp: 360, lantern: 360 } }) }, status: 'connected' } as unknown as ContextType<typeof WebSocketContext>;
export const atTable = (userRole: 'GM' | 'PLAYER') => (tab: TabProps) => createElement(WebSocketContext.Provider, { value: TABLE_SOCKET },
  createElement(CampaignContext.Provider, { value: { campaign: { id: 'dev-table', automation: {}, characters: [] }, userRole } as unknown as ContextType<typeof CampaignContext> }, createElement(InventoryTab, tab)));
const ownerTab = atTable('PLAYER'), dmTab = atTable('GM');

const part: DevPart = {
  data: { inventory, attacks, currency },
  // Aldric has no campaign; the instance's library is what reads his links.
  content: { inventory: (tab: TabProps) => createElement(InstanceLibraryContext.Provider, { value: true }, createElement(InventoryTab, tab)) },
  cases: [{
    // The sketch's third frame: in a fight, Suggest asks before the Shield comes off (?only=conflict).
    id: 'conflict',
    title: 'An equip conflict in a fight',
    character: { id: 'c-conflict', name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: null, data: { ...aldric, inventory, currency } } as unknown as Character,
    props: {
      live: {
        ...DEV_LIVE,
        equipSlots: 'suggest',
        equipFoot: (changes: readonly EquipChange[]) => equipFootOf(EQUIP_RULE_DEFAULTS, changes, 0),
        pickEquipment: () => {},
      },
    },
  }, {
    // Both presses of a consumable that also has charges stand in its opened row (?only=charged).
    id: 'charged',
    title: 'A consumable with charges',
    character: { id: 'c-charged', name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: null, data: { ...aldric, currency, inventory: [{ ...inventory.find((item) => item.name === 'Potion of Healing')!, charges: { max: 2, used: 0, recharge: 'none' } }] } } as unknown as Character,
    props: { live: DEV_LIVE },
  }, {
    // In a campaign "Add item" opens the library's picker (?only=campaign).
    id: 'campaign',
    title: 'Adding from the library',
    character: { id: 'c-campaign', name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: 'dev-campaign', data: { ...aldric, inventory, currency } } as unknown as Character,
    props: { live: DEV_LIVE },
  }, {
    id: 'items-owner',
    title: 'The owner at a table',
    character: { id: 'c-items-owner', name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: 'dev-table', data: { ...aldric, inventory: tableItems, currency } } as unknown as Character,
    content: { inventory: ownerTab },
    props: { live: DEV_LIVE },
  }, {
    id: 'items-dm',
    title: 'The DM at a table',
    character: { id: 'c-items-dm', name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: 'dev-table', data: { ...aldric, inventory: tableItems, currency } } as unknown as Character,
    content: { inventory: dmTab },
    props: { live: DEV_LIVE },
  }, {
    id: 'pack',
    title: 'A full pack',
    character: { id: 'c-pack', name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: null, data: { ...aldric, inventory: pack, currency: { ...currency, gp: 98765, ep: 12 } } } as unknown as Character,
  }],
};

export default part;
