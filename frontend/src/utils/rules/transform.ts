// Added for Mistwarden on 2026-12-18.
/**
 * rules/transform.ts
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — these two copies must stay byte-for-byte identical:
 *   frontend/src/utils/rules/transform.ts
 *   backend/src/utils/rules/transform.ts
 * ---------------------------------------------------------------------------
 * The server keeps and checks the form; the sheet will show the same values.
 * A parity test in the backend suite (__tests__/transform.test.ts) compares
 * the two files. Edit one, copy it to the other.
 *
 * A creature that takes another creature's shape: a feature use (Wild Shape)
 * or a spell (Polymorph, True Polymorph, Shapechange, Animal Shapes). The
 * generic building block; the server keeps a form on the sheet
 * (services/transform.ts).
 *
 * - Two layers of hit points. The form's (`hp.form`) sit on top of the
 *   character's own, which nothing touches while it lasts. Damage takes the
 *   form's first; what goes past 0 carries over to the character's own and
 *   the form ends (formDamage). Healing heals the form.
 * - The values: Strength, Dexterity and Constitution, Armor Class, speeds and
 *   attacks are the form's. Intelligence, Wisdom and Charisma are the
 *   character's own where the rule keeps the mind (`mind: 'own'`, a feature)
 *   and the form's where it does not (`mind: 'form'`, the spells but
 *   Shapechange; Animal Shapes keeps these three scores and nothing else,
 *   `ownScores`).
 *   Saves and skills: with `keepsProficiencies`, the character's own
 *   proficiencies on the form's scores, or the form's printed bonus where it
 *   is higher (formView).
 * - The form's page (formView): the creature's stat block as printed
 *   (`printed`, the fields a stat block shows, never the DM's notes) and its
 *   attacks as the sheet's rows (`attacks`, formAttacks: the actions that
 *   roll to hit; the rest stays text in `printed`). Its Armor Class counts
 *   the effects on the character as a creature's does (effects/npcStat.ts).
 * - The limits a feature puts on the form (challenge rating, creature type,
 *   speeds, hours) are parameters of its mapping (`transform`,
 *   effects/srdFeatures.ts TransformLimits), read by class level, so an
 *   instance's mapping of another feature can raise them. Never a table here.
 *
 * Rules text: SRD 5.1, Classes: Druid (Wild Shape); Spells: Polymorph,
 * True Polymorph, Shapechange, Animal Shapes. The PR that added this lists each rule with its source.
 */

import { abilityModifier, parseChallengeRating, sheetClassLevel, FIFTH_EDITION_SKILLS, type BreakdownTerm } from './fifthEdition';
import { npcSpeedOf, npcStatValue, npcWalkSpeed } from './effects/npcStat';
import { replacedFeatures, type SourcedModifier } from './effects/evaluate';
import { readDamageType } from './effects/res';
import { magicWeaponsTrait } from './effects/attacks';
import type { TransformLimits, TransformSpeed } from './effects/srdFeatures';

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = (typeof ABILITIES)[number];
const SHEET_ABILITY: Record<Ability, string> = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' };
const PHYSICAL: readonly Ability[] = ['str', 'dex', 'con'];

/** Whether the sheet has Archdruid (SRD 5.1, Druid 20), unless an optional feature took its place. */
export const isArchdruid = (sheet: unknown): boolean => sheetClassLevel(sheet, 'druid') >= 20 && !replacedFeatures(sheet).has('druid:archdruid');
/** Archdruid: Wild Shape an unlimited number of times. */
export const wildShapeUnlimited = isArchdruid;

/** One round is six seconds: an hour is 600 rounds (SRD 5.1, Combat: The Order of Combat). */
export const ROUNDS_PER_HOUR = 600;

/** What started a form: a feature's use, or a spell. */
export type FormSourceKind = 'feature' | 'spell';

