// Added for Mistwarden on 2026-12-15.
// ============================================
// The 5E sheet's Equipment block and inventory with sample data, for ui-check at the five widths: a dev-only route
// (/dev/equipment, App.tsx, never in a production build). The real parts over the real useSheetActions, the API answered
// here from memory, so every pick runs the sheet's own save. States by query:
//   /dev/equipment                 every sample, the Equipment slots rule at Suggest (the app's default)
//   /dev/equipment?mode=auto       the rule at Auto (also manual)
//   /dev/equipment?state=knight    one sample alone (the ids below)
//   /dev/equipment?sheet           the whole 5E sheet of one sample (?state=, the knight by default), in the viewer's padding
//   /dev/equipment?sheet&stack         the vital tiles' label with its symbol over the word where the sheet is 45 to 61 rem wide (round 14c-2 variant)
//   /dev/equipment?sheet&state=hd-two   the six vital tiles in a state of their own (TILE_SAMPLES below), never in the plain gallery;
//                                  &reader gives the same sheet read-only
//   /dev/equipment?fight           the knight in a fight on its own turn with a free weapon change left (the menu foot, the toasts);
//                                  ?fight=used none left, ?fight=off off its turn. A table's server is played here by equipCost.
// Item names are SRD 5.1 or invented.
// ============================================

