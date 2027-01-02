/**
 * rules/fifthEdition.ts
 * 5E rules maths: ability modifiers, proficiency bonus, the skill list,
 * and the inference used to read proficiency back out of a printed bonus.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — these two copies must stay byte-for-byte identical:
 *   frontend/src/utils/rules/fifthEdition.ts
 *   backend/src/utils/rules/fifthEdition.ts
 * ---------------------------------------------------------------------------
 * The frontend and backend are separate TypeScript projects with no shared
 * package, and the repo already hand-syncs types across the boundary (see
 * docs/GAME_SYSTEMS.md). A parity test in each project compares the two files
 * and fails on any difference, so drift breaks CI rather than silently changing
 * dice maths on one side only. Edit one, copy it to the other.
 *
 * Rules references: SRD 5.1, "Monsters" (proficiency bonus by challenge rating)
 * and SRD 5.1, "Ability Scores and Modifiers" (modifier derivation). Both were
 * checked against the published text rather than written from memory.
 */

// Evaluated at call time only: effects/ reads helpers from this module in turn.
import { plainRow } from './effects/antimagic';
import { acFloor, baseCandidates, modifiedStat, speedFactor, grantedProficiencyTerms, sheetModifiers, sheetRollReasons, statTerms, type SourcedModifier } from './effects/evaluate';
import { formulaValue, readFormula } from './effects/formula';
import { baseFeatureName, srdMappingByName } from './effects/srdFeatures';
import { DAMAGE_TYPES, SHEET_TAGS, STATE_KEY, WEAPON_MARKS, type ContextTag, type DamageType, type Formula, type SheetTag, type StateTag, type StatTarget, type WeaponMark } from './effects/model';
import { itemDisplayName, magicNameBonus, srdWeaponByName } from './effects/attacks';
import { carriedWeight, loadSpeedPenalty, type TableRules } from './tableRules';

// ---------------------------------------------------------------------------
// Abilities
// ---------------------------------------------------------------------------

/** The six ability keys, in the canonical stat-block order. */
export const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

export type AbilityKey = (typeof ABILITY_KEYS)[number];

export const ABILITY_LABELS: Record<AbilityKey, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

/**
 * Ability modifier: floor((score - 10) / 2).
 *
 * Handles odd and sub-10 scores the way the rules do — a score of 7 is -2, not
 * -1.5 truncated toward zero, which is why this uses floor rather than trunc.
 */
export function abilityModifier(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.floor((score - 10) / 2);
}

/** Render a modifier the way a stat block does: "+3", "0", "-1". */
export function formatModifier(mod: number): string {
  return mod >= 0 ? `+${mod}` : `${mod}`;
}

// ---------------------------------------------------------------------------
// Proficiency bonus
// ---------------------------------------------------------------------------

/**
 * Proficiency bonus bands. A monster's proficiency bonus is taken from its
 * challenge rating on exactly the same curve a character's is taken from level,
 * so a CR 7 monster and a 7th-level character both get +3.
 *
 * CR 0, 1/8, 1/4 and 1/2 all fall in the first band.
 */
export const PROFICIENCY_BANDS: ReadonlyArray<{ maxCr: number; bonus: number }> = [
  { maxCr: 4, bonus: 2 },
  { maxCr: 8, bonus: 3 },
  { maxCr: 12, bonus: 4 },
  { maxCr: 16, bonus: 5 },
  { maxCr: 20, bonus: 6 },
  { maxCr: 24, bonus: 7 },
  { maxCr: 28, bonus: 8 },
  { maxCr: 30, bonus: 9 },
];

/** Lowest proficiency bonus in the game — the fallback when CR is unknown. */
export const MIN_PROFICIENCY_BONUS = 2;

/** Highest proficiency bonus in the game (CR 29-30). */
export const MAX_PROFICIENCY_BONUS = 9;

/**
 * Parse a challenge rating as written in a stat block into a number.
 *
 * Accepts "0", "1/8", "1/4", "1/2", "5", "21", and tolerates surrounding
 * whitespace. Returns null for anything unparseable (including "—", which some
 * sources use for creatures without a CR) so callers can decide the fallback.
 */
export function parseChallengeRating(cr: string | number | null | undefined): number | null {
  if (typeof cr === 'number') return Number.isFinite(cr) ? cr : null;
  if (!cr) return null;

  const trimmed = String(cr).trim();
  if (!trimmed) return null;

  const fraction = trimmed.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fraction) {
    const denominator = Number(fraction[2]);
    if (denominator === 0) return null;
    return Number(fraction[1]) / denominator;
  }

  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/**
 * Proficiency bonus for a monster of the given challenge rating.
 *
 * Unknown or unparseable CRs fall back to +2 rather than throwing: a stat block
 * with no CR is common (homebrew, imported NPCs) and the lowest bonus is the
 * least surprising default.
 */
export function proficiencyBonusForCR(cr: string | number | null | undefined): number {
  const parsed = parseChallengeRating(cr);
  if (parsed === null) return MIN_PROFICIENCY_BONUS;

  for (const band of PROFICIENCY_BANDS) {
    if (parsed <= band.maxCr) return band.bonus;
  }
  return MAX_PROFICIENCY_BONUS;
}

/**
 * Proficiency bonus for a character of the given level. Shares the CR curve —
 * kept here so the relationship is visible in one place rather than implied.
 */
export function proficiencyBonusForLevel(level: number): number {
  if (!Number.isFinite(level) || level < 1) return MIN_PROFICIENCY_BONUS;
  return proficiencyBonusForCR(Math.min(level, 30));
}

/**
 * Every challenge rating a 5e creature can have, in order.
 *
 * Offered as a fixed list rather than free text so a typo cannot silently
 * change a creature's proficiency bonus — "1/3" or "one" would fall back to +2
 * with no indication anything was wrong.
 */
export const CHALLENGE_RATINGS: readonly string[] = [
  '0',
  '1/8',
  '1/4',
  '1/2',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '11',
  '12',
  '13',
  '14',
  '15',
  '16',
  '17',
  '18',
  '19',
  '20',
  '21',
  '22',
  '23',
  '24',
  '25',
  '26',
  '27',
  '28',
  '29',
  '30',
];

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------

export interface SkillDefinition {
  /** Canonical camelCase key, matching the player-character sheet's FifthEditionSkills. */
  key: string;
  /** Display name as printed in a stat block. */
  label: string;
  /** The ability a check with this skill uses. */
  ability: AbilityKey;
}

/** The eighteen 5e skills, in the alphabetical order stat blocks print them. */
export const FIFTH_EDITION_SKILLS: readonly SkillDefinition[] = [
  { key: 'acrobatics', label: 'Acrobatics', ability: 'dex' },
  { key: 'animalHandling', label: 'Animal Handling', ability: 'wis' },
  { key: 'arcana', label: 'Arcana', ability: 'int' },
  { key: 'athletics', label: 'Athletics', ability: 'str' },
  { key: 'deception', label: 'Deception', ability: 'cha' },
  { key: 'history', label: 'History', ability: 'int' },
  { key: 'insight', label: 'Insight', ability: 'wis' },
  { key: 'intimidation', label: 'Intimidation', ability: 'cha' },
  { key: 'investigation', label: 'Investigation', ability: 'int' },
  { key: 'medicine', label: 'Medicine', ability: 'wis' },
  { key: 'nature', label: 'Nature', ability: 'int' },
  { key: 'perception', label: 'Perception', ability: 'wis' },
  { key: 'performance', label: 'Performance', ability: 'cha' },
  { key: 'persuasion', label: 'Persuasion', ability: 'cha' },
  { key: 'religion', label: 'Religion', ability: 'int' },
  { key: 'sleightOfHand', label: 'Sleight of Hand', ability: 'dex' },
  { key: 'stealth', label: 'Stealth', ability: 'dex' },
  { key: 'survival', label: 'Survival', ability: 'wis' },
];

const SKILL_BY_NORMALIZED = new Map<string, SkillDefinition>();
for (const skill of FIFTH_EDITION_SKILLS) {
  // Index by a punctuation-free, lowercase form so every spelling collapses to
  // one entry: "animalHandling", "animal_handling", "Animal Handling",
  // "animal-handling" all reduce to "animalhandling".
  SKILL_BY_NORMALIZED.set(skill.key.toLowerCase(), skill);
  SKILL_BY_NORMALIZED.set(skill.label.toLowerCase().replace(/[^a-z]/g, ''), skill);
}

/**
 * Resolve any spelling of a skill name to its canonical definition.
 *
 * This matters for real data, not just tidiness: the SRD importer stores
 * Open5e's snake_case keys ("animal_handling", "sleight_of_hand"), which never
 * matched the camelCase lookup the roll picker used, so those skills lost their
 * ability association. Returns null for unrecognised names, which are kept as
 * free-form custom skills rather than silently discarded.
 */
export function findSkill(name: string): SkillDefinition | null {
  if (!name) return null;
  const normalized = name.toLowerCase().replace(/[^a-z]/g, '');
  return SKILL_BY_NORMALIZED.get(normalized) ?? null;
}

/** Canonical key for a skill name, or the trimmed input if unrecognised. */
export function normalizeSkillKey(name: string): string {
  return findSkill(name)?.key ?? name.trim();
}

/** Display label for a skill key, falling back to the raw key. */
export function skillLabel(key: string): string {
  return findSkill(key)?.label ?? key;
}

// ---------------------------------------------------------------------------
// Proficiency levels
// ---------------------------------------------------------------------------

/**
 * How proficient a creature is in a save or skill.
 *
 * 'custom' means the bonus was set explicitly and is not derived — used for
 * homebrew and for published creatures whose printed value does not decompose
 * into ability modifier plus a whole number of proficiency bonuses.
 */
export type ProficiencyLevel = 'none' | 'proficient' | 'expertise' | 'custom';

/** Multiplier applied to the proficiency bonus for each derived level. */
const PROFICIENCY_MULTIPLIER: Record<Exclude<ProficiencyLevel, 'custom'>, number> = {
  none: 0,
  proficient: 1,
  expertise: 2,
};

/**
 * The bonus a creature has in a save or skill.
 *
 * Expertise doubles the proficiency bonus, matching the player rule. Monsters
 * do get expertise — it is simply not labelled in printed stat blocks, so a
 * Goblin's Stealth +6 (Dex +2, PB +2) is doubled proficiency.
 */
export function derivedBonus(
  abilityMod: number,
  proficiencyBonus: number,
  level: Exclude<ProficiencyLevel, 'custom'>
): number {
  return abilityMod + proficiencyBonus * PROFICIENCY_MULTIPLIER[level];
}

/**
 * Work backwards from a printed bonus to the proficiency level that produces it.
 *
 * Used to read existing stat blocks — including every seeded SRD creature,
 * which stores only final totals — so the editor can show the right checkboxes
 * without changing any number. Anything that does not decompose cleanly is
 * reported as 'custom' and kept verbatim rather than "corrected".
 */
export function decomposeBonus(
  total: number,
  abilityMod: number,
  proficiencyBonus: number
): ProficiencyLevel {
  if (total === abilityMod) return 'none';
  if (total === abilityMod + proficiencyBonus) return 'proficient';
  if (total === abilityMod + proficiencyBonus * 2) return 'expertise';
  return 'custom';
}

// ---------------------------------------------------------------------------
// Passive scores
// ---------------------------------------------------------------------------

/**
 * The base a passive score is measured from: the character takes 10 rather than
 * rolling, so a passive check is 10 plus the check's total modifier.
 */
export const PASSIVE_BASE = 10;

/**
 * Passive score for a check with the given total bonus.
 *
 * The bonus passed in must already be the *complete* modifier for the check —
 * ability modifier plus proficiency, doubled for expertise. That is the whole
 * point of taking it as an argument: passive Perception was previously stored
 * as its own number, computed separately from the Perception bonus, so the two
 * could and did disagree. A character with expertise in Perception showed the
 * right +5 on the skill and a passive score that had only counted proficiency
 * once. Derive the bonus once, then pass it here.
 *
 * Advantage on the check adds 5 and disadvantage subtracts 5 (SRD 5.1,
 * "Passive Checks"). Those are situational, so they are not applied here:
 * fifthEditionPassiveBreakdown adds them.
 */
export function passiveScore(totalBonus: number): number {
  if (!Number.isFinite(totalBonus)) return PASSIVE_BASE;
  return PASSIVE_BASE + totalBonus;
}

/** A passive score from a check's breakdown: 10 plus its terms, plus any extra (a passive-only bonus), plus `more` (a feature's bonus to the passive score alone). */
export function passiveBreakdown(check: Breakdown, extra = 0, more: readonly BreakdownTerm[] = []): Breakdown {
  return breakdown([{ label: 'Base', amount: PASSIVE_BASE }, ...check.terms, ...more, { label: 'Other', amount: Number.isFinite(extra) ? extra : 0 }]);
}

/** The skills whose passive score a feature may raise on its own (`passive.<skill>`, effects/model.ts StatTarget). */
export const PASSIVE_SKILLS = ['perception', 'investigation', 'insight'] as const;

/**
 * A skill's passive score on this sheet: 10, the skill's breakdown, the
 * `passive.<skill>` bonuses features give (Observant-style +5), `extra`, the
 * sheet's own typed bonus, and 5 more or less for advantage or disadvantage
 * on the check: from the conditions, exhaustion and features that hold without
 * being told, where the campaign counts conditions on rolls (`auto`).
 */
export function fifthEditionPassiveBreakdown(
  data: unknown,
  skill: string,
  extra = 0,
  mods: readonly SourcedModifier[] = sheetModifiers(data),
  table: { automation?: unknown; rules?: unknown; tokenConditions?: readonly string[] } = {},
): Breakdown {
  const more = (PASSIVE_SKILLS as readonly string[]).includes(skill) ? [...statTerms([`passive.${skill}` as StatTarget], mods, data)] : [];
  const definition = findSkill(skill);
  if (definition && conditionsOnRollsMode(table.automation) === 'auto') {
    const sheet = recOf(data);
    const { mode } = rollModeFor({
      kind: 'check',
      ability: FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(definition.ability)],
      conditions: [...(Array.isArray(sheet.conditions) ? sheet.conditions : []), ...(table.tokenConditions ?? [])],
      exhaustion: sheet.exhaustionLevel,
      exhaustionRule: exhaustionRuleOf(table.rules),
      extra: sheetRollReasons(data, { kind: 'check', ability: definition.ability, skill: definition.key }, mods),
    });
    if (mode !== 'normal') more.push(mode === 'advantage' ? { label: 'Advantage', amount: 5 } : { label: 'Disadvantage', amount: -5 });
  }
  return passiveBreakdown(fifthEditionSkillBreakdown(data, skill, mods), extra, more);
}

// ---------------------------------------------------------------------------
// Breakdowns
// ---------------------------------------------------------------------------

/** What a term is, so a screen can draw its symbol (ui/TermParts.tsx); a term without one is shown by its name alone. */
export type TermKind =
  | 'ability' | 'proficiency' | 'expertise' | 'skill' | 'save' | 'die' | 'damage'
  | 'ac' | 'hp' | 'speed' | 'distance' | 'spell' | 'item' | 'feature' | 'effect' | 'condition';

/**
 * One part of a computed value: where it comes from and what it adds. `kind` and `key` are for display only (the ability's
 * lower-case name, a skill's key, a damage type, a die's sides, an item's library symbol, a feature's `class:rogue` ...): the label
 * stays the words the sentence is made of. `base`: the value the others add to (Scale mail 14, Base 8), written without a plus.
 */
export interface BreakdownTerm {
  label: string;
  amount: number;
  kind?: TermKind;
  key?: string;
  base?: true;
  /** A whole proficiency bonus a feature gives (effects/evaluate.ts grantedProficiencyTerms). */
  granted?: true;
}

/** An ability's term from "dexterity" or "dex": "Dexterity +2", on screen its symbol and short name. Anything else keeps its own words. */
export function abilityTermOf(ability: string, amount: number): BreakdownTerm {
  const key = ability.slice(0, 3).toLowerCase();
  const label = (ABILITY_LABELS as Record<string, string>)[key];
  return label ? { label, amount, kind: 'ability', key: label.toLowerCase() } : { label: ability, amount };
}

/**
 * A computed value with the terms that make it up, so the sheet can show how
 * a number was reached. The total is always the sum of the terms.
 */
export interface Breakdown {
  total: number;
  terms: BreakdownTerm[];
}

/** Sum of terms; non-finite amounts count as 0. */
function sum(terms: readonly BreakdownTerm[]): number {
  return terms.reduce((total, term) => total + (Number.isFinite(term.amount) ? term.amount : 0), 0);
}

/**
 * A breakdown of the given terms. "Other" terms of 0 are dropped, since they
 * only say that nothing was added; every other term stays, a 0 included.
 * Same-label "Other" terms are merged.
 */
export function breakdown(terms: readonly BreakdownTerm[]): Breakdown {
  const kept: BreakdownTerm[] = [];
  for (const term of terms) {
    const amount = Number.isFinite(term.amount) ? term.amount : 0;
    const same = term.label === 'Other' ? kept.find((k) => k.label === 'Other') : undefined;
    if (same) same.amount += amount;
    else kept.push({ ...term, amount });
  }
  const shown = kept.filter((term) => !(term.label === 'Other' && term.amount === 0));
  return { total: sum(kept), terms: shown };
}

// ---------------------------------------------------------------------------
// Bounds
// ---------------------------------------------------------------------------

/**
 * Bounds for a manually overridden save or skill bonus.
 *
 * The widest legitimate 5e value is roughly ability +10 with expertise at +9
 * proficiency (=+28) for a CR 30 creature, so ±30 admits every real stat block
 * while still rejecting the unbounded input that let "+30" be typed for a
 * commoner. This is a sanity bound, not a rules bound — deliberately generous
 * so homebrew is not blocked.
 */
export const MIN_BONUS_OVERRIDE = -30;
export const MAX_BONUS_OVERRIDE = 30;

/** Bounds for an ability score, matching the existing stat-block validation. */
export const MIN_ABILITY_SCORE = 0;
export const MAX_ABILITY_SCORE = 30;

// ---------------------------------------------------------------------------
// Spellcasting
// ---------------------------------------------------------------------------

/**
 * The ability a sheet names for its spellcasting, as a `stats` key.
 *
 * The field is free text — "Intelligence", "int", "INT" have all been typed
 * into it — so it is matched loosely. Returns null when it names nothing
 * recognisable, which includes the common case of a non-caster leaving it
 * empty.
 */
export function spellcastingAbilityKey(ability: unknown): string | null {
  if (typeof ability !== 'string') return null;
  const wanted = ability.trim().toLowerCase();
  if (!wanted) return null;
  const full = [
    'strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma',
  ];
  const match = full.find((name) => name === wanted || name.startsWith(wanted));
  return match ?? null;
}

/**
 * The spellcasting ability modifier a 5e sheet implies, or 0 when it names no
 * ability. Recomputed from the score, so a stored modifier that has fallen out
 * of step cannot skew the results below.
 */
export function spellcastingAbilityModifier(data: unknown): number {
  const sheet = data as Record<string, unknown> | null | undefined;
  const spellcasting = sheet?.spellcasting as Record<string, unknown> | undefined;
  const key = spellcastingAbilityKey(spellcasting?.ability);
  if (!key) return 0;

  const stats = sheet?.stats as Record<string, unknown> | undefined;
  const entry = stats?.[key] as Record<string, unknown> | undefined;
  if (!entry) return 0;
  return typeof entry.score === 'number'
    ? abilityModifier(sheetAbilityScore(data, key, entry.score))
    : (typeof entry.modifier === 'number' ? entry.modifier : 0);
}

/** An ability as a form gives it (Wild Shape, Polymorph), for a copy of the sheet that is never stored: `ofForm` keeps the items worn, which merge or fall, from changing it. */
export const formAbility = (score: number): { score: number; modifier: number; ofForm: true } => ({ score, modifier: abilityModifier(score), ofForm: true });

/** An ability's score as the sheet reads it: the stored one with what items in use make of it (an Ioun Stone, an Amulet of Health); a form's as it is. `name` is the stats key ("dexterity"). */
export function sheetAbilityScore(data: unknown, name: string, stored: number): number {
  if ((data as { stats?: Record<string, { ofForm?: unknown } | undefined> } | null | undefined)?.stats?.[name]?.ofForm === true) return stored;
  const i = FIFTH_EDITION_ABILITY_NAMES.indexOf(name as FifthEditionAbilityName);
  return i < 0 ? stored : modifiedStat(data, `score.${ABILITY_KEYS[i]}`, stored);
}

/**
 * What a total stored on the sheet (a skill's, a save's, initiative's) was worked out from: the scores and the proficiency
 * bonus as typed. The items, features and effects that change them are read live and are in no stored total, so whatever
 * reads an "Other" back out of one takes away these numbers and not the raised ones.
 */
export function sheetAsStored(data: unknown): Record<string, unknown> {
  const { stats, level, proficiencyBonus, skills, savingThrows, spellcasting, initiative, initiativeBonus } = recOf(data);
  return { stats, level, proficiencyBonus, skills, savingThrows, spellcasting, initiative, initiativeBonus };
}

/** The proficiency bonus a sheet records, falling back to the level-1 value, with the bonuses of items in use (an Ioun Stone of Mastery). */
export function sheetProficiencyBonus(data: unknown): number {
  const sheet = data as Record<string, unknown> | null | undefined;
  const stored = sheet?.proficiencyBonus;
  const level = sheet?.level;
  const base = typeof stored === 'number' && Number.isFinite(stored) ? stored : proficiencyBonusForLevel(typeof level === 'number' ? level : 1);
  return modifiedStat(data, 'proficiencyBonus', base);
}

