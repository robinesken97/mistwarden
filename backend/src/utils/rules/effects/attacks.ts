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

import { isMagicRow } from './antimagic';
import { GEAR_VIALS, NET, thrownFlaskOf, type ThrownFlask } from '../gearRules';
import {
  abilityTermOf,
  breakdown,
  equipPlaces,
  itemRowData,
  riderDamage,
  sheetProficiencyBonus,
  type AbilityKey,
  type Breakdown,
  type BreakdownTerm,
  type RiderDamage,
} from '../fifthEdition';
import { isNet } from '../worldRules';
import { ammoKindOf, isMagic, quantityOf, usesAmmunition, weaponAmmoKind, type UseRow } from '../itemUse';
import { sheetSpellAbility, sheetSpellsNamed, withNamedSpellAbility } from '../spellAbility';
import { holds, rollDiceTerms, sheetTags, statTerms, type SourcedModifier } from './evaluate';
import { abilityKeyModifier, formulaValue, isAbilityKey } from './formula';
import { againstFoe } from './states';
import { DICE_SIDES, WEAPON_MARKS, type AttackIgnore, type AttackOn, type DamageType, type Effect, type Formula, type Modifier, type StatTarget, type SweepReach, type WeaponMark, type When } from './model';
import { readDamageType, weaponHitTraits, type HitTraits } from './res';
import { boonsOn } from './summonBuff';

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

