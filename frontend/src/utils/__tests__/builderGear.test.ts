// Added for Mistwarden on 2026-12-26.
/**
 * A new character's gear (smoke test 5, N2): a line that names a kind of weapon takes the player's pick from the
 * library, and the sheet starts with its armor worn and its shield and first weapon held. The equipment lines are
 * SRD 5.1's.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { ItemSummary } from '@/types/items';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import { gearRows, weaponsFor } from '../startingGear';
import { buildCharacter, emptyBuilderState, weaponPickKey, weaponSlots, type BuilderItem, type BuilderState } from '../characterBuilder';
import { fifthEditionArmorClass } from '../rules/fifthEdition';
import { deriveAttacks } from '../rules/effects/attacks';
import { sheetModifiers } from '../rules/effects/evaluate';
import { libraryRowData } from '../libraryRows';
import type { LibraryClass } from '../levelUp';

const item = (name: string, subtype: string, damage: string, properties: string[] = [], more: Partial<ItemSummary> = {}): ItemSummary => ({
  ...EMPTY_STRUCTURE, id: name, name, source: 'custom:srd', gameSystem: null, campaignId: null, kind: 'weapon', subtype, rarity: null,
  requiresAttunement: false, attunementNote: null, costCp: 1, weightLb: 1, damage, properties, armorClass: null, strengthReq: null,
  bonus: null, stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '1', ...more,
});
const LIBRARY = [
  item('Longsword', 'martial melee', '1d8 slashing', ['Versatile (1d10)']),
  item('Longbow', 'martial ranged', '1d8 piercing', ['Ammunition (range 150/600)', 'Two-handed', 'Heavy']),
  item('Greatsword', 'martial melee', '2d6 slashing', ['Two-handed', 'Heavy']),
  item('Mace', 'simple melee', '1d6 bludgeoning'),
  item('Shortbow', 'simple ranged', '1d6 piercing', ['Ammunition (range 80/320)', 'Two-handed']),
  item('Flame Tongue', 'martial melee', '1d8 slashing', [], { rarity: 'rare' }),
];
const names = (kind: Parameters<typeof weaponsFor>[1]) => weaponsFor(LIBRARY, kind).map((i) => i.name);

describe('a line that names a kind of weapon', () => {
  it.each([
    ['Any simple weapon', { category: 'simple', count: 1 }],
    ['Martial weapon', { category: 'martial', count: 1 }],
    ['Two martial weapons', { category: 'martial', count: 2 }],
    ['Any martial melee weapon', { category: 'martial', reach: 'melee', count: 1 }],
    ['Two simple melee weapons', { category: 'simple', reach: 'melee', count: 2 }],
  ])('%s', (option, pick) => {
    expect(gearRows(option)).toEqual([expect.objectContaining({ name: option, pick })]);
  });

  it('finds it among other things of its line', () => {
    expect(gearRows('Leather armor, any simple weapon, and two daggers').find((r) => r.pick)).toMatchObject({ name: 'Any simple weapon', pick: { category: 'simple', count: 1 } });
    expect(gearRows('Martial weapon and a shield').map((r) => r.name)).toEqual(['Martial weapon', 'Shield']);
  });

  it('offers the mundane weapons of the kind, by name', () => {
    expect(names({ category: 'martial', count: 1 })).toEqual(['Greatsword', 'Longbow', 'Longsword']);
    expect(names({ category: 'martial', reach: 'melee', count: 1 })).toEqual(['Greatsword', 'Longsword']);
    expect(names({ category: 'simple', count: 1 })).toEqual(['Mace', 'Shortbow']);
  });
});

// ------------------------------------------------------------------ the new sheet

const picked = (name: string): BuilderItem => {
  const row = LIBRARY.find((i) => i.name === name)!;
  return { name: row.name, quantity: 1, libraryItemId: row.id, ...libraryRowData(row) };
};
const cls = (name: string, startingEquipment: string[][]): LibraryClass => ({
  name, source: 'srd',
  progression: {
    hitDie: 10, savingThrows: [], casterKind: 'none', subclassLevel: 3,
    levels: Array.from({ length: 20 }, (_, i) => ({ features: i === 0 && name === 'Monk' ? ['Unarmored Defense'] : [] })),
    startingEquipment,
  },
  featureTexts: {},
});
const PALADIN = cls('Paladin', [['Martial weapon and a shield', 'Two martial weapons'], ['Five javelins', 'Any simple melee weapon'], ["Priest's pack", "Explorer's pack"], ['Chain mail and a holy symbol']]);
const CLERIC = cls('Cleric', [['Mace', 'Warhammer (if proficient)'], ['Scale mail', 'Leather armor', 'Chain mail (if proficient)'], ['Light crossbow and 20 bolts', 'Any simple weapon'], ["Priest's pack", "Explorer's pack"], ['Shield and a holy symbol']]);
const FIGHTER = cls('Fighter', [['Chain mail', 'Leather armor, longbow, and 20 arrows'], ['Martial weapon and a shield', 'Two martial weapons'], ['Light crossbow and 20 bolts', 'Two handaxes'], ["Dungeoneer's pack", "Explorer's pack"]]);
const DRUID = cls('Druid', [['Wooden shield', 'Any simple weapon'], ['Scimitar', 'Any simple melee weapon'], ["Leather armor, an explorer's pack, and a druidic focus"]]);
const MONK = cls('Monk', [['Shortsword', 'Any simple weapon'], ["Dungeoneer's pack", "Explorer's pack"], ['10 darts']]);

const STARTER = {
  characterName: 'New Character', class: '', level: 1, race: '', proficiencyBonus: 2,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])),
  hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [],
  spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: {} },
} as unknown as FifthEditionCharacterData;

// Strength 16 (+3), Dexterity 14 (+2), Wisdom 15 (+2), proficiency +2.
const made = (c: LibraryClass, over: Partial<BuilderState> = {}) => buildCharacter(STARTER, {
  ...emptyBuilderState(), base: { strength: 16, dexterity: 14, constitution: 13, intelligence: 10, wisdom: 15, charisma: 10 }, cls: { name: c.name, level: 1, hitDie: 10 }, ...over,
}, { cls: c, library: [c] });
const attacks = (sheet: FifthEditionCharacterData) => deriveAttacks(sheet, sheetModifiers(sheet)).map((a) => a.name).filter((n) => n !== 'Unarmed Strike');
const held = (sheet: FifthEditionCharacterData) => (sheet.inventory ?? []).filter((r) => r.equipped).map((r) => r.name);
const pick = (c: LibraryClass, line: number, ...weapons: string[]) => ({ [weaponPickKey(line, c.progression.startingEquipment![line][0])]: weapons.map(picked) });

describe("a new character's gear, the class's default", () => {
  it('paladin: chain mail and shield, AC 18, the picked martial weapon in the other hand', () => {
    const sheet = made(PALADIN, { weaponPicks: pick(PALADIN, 0, 'Longsword') });
    expect(fifthEditionArmorClass(sheet).value).toBe(18);
    expect(held(sheet)).toEqual(['Longsword', 'Shield', 'Chain mail']);
    expect(attacks(sheet)[0]).toBe('Longsword');
    expect(sheet.inventory?.find((r) => r.name === 'Longsword')).toMatchObject({ kind: 'weapon', libraryItemId: 'Longsword', damage: '1d8 slashing' });
  });

  it('paladin without a pick: the line stays as text and the javelins are held', () => {
    const sheet = made(PALADIN);
    expect((sheet.inventory ?? []).map((r) => r.name)).toContain('Martial weapon');
    expect(held(sheet)).toEqual(['Shield', 'Javelin', 'Chain mail']);
    expect(attacks(sheet)[0]).toBe('Javelin');
  });

  it('cleric: scale mail and shield, AC 18, the mace', () => {
    const sheet = made(CLERIC);
    expect(fifthEditionArmorClass(sheet).value).toBe(18);
    expect(held(sheet)).toEqual(['Mace', 'Scale mail', 'Shield']);
    expect(attacks(sheet)).toEqual(['Mace']);
  });

  it('fighter: chain mail and shield, AC 18, the picked weapon', () => {
    const sheet = made(FIGHTER, { weaponPicks: pick(FIGHTER, 1, 'Longsword') });
    expect(fifthEditionArmorClass(sheet).value).toBe(18);
    expect(attacks(sheet)).toEqual(['Longsword']);
  });

  it('druid: leather and wooden shield, AC 15, the scimitar', () => {
    const sheet = made(DRUID);
    // 11 + Dexterity 2 + shield 2.
    expect(fifthEditionArmorClass(sheet).value).toBe(15);
    expect(attacks(sheet)).toEqual(['Scimitar']);
  });

  it('monk: AC 14 unarmored, the shortsword', () => {
    const sheet = made(MONK);
    // 10 + Dexterity 2 + Wisdom 2.
    expect(fifthEditionArmorClass(sheet).value).toBe(14);
    expect(attacks(sheet)).toEqual(['Shortsword']);
  });

  it('a two-handed weapon is not held beside a shield, and is without one', () => {
    const fighter = made(FIGHTER, { weaponPicks: pick(FIGHTER, 1, 'Greatsword') });
    // Shield and no one-handed weapon before the crossbow: none is held.
    expect(held(fighter)).toEqual(['Chain mail', 'Shield']);
    const two = made(FIGHTER, { equipmentChoices: [0, 1, 0, 0], weaponPicks: { [weaponPickKey(1, 'Two martial weapons')]: [picked('Greatsword'), picked('Greatsword')] } });
    expect((two.inventory ?? []).find((r) => r.name === 'Greatsword')).toMatchObject({ quantity: 2, equipped: true });
  });
});

describe('the open picks of a chosen option', () => {
  it('are one slot each, per line', () => {
    expect(weaponSlots(PALADIN.progression.startingEquipment!, [1]).map((s) => [s.line, s.n, s.kind.category, s.kind.reach])).toEqual([[0, 0, 'martial', undefined], [0, 1, 'martial', undefined]]);
    expect(weaponSlots(PALADIN.progression.startingEquipment!, [0, 1]).map((s) => [s.line, s.kind.category, s.kind.reach])).toEqual([[0, 'martial', undefined], [1, 'simple', 'melee']]);
  });
});