/** A manual adjustment off the sheet, 0 when absent or unusable. */
function otherBonus(data: unknown, field: string): number {
  const sheet = data as Record<string, unknown> | null | undefined;
  const spellcasting = sheet?.spellcasting as Record<string, unknown> | undefined;
  const value = spellcasting?.[field];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Spell save DC.
 *
 * SRD 5.1, "Spellcasting Ability": `8 + proficiency bonus + spellcasting
 * ability modifier`. `spellSaveDCOtherBonus` is added on top for the things
 * that adjust it without changing either input, such as a Robe of the
 * Archmagi, in the same way the sheet already handles initiative and passive
 * Perception.
 */
export function fifthEditionSpellSaveDC(data: unknown): number {
  return fifthEditionSpellSaveDCBreakdown(data).total;
}

/** The spell save DC with its terms. */
export function fifthEditionSpellSaveDCBreakdown(data: unknown, mods: readonly SourcedModifier[] = sheetModifiers(data)): Breakdown {
  return breakdown([
    { label: 'Base', amount: SPELL_SAVE_DC_BASE },
    ...spellcastingTerms(data),
    { label: 'Other', amount: otherBonus(data, 'spellSaveDCOtherBonus') },
    ...statTerms(['spellDC'], mods, data),
  ]);
}

/**
 * Spell attack bonus.
 *
 * SRD 5.1, "Spellcasting Ability": `proficiency bonus + spellcasting ability
 * modifier`. Kept separate from the save DC because items exist that raise one
 * and not the other — a Wand of the War Mage adds to attack rolls alone.
 */
export function fifthEditionSpellAttackBonus(data: unknown): number {
  return fifthEditionSpellAttackBreakdown(data).total;
}

/** The spell attack bonus with its terms. */
export function fifthEditionSpellAttackBreakdown(data: unknown, mods: readonly SourcedModifier[] = sheetModifiers(data)): Breakdown {
  return breakdown([...spellcastingTerms(data), { label: 'Other', amount: otherBonus(data, 'spellAttackOtherBonus') }, ...statTerms(['spellAttack'], mods, data)]);
}

/** Proficiency and the spellcasting ability, named after the ability the sheet gives. */
function spellcastingTerms(data: unknown): BreakdownTerm[] {
  const spellcasting = (data as Record<string, unknown> | null | undefined)?.spellcasting as Record<string, unknown> | undefined;
  const key = spellcastingAbilityKey(spellcasting?.ability);
  return [
    { label: 'Proficiency', amount: sheetProficiencyBonus(data), kind: 'proficiency' },
    key ? abilityTermOf(key, spellcastingAbilityModifier(data)) : { label: 'Spellcasting ability', amount: spellcastingAbilityModifier(data) },
  ];
}

/** The 8 every spell save DC starts from. */
export const SPELL_SAVE_DC_BASE = 8;

/**
 * The manual adjustment implied by a sheet saved before these were derived, so
 * a caster's numbers do not change under them.
 *
 * Both used to be hand-typed. A wizard with a Robe of the Archmagi typed
 * DC 17 where the formula gives 15; deriving without reading that back would
 * quietly take the point away. So the stored total is read as "formula plus the
 * rest", which is what it always meant.
 *
 * Returns null when there is nothing to convert, so a caller can leave the
 * sheet alone. That covers three cases:
 *
 *   - the adjustment field already exists, so the split has been made;
 *   - the stored value is the one the blank templates ship (DC 8, attack +0),
 *     which means nobody ever filled it in — converting that would hand a
 *     non-caster a large negative adjustment;
 *   - the sheet names no spellcasting ability, so the stored number describes
 *     nothing and is not worth preserving.
 */
export function fifthEditionBackfilledSpellSaveDCBonus(data: unknown): number | null {
  const sheet = data as Record<string, unknown> | null | undefined;
  const spellcasting = sheet?.spellcasting as Record<string, unknown> | undefined;
  if (!spellcasting) return null;
  if (spellcasting.spellSaveDCOtherBonus !== undefined && spellcasting.spellSaveDCOtherBonus !== null) {
    return null;
  }
  const stored = spellcasting.spellSaveDC;
  if (typeof stored !== 'number' || !Number.isFinite(stored)) return null;
  if (stored === SPELL_SAVE_DC_BASE) return null;
  if (!spellcastingAbilityKey(spellcasting.ability)) return null;

  const derived =
    SPELL_SAVE_DC_BASE + sheetProficiencyBonus(sheetAsStored(sheet)) + spellcastingAbilityModifier(sheetAsStored(sheet));
  return stored - derived;
}

/** As above, for the spell attack bonus. A stored +0 means it was never set. */
export function fifthEditionBackfilledSpellAttackBonus(data: unknown): number | null {
  const sheet = data as Record<string, unknown> | null | undefined;
  const spellcasting = sheet?.spellcasting as Record<string, unknown> | undefined;
  if (!spellcasting) return null;
  if (spellcasting.spellAttackOtherBonus !== undefined && spellcasting.spellAttackOtherBonus !== null) {
    return null;
  }
  const stored = spellcasting.spellAttackBonus;
  if (typeof stored !== 'number' || !Number.isFinite(stored)) return null;
  if (stored === 0) return null;
  if (!spellcastingAbilityKey(spellcasting.ability)) return null;

  const derived = sheetProficiencyBonus(sheetAsStored(sheet)) + spellcastingAbilityModifier(sheetAsStored(sheet));
  return stored - derived;
}

/**
 * Whether a sheet describes a character who actually casts spells.
 *
 * The `spellcasting` object is present on every sheet, a barbarian's included,
 * so testing it for truth showed a spellcasting panel to everyone — and since
 * the templates seeded class "Wizard", a Fighter's sheet announced "Wizard
 * Spellcasting". What settles it is whether anything has been filled in: an
 * ability named, or a cantrip, prepared spell or slot recorded.
 */
export function hasSpellcasting(data: unknown): boolean {
  const sheet = data as Record<string, unknown> | null | undefined;
  const spellcasting = sheet?.spellcasting as Record<string, unknown> | undefined;
  if (!spellcasting) return false;

  if (spellcastingAbilityKey(spellcasting.ability)) return true;
  if (Array.isArray(spellcasting.cantrips) && spellcasting.cantrips.length > 0) return true;
  if (Array.isArray(spellcasting.spells) && spellcasting.spells.length > 0) return true;

  const slots = spellcasting.slots as Record<string, unknown> | undefined;
  if (slots) {
    for (const slot of Object.values(slots)) {
      const entry = slot as Record<string, unknown> | undefined;
      if (entry && typeof entry.total === 'number' && entry.total > 0) return true;
    }
  }
  const pact = recOf(spellcasting.pactSlots);
  return typeof pact.total === 'number' && pact.total > 0;
}

// ---------------------------------------------------------------------------
// Exhaustion
// ---------------------------------------------------------------------------

/**
 * The six levels of exhaustion and what each one does.
 *
 * SRD 5.1, "Exhaustion": six levels, each bringing its own effect on top of
 * those of every level below it. Level 6 is death.
 *
 * The sheet used to offer exhaustion as a single checkbox alongside the other
 * fourteen conditions, which cannot record which level a character is on — the
 * difference between disadvantage on ability checks and being dead.
 */
export const EXHAUSTION_EFFECTS: readonly string[] = [
  'Ability checks have disadvantage',
  'Speed is cut to half',
  'Attack rolls and saving throws have disadvantage',
  'Hit point maximum is cut to half',
  'Speed drops to 0',
  'The creature dies',
];

/** Levels run 0 (none) to 6 (death). */
export const MAX_EXHAUSTION_LEVEL = 6;

/** A stored exhaustion level, clamped to the range the rules define. */
export function exhaustionLevel(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(MAX_EXHAUSTION_LEVEL, Math.max(0, Math.trunc(value)));
}

/**
 * Every effect in force at a given level, lowest first.
 *
 * Effects are cumulative, so level 3 carries levels 1 and 2 as well.
 */
export function exhaustionEffects(level: unknown): string[] {
  return EXHAUSTION_EFFECTS.slice(0, exhaustionLevel(level));
}

// ---------------------------------------------------------------------------
// Conditions and exhaustion on d20 rolls (Mistwarden, 2026-12-12)
// ---------------------------------------------------------------------------

/** A d20 roll a condition can change: the creature's own attack, save or check, or an attack made against it. */
export type D20RollKind = 'attack' | 'save' | 'check' | 'attackAgainst';
/** Advantage, disadvantage, or an automatic failure. */
export type ConditionRollEffectMode = 'adv' | 'dis' | 'fail';

export interface ConditionRollEffect {
  applies: D20RollKind;
  mode: ConditionRollEffectMode;
  /** Only saves with these abilities. */
  abilities?: readonly FifthEditionAbilityName[];
  /** Only an attacker within 5 feet (true) or farther away (false); applied only when the caller knows which. */
  within5ft?: boolean;
  /** When the rule holds only some of the time: what the sheet cannot tell. Reported, never applied. */
  conditional?: string;
}

const STR_DEX: readonly FifthEditionAbilityName[] = ['strength', 'dexterity'];
const FEAR = 'while the source of its fear is in sight';

/**
 * What each 2014 condition does to d20 rolls (SRD 5.1, "Conditions"), by the
 * lower-case name the sheet's condition boxes write. Checks that need sight
 * (Blinded) and critical hits within 5 feet (Paralyzed, Unconscious) are not
 * roll modes and are left out.
 */
export const CONDITION_ROLL_EFFECTS: Readonly<Record<string, readonly ConditionRollEffect[]>> = {
  blinded: [{ applies: 'attack', mode: 'dis' }, { applies: 'attackAgainst', mode: 'adv' }],
  frightened: [{ applies: 'attack', mode: 'dis', conditional: FEAR }, { applies: 'check', mode: 'dis', conditional: FEAR }],
  invisible: [{ applies: 'attack', mode: 'adv' }, { applies: 'attackAgainst', mode: 'dis' }],
  paralyzed: [{ applies: 'save', mode: 'fail', abilities: STR_DEX }, { applies: 'attackAgainst', mode: 'adv' }],
  petrified: [{ applies: 'save', mode: 'fail', abilities: STR_DEX }, { applies: 'attackAgainst', mode: 'adv' }],
  poisoned: [{ applies: 'attack', mode: 'dis' }, { applies: 'check', mode: 'dis' }],
  prone: [
    { applies: 'attack', mode: 'dis' },
    { applies: 'attackAgainst', mode: 'adv', within5ft: true },
    { applies: 'attackAgainst', mode: 'dis', within5ft: false },
  ],
  restrained: [{ applies: 'attack', mode: 'dis' }, { applies: 'attackAgainst', mode: 'adv' }, { applies: 'save', mode: 'dis', abilities: ['dexterity'] }],
  // No condition of the rules' fifteen, but marked on a creature as one is (SRD 5.1, Squeezing into a Smaller Space).
  squeezing: [{ applies: 'attack', mode: 'dis' }, { applies: 'save', mode: 'dis', abilities: ['dexterity'] }, { applies: 'attackAgainst', mode: 'adv' }],
  stunned: [{ applies: 'save', mode: 'fail', abilities: STR_DEX }, { applies: 'attackAgainst', mode: 'adv' }],
  unconscious: [{ applies: 'save', mode: 'fail', abilities: STR_DEX }, { applies: 'attackAgainst', mode: 'adv' }],
};

/** How exhaustion works in a campaign (Campaign.rules.exhaustion). */
export type ExhaustionRule = '2014-levels' | '2024-stacking';

/** Campaign.rules.exhaustion; the 2014 levels where the campaign never set it. */
export const exhaustionRuleOf = (rules: unknown): ExhaustionRule =>
  (rules as { exhaustion?: unknown } | null | undefined)?.exhaustion === '2024-stacking' ? '2024-stacking' : '2014-levels';

/** How far the table automates a rule (Campaign.automation), as utils/rules/hitPoints.ts names it. */
export type RulesAutomationMode = 'auto' | 'suggest' | 'manual';

/** Campaign.automation.conditionsOnRolls; `auto` where the campaign never set it (the Rules tab's default). */
export function conditionsOnRollsMode(automation: unknown): RulesAutomationMode {
  const mode = (automation as { conditionsOnRolls?: unknown } | null | undefined)?.conditionsOnRolls;
  return mode === 'suggest' || mode === 'manual' ? mode : 'auto';
}

/** One thing that changes a roll, as the roll menu can name it. */
export interface RollModeReason {
  /** "Poisoned", "Exhaustion 3", "Chosen". */
  label: string;
  /**
   * From effects (effects/evaluate.ts rollReasons): `noAdv` takes the advantage off the roll (Elusive), `success` makes
   * it a success whatever it shows, `min` is the least a d20 counts as (Reliable Talent) and `minTotal` the least the
   * total counts as (Indomitable Might).
   */
  effect: 'adv' | 'dis' | 'fail' | 'modifier' | 'noAdv' | 'success' | 'min' | 'minTotal';
  /** For `modifier`: what is added to the roll. For `min` and `minTotal`: the floor. */
  amount?: number;
  /** Set when the rule holds only some of the time; such a reason does not change the mode. */
  conditional?: string;
}

export interface RollModeInput {
  kind: D20RollKind;
  /** The ability the roll uses; a save's decides the conditions that fail or hinder it. */
  ability?: FifthEditionAbilityName | null;
  conditions?: readonly string[] | null;
  exhaustion?: unknown;
  /** The mode the player picked. */
  chosenMode?: 'normal' | 'advantage' | 'disadvantage';
  exhaustionRule?: ExhaustionRule;
  /** For an attack against a prone creature: whether the attacker is within 5 feet. */
  within5ft?: boolean;
  /** Reasons from effects (effects/evaluate.ts rollReasons), counted with the conditions'. */
  extra?: readonly RollModeReason[];
  /** Heavily encumbered under the table's encumbrance variant (rules/tableRules.ts heavyLoad): disadvantage on Strength, Dexterity and Constitution checks, saves, and attacks. An attack that names no ability counts (the sheet's weapon attacks carry none); the caller leaves `heavyLoad` off for a spell attack, which uses the casting ability. */
  heavyLoad?: boolean;
}

export interface RollModeResult {
  mode: 'normal' | 'advantage' | 'disadvantage';
  /** A condition fails the roll outright (a Paralyzed creature's Strength save). */
  autoFail: boolean;
  /** An effect makes the roll a success whatever it shows; a failure from a condition still wins. */
  autoSuccess: boolean;
  /** Added to the roll: the 2024 exhaustion penalty. */
  modifier: number;
  reasons: RollModeReason[];
}

/** What a ruled d20 (rollModeFor) adds to its roll, as a term of it: the 2024 exhaustion penalty; none where it adds nothing. */
export const ruledTerms = (ruled: Pick<RollModeResult, 'modifier'> | null | undefined): BreakdownTerm[] =>
  (ruled?.modifier ? [{ label: 'Exhaustion', amount: ruled.modifier, kind: 'condition', key: 'exhaustion' }] : []);

/**
 * The mode a d20 roll is made in once conditions and exhaustion are counted,
 * with the reasons. Any number of advantages and disadvantages together
 * cancel to a normal roll (SRD 5.1, "Advantage and Disadvantage"). 2014
 * exhaustion: level 1 checks, level 3 attacks and saves at disadvantage.
 * 2024 exhaustion: each level takes 2 from every d20 test and gives no
 * disadvantage. A sheet that still records "exhausted" as a condition counts
 * as level 1.
 */
export function rollModeFor(input: RollModeInput): RollModeResult {
  const reasons: RollModeReason[] = [];
  const own = input.kind !== 'attackAgainst';
  if (input.chosenMode === 'advantage') reasons.push({ label: 'Chosen', effect: 'adv' });
  if (input.chosenMode === 'disadvantage') reasons.push({ label: 'Chosen', effect: 'dis' });

  const names = (input.conditions ?? []).filter((c): c is string => typeof c === 'string').map((c) => c.toLowerCase());
  for (const name of new Set(names)) {
    for (const effect of CONDITION_ROLL_EFFECTS[name] ?? []) {
      if (effect.applies !== input.kind) continue;
      if (effect.abilities && !(input.ability && effect.abilities.includes(input.ability))) continue;
      const label = name.charAt(0).toUpperCase() + name.slice(1);
      if (effect.within5ft !== undefined) {
        if (input.within5ft === undefined) {
          reasons.push({ label, effect: effect.mode, conditional: effect.within5ft ? 'when the attacker is within 5 feet' : 'when the attacker is farther than 5 feet' });
          continue;
        }
        if (effect.within5ft !== input.within5ft) continue;
      }
      reasons.push({ label, effect: effect.mode, ...(effect.conditional && { conditional: effect.conditional }) });
    }
  }

  reasons.push(...(input.extra ?? []));

  const physical = !!input.ability && ['strength', 'dexterity', 'constitution'].includes(input.ability);
  if (input.heavyLoad && own && (input.kind === 'attack' ? !input.ability || physical : (input.kind === 'check' || input.kind === 'save') && physical)) {
    reasons.push({ label: 'Heavily encumbered', effect: 'dis' });
  }

  const level = Math.max(exhaustionLevel(input.exhaustion), names.includes('exhausted') ? 1 : 0);
  let modifier = 0;
  if (level > 0 && own) {
    const label = `Exhaustion ${level}`;
    if (input.exhaustionRule === '2024-stacking') {
      modifier = -2 * level;
      reasons.push({ label, effect: 'modifier', amount: modifier });
    } else if ((input.kind === 'check' && level >= 1) || ((input.kind === 'attack' || input.kind === 'save') && level >= 3)) {
      reasons.push({ label, effect: 'dis' });
    }
  }

  return { ...summarise(reasons), modifier, reasons };
}

/** The mode and the outright results the firm reasons give (a conditional one only tells); `noAdv` takes the advantage off, as Elusive does. */
function summarise(reasons: readonly RollModeReason[]): Pick<RollModeResult, 'mode' | 'autoFail' | 'autoSuccess'> {
  const firm = reasons.filter((r) => !r.conditional);
  const has = (effect: RollModeReason['effect']) => firm.some((r) => r.effect === effect);
  const adv = has('adv') && !has('noAdv');
  const dis = has('dis');
  const autoFail = has('fail');
  return { mode: adv && !dis ? 'advantage' : dis && !adv ? 'disadvantage' : 'normal', autoFail, autoSuccess: has('success') && !autoFail };
}

/**
 * What only the table knows about a roll, told in the roll menu with one tap
 * (Mistwarden, 2026-12-12): whether the source of a Frightened roller's fear
 * is in sight, and how far a prone target is.
 */
export interface RollSituation {
  /** Context tags the player says hold for this roll ("Against magic"): the reasons of features that wait on them count (effects/model.ts CONTEXT_TAGS). */
  context?: readonly ContextTag[];
  fearSourceInSight?: boolean;
  /** For an attack: the target is prone, and the attacker within 5 feet of it or farther away. */
  targetProne?: 'within5ft' | 'farther';
  /** The features' switches that are on, by their keys (effects/evaluate.ts situationOffers). */
  told?: readonly string[];
}

/**
 * `rollModeFor` with what the table told: Frightened's disadvantage holds
 * once its source is in sight, and an attack on a prone target has
 * advantage within 5 feet and disadvantage farther away ("Target prone").
 * The mode is worked out again from all the reasons, as rollModeFor does.
 */
export function rollModeInSituation(input: RollModeInput, situation: RollSituation = {}): RollModeResult {
  const ruled = rollModeFor(input);
  const reasons: RollModeReason[] = ruled.reasons.map((r) =>
    situation.fearSourceInSight && r.label === 'Frightened' && r.conditional ? { label: r.label, effect: r.effect } : r);
  if (situation.targetProne && input.kind === 'attack') {
    const against = rollModeFor({ kind: 'attackAgainst', conditions: ['prone'], within5ft: situation.targetProne === 'within5ft' });
    reasons.push(...against.reasons.map((r) => ({ ...r, label: 'Target prone' })));
  }
  return { ...ruled, ...summarise(reasons), reasons };
}

/** Speed with exhaustion counted: 2014 halves it at level 2 and makes it 0 at level 5; 2024 takes 5 feet a level. */
export function exhaustionSpeed(speed: number, exhaustion: unknown, rule: ExhaustionRule = '2014-levels'): number {
  const level = exhaustionLevel(exhaustion);
  if (rule === '2024-stacking') return Math.max(0, speed - 5 * level);
  if (level >= 5) return 0;
  return level >= 2 ? Math.floor(speed / 2) : speed;
}

/** Hit point maximum with exhaustion counted: 2014 halves it at level 4; 2024 leaves it. */
export function exhaustionHitPointMaximum(maximum: number, exhaustion: unknown, rule: ExhaustionRule = '2014-levels'): number {
  return rule === '2014-levels' && exhaustionLevel(exhaustion) >= 4 ? Math.floor(maximum / 2) : maximum;
}

// ---------------------------------------------------------------------------
// Skills of the player's own
// ---------------------------------------------------------------------------

/** The six abilities, spelled as a character sheet's `stats` keys. */
export const FIFTH_EDITION_ABILITY_NAMES = [
  'strength',
  'dexterity',
  'constitution',
  'intelligence',
  'wisdom',
  'charisma',
] as const;

export type FifthEditionAbilityName = (typeof FIFTH_EDITION_ABILITY_NAMES)[number];

/**
 * A check the eighteen skills do not cover.
 *
 * Tool proficiencies are the reason this exists: "proficiency with a tool
 * allows you to add your proficiency bonus to any ability check you make using
 * that tool" (SRD 5.1, "Tools"), which is the same arithmetic as a skill but
 * has nowhere on the sheet to live. A player wanting to roll Thieves' Tools had
 * to either work it out by hand or record it as a weapon, which put a lockpick
 * on the combat tab and gave it an attack roll it does not have.
 */
export interface FifthEditionCustomSkill {
  name: string;
  ability: FifthEditionAbilityName;
  proficient?: boolean;
  expertise?: boolean;
  /** Anything the maths cannot know about — a magic item, a feat. */
  otherBonus?: number;
}

/** A name that is a tool's (SRD 5.1, "Tools"), as a skill of the player's own or a proficiency goes by it. */
export const TOOL_WORD = /\b(tools?|kit|supplies|utensils|set|instruments?|vehicles?|bagpipes|drum|dulcimer|flute|lute|lyre|horn|shawm|viol)\b/i;

/** The modifier a sheet's named ability has, recomputed from its score. */
export function sheetAbilityModifier(data: unknown, ability: string): number {
  const sheet = data as Record<string, unknown> | null | undefined;
  const stats = sheet?.stats as Record<string, unknown> | undefined;
  const entry = stats?.[ability] as Record<string, unknown> | undefined;
  if (!entry) return 0;
  // Score first: a stored modifier that has fallen out of step with the score
  // would otherwise quietly skew every check made with it.
  return typeof entry.score === 'number'
    ? abilityModifier(sheetAbilityScore(data, ability, entry.score))
    : (typeof entry.modifier === 'number' ? entry.modifier : 0);
}

/**
 * The total bonus for one of the player's own skills.
 *
 * Derived rather than stored, like initiative and passive Perception: ability
 * modifier, plus the proficiency bonus doubled for expertise, plus whatever the
 * sheet cannot work out for itself. Nothing here is specific to tools — the
 * same arithmetic covers a homebrew skill or a subsystem a table invented.
 */
export const fifthEditionCustomSkillBonus = (data: unknown, skill: FifthEditionCustomSkill, mods: readonly SourcedModifier[] = sheetModifiers(data)): number => fifthEditionCustomSkillBreakdown(data, skill, mods).total;

/** The same with the terms it is made of. */
export function fifthEditionCustomSkillBreakdown(data: unknown, skill: FifthEditionCustomSkill, mods: readonly SourcedModifier[] = sheetModifiers(data)): Breakdown {
  const level = skill.expertise ? 'expertise' : skill.proficient ? 'proficient' : 'none';
  const extra = typeof skill.otherBonus === 'number' && Number.isFinite(skill.otherBonus) ? skill.otherBonus : 0;
  // What features add to a check of the ability: a half proficiency where it has none (Jack of All Trades), bonuses to checks.
  const key = ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.indexOf(skill.ability)];
  return breakdown([
    abilityTermOf(skill.ability, sheetAbilityModifier(data, skill.ability)),
    ...proficiencyTerms(data, level),
    { label: 'Other', amount: extra },
    ...grantedProficiencyTerms({ what: 'skill', skill: null, ability: key }, level, mods, data),
    // Expertise a feature gives in the tools the character is proficient with.
    ...(level !== 'none' && TOOL_WORD.test(skill.name) ? grantedProficiencyTerms({ what: 'tool', name: skill.name }, level, mods, data) : []),
    ...statTerms([`check.${key}`, 'check.all'], mods, data),
  ]);
}