/** How a form reads the character under it, by what started it. */
export interface TransformRule {
  /** Intelligence, Wisdom and Charisma: the character's own, or the form's. */
  mind: 'own' | 'form';
  /** Intelligence, Wisdom and Charisma stay the character's own though the rest is the form's (`mind: 'form'`): Animal Shapes. */
  ownScores?: true;
  /** The character keeps its skill and save proficiencies beside the form's, the higher bonus counting. */
  keepsProficiencies: boolean;
  /** Rounds the form lasts at most; null for no clock. */
  rounds: number | null;
  /** Held by the caster's concentration. */
  concentration: boolean;
  /** Held for its whole duration, it lasts until dispelled. */
  permanentAfterFull: boolean;
  /** The highest challenge rating the form may have; null for no limit. */
  maxCr: number | null;
  /** The creature types it may be ("beast"); empty for any. */
  types: string[];
  /** Creature types it may never be ("construct"). */
  notTypes?: readonly string[];
  /** The largest size it may have; a creature whose size is not known passes. */
  maxSize?: CreatureSize;
  /** Speeds the form may not have. */
  noSpeeds: TransformSpeed[];
}

const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'] as const;
export type CreatureSize = (typeof SIZES)[number];

/**
 * A spell that transforms, as the SRD 5.1 text gives it: its duration
 * (concentration, up to 1 hour), whose mind the form has ("The target's game
 * statistics, including mental ability scores, are replaced by the
 * statistics of the chosen beast"), and the highest challenge rating: read
 * against the target (`crAtMost: 'level'`: "equal or less than the target's
 * (or the target's level, if it doesn't have a challenge rating)"), or one
 * number for every target.
 */
export interface TransformSpell {
  /** The spell's level: what Dispel Magic checks the row against (effects/dispel.ts). */
  level: number;
  rounds: number;
  concentration: boolean;
  types: string[];
  notTypes?: readonly string[];
  maxSize?: CreatureSize;
  crAtMost: 'level' | number;
  permanentAfterFull: boolean;
  /** "The spell has no effect on a shapechanger or a creature with 0 hit points." */
  noEffectAtZero: boolean;
  /** Its caster alone ("You assume the form of"), who keeps mind, features and proficiencies. */
  self?: true;
  /** TransformRule `ownScores`. */
  ownScores?: true;
}

/** SRD 5.1 Spells. Lower-case names; a spell not here transforms nothing. */
export const SRD_TRANSFORM_SPELLS: Readonly<Record<string, TransformSpell>> = {
  polymorph: { level: 4, rounds: ROUNDS_PER_HOUR, concentration: true, types: ['beast'], crAtMost: 'level', permanentAfterFull: false, noEffectAtZero: true },
  'true polymorph': { level: 9, rounds: ROUNDS_PER_HOUR, concentration: true, types: [], crAtMost: 'level', permanentAfterFull: true, noEffectAtZero: true },
  // "The creature can't be a construct or an undead, and you must have seen the sort of creature at least once": what was seen is the table's word.
  shapechange: { level: 9, rounds: ROUNDS_PER_HOUR, concentration: true, types: [], notTypes: ['construct', 'undead'], crAtMost: 'level', permanentAfterFull: false, noEffectAtZero: false, self: true },
  // "Any number of willing creatures ... a beast with a size of Large or smaller and a challenge rating of 4 or lower"; up to 24 hours.
  'animal shapes': { level: 8, rounds: 24 * ROUNDS_PER_HOUR, concentration: true, types: ['beast'], maxSize: 'Large', crAtMost: 4, permanentAfterFull: false, noEffectAtZero: false, ownScores: true },
};

