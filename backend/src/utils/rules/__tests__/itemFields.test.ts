// Added for Mistwarden on 2026-12-14.
/**
 * The item editor's structured fields and their text forms
 * (effects/itemFields.ts): reading SRD 5.1 rows as the Markdown import stores
 * them (the backfill), writing the text from an edit, and the rules that read
 * the result (armorOf, itemHit, wearsAdamantine).
 */

import { itemStructureOf, itemTextOf, withItemFields, EMPTY_STRUCTURE, type ItemText } from '../effects/itemFields';
import { missingItemFields } from '../../../services/itemFieldsBackfill';
import { armorOf, wearsAdamantine } from '../fifthEdition';
import { itemHit, libraryWeaponStats } from '../effects/attacks';
import { CreateItemSchema, UpdateItemSchema } from '../../../validators/items';
import { dependentRowFrom } from '../../../services/itemGive';
import type { ItemTemplate } from '@prisma/client';

const text = (over: Partial<ItemText>): ItemText => ({
  kind: 'gear', subtype: null, damage: null, properties: [], armorClass: null, strengthReq: null, stealthDisadvantage: false, ...over,
});

// SRD 5.1 rows as services/itemMarkdown.ts stores the equipment tables.
const LONGSWORD = text({ kind: 'weapon', name: 'Longsword', subtype: 'Martial Melee Weapons', damage: '1d8 slashing', properties: ['Versatile (1d10)'] });
const TRIDENT = text({ kind: 'weapon', name: 'Trident', subtype: 'Martial Melee Weapons', damage: '1d6 piercing', properties: ['Thrown (range 20/60)', 'Versatile (1d8)'] });
const LONGBOW = text({ kind: 'weapon', name: 'Longbow', subtype: 'Martial Ranged Weapons', damage: '1d8 piercing', properties: ['Ammunition (range 150/600)', 'Heavy', 'Two-handed'] });
const BLOWGUN = text({ kind: 'weapon', name: 'Blowgun', subtype: 'Martial Ranged Weapons', damage: '1 piercing', properties: ['Ammunition (range 25/100)', 'Loading'] });
const PLATE = text({ kind: 'armor', name: 'Plate', subtype: 'Heavy Armor', armorClass: '18', strengthReq: 15, stealthDisadvantage: true });
const BREASTPLATE = text({ kind: 'armor', name: 'Breastplate', subtype: 'Medium Armor', armorClass: '14 + Dex modifier (max 2)' });
const STUDDED = text({ kind: 'armor', name: 'Studded leather', subtype: 'Light Armor', armorClass: '12 + Dex modifier' });
const SHIELD = text({ kind: 'shield', name: 'Shield', subtype: 'Shield', armorClass: '+2' });

describe('itemStructureOf: the backfill parse of SRD 5.1 rows', () => {
  it('reads a Longsword: martial melee, 1d8 slashing, versatile 1d10', () => {
    expect(itemStructureOf(LONGSWORD)).toEqual({
      ...EMPTY_STRUCTURE, weaponCategory: 'martial', weaponRange: 'melee', damageDice: '1d8', damageType: 'slashing', hands: 'versatile', versatileDie: '1d10',
    });
  });

  it('reads a Trident: thrown 20/60 and versatile 1d8 in one row', () => {
    expect(itemStructureOf(TRIDENT)).toMatchObject({ weaponCategory: 'martial', weaponRange: 'melee', damageDice: '1d6', damageType: 'piercing', hands: 'versatile', versatileDie: '1d8', rangeNormal: 20, rangeLong: 60 });
  });

  it('reads a Longbow as ranged and two-handed, and a Blowgun\'s flat 1', () => {
    expect(itemStructureOf(LONGBOW)).toMatchObject({ weaponRange: 'ranged', hands: 'two', rangeNormal: 150, rangeLong: 600 });
    expect(itemStructureOf(BLOWGUN)).toMatchObject({ damageDice: '1', damageType: 'piercing', hands: 'one' });
  });

  it('reads Plate as heavy armor of AC 18, a Breastplate as medium, Studded leather as light', () => {
    expect(itemStructureOf(PLATE)).toEqual({ ...EMPTY_STRUCTURE, armorCategory: 'heavy', baseAc: 18 });
    expect(itemStructureOf(BREASTPLATE)).toMatchObject({ armorCategory: 'medium', baseAc: 14 });
    expect(itemStructureOf(STUDDED)).toMatchObject({ armorCategory: 'light', baseAc: 12 });
  });

  it('reads the Shield\'s +2', () => {
    expect(itemStructureOf(SHIELD)).toEqual({ ...EMPTY_STRUCTURE, shieldAc: 2 });
  });

  it('reads the material from the name: silvered weapons, adamantine and mithral armor', () => {
    expect(itemStructureOf({ ...LONGSWORD, name: 'Silvered Longsword' }).material).toBe('silvered');
    expect(itemStructureOf(text({ kind: 'armor', name: 'Adamantine Armor', subtype: 'Armor (medium or heavy, but not hide)' })).material).toBe('adamantine');
    expect(itemStructureOf(text({ kind: 'armor', name: 'Mithral Armor' })).material).toBe('mithral');
  });

  it('reads nothing from an item that is no weapon, armor or shield', () => {
    expect(itemStructureOf(text({ kind: 'wondrous', name: 'Cloak of Protection', subtype: 'Wondrous item' }))).toEqual(EMPTY_STRUCTURE);
  });
});