/**
 * Read the custom skills off a sheet, dropping anything unusable.
 *
 * A row exists from the moment it is added and is named afterwards, so a
 * nameless one is a half-finished edit rather than a skill; an unrecognised
 * ability would silently roll off Strength, so those go too.
 */
export function readCustomSkills(data: unknown): FifthEditionCustomSkill[] {
  const sheet = data as Record<string, unknown> | null | undefined;
  const raw = sheet?.customSkills;
  if (!Array.isArray(raw)) return [];

  const abilities = new Set<string>(FIFTH_EDITION_ABILITY_NAMES);
  const skills: FifthEditionCustomSkill[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    const ability = typeof row.ability === 'string' ? row.ability : '';
    if (!name || !abilities.has(ability)) continue;

    skills.push({
      name,
      ability: ability as FifthEditionAbilityName,
      proficient: row.proficient === true,
      expertise: row.expertise === true,
      ...(typeof row.otherBonus === 'number' && Number.isFinite(row.otherBonus)
        ? { otherBonus: row.otherBonus }
        : {}),
    });
  }

  return skills;
}

// ---------------------------------------------------------------------------
// The eighteen skills and six saving throws of a character sheet
// ---------------------------------------------------------------------------

/**
 * The ability a sheet's skill uses, as a `stats` key ("dexterity"), or null for
 * a key that is not one of the eighteen.
 */
export function fifthEditionSkillAbility(skillKey: string): FifthEditionAbilityName | null {
  const skill = findSkill(skillKey);
  if (!skill) return null;
  return FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(skill.ability)];
}

/** One entry of a sheet's `skills` or `savingThrows`, or undefined. */
function sheetEntry(data: unknown, group: 'skills' | 'savingThrows', key: string): Record<string, unknown> | undefined {
  const sheet = data as Record<string, unknown> | null | undefined;
  const entries = sheet?.[group] as Record<string, unknown> | undefined;
  const entry = entries?.[key];
  return entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : undefined;
}

/** A whole number off the sheet, or null when there is none. */
function wholeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

/**
 * A skill's bonus from the ability modifier and proficiency alone: the
 * proficiency bonus once when proficient and twice with expertise (Basic
 * Rules, the rogue's Expertise: "your proficiency bonus is doubled").
 */
export function fifthEditionDerivedSkillBonus(data: unknown, skillKey: string): number {
  return sum(derivedSkillTerms(data, skillKey));
}

function derivedSkillTerms(data: unknown, skillKey: string): BreakdownTerm[] {
  const ability = fifthEditionSkillAbility(skillKey);
  const entry = sheetEntry(data, 'skills', skillKey);
  const level = entry?.expertise === true ? 'expertise' : entry?.proficient === true ? 'proficient' : 'none';
  return [
    ability ? abilityTermOf(ability, sheetAbilityModifier(data, ability)) : { label: 'Ability', amount: 0 },
    ...proficiencyTerms(data, level),
  ];
}

/**
 * A saving throw's bonus from the ability modifier and proficiency alone.
 * Proficiency is never doubled for a save (SRD 5.1, "Proficiency Bonus": "you
 * don't multiply your proficiency bonus for attack rolls or saving throws").
 */
export function fifthEditionDerivedSaveBonus(data: unknown, ability: string): number {
  return sum(derivedSaveTerms(data, ability));
}

function derivedSaveTerms(data: unknown, ability: string): BreakdownTerm[] {
  const proficient = sheetEntry(data, 'savingThrows', ability)?.proficient === true;
  return [abilityTermOf(ability, sheetAbilityModifier(data, ability)), ...proficiencyTerms(data, proficient ? 'proficient' : 'none')];
}

/** The proficiency term: none, the bonus once, or twice as expertise. */
function proficiencyTerms(data: unknown, level: Exclude<ProficiencyLevel, 'custom'>): BreakdownTerm[] {
  if (level === 'none') return [];
  const bonus = sheetProficiencyBonus(data) * PROFICIENCY_MULTIPLIER[level];
  return [{ label: level === 'expertise' ? 'Expertise' : 'Proficiency', amount: bonus, kind: level === 'expertise' ? 'expertise' : 'proficiency' }];
}

/**
 * A skill's total: the derived bonus plus its other bonus.
 *
 * A sheet saved before the other bonus existed has only a stored total, and
 * that total is what it has always rolled, so it is used as it is until the
 * sheet is next saved from the editor, which records the difference as the
 * other bonus. The same arrangement as initiative.
 */
export function fifthEditionSkillBonus(data: unknown, skillKey: string): number {
  return fifthEditionSkillBreakdown(data, skillKey).total;
}

/**
 * A skill's total with its terms. Effect terms (a half or a full proficiency
 * a feature gives where the skill has none, statTerms: the skill, checks with
 * its ability, all checks) come after "Other", which is still worked
 * out without them, so a stored sheet's total moves only by what its effects add.
 * `used`: the ability the check is made with in place of the skill's own (SRD 5.1, "Variant: Skills with Different
 * Abilities"). Proficiency, expertise and "Other" stay; the modifier and the effects on an ability's checks are its.
 */
export function fifthEditionSkillBreakdown(data: unknown, skillKey: string, mods: readonly SourcedModifier[] = sheetModifiers(data), used?: AbilityKey): Breakdown {
  const ability = used ?? findSkill(skillKey)?.ability;
  const entry = sheetEntry(data, 'skills', skillKey);
  const have = entry?.expertise === true ? 'expertise' : entry?.proficient === true ? 'proficient' : 'none';
  const extra = [
    ...grantedProficiencyTerms({ what: 'skill', skill: skillKey, ability: ability ?? null }, have, mods, data),
    ...statTerms([`skill.${skillKey}`, ...(ability ? [`check.${ability}` as const] : []), 'check.all'], mods, data),
  ];
  // "Other" is worked out with the skill's own ability, so a stored total keeps what it held; then the first term, the ability's, changes.
  const own = otherOrStoredTotal(sheetEntry(data, 'skills', skillKey), derivedSkillTerms(data, skillKey), sum(derivedSkillTerms(sheetAsStored(data), skillKey)));
  if (!used) return withTerms(own, extra);
  const name = FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(used)];
  return breakdown([abilityTermOf(name, sheetAbilityModifier(data, name)), ...own.terms.slice(1), ...extra]);
}

/** A saving throw's total, read the same way as a skill's. */
export function fifthEditionSaveBonus(data: unknown, ability: string): number {
  return fifthEditionSaveBreakdown(data, ability).total;
}

/** A saving throw's total with its terms; effect terms (a proficiency a feature gives, this save, all saves) after "Other", as for a skill. */
export function fifthEditionSaveBreakdown(data: unknown, ability: string, mods: readonly SourcedModifier[] = sheetModifiers(data)): Breakdown {
  const key = ability.slice(0, 3).toLowerCase() as AbilityKey;
  const known = ABILITY_KEYS.includes(key);
  const extra = [
    ...(known ? grantedProficiencyTerms({ what: 'save', ability: key }, sheetEntry(data, 'savingThrows', ability)?.proficient === true ? 'proficient' : 'none', mods, data) : []),
    ...statTerms(known ? [`save.${key}`, 'save.all'] : ['save.all'], mods, data),
  ];
  return withTerms(otherOrStoredTotal(sheetEntry(data, 'savingThrows', ability), derivedSaveTerms(data, ability), sum(derivedSaveTerms(sheetAsStored(data), ability))), extra);
}

/** A breakdown with more terms after its own; the same breakdown where there are none. */
const withTerms = (b: Breakdown, extra: BreakdownTerm[]): Breakdown => (extra.length ? breakdown([...b.terms, ...extra]) : b);

/** The derived terms plus the other bonus; a stored total from an older sheet shows as its difference to `asStored`, what the terms come to on the sheet as stored (sheetAsStored). */
function otherOrStoredTotal(entry: Record<string, unknown> | undefined, terms: BreakdownTerm[], asStored: number): Breakdown {
  const other = wholeNumber(entry?.otherBonus);
  if (other !== null) return breakdown([...terms, { label: 'Other', amount: other }]);
  const stored = wholeNumber(entry?.bonus);
  return breakdown(stored === null ? terms : [...terms, { label: 'Other', amount: stored - asStored }]);
}

/**
 * The other bonus implied by a sheet saved before skills and saves had one, so
 * its totals do not change under it: the stored total minus the derived one.
 *
 * Null when there is nothing to record: the entry already has an other bonus,
 * it stores no whole-number total, or the total is what the maths gives. Called
 * once, as the editor opens, on the sheet as it was stored; reading back a total
 * the editor itself worked out would turn a change of score into a bonus.
 */
export function fifthEditionBackfilledSkillOtherBonus(data: unknown, skillKey: string): number | null {
  return backfilledOther(sheetEntry(data, 'skills', skillKey), fifthEditionDerivedSkillBonus(sheetAsStored(data), skillKey));
}

/** The same for a saving throw. */
export function fifthEditionBackfilledSaveOtherBonus(data: unknown, ability: string): number | null {
  return backfilledOther(sheetEntry(data, 'savingThrows', ability), fifthEditionDerivedSaveBonus(sheetAsStored(data), ability));
}

function backfilledOther(entry: Record<string, unknown> | undefined, derived: number): number | null {
  if (!entry || (entry.otherBonus !== undefined && entry.otherBonus !== null)) return null;
  const stored = wholeNumber(entry.bonus);
  if (stored === null || stored === derived) return null;
  return stored - derived;
}

/** Pounds a character can carry for each point of Strength. */
export const CARRY_PER_STRENGTH = 15;

/**
 * What a character can carry, and push, drag or lift, in pounds.
 *
 * SRD 5.1, "Lifting and Carrying": carrying capacity is the Strength score
 * multiplied by 15, and a character can push, drag or lift up to twice that.
 * The rules double both for each size above Medium and halve them for Tiny;
 * the sheet records no size, so these are a Small or Medium character's.
 */
export function carryingCapacity(strengthScore: number, sizesLarger = 0): { carry: number; pushDragLift: number } {
  const score = Number.isFinite(strengthScore) ? Math.max(0, strengthScore) : 0;
  const steps = Number.isFinite(sizesLarger) ? Math.max(0, Math.min(CARRY_SIZE_STEPS_MAX, Math.floor(sizesLarger))) : 0;
  const carry = score * CARRY_PER_STRENGTH * 2 ** steps;
  return { carry, pushDragLift: carry * 2 };
}

/** The most sizes larger a feature may count a creature as for carrying (Medium to Gargantuan). */
export const CARRY_SIZE_STEPS_MAX = 3;

/**
 * The sheet's carrying capacity with its features counted: the `carry`
 * bonuses are sizes larger the character counts as (Powerful Build: 1), each
 * doubling what it can carry, push, drag or lift. `sources` names them.
 */
export function fifthEditionCarryingCapacity(data: unknown, strengthScore: number, mods: readonly SourcedModifier[] = sheetModifiers(data)): { carry: number; pushDragLift: number; sources: string[] } {
  const terms = statTerms(['carry'], mods, data).filter((t) => t.amount > 0);
  const steps = terms.reduce((total, t) => total + t.amount, 0);
  return { ...carryingCapacity(strengthScore, steps), sources: terms.map((t) => t.label) };
}

/** The speed left while pushing or dragging more than the carrying capacity (SRD 5.1, "Lifting and Carrying"). */
export const OVER_CAPACITY_SPEED = 5;

/**
 * What the carried weight does to a speed: `feet` off it, and under the encumbrance `variant` no more loss for heavy armor
 * ("ignore the Strength column of the Armor table"); `over` the carrying capacity it is 5 feet at most.
 */
export interface SpeedLoad { feet: number; variant?: boolean; over?: boolean }

/** The sheet's load by the table's rules; none where the campaign does not track weight (`tracks`: Campaign.trackEncumbrance). */
export function sheetSpeedLoad(data: unknown, rules: Pick<TableRules, 'encumbrance'> & Partial<Pick<TableRules, 'coinWeight'>>, tracks: boolean, strengthScore: number, mods?: readonly SourcedModifier[]): SpeedLoad {
  const { inventory, currency } = recOf(data);
  return {
    feet: loadSpeedPenalty(rules, tracks, inventory, strengthScore, currency),
    variant: tracks && rules.encumbrance === 'variant',
    over: tracks && strengthScore > 0 && carriedWeight(inventory, rules, currency) > fifthEditionCarryingCapacity(data, strengthScore, mods).carry,
  };
}

/**
 * The terms so far with what slows every speed at the table, in this order: the load's feet, exhaustion by the campaign's
 * rule where one is given, and the cap over the carrying capacity. For the speed worked out and for one typed by hand.
 */
function slowedTerms(terms: BreakdownTerm[], data: unknown, exhaustionRule: ExhaustionRule | undefined, load: SpeedLoad): BreakdownTerm[] {
  const out = [...terms];
  if (load.feet > 0 && sum(out) > 0) out.push({ label: load.feet >= 20 ? 'Heavily encumbered' : 'Encumbered', amount: -Math.min(load.feet, sum(out)) });
  const before = Math.max(0, sum(out));
  const level = exhaustionLevel(recOf(data).exhaustionLevel);
  const slowed = exhaustionRule ? exhaustionSpeed(before, level, exhaustionRule) - before : 0;
  if (slowed) out.push({ label: `Exhaustion ${level}`, amount: slowed });
  if (load.over && sum(out) > OVER_CAPACITY_SPEED) out.push({ label: 'Over the carrying capacity', amount: OVER_CAPACITY_SPEED - sum(out) });
  return out;
}

/** A speed typed by hand as it counts at the table: the load and exhaustion on it, as the worked-out one takes them. */
export const typedSpeed = (feet: number, data: unknown, exhaustionRule: ExhaustionRule | undefined, load: SpeedLoad): Breakdown =>
  breakdown(slowedTerms([{ label: 'Set by hand', amount: feet, base: true }], data, exhaustionRule, load));

/** How many magic items a creature may be attuned to (SRD 5.1, "Attunement"). */
export const ATTUNEMENT_BASE = 3;

/** The attunement limit on this sheet: 3, plus the `attunementMax` bonuses its features give. */
export function fifthEditionAttunementMax(data: unknown, mods: readonly SourcedModifier[] = sheetModifiers(data)): number {
  return Math.max(0, ATTUNEMENT_BASE + statTerms(['attunementMax'], mods, data).reduce((total, t) => total + t.amount, 0));
}

/** What casting a spell costs on a turn, read from its casting time. */
export type SpellCostKind = 'action' | 'bonus' | 'reaction' | 'other';

/**
 * "1 bonus action" → bonus, "1 reaction, which you take when …" → reaction,
 * "1 action" → action; a minute, an hour, or none at all → other. Bonus and
 * reaction are read first, since both name an action too.
 */
export function spellCostKind(castingTime: string | null | undefined): SpellCostKind {
  const text = (castingTime ?? '').toLowerCase();
  if (/\bbonus action\b/.test(text)) return 'bonus';
  if (/\breaction\b/.test(text)) return 'reaction';
  if (/^\s*(?:1|one)\s+action\b/.test(text)) return 'action';
  return 'other';
}

// ---------------------------------------------------------------------------
// Armor Class and speed (Mistwarden, 2026-12-12)
// ---------------------------------------------------------------------------

/** How an armor row counts: body armor by weight, or a shield. */
export type ArmorKind = 'light' | 'medium' | 'heavy' | 'shield';
export const ARMOR_KINDS: readonly ArmorKind[] = ['light', 'medium', 'heavy', 'shield'];

/**
 * Whether a number follows from the sheet or was typed. Only a sheet that
 * says `computed` follows it: a number typed by hand is typed from then on,
 * and a sheet saved before this existed has its stored numbers as typed.
 */
export type StatMode = 'computed' | 'manual';

/** A stat as the sheet shows it: the number, whose it is, and what the sheet works out (null where it cannot). */
export interface EffectiveStat {
  value: number | undefined;
  mode: StatMode;
  computed: Breakdown | null;
  /** Armor in use has no armor data, so `computed` leaves it out. */
  incomplete: boolean;
}

/** What an inventory row holds as armor (`armor` on the sheet's item). */
export interface ItemArmor {
  kind: ArmorKind;
  base: number;
  bonus?: number;
  strengthReq?: number;
  /** Disadvantage on Dexterity (Stealth) checks while worn (SRD 5.1, "Armor"; ItemTemplate.stealthDisadvantage). */
  stealthDisadvantage?: true;
  /** Adamantine armor: a critical hit against the wearer is a normal hit (SRD 5.1, Adamantine Armor). */
  adamantine?: true;
}

/**
 * What a library armor or shield gives the sheet. The item editor's fields
 * first (ItemTemplate armorCategory and baseAc, a shield's shieldAc); without
 * them, read only from the formats the Item Library holds for plain armor:
 * kind "armor" with the subtype "Light Armor", "Medium Armor" or "Heavy
 * Armor" and an AC that fits it ("11 + Dex modifier", "14 + Dex modifier
 * (max 2)", "16"), or kind "shield" with an AC of "+2". Anything else gives
 * nothing, and the row is then not counted in the Armor Class: a magic armor
 * or shield ("Armor (plate)", "rare (+1)"), an AC with other text, a weight
 * class that does not fit the AC. The player sets those in the editor. The
 * item's own magic `bonus` (ItemTemplate.bonus) comes along as the armor's
 * bonus. Mithral asks no Strength and gives no Stealth disadvantage; adamantine comes along (ItemArmor).
 */
export function armorOf(item: {
  kind: string; subtype: string | null; armorClass: string | null; strengthReq: number | null; bonus?: number | null; stealthDisadvantage?: boolean;
  material?: string | null; armorCategory?: string | null; baseAc?: number | null; shieldAc?: number | null;
}): ItemArmor | undefined {
  const ac = item.armorClass?.trim() ?? '';
  const magic = typeof item.bonus === 'number' && Number.isInteger(item.bonus) && item.bonus !== 0 ? { bonus: item.bonus } : {};
  if (item.kind === 'shield') {
    const bonus = typeof item.shieldAc === 'number' ? item.shieldAc : /^\+(\d)$/.exec(ac) ? Number(ac.slice(1)) : undefined;
    return bonus !== undefined ? { kind: 'shield', base: bonus, ...magic } : undefined;
  }
  if (item.kind !== 'armor') return undefined;
  const extra = {
    ...(item.strengthReq && item.material !== 'mithral' ? { strengthReq: item.strengthReq } : {}),
    ...magic,
    ...(item.material === 'adamantine' ? { adamantine: true as const } : {}),
    ...(item.stealthDisadvantage && item.material !== 'mithral' && { stealthDisadvantage: true as const }),
  };
  if ((item.armorCategory === 'light' || item.armorCategory === 'medium' || item.armorCategory === 'heavy') && typeof item.baseAc === 'number') {
    return { kind: item.armorCategory, base: item.baseAc, ...extra };
  }
  const weight = /^(light|medium|heavy) armor$/i.exec(item.subtype?.trim() ?? '')?.[1].toLowerCase();
  const shape = { light: /^(\d{1,2}) \+ Dex modifier$/i, medium: /^(\d{1,2}) \+ Dex modifier \(max 2\)$/i, heavy: /^(\d{1,2})$/ }[weight as 'light' | 'medium' | 'heavy'];
  const base = shape?.exec(ac);
  if (!weight || !base) return undefined;
  return { kind: weight as ArmorKind, base: Number(base[1]), ...extra };
}

