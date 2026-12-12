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
 * "Passive Checks"). Those are situational rather than properties of the sheet,
 * so they are not applied here.
 */
export function passiveScore(totalBonus: number): number {
  if (!Number.isFinite(totalBonus)) return PASSIVE_BASE;
  return PASSIVE_BASE + totalBonus;
}

/** A passive score from a check's breakdown: 10 plus its terms, plus any extra (a passive-only bonus). */
export function passiveBreakdown(check: Breakdown, extra = 0): Breakdown {
  return breakdown([{ label: 'Base', amount: PASSIVE_BASE }, ...check.terms, { label: 'Other', amount: Number.isFinite(extra) ? extra : 0 }]);
}

// ---------------------------------------------------------------------------
// Breakdowns
// ---------------------------------------------------------------------------

/** One part of a computed value: where it comes from and what it adds. */
export interface BreakdownTerm {
  label: string;
  amount: number;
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
    else kept.push({ label: term.label, amount });
  }
  const shown = kept.filter((term) => !(term.label === 'Other' && term.amount === 0));
  return { total: sum(kept), terms: shown };
}

/** "dexterity" or "dex" → "Dexterity"; anything else as it is. */
function abilityName(ability: string): string {
  const key = ability.slice(0, 3).toLowerCase();
  return (ABILITY_LABELS as Record<string, string>)[key] ?? ability;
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
    ? abilityModifier(entry.score)
    : (typeof entry.modifier === 'number' ? entry.modifier : 0);
}