/** A magic item's name as it is shown: the bonus after the name, "+2 Longsword" is "Longsword +2". Stored names stay as they are; the rules read those. */
export function itemDisplayName(name: string): string {
  const m = /^\s*\+([1-3])\s+(.+?)\s*$/.exec(name);
  return m && magicNameBonus(name) ? `${m[2]} +${m[1]}` : name;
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

/** Whether two names are the same kind of weapon: "+1 Glaive" is a glaive. */
export const sameWeaponKind = (a: string, b: string): boolean => tableName(a) === tableName(b);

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

/**
 * An inventory row's own weapon data, as the library gave it (`kind`, `subtype`, `damage`, `properties`, `bonus`; services/itemGive.ts
 * inventoryRowFrom): read as its library item is (libraryWeaponStats). Undefined for a row of another kind or with no dice it can read.
 */
export function rowWeaponStats(row: { kind?: unknown; subtype?: unknown; damage?: unknown; properties?: unknown }): WeaponStats | undefined {
  if (row.kind !== 'weapon') return undefined;
  const text = (v: unknown) => (typeof v === 'string' ? v : null);
  const properties = Array.isArray(row.properties) ? row.properties.filter((p): p is string => typeof p === 'string') : [];
  return libraryWeaponStats({ id: '', kind: 'weapon', subtype: text(row.subtype), damage: text(row.damage), properties });
}

/** What an Item Library row reads as here: a weapon's name, properties, damage ("1d8 piercing"), magic bonus, rarity and material (itemFields.ts). */
export interface HitItem { name: string; properties?: readonly string[]; damage?: string | null; bonus?: number | null; rarity?: string | null; material?: string | null }

/**
 * The damage type and traits of a hit made with a library item (the hand
 * damage's "Weapon"): the type its damage names, and res.ts weaponHitTraits
 * of its name, properties and magic bonus (weaponBonus), magical too where it
 * has a rarity (a magic item, as services/effectClock.ts sourceIsMagical reads it),
 * silvered or adamantine too where the editor's material says so.
 */
export function itemHit(item: HitItem): { type: DamageType | null; traits: HitTraits } {
  const traits = weaponHitTraits(item.name, item.properties ?? [], weaponBonus(item.name, item));
  const words = (item.damage ?? '').trim().split(/\s+/);
  return {
    type: readDamageType(words[words.length - 1]),
    traits: {
      magical: traits.magical || (typeof item.rarity === 'string' && item.rarity.trim() !== ''),
      silvered: traits.silvered || item.material === 'silvered',
      adamantine: traits.adamantine || item.material === 'adamantine',
    },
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
  /** A spell's attack: made with the caster's ability for the spell (spellAbility.ts), these being the class lists it is on; `abilities` stand where the sheet names none. */
  casting?: string[];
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
  /** It takes the whole action: no attack of the Attack action, whatever Extra Attack allows. */
  wholeAction?: true;
  /** It is made as the bonus action. Where its feature counts uses, it needs one left (services/combatCosts.ts). */
  bonusAction?: true;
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

/**
 * A rider on this attack's damage. A running spell's rider (an effect of
 * source kind `spell`, that spends no slot and is not once a turn) is `on` by
 * default where the target fits; a feature's (Sneak Attack, Divine Smite,
 * Rage) is offered and `off`, for the player to add. `reasonOff` says why a
 * spell's rider is off: its mark is on another creature, or no target is
 * picked.
 */
export interface AttackRider {
  name: string;
  damage: RiderDamage | { problem: string };
  /** The effect that carries it (its name; the caller maps it to the table's row, `effectId`). */
  effectName: string;
  /** Whether its dice are in the damage by default (attackDamage). */
  on: boolean;
  reasonOff?: string;
  /** The damage type of its dice; null for the weapon's own. */
  type: DamageType | null;
  /** Spent on the first hit: its effect ends then (ridersSpent). */
  /** Only for the weapon marked so (countsForWeapon). */
  onWeapon?: WeaponMark;
  oneHit?: true;
  /** The creature its mark is on, for an `onlyMarked` rider. */
  markTargetId?: string;
  /** The table's effect row, where the caller knows it (frontend utils/sheetAttacks.ts). */
  effectId?: string;
}

/** The creature an attack is made against, where it is picked: its token, the character the token stands for, its creature type. */
export interface AttackTarget {
  tokenId?: string;
  characterId?: string | null;
  creatureType?: string;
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
  /**
   * A versatile weapon held in both hands (`damageRoll` its two-handed dice): its one-handed dice with the same bonus,
   * which a throw rolls (SRD 5.1, Versatile: the larger die is a melee attack's). Not shown; the sheet rolls `damageRoll`.
   */
  oneHandedDamageRoll?: string;
  /** What features add where this melee weapon is thrown, not in the numbers above: a throw counts it (utils/combatRequests.ts weaponAttackRequest). */
  whenThrown?: AttackOptionOffer[];
  ability: AbilityKey;
  /** False where the sheet's proficiency check says so. */
  proficient: boolean;
  /** An attack a spell gives (Spiritual Weapon): a spell attack, so nothing that rides on a weapon attack comes on top. */
  spellAttack?: true;
  riders: AttackRider[];
  /** The lowest d20 that scores a critical hit, where a feature lowers it below 20 (Improved Critical: 19), and the feature. */
  critRange?: { min: number; from: string };
  /** Attacks with one Attack action, where a feature gives more than one (Extra Attack), and the feature. Not on the off-hand row: that is a bonus action. */
  attacksPerAction?: { count: number; from: string };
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
  /** The attack's target, which decides whether a marked rider is on and a rider's dice against a creature type. */
  target?: AttackTarget;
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
 * is as it is. `extra` more dice of the first die (Brutal Critical, Savage
 * Attacks: "one of the weapon's damage dice"): "1d12+3" with 1 → "3d12+3".
 */
export function critExpression(damage: string, extra = 0): string {
  let first = true;
  return damage.replace(/(^|[^\dA-Za-z])(\d*)d(\d+)/gi, (_m, before: string, count: string, sides: string) => {
    const more = first ? Math.max(0, Math.trunc(extra)) : 0;
    first = false;
    return `${before}${(count === '' ? 1 : Number(count)) * 2 + more}d${sides}`;
  });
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
  return count >= 1 && (sides === 1 || (DICE_SIDES as readonly number[]).includes(sides)) ? { count, sides } : undefined;
}

const abilityTerm = (data: unknown, key: AbilityKey): BreakdownTerm => abilityTermOf(key, abilityKeyModifier(data, key));

/** The highest of the given abilities; the first on a tie. */
const bestAbility = (data: unknown, keys: readonly AbilityKey[]): AbilityKey =>
  keys.reduce((best, key) => (abilityKeyModifier(data, key) > abilityKeyModifier(data, best) ? key : best));

/** The dice effects add to or take off an attack roll's targets (Bless: 1d4, Bane: -1d4), labelled by source; those against a named creature only where `target` is that one. */
export const attackDice = (targets: readonly StatTarget[], mods: readonly SourcedModifier[], data: unknown, target?: AttackTarget): Array<{ label: string; dice: string }> =>
  rollDiceTerms(targets, againstFoe(mods, [target?.tokenId, target?.characterId]), data, true);

export const RIDER_OFF_NOT_MARKED = 'Off: not the marked target';
export const RIDER_OFF_NO_TARGET = 'No target selected';

/** The riders the sheet's effects carry, worked out without a slot, against `target` where one is picked. */
export function ridersOf(mods: readonly SourcedModifier[], data: unknown, target?: AttackTarget): AttackRider[] {
  const targetIds = [target?.tokenId, target?.characterId].filter((id): id is string => typeof id === 'string' && id !== '');
  return mods.flatMap(({ source, effectName, modifier: m, markTargetId }) => {
    if (m.kind !== 'rider') return [];
    const r = m.rider;
    if (r.when && !holds(r.when, sheetTags(data))) return [];
    // A spell's rider, an aura's (a generic aura's `weaponDie`, aura.ts) and one against a named creature are on by default.
    const byDefault = (source.kind === 'spell' || source.kind === 'area' || !!r.onlyMarked) && !r.slot && !r.oncePer;
    const reasonOff = !r.onlyMarked ? undefined
      : !targetIds.length ? RIDER_OFF_NO_TARGET
      : !markTargetId || !targetIds.includes(markTargetId) ? RIDER_OFF_NOT_MARKED
      : undefined;
    const damage = riderDamage(source.name, r, data, { targetType: target?.creatureType });
    return [{
      name: source.name,
      damage,
      effectName,
      on: byDefault && !reasonOff && 'expression' in damage,
      ...(reasonOff && { reasonOff }),
      type: r.type ?? null,
      ...(r.oneHit && { oneHit: true as const }),
      ...(r.onWeapon && { onWeapon: r.onWeapon }),
      ...(r.onlyMarked && markTargetId && { markTargetId }),
    }];
  });
}

/** One typed part of an attack's damage: the weapon's dice and flat amount, or a rider's dice. */
export interface AttackDamagePart { label: string; expression: string; type: DamageType | null }

/**
 * An attack's damage with its riders that are on: `on` overrides a rider's
 * default by name (the player's switch). One expression to roll, and the
 * same as typed parts, to roll each and send as one hit (res.ts
 * hitAfterDefenses). A rider without a type of its own takes the weapon's.
 * `critical` doubles every die (SRD 5.1, "Critical Hits": the riders' too),
 * and adds `critDice` more of the weapon's first die (critDiceOf).
 * `spent` are the one-hit riders in it, for the caller to end their effects
 * (`effectId`) once the attack hits (Branding Smite). The stored row's `damageRoll`
 * never holds a rider: it stays the weapon's alone.
 */
export function attackDamage(attack: Pick<DerivedAttack, 'name' | 'damageRoll' | 'damageType' | 'riders'> & { damageParts?: ReadonlyArray<{ expression: string; type: string | null }> }, options: { on?: Readonly<Record<string, boolean>>; critical?: boolean; critDice?: number } = {}): { expression: string; parts: AttackDamagePart[]; spent: AttackRider[] } {
  const weaponType = readDamageType(attack.damageType);
  const crit = (e: string) => (options.critical ? critExpression(e) : e);
  const riders = attack.riders.filter((r) => (options.on?.[r.name] ?? r.on) && 'expression' in r.damage);
  const parts: AttackDamagePart[] = [
    // The extra dice (critDiceOf) are the weapon's own, so on its part only.
    { label: attack.name, expression: options.critical ? critExpression(attack.damageRoll, options.critDice) : attack.damageRoll, type: weaponType },
    // A transformation's "plus ... damage" (rules/transform.ts formAttacks): the parts after the first, which `damageRoll` is.
    ...(attack.damageParts ?? []).slice(1).map((p) => ({ label: attack.name, expression: crit(p.expression), type: readDamageType(p.type) ?? weaponType })),
    ...riders.map((r) => ({ label: r.name, expression: crit((r.damage as RiderDamage).expression.slice(1)), type: r.type ?? weaponType })),
  ];
  return {
    expression: parts.map((p, i) => (i === 0 ? p.expression : `+${p.expression}`)).join(''),
    parts,
    spent: riders.filter((r) => r.oneHit),
  };
}

/**
 * The lowest d20 that crits by the sheet's `critRange` modifiers (the lowest counts), or undefined for 20 alone. `against`: the ids
 * of the creature attacked, for one that counts against a named creature alone; without them it does not count. A `spell` attack has only such a one.
 */
export function critRangeOf(mods: readonly SourcedModifier[], { against = [], spell }: { against?: ReadonlyArray<string | null | undefined>; spell?: boolean } = {}): { min: number; from: string } | undefined {
  let best: { min: number; from: string } | undefined;
  for (const { source, modifier: m } of againstFoe(mods, against)) {
    if (m.kind !== 'critRange' || (spell && !m.when?.includes('vsMarked')) || !Number.isInteger(m.min) || m.min < 2 || m.min > 19) continue;
    if (!best || m.min < best.min) best = { min: m.min, from: source.name };
  }
  return best;
}

/**
 * The extra weapon damage dice a critical hit with `attack` rolls, by the sheet's `critDice` modifiers that fit it
 * (Brutal Critical, Savage Attacks): every source adds its own. `from` names them, for the roll's label. One for a damage type
 * counts only where the attack says that its own damage is of it.
 */
export function critDiceOf(attack: OptionAttack, mods: readonly SourcedModifier[], data: unknown): { count: number; from: string[] } {
  let count = 0;
  const from: string[] = [];
  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'critDice' || !attackFits(attack, m.on) || (m.damageType && m.damageType !== readDamageType(attack.damageType))) continue;
    const n = Math.min(10, Math.max(0, formulaValue(m.count, data)));
    if (n <= 0) continue;
    count += n;
    if (!from.includes(source.name)) from.push(source.name);
  }
  return { count, from };
}

/** Whether a weapon with these properties is heavy (SRD 5.1: Small creatures have disadvantage on attack rolls with it). */
export const isHeavy = (properties: readonly string[] | undefined): boolean => (properties ?? []).some((p) => p.trim().toLowerCase() === 'heavy');

/** The inventory row marked for each feature that names a weapon (model.ts WEAPON_MARKS), the first of several; a pact weapon is a melee weapon, so the mark on a ranged one says nothing. */
export function markedWeapons(data: unknown): Partial<Record<WeaponMark, number>> {
  const out: Partial<Record<WeaponMark, number>> = {};
  list(rec(data).inventory).map(rec).forEach((row, index) => {
    for (const mark of WEAPON_MARKS) {
      if (row[mark] !== true || out[mark] !== undefined) continue;
      if (mark === 'pactWeapon' && (rowWeaponStats(row) ?? srdWeaponByName(named(row.name)))?.ranged) continue;
      out[mark] = index;
    }
  });
  return out;
}

/** Whether something named for a marked weapon (`onWeapon`) counts for the weapon in inventory row `index` (none for an unarmed strike): the marked one alone, or any while none is marked. */
export function countsForWeapon(onWeapon: WeaponMark | undefined, index: number | undefined, marks: Partial<Record<WeaponMark, number>>): boolean {
  return onWeapon === undefined || marks[onWeapon] === undefined || marks[onWeapon] === index;
}

/** The modifiers as an attack with the weapon in inventory row `index` counts them (countsForWeapon); a marked weapon alone is made magical, or counts as something else, by its mark. */
export function modsForWeapon(mods: readonly SourcedModifier[], data: unknown, index: number | undefined): SourcedModifier[] {
  const marks = markedWeapons(data);
  return mods.filter(({ modifier: m }) => {
    const on = 'onWeapon' in m ? m.onWeapon : undefined;
    return countsForWeapon(on, index, marks) && !((m.kind === 'magicStrikes' || m.kind === 'weaponAs') && on !== undefined && marks[on] === undefined);
  });
}

/** Attacks with one Attack action by the sheet's `attackCount` modifiers (the highest counts, they do not add up), or undefined for one. */
export function attacksPerActionOf(mods: readonly SourcedModifier[], data: unknown): { count: number; from: string } | undefined {
  let best: { count: number; from: string } | undefined;
  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'attackCount') continue;
    const count = Math.min(8, formulaValue(m.count, data));
    if (count > 1 && (!best || count > best.count)) best = { count, from: source.name };
  }
  return best;
}