/**
 * Whether the character wears adamantine armor (equipped, attuned where it
 * asks): its row's `armor.adamantine`, or "Adamantine" in its name. A critical
 * hit against them is a normal hit (SRD 5.1, Adamantine Armor).
 */
export function wearsAdamantine(data: unknown): boolean {
  const inventory = recOf(data).inventory;
  return Array.isArray(inventory) && inventory.some((raw) => {
    const row = recOf(raw);
    const worn = row.equipped && !(row.requiresAttunement && !row.attuned) ? armorOfRow(row) : null;
    return !!worn && worn.kind !== 'shield' && (recOf(row.armor).adamantine === true || /\badamantine\b/i.test(worn.name));
  });
}

/**
 * The Item Library row's own data an inventory row keeps beside `armor` (Mistwarden, 2026-12-14): its kind, subtype
 * ("Martial melee weapon", "Heavy armor"), damage, properties and a weapon's magic bonus, so the rules read the item
 * and not its name (equipSlotUse, attacks.ts rowWeaponStats, equipProficiency). Empty values are left out; an armor's
 * or shield's bonus is its `armor.bonus` (armorOf), never this.
 */
export function itemRowData(item: { kind: string; subtype: string | null; damage: string | null; properties: readonly string[]; bonus?: number | null }) {
  const bonus = item.kind !== 'armor' && item.kind !== 'shield' && typeof item.bonus === 'number' && item.bonus !== 0 ? item.bonus : undefined;
  return {
    kind: item.kind,
    ...(item.subtype && { subtype: item.subtype }),
    ...(item.damage && { damage: item.damage }),
    ...(item.properties.length > 0 && { properties: [...item.properties] }),
    ...(bonus !== undefined && { bonus }),
  };
}

function recOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

interface WornArmor {
  name: string;
  kind: ArmorKind;
  value: number;
  /** A "+N" in its name, where the row sets no bonus of its own (`armor.bonus`, `acBonus`). */
  magic: number;
  strengthReq: number | null;
  stealthDisadvantage: boolean;
}

/** What an inventory row gives as armor, or null for a row without usable `armor` data. */
export function armorOfRow(row: Record<string, unknown>): WornArmor | null {
  // No armor data: the SRD armor its name gives, a "+N" aside ("+1 Chain Mail"), as characterBuilder and equipProficiency read it.
  const byName = typeof row.name === 'string' ? srdArmorByName(row.name.trim().replace(/^\+[1-3]\s+/, '').replace(/,?\s+\+[1-3]$/, '')) : undefined;
  const armor = recOf(row.armor ?? byName);
  if (!ARMOR_KINDS.includes(armor.kind as ArmorKind) || typeof armor.base !== 'number' || !Number.isFinite(armor.base)) return null;
  const bonus = typeof armor.bonus === 'number' && Number.isFinite(armor.bonus) ? armor.bonus : 0;
  const strengthReq = typeof armor.strengthReq === 'number' && armor.strengthReq > 0 ? armor.strengthReq : null;
  const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'Armor';
  // A bonus the row sets itself wins over its name's, so it is never counted twice.
  const own = bonus !== 0 || (typeof row.acBonus === 'number' && row.acBonus !== 0);
  // A row stored before armor kept the flag ("Chain Mail" with its armor data) reads it from the SRD table by name.
  const stealthDisadvantage = armor.stealthDisadvantage === true || byName?.stealthDisadvantage === true;
  return { name, kind: armor.kind as ArmorKind, value: armor.base + bonus, magic: own ? 0 : magicNameBonus(name), strengthReq, stealthDisadvantage };
}

/** The armor rows in use: equipped, and attuned where the item asks for it. */
function wornArmor(data: unknown, plain = false): WornArmor[] {
  const inventory = recOf(data).inventory;
  if (!Array.isArray(inventory)) return [];
  return inventory.flatMap((raw) => {
    const row = plain ? plainRow(raw) : recOf(raw);
    const worn = row.equipped && !(row.requiresAttunement && !row.attuned) ? armorOfRow(row) : null;
    return worn ? [worn] : [];
  });
}

/** The best worn shield, or the best worn body armor (light, medium or heavy). */
function bestWorn(worn: WornArmor[], kind: 'body' | 'shield'): WornArmor | null {
  return worn
    .filter((a) => (kind === 'shield') === (a.kind === 'shield'))
    .reduce<WornArmor | null>((best, a) => (best === null || a.value + a.magic > best.value + best.magic ? a : best), null);
}

/** The body armor kind and whether a shield is in use, as the effect conditions read them (effects/evaluate.ts sheetTags). */
export function fifthEditionWornArmor(data: unknown): { body: ArmorKind | null; shield: boolean } {
  const worn = wornArmor(data);
  return { body: bestWorn(worn, 'body')?.kind ?? null, shield: bestWorn(worn, 'shield') !== null };
}

/** What the worn shield adds to the Armor Class, its magic with it; 0 without one. */
export const fifthEditionShieldBonus = (data: unknown): number => {
  const inventory = recOf(data).inventory;
  const shields = (Array.isArray(inventory) ? inventory : []).flatMap((raw) => {
    const [worn] = wornArmor({ inventory: [raw] });
    const own = recOf(raw).acBonus;
    return worn?.kind === 'shield' ? [worn.value + worn.magic + (typeof own === 'number' ? own : 0)] : [];
  });
  return Math.max(0, ...shields);
};

/** "Light Armour", "daggers", "All simple weapons" → "light armor", "dagger", "simple weapon": a proficiency word in lower case, the American spelling, singular, without "all". */
export const proficiencyWord = (text: string): string => text.trim().toLowerCase().replace(/armour/g, 'armor').replace(/\s+/g, ' ').replace(/^all /, '').replace(/([a-z])s$/, '$1');
/** A proficiency box's text as its words: "Light armor, medium armor and shields". A note in brackets (the SRD druid's shields) is not part of one. */
export const proficiencyWords = (text: string): string[] => text.replace(/\([^)]*\)/g, '').split(/[,;/\n]|\band\b/i).map(proficiencyWord).filter(Boolean);
/** An item's name as the tables list it: "+1 Longsword", "Longswords" → "longsword". */
export const proficiencyItemName = (name: string): string => proficiencyWord(name.replace(/^\s*(an?|the)\s+/i, '').replace(/^\+\d+\s*/, ''));

/**
 * Whether the Armor proficiencies text covers armor of `kind` named `name`:
 * its weight class ("Heavy armor", "Shields"), "All armor" or the item by
 * name. Null where the text is blank: the sheet has none filled in, and
 * nothing is said or applied.
 */
export function armorProficient(kind: ArmorKind, name: string, text: string): boolean | null {
  if (!text.trim()) return null;
  const category = kind === 'shield' ? 'shield' : `${kind} armor`;
  const own = proficiencyItemName(name);
  // "Light and medium armor" splits into "light" and "medium armor": a bare weight class counts as its armor.
  return proficiencyWords(text).some((t) => t === category || t === kind || t === 'armor' || t === own);
}

/**
 * The sheet's Armor proficiencies as text: the Armor box (`proficiencies.armor`), or on a sheet that keeps one flat list
 * (`proficienciesAndLanguages`, as the character builder writes it) its entries naming armor or shields, as the
 * frontend's proficiencies.ts categorizeProficiencyList sorts them into that box.
 */
function armorProficiencyText(data: unknown): string {
  const sheet = recOf(data);
  const boxes = sheet.proficiencies;
  if (boxes && typeof boxes === 'object' && !Array.isArray(boxes)) return typeof recOf(boxes).armor === 'string' ? (recOf(boxes).armor as string) : '';
  const flat = [sheet.proficienciesAndLanguages, boxes].flatMap((list) => (Array.isArray(list) ? list.filter((e): e is string => typeof e === 'string') : []));
  return flat.filter((entry) => /armou?r|shield/i.test(entry)).join(', ');
}

/**
 * What a worn armor or shield row costs its wearer beyond its Armor Class
 * (SRD 5.1, "Armor"): without proficiency in it, disadvantage on Strength and
 * Dexterity checks, saves and attacks, and no spellcasting (`unproficient`);
 * disadvantage on Dexterity (Stealth) checks where the armor has it
 * (`stealth`). The caller says whether the row is in use.
 */
export function armorDrawbacks(data: unknown, raw: unknown): { unproficient: boolean; stealth: boolean } {
  const armor = armorOfRow(recOf(raw));
  if (!armor) return { unproficient: false, stealth: false };
  return { unproficient: armorProficient(armor.kind, armor.name, armorProficiencyText(data)) === false, stealth: armor.stealthDisadvantage };
}

/**
 * The armor and shields in use (equipped, attuned where asked, `effectsOff` not set, as effects/evaluate.ts counts
 * their roll modifiers) that the character is not proficient with, by name: while there is one, no spells can be cast.
 */
export function unproficientArmor(data: unknown): string[] {
  const inventory = recOf(data).inventory;
  if (!Array.isArray(inventory)) return [];
  return inventory.flatMap((raw) => {
    const row = recOf(raw);
    const inUse = row.equipped && !(row.requiresAttunement && !row.attuned) && row.effectsOff !== true;
    const armor = inUse ? armorOfRow(row) : null;
    return armor && armorDrawbacks(data, row).unproficient ? [armor.name] : [];
  });
}

// ---------------------------------------------------------------------------
// Equipment slots (Mistwarden, 2026-12-14)
// ---------------------------------------------------------------------------

/**
 * What an equipped row takes: one body armor (light, medium or heavy) at a
 * time, and two hands. A shield takes one hand; every weapon one, or both
 * where it is two-handed (Mistwarden, 2026-12-14: every weapon that can be
 * equipped takes hands). Anything else (ammunition, a ring, a cloak) takes
 * neither.
 *
 * Read from the row's own data first, as the library gave it (itemGive.ts,
 * libraryRows.ts): its `hands` (the Two-handed switch), its `armor`, its
 * `kind` and `properties`. A weapon's two-handed property makes it two-handed;
 * a versatile one takes one hand unless the switch says two. A row with a
 * `kind` is never read by name, so a library "Fishing Net" (gear) is no Net.
 *
 * A row typed by hand has no `kind`: then its name is read, for words that
 * name armor, a shield or an SRD weapon as a whole word ("Mithral Armor",
 * "Animated Shield", "Flame Tongue (greatsword)"; never "Leather Pouch"), and
 * weapon damage in its notes ("1d8 slashing") makes it a one-handed weapon.
 * Scrolls, potions and ammunition are skipped by name.
 */
export interface EquipSlotUse { body: boolean; hands: 0 | 1 | 2 }