import { useMemo, useState } from 'react';
import api from '@/services/api';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import type { ItemSummary, ItemTemplate } from '@/types/items';
import type { SpellSummary, SpellTemplate } from '@/types/spells';
import type { EffectApplyRequest, EffectView } from '@/types/effects';
import type { socketClient } from '@/services/socket';
import Button from '@/components/ui/Button';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { equipCost, equipRulesOf } from '@/utils/rules/equipCosts';
import { useSheetActions } from '@/components/character/useSheetActions';
import { EquipmentPlaces } from '@/components/character-sheets/fifth-edition/components/EquipmentPlaces';
import { InventoryList } from '@/components/character-sheets/fifth-edition/components/InventoryList';
import { FifthEditionCharacterView } from '@/components/character-sheets/fifth-edition/FifthEditionCharacterView';
import { SHEET_COLUMN, sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import { libraryRowData } from '@/utils/libraryRows';
import { armorOf, srdFeatureBlocks } from '@/utils/rules/fifthEdition';

const CAMPAIGN = 'dev-campaign';
const STATE = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const MODE = STATE.get('mode') ?? 'suggest';
/** `?fight`: free (own turn, a free weapon change left), used (own turn, none left) or off (not its turn). */
const FIGHT = STATE.has('fight') ? (STATE.get('fight') === 'used' || STATE.get('fight') === 'off' ? STATE.get('fight')! : 'free') : null;

const item = (id: string, name: string, over: Partial<ItemSummary>): ItemSummary => ({
  ...EMPTY_STRUCTURE, id, name, source: 'srd', gameSystem: null, campaignId: null, kind: 'gear', subtype: null, rarity: null, requiresAttunement: false,
  attunementNote: null, costCp: null, weightLb: null, damage: null, properties: [], armorClass: null, strengthReq: null, bonus: null,
  stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '2026-12-14T00:00:00.000Z', ...over,
});
const weapon = (id: string, name: string, damage: string, costCp: number, properties: string[] = [], over: Partial<ItemSummary> = {}) =>
  item(id, name, { kind: 'weapon', subtype: 'Martial melee weapons', damage, properties, costCp, ...over });

const ITEMS: ItemSummary[] = [
  weapon('long', 'Longsword', '1d8 slashing', 1500, ['Versatile (1d10)'], { weightLb: 3 }),
  weapon('great', 'Greatsword', '2d6 slashing', 5000, ['Heavy', 'Two-handed'], { weightLb: 6 }),
  weapon('flame', 'Flame Tongue', '1d6 piercing', 450_000, ['Finesse', 'Light'], { requiresAttunement: true, weightLb: 3 }),
  weapon('long1', 'Longsword +1', '1d8 slashing', 100_000, ['Versatile (1d10)'], { rarity: 'uncommon', bonus: 1, weightLb: 3 }),
  weapon('bow', 'Shortbow', '1d6 piercing', 2500, ['Ammunition (range 80/320)', 'Two-handed'], { subtype: 'Simple ranged weapons', weightLb: 2 }),
  weapon('dagger', 'Dagger', '1d4 piercing', 200, ['Finesse', 'Light', 'Thrown (range 20/60)'], { subtype: 'Simple melee weapons', weightLb: 1 }),
  item('plate', 'Plate Armor', { kind: 'armor', subtype: 'Heavy armor', armorClass: '18', costCp: 150_000, weightLb: 65 }),
  item('chain', 'Chain Mail', { kind: 'armor', subtype: 'Heavy armor', armorClass: '16', costCp: 7500, weightLb: 55 }),
  item('half', 'Adamantine Half Plate of Necrotic Resistance', { kind: 'armor', subtype: 'Medium armor', armorClass: '15 + Dex modifier (max 2)', rarity: 'rare', requiresAttunement: true, costCp: 1_250_000, weightLb: 40 }),
  item('shield', 'Shield', { kind: 'shield', armorClass: '+2', costCp: 1000, weightLb: 6 }),
  item('ring', 'Ring of Protection', { kind: 'ring', requiresAttunement: true, costCp: 350_000, weightLb: 0 }),
  item('cloak', 'Cloak of Protection', { kind: 'wondrous', requiresAttunement: true, costCp: 40_000, weightLb: 1 }),
  item('boots', 'Boots of Elvenkind', { kind: 'wondrous', costCp: 25_000, weightLb: 1 }),
  item('wand', 'Wand of Magic Missiles', { kind: 'wand', rarity: 'uncommon', costCp: 500_000, weightLb: 1 }),
  item('arrows', 'Arrows', { kind: 'gear', costCp: 5, weightLb: 0.05 }),
  item('torch', 'Torch', { kind: 'gear', costCp: 1, weightLb: 1 }),
];

/** A row as the library gives it: its own copy of the kind, the dice and the armor, and the link. */
const row = (id: string, over: Partial<FifthEditionInventoryItem> = {}): FifthEditionInventoryItem => {
  const lib = ITEMS.find((i) => i.id === id)!;
  const armor = armorOf(lib);
  return {
    name: lib.name, quantity: 1, ...(lib.weightLb != null && { weight: lib.weightLb }), ...libraryRowData(lib), ...(armor && { armor }), value: (lib.costCp ?? 0) / 100, requiresAttunement: lib.requiresAttunement,
    rarity: (lib.rarity ?? undefined) as FifthEditionInventoryItem['rarity'], libraryItemId: id, libraryAppliedId: id, librarySyncedAt: lib.updatedAt, ...over,
  };
};
const on = { equipped: true };
const both = { equipped: true, attuned: true };
const PACK = [{ name: 'Old signet ring', quantity: 1, value: 5 }, row('arrows', { quantity: 120 }), row('torch', { quantity: 10 })];

const KNIGHT = [row('long'), row('great'), row('flame', { ...both, hand: 'main' }), row('dagger', { quantity: 2 }), row('plate', on), row('shield', { ...on, hand: 'off' }), row('ring', both), row('cloak'), row('boots', on), ...PACK];
const SPARE = [row('great'), row('dagger', { quantity: 2 }), row('plate'), row('ring')];

/** The rows of ?state=items: what an item does beyond Use. */
const USABLES: FifthEditionInventoryItem[] = [
  { name: 'Spell Scroll (Fireball)', quantity: 1 },
  { name: 'Staff of Fire', equipped: true, attuned: true, requiresAttunement: true, charges: { max: 10, used: 8, recharge: 'dawn', rechargeRoll: '1d6+4' } },
  { name: 'Wand of Fireballs', charges: { max: 7, used: 2, recharge: 'dawn', rechargeRoll: '1d6+1' }, useRoll: '8d6', useRollPerCharge: '1d6' },
  { name: 'Arrows', quantity: 13, ammoSpent: 7 },
  { name: 'Sling bullets', quantity: 0 },
  { name: 'Potion of Healing', quantity: 2 },
];

interface Sample { id: string; caption: string; inventory: FifthEditionInventoryItem[]; armor?: string; weapons?: string; reader?: boolean; offline?: boolean; pack?: boolean; data?: Record<string, unknown>; effects?: EffectView[] }
const SAMPLES: Sample[] = [
  { id: 'knight', caption: 'Sword and shield', inventory: KNIGHT, pack: true },
  { id: 'two-handed', caption: 'A longsword in both hands, else empty', inventory: [row('long', { ...on, hands: 2, hand: 'main' }), row('shield'), ...SPARE] },
  { id: 'unproficient', caption: 'Armor without proficiency', inventory: KNIGHT, armor: 'Light armor, shields' },
  { id: 'three-hands', caption: 'Three hands in use', inventory: [row('long', { ...on, hands: 2, hand: 'main' }), row('shield', { ...on, hand: 'off' }), ...SPARE] },
  { id: 'warnings', caption: 'Three hands in use, and a martial weapon without proficiency', weapons: 'Simple weapons', inventory: [row('long', { ...on, hands: 2, hand: 'main' }), row('shield', { ...on, hand: 'off' }), ...SPARE] },
  { id: 'grip', caption: 'A longsword in both hands, and two more held past them', inventory: [row('long', { ...on, hands: 2 }), { name: 'Club', equipped: true }, { name: 'Handaxe', equipped: true }, row('shield')] },
  { id: 'old', caption: 'An older sheet: two armors, three held items, a fourth attunement, a ring attuned and not worn', inventory: [row('plate', on), row('chain', on), row('long', on), row('shield', on), row('dagger', on), row('flame', { attuned: true }), row('ring', { attuned: true }), row('cloak', both), row('wand', { ...both, requiresAttunement: true }), row('boots')] },
  { id: 'limit', caption: 'Four attuned, one past the limit of three (a wand among them)', inventory: [row('ring', both), row('cloak', both), row('wand', { ...both, requiresAttunement: true }), row('flame', { ...both, hand: 'main' })] },
  { id: 'each', caption: 'Two daggers, one in each hand', inventory: [row('dagger', { ...on, quantity: 2, hand: 'each' }), row('long'), row('cloak', on)] },
  { id: 'reader', caption: 'Read-only', inventory: KNIGHT, reader: true, pack: true },
  { id: 'empty', caption: 'An empty sheet', inventory: [] },
  { id: 'long-name', caption: 'A long name', inventory: [row('half', both), row('flame', { ...both, hand: 'main' }), row('shield'), row('plate')] },
  { id: 'typed', caption: 'No campaign, typed by hand', offline: true, pack: true, inventory: [{ name: 'Longsword', equipped: true, value: 15 }, { name: 'Shield', equipped: true }, { name: 'Chain Mail', equipped: true }, { name: 'Amulet of Health', requiresAttunement: true, attuned: true, equipped: true }, { name: 'Old signet ring', equippable: true, equipped: true, value: 5 }, { name: 'Rope', quantity: 1 }] },
];

/** An effect in force on one sample, for the numbers the tiles show. */
const effectOn = (id: string, name: string, modifiers: unknown[]): EffectView => ({
  id: `fx-${id}`, targetCharacterId: id, remainingRounds: 10, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name, source: { kind: 'spell', name }, modifiers, duration: { rounds: 10 } },
} as unknown as EffectView);
const pool = (cls: string, die: string, maximum: number, remaining: number) => ({ class: cls, die, maximum, remaining });
/** The library rows of the attacks-cast paladin's spells (their texts in short, own words), and the sheet rows linked to them. */
const SPELLS = [
  { id: 'favor', name: 'Divine Favor', level: 1, school: 'Evocation', classes: ['Paladin'], castingTime: '1 bonus action', range: 'Self', duration: 'Concentration, up to 1 minute', concentration: true },
  { id: 'mark', name: "Hunter's Mark", level: 1, school: 'Divination', classes: ['Ranger'], castingTime: '1 bonus action', range: '90 feet', duration: 'Concentration, up to 1 hour', concentration: true },
].map((spell) => ({ ...spell, updatedAt: '2026-12-01T00:00:00.000Z' })) as unknown as SpellSummary[];
/** What the scroll and the staff of ?state=items cast. */
const ITEM_SPELLS = [
  { id: 'fireball', name: 'Fireball', level: 3, school: 'Evocation', damage: '8d6 fire', saveAbility: 'dexterity', higherLevel: '1d6' },
  { id: 'hands', name: 'Burning Hands', level: 1, school: 'Evocation', damage: '3d6 fire', saveAbility: 'dexterity', higherLevel: '1d6' },
].map((spell) => ({ ...spell, updatedAt: '2026-12-01T00:00:00.000Z' })) as unknown as SpellSummary[];
const linkedRow = ({ id, name, level, concentration }: SpellSummary) => ({ name, level, concentration, prepared: true, librarySpellId: id, libraryAppliedId: id, librarySyncedAt: '2026-12-02T00:00:00.000Z' });
/** The six vital tiles in the states a sheet can reach; reached by ?state= only. */
const TILE_SAMPLES: Sample[] = [
  { id: 'items', caption: 'A scroll, a staff, a wand and ammunition: open their rows (the table answers from here)', pack: true, inventory: USABLES, data: { spellcasting: { ability: 'Intelligence', slots: {}, spells: [] } } },
  { id: 'items-offline', caption: 'The same without a campaign', pack: true, offline: true, inventory: USABLES },
  { id: 'caster', caption: 'A wizard: the Spells tab of the sheet (the section heads)', inventory: KNIGHT, data: { class: 'Wizard', level: 5, classes: [{ name: 'Wizard', level: 5 }], spellcasting: {
    ability: 'Intelligence', slots: { 1: { total: 4, expended: 1 }, 2: { total: 3, expended: 0 }, 3: { total: 2, expended: 1 } },
    spells: [{ name: 'Fire Bolt', level: 0, prepared: true }, { name: 'Magic Missile', level: 1, prepared: true }, { name: 'Hold Person', level: 2, prepared: true }, { name: 'Fireball', level: 3, prepared: true }] } } },
  { id: 'caster14', caption: 'A 10th-level wizard with 14 of 14 prepared: the Spellcasting head at its widest (360 px)', inventory: KNIGHT, data: { class: 'Wizard', level: 10, classes: [{ name: 'Wizard', level: 10 }], proficiencyBonus: 4, hp: { maximum: 62, current: 62, temporary: 0 }, hitDice: [pool('Wizard', 'd6', 10, 10)],
    savingThrows: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((key) => [key, { proficient: key === 'intelligence' || key === 'wisdom' }])), stats: Object.fromEntries([['strength', 10], ['dexterity', 14], ['constitution', 14], ['intelligence', 18], ['wisdom', 12], ['charisma', 10]].map(([key, n]) => [key, { score: n, modifier: Math.floor(+n / 2) - 5 }])), spellcasting: {
    ability: 'Intelligence', slots: { 1: { total: 4, expended: 1 }, 2: { total: 3, expended: 0 }, 3: { total: 3, expended: 1 }, 4: { total: 3, expended: 0 }, 5: { total: 2, expended: 0 } },
    spells: [{ name: 'Fire Bolt', level: 0, prepared: true }, ...['Magic Missile', 'Shield', 'Mage Armor', 'Sleep', 'Detect Magic', 'Misty Step', 'Invisibility', 'Web', 'Fireball', 'Counterspell', 'Fly', 'Dimension Door', 'Cone of Cold']
      .map((name, i) => ({ name, level: i < 5 ? 1 : i < 7 ? 2 : i < 10 ? 3 : i < 12 ? 4 : 5, prepared: true })), { name: 'Wall of Force', level: 5, prepared: true }] } } },
  // The attack rows of the calculation look (/dev/equipment?sheet&state=attacks): Bless and Divine Favor running, Hunter's Mark with no mark picked, a +1 weapon the rogue is not proficient with, a finesse and a ranged weapon.
  { id: 'attacks', caption: 'A 5th-level rogue: Bless and Divine Favor running, a +1 martial weapon without proficiency, a finesse weapon, a bow', weapons: 'Simple weapons',
    inventory: [row('long1', on), row('dagger', { ...on, quantity: 1 }), row('bow', on), row('plate'), ...PACK],
    data: { class: 'Rogue', level: 5, classes: [{ name: 'Rogue', level: 5 }], featuresAndTraits: [{ name: 'Sneak Attack', description: '', ...srdFeatureBlocks('Sneak Attack') }] },
    effects: [
      ...[effectOn('attacks', 'Bless', [{ kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 4 } }, { kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }]),
      effectOn('attacks', 'Divine Favor', [{ kind: 'rider', rider: { dice: { count: 1, sides: 4 }, type: 'radiant' } }]),
      effectOn('attacks', "Hunter's Mark", [{ kind: 'rider', rider: { dice: { count: 1, sides: 6 }, onlyMarked: true } }]),
    ].map((e, i) => ({ ...e, id: `fx-attacks-${i}` }))] },
  // /dev/equipment?sheet&state=attacks-cast: a paladin whose Divine Favor and Hunter's Mark are prepared and not running (their rows in "Can be added" have Cast). A cast works,
  // on a table played here (castSocket).
  { id: 'attacks-cast', caption: 'A 5th-level paladin: Divine Favor and Hunter\'s Mark prepared, none running', weapons: 'Simple weapons, martial weapons',
    inventory: [row('long1', on), row('dagger', { ...on, quantity: 1 }), row('plate'), ...PACK],
    data: { class: 'Paladin', level: 5, classes: [{ name: 'Paladin', level: 5 }], featuresAndTraits: [{ name: 'Divine Smite', description: '', ...srdFeatureBlocks('Divine Smite') }],
      spellcasting: { ability: 'Charisma', slots: { 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 0 } }, spells: SPELLS.map(linkedRow) } } },
  // /dev/equipment?sheet&state=pools: the features with a pool or a die to give, on a table with a party (poolSocket).
  { id: 'pools', caption: 'Ki, Lay on Hands, sorcery points and Bardic Inspiration', inventory: KNIGHT, data: { class: 'Monk', level: 18,
    classes: [{ name: 'Monk', level: 5 }, { name: 'Paladin', level: 5 }, { name: 'Sorcerer', level: 5 }, { name: 'Bard', level: 3 }],
    spellcasting: { ability: 'Charisma', slots: { 1: { total: 4, expended: 1 }, 2: { total: 3, expended: 0 }, 3: { total: 3, expended: 3 } }, spells: [] },
    featuresAndTraits: [
      { name: 'Ki', description: 'Points that fuel your monk features.', origin: { kind: 'class', owner: 'Monk', level: 2 }, uses: { max: 5, used: 0, recharge: 'short' }, pool: { max: { class: 'monk', fromLevel: 2 }, used: 2, recharge: 'short' } },
      { name: 'Lay on Hands', description: 'A pool of healing power.', origin: { kind: 'class', owner: 'Paladin', level: 1 }, pool: { max: { class: 'paladin', times: 5 }, used: 7, recharge: 'long' } },
      { name: 'Font of Magic', description: 'Sorcery points that become spell slots and back.', origin: { kind: 'class', owner: 'Sorcerer', level: 2 }, pool: { max: { class: 'sorcerer', fromLevel: 2 }, used: 2, recharge: 'long' } },
      { name: 'Bardic Inspiration', description: 'A die for an ally.', origin: { kind: 'class', owner: 'Bard', level: 1 }, uses: { max: 3, used: 1, recharge: 'long' }, grant: { die: 6 } },
    ] } },
  { id: 'conditioned', caption: 'Two conditions and exhaustion level 2 (Proficiencies & senses)', inventory: KNIGHT, data: { conditions: ['Poisoned', 'Prone'], exhaustionLevel: 2, speedMode: 'computed', baseSpeed: 30 } },
  { id: 'features', caption: 'Features in three origins (the section heads of the sheet)', inventory: KNIGHT, data: { featuresAndTraits: [
    { name: 'Second Wind', description: 'A bonus action to regain hit points.', origin: { kind: 'class', owner: 'Fighter', level: 1 } },
    { name: 'Action Surge', description: 'One extra action on your turn.', origin: { kind: 'class', owner: 'Fighter', level: 2 } },
    { name: 'Ability Score Increase', description: 'Each ability score goes up by 1.', origin: { kind: 'species', owner: 'Human' } },
    { name: 'Alert', description: 'Always on the lookout for danger.', origin: { kind: 'feat', owner: 'Alert' } },
  ] } },
  { id: 'multiclass', caption: 'Two classes: the head\'s parts and every kind of group in Features', inventory: KNIGHT, data: { background: 'Acolyte', classes: [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 2 }], featuresAndTraits: [
    { name: 'Second Wind', description: 'A bonus action to regain hit points.', origin: { kind: 'class', owner: 'Fighter', level: 1 } },
    { name: 'Arcane Recovery', description: 'Get back some spell slots on a short rest.', origin: { kind: 'class', owner: 'Wizard', level: 1 } },
    { name: 'Ability Score Increase', description: 'Each ability score goes up by 1.', origin: { kind: 'species', owner: 'Human' } },
    { name: 'Shelter of the Faithful', description: 'Your temple gives you shelter.', origin: { kind: 'background', owner: 'Acolyte' } },
    { name: 'Alert', description: 'Always on the lookout for danger.', origin: { kind: 'feat', owner: 'Alert' } },
  ] } },
  { id: 'hd-full', caption: 'Hit Dice full', inventory: KNIGHT, data: { hitDice: [pool('Fighter', 'd10', 5, 5)] } },
  { id: 'hd-empty', caption: 'Hit Dice spent', inventory: KNIGHT, data: { hitDice: [pool('Fighter', 'd10', 5, 0)] } },
  { id: 'hd-two', caption: 'Two Hit Die pools', inventory: KNIGHT, data: { classes: [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 2 }], hitDice: [pool('Fighter', 'd10', 3, 2), pool('Wizard', 'd6', 2, 1)] } },
  { id: 'hd-three', caption: 'Three Hit Die pools of three different dice', inventory: KNIGHT, data: { hitDice: [pool('Fighter', 'd10', 8, 8), pool('Wizard', 'd6', 6, 6), pool('Cleric', 'd8', 6, 6)] } },
  { id: 'hd-20', caption: 'One pool at its most: 20 of 20', inventory: KNIGHT, data: { level: 20, hitDice: [pool('Fighter', 'd10', 20, 20)] } },
  { id: 'hd-10', caption: 'One pool of ten', inventory: KNIGHT, data: { hitDice: [pool('Fighter', 'd10', 10, 10)] } },
  { id: 'hd-two-big', caption: 'Two pools, a two-figure total', inventory: KNIGHT, data: { hitDice: [pool('Fighter', 'd10', 8, 8), pool('Wizard', 'd6', 6, 6)] } },
  { id: 'hd-three-note', caption: 'Three pools with a fact line in the row (advantage on initiative)', inventory: KNIGHT, data: { initiativeAdvantage: true, hitDice: [pool('Fighter', 'd10', 8, 8), pool('Wizard', 'd6', 6, 6), pool('Cleric', 'd8', 6, 6)] } },
  { id: 'hd-none', caption: 'No Hit Dice at all', inventory: KNIGHT, data: { hitDice: [] } },
  { id: 'ac-manual', caption: 'Armor Class typed by hand, differing from the worked-out one', inventory: KNIGHT, data: { acMode: 'manual', armorClass: 15 } },
  { id: 'ac-missing', caption: 'Armor in use without armor data', inventory: [{ name: 'Mithral Armor', equipped: true, notes: 'AC 16, Heavy Armor' }], data: { acMode: 'computed', armorClass: 12 } },
  { id: 'speed-fly', caption: 'A flying speed from an effect', inventory: KNIGHT, data: { speedMode: 'computed', baseSpeed: 30 }, effects: [effectOn('speed-fly', 'Fly', [{ kind: 'set', target: 'speed.fly', value: 60 }])] },
  { id: 'speed-haste', caption: 'Speed doubled by an effect', inventory: KNIGHT, data: { speedMode: 'computed', baseSpeed: 30 }, effects: [effectOn('speed-haste', 'Haste', [{ kind: 'bonus', target: 'speed.walk', amount: 30 }, { kind: 'bonus', target: 'ac', amount: 2 }])] },
  { id: 'speed-two-extra', caption: 'Two other speeds from effects (a long fact line)', inventory: KNIGHT, data: { speedMode: 'computed', baseSpeed: 30 }, effects: [effectOn('speed-two-extra', 'Fly and swim', [{ kind: 'set', target: 'speed.fly', value: 60 }, { kind: 'set', target: 'speed.swim', value: 30 }])] },
  { id: 'speed-wide-flag', caption: 'Speed typed by hand, three figures, with its flag', inventory: KNIGHT, data: { speedMode: 'manual', speed: 120, baseSpeed: 30 } },
  { id: 'init-cancelled', caption: 'Advantage on initiative cancelled by exhaustion', inventory: KNIGHT, data: { initiativeAdvantage: true, exhaustionLevel: 1 } },
  { id: 'hp-big', caption: 'Three-figure hit points with temporary ones', inventory: KNIGHT, data: { hp: { maximum: 312, current: 298, temporary: 15 } } },
  { id: 'hp-max', caption: 'The widest hit points: 999 / 999 and 99 temporary', inventory: KNIGHT, data: { hp: { maximum: 999, current: 999, temporary: 99 } } },
  { id: 'hp-temp', caption: 'Hit points with temporary ones', inventory: KNIGHT, data: { hp: { maximum: 44, current: 38, temporary: 5 } } },
  { id: 'exhausted', caption: 'Exhaustion level 4 halves the maximum', inventory: KNIGHT, data: { exhaustionLevel: 4, hp: { maximum: 44, current: 20, temporary: 0 } } },
];

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const characterOf = (sample: Sample): Character => ({
  id: sample.id, name: 'Brann', userId: 'u1', gameSystem: 'FIFTH_EDITION', campaignId: sample.offline ? null : CAMPAIGN, updatedAt: '1',
  data: {
    characterName: 'Brann', class: 'Fighter', level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'computed', speed: 30, hp: { maximum: 44, current: 44, temporary: 0 },
    stats: { strength: score(16), dexterity: score(14), constitution: score(14), intelligence: score(10), wisdom: score(12), charisma: score(10) },
    proficiencies: { armor: sample.armor ?? 'All armor, shields', weapons: sample.weapons ?? 'Simple weapons, martial weapons', tools: '', languages: 'Common' },
    // All eighteen skills, two proficient, one with expertise; two saves proficient; one Hit Die pool (the sheet's tiles and lists at full length).
    skills: Object.fromEntries(['acrobatics', 'animalHandling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleightOfHand', 'stealth', 'survival']
      .map((key) => [key, { proficient: ['athletics', 'perception', 'intimidation'].includes(key), expertise: key === 'perception' }])),
    savingThrows: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((key) => [key, { proficient: key === 'strength' || key === 'constitution' }])),
    hitDice: [{ class: 'Fighter', die: 'd10', maximum: 5, remaining: 4 }],
    currency: { pp: 0, gp: 35, ep: 0, sp: 12, cp: 4 }, inventory: sample.inventory, ...sample.data,
  } as unknown as FifthEditionCharacterData,
}) as unknown as Character;