/** The transforming spell of this name, or null. */
export const transformSpell = (name: string | null | undefined): TransformSpell | null => {
  const key = (name ?? '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SRD_TRANSFORM_SPELLS, key) ? SRD_TRANSFORM_SPELLS[key] : null;
};

/** The rule of a spell on a target of `targetLevel` (its CR or level). */
export function spellRule(spell: TransformSpell, targetLevel: number): TransformRule {
  return {
    mind: spell.self ? 'own' : 'form', keepsProficiencies: spell.self === true, ...(spell.ownScores && { ownScores: true as const }),
    rounds: spell.rounds, concentration: spell.concentration, permanentAfterFull: spell.permanentAfterFull,
    maxCr: spell.crAtMost === 'level' ? targetLevel : spell.crAtMost, types: spell.types, noSpeeds: [],
    ...(spell.notTypes && { notTypes: spell.notTypes }), ...(spell.maxSize && { maxSize: spell.maxSize }),
  };
}

/** One feature's limits as the sheet's class level reads them; null where the feature says nothing of it. */
export interface LimitsAtLevel { maxCr: number | null; types: string[] | null; noSpeeds: TransformSpeed[] | null; hours: number | null }

/** The step of `steps` the class level has reached: the last whose `level` it is at or above. */
const stepAt = <T extends { level: number }>(steps: readonly T[] | undefined, level: number): T | undefined =>
  [...(steps ?? [])].sort((a, b) => a.level - b.level).filter((s) => level >= s.level).pop();

/** A feature's limits at class level `level`. */
export function limitsAtLevel(limits: TransformLimits, level: number): LimitsAtLevel {
  const cr = stepAt(limits.maxCr, level)?.cr;
  return {
    maxCr: typeof cr === 'number' ? cr : null,
    types: limits.types?.length ? limits.types : null,
    noSpeeds: limits.noSpeed ? limits.noSpeed.filter((g) => level < g.below).map((g) => g.speed) : null,
    hours: limits.hoursDivisor ? Math.floor(level / limits.hoursDivisor) : null,
  };
}

/**
 * Several features' limits on one shape (a class feature and a subclass's that
 * widens it), each counting only where it says something: the highest
 * challenge rating, every type any of them allows, only the speeds every one
 * that names speeds still forbids, the longest hours. One alone stands as it is.
 */
export function widestLimits(all: readonly LimitsAtLevel[]): LimitsAtLevel | null {
  if (all.length === 0) return null;
  const stated = <T>(pick: (l: LimitsAtLevel) => T | null): T[] => all.map(pick).filter((v): v is T => v !== null);
  const crs = stated((l) => l.maxCr);
  const types = stated((l) => l.types);
  const gates = stated((l) => l.noSpeeds);
  const hours = stated((l) => l.hours);
  return {
    maxCr: crs.length ? Math.max(...crs) : null,
    types: types.length ? [...new Set(types.flat())] : null,
    noSpeeds: gates.length ? gates.reduce((left, g) => left.filter((s) => g.includes(s))) : null,
    hours: hours.length ? Math.max(...hours) : null,
  };
}

/** The rule of a feature use from its limits: what no feature limits is open. */
export function featureRule(limits: LimitsAtLevel): TransformRule {
  return {
    mind: 'own', keepsProficiencies: true, rounds: limits.hours === null ? null : limits.hours * ROUNDS_PER_HOUR,
    concentration: false, permanentAfterFull: false, maxCr: limits.maxCr, types: limits.types ?? [], noSpeeds: limits.noSpeeds ?? [],
  };
}

// ── The creature chosen ──

/** What the rules read of a creature from the library. */
export interface FormCreature {
  name: string;
  challengeRating?: string | number | null;
  creatureType?: string | null;
  statBlock: unknown;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The size word a creature type starts with ("Large beast"). */
const sizeWord = (type: string): CreatureSize | undefined => SIZES.find((s) => new RegExp(`^${s}\\b`, 'i').test(type.trim()));

/** Why `creature` cannot be taken under `rule`, or null where it can. */
export function formRefusal(creature: FormCreature, rule: TransformRule): string | null {
  const block = rec(creature.statBlock);
  if (num(block.hpMax) === null || num(block.hpMax)! < 1) return `${creature.name} has no hit points to take`;
  if (!isRec(block.abilities)) return `${creature.name} has no ability scores`;
  const type = String(creature.creatureType ?? block.creatureType ?? '').toLowerCase();
  if (rule.types.length && !rule.types.some((t) => new RegExp(`\\b${t.toLowerCase()}\\b`).test(type))) return `${creature.name} is not a ${rule.types.join(' or ')}`;
  const barredType = rule.notTypes?.find((t) => new RegExp(`\\b${t}\\b`).test(type));
  if (barredType) return `${creature.name} is a ${barredType}`;
  const size = sizeWord(type);
  if (rule.maxSize && size && SIZES.indexOf(size) > SIZES.indexOf(rule.maxSize)) return `${creature.name} is larger than ${rule.maxSize}`;
  if (rule.maxCr !== null) {
    const cr = parseChallengeRating(creature.challengeRating ?? (block.challengeRating as string | undefined));
    if (cr === null) return `${creature.name} has no challenge rating to check`;
    if (cr > rule.maxCr) return `${creature.name} is challenge ${creature.challengeRating ?? block.challengeRating}, above the ${crText(rule.maxCr)} allowed`;
  }
  const speed = block.speed;
  const barred = rule.noSpeeds.find((s) => (npcSpeedOf(speed, s) ?? 0) > 0);
  if (barred) return `${creature.name} has a ${SPEED_WORDS[barred]} speed, not allowed yet`;
  return null;
}

const SPEED_WORDS: Record<TransformSpeed, string> = { fly: 'flying', swim: 'swimming', climb: 'climbing', burrow: 'burrowing' };
const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** 0.25 → "1/4". */
export const crText = (cr: number): string => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr));