const NOT_GEAR = /\b(?:scrolls?|potions?|spells?|bullets?|bolts?|needles?|arrows?|quivers?|cases?|sheaths?|scabbards?|ammunition)\b/;
// SRD armors by their full name, the magic ones (Mithral, Adamantine, Elven Chain, Dragon Scale Mail, Armor of ...) by the word "armor" leading the name or after one word.
const ARMOR_IN_NAME = /\b(?:(?:padded|leather|hide|splint|plate)\s+armou?r|studded leather|chain shirt|scale mail|breastplate|half plate|ring mail|chain mail|elven chain)\b|^(?:\+\d\s+)?(?:[\w'-]+\s+)?armou?r\b/;
const SHIELD_IN_NAME = /\bshield\b/;
/** Weapon damage written in a hand-typed row's notes, as libraryRows.ts inventoryParts reads it. */
const WEAPON_DAMAGE_NOTE = /\b\d+d\d+(?:\s*[+-]\s*\d+)?\s+(?:slashing|piercing|bludgeoning)\b/i;

/** What weaponInName found for each name: one drawing of an inventory asks for every row many times. Names are typed, so it starts anew when full. */
const weaponsInNames = new Map<string, ReturnType<typeof srdWeaponByName>>();
const NAMES_KEPT = 2000;

/** The SRD weapon a magic weapon's name holds: the longest run of words (three down to one) the weapon table knows. To read only, as it is kept. */
function weaponInName(name: string): ReturnType<typeof srdWeaponByName> {
  if (weaponsInNames.has(name)) return weaponsInNames.get(name);
  if (weaponsInNames.size >= NAMES_KEPT) weaponsInNames.clear();
  const found = findWeaponIn(name);
  weaponsInNames.set(name, found);
  return found;
}

function findWeaponIn(name: string): ReturnType<typeof srdWeaponByName> {
  const words = name.toLowerCase().replace(/[()]/g, ' ').split(/\s+/).filter(Boolean);
  for (let size = Math.min(3, words.length); size >= 1; size--) {
    for (let at = 0; at + size <= words.length; at++) {
      const found = srdWeaponByName(words.slice(at, at + size).join(' '));
      if (found) return found;
    }
  }
  return undefined;
}

const stringsOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').map((v) => v.toLowerCase()) : []);

/**
 * Whether the row is a weapon, and whether it is two-handed by its data: a
 * `kind` of weapon (its properties), or, for a row without one, an SRD weapon
 * in its name or weapon damage in its notes. Null for anything else.
 * Ammunition ("Arrow of Slaying", a library weapon) is no weapon here.
 */
export function rowWeapon(raw: unknown): { twoHanded: boolean; versatile: boolean } | null {
  const row = recOf(raw);
  const name = typeof row.name === 'string' ? row.name.toLowerCase() : '';
  if (typeof row.kind === 'string') {
    if (row.kind !== 'weapon' || NOT_GEAR.test(`${name} ${typeof row.subtype === 'string' ? row.subtype.toLowerCase() : ''}`)) return null;
    const properties = stringsOf(row.properties);
    return { twoHanded: properties.some((p) => p.startsWith('two-handed')), versatile: properties.some((p) => p.startsWith('versatile')) };
  }
  if (!name || row.armor || NOT_GEAR.test(name) || SHIELD_IN_NAME.test(name) || ARMOR_IN_NAME.test(name)) return null;
  const weapon = weaponInName(name);
  if (weapon) return { twoHanded: weapon.properties.includes('two-handed'), versatile: weapon.properties.includes('versatile') };
  // shortcut: a hand-typed homebrew weapon is known only by weapon damage in its notes; a row "kind" picker in the row editor would close this, once mocked.
  const quiet = !row.useRoll && !row.charges && !row.consumable;
  return quiet && WEAPON_DAMAGE_NOTE.test(typeof row.notes === 'string' ? row.notes : '') ? { twoHanded: false, versatile: false } : null;
}

export function equipSlotUse(raw: unknown): EquipSlotUse {
  const row = recOf(raw);
  const armor = armorOfRow(row);
  if (armor) return armor.kind === 'shield' ? { body: false, hands: 1 } : { body: true, hands: 0 };
  const weapon = rowWeapon(row);
  if (weapon) return { body: false, hands: row.hands === 2 || (row.hands !== 1 && weapon.twoHanded) ? 2 : 1 };
  const name = typeof row.name === 'string' ? row.name.toLowerCase() : '';
  // A library magic armor or shield whose AC the sheet cannot read ("Armor (plate)") still takes its slot.
  if (typeof row.kind === 'string') return { body: row.kind === 'armor', hands: row.kind === 'shield' ? 1 : 0 };
  if (!name || row.armor || NOT_GEAR.test(name)) return { body: false, hands: 0 };
  if (SHIELD_IN_NAME.test(name)) return { body: false, hands: 1 };
  return { body: ARMOR_IN_NAME.test(name), hands: 0 };
}

/**
 * Whether the row is two of its kind, one in each hand (`hand: 'each'`): at
 * least two of a one-handed item. With fewer left, or held in both hands, it
 * is one item in the main hand.
 */
function inEachHand(raw: unknown, use: EquipSlotUse): boolean {
  const row = recOf(raw);
  return row.hand === 'each' && use.hands === 1 && typeof row.quantity === 'number' && row.quantity >= 2;
}

export const isInEachHand = (raw: unknown): boolean => inEachHand(raw, equipSlotUse(raw));

/** The hands an equipped row fills: its item's, or both where one is in each (equipSlotUse's 2 also means two-handed, so that is not said there). */
export const handsFilled = (raw: unknown, use = equipSlotUse(raw)): number => (inEachHand(raw, use) ? 2 : use.hands);

/** Where the equipment is, as inventory indexes (equipPlaces). */
export interface EquipPlaces {
  /** Every body armor worn; more than one only past the rule. */
  armor: number[];
  main: number | null;
  /** The same index as `main` where one row is in each hand. */
  off: number | null;
  /** Held with no hand left: from the third item on. */
  moreHeld: number[];
  /** Every attuned row, equipped or not; a held or armor row is also in its own place. */
  attuned: number[];
  /** Equipped, and neither armor nor held nor attuned. */
  worn: number[];
}

/**
 * The places the equipment is in (Mistwarden, 2026-12-15): a view of the
 * rows' `equipped`, `attuned`, `hands` and `hand`, never stored. Every row
 * that is equipped or attuned is in at least one, so it can be taken off.
 *
 * The hands: first the rows that say which one they are in (`hand`), then a
 * two-handed item in the main hand, then the others by inventory order in the
 * first free hand, main first, but a shield off first. So a row whose hand
 * another one has, and a row from before `hand`, take the free hand. An item
 * in the main hand that needs both leaves the off hand a place: what is there
 * is too much (equipSlotWarnings), and shown.
 */
export function equipPlaces(inventory: readonly unknown[]): EquipPlaces {
  const at: EquipPlaces = { armor: [], main: null, off: null, moreHeld: [], attuned: [], worn: [] };
  const held: Array<{ index: number; hand: unknown; both: boolean; each: boolean; shield: boolean }> = [];
  inventory.forEach((raw, index) => {
    const row = recOf(raw);
    if (row.attuned) at.attuned.push(index);
    if (!row.equipped) return;
    const use = equipSlotUse(row);
    if (use.body) at.armor.push(index);
    else if (use.hands > 0) held.push({ index, hand: row.hand, both: use.hands === 2, each: inEachHand(row, use), shield: !rowWeapon(row) });
    else if (!row.attuned) at.worn.push(index);
  });
  const placed = new Set<number>();
  const take = (hand: 'main' | 'off', index: number) => {
    if (at[hand] !== null) return;
    at[hand] = index;
    placed.add(index);
  };
  for (const h of held) {
    if (h.hand === 'main' || h.hand === 'each') take('main', h.index);
    if (h.each || (h.hand === 'off' && !h.both)) take('off', h.index);
  }
  for (const h of held) if (h.both && !placed.has(h.index)) take('main', h.index);
  for (const h of held) {
    if (placed.has(h.index)) continue;
    const first = h.shield ? 'off' : 'main';
    take(at[first] === null ? first : first === 'main' ? 'off' : 'main', h.index);
    if (!placed.has(h.index)) at.moreHeld.push(h.index);
  }
  return at;
}

/** A row to take off, by its place in the inventory and its name. */
export interface EquipTakeOff { index: number; name: string }

export const rowName = (raw: unknown): string => {
  const name = recOf(raw).name;
  return typeof name === 'string' && name.trim() ? name.trim() : 'Item';
};

/**
 * What equipping the row at `index` would leave too many of, and the rows to
 * take off to make room: the other body armor, or held items until the hands
 * suffice (a two-handed item first, then in inventory order). Null when it
 * fits, or when the row is already equipped.
 */
export function equipConflicts(inventory: readonly unknown[], index: number): { reason: string; takeOff: EquipTakeOff[] } | null {
  const row = recOf(inventory[index]);
  if (!inventory[index] || row.equipped) return null;
  const use = equipSlotUse(row);
  const name = rowName(row);
  const others = inventory.flatMap((other, i) => (i !== index && recOf(other).equipped ? [{ index: i, name: rowName(other), use: equipSlotUse(other), hands: handsFilled(other) }] : []));
  if (use.body) {
    const takeOff = others.filter((o) => o.use.body).map(({ index: i, name: n }) => ({ index: i, name: n }));
    return takeOff.length ? { reason: 'only one armor can be worn', takeOff } : null;
  }
  if (use.hands === 0) return null;
  const held = others.filter((o) => o.hands > 0).sort((a, b) => b.hands - a.hands);
  let free = 2 - held.reduce((sum, o) => sum + o.hands, 0);
  const takeOff: EquipTakeOff[] = [];
  for (const o of held) {
    if (free >= use.hands) break;
    takeOff.push({ index: o.index, name: o.name });
    free += o.hands;
  }
  if (!takeOff.length) return null;
  return { reason: use.hands === 2 ? `${name} needs both hands` : `${name} needs a free hand`, takeOff };
}

/** The row taken off: not equipped, and in no hand any more. */
export function takenOffRow<T extends object>(row: T): T {
  const { hand: _hand, ...rest } = row as T & { hand?: unknown };
  return { ...rest, equipped: false } as unknown as T;
}

/** The inventory with the rows taken off (takenOffRow); a row whose name no longer matches is left alone. */
export function takeOffRows<T extends object>(inventory: readonly T[], takeOff: readonly EquipTakeOff[]): T[] {
  return inventory.map((raw, i) => (takeOff.some((t) => t.index === i && t.name === rowName(raw)) ? takenOffRow(raw) : raw));
}

const COUNT_WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const countWord = (n: number) => COUNT_WORDS[n] ?? String(n);

/**
 * What the equipped rows hold past the slots, said on the rows involved:
 * "Two armors equipped" on each body armor, "Three hands in use" on each held
 * item. Said whatever the rule's mode; by hand it is all the rule does.
 */
export function equipSlotWarnings(inventory: readonly unknown[]): Map<number, string> {
  const equipped = inventory.flatMap((raw, i) => (recOf(raw).equipped ? [{ index: i, use: equipSlotUse(raw), hands: handsFilled(raw) }] : []));
  const armors = equipped.filter((e) => e.use.body);
  const held = equipped.filter((e) => e.hands > 0);
  const hands = held.reduce((sum, e) => sum + e.hands, 0);
  const warnings = new Map<number, string>();
  if (armors.length > 1) for (const e of armors) warnings.set(e.index, `${countWord(armors.length)} armors equipped`);
  if (hands > 2) for (const e of held) warnings.set(e.index, `${countWord(hands)} hands in use`);
  return warnings;
}

/** Campaign.automation.equipSlots; `suggest` where the campaign never set it and for a sheet without a campaign. */
export function equipSlotsMode(automation: unknown): 'auto' | 'suggest' | 'manual' {
  const mode = (automation as { equipSlots?: unknown } | null | undefined)?.equipSlots;
  return mode === 'auto' || mode === 'manual' ? mode : 'suggest';
}

/**
 * A saved sheet under the Auto rule wears one body armor: where `after` has
 * more than one equipped, the one newly equipped since `before` stays (the
 * last listed where none or several are new) and the others are taken off.
 * Hands are left as sent. Returns `after` itself where nothing changes.
 */
export function withOneBodyArmor<T>(before: unknown, after: T): T {
  const rows = recOf(after).inventory;
  if (!Array.isArray(rows)) return after;
  const worn = rows.flatMap((raw, i) => (recOf(raw).equipped && equipSlotUse(raw).body ? [i] : []));
  if (worn.length < 2) return after;
  const old = recOf(before).inventory;
  const was = (i: number) => Array.isArray(old) && recOf(old[i]).equipped === true && rowName(old[i]) === rowName(rows[i]) && equipSlotUse(old[i]).body;
  const fresh = worn.filter((i) => !was(i));
  const keep = fresh.length ? fresh[fresh.length - 1] : worn[worn.length - 1];
  return { ...after, inventory: rows.map((raw, i) => (worn.includes(i) && i !== keep ? takenOffRow(recOf(raw)) : raw)) } as T;
}

/** Class names on the sheet: the class levels where it keeps them, else those its class line names with their levels ("Fighter 3 / Rogue 2"), else the whole line. */
function classNames(data: unknown): string[] {
  const sheet = recOf(data);
  const classes = Array.isArray(sheet.classes) ? sheet.classes.map((c) => recOf(c).name).filter((n): n is string => typeof n === 'string') : [];
  const line = classes.length > 0 ? [] : sheetClassLevels(data).map((c) => c.name);
  const names = classes.length > 0 ? classes : line.length > 0 ? line : typeof sheet.class === 'string' ? [sheet.class] : [];
  return names.map((n) => n.trim().toLowerCase());
}

/** Whether the sheet has a class, by name, at any level: a class level, or one its class line names. */
export const sheetHasClass = (data: unknown, className: string): boolean => classNames(data).includes(className.trim().toLowerCase());

/** How many spells a class prepares: `ability`'s modifier plus the class level, or plus half of it rounded down; at least one. */
export interface PreparedRule {
  ability: FifthEditionAbilityName;
  level: 'full' | 'half';
}

/**
 * How a class of the library casts where the name tables here do not say it:
 * written onto the sheet's class as the level-up or the builder takes a level
 * (classCastingOf), so every reader of the sheet has it, on the server too.
 */
export interface ClassCasting {
  casterKind: CasterKind;
  spellcastingAbility?: FifthEditionAbilityName;
  preparedSpells?: PreparedRule;
}

/** One class on the sheet with its level, and its own casting where the sheet keeps it. */
export interface ClassLevel {
  name: string;
  level: number;
  casting?: ClassCasting;
}

const isAbilityName = (value: unknown): value is FifthEditionAbilityName => FIFTH_EDITION_ABILITY_NAMES.includes(value as FifthEditionAbilityName);

/** `casting` of a stored class; undefined where it has none that reads. */
function readClassCasting(raw: unknown): ClassCasting | undefined {
  const c = recOf(raw);
  if (!CASTER_KINDS.includes(c.casterKind as CasterKind)) return undefined;
  const p = recOf(c.preparedSpells);
  return {
    casterKind: c.casterKind as CasterKind,
    ...(isAbilityName(c.spellcastingAbility) ? { spellcastingAbility: c.spellcastingAbility } : {}),
    ...(isAbilityName(p.ability) && (p.level === 'full' || p.level === 'half') ? { preparedSpells: { ability: p.ability, level: p.level } } : {}),
  };
}

/**
 * What a class row of the library says of its casting, as the sheet keeps it:
 * only for a row with a prepared count of its own or of the kind `half-up`.
 * Undefined for any other, which the sheet reads by the class's name as before.
 */
export function classCastingOf(row: { casterKind: CasterKind; spellcastingAbility?: string; preparedSpells?: { ability?: string; level: 'full' | 'half' } }): ClassCasting | undefined {
  const own = row.preparedSpells;
  if (row.casterKind === 'none' || (row.casterKind !== 'half-up' && !own)) return undefined;
  return readClassCasting({
    casterKind: row.casterKind,
    spellcastingAbility: row.spellcastingAbility,
    ...(own ? { preparedSpells: { ability: own.ability ?? row.spellcastingAbility, level: own.level } } : {}),
  });
}

/**
 * The classes on the sheet with their levels: `classes` where the sheet keeps
 * them, else the class line ("Wizard", or "Fighter 3 / Rogue 2"), a single
 * class taking the sheet's level.
 */
export function sheetClassLevels(data: unknown): ClassLevel[] {
  const sheet = recOf(data);
  const kept = Array.isArray(sheet.classes)
    ? sheet.classes.flatMap((raw) => {
        const c = recOf(raw);
        const casting = readClassCasting(c.casting);
        return typeof c.name === 'string' && c.name.trim() && typeof c.level === 'number' && c.level > 0 ? [{ name: c.name.trim(), level: Math.floor(c.level), ...(casting ? { casting } : {}) }] : [];
      })
    : [];
  if (kept.length > 0) return kept;
  if (typeof sheet.class !== 'string' || !sheet.class.trim()) return [];
  const level = typeof sheet.level === 'number' && sheet.level > 0 ? Math.floor(sheet.level) : 0;
  const parts = sheet.class.split('/').map((part) => part.trim()).filter(Boolean);
  return parts.flatMap((part) => {
    const named = /^(.*?)\s+(\d{1,2})$/.exec(part);
    const entry = named ? { name: named[1].trim(), level: Number(named[2]) } : { name: part, level: parts.length === 1 ? level : 0 };
    return entry.level > 0 ? [entry] : [];
  });
}

/** SRD 5.1, their tables: no spells at 1st level. */
const CASTS_FROM_SECOND: ReadonlySet<string> = new Set(['paladin', 'ranger']);

/** Whether a class of the sheet has no spells yet at its level: by the caster kind the sheet keeps for it (a `half-up` class casts from its 1st), else by its name. */
export const castsNotYet = ({ name, level, casting }: ClassLevel): boolean => (casting
  ? casting.casterKind !== 'pact' && !hasSpellcastingFeature({ kind: casting.casterKind, level }, '2014')
  : level < 2 && CASTS_FROM_SECOND.has(name.trim().toLowerCase()));

/** The levels the sheet has in a class, by name; 0 for none. */
function levelIn(data: unknown, className: string): number {
  return sheetClassLevels(data).filter((c) => c.name.toLowerCase() === className).reduce((total, c) => total + c.level, 0);
}

/** A magic item's name without the bonus ("Chain Mail +1", "Shield, +1" → "Chain Mail", "Shield"): the bonus is a term of its own. */
const withoutBonus = (name: string): string => itemDisplayName(name).replace(/,?\s+\+[1-3]$/, '');

/**
 * The Armor Class the sheet works out from what it holds, with its terms.
 *
 * SRD 5.1, "Armor and Shields": body armor gives its base AC, plus the
 * Dexterity modifier for light armor, the modifier up to +2 for medium and
 * none for heavy; a shield adds its value (2). Without armor, 10 plus
 * Dexterity. Without body armor, a base of its own from an effect (a `set`
 * of the Armor Class, effects/evaluate.ts baseCandidates) is used where it
 * beats that: Unarmored Defense (SRD 5.1, Barbarian: 10 + Dexterity +
 * Constitution; Monk: + Wisdom, not with a shield), an active effect's
 * `acBase` (SRD 5.1, Mage Armor: "base AC becomes 13 + its Dexterity
 * modifier", target "isn't wearing armor"; a shield still adds). The bonuses
 * then add, each a term named after its source (statTerms): an active
 * effect's `acBonus`, an equipped item's own `acBonus` (attuned where it
 * asks), an item's SRD mapping (Ring of Protection, Cloak of Protection).
 * A worn armor's or shield's magic bonus is its `armor.bonus` (set by hand
 * or from its library item); without one, and without an `acBonus` on the
 * row, a "+N" in its name ("+1 Chain Mail") is a term of its own. A row
 * with no `armor` data is the SRD armor its name gives (srdArmorByName, the
 * "+N" aside), else no armor.
 *
 * Unarmored Defense is data in the SRD mapping table (effects/srdFeatures.class.ts),
 * applied while the sheet has the class. `mods` defaults to the sheet's own
 * modifiers (effects/evaluate.ts sheetModifiers).
 *
 * Not worked out, as the sheet holds no structured data for it: the Defense
 * fighting style.
 */
export function fifthEditionArmorClassBreakdown(data: unknown, mods: readonly SourcedModifier[] = sheetModifiers(data)): Breakdown {
  // Where no magic works, magic armor is the plain one (effects/antimagic.ts).
  const worn = wornArmor(data, mods.some(({ modifier: m }) => m.kind === 'knack' && m.does === 'noMagic'));
  const body = bestWorn(worn, 'body');
  const shield = bestWorn(worn, 'shield');
  const dex = sheetAbilityModifier(data, 'dexterity');
  const terms: BreakdownTerm[] = [];
  if (body) {
    // The names as the sheet shows them, the bonus after the name ("Chain Mail +1").
    terms.push({ label: body.magic ? withoutBonus(body.name) : itemDisplayName(body.name), amount: body.value, kind: 'item', key: 'armor' });
    if (body.magic) terms.push({ label: 'Magic armor', amount: body.magic, kind: 'item', key: 'armor' });
    if (body.kind === 'light') terms.push(abilityTermOf('dexterity', dex));
    else if (body.kind === 'medium') {
      const cap = mods.reduce((most, { modifier: m }) => (m.kind === 'mediumArmor' ? Math.max(most, m.dexCap ?? 0) : most), 2);
      terms.push({ ...abilityTermOf('dexterity', Math.min(cap, dex)), ...(dex > cap && { label: `Dexterity (max ${cap})` }) });
    }
  } else {
    // The highest base wins, the usual one on a tie; a base without `ifHigher` is used whatever the usual one gives.
    const candidates = baseCandidates('ac', mods, data);
    const forced = candidates.filter((c) => !c.ifHigher).map((c) => c.terms);
    const standard: BreakdownTerm[] = [{ label: 'Base', amount: 10 }, abilityTermOf('dexterity', dex)];
    const options = forced.length ? forced : [standard, ...candidates.map((c) => c.terms)];
    terms.push(...options.reduce((top, candidate) => (sum(candidate) > sum(top) ? candidate : top)));
  }
  if (shield) terms.push({ label: shield.magic ? withoutBonus(shield.name) : itemDisplayName(shield.name), amount: shield.value, kind: 'item', key: 'shield' }, ...(shield.magic ? [{ label: 'Magic shield', amount: shield.magic, kind: 'item' as const, key: 'shield' }] : []));
  // What the others add to: the armor, or the base that stands in its place.
  if (terms[0] && terms[0].label !== 'Base') terms[0] = { ...terms[0], base: true };
  terms.push(...statTerms(['ac'], mods, data));
  // A floor (Barkskin: "can't be less than 16, regardless of what kind of armor it is wearing") lifts the total, as a term of its own.
  const floor = acFloor(mods, data);
  if (floor && sum(terms) < floor.value) terms.push({ label: `${floor.label} (at least ${floor.value})`, amount: floor.value - sum(terms), kind: floor.kind });
  return breakdown(terms);
}

/**
 * The speed the sheet works out: the species' base speed (`baseSpeed`) less
 * 10 feet in body armor whose Strength requirement the character does not
 * meet (SRD 5.1, "Armor"; not a dwarf), then exhaustion by the campaign's rule
 * (exhaustionSpeed: 2014 halves it at level 2 and makes it 0 at level 5, 2024
 * takes 5 feet a level). Without a rule, exhaustion is left out: the speed
 * stored, printed and edited is the character's own, and only the sheet
 * shown at the table applies the passing state. Null where the sheet keeps no base speed. Effect
 * bonuses to the walking speed are terms before exhaustion (statTerms): Fast Movement and
 * Unarmored Movement (SRD 5.1, Barbarian and Monk) are data in the SRD mapping table
 * (effects/srdFeatures.class.ts). With a rule, a grappled or restrained sheet's speed is 0
 * (speedZeroCondition), as exhaustion is counted. A `speedScale` (Haste, Slow) multiplies the speed after the bonuses.
 * `load` is what the carried weight does (sheetSpeedLoad): the feet the encumbrance variant takes off, after the
 * bonuses and Haste or Slow, before exhaustion, and the cap at 5 feet over the carrying capacity after it.
 * Not worked out, as the sheet holds no structured data for them: spells.
 */
export function fifthEditionSpeedBreakdown(data: unknown, exhaustionRule?: ExhaustionRule, mods: readonly SourcedModifier[] = sheetModifiers(data), load: SpeedLoad = { feet: 0 }): Breakdown | null {
  const base = recOf(data).baseSpeed;
  if (typeof base !== 'number' || !Number.isFinite(base)) return null;
  const storedStrength = recOf(recOf(recOf(data).stats).strength).score;
  const strength = typeof storedStrength === 'number' ? sheetAbilityScore(data, 'strength', storedStrength) : storedStrength;
  const body = bestWorn(wornArmor(data), 'body');
  // Heavy armor never slows a dwarf (SRD 5.1, Dwarf, Speed).
  const dwarf = body?.kind === 'heavy' && /\bdwarf\b/i.test(String(recOf(data).race ?? ''));
  const short = !load.variant && !dwarf && !!body?.strengthReq && typeof strength === 'number' && strength < body.strengthReq;
  const terms: BreakdownTerm[] = [{ label: 'Base', amount: base }, ...(short && body ? [{ label: `${body.name} (Strength ${body.strengthReq})`, amount: -10 }] : [])];
  terms.push(...statTerms(['speed.walk'], mods, data));
  // Haste doubles, Slow halves, a Haste's lethargy stops it: after the bonuses, before exhaustion. A half rounds down to 5 feet.
  const { factor, labels } = speedFactor(mods);
  if (factor !== 1) {
    const now = Math.max(0, sum(terms));
    const scaled = factor < 1 && factor > 0 ? Math.floor((now * factor) / 5) * 5 : now * factor;
    if (scaled !== now) terms.push({ label: `${labels.join(', ')} (×${factor})`, amount: scaled - now });
  }
  const slowed = slowedTerms(terms, data, exhaustionRule, load);
  // At the table (a rule given), a condition that makes the speed 0 takes what is left, bonuses included ("can't benefit from any bonus to its speed").
  const stopped = exhaustionRule ? speedZeroCondition(recOf(data).conditions) : null;
  const left = sum(slowed);
  return breakdown(stopped && left > 0 ? [...slowed, { label: stopped, amount: -left, kind: 'condition' }] : slowed);
}

/**
 * The conditions that make a creature's speed 0 (SRD 5.1, Conditions): Grappled and Restrained say so, and a paralyzed,
 * petrified, stunned or unconscious creature "can't move". Incapacitated alone stops no movement.
 */
export const SPEED_ZERO_CONDITIONS = ['grappled', 'restrained', 'paralyzed', 'petrified', 'stunned', 'unconscious'] as const;

/** The first condition in `conditions` that makes the speed 0, as a term names it ("Grappled"), or null. Any spelling of the name counts. */
export function speedZeroCondition(conditions: unknown): string | null {
  const names = Array.isArray(conditions) ? conditions.filter((c): c is string => typeof c === 'string').map((c) => c.trim().toLowerCase()) : [];
  const found = SPEED_ZERO_CONDITIONS.find((c) => names.includes(c));
  return found ? found.charAt(0).toUpperCase() + found.slice(1) : null;
}

/** A speed with the conditions counted: 0 under one of SPEED_ZERO_CONDITIONS, else as it is. */
export function conditionSpeed(speed: number, conditions: unknown): number {
  return speedZeroCondition(conditions) ? 0 : speed;
}

/**
 * Whether the armor in use is one the sheet has no armor data for: an
 * equipped row (attuned where it asks) with no `armor` that reads as armor,
 * by an "AC" in the notes a library item brings or by its name (the SRD's
 * armor and shield names). The numbers worked out then leave it out, so they
 * are not to be trusted or offered. Only ever a warning, never a term.
 */
const ARMOR_NAME = /\b(padded|leather|studded|hide|chain shirt|scale mail|breastplate|half plate|ring mail|chain mail|splint|plate|shield|armou?r)\b/i;
export function fifthEditionLooksLikeArmor(row: Record<string, unknown>): boolean {
  return /\bAC\b/.test(typeof row.notes === 'string' ? row.notes : '') || ARMOR_NAME.test(typeof row.name === 'string' ? row.name : '');
}

export function fifthEditionArmorDataMissing(data: unknown): boolean {
  const inventory = recOf(data).inventory;
  if (!Array.isArray(inventory)) return false;
  return inventory.some((raw) => {
    const row = recOf(raw);
    if (!row.equipped || (row.requiresAttunement && !row.attuned) || armorOfRow(row)) return false;
    return fifthEditionLooksLikeArmor(row);
  });
}

/** Typed unless the sheet says computed (and can work it out): a number a player typed is theirs from then on, and a sheet saved before the mode existed is all typed. */
function statMode(mode: unknown, computed: Breakdown | null): StatMode {
  return mode === 'computed' && computed ? 'computed' : 'manual';
}

function effectiveStat(mode: unknown, stored: unknown, computed: Breakdown | null, incomplete: boolean): EffectiveStat {
  const resolved = statMode(mode, computed);
  return { value: resolved === 'computed' ? computed?.total : typeof stored === 'number' ? stored : undefined, mode: resolved, computed, incomplete };
}

/** The Armor Class as the sheet shows it: worked out, or the number typed. */
export function fifthEditionArmorClass(data: unknown, mods: readonly SourcedModifier[] = sheetModifiers(data)): EffectiveStat {
  const sheet = recOf(data);
  return effectiveStat(sheet.acMode, sheet.armorClass, fifthEditionArmorClassBreakdown(data, mods), fifthEditionArmorDataMissing(data));
}

/** The speed as the sheet shows it: worked out (with exhaustion by the campaign's rule, where one is given), or the number typed. */
export function fifthEditionSpeed(data: unknown, exhaustionRule?: ExhaustionRule, mods: readonly SourcedModifier[] = sheetModifiers(data), load?: SpeedLoad): EffectiveStat {
  const sheet = recOf(data);
  return effectiveStat(sheet.speedMode, sheet.speed, fifthEditionSpeedBreakdown(data, exhaustionRule, mods, load), fifthEditionArmorDataMissing(data));
}

/** The speeds besides walking a feature may give (effects/model.ts SPEED_KINDS). */
export const OTHER_SPEED_KINDS = ['fly', 'swim', 'climb', 'burrow'] as const;
export type OtherSpeedKind = (typeof OTHER_SPEED_KINDS)[number];

/**
 * The speeds besides walking that the sheet's features give: for each kind, the
 * best base a `set` on `speed.<kind>` gives (a number, or with `asWalk` the
 * walking speed where that is more), then the `speed.<kind>` bonuses, then
 * exhaustion by the campaign's rule where one is given, as the walking speed
 * takes it; a `speedScale` (Haste, Slow) multiplies each after its bonuses. A kind no feature gives a base is left out; `sources` names what
 * made it. A fly speed of 30: { kind: 'set', target: 'speed.fly', value: 30 }.
 */
export function fifthEditionOtherSpeeds(data: unknown, exhaustionRule?: ExhaustionRule, mods: readonly SourcedModifier[] = sheetModifiers(data), load: SpeedLoad = { feet: 0 }): Array<{ kind: OtherSpeedKind; feet: number; sources: string[] }> {
  // The walking speed before any `speedScale`, which then scales every speed once, as it does the walking speed.
  const walk = fifthEditionSpeed(data, undefined, mods.filter(({ modifier: m }) => m.kind !== 'speedScale'), { feet: 0, variant: load.variant }).value ?? 0;
  const level = exhaustionLevel(recOf(data).exhaustionLevel);
  const { factor, labels } = speedFactor(mods);
  return OTHER_SPEED_KINDS.flatMap((kind) => {
    const target: StatTarget = `speed.${kind}`;
    let best: { feet: number; label: string } | null = null;
    for (const c of baseCandidates(target, mods, data)) {
      const feet = Math.max(sum(c.terms), c.asWalk ? walk : 0);
      if (feet > 0 && (!best || feet > best.feet)) best = { feet, label: c.label };
    }
    if (!best) return [];
    const bonuses = statTerms([target], mods, data);
    const bonused = Math.max(0, best.feet + sum(bonuses));
    const scaled = factor < 1 && factor > 0 ? Math.floor((bonused * factor) / 5) * 5 : bonused * factor;
    const before = Math.max(0, scaled - load.feet);
    const tired = exhaustionRule ? exhaustionSpeed(before, level, exhaustionRule) : before;
    const feet = load.over ? Math.min(OVER_CAPACITY_SPEED, tired) : tired;
    return [{ kind, feet, sources: [...new Set([best.label, ...bonuses.map((t) => t.label), ...(factor !== 1 ? labels : [])])] }];
  });
}

/** "fly 30 ft, swim 30 ft": the other speeds for the speed tile's line; empty for none. */
export const otherSpeedsText = (speeds: ReadonlyArray<{ kind: OtherSpeedKind; feet: number }>): string => speeds.map((s) => `${s.kind} ${s.feet} ft`).join(', ');

// ---------------------------------------------------------------------------
// Armor by name: the SRD's armor table (Mistwarden, 2026-12-12)
// ---------------------------------------------------------------------------

/**
 * SRD 5.1, "Armor": the armor and shield a character starts with, read by
 * name. Matches the whole name only (an article and "armor" may be left out),
 * so a magic armor ("+1 chain mail") or anything else gives nothing and keeps
 * the Armor Class the player typed.
 */
const SRD_ARMOR: Array<[RegExp, ItemArmor]> = [
  [/^padded( armou?r)?$/, { kind: 'light', base: 11, stealthDisadvantage: true }],
  [/^leather( armou?r)?$/, { kind: 'light', base: 11 }],
  [/^studded leather( armou?r)?$/, { kind: 'light', base: 12 }],
  [/^hide( armou?r)?$/, { kind: 'medium', base: 12 }],
  [/^chain shirt$/, { kind: 'medium', base: 13 }],
  [/^scale mail$/, { kind: 'medium', base: 14, stealthDisadvantage: true }],
  [/^breastplate$/, { kind: 'medium', base: 14 }],
  [/^half plate( armou?r)?$/, { kind: 'medium', base: 15, stealthDisadvantage: true }],
  [/^ring mail$/, { kind: 'heavy', base: 14, stealthDisadvantage: true }],
  [/^chain mail$/, { kind: 'heavy', base: 16, strengthReq: 13, stealthDisadvantage: true }],
  [/^splint( armou?r)?$/, { kind: 'heavy', base: 17, strengthReq: 15, stealthDisadvantage: true }],
  [/^plate( armou?r)?$/, { kind: 'heavy', base: 18, strengthReq: 15, stealthDisadvantage: true }],
  [/^(wooden )?shield$/, { kind: 'shield', base: 2 }],
];

export function srdArmorByName(name: string): ItemArmor | undefined {
  const plain = name.trim().toLowerCase().replace(/^(an?|the)\s+/, '');
  const found = SRD_ARMOR.find(([pattern]) => pattern.test(plain));
  return found ? { ...found[1] } : undefined;
}

// ---------------------------------------------------------------------------
// Prepared spells (Mistwarden, 2026-12-12)
// ---------------------------------------------------------------------------

/**
 * SRD 5.1, "Preparing and Casting Spells" in each class: the number of spells
 * a prepared caster may prepare. Cleric and Druid: Wisdom modifier + class
 * level; Wizard: Intelligence modifier + wizard level; Paladin: Charisma
 * modifier + half the paladin level, rounded down, from 2nd level. Each "(minimum of one
 * spell)". Domain, oath and other always-prepared spells "don't count against"
 * it, and a cantrip is never prepared. A class with a prepared count of its
 * own (ClassCasting) goes by that, whatever its name.
 */
const PREPARED_CASTERS: Record<string, PreparedRule & { name: string }> = {
  cleric: { name: 'Cleric', ability: 'wisdom', level: 'full' },
  druid: { name: 'Druid', ability: 'wisdom', level: 'full' },
  wizard: { name: 'Wizard', ability: 'intelligence', level: 'full' },
  paladin: { name: 'Paladin', ability: 'charisma', level: 'half' },
};

/** How a class of the sheet prepares: by its own count, else by its name; undefined for one that does not. */
function preparedRule(c: Pick<ClassLevel, 'name' | 'casting'>): (PreparedRule & { name: string }) | undefined {
  const own = c.casting?.preparedSpells;
  return own ? { ...own, name: c.name } : PREPARED_CASTERS[c.name.toLowerCase()];
}

/** SRD 5.1: these classes know their spells ("Spells Known") and prepare none; the Ranger's SRD text is the same. */
const KNOWN_CASTERS = ['bard', 'sorcerer', 'warlock', 'ranger'];

/** Whether a class is known to cast: it prepares its spells, knows them, or the sheet keeps how it casts. */
const casts = (c: Pick<ClassLevel, 'name' | 'casting'>): boolean => !!preparedRule(c) || KNOWN_CASTERS.includes(c.name.toLowerCase()) || (!!c.casting && c.casting.casterKind !== 'none');

/** The maximum of prepared spells as the sheet shows it. */
export interface PreparedMax {
  /** The character prepares spells: a prepare control and a count are in order. False for a caster who knows its spells. */
  prepares: boolean;
  /** The number, or undefined where there is none (a hand maximum not typed yet, or a class the sheet has no formula for). */
  max: number | undefined;
  mode: StatMode;
  /** What the sheet works out from the classes; null where it cannot (no prepared class, or the 2024 edition, which has no table here yet). */
  computed: Breakdown | null;
  /**
   * Each prepared class's own maximum, as if single-classed, and the spells
   * prepared for it: only where a spell row names its class (`class`) and the
   * maximum is worked out. A row without a class counts toward none of them.
   */
  byClass?: Array<{ name: string; max: number; prepared: number }>;
}

/** The number of spells a class prepares, with its terms, minimum one. */
function preparedByClass(data: unknown, rule: PreparedRule & { name: string }, level: number): BreakdownTerm[] {
  const half = rule.level === 'half';
  const terms: BreakdownTerm[] = [
    { label: `${half ? 'Half ' : ''}${rule.name} level`, amount: half ? Math.floor(level / 2) : level },
    abilityTermOf(rule.ability, sheetAbilityModifier(data, rule.ability)),
  ];
  const total = sum(terms);
  return total < 1 ? [...terms, { label: `Minimum of one (${rule.name})`, amount: 1 - total }] : terms;
}

/** One class's own maximum of prepared spells, as if single-classed; undefined for a class that prepares none. */
export function classPreparedMax(data: unknown, name: string): number | undefined {
  const own = sheetClassLevels(data).find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
  const rule = own && preparedRule(own);
  return own && rule ? sum(preparedByClass(data, rule, own.level)) : undefined;
}

/**
 * How many spells the sheet may prepare. A sheet that never said (no
 * `preparedMaxMode`) follows its classes; `manual` uses the typed
 * `preparedMax`. Multiclass: each prepared class on its own, added up (spell
 * rows keep no class). The 2024 edition has no table here yet: every caster
 * prepares, and the maximum is the typed one. Over the maximum is allowed,
 * which nothing here refuses.
 */
export function fifthEditionPreparedMax(data: unknown, edition?: string): PreparedMax {
  const sheet = recOf(data);
  const classes = sheetClassLevels(data);
  const prepared = classes.flatMap((c) => { const rule = castsNotYet(c) ? undefined : preparedRule(c); return rule ? [{ name: c.name, terms: preparedByClass(data, rule, c.level) }] : []; });
  const known = classes.some((c) => KNOWN_CASTERS.includes(c.name.toLowerCase()));
  const second = edition === '2024';
  const computed = !second && prepared.length > 0 ? breakdown(prepared.flatMap((c) => c.terms)) : null;
  const mode: StatMode = sheet.preparedMaxMode === 'manual' || !computed ? 'manual' : 'computed';
  const typed = typeof sheet.preparedMax === 'number' && Number.isFinite(sheet.preparedMax) ? sheet.preparedMax : undefined;
  // SRD 5.1 and 5.2, "Multiclassing", Spellcasting: "for each class individually, as if you were a single-classed member of that class".
  const rows = Array.isArray(recOf(sheet.spellcasting).spells) ? (recOf(sheet.spellcasting).spells as unknown[]).map(recOf) : [];
  const byClass = computed && rows.some((r) => typeof r.class === 'string' && r.class.trim())
    ? prepared.map((c) => ({
      name: c.name,
      max: sum(c.terms),
      prepared: rows.filter((r) => typeof r.class === 'string' && r.class.trim().toLowerCase() === c.name.toLowerCase()
        && countsAsPrepared(r as { level: number; prepared?: boolean; alwaysPrepared?: boolean })).length,
    }))
    : undefined;
  return {
    prepares: second || prepared.length > 0 || !known,
    max: mode === 'computed' ? computed?.total : typed,
    mode,
    computed,
    ...(byClass ? { byClass } : {}),
  };
}

/**
 * Whether a spell of the sheet is one to prepare: by the class its row names, else by the character's classes whose spell list has it
 * (`lists`, the library's), else by all of them, those without spells yet aside. Without lists a class that casts nothing is aside too:
 * a row beside fighter levels is the wizard's. Unclear (one of those knows its spells, or the lists name none of them) is no. In 2024 all prepare.
 */
export function spellIsToPrepare(data: unknown, rowClass: string | undefined, lists: readonly string[] | undefined, edition?: string): boolean {
  if (edition === '2024') return true;
  const own = rowClass?.trim().toLowerCase();
  const classes: Array<Pick<ClassLevel, 'name' | 'casting'>> = sheetClassLevels(data).filter((c) => !castsNotYet(c));
  const listed = classes.filter((c) => lists?.some((l) => l.toLowerCase() === c.name.toLowerCase()));
  const from = own ? [classes.find((c) => c.name.toLowerCase() === own) ?? { name: own }] : listed.length ? listed : lists?.length ? classes : classes.filter(casts);
  return from.length > 0 && from.every((c) => !!preparedRule(c));
}

/** A spell that counts toward the maximum: a levelled spell marked prepared, not one that is always prepared. */
export const countsAsPrepared = (spell: { level: number; prepared?: boolean; alwaysPrepared?: boolean }): boolean =>
  spell.level > 0 && spell.prepared === true && spell.alwaysPrepared !== true;

/** A spell that is prepared, whether chosen or always. */
export const isPrepared = (spell: { prepared?: boolean; alwaysPrepared?: boolean }): boolean => spell.prepared === true || spell.alwaysPrepared === true;

/**
 * Whether a spell row waits to be prepared before it can be cast: a levelled one, not prepared, of a class that prepares its spells.
 * One of a class that knows its spells is ready beside a class that prepares (SRD 5.1, "Multiclassing": "for each class individually").
 */
export const awaitsPreparing = (
  data: unknown, spell: { level?: number; class?: string; prepared?: boolean; alwaysPrepared?: boolean }, lists?: readonly string[], edition?: string,
): boolean => (spell.level ?? 0) > 0 && !isPrepared(spell) && fifthEditionPreparedMax(data, edition).prepares && spellIsToPrepare(data, spell.class, lists, edition);

// ---------------------------------------------------------------------------
// Spell slots (Mistwarden, 2026-12-12)
// ---------------------------------------------------------------------------
//
// Every number below was read from the SRD text (Open5e's copies of SRD 5.1,
// document "wotc-srd", and SRD 5.2, document "srd-2024"), not written from
// memory, and the two editions were compared table by table:
//
//   - the Multiclass Spellcaster table is the same in SRD 5.1 and 5.2, and is
//     row for row the table of each full caster (Bard, Cleric, Druid,
//     Sorcerer, Wizard) in both;
//   - the Paladin and Ranger tables are the same as each other in each
//     edition; SRD 5.1's start at 2nd level, SRD 5.2's at 1st;
//   - the Warlock's Spell Slots and Slot Level columns are the same in both.
//
// Neither SRD has a third caster, nor a half caster that counts its levels
// rounded up in SRD 5.1: both multiclass texts name only the five full
// casters and the Paladin and Ranger. The third caster and the half caster
// that rounds up (`half-up`) here are generic kinds for a class the library
// calls one (an imported book's), and their numbers are a convention, marked
// where they are used.

/** How a class casts: its own table's shape (backend validators/classes.ts ClassProgressionSchema). */
export const CASTER_KINDS = ['full', 'half', 'half-up', 'third', 'pact', 'none'] as const;
export type CasterKind = (typeof CASTER_KINDS)[number];

/** The edition whose slot rules apply: the campaign's, 2014 where it says none. */
export type SlotEdition = '2014' | '2024';
export const slotEditionOf = (edition: unknown): SlotEdition => (edition === '2024' ? '2024' : '2014');

/**
 * SRD 5.1 and SRD 5.2, "Multiclassing", Spellcasting: Multiclass Spellcaster,
 * spell slots per spell level by caster level 1 to 20 (index 0 is 1st level).
 * Also each full caster's own table, in both editions.
 */
export const MULTICLASS_SPELL_SLOTS: readonly (readonly number[])[] = [
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

/** SRD 5.1 Wizard (and Bard, Cleric, Druid, Sorcerer) table; SRD 5.2 the same: the multiclass table. */
export const FULL_CASTER_SPELL_SLOTS = MULTICLASS_SPELL_SLOTS;

/** SRD 5.1, Paladin and Ranger tables, 1st to 20th level: none at 1st. */
export const HALF_CASTER_SPELL_SLOTS_2014: readonly (readonly number[])[] = [
  [],
  [2],
  [3],
  [3],
  [4, 2],
  [4, 2],
  [4, 3],
  [4, 3],
  [4, 3, 2],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2],
];

/** SRD 5.2, Paladin Features and Ranger Features tables, levels 1 to 20: two slots from level 1. Also a `half-up` caster's in both editions: the full table at half the level, rounded up. */
export const HALF_CASTER_SPELL_SLOTS_2024: readonly (readonly number[])[] = [
  [2],
  [2],
  [3],
  [3],
  [4, 2],
  [4, 2],
  [4, 3],
  [4, 3],
  [4, 3, 2],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2],
];

/**
 * A third caster's own table, levels 1 to 20, the same in both editions.
 * shortcut: in neither SRD; taken as the multiclass table at a third of the
 * level rounded up, from 3rd level, as the half casters' tables are at half.
 * Replace with the table of the book a third caster comes from, if it differs.
 */
export const THIRD_CASTER_SPELL_SLOTS: readonly (readonly number[])[] = [
  [],
  [],
  [2],
  [3],
  [3],
  [3],
  [4, 2],
  [4, 2],
  [4, 2],
  [4, 3],
  [4, 3],
  [4, 3],
  [4, 3, 2],
  [4, 3, 2],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 1],
];

