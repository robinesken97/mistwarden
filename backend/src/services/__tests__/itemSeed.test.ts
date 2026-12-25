/**
 * The SRD item seed's reading of Open5e's entries (services/itemSeed.ts), on
 * a few real ones (fixtures/open5eSrdItems.json). The database side is
 * routes/__tests__/items.seed.e2e.test.ts.
 */

import { isBaseDependent, itemFamilyOf, familyRarity } from '../../utils/rules/effects/itemVariants';
import { chargedItemFields } from '../../utils/rules/effects/chargedItems';
import { transformArmor, transformMagicItem, transformWeapon } from '../itemSeed';
import fixture from './fixtures/open5eSrdItems.json';

const named = <T extends { name: string }>(list: T[], name: string): T => list.find((e) => e.name === name)!;
const weapon = (name: string) => transformWeapon(named(fixture.weapons, name));
const armor = (name: string) => transformArmor(named(fixture.armor, name));
const magic = (name: string) => transformMagicItem(named(fixture.magicitems, name));

it('reads a weapon as a row of the weapons table', () => {
  expect(weapon('Longsword')).toMatchObject({
    name: 'Longsword', kind: 'weapon', subtype: 'Martial Melee Weapons', costCp: 1500, weightLb: 3, damage: '1d8 slashing',
    properties: ['Versatile (1d10)'], weaponCategory: 'martial', weaponRange: 'melee', damageDice: '1d8', damageType: 'slashing',
    hands: 'versatile', versatileDie: '1d10', bonus: null,
  });
});

it('gives the net no damage, and keeps its range', () => {
  expect(weapon('Net')).toMatchObject({ damage: null, damageDice: null, rangeNormal: 5, rangeLong: 15, properties: ['Special', 'Thrown (range 5/15)'] });
});

it('reads an armor, with no weight where the list has none', () => {
  expect(armor('Chain mail')).toMatchObject({
    kind: 'armor', subtype: 'Heavy Armor', costCp: 7500, weightLb: null, armorClass: '16', baseAc: 16, armorCategory: 'heavy',
    strengthReq: 13, stealthDisadvantage: true,
  });
});

it('reads the shield\'s "0 +2" as what it adds', () => {
  expect(armor('Shield')).toMatchObject({ kind: 'shield', armorClass: '+2', shieldAc: 2, costCp: 1000 });
});

it('leaves out an armor row that is no armor', () => {
  expect(armor('Mage Armor')).toBeNull();
});

it('keeps the family entry a family, with a rarity per bonus', () => {
  const item = magic('Weapon, +1, +2, or +3');
  expect(item).toMatchObject({ kind: 'weapon', rarity: 'varies', bonus: null });
  expect([item.damage, item.costCp, item.weightLb].map((v) => v ?? null)).toEqual([null, null, null]);
  expect(itemFamilyOf(item.name)).toBe('weapon');
  const source = { subtype: item.subtype ?? null, rarity: item.rarity };
  expect([1, 2, 3].map((b) => familyRarity(source, b))).toEqual(['uncommon', 'rare', 'very rare']);
});

it('reads a potion', () => {
  expect(magic('Potion of Climbing')).toMatchObject({ kind: 'potion', rarity: 'common', requiresAttunement: false });
});

it('stores the text of an item with charges, which the charge table knows by name', () => {
  const item = magic('Wand of Magic Missiles');
  expect(item).toMatchObject({ kind: 'wand', rarity: 'uncommon' });
  expect(item.damage ?? null).toBeNull();
  expect(item.description).toBe(named(fixture.magicitems, 'Wand of Magic Missiles').desc.trim());
  expect(chargedItemFields({ name: item.name }).charges).toMatchObject({ max: 7, used: 0 });
});

it('reads attunement by a class, and leaves a magic sword its base', () => {
  const item = magic('Holy Avenger');
  expect(item).toMatchObject({ kind: 'weapon', subtype: 'Weapon (any sword)', rarity: 'legendary', requiresAttunement: true, attunementNote: 'by a paladin' });
  expect(isBaseDependent({ name: item.name, kind: item.kind, subtype: item.subtype ?? null, damage: item.damage })).toBe(true);
});