describe('itemTextOf: the text written from the structure', () => {
  it('changes nothing on an SRD row read back as it is (a second pass writes nothing)', () => {
    for (const row of [LONGSWORD, TRIDENT, LONGBOW, BLOWGUN, PLATE, BREASTPLATE, STUDDED, SHIELD]) {
      expect(itemTextOf(itemStructureOf(row), row)).toEqual({});
    }
  });

  it('writes an edited weapon in the shapes the older readers take', () => {
    const s = { ...itemStructureOf(TRIDENT), weaponCategory: 'simple' as const, damageDice: '1d8', hands: 'two' as const, rangeNormal: 30, rangeLong: 90 };
    const out = itemTextOf(s, TRIDENT);
    expect(out).toEqual({ subtype: 'Simple Melee Weapons', damage: '1d8 piercing', properties: ['Thrown (range 30/90)', 'Two-handed'] });
    // libraryWeaponStats reads the new text as the structure says.
    expect(libraryWeaponStats({ id: 't', kind: 'weapon', subtype: out.subtype!, damage: out.damage!, properties: [...out.properties!] })).toMatchObject({
      category: 'simple', damage: '1d8', range: { normal: 30, long: 90 }, properties: ['thrown', 'two-handed'],
    });
  });

  it('keeps a property it does not manage, in its place', () => {
    const row = { ...LONGSWORD, properties: ['Special', 'Versatile (1d10)', 'Lance rule'] };
    expect(itemTextOf({ ...itemStructureOf(row), hands: 'one' }, row).properties).toEqual(['Special', 'Lance rule']);
  });

  it('writes armor\'s subtype and AC, and a shield\'s', () => {
    expect(itemTextOf({ ...itemStructureOf(PLATE), armorCategory: 'medium', baseAc: 15 }, PLATE)).toEqual({ subtype: 'Medium Armor', armorClass: '15 + Dex modifier (max 2)' });
    expect(itemTextOf({ ...itemStructureOf(SHIELD), shieldAc: 3 }, SHIELD)).toEqual({ armorClass: '+3' });
  });

  it('drops the Strength requirement and Stealth disadvantage of mithral armor', () => {
    expect(itemTextOf({ ...itemStructureOf(PLATE), material: 'mithral' }, PLATE)).toEqual({ strengthReq: null, stealthDisadvantage: false });
  });

  it('touches only the item\'s own kind: a wondrous item keeps its text, whatever weapon fields it kept', () => {
    const cloak = text({ kind: 'wondrous', subtype: 'Wondrous item (cloak)', properties: ['Versatile (1d10)'] });
    expect(itemTextOf(itemStructureOf(LONGSWORD), cloak)).toEqual({});
  });
});

describe('withItemFields: a save', () => {
  it('fills an import\'s structure from its text', () => {
    expect(withItemFields(null, { name: 'Longsword', ...LONGSWORD })).toMatchObject({ weaponCategory: 'martial', damageDice: '1d8', hands: 'versatile', subtype: 'Martial Melee Weapons' });
  });

  it('keeps a hidden group\'s fields when the type changes', () => {
    const stored = { ...LONGSWORD, ...itemStructureOf(LONGSWORD) };
    expect(withItemFields(stored, { kind: 'wondrous' })).toMatchObject({ kind: 'wondrous', weaponCategory: 'martial', damageDice: '1d8', versatileDie: '1d10' });
  });

  it('reads changed text a writer sent without the structure', () => {
    const stored = { ...LONGSWORD, ...itemStructureOf(LONGSWORD) };
    expect(withItemFields(stored, { damage: '1d10 slashing' })).toMatchObject({ damageDice: '1d10', damageType: 'slashing' });
  });

  it('refuses a long range shorter than the normal one', () => {
    expect(withItemFields(null, { ...TRIDENT, rangeNormal: 60, rangeLong: 20 })).toMatch(/long range/);
  });
});

describe('missingItemFields: the backfill', () => {
  it('fills the empty columns and, run again, writes nothing', () => {
    const stored = { ...TRIDENT, ...EMPTY_STRUCTURE };
    const patch = missingItemFields(stored);
    expect(patch).toEqual({ weaponCategory: 'martial', weaponRange: 'melee', damageDice: '1d6', damageType: 'piercing', hands: 'versatile', versatileDie: '1d8', rangeNormal: 20, rangeLong: 60 });
    expect(missingItemFields({ ...stored, ...patch })).toEqual({});
  });

  it('never replaces a value the editor gave', () => {
    expect(missingItemFields({ ...PLATE, ...EMPTY_STRUCTURE, armorCategory: 'heavy', baseAc: 19, material: 'adamantine' })).toEqual({});
  });
});