/** SRD 5.1 Warlock table and SRD 5.2 Warlock Features table (the same): Pact Magic's slots and their one level, by warlock level 1 to 20. */
export const PACT_MAGIC_SLOTS: readonly { readonly count: number; readonly level: number }[] = [
  [1, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [2, 4], [2, 4], [2, 5], [2, 5],
  [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [4, 5], [4, 5], [4, 5], [4, 5],
].map(([count, level]) => ({ count, level }));

/**
 * SRD 5.1 and 5.2, Warlock, Mystic Arcanum: one spell of 6th level at 11th
 * warlock level, 7th at 13th, 8th at 15th, 9th at 17th. Each is cast once
 * without a slot and comes back on a long rest: a use, not a slot.
 */
export const MYSTIC_ARCANUM_LEVELS: readonly { readonly spellLevel: number; readonly warlockLevel: number }[] = [
  { spellLevel: 6, warlockLevel: 11 },
  { spellLevel: 7, warlockLevel: 13 },
  { spellLevel: 8, warlockLevel: 15 },
  { spellLevel: 9, warlockLevel: 17 },
];

/** One class of a character, as the slot rules read it. */
export interface CasterClass {
  kind: CasterKind;
  level: number;
}

const nineSlots = (row: readonly number[] | undefined): number[] => Array.from({ length: 9 }, (_, i) => row?.[i] ?? 0);
const tableRow = (table: readonly (readonly number[])[], level: number) => table[Math.min(20, Math.floor(level)) - 1];

/**
 * Whether a class at its level has the Spellcasting feature (Pact Magic is
 * not it). A full caster from 1st level; a half caster from 2nd in SRD 5.1 and
 * from 1st in SRD 5.2 (each class's table); a half caster that rounds up from
 * 1st in both, a third caster from 3rd (no SRD for either).
 */
export function hasSpellcastingFeature(c: CasterClass, edition: SlotEdition): boolean {
  if (c.kind === 'full' || c.kind === 'half-up') return c.level >= 1;
  if (c.kind === 'half') return c.level >= (edition === '2024' ? 1 : 2);
  return c.kind === 'third' && c.level >= 3;
}

/** A class's own slots at its level, single-classed: nine counts, 1st level first. Pact Magic and non-casters have none. */
export function singleClassSpellSlots(c: CasterClass, edition: SlotEdition): number[] {
  if (!hasSpellcastingFeature(c, edition)) return nineSlots(undefined);
  const table = c.kind === 'full' ? FULL_CASTER_SPELL_SLOTS
    : c.kind === 'third' ? THIRD_CASTER_SPELL_SLOTS
      : c.kind === 'half-up' || edition === '2024' ? HALF_CASTER_SPELL_SLOTS_2024 : HALF_CASTER_SPELL_SLOTS_2014;
  return nineSlots(tableRow(table, c.level));
}

/**
 * The level the Multiclass Spellcaster table is read at: all levels of a full
 * caster, half a half caster's rounded down (SRD 5.1) or up (SRD 5.2), each
 * class on its own; a `half-up` caster's half rounded up in both, a third
 * caster's third rounded down (no SRD: the conventions for them). Warlock levels never count. Only classes with the
 * Spellcasting feature count.
 */
export function multiclassCasterLevel(classes: readonly CasterClass[], edition: SlotEdition): number {
  return classes.filter((c) => hasSpellcastingFeature(c, edition)).reduce((total, c) => total + (
    c.kind === 'full' ? c.level
      : c.kind === 'half-up' ? Math.ceil(c.level / 2)
        : c.kind === 'half' ? (edition === '2024' ? Math.ceil(c.level / 2) : Math.floor(c.level / 2))
          : Math.floor(c.level / 3)
  ), 0);
}

/**
 * The slots of the Spellcasting feature, nine counts, 1st level first. The
 * Multiclass Spellcaster table only where two or more classes have the
 * feature; one class uses its own table (SRD 5.1 and 5.2, "Multiclassing":
 * "If you multiclass but have the Spellcasting feature from only one class,
 * follow the rules for that class"). Pact slots are not among them.
 */
export function standardSpellSlots(classes: readonly CasterClass[], edition: SlotEdition): number[] {
  const casters = classes.filter((c) => hasSpellcastingFeature(c, edition));
  if (casters.length === 0) return nineSlots(undefined);
  if (casters.length === 1) return singleClassSpellSlots(casters[0], edition);
  const level = multiclassCasterLevel(casters, edition);
  return level > 0 ? nineSlots(tableRow(MULTICLASS_SPELL_SLOTS, level)) : nineSlots(undefined);
}

/**
 * The highest level of spell a class can know or prepare at its level, as if
 * single-classed: the highest slot of its own table, or its pact slots' level.
 * Slots of a multiclass above it are for casting lower spells at a higher
 * level only (SRD 5.1 and 5.2, "Multiclassing", Spell Slots: "you can use
 * those slots, but only to cast your lower-level spells").
 */
export function highestSpellLevelFor(c: CasterClass, edition: SlotEdition): number {
  if (c.kind === 'pact') return pactMagicSlots(c.level)?.level ?? 0;
  return singleClassSpellSlots(c, edition).reduce((top, n, i) => (n > 0 ? i + 1 : top), 0);
}

/** Pact Magic at a warlock level: its slots and their one level (1st to 5th); null below 1st. */
export function pactMagicSlots(warlockLevel: number): { total: number; level: number } | null {
  const row = warlockLevel >= 1 ? PACT_MAGIC_SLOTS[Math.min(20, Math.floor(warlockLevel)) - 1] : undefined;
  return row ? { total: row.count, level: row.level } : null;
}

/** The spell levels of the Mystic Arcanum a warlock level has: [6, 7] at 13th. */
export const mysticArcanumLevels = (warlockLevel: number): number[] =>
  MYSTIC_ARCANUM_LEVELS.filter((a) => warlockLevel >= a.warlockLevel).map((a) => a.spellLevel);

/** A character's spell slots in their separate pools. */
export interface SpellSlotPools {
  /** The Spellcasting feature's slots, nine counts, 1st level first. */
  slots: number[];
  /** Pact Magic's slots, null without warlock levels. Back on a short or a long rest; they and the others cast each other's spells (SRD 5.1 and 5.2, "Multiclassing", Pact Magic). */
  pact: { total: number; level: number } | null;
  /** The Mystic Arcanum spell levels: uses, one each, back on a long rest; not slots. */
  arcanum: number[];
}

/** Every pool of slots the classes give. Pact levels of more than one pact class are added up (a homebrew second one). */
export function spellSlotPools(classes: readonly CasterClass[], edition: SlotEdition): SpellSlotPools {
  const warlock = classes.filter((c) => c.kind === 'pact').reduce((total, c) => total + c.level, 0);
  return { slots: standardSpellSlots(classes, edition), pact: pactMagicSlots(warlock), arcanum: mysticArcanumLevels(warlock) };
}

/** One chip of the slot grid: a level's slots, or the pact pool ("Pact", at its level). */
export interface SlotChip {
  label: '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'Pact';
  level: number;
  total: number;
  expended: number;
}

/**
 * The slots a sheet holds, as the chip grid shows them: each level with a
 * total, lowest first, then the pact pool where the sheet keeps one apart
 * (`spellcasting.pactSlots`). A sheet saved before that keeps its pact slots
 * among the others, and shows them so.
 */
export function slotChips(data: unknown): SlotChip[] {
  const spellcasting = recOf(recOf(data).spellcasting);
  const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0);
  const chips: SlotChip[] = [];
  for (let level = 1; level <= 9; level++) {
    const slot = recOf(recOf(spellcasting.slots)[String(level)]);
    const total = count(slot.total);
    if (total > 0) chips.push({ label: String(level) as SlotChip['label'], level, total, expended: Math.min(total, count(slot.expended)) });
  }
  const pact = recOf(spellcasting.pactSlots);
  const total = count(pact.total);
  const level = count(pact.level);
  if (total > 0 && level >= 1 && level <= 9) chips.push({ label: 'Pact', level, total, expended: Math.min(total, count(pact.expended)) });
  return chips;
}

// ---------------------------------------------------------------------------
// Feature building blocks (Mistwarden, 2026-12-12)
// ---------------------------------------------------------------------------
//
// Data a 5E feature may carry, beside its uses, and the pure maths over it:
//
//   - a pool spent in any amount (`pool`), its maximum a number or a formula
//     of a class's level;
//   - a die it grants to another character (`grant`), who keeps it on their
//     sheet (`grantedDice`) until a roll spends it;
//   - a reroll rule (`reroll`) applied by the server as it rolls;
//   - a damage rider (`rider`) the roll menu offers on a damage roll.
//
// Each is set on the feature by its owner (or offered by `srdFeatureBlocks`
// for an SRD feature the player adds); nothing writes them onto a stored
// sheet. Every number they give can be typed by hand instead: a typed pool
// maximum is a number, and a typed number wins over a formula.
//
// Rules references: SRD 5.1 class features Bardic Inspiration, Rage, Sneak
// Attack, Lay on Hands, Divine Smite, Ki, Font of Magic (sorcery points), the
// Great Weapon Fighting style, and the halfling's Lucky trait.

/** When a feature's uses or pool come back: a short rest, a long rest, dawn, or only by hand. */
export type FeatureRecharge = 'short' | 'long' | 'dawn' | 'none';
export const FEATURE_RECHARGES: readonly FeatureRecharge[] = ['short', 'long', 'dawn', 'none'];

/** The rests that bring back what recharges on each. */
const RECHARGED_BY: Record<'short' | 'long', readonly FeatureRecharge[]> = { short: ['short'], long: ['short', 'long', 'dawn'] };

/** Whether a rest of `kind` brings back what recharges on `recharge`. */
export const rechargesOn = (recharge: FeatureRecharge, kind: 'short' | 'long'): boolean => RECHARGED_BY[kind].includes(recharge);

/** The highest class level a formula reads. */
export const LEVEL_FORMULA_MAX_LEVEL = 20;
/** The largest number a formula's factor or bonus may hold. */
const FORMULA_NUMBER_MAX = 100;

/**
 * A number that follows the levels a sheet has in one class, or in all of them together (`class: '*'`). With `steps`,
 * the value of the last row whose level the class has reached (rows in
 * rising order of level; 0 below the first). Otherwise the level,
 * divided by `divideUp` and rounded up where given, times `times`, plus
 * `plus`, and 0 below `fromLevel`.
 *
 *   Lay on Hands:          { class: 'paladin', times: 5 }
 *   Ki, sorcery points:    { class: 'monk', fromLevel: 2 }
 *   Sneak Attack dice:     { class: 'rogue', divideUp: 2 }
 *   Bardic Inspiration die: { class: 'bard', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }, { level: 10, value: 10 }, { level: 15, value: 12 }] }
 *   Rage damage:           { class: 'barbarian', steps: [{ level: 1, value: 2 }, { level: 9, value: 3 }, { level: 16, value: 4 }] }
 */
export interface LevelFormula {
  class: string;
  times?: number;
  divideUp?: number;
  plus?: number;
  fromLevel?: number;
  steps?: Array<{ level: number; value: number }>;
}

const wholeIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

/** A formula as stored, or undefined when it is not one this reads: a class name, and whole numbers in range. */
export function readLevelFormula(raw: unknown): LevelFormula | undefined {
  const r = recOf(raw);
  const className = typeof r.class === 'string' ? r.class.trim() : '';
  if (!className || className.length > 100) return undefined;
  // Every field kept as stored, so a save writes back what it read; `steps`, where given, decides the value.
  const formula: LevelFormula = { class: className };
  for (const [key, min] of [['times', 1], ['divideUp', 1], ['plus', -FORMULA_NUMBER_MAX], ['fromLevel', 1]] as const) {
    if (r[key] === undefined) continue;
    if (!wholeIn(r[key], min, key === 'fromLevel' ? LEVEL_FORMULA_MAX_LEVEL : FORMULA_NUMBER_MAX)) return undefined;
    formula[key] = r[key] as number;
  }
  if (r.steps !== undefined) {
    if (!Array.isArray(r.steps) || r.steps.length < 1 || r.steps.length > LEVEL_FORMULA_MAX_LEVEL) return undefined;
    const steps = r.steps.map((raw) => {
      const row = recOf(raw);
      return wholeIn(row.level, 1, LEVEL_FORMULA_MAX_LEVEL) && wholeIn(row.value, 0, FORMULA_NUMBER_MAX * 10) ? { level: row.level, value: row.value } : null;
    });
    if (steps.some((s) => s === null) || steps.some((s, i) => i > 0 && s!.level <= steps[i - 1]!.level)) return undefined;
    formula.steps = steps as Array<{ level: number; value: number }>;
  }
  return formula;
}

/** The character's total level: its class levels where the sheet keeps them, else its level. */
export function totalLevel(data: unknown): number {
  const { level } = recOf(data);
  return sheetClassLevels(data).reduce((total, c) => total + c.level, 0) || (typeof level === 'number' && Number.isInteger(level) ? Math.max(0, level) : 0);
}

/** As a formula's `class`: every class together, for what a species or a feat gives. */
export const ANY_CLASS = '*';

/** The levels the sheet has in a class, by name, case aside; 0 for none. ANY_CLASS: its total level. */
export function sheetClassLevel(data: unknown, className: string): number {
  if (className.trim() === ANY_CLASS) return totalLevel(data);
  return levelIn(data, className.trim().toLowerCase());
}

/** What a formula gives on this sheet; never below 0. */
export function levelFormulaValue(formula: LevelFormula, data: unknown): number {
  const level = Math.min(LEVEL_FORMULA_MAX_LEVEL, sheetClassLevel(data, formula.class));
  if (formula.steps) {
    const reached = formula.steps.filter((step) => level >= step.level);
    return reached.length ? reached[reached.length - 1].value : 0;
  }
  if (level < Math.max(1, formula.fromLevel ?? 1)) return 0;
  const base = formula.divideUp ? Math.ceil(level / formula.divideUp) : level;
  return Math.max(0, base * (formula.times ?? 1) + (formula.plus ?? 0));
}

/** A number typed by hand, or a formula's value on this sheet. */
export const numberOrFormula = (value: number | LevelFormula, data: unknown): number => (typeof value === 'number' ? value : levelFormulaValue(value, data));

/** A number or a formula as stored; undefined for anything else. `min`/`max` bound a typed number. */
function readNumberOrFormula(raw: unknown, min: number, max: number): number | LevelFormula | undefined {
  return typeof raw === 'number' ? (wholeIn(raw, min, max) ? raw : undefined) : readLevelFormula(raw);
}

// --- Pools -----------------------------------------------------------------

/** The most a pool may hold or have spent (Lay on Hands at paladin 20 is 100). */
export const FEATURE_POOL_MAX = 999;

/**
 * A pool spent in any amount: Lay on Hands' hit points, ki points, sorcery
 * points. `max` is typed by hand (a number) or follows a class level (a
 * formula); `used` is what is spent since it last came back.
 */
export interface FeaturePool {
  max: number | LevelFormula;
  used: number;
  recharge: FeatureRecharge;
}

/** A pool as stored, or undefined: spent is held to 0–FEATURE_POOL_MAX and an unknown recharge reads as "none". */
export function readFeaturePool(raw: unknown): FeaturePool | undefined {
  const r = recOf(raw);
  const max = readNumberOrFormula(r.max, 0, FEATURE_POOL_MAX);
  if (max === undefined) return undefined;
  const used = typeof r.used === 'number' && Number.isInteger(r.used) ? Math.min(FEATURE_POOL_MAX, Math.max(0, r.used)) : 0;
  const recharge = FEATURE_RECHARGES.includes(r.recharge as FeatureRecharge) ? (r.recharge as FeatureRecharge) : 'none';
  return { max, used, recharge };
}

/** The pool's maximum on this sheet. */
export const poolMaximum = (pool: Pick<FeaturePool, 'max'>, data: unknown): number => Math.min(FEATURE_POOL_MAX, numberOrFormula(pool.max, data));

/** What is left in the pool; 0 when more is spent than it holds. */
export const poolRemaining = (pool: Pick<FeaturePool, 'max' | 'used'>, data: unknown): number => Math.max(0, poolMaximum(pool, data) - pool.used);

/** A pool after a change, and a warning where it went past a limit (the change is kept: limits are soft). */
export interface PoolChange {
  pool: FeaturePool;
  warning?: string;
}

/**
 * Spends `amount` (a whole number, 1 or more) from the pool. More than is
 * left is spent all the same, with a warning, as the sheet's limits are soft.
 */
export function spendFromPool(pool: FeaturePool, amount: number, data: unknown): PoolChange {
  const n = Math.max(0, Math.floor(amount));
  const left = poolRemaining(pool, data);
  const out = { ...pool, used: Math.min(FEATURE_POOL_MAX, pool.used + n) };
  return n > left ? { pool: out, warning: `Spent ${n}, but only ${left} ${left === 1 ? 'was' : 'were'} left` } : { pool: out };
}

/** Gives `amount` back to the pool, never below none spent. */
export function restoreToPool(pool: FeaturePool, amount: number): PoolChange {
  return { pool: { ...pool, used: Math.max(0, pool.used - Math.max(0, Math.floor(amount))) } };
}

/** The pool with `remaining` left, as typed by hand: over the maximum is kept, with a warning. */
export function setPoolRemaining(pool: FeaturePool, remaining: number, data: unknown): PoolChange {
  const max = poolMaximum(pool, data);
  const left = Math.max(0, Math.floor(remaining));
  if (left > max) return { pool: { ...pool, used: 0 }, warning: `${left} is more than the maximum of ${max}` };
  return { pool: { ...pool, used: max - left } };
}

/** The pool as a rest of `kind` leaves it: full where it recharges on that rest, else as it was. */
export const poolAfterRest = (pool: FeaturePool, kind: 'short' | 'long'): FeaturePool => (rechargesOn(pool.recharge, kind) ? { ...pool, used: 0 } : pool);

// --- Granted dice ----------------------------------------------------------

/** The dice a feature may grant. */
export const GRANT_DIE_SIDES: readonly number[] = [4, 6, 8, 10, 12];
/** The most granted dice a sheet holds at once. */
export const GRANTED_DICE_MAX = 10;
/** The longest `from` or `featureName` a granted die keeps. */
export const GRANTED_DIE_TEXT_MAX = 100;

/**
 * A die a feature grants to another character: Bardic Inspiration's d6,
 * rising with the bard's level. Each grant spends one of the feature's uses.
 */
export interface FeatureGrant {
  die: number | LevelFormula;
}

/** A die granted to this sheet, kept until a roll spends it: its size, who gave it, and by which feature. */
export interface GrantedDie {
  die: number;
  from: string;
  featureName: string;
  /** The rolls it may be added to (Guidance: checks); absent: any d20 test or damage roll. */
  on?: RerollRollKind[];
  /** A number that goes with the die (effects/model.ts `grantMore`). */
  plus?: number;
  /** It may instead be added to its holder's Armor Class against one attack, as a reaction (effects/reactions.ts). */
  ac?: true;
}
/** The most a number with a granted die adds. */
export const GRANTED_PLUS_MAX = 20;
/** A granted die in words: "d8", "d8+2". */
export const grantedDieText = ({ die, plus }: Pick<GrantedDie, 'die' | 'plus'>): string => `d${die}${plus ? `+${plus}` : ''}`;

/** A grant as stored, or undefined: a typed die must be one of GRANT_DIE_SIDES. */
export function readFeatureGrant(raw: unknown): FeatureGrant | undefined {
  const die = recOf(raw).die;
  if (typeof die === 'number') return GRANT_DIE_SIDES.includes(die) ? { die } : undefined;
  const formula = readLevelFormula(die);
  return formula ? { die: formula } : undefined;
}

/** The die a grant gives on the giver's sheet, or undefined when its formula gives no die (below the first level). */
export function grantDieSides(grant: FeatureGrant, giver: unknown): number | undefined {
  const sides = numberOrFormula(grant.die, giver);
  return GRANT_DIE_SIDES.includes(sides) ? sides : undefined;
}

const grantText = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() && value.length <= GRANTED_DIE_TEXT_MAX ? value.trim() : undefined);

