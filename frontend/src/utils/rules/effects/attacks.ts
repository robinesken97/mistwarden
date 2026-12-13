// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * Attacks worked out from the sheet: one row per equipped weapon, and one per
 * feature attack (Martial Arts), each with what its numbers are made of.
 *
 * A worked-out row is `computed`: shown live, never stored. The player may
 * make one `manual`; only then is it written into the sheet's `attacks[]`,
 * with its `derivedFrom` kept, and the stored row speaks from then on. A
 * stored attack row is never changed here.
 *
 * Rules references: SRD 5.1, "Weapons" (the weapon table, Finesse, Thrown,
 * Versatile, Ammunition, Reach), "Making an Attack" (ability modifier and
 * proficiency bonus to hit, the ability modifier to damage), "Critical Hits"
 * (roll all of the attack's damage dice twice, then add any modifiers),
 * "Two-Weapon Fighting" (a bonus-action attack with a second light melee
 * weapon, without the ability modifier unless negative) and the Fighting
 * Style of that name (the modifier is added).
 */

import {
  ABILITY_LABELS,
  breakdown,
  riderDamage,
  sheetProficiencyBonus,
  type AbilityKey,
  type Breakdown,
  type BreakdownTerm,
  type RiderDamage,
} from '../fifthEdition';
import { holds, sheetTags, statTerms, type SourcedModifier } from './evaluate';
import { abilityKeyModifier, formulaValue, isAbilityKey } from './formula';
import { DICE_SIDES, type DamageType, type Formula, type When } from './model';

// ---------------------------------------------------------------------------
// The SRD 5.1 weapon table
// ---------------------------------------------------------------------------

export type WeaponCategory = 'simple' | 'martial';

/** A weapon's rules: its damage dice ("1d8", or "1" for a blowgun), type, properties (lowercase), range in feet, versatile dice. */
export interface WeaponStats {
  category: WeaponCategory;
  ranged: boolean;
  damage: string;
  damageType: DamageType;
  properties: string[];
  /** Normal and long range: a ranged weapon's, or a thrown one's. */
  range?: { normal: number; long: number };
  versatile?: string;
}

type Row = [string, WeaponCategory, boolean, string, DamageType, string[], [number, number]?, string?];
/** SRD 5.1, "Weapons" table. The net deals no damage and is left out. */
const SRD_WEAPON_ROWS: Row[] = [
  ['club', 'simple', false, '1d4', 'bludgeoning', ['light']],
  ['dagger', 'simple', false, '1d4', 'piercing', ['finesse', 'light', 'thrown'], [20, 60]],
  ['greatclub', 'simple', false, '1d8', 'bludgeoning', ['two-handed']],
  ['handaxe', 'simple', false, '1d6', 'slashing', ['light', 'thrown'], [20, 60]],
  ['javelin', 'simple', false, '1d6', 'piercing', ['thrown'], [30, 120]],
  ['light hammer', 'simple', false, '1d4', 'bludgeoning', ['light', 'thrown'], [20, 60]],
  ['mace', 'simple', false, '1d6', 'bludgeoning', []],
  ['quarterstaff', 'simple', false, '1d6', 'bludgeoning', ['versatile'], undefined, '1d8'],
  ['sickle', 'simple', false, '1d4', 'slashing', ['light']],
  ['spear', 'simple', false, '1d6', 'piercing', ['thrown', 'versatile'], [20, 60], '1d8'],
  ['light crossbow', 'simple', true, '1d8', 'piercing', ['ammunition', 'loading', 'two-handed'], [80, 320]],
  ['dart', 'simple', true, '1d4', 'piercing', ['finesse', 'thrown'], [20, 60]],
  ['shortbow', 'simple', true, '1d6', 'piercing', ['ammunition', 'two-handed'], [80, 320]],
  ['sling', 'simple', true, '1d4', 'bludgeoning', ['ammunition'], [30, 120]],
  ['battleaxe', 'martial', false, '1d8', 'slashing', ['versatile'], undefined, '1d10'],
  ['flail', 'martial', false, '1d8', 'bludgeoning', []],
  ['glaive', 'martial', false, '1d10', 'slashing', ['heavy', 'reach', 'two-handed']],
  ['greataxe', 'martial', false, '1d12', 'slashing', ['heavy', 'two-handed']],
  ['greatsword', 'martial', false, '2d6', 'slashing', ['heavy', 'two-handed']],
  ['halberd', 'martial', false, '1d10', 'slashing', ['heavy', 'reach', 'two-handed']],
  ['lance', 'martial', false, '1d12', 'piercing', ['reach', 'special']],
  ['longsword', 'martial', false, '1d8', 'slashing', ['versatile'], undefined, '1d10'],
  ['maul', 'martial', false, '2d6', 'bludgeoning', ['heavy', 'two-handed']],
  ['morningstar', 'martial', false, '1d8', 'piercing', []],
  ['pike', 'martial', false, '1d10', 'piercing', ['heavy', 'reach', 'two-handed']],
  ['rapier', 'martial', false, '1d8', 'piercing', ['finesse']],
  ['scimitar', 'martial', false, '1d6', 'slashing', ['finesse', 'light']],
  ['shortsword', 'martial', false, '1d6', 'piercing', ['finesse', 'light']],
  ['trident', 'martial', false, '1d6', 'piercing', ['thrown', 'versatile'], [20, 60], '1d8'],
  ['war pick', 'martial', false, '1d8', 'piercing', []],
  ['warhammer', 'martial', false, '1d8', 'bludgeoning', ['versatile'], undefined, '1d10'],
  ['whip', 'martial', false, '1d4', 'slashing', ['finesse', 'reach']],
  ['blowgun', 'martial', true, '1', 'piercing', ['ammunition', 'loading'], [25, 100]],
  ['hand crossbow', 'martial', true, '1d6', 'piercing', ['ammunition', 'light', 'loading'], [30, 120]],
  ['heavy crossbow', 'martial', true, '1d10', 'piercing', ['ammunition', 'heavy', 'loading', 'two-handed'], [100, 400]],
  ['longbow', 'martial', true, '1d8', 'piercing', ['ammunition', 'heavy', 'two-handed'], [150, 600]],
];

const SRD_WEAPONS: ReadonlyMap<string, WeaponStats> = new Map(SRD_WEAPON_ROWS.map(([name, category, ranged, damage, damageType, properties, range, versatile]) => [
  name,
  { category, ranged, damage, damageType, properties, ...(range && { range: { normal: range[0], long: range[1] } }), ...(versatile && { versatile }) },
]));

/**
 * A magic item's bonus written in its name: "+1 Longsword", "Longsword +2",
 * "Shield, +3". 0 for none, and for a name with more than one ("Armor, +1,
 * +2, or +3" names the whole family). Read for weapons here and for armor and
 * shields in the Armor Class (fifthEdition.ts), and by the item import.
 */
export function magicNameBonus(name: string): number {
  if ((name.match(/\+\d/g) ?? []).length !== 1) return 0;
  const m = /^\s*\+([1-3])\s+\S|\S,?\s+\+([1-3])\s*$/.exec(name);
  return m ? Number(m[1] ?? m[2]) : 0;
}

/** The name as the SRD table lists it: no article, no bonus, singular, "Crossbow, light" → "light crossbow". */
function tableName(name: string): string {
  const plain = name.trim().toLowerCase()
    .replace(/^(an?|the)\s+/, '')
    .replace(/^\+[1-3]\s+/, '')
    .replace(/,?\s+\+[1-3]$/, '')
    .replace(/^(crossbow|hammer),\s*(light|hand|heavy)$/, '$2 $1')
    .replace(/\s+/g, ' ');
  return [plain, plain.replace(/s$/, ''), plain.replace(/es$/, '')].find((n) => SRD_WEAPONS.has(n)) ?? plain;
}

/** SRD 5.1's weapon by name, as a fresh copy; undefined for any other name. */
export function srdWeaponByName(name: string): WeaponStats | undefined {
  const found = SRD_WEAPONS.get(tableName(name));
  return found ? (JSON.parse(JSON.stringify(found)) as WeaponStats) : undefined;
}

// ---------------------------------------------------------------------------
// A library item as a weapon
// ---------------------------------------------------------------------------

/** What deriveAttacks reads of an Item Library row (ItemTemplate in schema.prisma). */
export interface LibraryWeapon {
  id: string;
  kind: string;
  subtype: string | null;
  /** "1d8 slashing", "1 piercing". */
  damage: string | null;
  /** "Finesse", "Thrown (range 20/60)", "Versatile (1d10)", "Ammunition (range 80/320)". */
  properties: string[];
  /** A magic weapon's bonus to hit and damage (ItemTemplate.bonus, -5 to +5), where the library holds one; read before the name's. */
  bonus?: number | null;
}

/** The magic bonus of a weapon: the library item's own number first, else one written in the row's name; 0 for none. */
export function weaponBonus(name: string, item?: Pick<LibraryWeapon, 'bonus'> | null): number {
  const own = item?.bonus;
  return typeof own === 'number' && Number.isInteger(own) && own >= -5 && own <= 5 ? own : magicNameBonus(name);
}

/** A library item's weapon rules, or undefined where its damage cannot be read (a magic weapon row with no dice of its own). */
export function libraryWeaponStats(item: LibraryWeapon): WeaponStats | undefined {
  if (item.kind !== 'weapon') return undefined;
  const dmg = /^\s*(\d+d(?:4|6|8|10|12)|\d+)\s+([a-z]+)\s*$/i.exec(item.damage ?? '');
  if (!dmg) return undefined;
  const subtype = (item.subtype ?? '').toLowerCase();
  const properties: string[] = [];
  let range: WeaponStats['range'];
  let versatile: string | undefined;
  for (const raw of item.properties) {
    const text = raw.trim().toLowerCase();
    const name = text.replace(/\s*\(.*$/, '');
    if (!name) continue;
    properties.push(name);
    const r = /range\s+(\d+)\s*\/\s*(\d+)/.exec(text);
    if (r) range = { normal: Number(r[1]), long: Number(r[2]) };
    const v = name === 'versatile' ? /\((\d+d\d+)\)/.exec(text) : null;
    if (v) versatile = v[1];
  }
  return {
    category: subtype.includes('martial') ? 'martial' : 'simple',
    ranged: subtype.includes('ranged') || properties.includes('ammunition'),
    damage: dmg[1].toLowerCase(),
    damageType: dmg[2].toLowerCase() as DamageType,
    properties,
    ...(range && { range }),
    ...(versatile && { versatile }),
  };
}

// ---------------------------------------------------------------------------
// Feature attacks
// ---------------------------------------------------------------------------

/**
 * An attack a feature gives (the `attack` modifier kind, model.ts). Proficient
 * by having the feature; the highest of `abilities`; ranged where it has a
 * range. Martial Arts: { name: 'Unarmed Strike', abilities: ['str', 'dex'],
 * die: { count: 1, sides: <the Monk table's Martial Arts column> }, damageType: 'bludgeoning',
 * monkWeapons: true }.
 */
export interface FeatureAttack {
  name: string;
  abilities: AbilityKey[];
  die: { count: Formula; sides: Formula };
  damageType: DamageType;
  /** Normal range in feet, for a ranged attack. */
  range?: number;
  /** Properties the row lists (lowercase), as a weapon row lists its own. */
  properties?: string[];
  /**
   * The ability choice and the die also hold for monk weapons (SRD 5.1, Monk,
   * Martial Arts): a shortsword, or a simple melee weapon with neither the
   * two-handed nor the heavy property. The die only where it is higher than
   * the weapon's own.
   */
  monkWeapons?: true;
  /** Sheet tags that must hold, else the attack is not given (Martial Arts: no body armor, no shield). */
  when?: When;
}

// ---------------------------------------------------------------------------
// Derivation
// ---------------------------------------------------------------------------

/** SRD 5.1, "Making an Attack": an unarmed strike deals 1 + the Strength modifier bludgeoning damage, and the character is proficient with it. */
export const UNARMED_STRIKE = 'Unarmed Strike';

/** The `feature` of the off-hand row's origin: it comes from an inventory row, and is not that row's main attack. */
export const OFF_HAND = 'Off-hand';

/** Where a worked-out row comes from: the inventory row (and its library item), or a feature. */
export interface AttackOrigin {
  inventoryIndex?: number;
  libraryItemId?: string;
  feature?: string;
}

/** A rider the roll menu offers on this attack's damage, as today: offered, never added by itself. */
export interface AttackRider {
  name: string;
  damage: RiderDamage | { problem: string };
}

/** One worked-out attack row. Its fields match a stored attack row's, so the sheet draws both alike. */
export interface DerivedAttack {
  name: string;
  derivedFrom: AttackOrigin;
  mode: 'computed';
  /** Where the dice came from. */
  source: 'library' | 'srd' | 'feature';
  /** The feature whose die replaced the weapon's own (Martial Arts on a monk weapon), as "Martial Arts (d6)". */
  dieFrom?: string;
  attackBonus: number;
  /** What the bonus to hit is made of. */
  toHit: Breakdown;
  /** Dice an effect adds to the roll (Bless); shown, never a number in the bonus. */
  toHitDice: Array<{ label: string; dice: string }>;
  damageRoll: string;
  damageType: string;
  /** What the flat damage is made of. */
  damage: Breakdown;
  /** Reach for a melee attack (5, 10), normal range for a ranged one. */
  range: number;
  properties: string[];
  /** A versatile weapon's two-handed damage, as a stored row's further damage line. */
  additionalDamage?: Array<{ label: string; damageRoll: string; damageType: string }>;
  ability: AbilityKey;
  /** False where the sheet's proficiency check says so. */
  proficient: boolean;
  riders: AttackRider[];
}

/** A stored attack row as deriveAttacks reads it. */
export interface StoredAttackRow {
  name?: unknown;
  derivedFrom?: unknown;
}

export interface DeriveOptions {
  /**
   * Whether the character is proficient with an inventory row, as the
   * equip check works it out (the frontend's utils/equipProficiency.ts):
   * false for not, true or null for proficient or unknown. Absent, every
   * weapon counts as proficient.
   */
  proficient?: (row: Record<string, unknown>, index: number) => boolean | null;
}

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const named = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Dice and a flat amount as one roll: "1d8+3", "1d8-1", "1d8"; a weapon without dice gives the sum ("4"). */
export function damageExpression(dice: string, flat: number): string {
  if (!/d/i.test(dice)) return String(Math.max(0, Number(dice) + flat));
  return flat === 0 ? dice : `${dice}${flat > 0 ? '+' : ''}${flat}`;
}

/**
 * A damage roll as a critical hit rolls it: every die twice, never the flat
 * amount. "1d8+3" → "2d8+3", "2d6+1d8+4" → "4d6+2d8+4". A roll without dice
 * is as it is.
 */
export function critExpression(damage: string): string {
  return damage.replace(/(^|[^\dA-Za-z])(\d*)d(\d+)/g, (_m, before: string, count: string, sides: string) => `${before}${(count === '' ? 1 : Number(count)) * 2}d${sides}`);
}

/** Whether a stored row stands for an equipped weapon: made manual from it, or named as it. */
function storedFor(stored: readonly StoredAttackRow[], name: string, origin: AttackOrigin): boolean {
  return stored.some((row) => {
    const from = rec(row.derivedFrom);
    // The same inventory row or feature; a weapon's off-hand row (feature OFF_HAND) is another row than its main one.
    if ((origin.inventoryIndex !== undefined || origin.feature) && from.inventoryIndex === origin.inventoryIndex && from.feature === origin.feature) return true;
    return typeof row.name === 'string' && sameName(row.name, name);
  });
}

/** A feature attack's die, or undefined where its count or sides are no die. */
function featureDie(attack: FeatureAttack, data: unknown): { count: number; sides: number } | undefined {
  const count = formulaValue(attack.die?.count, data);
  const sides = formulaValue(attack.die?.sides, data);
  return count >= 1 && (DICE_SIDES as readonly number[]).includes(sides) ? { count, sides } : undefined;
}

const abilityTerm = (data: unknown, key: AbilityKey): BreakdownTerm => ({ label: ABILITY_LABELS[key], amount: abilityKeyModifier(data, key) });

/** The highest of the given abilities; the first on a tie. */
const bestAbility = (data: unknown, keys: readonly AbilityKey[]): AbilityKey =>
  keys.reduce((best, key) => (abilityKeyModifier(data, key) > abilityKeyModifier(data, best) ? key : best));

/** The bonus dice effects give the targets (Bless: 1d4), labelled by source. */
function bonusDice(targets: readonly string[], mods: readonly SourcedModifier[], data: unknown): Array<{ label: string; dice: string }> {
  return mods.flatMap(({ source, modifier: m }) => {
    if (m.kind !== 'bonus' || !targets.includes(m.target) || !m.dice) return [];
    const count = formulaValue(m.dice.count, data);
    return count > 0 ? [{ label: source.name, dice: `${count}d${m.dice.sides}` }] : [];
  });
}

/** The riders the sheet's effects carry, worked out without a slot or a target. */
function ridersOf(mods: readonly SourcedModifier[], data: unknown): AttackRider[] {
  return mods.flatMap(({ source, modifier: m }) => (m.kind === 'rider' ? [{ name: source.name, damage: riderDamage(source.name, m.rider, data) }] : []));
}

interface Build {
  name: string;
  origin: AttackOrigin;
  source: DerivedAttack['source'];
  ranged: boolean;
  ability: AbilityKey;
  proficient: boolean;
  magic: number;
  dice: string;
  damageType: string;
  range: number;
  properties: string[];
  versatile?: string;
  dieFrom?: string;
  /** The off-hand attack: no ability modifier in the damage unless negative or `offhandAbility`. */
  offHand?: { ability: boolean };
}

function build(b: Build, mods: readonly SourcedModifier[], data: unknown, riders: AttackRider[]): DerivedAttack {
  const kind = b.ranged ? 'ranged' : 'melee';
  const magicTerm = b.magic ? [{ label: b.name, amount: b.magic }] : [];
  const toHit = breakdown([
    abilityTerm(data, b.ability),
    ...(b.proficient ? [{ label: 'Proficiency', amount: sheetProficiencyBonus(data) }] : []),
    ...magicTerm,
    ...statTerms([`attack.${kind}`, 'attack.all'], mods, data),
  ]);
  const abilityDamage = !b.offHand || b.offHand.ability || abilityKeyModifier(data, b.ability) < 0 ? [abilityTerm(data, b.ability)] : [];
  // A weapon with no dice (an unarmed strike, a blowgun) deals its number as a flat term, so the breakdown adds up.
  const flatBase = /d/i.test(b.dice) ? [] : [{ label: b.name, amount: Number(b.dice) }];
  const damage = breakdown([...flatBase, ...abilityDamage, ...magicTerm, ...statTerms([`damage.${kind}`, 'damage.all'], mods, data)]);
  return {
    name: b.name,
    derivedFrom: b.origin,
    mode: 'computed',
    source: b.source,
    ...(b.dieFrom && { dieFrom: b.dieFrom }),
    attackBonus: toHit.total,
    toHit,
    toHitDice: bonusDice([`attack.${kind}`, 'attack.all'], mods, data),
    damageRoll: flatBase.length ? String(Math.max(0, damage.total)) : damageExpression(b.dice, damage.total),
    damageType: b.damageType,
    damage,
    range: b.range,
    properties: b.properties,
    ...(b.versatile && { additionalDamage: [{ label: 'Two-handed', damageRoll: damageExpression(b.versatile, damage.total), damageType: b.damageType }] }),
    ability: b.ability,
    proficient: b.proficient,
    riders,
  };
}

/**
 * The attacks the sheet works out: one per equipped weapon (attuned where it
 * asks), then one per feature attack, in that order. A weapon's dice and
 * properties come from its library item (`library[i]` for inventory row i,
 * as the sheet reads its links), else from the SRD table by name; a row of
 * neither is no weapon. A weapon or feature already standing as a stored
 * attack row (made manual from it, or named as it) gives no row, so a sheet
 * that keeps its attacks by hand shows them as it always has.
 *
 * Ability: Strength in melee (a thrown weapon too), Dexterity at range, the
 * higher of the two with finesse. To hit: the ability, the proficiency bonus
 * where proficient, a magic bonus in the name, and the effects' `attack.*`
 * bonuses. Damage: the dice, the ability, the magic bonus and the effects'
 * `damage.*` bonuses. A bonus of dice alone (Bless) is listed, not added.
 * Riders are listed as the roll menu offers them, never added.
 */
export function deriveAttacks(sheet: unknown, mods: readonly SourcedModifier[], library?: ReadonlyArray<LibraryWeapon | null | undefined>, options: DeriveOptions = {}): DerivedAttack[] {
  const data = rec(sheet);
  const stored = list(data.attacks).map(rec) as StoredAttackRow[];
  const riders = ridersOf(mods, sheet);
  const out: DerivedAttack[] = [];

  // The inventory marks no hand, so the first two equipped light melee weapons are taken for one in each hand,
  // and a shield in use (worn as the Armor Class reads it, or a library shield) takes one of them.
  const shield = !sheetTags(sheet).noShield || list(data.inventory).some((raw, i) => {
    const row = rec(raw);
    return row.equipped && !(row.requiresAttunement && !row.attuned) && library?.[i]?.kind === 'shield';
  });
  const twoWeapon = mods.some(({ modifier: m }) => m.kind === 'offhandAbility');
  // Martial Arts and the like: the attack that lends its ability choice and die to monk weapons.
  const tags = sheetTags(sheet);
  const monkMod = mods.find(({ modifier: m }) => m.kind === 'attack' && m.attack.monkWeapons && holds(m.attack.when, tags));
  const monk = monkMod?.modifier.kind === 'attack' ? monkMod.modifier.attack : undefined;
  let lightMelee = 0;
  list(data.inventory).forEach((raw, index) => {
    const row = rec(raw);
    const name = named(row.name);
    if (!name || !row.equipped || (row.requiresAttunement && !row.attuned)) return;
    const item = library?.[index];
    const fromLibrary = item ? libraryWeaponStats(item) : undefined;
    const stats = fromLibrary ?? srdWeaponByName(name);
    if (!stats) return;
    const libraryItemId = typeof row.libraryItemId === 'string' && row.libraryItemId ? row.libraryItemId : undefined;
    const origin: AttackOrigin = { inventoryIndex: index, ...(libraryItemId && { libraryItemId }) };
    const finesse = stats.properties.includes('finesse');
    const isMonkWeapon = !!monk && !stats.ranged && (tableName(name) === 'shortsword' || (stats.category === 'simple' && !stats.properties.some((p) => p === 'two-handed' || p === 'heavy')));
    const monkAbilities = isMonkWeapon ? monk.abilities.filter(isAbilityKey) : [];
    const abilities: AbilityKey[] = monkAbilities.length ? monkAbilities : finesse ? ['str', 'dex'] : [stats.ranged ? 'dex' : 'str'];
    const ability = bestAbility(sheet, abilities);
    // The monk die replaces the weapon's own die (and its versatile one) where it is higher.
    const monkDie = isMonkWeapon ? featureDie(monk, sheet) : undefined;
    const higher = (own: string | undefined): string | undefined => (own && monkDie && /^1d\d+$/.test(own) && monkDie.count === 1 && monkDie.sides > Number(own.slice(2)) ? `1d${monkDie.sides}` : own);
    const reach = stats.properties.includes('reach') ? 10 : 5;
    const of = (rowName: string, rowOrigin: AttackOrigin, more: Partial<Build> = {}): Build => ({
      name: rowName,
      origin: rowOrigin,
      source: fromLibrary ? 'library' : 'srd',
      ranged: stats.ranged,
      ability,
      proficient: options.proficient?.(row, index) !== false,
      magic: weaponBonus(name, item),
      dice: higher(stats.damage)!,
      ...(monkDie && higher(stats.damage) !== stats.damage && { dieFrom: `${monkMod!.source.name} (d${monkDie.sides})` }),
      damageType: stats.damageType,
      range: stats.ranged ? stats.range?.normal ?? reach : reach,
      properties: stats.range && !stats.ranged ? [...stats.properties.map((p) => (p === 'thrown' ? `thrown (${stats.range!.normal}/${stats.range!.long})` : p))] : stats.ranged && stats.range ? [...stats.properties, `range ${stats.range.normal}/${stats.range.long}`] : [...stats.properties],
      versatile: higher(stats.versatile),
      ...more,
    });
    if (!storedFor(stored, name, origin)) out.push(build(of(name, origin), mods, sheet, riders));
    // The second light melee weapon also gives the bonus-action attack.
    if (shield || stats.ranged || !stats.properties.includes('light') || ++lightMelee !== 2) return;
    const offName = `${name} (${OFF_HAND})`;
    const offOrigin: AttackOrigin = { ...origin, feature: OFF_HAND };
    if (storedFor(stored, offName, offOrigin)) return;
    const off = of(offName, offOrigin, { offHand: { ability: twoWeapon }, versatile: undefined });
    out.push(build({ ...off, properties: [...off.properties, 'bonus action'] }, mods, sheet, riders));
  });

  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'attack' || !holds(m.attack.when, tags)) continue;
    const attack = m.attack;
    const name = named(attack.name);
    const origin: AttackOrigin = { feature: source.name };
    if (!name || out.some((o) => o.derivedFrom.feature === source.name && sameName(o.name, name)) || storedFor(stored, name, origin)) continue;
    const abilities = (attack.abilities ?? []).filter(isAbilityKey);
    const die = featureDie(attack, sheet);
    if (!abilities.length || !die) continue;
    out.push(build({
      name,
      origin,
      source: 'feature',
      ranged: typeof attack.range === 'number' && attack.range > 10,
      ability: bestAbility(sheet, abilities),
      proficient: true,
      magic: 0,
      dice: `${die.count}d${die.sides}`,
      damageType: attack.damageType,
      range: typeof attack.range === 'number' ? attack.range : 5,
      properties: [...(attack.properties ?? [])],
    }, mods, sheet, riders));
  }

  // Everyone can strike unarmed (a feature's Unarmed Strike, or a stored row of that name, stands in its place).
  const unarmed: AttackOrigin = { feature: UNARMED_STRIKE };
  if (!out.some((o) => sameName(o.name, UNARMED_STRIKE)) && !storedFor(stored, UNARMED_STRIKE, unarmed)) {
    out.push(build({ name: UNARMED_STRIKE, origin: unarmed, source: 'srd', ranged: false, ability: 'str', proficient: true, magic: 0, dice: '1', damageType: 'bludgeoning', range: 5, properties: [] }, mods, sheet, riders));
  }
  return out;
}

/**
 * A worked-out row as the stored attack row it becomes when made manual: the
 * numbers it shows now, and where it came from.
 */
export function manualAttackRow(attack: DerivedAttack): {
  name: string; attackBonus: number; damageRoll: string; damageType: string; range: number; properties: string[];
  additionalDamage?: Array<{ label: string; damageRoll: string; damageType: string }>; derivedFrom: AttackOrigin; mode: 'manual';
} {
  return {
    name: attack.name,
    attackBonus: attack.attackBonus,
    damageRoll: attack.damageRoll,
    damageType: attack.damageType,
    range: attack.range,
    properties: [...attack.properties],
    ...(attack.additionalDamage && { additionalDamage: attack.additionalDamage.map((d) => ({ ...d })) }),
    derivedFrom: { ...attack.derivedFrom },
    mode: 'manual',
  };
}