// ── The two layers of hit points ──

/** A form's hit points, as the sheet keeps them in `hp.form`. */
export interface FormHitPoints { current: number; maximum: number }

/**
 * Damage `amount` (1 or more) to a character in a form: the form's hit points
 * take it, and what goes past 0 is `through`, for the character's own; the
 * form ends at 0 (`ended`). SRD 5.1 Wild Shape: "When you revert to your
 * normal form, you return to the number of hit points you had before you
 * transformed. However, if you revert as a result of dropping to 0 hit points,
 * any excess damage carries over to your normal form."
 */
export function formDamage(form: FormHitPoints, amount: number): { form: FormHitPoints; through: number; ended: boolean } {
  const left = Math.max(0, form.current);
  const taken = Math.min(left, amount);
  const current = left - taken;
  return { form: { ...form, current }, through: amount - taken, ended: current <= 0 };
}

/** Healing `amount` to a form: up to its maximum. */
export function formHealing(form: FormHitPoints, amount: number): FormHitPoints {
  return { ...form, current: Math.min(form.maximum, Math.max(0, form.current) + amount) };
}

// ── The form's page: the stat block as printed, its attacks as the sheet's rows ──

/** An entry of a stat block's list: a trait, an action. */
export interface FormEntry { name: string; description: string }

/**
 * The creature's stat block as printed, for the form's page: the fields a stat block shows (the hit points aside, which
 * are the form's own on the sheet). Never its `notes` (the DM's). `size` is the size word its type starts with
 * ("Large beast"); `creatureType` and `challengeRating` fall back to the library row's.
 */
export interface FormPrinted {
  ac?: number;
  armorDescription?: string;
  hpMax?: number;
  hitDice?: string;
  speed?: string;
  abilities?: Partial<Record<Ability, number>>;
  savingThrows?: Record<string, number>;
  skills?: Record<string, number>;
  damageVulnerabilities?: string;
  damageResistances?: string;
  damageImmunities?: string;
  conditionImmunities?: string;
  senses?: string;
  languages?: string;
  challengeRating?: string;
  xp?: number;
  size?: string;
  creatureType?: string;
  alignment?: string;
  traits?: FormEntry[];
  actions?: FormEntry[];
  bonusActions?: FormEntry[];
  reactions?: FormEntry[];
  legendaryActions?: FormEntry[];
  legendaryDescription?: string;
}

/** One part of a hit's damage: "2d6" of "poison". The type is null where it is no damage type the rules know. */
export interface FormDamagePart { expression: string; type: string | null }

/**
 * An attack of the form as a row of the sheet (the shape of the 5E sheet's attack rows, types/game-systems/fifthEdition.ts
 * FifthEditionAttack). Read from an action that rolls to hit: its bonus; its reach in feet as `range`, or a ranged
 * attack's normal range with "Range 150/600" in `properties` (a thrown one: "Thrown (range 20/60)"), as
 * effects/attacks.ts attackReach reads them; the first damage part as `damageRoll` and `damageType`, every part in
 * `damageParts`; a versatile "or ... if used with two hands" as the "Two-handed" line of `additionalDamage` beside
 * "Versatile"; what the hit does besides damage (a grapple, a save) as text in `notes`. `kind`: a bonus action's or a
 * reaction's (an action's has none).
 */
export interface FormAttack {
  name: string;
  kind?: 'bonus' | 'reaction';
  attackBonus: number;
  damageRoll?: string;
  damageType?: string;
  range?: number;
  properties?: string[];
  additionalDamage?: Array<{ label: string; damageRoll: string; damageType: string }>;
  damageParts?: FormDamagePart[];
  notes?: string;
}

const PRINTED_TEXT = ['armorDescription', 'hitDice', 'speed', 'damageVulnerabilities', 'damageResistances', 'damageImmunities', 'conditionImmunities', 'senses', 'languages', 'alignment', 'legendaryDescription'] as const;
const PRINTED_LISTS = ['traits', 'actions', 'bonusActions', 'reactions', 'legendaryActions'] as const;

