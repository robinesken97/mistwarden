// Added for Mistwarden on 2026-12-14. Duplicated directory: see model.ts.
/**
 * An Item Library row's structured fields (the item editor's groups) and the
 * text forms every older reader still takes: `subtype` ("Martial Melee
 * Weapons", "Heavy Armor"), `damage` ("1d8 slashing"), `properties`
 * ("Versatile (1d10)", "Thrown (range 20/60)", "Two-handed") and
 * `armorClass` ("14 + Dex modifier (max 2)", "18", "+2"), in the shapes the
 * SRD 5.1 tables and the Markdown import give them (services/itemMarkdown.ts).
 *
 * Two directions, one per caller:
 *   itemStructureOf  text -> structure: the backfill of older rows, an import,
 *                    and the editor for a row the backfill has not reached
 *   itemTextOf       structure -> text: what the server writes on every save,
 *                    so armorOf, libraryWeaponStats and the library rows keep
 *                    reading the item as before
 * Text is rewritten only where it says something else than the structure, so
 * an imported row's own wording stays, and a second pass changes nothing.
 */

import { DAMAGE_TYPES, type DamageType } from './model';

export const ITEM_MATERIALS = ['none', 'silvered', 'adamantine', 'mithral'] as const;
export type ItemMaterial = (typeof ITEM_MATERIALS)[number];
export const WEAPON_CATEGORIES = ['simple', 'martial'] as const;
export type WeaponCategory = (typeof WEAPON_CATEGORIES)[number];
export const WEAPON_RANGES = ['melee', 'ranged'] as const;
export type WeaponRange = (typeof WEAPON_RANGES)[number];
/** One hand, two hands, or either (versatile: its own die in two hands). */
export const WEAPON_HANDS = ['one', 'two', 'versatile'] as const;
export type WeaponHands = (typeof WEAPON_HANDS)[number];
export const ARMOR_CATEGORIES = ['light', 'medium', 'heavy'] as const;
export type ArmorCategory = (typeof ARMOR_CATEGORIES)[number];
/** The property pills (SRD 5.1 "Weapon Properties"); two-handed and versatile are the hands', a range the thrown or ammunition's. */
export const WEAPON_PILLS = ['finesse', 'light', 'heavy', 'reach', 'thrown', 'ammunition', 'loading', 'special'] as const;
export type WeaponPill = (typeof WEAPON_PILLS)[number];
/** Which materials an item of a kind may be made of (mock itemedit 12): a weapon silvered, an armor adamantine or mithral. */
export const MATERIALS_BY_KIND: Readonly<Record<string, readonly ItemMaterial[]>> = {
  weapon: ['none', 'silvered'],
  armor: ['none', 'adamantine', 'mithral'],
};
/** A die or a flat number: "1d8", "2d6", "1" (a blowgun). */
export const DAMAGE_DICE = /^(?:[1-9]\d?d(?:4|6|8|10|12)|[1-9]\d?)$/;

export interface ItemStructure {
  material: ItemMaterial;
  weaponCategory: WeaponCategory | null;
  weaponRange: WeaponRange | null;
  /** In feet, for a thrown or ammunition weapon. */
  rangeNormal: number | null;
  rangeLong: number | null;
  damageDice: string | null;
  damageType: DamageType | null;
  hands: WeaponHands | null;
  /** The die in two hands, for a versatile weapon. */
  versatileDie: string | null;
  armorCategory: ArmorCategory | null;
  /** Body armor's AC before Dexterity. */
  baseAc: number | null;
  /** What a shield adds to AC. */
  shieldAc: number | null;
}

/** The text fields the structure is read from and written to. */
export interface ItemText {
  kind: string;
  name?: string;
  subtype: string | null;
  damage: string | null;
  properties: readonly string[];
  armorClass: string | null;
  strengthReq: number | null;
  stealthDisadvantage: boolean;
}

export const EMPTY_STRUCTURE: ItemStructure = {
  material: 'none', weaponCategory: null, weaponRange: null, rangeNormal: null, rangeLong: null, damageDice: null, damageType: null,
  hands: null, versatileDie: null, armorCategory: null, baseAc: null, shieldAc: null,
};