/** The granted dice a sheet holds, as it holds them; anything unreadable is left out. */
export function readGrantedDice(data: unknown): GrantedDie[] {
  const list = recOf(data).grantedDice;
  if (!Array.isArray(list)) return [];
  return list.flatMap((raw) => {
    const r = recOf(raw);
    const from = grantText(r.from);
    const featureName = grantText(r.featureName);
    const on = readRollKinds(r.on);
    const plus = typeof r.plus === 'number' && Number.isInteger(r.plus) && r.plus > 0 && r.plus <= GRANTED_PLUS_MAX ? r.plus : undefined;
    return typeof r.die === 'number' && GRANT_DIE_SIDES.includes(r.die) && from && featureName ? [{ die: r.die, from, featureName, ...(on && { on }), ...(plus && { plus }), ...(r.ac === true && { ac: true as const }) }] : [];
  });
}

/** The same granted die: size, giver and feature. */
export const sameGrantedDie = (a: GrantedDie, b: GrantedDie): boolean => a.die === b.die && a.from === b.from && a.featureName === b.featureName;

/** A Bardic Inspiration die, of which a creature holds one at a time. */
export const isInspirationDie = (die: Pick<GrantedDie, 'featureName'>): boolean => baseFeatureName(die.featureName) === 'bardic inspiration';

/** Whether the granted die may be added to a roll of `kind` (null: a roll of no kind): any roll where it names none. */
export const grantedDieFits = (die: Pick<GrantedDie, 'on'>, kind: string | null | undefined): boolean => !die.on || die.on.includes(kind as RerollRollKind);

/**
 * The sheet's granted dice with `die` added. Where it already holds one by
 * the same feature from the same giver, or holds GRANTED_DICE_MAX, the die is
 * still added (to the limit) and a warning says so. A Bardic Inspiration die is
 * refused where the sheet holds one, whoever gave it (SRD 5.1: "A creature can
 * have only one Bardic Inspiration die at a time").
 */
export function addGrantedDie(held: readonly GrantedDie[], die: GrantedDie): { dice: GrantedDie[]; warning?: string } | { problem: string } {
  if (held.length >= GRANTED_DICE_MAX) return { problem: `A sheet holds at most ${GRANTED_DICE_MAX} granted dice` };
  if (isInspirationDie(die) && held.some(isInspirationDie)) return { problem: 'This character already holds a Bardic Inspiration die, and may hold only one at a time.' };
  const twice = held.some((d) => d.featureName.toLowerCase() === die.featureName.toLowerCase() && d.from === die.from);
  return twice ? { dice: [...held, die], warning: `Already holds a ${die.featureName} die from ${die.from}` } : { dice: [...held, die] };
}

/** The granted dice without the one at `index`, when it is still `die`; a problem in words otherwise (spent elsewhere, or never held). */
export function spendGrantedDie(held: readonly GrantedDie[], index: number, die: GrantedDie): { dice: GrantedDie[]; spent: GrantedDie } | { problem: string } {
  const at = held[index];
  if (!at || !sameGrantedDie(at, die)) return { problem: `The sheet holds no d${die.die} ${die.featureName} die from ${die.from} there` };
  return { dice: held.filter((_, i) => i !== index), spent: at };
}

/** A roll's expression with a granted die, and the number that goes with it, added to its total: `1d20+5` and a d8 → `1d20+5+1d8`. */
export const withGrantedDie = (expression: string, die: number, plus?: number): string => `${expression.trim()}+1${grantedDieText({ die, plus })}`;

// --- Rerolls ---------------------------------------------------------------

/** What a reroll rule may apply to: the d20 of an attack, a check or a save, or the dice of a damage roll. */
export type RerollRollKind = 'attack' | 'check' | 'save' | 'damage';
export const REROLL_ROLL_KINDS: readonly RerollRollKind[] = ['attack', 'check', 'save', 'damage'];

/** What a reroll rule may name: those, and `heal`, the dice of a healing roll. A `reroll` only, never an extra d20 or a dice action. */
export type RerollRuleKind = RerollRollKind | 'heal';
export const REROLL_RULE_KINDS: readonly RerollRuleKind[] = [...REROLL_ROLL_KINDS, 'heal'];

/** The roll kinds in a stored list, each once, or undefined where there are none. */
export function readRollKinds(raw: unknown): RerollRollKind[] | undefined {
  const kinds = Array.isArray(raw) ? [...new Set(raw.filter((k): k is RerollRollKind => REROLL_ROLL_KINDS.includes(k as RerollRollKind)))] : [];
  return kinds.length ? kinds : undefined;
}

/**
 * A rule on a feature about rolling dice again.
 *
 * `reroll`: a die showing `atMost` or less is rolled once more, and the new
 * roll stands even if it is as low (once: a rerolled die is not rerolled).
 * On an attack, check or save it is the d20 that is rerolled; on damage every
 * die of the roll, with `weaponOnly` only on a weapon's damage roll, and with
 * `damageType` only the dice of that type, with `spellOnly` only on the damage of a spell its holder casts.
 *   The halfling's Lucky trait: { type: 'reroll', on: ['attack', 'check', 'save'], atMost: 1 }
 *   Great Weapon Fighting:      { type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: true }
 *
 * `extraD20`: spending one of the feature's uses rolls one more d20 for an
 * attack, check or save, beside the one rolled; the player picks.
 */
export interface RerollRule {
  type: 'reroll' | 'extraD20';
  on: RerollRuleKind[];
  atMost?: number;
  weaponOnly?: boolean;
  spellOnly?: true;
  damageType?: DamageType;
}

/** A reroll rule as stored, or undefined. `extraD20` takes d20 rolls only; `reroll` needs `atMost` from 1 to 19. */
export function readRerollRule(raw: unknown): RerollRule | undefined {
  const r = recOf(raw);
  if (r.type !== 'reroll' && r.type !== 'extraD20') return undefined;
  const on = Array.isArray(r.on) ? [...new Set(r.on.filter((k): k is RerollRuleKind => REROLL_RULE_KINDS.includes(k as RerollRuleKind)))] : [];
  if (!on.length || (r.atMost !== undefined && !wholeIn(r.atMost, 1, 19))) return undefined;
  if (r.damageType !== undefined && !(DAMAGE_TYPES as readonly unknown[]).includes(r.damageType)) return undefined;
  // What the rule does not use is kept as stored, so a save writes back what it read.
  const kept = { ...(r.atMost !== undefined && { atMost: r.atMost as number }), ...(typeof r.weaponOnly === 'boolean' && { weaponOnly: r.weaponOnly }), ...(r.spellOnly === true && { spellOnly: true as const }), ...(r.damageType !== undefined && { damageType: r.damageType as DamageType }) };
  if (r.type === 'extraD20') return on.includes('damage') || on.includes('heal') ? undefined : { type: 'extraD20', on, ...kept };
  return r.atMost === undefined ? undefined : { type: 'reroll', on, ...kept };
}

/** A reroll that applies to one roll: dice of these sides (20, or any for damage), of `damageType` where it names one, showing `atMost` or less, and why. */
export interface ApplicableReroll {
  sides: number | 'any';
  atMost: number;
  reason: string;
  damageType?: DamageType;
}

/**
 * The `reroll` rules of `features` (name and rule) that apply to a roll of
 * `kind`; `weapon` says a damage roll is a weapon's, `spell` a cast spell's. `extraD20` rules are
 * spent, not applied, and are left out.
 */
export function rerollsFor(features: ReadonlyArray<{ name: string; reroll?: RerollRule }>, kind: string | null | undefined, weapon = false, spell = false): ApplicableReroll[] {
  return features.flatMap(({ name, reroll }): ApplicableReroll[] => {
    // An initiative roll is a Dexterity check (SRD 5.1).
    if (!reroll || reroll.type !== 'reroll' || !reroll.atMost || !reroll.on.includes((kind === 'initiative' ? 'check' : kind) as RerollRuleKind)) return [];
    if (kind === 'damage') return (reroll.weaponOnly && !weapon) || (reroll.spellOnly && !spell) ? [] : [{ sides: 'any', atMost: reroll.atMost, reason: name, ...(reroll.damageType && { damageType: reroll.damageType }) }];
    // Healing dice, of a spell or not: `weaponOnly`, `spellOnly` and `damageType` narrow damage alone.
    return [{ sides: kind === 'heal' ? 'any' : 20, atMost: reroll.atMost, reason: name }];
  });
}

/**
 * Whether a die showing `value` on `sides` is rolled again, and by which
 * rule's reason; null for none. The first rule that applies is named. `type`: the
 * damage type the die is of, where the roll says so.
 */
export function rerollReason(applicable: readonly ApplicableReroll[], sides: number, value: number, type?: DamageType | null): string | null {
  return applicable.find((r) => (r.sides === 'any' || r.sides === sides) && value <= r.atMost && (!r.damageType || r.damageType === type))?.reason ?? null;
}

/** The dice of a roll as the log line lists the rerolled ones: "Lucky: 1 → 14; Great Weapon Fighting: 2 → 5". */
export function rerollLogText(rerolls: ReadonlyArray<{ reason: string; from: number; to: number }>): string {
  return rerolls.map((r) => `${r.reason}: ${r.from} → ${r.to}`).join('; ');
}

/** The first plain d20 of a d20 test (`1d20+5`, `2d20kh1+5`), as the extra d20 rolls it: one d20 with the same modifiers. */
export function extraD20Expression(expression: string): string | null {
  const m = /^(\d*)d20(k[hl]1)?(?=$|[+-])/i.exec(expression.trim());
  if (!m) return null;
  return `1d20${expression.trim().slice(m[0].length)}`;
}

// --- Dice actions ----------------------------------------------------------