/** The well-formed entries of a stat block's list: a name, and the description ('' where it has none). */
const entries = (v: unknown): FormEntry[] => (Array.isArray(v) ? v : []).flatMap((e) => {
  const entry = rec(e);
  return typeof entry.name === 'string' ? [{ name: entry.name, description: typeof entry.description === 'string' ? entry.description : '' }] : [];
});
const numbers = (v: unknown): Record<string, number> | undefined => {
  const out = Object.fromEntries(Object.entries(rec(v)).filter(([, n]) => num(n) !== null)) as Record<string, number>;
  return Object.keys(out).length ? out : undefined;
};
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v : undefined);

/** The fields of a stat block the form reads (printed, its values, its defenses), read loosely: only what it has, so an imported block missing fields gives fewer. */
function pickedBlock(statBlock: unknown): Omit<FormPrinted, 'size'> {
  const block = rec(statBlock);
  const out: FormPrinted = {};
  if (num(block.ac) !== null) out.ac = block.ac as number;
  if (num(block.hpMax) !== null) out.hpMax = block.hpMax as number;
  for (const key of PRINTED_TEXT) { const t = text(block[key]); if (t !== undefined) out[key] = t; }
  const abilities = numbers(block.abilities);
  if (abilities) out.abilities = abilities;
  const saves = numbers(block.savingThrows);
  if (saves) out.savingThrows = saves;
  const skills = numbers(block.skills);
  if (skills) out.skills = skills;
  const cr = text(block.challengeRating) ?? (num(block.challengeRating) !== null ? String(block.challengeRating) : undefined);
  if (cr !== undefined) out.challengeRating = cr;
  if (num(block.xp) !== null) out.xp = block.xp as number;
  const type = text(block.creatureType);
  if (type !== undefined) out.creatureType = type;
  for (const key of PRINTED_LISTS) { const list = entries(block[key]); if (list.length) out[key] = list; }
  return out;
}

/** The creature's stat block as printed (FormPrinted): the picked fields, its type and challenge rating from the library row where the block lacks them, and the size word its type starts with. */
export function formPrinted(creature: FormCreature): FormPrinted {
  const out: FormPrinted = pickedBlock(creature.statBlock);
  if (out.challengeRating === undefined && creature.challengeRating != null && String(creature.challengeRating).trim() !== '') out.challengeRating = String(creature.challengeRating);
  if (out.creatureType === undefined) { const type = text(creature.creatureType); if (type !== undefined) out.creatureType = type; }
  const size = out.creatureType && sizeWord(out.creatureType);
  if (size) out.size = size;
  return out;
}

/**
 * The copy of its creature a form keeps on the sheet (services/transform.ts StoredForm.creature), for when the library
 * no longer has it: its type and challenge rating, and of its stat block only what the form's page, its values and its
 * defenses read (the fields of FormPrinted). Nothing else of the library row: its notes, its picture, a lair, a key the
 * rules do not know. Read from anything (a library row, a copy stored by an older version or restored from a backup);
 * null where it holds no stat block.
 */
export interface FormCreatureCopy { challengeRating: string | null; creatureType: string | null; statBlock: Omit<FormPrinted, 'size'> }

export function formCreatureCopy(raw: unknown): FormCreatureCopy | null {
  const r = rec(raw);
  if (!isRec(r.statBlock)) return null;
  const cr = text(r.challengeRating) ?? (num(r.challengeRating) !== null ? String(r.challengeRating) : null);
  return { challengeRating: cr ?? null, creatureType: text(r.creatureType) ?? null, statBlock: pickedBlock(r.statBlock) };
}

const DICE = String.raw`\d+d\d+(?:\s*[+-]\s*\d+)?`;
/** One damage part where it starts: "7 (2d4 + 2) piercing damage" or "1 piercing damage". */
const PART = String.raw`(?:\d+\s*\(\s*(${DICE})\s*\)|(\d+))\s+([a-z]+)\s+damage`;
const TWO_HANDS = new RegExp(String.raw`^,?\s+or\s+${PART}\s+if\s+used\s+with\s+two\s+hands(?:\s+to\s+make\s+a\s+melee\s+attack)?`, 'i');
const PLUS = new RegExp(String.raw`^,?\s+plus\s+${PART}`, 'i');
const FIRST = new RegExp(String.raw`^${PART}`, 'i');