/**
 * Whether a d20 on an attack roll scores a critical hit (SRD 5.1, "Critical
 * Hits": a 20, or lower where a feature says so). `critRange` is the row's
 * own, as deriveAttacks gives it.
 */
export function isCriticalHit(d20: number, critRange?: { min: number } | number): boolean {
  const min = typeof critRange === 'number' ? critRange : critRange?.min ?? 20;
  return Number.isInteger(d20) && d20 <= 20 && d20 >= Math.min(20, Math.max(2, min));
}

// ---------------------------------------------------------------------------
// Attack options and notes (the `attackOption` and `attackNote` modifiers)
// ---------------------------------------------------------------------------

/** An attack as the options read it: a worked-out row, or a stored one, which names no ability and no proficiency. */
export interface OptionAttack { range?: number | null; properties?: readonly string[]; ability?: AbilityKey; proficient?: boolean; /** A melee weapon thrown: a ranged attack (SRD 5.1, Thrown), whatever its reach. */ thrown?: boolean; /** The type its own damage is of. */ damageType?: string | null; whenThrown?: readonly AttackOptionOffer[] }

/** Whether a weapon attack fits `on` (model.ts ATTACK_ONS): melee where its reach is 10 feet or less, or none is given, as the sheet's Actions list reads it, and it is not thrown. `ranged` asks for a ranged weapon, which a thrown melee weapon within 10 feet is not. */
export function attackFits(attack: OptionAttack, on: AttackOn): boolean {
  const near = attack.range == null || attack.range <= 10;
  const melee = near && attack.thrown !== true;
  switch (on) {
    case 'any': return true;
    case 'ranged': return !near;
    case 'heavyMelee': return melee && isHeavy(attack.properties);
    // shortcut: a stored row names no ability, so it counts as made with Strength; read it from the row once stored rows keep one.
    case 'strengthMelee': return melee && (attack.ability ?? 'str') === 'str';
    default: return melee;
  }
}

/** An option offered on an attack: the name of the feature or feat it comes from, and what it does while on. */
export interface AttackOptionOffer { name: string; toHit: number; damage: number; reckless: boolean; /** One attack against each creature near, for the whole action. */ sweep?: SweepReach; /** Its advantage given up for one more attack on the target. */ forgo?: true }