describe('the validators', () => {
  it('take the structured fields and refuse what is not one', () => {
    expect(CreateItemSchema.safeParse({ name: 'Trident', kind: 'weapon', weaponCategory: 'simple', damageDice: '1D6', damageType: 'piercing', hands: 'versatile', versatileDie: '1d8', rangeNormal: 20, rangeLong: 60 }).data)
      .toMatchObject({ damageDice: '1d6' });
    expect(UpdateItemSchema.safeParse({ material: 'gold' }).success).toBe(false);
    expect(UpdateItemSchema.safeParse({ damageDice: '1d7' }).success).toBe(false);
    expect(UpdateItemSchema.safeParse({ damageType: 'sonic' }).success).toBe(false);
    expect(UpdateItemSchema.safeParse({ hands: 'three' }).success).toBe(false);
    expect(UpdateItemSchema.safeParse({ baseAc: 31 }).success).toBe(false);
    expect(UpdateItemSchema.safeParse({ shieldAc: -1 }).success).toBe(false);
  });
});

describe('the rules that read them', () => {
  it('armorOf reads the category, base AC and shield AC first', () => {
    expect(armorOf({ kind: 'armor', subtype: 'Armor (plate)', armorClass: null, strengthReq: 15, armorCategory: 'heavy', baseAc: 18 })).toEqual({ kind: 'heavy', base: 18, strengthReq: 15 });
    expect(armorOf({ kind: 'shield', subtype: null, armorClass: null, strengthReq: null, shieldAc: 2, bonus: 1 })).toEqual({ kind: 'shield', base: 2, bonus: 1 });
  });

  it('armorOf: mithral asks no Strength and gives no Stealth disadvantage, adamantine comes along', () => {
    expect(armorOf({ ...PLATE, material: 'mithral' })).toEqual({ kind: 'heavy', base: 18 });
    expect(armorOf({ ...PLATE, material: 'adamantine' })).toEqual({ kind: 'heavy', base: 18, strengthReq: 15, stealthDisadvantage: true, adamantine: true });
  });

  it('itemHit: a silvered weapon gets through "nonmagical attacks that aren\'t silvered", a magic one through nonmagical', () => {
    expect(itemHit({ name: 'Trident', damage: '1d6 piercing', material: 'silvered' }).traits).toEqual({ magical: false, silvered: true, adamantine: false });
    expect(itemHit({ name: '+1 Trident', damage: '1d6 piercing', rarity: 'uncommon', bonus: 1 }).traits).toMatchObject({ magical: true, silvered: false });
  });

  it('wearsAdamantine: worn adamantine armor, not a shield or armor in the pack', () => {
    const row = (over: object) => ({ name: 'Adamantine Armor (Plate)', equipped: true, armor: { kind: 'heavy', base: 18, adamantine: true }, ...over });
    expect(wearsAdamantine({ inventory: [row({})] })).toBe(true);
    expect(wearsAdamantine({ inventory: [row({ equipped: false })] })).toBe(false);
    expect(wearsAdamantine({ inventory: [row({ name: 'Plate', armor: { kind: 'heavy', base: 18 } })] })).toBe(false);
    expect(wearsAdamantine({ inventory: [row({ name: 'Shield', armor: { kind: 'shield', base: 2, adamantine: true } })] })).toBe(false);
  });
});

describe('dependentRowFrom: a material entry given on a base armor', () => {
  const template = (over: Partial<ItemTemplate>): ItemTemplate => ({
    ...EMPTY_STRUCTURE, id: 'x', name: 'x', source: 'srd', gameSystem: null, campaignId: null, kind: 'armor', subtype: null, rarity: null,
    requiresAttunement: false, attunementNote: null, costCp: null, weightLb: null, damage: null, properties: [], armorClass: null,
    strengthReq: null, bonus: null, stealthDisadvantage: false, hidden: false, baseItemId: null, description: '',
    updatedAt: new Date('2026-12-14T00:00:00Z'), ...over,
  } as ItemTemplate);
  const plate = template({ id: 'plate', name: 'Plate', subtype: 'Heavy Armor', armorClass: '18', strengthReq: 15, stealthDisadvantage: true, armorCategory: 'heavy', baseAc: 18 });

  it('drops the Strength requirement and Stealth disadvantage for Mithral Armor, by its material or, before the backfill, by its name', () => {
    for (const material of ['mithral', 'none']) {
      const row = dependentRowFrom(template({ id: 'm', name: 'Mithral Armor', material }), plate, 1) as { armor?: { strengthReq?: number; stealthDisadvantage?: true } };
      expect(row.armor).toEqual({ kind: 'heavy', base: 18 });
    }
  });

  it('marks Adamantine Armor, so a critical hit against its wearer is a normal one', () => {
    const row = dependentRowFrom(template({ id: 'a', name: 'Adamantine Armor', material: 'none' }), plate, 1) as { armor?: { adamantine?: true; strengthReq?: number } };
    expect(row.armor).toEqual({ kind: 'heavy', base: 18, strengthReq: 15, stealthDisadvantage: true, adamantine: true });
  });
});