/** "1d8+4" or "1d8 + 4" as the sheet writes it: "1d8 + 4". */
const spaced = (dice: string): string => dice.replace(/\s+/g, '').replace(/([+-])/g, ' $1 ');
const partOf = (m: RegExpExecArray) => {
  const dice = (m[1] ?? m[2]).replace(/\s+/g, '');
  return { expression: dice, roll: spaced(dice), type: readDamageType(m[3]), word: m[3].toLowerCase() };
};
const firstUpper = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** One action as a sheet row (FormAttack), or null where it rolls nothing to hit. */
function attackRow(entry: FormEntry, kind: 'action' | 'bonus' | 'reaction'): FormAttack | null {
  const description = entry.description;
  const bonus = /([+-])\s*(\d+)\s+to\s+hit/i.exec(description);
  if (!bonus) return null;
  const row: FormAttack = { name: entry.name, ...(kind !== 'action' && { kind }), attackBonus: Number(bonus[2]) * (bonus[1] === '-' ? -1 : 1) };
  const reach = /\breach\s+(\d+)\s*(?:ft|feet)/i.exec(description);
  // "range 150/600 ft.", or a single range ("range 120 ft."): that range both near and far, as attackReach reads a row with no long range.
  const range = /\brange\s+(\d+)(?:\s*\/\s*(\d+))?\s*(?:ft|feet)/i.exec(description);
  const properties: string[] = [];
  if (reach) {
    row.range = Number(reach[1]);
    if (range) properties.push(`Thrown (range ${range[1]}/${range[2] ?? range[1]})`);
  } else if (range) {
    row.range = Number(range[1]);
    if (range[2]) properties.push(`Range ${range[1]}/${range[2]}`);
  }
  const hit = /\bHit:\s*/i.exec(description);
  if (hit) {
    let rest = description.slice(hit.index + hit[0].length);
    const first = FIRST.exec(rest);
    if (first) {
      const parts = [partOf(first)];
      rest = rest.slice(first[0].length);
      for (;;) {
        const two = TWO_HANDS.exec(rest);
        if (two) {
          const p = partOf(two);
          properties.push('Versatile');
          row.additionalDamage = [{ label: 'Two-handed', damageRoll: p.roll, damageType: p.word }];
          rest = rest.slice(two[0].length);
          continue;
        }
        const plus = PLUS.exec(rest);
        if (!plus) break;
        parts.push(partOf(plus));
        rest = rest.slice(plus[0].length);
      }
      row.damageRoll = parts[0].roll;
      row.damageType = parts[0].word;
      row.damageParts = parts.map((p) => ({ expression: p.expression, type: p.type }));
    }
    const notes = rest.replace(/^[\s,.;]+/, '').replace(/^and\s+/i, '').trim();
    if (notes) row.notes = firstUpper(notes);
  }
  if (properties.length) row.properties = properties;
  return row;
}

/** The form's attacks as sheet rows: its actions, bonus actions and reactions that roll to hit, in that order. */
export function formAttacks(statBlock: unknown): FormAttack[] {
  const block = rec(statBlock);
  const lists = [['actions', 'action'], ['bonusActions', 'bonus'], ['reactions', 'reaction']] as const;
  return lists.flatMap(([key, kind]) => entries(block[key]).flatMap((e) => attackRow(e, kind) ?? []));
}

// ── The values in a form ──

export interface FormView {
  name: string;
  abilities: Record<Ability, { score: number; modifier: number; from: 'form' | 'own' }>;
  /** The form's Armor Class with the effects on the character (`mods` of formView); null where its stat block has none. */
  ac: number | null;
  /** What `ac` is made of: the stat block's, then each effect's term; empty where there is no Armor Class. */
  acTerms: BreakdownTerm[];
  speeds: { walk: number | null; fly: number | null; swim: number | null; climb: number | null; burrow: number | null };
  /** The form's actions, bonus actions and reactions as printed. */
  actions: Array<{ kind: 'action' | 'bonus' | 'reaction'; name: string; description: string }>;
  saves: Record<Ability, { bonus: number; proficient: boolean }>;
  skills: Record<string, { bonus: number; proficient: boolean }>;
  senses: string | null;
  /** The creature's stat block as printed (formPrinted). */
  printed: FormPrinted;
  /** Its attacks as the sheet's rows (formAttacks). */
  attacks: FormAttack[];
  /** The character's own save and skill proficiencies count beside the form's (Wild Shape), or not (the spells). */
  keepsProficiencies: boolean;
}