/** A property's name without its parenthesis, lower case: "versatile (1d10)" -> "versatile". */
export const propertyName = (raw: string): string => raw.trim().toLowerCase().replace(/\s*\(.*$/, '');

const isDamageType = (word: string): word is DamageType => (DAMAGE_TYPES as readonly string[]).includes(word);

function readDamage(damage: string | null): { dice: string; type: DamageType | null } | null {
  const m = /^\s*(\d+d\d+|\d+)(?:\s+([a-z]+))?\s*$/i.exec(damage ?? '');
  if (!m || !DAMAGE_DICE.test(m[1].toLowerCase())) return null;
  const type = m[2]?.toLowerCase() ?? '';
  return { dice: m[1].toLowerCase(), type: isDamageType(type) ? type : null };
}

/** A thrown or ammunition weapon's range, from its property: "Thrown (range 20/60)". */
function readRange(properties: readonly string[]): { normal: number; long: number } | null {
  for (const p of properties) {
    const r = /range\s+(\d+)\s*\/\s*(\d+)/i.exec(p);
    if (r) return { normal: Number(r[1]), long: Number(r[2]) };
  }
  return null;
}

function readArmor(subtype: string, armorClass: string): { category: ArmorCategory; base: number } | null {
  const base = /^(\d{1,2})\b/.exec(armorClass);
  if (!base) return null;
  const named = /\b(light|medium|heavy)\b/.exec(subtype)?.[1] as ArmorCategory | undefined;
  // No weight class in the subtype: the AC's shape says it (Dex in full, at most 2, none).
  const shaped: ArmorCategory = /max\s*2/i.test(armorClass) ? 'medium' : /dex/i.test(armorClass) ? 'light' : 'heavy';
  return { category: named ?? shaped, base: Number(base[1]) };
}

/** The structure the text fields say, where they say it (null where they do not). */
export function itemStructureOf(item: ItemText): ItemStructure {
  const out: ItemStructure = { ...EMPTY_STRUCTURE };
  const name = (item.name ?? '').toLowerCase();
  const subtype = (item.subtype ?? '').toLowerCase();
  const props = item.properties.map(propertyName);
  if (item.kind === 'weapon') {
    if (/\bsilver(ed)?\b/.test(name)) out.material = 'silvered';
    out.weaponCategory = /\bmartial\b/.test(subtype) ? 'martial' : /\bsimple\b/.test(subtype) ? 'simple' : null;
    out.weaponRange = /\branged\b/.test(subtype) || props.includes('ammunition') ? 'ranged' : /\bmelee\b/.test(subtype) || out.weaponCategory ? 'melee' : null;
    const damage = readDamage(item.damage);
    if (damage) { out.damageDice = damage.dice; out.damageType = damage.type; }
    const versatile = item.properties.find((p) => propertyName(p) === 'versatile');
    const die = versatile ? /\((\d+d\d+)\)/i.exec(versatile)?.[1].toLowerCase() : undefined;
    out.hands = props.includes('two-handed') ? 'two' : versatile ? 'versatile' : damage || out.weaponCategory ? 'one' : null;
    if (die && DAMAGE_DICE.test(die)) out.versatileDie = die;
    const range = readRange(item.properties);
    if (range) { out.rangeNormal = range.normal; out.rangeLong = range.long; }
  } else if (item.kind === 'armor') {
    out.material = /\badamantine\b/.test(name) ? 'adamantine' : /\bmithral\b/.test(name) ? 'mithral' : 'none';
    const armor = readArmor(subtype, (item.armorClass ?? '').trim());
    if (armor) { out.armorCategory = armor.category; out.baseAc = armor.base; }
  } else if (item.kind === 'shield') {
    const bonus = /^\+?(\d{1,2})$/.exec((item.armorClass ?? '').trim());
    if (bonus) out.shieldAc = Number(bonus[1]);
  }
  return out;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Thrown (range 20/60)", "Versatile (1d10)", "Two-handed" and the pills, from the structure and the row's own entries (unknown ones kept, in place). */
function propertiesOf(s: ItemStructure, current: readonly string[]): string[] {
  const range = s.rangeNormal !== null && s.rangeLong !== null ? ` (range ${s.rangeNormal}/${s.rangeLong})` : '';
  const out: string[] = [];
  for (const raw of current) {
    const name = propertyName(raw);
    if (name === 'two-handed' || name === 'versatile') continue;
    // The range sits on thrown or ammunition; a bare "Range (80/320)" entry is rewritten there.
    if (name === 'range' && range) continue;
    const own = readRange([raw]);
    if ((name === 'thrown' || name === 'ammunition') && range && (own?.normal !== s.rangeNormal || own?.long !== s.rangeLong)) out.push(`${capital(name)}${range}`);
    else out.push(raw);
  }
  if (s.hands === 'two') out.push('Two-handed');
  if (s.hands === 'versatile' && s.versatileDie) out.push(`Versatile (${s.versatileDie})`);
  return out;
}

const armorClassOf = (category: ArmorCategory, base: number) =>
  category === 'light' ? `${base} + Dex modifier` : category === 'medium' ? `${base} + Dex modifier (max 2)` : String(base);

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The text fields as the structure says them, for the item's kind only: a
 * field is in the result only where it changes (the rest stay the row's).
 * Mithral armor asks no Strength and gives no Stealth disadvantage.
 */
export function itemTextOf(s: ItemStructure, item: ItemText): Partial<Omit<ItemText, 'kind' | 'name'>> {
  const out: Partial<Omit<ItemText, 'kind' | 'name'>> = {};
  const read = itemStructureOf(item);
  if (item.kind === 'weapon') {
    if (s.weaponCategory && s.weaponRange && (read.weaponCategory !== s.weaponCategory || read.weaponRange !== s.weaponRange)) {
      out.subtype = `${capital(s.weaponCategory)} ${capital(s.weaponRange)} Weapons`;
    }
    if (s.damageDice && (read.damageDice !== s.damageDice || read.damageType !== s.damageType)) {
      out.damage = s.damageType ? `${s.damageDice} ${s.damageType}` : s.damageDice;
    }
    const properties = propertiesOf(s, item.properties);
    if (!sameList(properties, item.properties)) out.properties = properties;
  } else if (item.kind === 'armor') {
    if (s.armorCategory && read.armorCategory !== s.armorCategory) out.subtype = `${capital(s.armorCategory)} Armor`;
    if (s.armorCategory && s.baseAc !== null && (read.armorCategory !== s.armorCategory || read.baseAc !== s.baseAc)) out.armorClass = armorClassOf(s.armorCategory, s.baseAc);
    if (s.material === 'mithral') {
      if (item.strengthReq !== null) out.strengthReq = null;
      if (item.stealthDisadvantage) out.stealthDisadvantage = false;
    }
  } else if (item.kind === 'shield') {
    if (s.shieldAc !== null && read.shieldAc !== s.shieldAc) out.armorClass = `+${s.shieldAc}`;
  }
  return out;
}

/** The structure with the text's reading filled in where a field is still empty (a row the backfill has not reached). */
export function filledStructure(stored: Partial<ItemStructure>, item: ItemText): ItemStructure {
  const read = itemStructureOf(item);
  const out = { ...read } as Record<keyof ItemStructure, unknown>;
  for (const key of Object.keys(EMPTY_STRUCTURE) as Array<keyof ItemStructure>) {
    const own = stored[key];
    if (own !== null && own !== undefined && !(key === 'material' && own === 'none')) out[key] = own;
  }
  return out as unknown as ItemStructure;
}

const STRUCTURE_KEYS = Object.keys(EMPTY_STRUCTURE) as Array<keyof ItemStructure>;
const textOf = (row: Partial<ItemText>): ItemText => ({
  kind: row.kind ?? 'gear', name: row.name, subtype: row.subtype ?? null, damage: row.damage ?? null, properties: row.properties ?? [],
  armorClass: row.armorClass ?? null, strengthReq: row.strengthReq ?? null, stealthDisadvantage: row.stealthDisadvantage ?? false,
});

/**
 * A write (the editor's, an import's, an archive's) with its structured and
 * its text fields agreeing: the stored structure (read from the
 * text where a field is still empty), what changed text now says (a writer
 * that sends only "1d10 slashing"), then the fields sent; the text fields are
 * then written as the structure says them. A string for a write that cannot be.
 */
export function withItemFields<T extends Partial<ItemText & ItemStructure>>(existing: Partial<ItemText> & { [K in keyof ItemStructure]?: unknown } | null, input: T): (T & ItemStructure) | string {
  const before = existing ? textOf(existing) : null;
  const text = textOf({ ...existing, ...input } as Partial<ItemText>);
  // A stored row's values were checked when they were written (validators/items.ts).
  const structure = filledStructure((existing ?? {}) as Partial<ItemStructure>, text);
  if (before) {
    // Read as the stored kind both times: a change of kind alone leaves the other groups' fields as they were.
    const was = itemStructureOf(before);
    const now = itemStructureOf({ ...text, kind: before.kind });
    for (const key of STRUCTURE_KEYS) if (now[key] !== was[key]) (structure as unknown as Record<string, unknown>)[key] = now[key];
  }
  for (const key of STRUCTURE_KEYS) if (input[key] !== undefined) (structure as unknown as Record<string, unknown>)[key] = input[key];
  if (structure.rangeNormal !== null && structure.rangeLong !== null && structure.rangeLong < structure.rangeNormal) return "A weapon's long range is at least its normal range";
  return { ...input, ...structure, ...itemTextOf(structure, text) };
}