/** The proficiency bonus a sheet records, falling back to the level-1 value. */
export function sheetProficiencyBonus(data: unknown): number {
  const sheet = data as Record<string, unknown> | null | undefined;
  const stored = sheet?.proficiencyBonus;
  if (typeof stored === 'number' && Number.isFinite(stored)) return stored;
  const level = sheet?.level;
  return proficiencyBonusForLevel(typeof level === 'number' ? level : 1);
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
export function fifthEditionSpellSaveDCBreakdown(data: unknown): Breakdown {
  return breakdown([
    { label: 'Base', amount: SPELL_SAVE_DC_BASE },
    ...spellcastingTerms(data),
    { label: 'Other', amount: otherBonus(data, 'spellSaveDCOtherBonus') },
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
export function fifthEditionSpellAttackBreakdown(data: unknown): Breakdown {
  return breakdown([...spellcastingTerms(data), { label: 'Other', amount: otherBonus(data, 'spellAttackOtherBonus') }]);
}

/** Proficiency and the spellcasting ability, named after the ability the sheet gives. */
function spellcastingTerms(data: unknown): BreakdownTerm[] {
  const spellcasting = (data as Record<string, unknown> | null | undefined)?.spellcasting as Record<string, unknown> | undefined;
  const key = spellcastingAbilityKey(spellcasting?.ability);
  return [
    { label: 'Proficiency', amount: sheetProficiencyBonus(data) },
    { label: key ? abilityName(key) : 'Spellcasting ability', amount: spellcastingAbilityModifier(data) },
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
    SPELL_SAVE_DC_BASE + sheetProficiencyBonus(sheet) + spellcastingAbilityModifier(sheet);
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

  const derived = sheetProficiencyBonus(sheet) + spellcastingAbilityModifier(sheet);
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
  effect: 'adv' | 'dis' | 'fail' | 'modifier';
  /** For `modifier`: what is added to the roll. */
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
}

export interface RollModeResult {
  mode: 'normal' | 'advantage' | 'disadvantage';
  /** A condition fails the roll outright (a Paralyzed creature's Strength save). */
  autoFail: boolean;
  /** Added to the roll: the 2024 exhaustion penalty. */
  modifier: number;
  reasons: RollModeReason[];
}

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

  const firm = reasons.filter((r) => !r.conditional);
  const adv = firm.some((r) => r.effect === 'adv');
  const dis = firm.some((r) => r.effect === 'dis');
  const mode = adv && !dis ? 'advantage' : dis && !adv ? 'disadvantage' : 'normal';
  return { mode, autoFail: firm.some((r) => r.effect === 'fail'), modifier, reasons };
}

/**
 * What only the table knows about a roll, told in the roll menu with one tap
 * (Mistwarden, 2026-12-12): whether the source of a Frightened roller's fear
 * is in sight, and how far a prone target is.
 */
export interface RollSituation {
  fearSourceInSight?: boolean;
  /** For an attack: the target is prone, and the attacker within 5 feet of it or farther away. */
  targetProne?: 'within5ft' | 'farther';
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
  const firm = reasons.filter((r) => !r.conditional);
  const adv = firm.some((r) => r.effect === 'adv');
  const dis = firm.some((r) => r.effect === 'dis');
  const mode = adv && !dis ? 'advantage' : dis && !adv ? 'disadvantage' : 'normal';
  return { ...ruled, mode, autoFail: firm.some((r) => r.effect === 'fail'), reasons };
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

/** The modifier a sheet's named ability has, recomputed from its score. */
export function sheetAbilityModifier(data: unknown, ability: string): number {
  const sheet = data as Record<string, unknown> | null | undefined;
  const stats = sheet?.stats as Record<string, unknown> | undefined;
  const entry = stats?.[ability] as Record<string, unknown> | undefined;
  if (!entry) return 0;
  // Score first: a stored modifier that has fallen out of step with the score
  // would otherwise quietly skew every check made with it.
  return typeof entry.score === 'number'
    ? abilityModifier(entry.score)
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
export function fifthEditionCustomSkillBonus(data: unknown, skill: FifthEditionCustomSkill): number {
  const abilityMod = sheetAbilityModifier(data, skill.ability);
  const proficiency = sheetProficiencyBonus(data);
  const level = skill.expertise ? 'expertise' : skill.proficient ? 'proficient' : 'none';
  const extra =
    typeof skill.otherBonus === 'number' && Number.isFinite(skill.otherBonus)
      ? skill.otherBonus
      : 0;
  return derivedBonus(abilityMod, proficiency, level) + extra;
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
    { label: ability ? abilityName(ability) : 'Ability', amount: ability ? sheetAbilityModifier(data, ability) : 0 },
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
  return [{ label: abilityName(ability), amount: sheetAbilityModifier(data, ability) }, ...proficiencyTerms(data, proficient ? 'proficient' : 'none')];
}

/** The proficiency term: none, the bonus once, or twice as expertise. */
function proficiencyTerms(data: unknown, level: Exclude<ProficiencyLevel, 'custom'>): BreakdownTerm[] {
  if (level === 'none') return [];
  const bonus = sheetProficiencyBonus(data) * PROFICIENCY_MULTIPLIER[level];
  return [{ label: level === 'expertise' ? 'Expertise' : 'Proficiency', amount: bonus }];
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

/** A skill's total with its terms. */
export function fifthEditionSkillBreakdown(data: unknown, skillKey: string): Breakdown {
  return otherOrStoredTotal(sheetEntry(data, 'skills', skillKey), derivedSkillTerms(data, skillKey));
}

/** A saving throw's total, read the same way as a skill's. */
export function fifthEditionSaveBonus(data: unknown, ability: string): number {
  return fifthEditionSaveBreakdown(data, ability).total;
}

/** A saving throw's total with its terms. */
export function fifthEditionSaveBreakdown(data: unknown, ability: string): Breakdown {
  return otherOrStoredTotal(sheetEntry(data, 'savingThrows', ability), derivedSaveTerms(data, ability));
}

/** The derived terms plus the other bonus; a stored total from an older sheet shows as the difference. */
function otherOrStoredTotal(entry: Record<string, unknown> | undefined, terms: BreakdownTerm[]): Breakdown {
  const derived = sum(terms);
  const other = wholeNumber(entry?.otherBonus);
  if (other !== null) return breakdown([...terms, { label: 'Other', amount: other }]);
  const stored = wholeNumber(entry?.bonus);
  return breakdown(stored === null ? terms : [...terms, { label: 'Other', amount: stored - derived }]);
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
  return backfilledOther(sheetEntry(data, 'skills', skillKey), fifthEditionDerivedSkillBonus(data, skillKey));
}

/** The same for a saving throw. */
export function fifthEditionBackfilledSaveOtherBonus(data: unknown, ability: string): number | null {
  return backfilledOther(sheetEntry(data, 'savingThrows', ability), fifthEditionDerivedSaveBonus(data, ability));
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
export function carryingCapacity(strengthScore: number): { carry: number; pushDragLift: number } {
  const score = Number.isFinite(strengthScore) ? Math.max(0, strengthScore) : 0;
  const carry = score * CARRY_PER_STRENGTH;
  return { carry, pushDragLift: carry * 2 };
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
}

/**
 * What a library armor or shield gives the sheet, read only from the formats
 * the Item Library holds for plain armor: kind "armor" with the subtype
 * "Light Armor", "Medium Armor" or "Heavy Armor" and an AC that fits it
 * ("11 + Dex modifier", "14 + Dex modifier (max 2)", "16"), or kind "shield"
 * with an AC of "+2". Anything else gives nothing, and the row is then not
 * counted in the Armor Class: a magic armor or shield ("Armor (plate)", "rare
 * (+1)"), an AC with other text, a weight class that does not fit the AC.
 * The player sets those in the editor.
 */
export function armorOf(item: { kind: string; subtype: string | null; armorClass: string | null; strengthReq: number | null }): ItemArmor | undefined {
  const ac = item.armorClass?.trim() ?? '';
  if (item.kind === 'shield') {
    const bonus = /^\+(\d)$/.exec(ac);
    return bonus ? { kind: 'shield', base: Number(bonus[1]) } : undefined;
  }
  const weight = item.kind === 'armor' ? /^(light|medium|heavy) armor$/i.exec(item.subtype?.trim() ?? '')?.[1].toLowerCase() : undefined;
  const shape = { light: /^(\d{1,2}) \+ Dex modifier$/i, medium: /^(\d{1,2}) \+ Dex modifier \(max 2\)$/i, heavy: /^(\d{1,2})$/ }[weight as 'light' | 'medium' | 'heavy'];
  const base = shape?.exec(ac);
  if (!weight || !base) return undefined;
  return { kind: weight as ArmorKind, base: Number(base[1]), ...(item.strengthReq ? { strengthReq: item.strengthReq } : {}) };
}

function recOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

interface WornArmor {
  name: string;
  kind: ArmorKind;
  value: number;
  strengthReq: number | null;
}

/** What an inventory row gives as armor, or null for a row without usable `armor` data. */
function armorOfRow(row: Record<string, unknown>): WornArmor | null {
  const armor = recOf(row.armor);
  if (!ARMOR_KINDS.includes(armor.kind as ArmorKind) || typeof armor.base !== 'number' || !Number.isFinite(armor.base)) return null;
  const bonus = typeof armor.bonus === 'number' && Number.isFinite(armor.bonus) ? armor.bonus : 0;
  const strengthReq = typeof armor.strengthReq === 'number' && armor.strengthReq > 0 ? armor.strengthReq : null;
  return { name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'Armor', kind: armor.kind as ArmorKind, value: armor.base + bonus, strengthReq };
}

/** The armor rows in use: equipped, and attuned where the item asks for it. */
function wornArmor(data: unknown): WornArmor[] {
  const inventory = recOf(data).inventory;
  if (!Array.isArray(inventory)) return [];
  return inventory.flatMap((raw) => {
    const row = recOf(raw);
    const worn = row.equipped && !(row.requiresAttunement && !row.attuned) ? armorOfRow(row) : null;
    return worn ? [worn] : [];
  });
}

/** The best worn shield, or the best worn body armor (light, medium or heavy). */
function bestWorn(worn: WornArmor[], kind: 'body' | 'shield'): WornArmor | null {
  return worn
    .filter((a) => (kind === 'shield') === (a.kind === 'shield'))
    .reduce<WornArmor | null>((best, a) => (best === null || a.value > best.value ? a : best), null);
}

/** Class names on the sheet: the class levels where it keeps them, else its class line. */
function classNames(data: unknown): string[] {
  const sheet = recOf(data);
  const classes = Array.isArray(sheet.classes) ? sheet.classes.map((c) => recOf(c).name).filter((n): n is string => typeof n === 'string') : [];
  const names = classes.length > 0 ? classes : typeof sheet.class === 'string' ? [sheet.class] : [];
  return names.map((n) => n.trim().toLowerCase());
}

/** One class on the sheet with its level. */
export interface ClassLevel {
  name: string;
  level: number;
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
        return typeof c.name === 'string' && c.name.trim() && typeof c.level === 'number' && c.level > 0 ? [{ name: c.name.trim(), level: Math.floor(c.level) }] : [];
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

/** The levels the sheet has in a class, by name; 0 for none. */
function levelIn(data: unknown, className: string): number {
  return sheetClassLevels(data).filter((c) => c.name.toLowerCase() === className).reduce((total, c) => total + c.level, 0);
}

/** The active effects on the sheet, as records. */
function effectsOf(data: unknown): Array<Record<string, unknown>> {
  const effects = recOf(data).activeEffects;
  return Array.isArray(effects) ? effects.map(recOf) : [];
}

const effectName = (effect: Record<string, unknown>): string => (typeof effect.name === 'string' && effect.name ? effect.name : 'Effect');

/**
 * The Armor Class the sheet works out from what it holds, with its terms.
 *
 * SRD 5.1, "Armor and Shields": body armor gives its base AC, plus the
 * Dexterity modifier for light armor, the modifier up to +2 for medium and
 * none for heavy; a shield adds its value (2). Without armor, 10 plus
 * Dexterity. Unarmored Defense adds Constitution for a Barbarian and Wisdom
 * for a Monk (not with a shield), the higher where both apply. Active effects
 * with an `acBonus` add. An effect with an `acBase` sets the base without body
 * armor when it is higher (SRD 5.1, Mage Armor: "base AC becomes 13 + its
 * Dexterity modifier", target "isn't wearing armor"; a shield still adds). An
 * equipped item (attuned where it asks) with an `acBonus` adds, outside its
 * armor row.
 *
 * Not worked out, as the sheet holds no structured data for them: Draconic
 * Resilience, the Defense fighting style.
 */
export function fifthEditionArmorClassBreakdown(data: unknown): Breakdown {
  const worn = wornArmor(data);
  const body = bestWorn(worn, 'body');
  const shield = bestWorn(worn, 'shield');
  const dex = sheetAbilityModifier(data, 'dexterity');
  const terms: BreakdownTerm[] = [];
  if (body) {
    terms.push({ label: body.name, amount: body.value });
    if (body.kind === 'light') terms.push({ label: 'Dexterity', amount: dex });
    else if (body.kind === 'medium') terms.push({ label: dex > 2 ? 'Dexterity (max 2)' : 'Dexterity', amount: Math.min(2, dex) });
  } else {
    const classes = classNames(data);
    const options = [
      { label: 'Unarmored Defense (Constitution)', amount: sheetAbilityModifier(data, 'constitution'), on: classes.includes('barbarian') },
      { label: 'Unarmored Defense (Wisdom)', amount: sheetAbilityModifier(data, 'wisdom'), on: classes.includes('monk') && !shield },
    ].filter((o) => o.on);
    const standard: BreakdownTerm[] = [{ label: 'Base', amount: 10 }, { label: 'Dexterity', amount: dex }];
    const best = options.reduce<(typeof options)[number] | null>((b, o) => (b === null || o.amount > b.amount ? o : b), null);
    if (best && best.amount > 0) standard.push({ label: best.label, amount: best.amount });
    // An effect with an `acBase` (Mage Armor: 13) is a base of its own, used when it beats the one above.
    const bases = effectsOf(data).flatMap((e) => (typeof e.acBase === 'number' && Number.isFinite(e.acBase) ? [[{ label: effectName(e), amount: e.acBase }, { label: 'Dexterity', amount: dex }]] : []));
    terms.push(...[standard, ...bases].reduce((top, candidate) => (sum(candidate) > sum(top) ? candidate : top)));
  }
  if (shield) terms.push({ label: shield.name, amount: shield.value });
  for (const e of effectsOf(data)) {
    if (typeof e.acBonus === 'number' && e.acBonus !== 0) terms.push({ label: effectName(e), amount: e.acBonus });
  }
  // A ring or cloak with a flat bonus, outside the armor rows: in use when equipped, and attuned where it asks.
  for (const raw of Array.isArray(recOf(data).inventory) ? (recOf(data).inventory as unknown[]) : []) {
    const row = recOf(raw);
    if (row.equipped && !(row.requiresAttunement && !row.attuned) && typeof row.acBonus === 'number' && row.acBonus !== 0) {
      terms.push({ label: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'Item', amount: row.acBonus });
    }
  }
  return breakdown(terms);
}

/**
 * The speed the sheet works out: the species' base speed (`baseSpeed`) less
 * 10 feet in body armor whose Strength requirement the character does not
 * meet (SRD 5.1, "Armor"), then exhaustion by the campaign's rule
 * (exhaustionSpeed: 2014 halves it at level 2 and makes it 0 at level 5, 2024
 * takes 5 feet a level). Without a rule, exhaustion is left out: the speed
 * stored, printed and edited is the character's own, and only the sheet
 * shown at the table applies the passing state. Null where the sheet keeps no base speed. Class
 * movement is a term: Fast Movement and Unarmored Movement (SRD 5.1, Barbarian and Monk). Not
 * worked out, as the sheet holds no structured data for them: conditions, spells.
 */
export function fifthEditionSpeedBreakdown(data: unknown, exhaustionRule?: ExhaustionRule): Breakdown | null {
  const base = recOf(data).baseSpeed;
  if (typeof base !== 'number' || !Number.isFinite(base)) return null;
  const strength = recOf(recOf(recOf(data).stats).strength).score;
  const body = bestWorn(wornArmor(data), 'body');
  const short = !!body?.strengthReq && typeof strength === 'number' && strength < body.strengthReq;
  const shield = bestWorn(wornArmor(data), 'shield');
  const terms: BreakdownTerm[] = [{ label: 'Base', amount: base }, ...(short && body ? [{ label: `${body.name} (Strength ${body.strengthReq})`, amount: -10 }] : [])];
  // SRD 5.1, Barbarian, Fast Movement: +10 feet from 5th level "while you aren't wearing heavy armor".
  if (levelIn(data, 'barbarian') >= 5 && body?.kind !== 'heavy') terms.push({ label: 'Fast Movement', amount: 10 });
  // SRD 5.1, Monk, Unarmored Movement: from 2nd level "while you are not wearing armor or wielding a shield".
  const monk = levelIn(data, 'monk');
  if (monk >= 2 && !body && !shield) terms.push({ label: 'Unarmored Movement', amount: monk >= 18 ? 30 : monk >= 14 ? 25 : monk >= 10 ? 20 : monk >= 6 ? 15 : 10 });
  const before = sum(terms);
  const level = exhaustionLevel(recOf(data).exhaustionLevel);
  const slowed = exhaustionRule ? exhaustionSpeed(Math.max(0, before), level, exhaustionRule) - Math.max(0, before) : 0;
  return breakdown(slowed ? [...terms, { label: `Exhaustion ${level}`, amount: slowed }] : terms);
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
export function fifthEditionArmorClass(data: unknown): EffectiveStat {
  const sheet = recOf(data);
  return effectiveStat(sheet.acMode, sheet.armorClass, fifthEditionArmorClassBreakdown(data), fifthEditionArmorDataMissing(data));
}

/** The speed as the sheet shows it: worked out (with exhaustion by the campaign's rule, where one is given), or the number typed. */
export function fifthEditionSpeed(data: unknown, exhaustionRule?: ExhaustionRule): EffectiveStat {
  const sheet = recOf(data);
  return effectiveStat(sheet.speedMode, sheet.speed, fifthEditionSpeedBreakdown(data, exhaustionRule), fifthEditionArmorDataMissing(data));
}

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
  [/^padded( armou?r)?$/, { kind: 'light', base: 11 }],
  [/^leather( armou?r)?$/, { kind: 'light', base: 11 }],
  [/^studded leather( armou?r)?$/, { kind: 'light', base: 12 }],
  [/^hide( armou?r)?$/, { kind: 'medium', base: 12 }],
  [/^chain shirt$/, { kind: 'medium', base: 13 }],
  [/^scale mail$/, { kind: 'medium', base: 14 }],
  [/^breastplate$/, { kind: 'medium', base: 14 }],
  [/^half plate( armou?r)?$/, { kind: 'medium', base: 15 }],
  [/^ring mail$/, { kind: 'heavy', base: 14 }],
  [/^chain mail$/, { kind: 'heavy', base: 16, strengthReq: 13 }],
  [/^splint( armou?r)?$/, { kind: 'heavy', base: 17, strengthReq: 15 }],
  [/^plate( armou?r)?$/, { kind: 'heavy', base: 18, strengthReq: 15 }],
  [/^shield$/, { kind: 'shield', base: 2 }],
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
 * modifier + half the paladin level, rounded down. Each "(minimum of one
 * spell)". Domain, oath and other always-prepared spells "don't count against"
 * it, and a cantrip is never prepared.
 */
const PREPARED_CASTERS: Record<string, { name: string; ability: string; half: boolean }> = {
  cleric: { name: 'Cleric', ability: 'wisdom', half: false },
  druid: { name: 'Druid', ability: 'wisdom', half: false },
  wizard: { name: 'Wizard', ability: 'intelligence', half: false },
  paladin: { name: 'Paladin', ability: 'charisma', half: true },
};

/** SRD 5.1: these classes know their spells ("Spells Known") and prepare none; the Ranger's SRD text is the same. */
const KNOWN_CASTERS = ['bard', 'sorcerer', 'warlock', 'ranger'];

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
function preparedByClass(data: unknown, className: string, level: number): BreakdownTerm[] {
  const rule = PREPARED_CASTERS[className.toLowerCase()];
  const terms: BreakdownTerm[] = [
    { label: `${rule.half ? 'Half ' : ''}${rule.name} level`, amount: rule.half ? Math.floor(level / 2) : level },
    { label: rule.ability[0].toUpperCase() + rule.ability.slice(1), amount: sheetAbilityModifier(data, rule.ability) },
  ];
  const total = sum(terms);
  return total < 1 ? [...terms, { label: `Minimum of one (${rule.name})`, amount: 1 - total }] : terms;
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
  const prepared = classes.filter((c) => c.name.toLowerCase() in PREPARED_CASTERS);
  const known = classes.some((c) => KNOWN_CASTERS.includes(c.name.toLowerCase()));
  const second = edition === '2024';
  const computed = !second && prepared.length > 0 ? breakdown(prepared.flatMap((c) => preparedByClass(data, c.name, c.level))) : null;
  const mode: StatMode = sheet.preparedMaxMode === 'manual' || !computed ? 'manual' : 'computed';
  const typed = typeof sheet.preparedMax === 'number' && Number.isFinite(sheet.preparedMax) ? sheet.preparedMax : undefined;
  // SRD 5.1 and 5.2, "Multiclassing", Spellcasting: "for each class individually, as if you were a single-classed member of that class".
  const rows = Array.isArray(recOf(sheet.spellcasting).spells) ? (recOf(sheet.spellcasting).spells as unknown[]).map(recOf) : [];
  const byClass = computed && rows.some((r) => typeof r.class === 'string' && r.class.trim())
    ? prepared.map((c) => ({
      name: c.name,
      max: sum(preparedByClass(data, c.name, c.level)),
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

/** A spell that counts toward the maximum: a levelled spell marked prepared, not one that is always prepared. */
export const countsAsPrepared = (spell: { level: number; prepared?: boolean; alwaysPrepared?: boolean }): boolean =>
  spell.level > 0 && spell.prepared === true && spell.alwaysPrepared !== true;

/** A spell that is prepared, whether chosen or always. */
export const isPrepared = (spell: { prepared?: boolean; alwaysPrepared?: boolean }): boolean => spell.prepared === true || spell.alwaysPrepared === true;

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
// casters and the Paladin and Ranger. The third caster here is a generic
// kind for a class the library calls one (an imported book's), and its
// numbers are a convention, marked where they are used.

/** How a class casts: its own table's shape (backend validators/classes.ts ClassProgressionSchema). */
export type CasterKind = 'full' | 'half' | 'third' | 'pact' | 'none';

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

/** SRD 5.2, Paladin Features and Ranger Features tables, levels 1 to 20: two slots from level 1. */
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
 * from 1st in SRD 5.2 (each class's table); a third caster from 3rd (no SRD).
 */
export function hasSpellcastingFeature(c: CasterClass, edition: SlotEdition): boolean {
  if (c.kind === 'full') return c.level >= 1;
  if (c.kind === 'half') return c.level >= (edition === '2024' ? 1 : 2);
  return c.kind === 'third' && c.level >= 3;
}

/** A class's own slots at its level, single-classed: nine counts, 1st level first. Pact Magic and non-casters have none. */
export function singleClassSpellSlots(c: CasterClass, edition: SlotEdition): number[] {
  if (!hasSpellcastingFeature(c, edition)) return nineSlots(undefined);
  const table = c.kind === 'full' ? FULL_CASTER_SPELL_SLOTS
    : c.kind === 'third' ? THIRD_CASTER_SPELL_SLOTS
      : edition === '2024' ? HALF_CASTER_SPELL_SLOTS_2024 : HALF_CASTER_SPELL_SLOTS_2014;
  return nineSlots(tableRow(table, c.level));
}

/**
 * The level the Multiclass Spellcaster table is read at: all levels of a full
 * caster, half a half caster's rounded down (SRD 5.1) or up (SRD 5.2), each
 * class on its own; a third caster's third rounded down (no SRD: the
 * convention for one). Warlock levels never count. Only classes with the
 * Spellcasting feature count.
 */
export function multiclassCasterLevel(classes: readonly CasterClass[], edition: SlotEdition): number {
  return classes.filter((c) => hasSpellcastingFeature(c, edition)).reduce((total, c) => total + (
    c.kind === 'full' ? c.level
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