const ownScore = (sheet: unknown, a: Ability): number | null => num(rec(rec(rec(sheet).stats)[SHEET_ABILITY[a]]).score);

/**
 * A form's values over a 5E sheet, by the rule that started it. `mods`: what counts on the form's Armor Class, and makes a beast's attacks magical
 * (the caller's: services/transform.ts formSheetModifiers and the table's effects), added as on a creature's stat
 * block (effects/npcStat.ts npcStatValue); none, the printed Armor Class.
 */
export function formView(
  sheet: unknown, creature: FormCreature, rule: Pick<TransformRule, 'mind' | 'keepsProficiencies' | 'ownScores'>, proficiencyBonus: number,
  mods: readonly SourcedModifier[] = [],
): FormView {
  const block = rec(creature.statBlock);
  const printed = rec(block.abilities);
  const abilities = Object.fromEntries(ABILITIES.map((a) => {
    const own = (rule.mind === 'own' || rule.ownScores) && !PHYSICAL.includes(a) ? ownScore(sheet, a) : null;
    const score = own ?? num(printed[a]) ?? 10;
    return [a, { score, modifier: abilityModifier(score), from: own !== null ? 'own' : 'form' }];
  })) as FormView['abilities'];

  const printedSaves = rec(block.savingThrows);
  const ownSaves = rec(rec(sheet).savingThrows);
  const saves = Object.fromEntries(ABILITIES.map((a) => {
    const mod = abilities[a].modifier;
    const theirs = num(printedSaves[a]);
    const mine = rule.keepsProficiencies && rec(ownSaves[SHEET_ABILITY[a]]).proficient === true ? mod + proficiencyBonus : null;
    const best = Math.max(mod, theirs ?? -Infinity, mine ?? -Infinity);
    return [a, { bonus: best, proficient: theirs !== null || mine !== null }];
  })) as FormView['saves'];

  const printedSkills = rec(block.skills);
  const ownSkills = rec(rec(sheet).skills);
  const skills = Object.fromEntries(FIFTH_EDITION_SKILLS.map((s) => {
    const mod = abilities[s.ability as Ability].modifier;
    const theirs = num(printedSkills[s.key]);
    const own = rec(ownSkills[s.key]);
    const mine = rule.keepsProficiencies && own.proficient === true ? mod + proficiencyBonus * (own.expertise === true ? 2 : 1) : null;
    return [s.key, { bonus: Math.max(mod, theirs ?? -Infinity, mine ?? -Infinity), proficient: theirs !== null || mine !== null }];
  }));

  const speed = block.speed;
  const lists = [['actions', 'action'], ['bonusActions', 'bonus'], ['reactions', 'reaction']] as const;
  const actions = lists.flatMap(([key, kind]) => entries(block[key]).map((e) => ({ kind, ...e })));
  const ac = num(block.ac) === null ? null : npcStatValue({ ac: block.ac }, 'ac', mods);
  const beast = /\bbeast\b/i.test(creature.creatureType ?? '') ? mods.find(({ modifier: m }) => m.kind === 'magicStrikes' && m.of === 'beastForm') : undefined;
  // A feature of the character's on a beast's form, else the creature's own trait, which comes with its attacks.
  const magical = beast?.source.name ?? magicWeaponsTrait(block);
  return {
    name: creature.name,
    abilities,
    ac: ac?.value ?? null,
    acTerms: ac?.terms ?? [],
    speeds: { walk: npcWalkSpeed(speed), fly: npcSpeedOf(speed, 'fly'), swim: npcSpeedOf(speed, 'swim'), climb: npcSpeedOf(speed, 'climb'), burrow: npcSpeedOf(speed, 'burrow') },
    actions,
    saves,
    skills,
    senses: typeof block.senses === 'string' ? block.senses : null,
    printed: formPrinted(creature),
    attacks: formAttacks(block).map((a) => (magical ? { ...a, properties: [...(a.properties ?? []), `magical (${magical})`] } : a)),
    keepsProficiencies: rule.keepsProficiencies,
  };
}
