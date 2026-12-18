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
 * or a spell (Polymorph, True Polymorph). The generic building block; the
 * server keeps a form on the sheet (services/transform.ts).
 *
 * - Two layers of hit points. The form's (`hp.form`) sit on top of the
 *   character's own, which nothing touches while it lasts. Damage takes the
 *   form's first; what goes past 0 carries over to the character's own and
 *   the form ends (formDamage). Healing heals the form.
 * - The values: Strength, Dexterity and Constitution, Armor Class, speeds and
 *   attacks are the form's. Intelligence, Wisdom and Charisma are the
 *   character's own where the rule keeps the mind (`mind: 'own'`, a feature)
 *   and the form's where it does not (`mind: 'form'`, the spells).
 *   Saves and skills: with `keepsProficiencies`, the character's own
 *   proficiencies on the form's scores, or the form's printed bonus where it
 *   is higher (formView).
 * - The limits a feature puts on the form (challenge rating, creature type,
 *   speeds, hours) are parameters of its mapping (`transform`,
 *   effects/srdFeatures.ts TransformLimits), read by class level, so an
 *   instance's mapping of another feature can raise them. Never a table here.
 *
 * Rules text: SRD 5.1, Classes: Druid (Wild Shape); Spells: Polymorph,
 * True Polymorph. The PR that added this lists each rule with its source.
 */

import { abilityModifier, parseChallengeRating, FIFTH_EDITION_SKILLS } from './fifthEdition';
import { npcSpeedOf, npcWalkSpeed } from './effects/npcStat';
import type { TransformLimits, TransformSpeed } from './effects/srdFeatures';

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = (typeof ABILITIES)[number];
const SHEET_ABILITY: Record<Ability, string> = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' };
const PHYSICAL: readonly Ability[] = ['str', 'dex', 'con'];

/** One round is six seconds: an hour is 600 rounds (SRD 5.1, Combat: The Order of Combat). */
export const ROUNDS_PER_HOUR = 600;

/** What started a form: a feature's use, or a spell. */
export type FormSourceKind = 'feature' | 'spell';

/** How a form reads the character under it, by what started it. */
export interface TransformRule {
  /** Intelligence, Wisdom and Charisma: the character's own, or the form's. */
  mind: 'own' | 'form';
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
  /** Speeds the form may not have. */
  noSpeeds: TransformSpeed[];
}

/**
 * A spell that transforms, as the SRD 5.1 text gives it: its duration
 * (concentration, up to 1 hour), whose mind the form has ("The target's game
 * statistics, including mental ability scores, are replaced by the
 * statistics of the chosen beast"), and the highest challenge rating, read
 * against the target (`crAtMost: 'level'`: "equal or less than the target's
 * (or the target's level, if it doesn't have a challenge rating)").
 */
export interface TransformSpell {
  /** The spell's level: what Dispel Magic checks the row against (effects/dispel.ts). */
  level: number;
  rounds: number;
  concentration: boolean;
  types: string[];
  crAtMost: 'level';
  permanentAfterFull: boolean;
  /** "This spell has no effect on ... a creature with 0 hit points." */
  noEffectAtZero: boolean;
}

/** SRD 5.1 Spells. Lower-case names; a spell not here transforms nothing. */
export const SRD_TRANSFORM_SPELLS: Readonly<Record<string, TransformSpell>> = {
  polymorph: { level: 4, rounds: ROUNDS_PER_HOUR, concentration: true, types: ['beast'], crAtMost: 'level', permanentAfterFull: false, noEffectAtZero: false },
  'true polymorph': { level: 9, rounds: ROUNDS_PER_HOUR, concentration: true, types: [], crAtMost: 'level', permanentAfterFull: true, noEffectAtZero: true },
};

/** The rule of a spell on a target of `targetLevel` (its CR or level). */
export function spellRule(spell: TransformSpell, targetLevel: number): TransformRule {
  return {
    mind: 'form', keepsProficiencies: false, rounds: spell.rounds, concentration: spell.concentration,
    permanentAfterFull: spell.permanentAfterFull, maxCr: targetLevel, types: spell.types, noSpeeds: [],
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

/** Why `creature` cannot be taken under `rule`, or null where it can. */
export function formRefusal(creature: FormCreature, rule: TransformRule): string | null {
  const block = rec(creature.statBlock);
  if (num(block.hpMax) === null || num(block.hpMax)! < 1) return `${creature.name} has no hit points to take`;
  if (!isRec(block.abilities)) return `${creature.name} has no ability scores`;
  const type = String(creature.creatureType ?? block.creatureType ?? '').toLowerCase();
  if (rule.types.length && !rule.types.some((t) => new RegExp(`\\b${t.toLowerCase()}\\b`).test(type))) return `${creature.name} is not a ${rule.types.join(' or ')}`;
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

// ── The values in a form ──

export interface FormView {
  name: string;
  abilities: Record<Ability, { score: number; modifier: number; from: 'form' | 'own' }>;
  ac: number | null;
  speeds: { walk: number | null; fly: number | null; swim: number | null; climb: number | null; burrow: number | null };
  /** The form's actions, bonus actions and reactions as printed. */
  actions: Array<{ kind: 'action' | 'bonus' | 'reaction'; name: string; description: string }>;
  saves: Record<Ability, { bonus: number; proficient: boolean }>;
  skills: Record<string, { bonus: number; proficient: boolean }>;
  senses: string | null;
}

const ownScore = (sheet: unknown, a: Ability): number | null => num(rec(rec(rec(sheet).stats)[SHEET_ABILITY[a]]).score);

/** A form's values over a 5E sheet, by the rule that started it. */
export function formView(sheet: unknown, creature: FormCreature, rule: Pick<TransformRule, 'mind' | 'keepsProficiencies'>, proficiencyBonus: number): FormView {
  const block = rec(creature.statBlock);
  const printed = rec(block.abilities);
  const abilities = Object.fromEntries(ABILITIES.map((a) => {
    const own = rule.mind === 'own' && !PHYSICAL.includes(a) ? ownScore(sheet, a) : null;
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
  const actions = lists.flatMap(([key, kind]) => (Array.isArray(block[key]) ? (block[key] as unknown[]) : []).flatMap((e) => {
    const entry = rec(e);
    return typeof entry.name === 'string' ? [{ kind, name: entry.name, description: typeof entry.description === 'string' ? entry.description : '' }] : [];
  }));
  return {
    name: creature.name,
    abilities,
    ac: num(block.ac),
    speeds: { walk: npcWalkSpeed(speed), fly: npcSpeedOf(speed, 'fly'), swim: npcSpeedOf(speed, 'swim'), climb: npcSpeedOf(speed, 'climb'), burrow: npcSpeedOf(speed, 'burrow') },
    actions,
    saves,
    skills,
    senses: typeof block.senses === 'string' ? block.senses : null,
  };
}