/**
 * The options the sheet's `attackOption` modifiers offer on this attack, each once by source, all off until the player
 * switches one on: none on a weapon it does not fit, nor on one the holder is not proficient with where it asks.
 */
export function attackOptions(attack: OptionAttack, mods: readonly SourcedModifier[]): AttackOptionOffer[] {
  const out: AttackOptionOffer[] = [];
  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'attackOption' || !attackFits(attack, m.on) || (m.proficient && attack.proficient === false) || out.some((o) => o.name === source.name)) continue;
    out.push({ name: source.name, toHit: m.toHit ?? 0, damage: m.damage ?? 0, reckless: m.reckless === true, ...(m.sweep && { sweep: m.sweep }), ...(m.forgo && { forgo: true as const }) });
  }
  return out;
}

/** An option's flat damage as a rider on the attack, for attackDamage: added to the damage, and as a flat amount never doubled by a critical hit. */
export function optionRider(offer: AttackOptionOffer): AttackRider {
  return { name: offer.name, damage: { expression: `+${offer.damage}`, dice: 0, sides: null, bonus: offer.damage, label: offer.name }, effectName: offer.name, on: true, type: null };
}

/**
 * The lines the sheet's `attackNote` modifiers say with this attack, each named after its source ("<text> (<source>)"):
 * `prose` with the attack's entry, a line said after a critical hit or a kill there with when; once the attack
 * scored a critical hit or its damage reduced a creature to 0 hit points (`critOrKill`), that line is said in `afterCrit`
 * instead, as it applies now. `realDice`: the player rolls at the table, so what the server would do is said too.
 */
export function attackNotes(attack: OptionAttack, mods: readonly SourcedModifier[], critOrKill = false, realDice = false): { prose: string[]; afterCrit: string[] } {
  const out = { prose: [] as string[], afterCrit: [] as string[] };
  const signed = (n: number) => `${n < 0 ? '-' : '+'}${Math.abs(n)}`;
  for (const { name, toHit, damage } of attack.whenThrown ?? []) out.prose.push(`${[toHit && `${signed(toHit)} to hit`, damage && `${signed(damage)} damage`].filter(Boolean).join(' and ')} when thrown (${name})`);
  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'attackNote' || !attackFits(attack, m.on) || (m.realDice && !realDice) || (m.damageType && m.damageType !== readDamageType(attack.damageType))) continue;
    if (!m.after) out.prose.push(`${m.text} (${source.name})`);
    else if (critOrKill) out.afterCrit.push(`${m.text} (${source.name})`);
    else out.prose.push(`${m.text} after a critical hit or a kill (${source.name})`);
  }
  return out;
}

/**
 * SRD 5.1, Rogue, Sneak Attack: the attack must use a finesse or a ranged weapon. Read from the attack's own properties and range, as the
 * Actions list reads them (a weapon with range beyond 10 feet is ranged); a melee weapon that is only thrown does not count, an unarmed strike never.
 */
export const canSneakAttack = (attack: OptionAttack): boolean => attackFits(attack, 'ranged') || (attack.properties ?? []).some((p) => p.trim().toLowerCase() === 'finesse');

/** `canSneakAttack` for the roll menu: undefined where the row tells nothing (a stored row typed by hand with no properties and no long range), so the menu does not rule it out. */
export const sneakWeaponOf = (attack: OptionAttack, worked: boolean): boolean | undefined =>
  worked || (attack.properties ?? []).length > 0 || (attack.range ?? 0) > 10 ? canSneakAttack(attack) : undefined;

/** The rules the sheet's `attackIgnore` modifiers set aside on this attack (no disadvantage at long range, cover ignored), each once, with the source that sets it aside. */
export function attackIgnores(attack: OptionAttack, mods: readonly SourcedModifier[]): Array<{ ignore: AttackIgnore; from: string }> {
  const out: Array<{ ignore: AttackIgnore; from: string }> = [];
  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'attackIgnore' || m.on === 'spell' || !attackFits(attack, m.on) || out.some((o) => o.ignore === m.ignore)) continue;
    out.push({ ignore: m.ignore, from: source.name });
  }
  return out;
}

/** The rules the sheet's modifiers set aside on its spell attacks. */
export const spellIgnores = (mods: readonly SourcedModifier[]): AttackIgnore[] =>
  [...new Set(mods.flatMap(({ modifier: m }) => (m.kind === 'attackIgnore' && m.on === 'spell' ? [m.ignore] : [])))];

/**
 * A weapon attack's reach and range as the roll reads them (rules/targetContext.ts attackSituation): `reach` in feet for a
 * melee attack, `range` (normal and long) for a ranged one, and for a thrown melee weapon both: it is thrown at a target
 * beyond its reach. Read from the row as the sheet shows it: its `range` (reach, or normal range) and the properties
 * "range 80/320" and "thrown (20/60)".
 */
export interface AttackReach {
  reach?: number;
  range?: { normal: number; long: number };
  /** The rules set aside on it (attackIgnores). */
  ignore?: AttackIgnore[];
  /** Whether Sneak Attack can ride on it: a finesse or a ranged weapon (canSneakAttack). Absent: not known. */
  sneakWeapon?: boolean;
}

export function attackReach(attack: OptionAttack): AttackReach {
  const props = (attack.properties ?? []).map((p) => p.trim().toLowerCase());
  const read = (re: RegExp) => props.map((p) => re.exec(p)).find((m) => !!m);
  const ranged = read(/^range\s+(\d+)\s*\/\s*(\d+)/);
  const thrown = read(/^thrown\s*\((?:range\s+)?(\d+)\s*\/\s*(\d+)\)/);
  const melee = attack.range == null || attack.range <= 10;
  const pair = (m: RegExpExecArray) => ({ normal: Number(m[1]), long: Number(m[2]) });
  if (!melee) return { range: ranged ? pair(ranged) : { normal: attack.range!, long: attack.range! } };
  return { reach: attack.range ?? 5, ...(thrown && { range: pair(thrown) }) };
}

/** How many feet farther melee attacks reach by these modifiers (`reach`), all added up; what is for the own turn alone only where it is that. */
export const longerReach = (mods: readonly SourcedModifier[], ownTurn: boolean): number =>
  mods.reduce((feet, { modifier: m }) => (m.kind === 'reach' && (ownTurn || !m.ownTurn) ? feet + m.feet : feet), 0);