const STORED = new Map([...SAMPLES, ...TILE_SAMPLES].map((sample) => [sample.id, characterOf(sample)]));
// Dev only: the API answered from the sample data, so the page needs no server or sign-in.
Object.assign(api, {
  listCampaignItems: async () => ITEMS,
  listCampaignSpells: async () => [...SPELLS, ...ITEM_SPELLS],
  getCampaignSpell: async (_campaign: string | null, id: string): Promise<SpellTemplate> => ({ ...SPELLS.find((s) => s.id === id)!, description: 'A sample text.' } as SpellTemplate),
  getCampaignItem: async (_campaign: string | null, id: string): Promise<ItemTemplate> => ({ ...ITEMS.find((i) => i.id === id)!, description: null } as ItemTemplate),
  getCharacter: async (id: string) => ({ character: STORED.get(id)! }),
  updateCharacter: async (id: string, { data }: { data: Character['data'] }) => {
    const character = { ...STORED.get(id)!, data, updatedAt: String(Number(STORED.get(id)!.updatedAt) + 1) } as Character;
    STORED.set(id, character);
    return { character };
  },
  listCampaignCharacterOptions: async () => ({ species: [], backgrounds: [], feats: [] }),
  getCampaignCharacters: async () => ({ roster: [{ userId: 'u2', userName: 'Ida', role: 'PLAYER' as const, characters: ['Maren', 'Tobin', 'Ysolde'].map((name) => ({ id: name, name, tokenImageUrl: null, gameSystem: 'FIFTH_EDITION', userId: 'u2', hp: null, ...(name === 'Tobin' && { inspirationDie: { die: 8, from: 'Ysolde' } }) })) }] }),
  listCampaignClasses: async () => ({ classes: [], subclasses: [] }),
});