/**
 * What a feature does with a die, or a d20, after a roll is seen (Mistwarden, 2026-12-13).
 *
 * - `add`: roll `die` and add it to a roll of one of `on` (Dark One's Own Luck: a d10 to a check or a save).
 * - `reduce`: roll `die` and subtract it from a roll (Cutting Words).
 * - `set20`: the d20 of a check or a save counts as 20 (Stroke of Luck).
 * - `hit`: an attack of its own that missed hits, and is no critical hit (Stroke of Luck).
 * - `reroll`: the d20 test is rolled again and the new roll is the one that counts (Indomitable: a failed saving throw).
 * - `straight`: the disadvantage of a d20 test already rolled is cancelled: its first d20 counts.
 *
 * `flat` stands in place of `die`: a number the sheet gives (10, the Intelligence modifier). `picks`: up to how many times one
 * use may take it (2, 4 or 6 to an attack that missed): a pool, or another feature that pays, pays for each of them, a use of
 * its own is one whatever the number.
 *
 * `whose` says whose roll it is: your own, in the roll menu, or another
 * creature's, rolled on its own (the log names what it is taken from), `feet`
 * away at most, or either (`any`). It
 * costs what the feature counts: its pool (`amount` points, 1 where not
 * given), else one of its uses; where `from` names another feature, one use
 * of that feature (Peerless Skill spends Bardic Inspiration). A feature that
 * counts neither costs nothing.
 */
export type DieDo = 'add' | 'reduce' | 'set20' | 'reroll' | 'hit' | 'straight';
/** `set20`, `reroll`, `hit` and `straight` roll no die of their own: they act on the d20 test. */
export const dieRollsNone = (action: DieDo): boolean => action === 'set20' || action === 'reroll' || action === 'hit' || action === 'straight';
/** The most times one use of a dice action may take its number. */
export const DIE_PICKS_MAX = 10;
/** The most a dice action's `feet` may be. */
export const DIE_FEET_MAX = 1000;

export interface DieAction {
  do: DieDo;
  on: RerollRollKind[];
  die?: number | LevelFormula;
  flat?: Formula;
  picks?: number;
  whose: 'own' | 'other' | 'any';
  feet?: number;
  from?: string;
  amount?: number;
  /** Another thing the same use can buy, for rolls the first is not for (Stroke of Luck: a miss made a hit, or a check's d20 a 20). */
  or?: { do: 'set20' | 'reroll' | 'hit'; on: RerollRollKind[]; whose: 'own' };
}

/** A dice action as stored, or undefined: a die (one of GRANT_DIE_SIDES) or a flat number for add and reduce, any d20 test for straight, your own check or save for set20, your own d20 test (not damage) for reroll, your own attack for hit. */
export function readDieAction(raw: unknown): DieAction | undefined {
  const action = readOneDieAction(raw);
  const or = action && recOf(raw).or !== undefined ? readOneDieAction(recOf(raw).or) : undefined;
  if (!or || !(or.do === 'set20' || or.do === 'reroll' || or.do === 'hit')) return action;
  return { ...action!, or: { do: or.do, on: or.on, whose: 'own' } };
}

/** What the feature `entry` does with a die on a roll of `kind`: its action, or the other one the same use buys (`or`; the SRD's for a sheet's copy from before it had one). */
export function dieActionFor(entry: { name: string; die?: DieAction }, kind: string | null | undefined): DieAction | undefined {
  const { die } = entry;
  if (!die) return undefined;
  const fits = (a: DieAction | undefined) => (a?.on.includes(kind as RerollRollKind) ? a : undefined);
  if (fits(die)) return die;
  if (die.or) return fits(die.or);
  const srd = srdFeatureBlocks(entry.name)?.die;
  return srd?.or && srd.do === die.do ? fits(srd.or) : undefined;
}

function readOneDieAction(raw: unknown): DieAction | undefined {
  const r = recOf(raw);
  if (r.do !== 'add' && r.do !== 'reduce' && !dieRollsNone(r.do as DieDo)) return undefined;
  const on = readRollKinds(r.on);
  const whose = r.whose === 'other' || r.whose === 'any' ? r.whose : 'own';
  if (!on) return undefined;
  let die: number | LevelFormula | undefined;
  const flat = r.flat === undefined ? undefined : readFormula(r.flat);
  if (dieRollsNone(r.do as DieDo)) {
    if ((whose !== 'own' && r.do !== 'straight') || r.flat !== undefined || on.some((k) => (r.do === 'hit' ? k !== 'attack' : r.do === 'set20' ? k !== 'check' && k !== 'save' : k === 'damage')) || r.die !== undefined) return undefined;
  } else {
    die = typeof r.die === 'number' ? (GRANT_DIE_SIDES.includes(r.die) ? r.die : undefined) : readLevelFormula(r.die);
    if ((die === undefined) === (flat === undefined) || (r.die !== undefined && r.flat !== undefined)) return undefined;
  }
  const picks = flat !== undefined && wholeIn(r.picks, 2, DIE_PICKS_MAX) ? r.picks : undefined;
  const feet = whose !== 'own' && wholeIn(r.feet, 5, DIE_FEET_MAX) ? r.feet : undefined;
  const from = typeof r.from === 'string' && r.from.trim() && r.from.length <= GRANTED_DIE_TEXT_MAX ? r.from.trim() : undefined;
  const amount = wholeIn(r.amount, 1, FEATURE_POOL_MAX) ? r.amount : undefined;
  return { do: r.do as DieDo, on, ...(die !== undefined && { die }), ...(flat !== undefined && { flat }), ...(picks !== undefined && { picks }), whose, ...(feet !== undefined && { feet }), ...(from && { from }), ...(amount !== undefined && amount !== 1 && { amount }) };
}

/** The number an action adds or takes off in place of a die, once, on this sheet; undefined for one that has none. */
export const dieActionFlat = (action: DieAction, sheet: unknown): number | undefined => (action.flat === undefined ? undefined : Math.max(0, formulaValue(action.flat, sheet)));

/** The die an action rolls on this sheet, or undefined for none (`set20`, `reroll`, a flat number, or a formula below the level it starts at). */
export function dieActionSides(action: DieAction, sheet: unknown): number | undefined {
  if (action.die === undefined) return undefined;
  const sides = numberOrFormula(action.die, sheet);
  return GRANT_DIE_SIDES.includes(sides) ? sides : undefined;
}

// --- A cost spent from another feature (Mistwarden, 2026-12-14) -------------

/**
 * What using a feature costs, spent from another feature on the sheet: `amount`
 * (1 where absent; a number or a class-level formula) from the pool of the
 * feature `from` names, else from its uses. `from` may list the names it goes
 * by. Metamagic-style options costing sorcery points:
 *
 *   { from: 'Sorcery Points', amount: 2 }
 *
 * A dice action without a `from` of its own pays this way (effects/dice.ts).
 */
export interface FeatureCost { from: string | string[]; amount?: number | LevelFormula }

/** A cost as stored, or undefined: one to four names, and an amount of 1 or more where given. */
export function readFeatureCost(raw: unknown): FeatureCost | undefined {
  const r = recOf(raw);
  const names = (Array.isArray(r.from) ? r.from : [r.from]).filter((n): n is string => typeof n === 'string' && n.trim() !== '' && n.length <= GRANTED_DIE_TEXT_MAX).map((n) => n.trim());
  if (names.length === 0 || names.length > 4 || names.length !== (Array.isArray(r.from) ? r.from.length : 1)) return undefined;
  const amount = r.amount === undefined ? undefined : readNumberOrFormula(r.amount, 1, FEATURE_POOL_MAX);
  if (r.amount !== undefined && amount === undefined) return undefined;
  return { from: Array.isArray(r.from) ? names : names[0], ...(amount !== undefined && { amount }) };
}

/** The names a cost's payer may go by. */
export const costPayerNames = (cost: FeatureCost): string[] => [cost.from].flat();

/** What a cost spends on this sheet: at least 1. */
export const costAmount = (cost: FeatureCost, data: unknown): number => Math.max(1, cost.amount === undefined ? 1 : numberOrFormula(cost.amount, data));

// --- Damage riders ---------------------------------------------------------

/** The most dice a rider may add. */
export const RIDER_DICE_MAX = 40;
/** The highest least amount an ability's bonus may have. */
export const RIDER_BONUS_MIN_MAX = 30;
/** The dice a rider may roll. */
export const RIDER_DIE_SIDES: readonly number[] = [4, 6, 8, 10, 12];
/** The creature types a rider may name. */
export const CREATURE_TYPES: readonly string[] = [
  'aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental', 'fey', 'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'undead',
];

/** The creature type a stat block's words name ("Medium undead", "Medium fiend (devil)": the first type word), null where none does. */
export function creatureTypeWord(text: string | undefined): string | null {
  for (const word of text?.toLowerCase().match(/[a-z]+/g) ?? []) {
    const named = CREATURE_TYPES.find((type) => word === type || word === `${type}s`);
    if (named) return named;
  }
  return null;
}

/**
 * Damage a feature adds to a damage roll with one tap.
 *
 * `dice`: count (a number or a formula) of a die. `bonus`: a flat amount (a
 * number or a formula). `slot`: the rider spends a spell slot of `fromLevel`
 * or higher, and adds `perLevel` dice per slot level above it, the dice from
 * the slot and `dice` together at most `maxDice`. `versus`: `dice` more
 * against a target of one of `types`. `oncePer: 'turn'`: the roll menu offers
 * it once a turn.
 *
 *   Sneak Attack:  { dice: { count: { class: 'rogue', divideUp: 2 }, sides: 6 }, oncePer: 'turn' }
 *   Divine Smite:  { dice: { count: 2, sides: 8 }, slot: { fromLevel: 1, perLevel: 1, maxDice: 5 }, versus: { types: ['undead', 'fiend'], dice: 1 } }
 *   Rage:          { bonus: { class: 'barbarian', steps: [{ level: 1, value: 2 }, { level: 9, value: 3 }, { level: 16, value: 4 }] } }
 *   Foe Slayer:    { bonus: { ability: 'wis' }, oncePer: 'turn' }
 *
 * A spell's rider (effects/srdSpells.ts) may also say: `type`, the damage type
 * of what it adds (absent: the weapon's own); `onlyMarked`, it adds only
 * against the creature its effect instance marks (`Effect.markTargetId`);
 * `oneHit`, it is spent on the first hit, and its effect then ends.
 *
 *   Hunter's Mark: { dice: { count: 1, sides: 6 }, onlyMarked: true }
 *   Divine Favor:  { dice: { count: 1, sides: 4 }, type: 'radiant' }
 *
 * An ability's `bonus` may have a least amount, `min` (Lifedrinker: 1). `when`: the sheet tags and the states
 * (`state:<key>`, effects/states.ts) that must hold, else the rider is not offered (Rage: no heavy armor). `always`: on from the start where the attack allows it, for a rider that
 * spends nothing and is not once a turn; the player may still take it off (Improved Divine Smite). A state there (`state:rage`): from the start while it is on, else a switch as any other. Read on a feature's
 * `rider` block, not on an effect's rider modifier.
 */
export interface DamageRider {
  /** `sides` may follow a class's levels (a level formula with `steps`), the die stepping up at the levels listed: { class: 'rogue', steps: [{ level: 3, value: 6 }, { level: 9, value: 8 }] }. */
  dice?: { count: number | LevelFormula; sides: number | LevelFormula };
  bonus?: number | LevelFormula | { ability: AbilityKey; min?: number };
  slot?: { fromLevel: number; perLevel: number; maxDice: number };
  versus?: { types: string[]; dice: number };
  oncePer?: 'turn';
  type?: DamageType;
  onlyMarked?: true;
  oneHit?: true;
  when?: Array<SheetTag | StateTag>;
  /** Only on the weapon marked so, or on any while none is (effects/attacks.ts countsForWeapon): Lifedrinker, the pact weapon. */
  onWeapon?: WeaponMark;
  always?: true | StateTag;
  /** What must hold at the hit (RIDER_NEEDS): added by itself where the sheet's page knows that all of it does, else its player's switch (utils/featureBlocks.ts needPicks). */
  needs?: RiderNeed[];
}

/** What a rider may ask of a hit: `hurt`, the target is below its hit point maximum; `surprised`, the target is; `firstTurn`, it is its holder's turn in the first round; `ownTurn`, in any; `marked`, the target is the creature that the state in the rider's `when` names. */
export const RIDER_NEEDS = ['hurt', 'surprised', 'firstTurn', 'ownTurn', 'marked'] as const;
export type RiderNeed = (typeof RIDER_NEEDS)[number];

/** `state:<key>`: a state a rider or a modifier waits for (effects/states.ts). */
export const isStateWhen = (tag: unknown): tag is StateTag => typeof tag === 'string' && tag.startsWith('state:') && STATE_KEY.test(tag.slice('state:'.length));

/** A rider's die as stored: one of RIDER_DIE_SIDES, or a level formula whose `steps` each give one of them. */
function readRiderSides(raw: unknown): number | LevelFormula | undefined {
  if (typeof raw === 'number') return RIDER_DIE_SIDES.includes(raw) ? raw : undefined;
  const formula = readLevelFormula(raw);
  return formula?.steps && formula.steps.every((s) => RIDER_DIE_SIDES.includes(s.value)) ? formula : undefined;
}

/** The die a rider rolls on this sheet; undefined below the first level its formula lists. */
export const riderSides = (rider: DamageRider, data: unknown): number | undefined => {
  if (!rider.dice) return undefined;
  const sides = numberOrFormula(rider.dice.sides, data);
  return RIDER_DIE_SIDES.includes(sides) ? sides : undefined;
};

/** A rider as stored, or undefined: it adds dice, a bonus, or both, and every part is in range. */
export function readDamageRider(raw: unknown): DamageRider | undefined {
  const r = recOf(raw);
  const rider: DamageRider = {};
  if (r.dice !== undefined) {
    const d = recOf(r.dice);
    const count = readNumberOrFormula(d.count, 1, RIDER_DICE_MAX);
    const sides = readRiderSides(d.sides);
    if (count === undefined || sides === undefined) return undefined;
    rider.dice = { count, sides };
  }
  if (r.bonus !== undefined) {
    const { ability, min } = recOf(r.bonus);
    if (min !== undefined && !wholeIn(min, 1, RIDER_BONUS_MIN_MAX)) return undefined;
    const bonus = (ABILITY_KEYS as readonly unknown[]).includes(ability) ? { ability: ability as AbilityKey, ...(min !== undefined && { min }) } : readNumberOrFormula(r.bonus, 1, FORMULA_NUMBER_MAX);
    if (bonus === undefined) return undefined;
    rider.bonus = bonus;
  }
  if (!rider.dice && rider.bonus === undefined) return undefined;
  if (r.slot !== undefined) {
    const s = recOf(r.slot);
    if (!rider.dice || !wholeIn(s.fromLevel, 1, 9) || !wholeIn(s.perLevel, 0, 10) || !wholeIn(s.maxDice, 1, RIDER_DICE_MAX)) return undefined;
    rider.slot = { fromLevel: s.fromLevel, perLevel: s.perLevel, maxDice: s.maxDice };
  }
  if (r.versus !== undefined) {
    const v = recOf(r.versus);
    const types = Array.isArray(v.types) ? [...new Set(v.types.filter((t): t is string => typeof t === 'string' && CREATURE_TYPES.includes(t)))] : [];
    if (!rider.dice || !types.length || !wholeIn(v.dice, 1, 10)) return undefined;
    rider.versus = { types, dice: v.dice };
  }
  if (r.oncePer === 'turn') rider.oncePer = 'turn';
  if (r.type !== undefined) {
    if (!(DAMAGE_TYPES as readonly unknown[]).includes(r.type)) return undefined;
    rider.type = r.type as DamageType;
  }
  if (r.onlyMarked === true) rider.onlyMarked = true;
  if (r.oneHit === true) rider.oneHit = true;
  if (r.when !== undefined) {
    if (!Array.isArray(r.when) || r.when.length === 0 || !r.when.every((tag) => (SHEET_TAGS as readonly unknown[]).includes(tag) || isStateWhen(tag))) return undefined;
    rider.when = [...r.when] as Array<SheetTag | StateTag>;
  }
  if (r.onWeapon !== undefined) {
    if (!(WEAPON_MARKS as readonly unknown[]).includes(r.onWeapon)) return undefined;
    rider.onWeapon = r.onWeapon as WeaponMark;
  }
  if (r.always === true || isStateWhen(r.always)) {
    if (rider.slot || rider.oncePer) return undefined;
    rider.always = r.always;
  }
  if (r.needs !== undefined) {
    if (rider.slot || rider.always || !Array.isArray(r.needs) || r.needs.length === 0 || !r.needs.every((n) => (RIDER_NEEDS as readonly unknown[]).includes(n))) return undefined;
    rider.needs = [...new Set(r.needs as RiderNeed[])];
  }
  return rider;
}

/**
 * The rider of the feature `name` as the rules read it: a sheet's stored copy of an SRD block from before that block said its
 * damage type (Divine Smite: radiant), when it holds (Rage), what it needs of the hit (Colossus Slayer), the weapon it is for (Lifedrinker), that it is always on (Improved Divine Smite) or an ability
 * bonus's least amount (Lifedrinker) reads those from the SRD table. What the copy says itself stands.
 */
export function srdRider(name: string, rider: DamageRider): DamageRider {
  const srd = srdFeatureBlocks(name)?.rider;
  if (!srd) return rider;
  const { type, when, always, onWeapon, needs } = srd;
  const [own, theirs] = [rider.bonus, srd.bonus];
  const min = typeof own === 'object' && 'ability' in own && own.min === undefined && typeof theirs === 'object' && 'ability' in theirs && theirs.ability === own.ability ? theirs.min : undefined;
  return {
    ...(type && { type }), ...(when && { when }), ...(onWeapon && { onWeapon }), ...(always && !rider.slot && !rider.oncePer && { always }), ...(needs && !rider.slot && !rider.always && { needs }), ...rider,
    ...(min !== undefined && { bonus: { ...(own as { ability: AbilityKey }), min } }),
  };
}

/** What a rider adds to one damage roll: the expression to append ("+3d6", "+2"), its dice, and what it spends. */
export interface RiderDamage {
  /** Appended to the damage roll's expression; starts with "+". */
  expression: string;
  dice: number;
  sides: number | null;
  bonus: number;
  /** The spell slot level it spends, where it spends one. */
  slotLevel?: number;
  /** The damage type of what it adds, where the rider names one (Divine Favor: radiant); else the weapon's. */
  type?: DamageType;
  /** For the log line: "Divine Smite (2nd-level slot, vs undead)". */
  label: string;
}

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

/**
 * What `rider` (on the feature `name`) adds on this sheet: `slotLevel` for a
 * rider that spends a slot, `targetType` the target's creature type where it
 * is known. A problem in words where it cannot be added: no slot level for a
 * rider that spends one, a slot below its lowest, a formula that gives nothing
 * yet. Whether a slot of that level is left is the sheet's to check
 * (sheetMechanics.remainingSlots).
 */
export function riderDamage(
  name: string,
  stored: DamageRider,
  data: unknown,
  options: { slotLevel?: number; targetType?: string; /** The player's switch: against such a creature or not, whatever `targetType` says. */ versus?: boolean } = {},
): RiderDamage | { problem: string } {
  const notes: string[] = [];
  const rider = srdRider(name, stored);
  const { type } = rider;
  const sides = riderSides(rider, data);
  let dice = rider.dice && sides !== undefined ? numberOrFormula(rider.dice.count, data) : 0;
  if (rider.slot) {
    const level = options.slotLevel;
    if (level === undefined || !wholeIn(level, 1, 9)) return { problem: `${name} spends a spell slot: pick its level` };
    if (level < rider.slot.fromLevel) return { problem: `${name} needs a slot of ${ORDINALS[rider.slot.fromLevel - 1]} level or higher` };
    dice = Math.min(rider.slot.maxDice, dice + rider.slot.perLevel * (level - rider.slot.fromLevel));
    notes.push(`${ORDINALS[level - 1]}-level slot`);
  }
  const target = creatureTypeWord(options.targetType);
  const named = !!target && !!rider.versus?.types.includes(target);
  if (rider.versus && (options.versus ?? named)) {
    dice += rider.versus.dice;
    notes.push(`vs ${named ? target : rider.versus.types.join(' or ')}`);
  }
  dice = Math.min(RIDER_DICE_MAX, dice);
  const bonus = rider.bonus === undefined ? 0
    : typeof rider.bonus === 'object' && 'ability' in rider.bonus ? Math.max(rider.bonus.min ?? -Infinity, sheetAbilityModifier(data, FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(rider.bonus.ability)]))
    : numberOrFormula(rider.bonus, data);
  if (dice <= 0 && bonus <= 0) return { problem: `${name} adds nothing at this level` };
  const parts = [...(dice > 0 && sides !== undefined ? [`${dice}d${sides}`] : []), ...(bonus > 0 ? [String(bonus)] : [])];
  return {
    expression: `+${parts.join('+')}`,
    dice: dice > 0 ? dice : 0,
    sides: dice > 0 && sides !== undefined ? sides : null,
    bonus,
    ...(rider.slot && { slotLevel: options.slotLevel }),
    ...(type && { type }),
    label: notes.length ? `${name} (${notes.join(', ')})` : name,
  };
}

// --- SRD defaults ----------------------------------------------------------

/** The building blocks an SRD feature has by its rules, which the editor may offer when the player adds it. */
export interface FeatureBlocks {
  pool?: FeaturePool;
  grant?: FeatureGrant;
  reroll?: RerollRule;
  rider?: DamageRider;
  die?: DieAction;
  cost?: FeatureCost;
}

/**
 * The building blocks of an SRD feature by name ("Fighting Style: Great
 * Weapon Fighting" and "Sneak Attack (2d6)" read as their base name), as a
 * fresh copy; undefined for any other. Offered, never written by itself.
 * Read from the SRD mapping table (effects/srdFeatures.ts).
 */
export function srdFeatureBlocks(name: string): FeatureBlocks | undefined {
  const mapping = srdMappingByName(name)?.mapping;
  const blocks: FeatureBlocks = { ...(mapping?.pool && { pool: mapping.pool }), ...(mapping?.grant && { grant: mapping.grant }), ...(mapping?.reroll && { reroll: mapping.reroll }), ...(mapping?.rider && { rider: mapping.rider }), ...(mapping?.die && { die: mapping.die }), ...(mapping?.cost && { cost: mapping.cost }) };
  return Object.keys(blocks).length ? (JSON.parse(JSON.stringify(blocks)) as FeatureBlocks) : undefined;
}