/** The effect Reckless Attack puts on its holder. */
export const RECKLESS = 'Reckless';

/**
 * SRD 5.1, Barbarian, Reckless Attack: advantage on the holder's melee weapon attack rolls using Strength this turn,
 * and attack rolls against it have advantage until its next turn. One round on the holder's own clock, so it ends as
 * that turn starts (as the Dodge action's Dodging does, services/turnEconomy.ts).
 * shortcut: the advantage holds for every attack roll of the holder while it lasts (a ranged one, a reaction's too); narrow the selector once a roll names its weapon.
 * shortcut: the switch is offered on every melee Strength attack, not only the turn's first, and off the holder's turn too; the player decides, as at the table.
 */
export function recklessEffect(source: string): Effect {
  return {
    name: RECKLESS,
    source: { kind: 'feature', name: source },
    modifiers: [
      { kind: 'roll', on: { kind: 'attack' }, mode: 'adv' },
      { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv' },
    ],
    duration: { rounds: 1 },
  };
}

/** The property an unarmed strike, a marked or named weapon, or one a feature makes a monk weapon gets where a feature makes it magical: "magical (Ki-Empowered Strikes)", read by weaponHitTraits (res.ts). */
function magicStrikeProperty(name: string, properties: readonly string[], mods: readonly SourcedModifier[]): string[] {
  // One for a marked weapon is among these modifiers only for that weapon's row (modsForWeapon).
  const from = mods.find(({ modifier: m }) => m.kind === 'magicStrikes' && (m.names ? m.names.some((n) => sameName(n, name) || sameWeaponKind(n, name))
    : m.of ? m.of === 'monkWeapon' && properties.some((p) => p.toLowerCase().startsWith('monk'))
      : m.onWeapon !== undefined || sameName(name, 'Unarmed Strike')));
  return from ? [`magical (${from.source.name})`] : [];
}

/** The trait of a stat block that makes its weapon attacks magical ("Magic Weapons. The balor's weapon attacks are magical."), by name; undefined for none. */
export function magicWeaponsTrait(statBlock: unknown): string | undefined {
  // What its summoner's features give it (summonBuff.ts).
  const given = boonsOn(statBlock).find((b) => b.magical);
  if (given) return given.name;
  const trait = list(rec(statBlock).traits).map(rec).find((t) => /\bweapon attacks are magical\b/i.test(named(t.description)));
  return trait ? named(trait.name) || 'Magic Weapons' : undefined;
}

/** What marks an attack whose ammunition is all magic, read by weaponHitTraits (res.ts). */
export const MAGIC_AMMUNITION = 'magical (ammunition)';

/**
 * Whether every piece the inventory holds for this weapon is magic (SRD 5.1, "Ammunition, +1, +2, or +3"), so that whatever it fires
 * is. False for a weapon that fires none, with none left, or with a plain piece beside a magic one: which is fired is not known then.
 */
function firesOnlyMagic(data: unknown, name: string, properties: string[]): boolean {
  if (!usesAmmunition({ properties })) return false;
  const kind = weaponAmmoKind({ name });
  const fits = (list(rec(data).inventory).map(rec) as unknown as UseRow[])
    .filter((row) => typeof row.name === 'string' && (kind ? ammoKindOf(row) === kind : ammoKindOf(row) !== null) && quantityOf(row) > 0);
  return fits.length > 0 && fits.every(isMagic);
}

/** What features let the weapon in inventory row `index` count as (model.ts `weaponAs`), each with the feature that says so. */
function weaponAsOf(mods: readonly SourcedModifier[], data: unknown, index: number, weapon: { name: string; properties: readonly string[]; magic: boolean }) {
  const own = modsForWeapon(mods, data, index).flatMap(({ source, modifier: m }) => (
    m.kind === 'weaponAs' && (!m.names || m.names.some((n) => sameWeaponKind(n, weapon.name))) && (!m.magic || weapon.magic) && !m.not?.some((p) => weapon.properties.includes(p))
      ? [{ from: source.name, as: m }] : []));
  return {
    abilities: own.flatMap(({ from, as }) => (as.ability ? [{ key: as.ability, from }] : [])),
    monk: own.find(({ as }) => as.monk)?.from,
    finesse: own.some(({ as }) => as.finesse),
  };
}

interface Build {
  name: string;
  origin: AttackOrigin;
  source: DerivedAttack['source'];
  ranged: boolean;
  ability: AbilityKey;
  /** The feature that lets its holder use that ability. */
  abilityFrom?: string;
  proficient: boolean;
  magic: number;
  dice: string;
  damageType: string;
  range: number;
  properties: string[];
  versatile?: string;
  /** Held in both hands, a versatile weapon's one-handed dice (`dice` are its two-handed ones). */
  oneHanded?: string;
  dieFrom?: string;
  spellAttack?: boolean;
  /** The off-hand attack: no ability modifier in the damage unless negative or `offhandAbility`. */
  offHand?: { ability: boolean };
}

/** The bonuses for thrown weapons alone (`when: ['thrown']`), free of that tag; the other modifiers are `rest`. */
function thrownBonuses(mods: readonly SourcedModifier[]): { thrown: SourcedModifier[]; rest: SourcedModifier[] } {
  const waits = ({ modifier: m }: SourcedModifier) => m.kind === 'bonus' && m.when?.includes('thrown') === true;
  return {
    thrown: mods.filter(waits).map((own) => ({ ...own, modifier: { ...own.modifier, when: (own.modifier as { when: When }).when.filter((tag) => tag !== 'thrown') } as Modifier })),
    rest: mods.filter((own) => !waits(own)),
  };
}

function build(given: Build, all: readonly SourcedModifier[], data: unknown, riders: AttackRider[], target?: AttackTarget): DerivedAttack {
  const forWeapon = modsForWeapon(all, data, given.origin.inventoryIndex);
  // Another damage type while a feature says so (`weaponType`), for a weapon of the inventory alone.
  const typed = given.origin.inventoryIndex === undefined ? [] : forWeapon.flatMap(({ modifier: m }) => (m.kind === 'weaponType' && (!m.on || attackFits(given, m.on)) ? [m.type] : []));
  const b = typed.length > 0 && given.dice ? { ...given, damageType: typed[typed.length - 1] } : given;
  const { thrown, rest } = thrownBonuses(forWeapon);
  const isThrown = !b.spellAttack && b.properties.some((p) => /^thrown\b/i.test(p));
  // A dart is thrown whenever it is used; a dagger may be.
  const mods = isThrown && b.ranged ? [...rest, ...thrown] : rest;
  const ofType = ({ modifier: m }: SourcedModifier) => m.kind !== 'bonus' || !m.damageType || m.damageType === readDamageType(b.damageType);
  const whenThrown = isThrown && !b.ranged ? thrown.flatMap((own): AttackOptionOffer[] => {
    const of = (stat: StatTarget) => statTerms([stat], [own].filter(ofType), data).reduce((sum, term) => sum + term.amount, 0);
    const offer = { name: own.source.name, toHit: of('attack.all'), damage: of('damage.all'), reckless: false };
    return offer.toHit || offer.damage ? [offer] : [];
  }) : [];
  const crit = critRangeOf(mods);
  const perAction = attacksPerActionOf(mods, data);
  const kind = b.ranged ? 'ranged' : 'melee';
  // Named for what it is, not for the weapon ("Longsword +1 +1" read like a slip): the attack's own name stands beside it.
  const magicTerm: BreakdownTerm[] = b.magic ? [{ label: 'Magic weapon', amount: b.magic, kind: 'item', key: 'weapon' }] : [];
  const own = abilityTerm(data, b.ability);
  const ability = b.abilityFrom ? { ...own, label: `${own.label} (${b.abilityFrom})` } : own;
  const toHit = breakdown([
    ability,
    ...(b.proficient ? [{ label: 'Proficiency', amount: sheetProficiencyBonus(data), kind: 'proficiency' as const }] : []),
    ...magicTerm,
    ...statTerms([`attack.${kind}`, 'attack.all'], mods, data),
  ]);
  const abilityDamage = !b.offHand || b.offHand.ability || abilityKeyModifier(data, b.ability) < 0 ? [ability] : [];
  // A weapon with no dice (an unarmed strike, a blowgun) deals its number as a flat term, so the breakdown adds up.
  const flatBase = /d/i.test(b.dice) ? [] : [{ label: b.name, amount: Number(b.dice), kind: 'item' as const, key: 'weapon' }];
  // Dueling is "+2 to damage rolls with that weapon" (SRD 5.1): an unarmed strike, the base one or a feature's, is none, and neither is a spell's attack.
  const notDueling = b.spellAttack || sameName(b.name, UNARMED_STRIKE) ? mods.filter(({ modifier: m }) => !(m.kind === 'bonus' && m.when?.includes('oneMeleeWeaponOnly'))) : mods;
  const damageMods = notDueling.filter(ofType);
  const damage = breakdown([...flatBase, ...abilityDamage, ...magicTerm, ...statTerms([`damage.${kind}`, 'damage.all'], damageMods, data)]);
  return {
    name: b.name,
    derivedFrom: b.origin,
    mode: 'computed',
    source: b.source,
    ...(b.dieFrom && { dieFrom: b.dieFrom }),
    attackBonus: toHit.total,
    toHit,
    toHitDice: attackDice([`attack.${kind}`, 'attack.all'], mods, data, target),
    damageRoll: flatBase.length ? String(Math.max(0, damage.total)) : damageExpression(b.dice, damage.total),
    damageType: b.damageType,
    damage,
    range: b.range,
    properties: [...b.properties, ...magicStrikeProperty(b.name, b.properties, mods)],
    ...(b.versatile && { additionalDamage: [{ label: 'Two-handed', damageRoll: damageExpression(b.versatile, damage.total), damageType: b.damageType }] }),
    ...(b.oneHanded && { oneHandedDamageRoll: damageExpression(b.oneHanded, damage.total) }),
    ...(whenThrown.length > 0 && { whenThrown }),
    ability: b.ability,
    proficient: b.proficient,
    ...(b.spellAttack && { spellAttack: true as const }),
    // Divine Favor, Hunter's Mark and every other rider add to weapon attacks (SRD 5.1).
    riders: b.spellAttack ? [] : riders.filter((r) => countsForWeapon(r.onWeapon, b.origin.inventoryIndex, markedWeapons(data))),
    // Improved Critical and the like are for weapon attacks (SRD 5.1).
    ...(crit && !b.spellAttack && { critRange: crit }),
    ...(perAction && !b.offHand && { attacksPerAction: perAction }),
  };
}

const holdsSome = (row: Record<string, unknown>): boolean => typeof row.quantity !== 'number' || row.quantity >= 1;

/**
 * A carried flask as an attack (SRD 5.1, Adventuring Gear: a ranged attack, up to 20 feet, treating it as an improvised
 * weapon): Dexterity without proficiency (a feature may give it: `proficiency` of a weapon, `improvised`), no modifier on its damage and no weapon's riders; bonuses to every attack roll
 * count, those of ranged weapons do not. No damage line for one whose hit deals none at once.
 */
function flaskAttack(name: string, flask: ThrownFlask, origin: AttackOrigin, mods: readonly SourcedModifier[], data: unknown, target?: AttackTarget): DerivedAttack {
  const proficient = mods.some(({ modifier: m }) => m.kind === 'proficiency' && m.what === 'weapon' && m.key.trim().toLowerCase() === 'improvised');
  const toHit = breakdown([
    abilityTerm(data, 'dex'), ...(proficient ? [{ label: 'Proficiency', amount: sheetProficiencyBonus(data), kind: 'proficiency' as const }] : []), ...statTerms(['attack.all'], mods, data),
  ]);
  const crit = critRangeOf(mods);
  const hurts = flask === 'acid' || flask === 'holyWater' ? GEAR_VIALS[flask].damage : null;
  return {
    name, derivedFrom: origin, mode: 'computed', source: 'srd',
    attackBonus: toHit.total, toHit, toHitDice: attackDice(['attack.all'], mods, data, target),
    damageRoll: hurts?.dice ?? '', damageType: hurts?.type ?? '', damage: breakdown([]),
    range: GEAR_VIALS[flask].throwFt, properties: ['improvised'], ability: 'dex', proficient, riders: [],
    ...(crit && { critRange: crit }),
  };
}

/** The net (SRD 5.1, "Weapons" table): a martial ranged weapon that deals no damage; a hit restrains (services/hitFollowUps.ts). */
function netAttack(name: string, origin: AttackOrigin, proficient: boolean, magic: number, mods: readonly SourcedModifier[], data: unknown, target?: AttackTarget): DerivedAttack {
  const { normal, long } = NET.rangeFt;
  const built = build({ name, origin, source: 'srd', ranged: true, ability: 'dex', proficient, magic, dice: '', damageType: 'piercing', range: long, properties: ['special', 'thrown', `range ${normal}/${long}`] }, mods, data, [], target);
  // One attack with it however many the character has (NET): no "2 per action" on its row.
  delete built.attacksPerAction;
  return { ...built, damageRoll: '', damageType: '', damage: breakdown([]) };
}

/**
 * The flask a sheet's attack of this name throws: the first row of the name that holds one, `index` null where none does.
 * Null for any other attack, and where a stored attack row stands in the place of the worked-out one: that one is the table's own.
 */
export function carriedFlask(sheet: unknown, attack: string): { flask: ThrownFlask; index: number | null } | null {
  const flask = thrownFlaskOf(attack);
  if (!flask) return null;
  const data = rec(sheet);
  const stored = list(data.attacks).map(rec) as StoredAttackRow[];
  const index = list(data.inventory).map(rec).findIndex((row) => sameName(named(row.name), attack) && holdsSome(row));
  return storedFor(stored, attack, index < 0 ? {} : { inventoryIndex: index }) ? null : { flask, index: index < 0 ? null : index };
}

/**
 * The attacks the sheet works out: one per equipped weapon (attuned where it
 * asks), one per flask carried, equipped or not (flaskAttack; two rows of one name are one), then one per feature attack, in that order. A weapon's dice and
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
 * Riders are listed, each `on` or off (AttackRider), and never in
 * `damageRoll`: attackDamage adds those that are on.
 * Every row carries the critical range the features give (`critRange`,
 * isCriticalHit), and each row made with the Attack action the number of
 * attacks it allows (`attacksPerAction`). An unarmed strike a feature makes
 * magical lists "magical (<feature>)" among its properties.
 * With a light melee weapon in each hand (fifthEdition.ts equipPlaces) the
 * one in the off hand also gives the bonus-action attack, two of one row too.
 */
export function deriveAttacks(sheet: unknown, mods: readonly SourcedModifier[], library?: ReadonlyArray<LibraryWeapon | null | undefined>, options: DeriveOptions = {}): DerivedAttack[] {
  const data = rec(sheet);
  const stored = list(data.attacks).map(rec) as StoredAttackRow[];
  const riders = ridersOf(mods, sheet, options.target);
  const out: DerivedAttack[] = [];

  // A shield in use (worn as the Armor Class reads it, or a library shield) leaves no hand for a second weapon.
  const shield = !sheetTags(sheet).noShield || list(data.inventory).some((raw, i) => {
    const row = rec(raw);
    return row.equipped && !(row.requiresAttunement && !row.attuned) && library?.[i]?.kind === 'shield';
  });
  const twoWeapon = mods.some(({ modifier: m }) => m.kind === 'offhandAbility');
  // Martial Arts and the like: the attack that lends its ability choice and die to monk weapons.
  const tags = sheetTags(sheet);
  const monkMod = mods.find(({ modifier: m }) => m.kind === 'attack' && m.attack.monkWeapons && holds(m.attack.when, tags));
  const monk = monkMod?.modifier.kind === 'attack' ? monkMod.modifier.attack : undefined;
  const weapons = list(data.inventory).map((raw, index) => {
    const row = rec(raw);
    const name = named(row.name);
    if (!name || !row.equipped || (row.requiresAttunement && !row.attuned)) return null;
    const item = library?.[index];
    // The library item first, then the weapon data the row was given with (rowWeaponStats), then the SRD table by name.
    const fromLibrary = (item ? libraryWeaponStats(item) : undefined) ?? rowWeaponStats(row);
    const stats = fromLibrary ?? srdWeaponByName(name);
    return stats ? { row, name, item, fromLibrary, stats } : null;
  });
  // A linked weapon whose row keeps no data of its own (from before rows did) takes its hand as its library item says.
  const { main, off: inOff } = equipPlaces(list(data.inventory).map((raw, i) => (library?.[i]?.kind === 'weapon' ? { ...itemRowData(library[i]), ...rec(raw) } : raw)));
  const marks = markedWeapons(sheet);
  // Where no magic works, a magic weapon is the plain one (antimagic.ts).
  const quiet = mods.some(({ modifier: k }) => k.kind === 'knack' && k.does === 'noMagic');
  const anyMelee = mods.some(({ modifier: m }) => m.kind === 'offhandAnyMelee');
  const light = (index: number | null) => {
    const weapon = index === null ? undefined : weapons[index];
    if (!weapon || weapon.stats.ranged) return false;
    return weapon.stats.properties.includes('light') || (anyMelee && weapon.row.hands !== 2 && !weapon.stats.properties.includes('two-handed'));
  };
  const offHand = !shield && light(main) && light(inOff) ? inOff : null;
  weapons.forEach((weapon, index) => {
    if (!weapon) return;
    const { row, name, item, fromLibrary, stats } = weapon;
    const libraryItemId = typeof row.libraryItemId === 'string' && row.libraryItemId ? row.libraryItemId : undefined;
    const origin: AttackOrigin = { inventoryIndex: index, ...(libraryItemId && { libraryItemId }) };
    const bothHands = row.hands === 2 && !!stats.versatile;
    const magic = quiet && isMagicRow(row) ? 0 : weaponBonus(name, item ?? { bonus: typeof row.bonus === 'number' ? row.bonus : null });
    const as = weaponAsOf(mods, sheet, index, { name, properties: stats.properties, magic: weaponHitTraits(name, stats.properties, magic).magical || row.requiresAttunement === true });
    if (as.finesse && !stats.properties.includes('finesse')) stats.properties.push('finesse');
    const finesse = stats.properties.includes('finesse');
    const isMonkWeapon = !!monk && (!!as.monk || !stats.ranged && (tableName(name) === 'shortsword' || (stats.category === 'simple' && !stats.properties.some((p) => p === 'two-handed' || p === 'heavy'))));
    const monkAbilities = isMonkWeapon && !stats.ranged ? monk.abilities.filter(isAbilityKey) : [];
    const abilities: AbilityKey[] = monkAbilities.length ? monkAbilities : finesse ? ['str', 'dex'] : [stats.ranged ? 'dex' : 'str'];
    const ability = bestAbility(sheet, [...abilities, ...as.abilities.map((a) => a.key)]);
    const abilityFrom = abilities.includes(ability) ? undefined : as.abilities.find((a) => a.key === ability)?.from;
    // The monk die replaces the weapon's own die (and its versatile one) where it is higher.
    const monkDie = isMonkWeapon ? featureDie(monk, sheet) : undefined;
    const higher = (own: string | undefined): string | undefined => (own && monkDie && /^1d\d+$/.test(own) && monkDie.count === 1 && monkDie.sides > Number(own.slice(2)) ? `1d${monkDie.sides}` : own);
    const ownDice = bothHands && stats.versatile ? stats.versatile : stats.damage;
    const reach = stats.properties.includes('reach') ? 10 : 5;
    const of = (rowName: string, rowOrigin: AttackOrigin, more: Partial<Build> = {}): Build => ({
      name: rowName,
      origin: rowOrigin,
      source: fromLibrary ? 'library' : 'srd',
      ranged: stats.ranged,
      ability,
      ...(abilityFrom && { abilityFrom }),
      // "You are proficient with it while you wield it" (SRD 5.1, Pact of the Blade).
      proficient: options.proficient?.(row, index) !== false || (marks.pactWeapon === index && mods.some(({ modifier: m }) => m.kind === 'magicStrikes' && m.onWeapon === 'pactWeapon')),
      magic,
      // A versatile weapon held in both hands (the row's Two-handed switch, `hands`) rolls its two-handed dice.
      dice: higher(ownDice)!,
      ...(monkDie && higher(ownDice) !== ownDice && { dieFrom: `${monkMod!.source.name} (d${monkDie.sides})` }),
      damageType: stats.damageType,
      range: stats.ranged ? stats.range?.normal ?? reach : reach,
      properties: [
        ...stats.properties.map((p) => (p === 'thrown' && stats.range ? `thrown (${stats.range.normal}/${stats.range.long})` : p)),
        ...(stats.ranged && stats.range ? [`range ${stats.range.normal}/${stats.range.long}`] : []),
        ...(as.monk && isMonkWeapon ? [`Monk (${as.monk})`] : []),
        ...(firesOnlyMagic(sheet, name, stats.properties) ? [MAGIC_AMMUNITION] : []),
      ],
      versatile: bothHands ? undefined : higher(stats.versatile),
      ...(bothHands && { oneHanded: higher(stats.damage) }),
      ...more,
    });
    if (!storedFor(stored, name, origin)) out.push(build(of(name, origin), mods, sheet, riders, options.target));
    if (index !== offHand) return;
    const offName = `${name} (${OFF_HAND})`;
    const offOrigin: AttackOrigin = { ...origin, feature: OFF_HAND };
    if (storedFor(stored, offName, offOrigin)) return;
    const off = of(offName, offOrigin, { offHand: { ability: twoWeapon }, versatile: undefined });
    out.push(build({ ...off, properties: [...off.properties, 'bonus action'] }, mods, sheet, riders, options.target));
  });

  list(data.inventory).forEach((raw, index) => {
    const row = rec(raw);
    const name = named(row.name);
    const origin: AttackOrigin = { inventoryIndex: index, ...(typeof row.libraryItemId === 'string' && row.libraryItemId && { libraryItemId: row.libraryItemId }) };
    if (name && isNet(name) && row.equipped && !(row.requiresAttunement && !row.attuned) && !storedFor(stored, name, origin)) {
      const magic = quiet && isMagicRow(row) ? 0 : weaponBonus(name, library?.[index] ?? { bonus: typeof row.bonus === 'number' ? row.bonus : null });
      out.push(netAttack(name, origin, options.proficient?.(row, index) !== false, magic, mods, sheet, options.target));
    }
    const flask = name && holdsSome(row) ? thrownFlaskOf(name) : null;
    if (!flask || out.some((o) => sameName(o.name, name)) || carriedFlask(sheet, name)?.index !== index) return;
    out.push(flaskAttack(name, flask, origin, mods, sheet, options.target));
  });

  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'attack' || !holds(m.attack.when, tags)) continue;
    const attack = m.attack;
    const name = named(attack.name);
    const origin: AttackOrigin = { feature: source.name };
    if (!name || out.some((o) => o.derivedFrom.feature === source.name && sameName(o.name, name)) || storedFor(stored, name, origin)) continue;
    const spells = attack.casting && sheetSpellsNamed(sheet, { name: source.name });
    const cast = spells && sheetSpellAbility(withNamedSpellAbility(sheet, spells, spells.map(() => attack.casting)));
    const abilities = cast ? [cast] : (attack.abilities ?? []).filter(isAbilityKey);
    const die = featureDie(attack, sheet);
    if (!abilities.length || !die) continue;
    const row = build({
      name,
      origin,
      source: 'feature',
      ranged: typeof attack.range === 'number' && attack.range > 10,
      ability: bestAbility(sheet, abilities),
      proficient: true,
      magic: 0,
      // A die of one side is a flat number, as a plain unarmed strike's 1 is.
      dice: die.sides === 1 ? String(die.count) : `${die.count}d${die.sides}`,
      damageType: attack.damageType,
      range: typeof attack.range === 'number' ? attack.range : 5,
      properties: [...(attack.properties ?? []), ...(attack.bonusAction ? ['bonus action'] : [])],
      // shortcut: every attack a spell gives counts as a spell attack, as the SRD's only one does; give the modifier a flag once a mapped spell grants a weapon.
      spellAttack: source.kind === 'spell',
    }, mods, sheet, riders, options.target);
    if (attack.wholeAction || attack.bonusAction) delete row.attacksPerAction;
    out.push(row);
  }

  // Everyone can strike unarmed (a feature's Unarmed Strike, or a stored row of that name, stands in its place).
  const unarmed: AttackOrigin = { feature: UNARMED_STRIKE };
  if (!out.some((o) => sameName(o.name, UNARMED_STRIKE)) && !storedFor(stored, UNARMED_STRIKE, unarmed)) {
    out.push(build({ name: UNARMED_STRIKE, origin: unarmed, source: 'srd', ranged: false, ability: 'str', proficient: true, magic: 0, dice: '1', damageType: 'bludgeoning', range: 5, properties: [] }, mods, sheet, riders, options.target));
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