useGameStore.setState({ effects: TILE_SAMPLES.flatMap((sample) => sample.effects ?? []) });

const combatOf = (changes: number, onTurn: boolean) => ({
  active: true, round: 2, currentTokenId: onTurn ? 'token-knight' : 'token-goblin',
  combatants: [
    { tokenId: 'token-knight', mapId: 'map', name: 'Brann', imageUrl: '', initiative: 14, hp: null, type: 'player' as const, disposition: null, characterId: 'knight',
      economy: { action: false, bonus: false, reaction: false, movementFt: 0, ...(changes && { weaponChanges: changes }) } },
    { tokenId: 'token-goblin', mapId: 'map', name: 'Goblin', imageUrl: '', initiative: 9, hp: null, type: 'npc' as const, disposition: 'hostile' as const, characterId: null },
  ],
});
if (FIGHT) useGameStore.getState().setCombatState(combatOf(FIGHT === 'used' ? 1 : 0, FIGHT !== 'off'));

/** The table's server for this page: the cost from the campaign's rules (utils/rules/equipCosts), a free change counted on the creature's own turn, nothing marked off it. */
const fightSocket = {
  on: () => {}, off: () => {}, emitDeathSaveProposalsRequest: () => {},
  equipChange: async ({ change }: { tokenId: string; change: 'weapon' | 'shield' | 'worn' | 'armor' }) => {
    const { combat } = useGameStore.getState();
    const mine = combat.combatants[0];
    const ownTurn = combat.currentTokenId === mine.tokenId;
    const { cost, warning } = equipCost(equipRulesOf(undefined), change, ownTurn ? mine.economy?.weaponChanges ?? 0 : 0);
    if (ownTurn && cost === 'free') useGameStore.getState().setCombatState(combatOf((mine.economy?.weaponChanges ?? 0) + 1, true));
    const said = [!ownTurn && cost !== 'none' && "It is not this creature's turn, so nothing is marked", warning].filter(Boolean).join(' ');
    return { ok: true as const, economy: { action: false, bonus: false, reaction: false, movementFt: 0 }, cost, spent: ownTurn && (cost === 'action' || cost === 'bonus'), ...(said && { warning: said }) };
  },
} as unknown as typeof socketClient;

/** The table for ?state=attacks-cast: a cast puts its effect in force and ends the concentration held before; Mark marks. */
const castSocket = {
  on: () => {}, off: () => {}, emitDeathSaveProposalsRequest: () => {},
  emitEffectApply: async ({ targets, sourceCharacterId, effect }: EffectApplyRequest) => {
    const { effects } = useGameStore.getState();
    const id = `fx-cast-${effect.name}`;
    const view = { id, targetCharacterId: (targets[0] as { characterId: string }).characterId, sourceCharacterId, remainingRounds: effect.duration && 'rounds' in effect.duration ? effect.duration.rounds : null, pending: false, concentration: !!effect.concentration, canEnd: true, canAccept: false, effect } as EffectView;
    useGameStore.setState({ effects: [...effects.filter((e) => e.id !== id && !(effect.concentration && e.concentration)), view] });
    return { ok: true as const, applied: [id], pending: [] };
  },
  emitEffectMark: async (id: string, target: { tokenId?: string }) => {
    useGameStore.setState({ effects: useGameStore.getState().effects.map((e) => (e.id === id ? { ...e, effect: { ...e.effect, markTargetId: target.tokenId } } : e)) });
    return { ok: true as const, markTargetId: target.tokenId };
  },
  emitEffectEnd: (id: string) => useGameStore.setState({ effects: useGameStore.getState().effects.filter((e) => e.id !== id) }),
} as unknown as typeof socketClient;
if (STATE.get('state') === 'attacks-cast') {
  useGameStore.setState({ tokens: { goblin: { id: 'goblin', name: 'Goblin', type: 'npc', disposition: 'hostile', imageUrl: '' } } as never });
}

/** The table for ?state=items: each item event answers as the server does for these rows (`&read=fail|refused`: the scroll's other answers). */
const itemSocket = {
  on: () => {}, off: () => {}, emitDeathSaveProposalsRequest: () => {},
  readScroll: async () => (STATE.get('read') === 'refused' ? { ok: true as const, outcome: 'unintelligible' as const, spell: 'Fireball', level: 3, usedUp: false }
    : { ok: true as const, outcome: STATE.get('read') === 'fail' ? 'failed' as const : 'cast' as const, saveDc: 15, attackBonus: 7, spell: 'Fireball', level: 3, usedUp: true, check: { total: STATE.get('read') === 'fail' ? 9 : 16, dc: 13 } }),
  castFromItem: async () => ({ ok: true as const, spell: 'Burning Hands', level: 1, charges: 1, from: 'wielder' as const, saveDc: 13, attackBonus: 5, spent: true, left: 1, lastChargeD20: false }),
  recoverAmmo: async () => ({ ok: true as const, recovered: [{ index: 3, name: 'Arrows', count: 3 }] }),
} as unknown as typeof socketClient;

/** The table for ?state=pools: a die given is taken. */
const poolSocket = {
  on: () => {}, off: () => {}, emitDeathSaveProposalsRequest: () => {},
  grantDie: async () => ({ ok: true as const, die: { die: 6, from: 'Brann', featureName: 'Bardic Inspiration' } }),
} as unknown as typeof socketClient;

/** The harness's own control under the sheet: selects the goblin on the map, or nothing. */
function SelectGoblin() {
  const selected = useGameStore((s) => s.selectedTokenId === 'goblin');
  return <Button variant="soft" className="m-6" data-select-goblin onClick={() => useGameStore.setState({ selectedTokenId: selected ? null : 'goblin' })}>{selected ? 'Deselect the goblin' : 'Select the goblin'}</Button>;
}

function Sheet({ sample, whole }: { sample: Sample; whole?: boolean }) {
  const [character, setCharacter] = useState(() => STORED.get(sample.id)!);
  const reader = sample.reader || STATE.has('reader');
  const campaign = useMemo(() => (sample.offline ? null : { id: CAMPAIGN, automation: { equipSlots: MODE } }) as never, [sample.offline]);
  const { sheetProps, dialogs } = useSheetActions({ character, setCharacter, campaign, canEdit: !reader, isGm: false, onRoll: sample.id === 'items' ? () => {} : undefined, socket: sample.id === 'items' ? itemSocket : sample.id === 'pools' ? poolSocket : sample.id === 'attacks-cast' ? castSocket : FIGHT && !sample.offline ? fightSocket : null });
  // The table rolls nothing here; a sheet with a roll handler shows its rollable tiles as the play view does.
  if (whole) return <><FifthEditionCharacterView character={character} onRoll={reader ? undefined : () => {}} stackLabels={STATE.has('stack')} {...sheetProps} />{dialogs}</>;
  const data = character.data as FifthEditionCharacterData;
  const props = { inventory: data.inventory, campaignId: character.campaignId ?? null, proficiencies: data.proficiencies as unknown as { armor: string; weapons: string }, live: sheetProps.live };
  return (
    <div data-sheet-root className={`${SHEET_COLUMN} lining-nums`} style={sheetAccentVariables(undefined)}>
      <EquipmentPlaces {...props} />
      {sample.pack && <InventoryList {...props} currency={data.currency} showWeight={false} strengthScore={16} />}
      {dialogs}
    </div>
  );
}

export default function EquipmentSheet() {
  const chosen = [...SAMPLES, ...TILE_SAMPLES].filter((sample) => (STATE.has('state') ? sample.id === STATE.get('state') : !TILE_SAMPLES.includes(sample) && (!FIGHT || sample.id === 'knight')));
  if (STATE.has('sheet')) {
    const sheet = <main className="min-h-page bg-canvas p-3 text-ink sm:p-6"><Sheet sample={chosen[0]} whole /></main>;
    return chosen[0].id === 'attacks-cast' ? <WebSocketContext.Provider value={{ socket: castSocket } as never}>{sheet}<SelectGoblin /></WebSocketContext.Provider> : sheet;
  }
  return (
    <main className="min-h-page bg-canvas p-6 text-ink">
      <div className="mx-auto grid max-w-[60rem] gap-6 md:grid-cols-2 md:items-start">
        {chosen.map((sample) => (
          <section key={sample.id} data-sample={sample.id} className="flex min-w-0 flex-col gap-6">
            <p className="text-sm text-ink-muted">{sample.caption}</p>
            <Sheet sample={sample} />
          </section>
        ))}
      </div>
    </main>
  );
}
