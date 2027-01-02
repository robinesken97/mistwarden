// Added for Mistwarden on 2026-12-06.
// ============================================
// The character builder's engine: the player's choices in, a plain 5E sheet
// out. Pure: no React, no requests. Free entry wins, as for the level-up
// (utils/levelUp.ts): the result is plain values, nothing is recomputed
// later, and every choice may be a name of the player's own. The class's
// levels go through the level-up engine from level 0, so `classes`, hit
// dice, features, slots and spells are written as a level-up writes them,
// and the next level-up builds on them.
//
// Rules: SRD 5.1 ("Ability Scores", "Beyond 1st Level").
// ============================================

import type { FeaturePicks } from '@/utils/featureChoices';
import type { FifthEditionAppearance, FifthEditionCharacterData, FifthEditionInventoryItem, FifthEditionPersonality } from '@/types/game-systems/fifthEdition';
import type { BackgroundRow, FeatRow, SpeciesNumbers, SpeciesRow } from '@/types/characterOptions';
import { pickedRow, sameName } from './onePerName';
import {
  ABILITY_LABELS,
  FIFTH_EDITION_SKILLS,
  abilityModifier,
  derivedBonus,
  fifthEditionArmorClassBreakdown,
  fifthEditionLooksLikeArmor,
  rowWeapon,
  srdArmorByName,
  proficiencyBonusForLevel,
} from '@/utils/rules/fifthEdition';
import { classSpells, pickedPrepared, type SpellRules } from '@/utils/rules/classSpells';
import { fifthEditionInitiativeModifier } from '@/utils/rules/initiative';
import { IMPORTED_SPELL_PREFIX } from '@/utils/spells';
import { gearRows, type GearRow, type WeaponKind } from '@/utils/startingGear';
import { listEntry } from '@/utils/proficiencies';
import { addFeaturesWithUses } from '@/utils/featureUses';
import type { FeatureEntry } from '@/utils/featureEntries';
import { mappedEntry, type FeatureOrigin, type MappingRow } from '@/utils/rules/effects';
import { CUSTOM_ORIGIN, withScoreBonus, type ScoreBonus, type ScorePartsField } from '@/utils/rules/scoreParts';
import { lessonId, originId, withPickRecords } from '@/utils/originPicks';
import { applyGrants, classToolSource, grantOffers, grantSources, type GrantOffer, type GrantPicks, boxHas, twiceSource } from '@/utils/profGrants';
import { ASI_FEATURE, addSpells, learnOffers, offerFromList, offersOf, rowSpellAbility, type AlwaysSpellSource, type LearnOffer, averageHitDie, featureText, levelUp, raisedScore, type Ability, type ClassProgression, type LevelUpChoices, type LibraryClass, type LibrarySubclass } from '@/utils/levelUp';

export const ABILITIES: Ability[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;
/** SRD 5.1 "Variant: Customizing Ability Scores": 27 points, scores 8 to 15. */
export const POINT_BUY_BUDGET = 27;
export const POINT_BUY_COST: Readonly<Record<number, number>> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };

/** SRD 5.1 "Character Advancement": the experience points each level starts at. */
export const XP_BY_LEVEL = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000] as const;

export type AbilityMethod = 'standard' | 'pointBuy' | 'roll' | 'manual';
export type Origin = 'species' | 'class' | 'background' | 'extra';

/** Points a set of scores costs; Infinity for one outside 8–15. */
export const pointBuySpent = (base: Record<Ability, number>) =>
  ABILITIES.reduce((sum, a) => sum + (POINT_BUY_COST[base[a]] ?? Infinity), 0);

/** 4d6, the lowest dropped. */
export function rollAbility(random: () => number = Math.random): number {
  const dice = Array.from({ length: 4 }, () => 1 + Math.floor(random() * 6)).sort((a, b) => a - b);
  return dice[1] + dice[2] + dice[3];
}

export interface BuilderSpell { name: string; level: number; ritual?: boolean; concentration?: boolean; librarySpellId?: string; description?: string; /** In a wizard's book: prepared, or not yet. Absent in a draft from before the two were chosen apart. */ prepared?: boolean }
/** An item added in the builder; one from the Item Library keeps the library's own data (rules/fifthEdition.ts itemRowData, armorOf). */
export type BuilderItem = { name: string; quantity: number; libraryItemId?: string } & Pick<FifthEditionInventoryItem, 'kind' | 'subtype' | 'damage' | 'properties' | 'bonus' | 'armor'>;
export interface BuilderExtra { name: string; kind: 'skill' | 'tool' | 'language'; source: string }

/** A feat of the campaign's options (`id`), or the player's own; `ability` is the pick where the feat raises one of several. */
export interface BuilderFeat { id?: string; name: string; source?: string; description?: string; ability?: Ability }
/** What an Ability Score Improvement goes to: +2 to one score, +1 to two, or a feat. */
export interface Improvement { mode: 'one' | 'two' | 'feat'; abilities: Array<Ability | ''>; feat: BuilderFeat | null }

export interface BuilderState {
  /** Null when skipped; a name without a row is the player's own. */
  species: { name: string; id?: string; /** The book of its version (utils/onePerName.ts): a draft finds it again after a re-import. */ source?: string; subspecies?: string } | null;
  cls: { name: string; id?: string; source?: string; level: number; subclass?: string; /** The book of its version, where several say different things (utils/onePerName.ts). */ subclassSource?: string; hitDie: number } | null;
  background: { name: string; id?: string; source?: string } | null;
  method: AbilityMethod;
  base: Record<Ability, number>;
  /** The abilities the species' free +1s go to; for flexible bonuses, the +2's then the +1's (or the three +1s'). */
  speciesChoices: Ability[];
  /** Flexible bonuses as +2 and +1 (`two`, the default) or as +1 to three scores. */
  flexibleSplit?: 'two' | 'three';
  /** "Custom origin": the species' bonuses placed freely, in place of its own, by the ability each went to (customPlaces). */
  customOrigin: Partial<Record<Ability, number>> | null;
  abilityExtras: Array<{ ability: Ability; value: number; source: string }>;
  /** By class level; one the class and level do not have is kept but does not count (chosenImprovements). */
  improvements: Record<number, Improvement>;
  /** Feats beside the class's; null while none is picked yet. */
  extraFeats: Array<BuilderFeat | null>;
  /** The species' feats, one per row; those beyond its count do not count (chosenSpeciesFeats). */
  speciesFeats: Array<BuilderFeat | null>;
  /** Skills picked from the class's list, and for the species' free picks. */
  classSkills: string[];
  speciesSkills: string[];
  /** The background's skill picks, one per select ('' for none yet). */
  backgroundSkills: string[];
  extras: BuilderExtra[];
  /** Languages chosen for the species' and background's free picks. */
  languages: string[];
  /** The spells picked for a lesson of the species or a feat, and the class list chosen where it offers several, by the lesson's key. */
  lessons?: Record<string, { list?: string; spells: NonNullable<LevelUpChoices['spells']> }>;
  /** Picks for the proficiencies and expertise the features give, by offer id (grantOffersForBuild, utils/profGrants.ts). */
  grantPicks?: GrantPicks;
  /** Picks of the features' choices, sent with the new character (utils/featureChoices). */
  choicePicks?: FeaturePicks;
  /** Optional features of the class, by name, each taken at its level (utils/levelUp.ts optionalFeatureOffers). */
  optionalFeatures?: string[];
  /** Per starting-equipment line, the option taken; a missing entry is the first. */
  equipmentChoices: number[];
  /** The weapons or instrument picked for a line that names a kind ("a martial weapon"), by weaponPickKey, one place for each. */
  weaponPicks?: Record<string, Array<BuilderItem | null>>;
  items: BuilderItem[];
  gold: number | null;
  /** The starting wealth rolled and taken in place of the equipment of class and background, their gold with it (`startingWealth`); absent: the equipment. */
  wealth?: number;
  spells: BuilderSpell[];
  name: string;
  portraitUrl?: string;
  alignment?: string;
  /** The sheet's own fields, as written on the details step. */
  personality?: FifthEditionPersonality;
  backstory?: string;
  appearance?: FifthEditionAppearance;
}

export const emptyBuilderState = (): BuilderState => ({
  species: null, cls: null, background: null,
  method: 'pointBuy',
  base: { strength: 8, dexterity: 8, constitution: 8, intelligence: 8, wisdom: 8, charisma: 8 },
  speciesChoices: [], customOrigin: null, abilityExtras: [], improvements: {}, extraFeats: [], speciesFeats: [],
  classSkills: [], speciesSkills: [], backgroundSkills: [], extras: [], languages: [],
  equipmentChoices: [], items: [], gold: null, spells: [],
  name: '',
});

/** A trait shown under its group's name without that name again: "Hill Dwarf: Ability Score Increase" under Hill Dwarf. */
export const traitUnder = (group: string, trait: string) =>
  trait.toLowerCase().startsWith(`${group.toLowerCase()}: `) ? trait.slice(group.length + 2) : trait;

/** The species' numbers with the chosen subspecies' added (its ability bonuses and traits in their place, where it replaces them). */
export function speciesNumbers(row: SpeciesRow | undefined, subspecies: string | undefined): SpeciesNumbers & { size?: string; speed?: number } {
  const own = row?.data;
  const sub = own?.subspecies.find((s) => s.name === subspecies);
  const base = sub?.replacesAbilityBonuses ? undefined : own;
  const join = <T>(a: T[] | undefined, b: T[] | undefined) => [...(a ?? []), ...(b ?? [])];
  const traded = new Set(sub?.replacesTraits?.map((t) => t.toLowerCase()));
  // The one species trait whose skill picks are counted beside the trait list (the half-elf's).
  // shortcut: a traded trait's fixed skill (Keen Senses, Menacing) stays, and the import says so; drop it here when skills are stored by trait.
  const picking = traded.has('skill versatility') ? undefined : own;
  // Limited only where every choice is: one free choice among them opens all skills.
  const choosing = [picking, sub].filter((n) => n?.skillChoices);
  const skillsFrom = choosing.every((n) => n!.skillsFrom?.length) ? [...new Set(choosing.flatMap((n) => n!.skillsFrom!))] : [];
  return {
    size: own?.size,
    speed: own?.speed,
    darkvision: sub?.darkvision ?? (traded.has('darkvision') || traded.has('superior darkvision') ? undefined : own?.darkvision),
    abilityBonuses: join(base?.abilityBonuses, sub?.abilityBonuses),
    abilityChoices: (base?.abilityChoices ?? 0) + (sub?.abilityChoices ?? 0) || undefined,
    flexibleAbilities: base?.flexibleAbilities || sub?.flexibleAbilities || undefined,
    skills: join(own?.skills, sub?.skills),
    skillChoices: (picking?.skillChoices ?? 0) + (sub?.skillChoices ?? 0) || undefined,
    skillsFrom: skillsFrom.length ? skillsFrom : undefined,
    languages: join(own?.languages, sub?.languages),
    languageChoices: (own?.languageChoices ?? 0) + (sub?.languageChoices ?? 0) || undefined,
    proficiencies: join(own?.proficiencies, sub?.proficiencies),
    traits: join(own?.traits.filter((t) => !traded.has(t.toLowerCase())), sub?.traits),
    featChoices: (own?.featChoices ?? 0) + (sub?.featChoices ?? 0) || undefined,
  };
}

/** The bonus each pick of flexible species bonuses gives, in pick order. */
export const flexibleValues = (state: Pick<BuilderState, 'flexibleSplit'>): number[] => (state.flexibleSplit === 'three' ? [1, 1, 1] : [2, 1]);

/** The species' own bonuses, the largest first: what "Custom origin" moves, each to a different ability. */
export function originValues(numbers: SpeciesNumbers): number[] {
  const fixed = ABILITIES.map((a) => numbers.abilityBonuses.filter((b) => b.ability === a).reduce((sum, b) => sum + b.value, 0)).filter((n) => n !== 0);
  return [...fixed, ...Array<number>(numbers.abilityChoices ?? 0).fill(1)].sort((a, b) => b - a);
}

/**
 * What a "Custom origin" has to place, and where each went: the species' own bonuses (+2 and +1 for one that names none). `beyond`: one
 * placed that the species does not have, as characters and drafts from before the bonuses were its own may hold; it stays until it is taken back.
 */
export function customPlaces(numbers: SpeciesNumbers, placed: BuilderState['customOrigin']): Array<{ value: number; ability?: Ability; beyond?: true }> {
  const own = originValues(numbers);
  const left = ABILITIES.flatMap((ability) => (placed?.[ability] ? [{ ability, value: placed[ability] }] : []));
  const places = (own.length ? own : [2, 1]).map((value) => {
    const at = left.findIndex((p) => p.value === value);
    return at < 0 ? { value } : left.splice(at, 1)[0];
  });
  return [...places, ...left.map((p) => ({ ...p, beyond: true as const }))];
}

/** Each ability's species bonus: its own (custom origin in place of the species' when set) plus the chosen +1s. */
export function speciesBonus(state: BuilderState, numbers: SpeciesNumbers): Record<Ability, number> {
  const out = Object.fromEntries(ABILITIES.map((a) => [a, 0])) as Record<Ability, number>;
  if (state.customOrigin) {
    for (const a of ABILITIES) out[a] += state.customOrigin[a] ?? 0;
    return out;
  }
  for (const b of numbers.abilityBonuses) out[b.ability] += b.value;
  // shortcut: flexible bonuses take the picks in place of free +1s; no species has both.
  const values = numbers.flexibleAbilities ? flexibleValues(state) : Array<number>(numbers.abilityChoices ?? 0).fill(1);
  values.forEach((v, i) => { const a = state.speciesChoices[i]; if (a) out[a] += v; });
  return out;
}

/** Base, species and extras; startingScores adds the feats. */
export function abilityTotals(state: BuilderState, numbers: SpeciesNumbers): Record<Ability, number> {
  const species = speciesBonus(state, numbers);
  return Object.fromEntries(ABILITIES.map((a) => [a, state.base[a] + species[a]
    + state.abilityExtras.filter((e) => e.ability === a).reduce((s, e) => s + e.value, 0)])) as Record<Ability, number>;
}

/** The class levels up to `level` that bring an Ability Score Improvement. */
export const asiLevels = (prog: ClassProgression | undefined, level: number): number[] =>
  (prog?.levels ?? []).slice(0, level).flatMap((row, i) => (row.features.includes(ASI_FEATURE) ? [i + 1] : []));

/** The improvements that count, in level order: those the class has at the chosen level, each filled in whole. */
export function chosenImprovements(state: BuilderState, prog: ClassProgression | undefined): Array<{ level: number; asi?: Partial<Record<Ability, number>>; feat?: BuilderFeat }> {
  return asiLevels(prog, state.cls?.level ?? 0).flatMap((level): ReturnType<typeof chosenImprovements> => {
    const chosen = state.improvements[level];
    if (!chosen) return [];
    const [a, b] = chosen.abilities;
    if (chosen.mode === 'feat') return chosen.feat?.name.trim() ? [{ level, feat: chosen.feat }] : [];
    if (chosen.mode === 'one') return a ? [{ level, asi: { [a]: 2 } }] : [];
    return a && b && a !== b ? [{ level, asi: { [a]: 1, [b]: 1 } }] : [];
  });
}

/** The extra feats with a name. */
export const chosenExtraFeats = (state: BuilderState) => state.extraFeats.filter((f): f is BuilderFeat => !!f?.name.trim());

/** The species' feats with a name, as many as it gives. */
export const chosenSpeciesFeats = (state: BuilderState, numbers: SpeciesNumbers) =>
  state.speciesFeats.slice(0, numbers.featChoices ?? 0).filter((f): f is BuilderFeat => !!f?.name.trim());

/** The score a feat raises: its only one, or the player's pick if the feat offers it. */
export function featBonus(chosen: BuilderFeat, rows: FeatRow[] | undefined): Partial<Record<Ability, number>> | undefined {
  const bonus = chosen.id ? pickedRow(rows, chosen)?.data.abilityBonus : undefined;
  if (!bonus) return undefined;
  const ability = bonus.from.length === 1 ? bonus.from[0] : bonus.from.find((a) => a === chosen.ability);
  return ability && { [ability]: bonus.value };
}

function raise(scores: Record<Ability, number>, asi: Partial<Record<Ability, number>> | undefined) {
  for (const [a, n] of Object.entries(asi ?? {}) as Array<[Ability, number]>) scores[a] = raisedScore(scores[a], n);
}

/** Scores at level 1: abilityTotals, and the species' and extra feats' bonuses. */
function startingScores(state: BuilderState, numbers: SpeciesNumbers, feats: FeatRow[] | undefined): Record<Ability, number> {
  const out = abilityTotals(state, numbers);
  for (const f of [...chosenSpeciesFeats(state, numbers), ...chosenExtraFeats(state)]) raise(out, featBonus(f, feats));
  return out;
}

/** Scores as the sheet gets them: startingScores, then each level's improvement or feat. */
export function finalScores(state: BuilderState, numbers: SpeciesNumbers, prog: ClassProgression | undefined, feats: FeatRow[] | undefined): Record<Ability, number> {
  const out = startingScores(state, numbers, feats);
  for (const { asi, feat: chosen } of chosenImprovements(state, prog)) raise(out, chosen ? featBonus(chosen, feats) : asi);
  return out;
}

/** What finalScores adds to each base score, by where it comes from. */
export function scoreParts(state: BuilderState, numbers: SpeciesNumbers, prog: ClassProgression | undefined, feats: FeatRow[] | undefined): Record<Ability, Array<{ from: string; value: number }>> {
  const species = speciesBonus(state, numbers);
  const stages: Array<[string, Record<Ability, number>]> = [
    ['species', Object.fromEntries(ABILITIES.map((a) => [a, state.base[a] + species[a]])) as Record<Ability, number>],
    ['extra', abilityTotals(state, numbers)],
    ['feat', startingScores(state, numbers, feats)],
  ];
  for (const { level, asi, feat: chosen } of chosenImprovements(state, prog)) {
    const next = { ...stages[stages.length - 1][1] };
    raise(next, chosen ? featBonus(chosen, feats) : asi);
    stages.push([`level ${level}`, next]);
  }
  return Object.fromEntries(ABILITIES.map((a) => [a, stages
    .map(([from, scores], i) => ({ from, value: scores[a] - (i ? stages[i - 1][1][a] : state.base[a]) }))
    .filter((p) => p.value !== 0)])) as Record<Ability, Array<{ from: string; value: number }>>;
}

/** The parts a new sheet keeps of its scores before its class's levels: the base, and the bonuses of the species, those added by hand and the feats'. */
function startingParts(state: BuilderState, numbers: SpeciesNumbers, feats: FeatRow[] | undefined): ScorePartsField {
  let parts = Object.fromEntries(ABILITIES.map((a) => [a, { base: state.base[a], bonuses: [] }])) as ScorePartsField;
  const scores = { ...state.base };
  const add = (a: Ability, amount: number, from: Omit<ScoreBonus, 'amount'>) => {
    if (amount === 0) return;
    parts = withScoreBonus(parts, a, scores[a], { ...from, amount });
    scores[a] += amount;
  };
  const species = speciesBonus(state, numbers);
  for (const a of ABILITIES) add(a, species[a], state.customOrigin ? { kind: 'own', source: CUSTOM_ORIGIN, what: 'Ability Score Increase' } : { kind: 'race', source: state.species?.subspecies || state.species?.name || 'Own choice', what: 'Ability Score Increase' });
  for (const e of state.abilityExtras) if (e.ability) add(e.ability, e.value, { kind: 'own', source: e.source.trim() || 'Own choice' });
  for (const f of [...chosenSpeciesFeats(state, numbers), ...chosenExtraFeats(state)]) {
    for (const [a, n] of Object.entries(featBonus(f, feats) ?? {}) as Array<[Ability, number]>) add(a, raisedScore(scores[a], n) - scores[a], { kind: 'feat', source: f.name.trim(), what: 'Feat' });
  }
  return parts;
}

/** The chosen spells by level, cantrips first, alphabetical inside. */
export function spellsByLevel(spells: BuilderSpell[]): Array<{ level: number; spells: BuilderSpell[] }> {
  return [...new Set(spells.map((s) => s.level))].sort((a, b) => a - b)
    .map((level) => ({ level, spells: spells.filter((s) => s.level === level).sort((a, b) => a.name.localeCompare(b.name)) }));
}

/** Skills a background lets the player pick: its list, or every skill without one. */
const choosable = (background: BackgroundRow | undefined, skill: string) => {
  const from = background?.data.skillChoices?.from;
  return !from?.length || from.includes(skill);
};

/** Skills the character has from anything but the background's picks. */
function otherSkills(state: BuilderState, numbers: SpeciesNumbers, background: BackgroundRow | undefined): Set<string> {
  return new Set([
    ...(background?.data.skills ?? []), ...numbers.skills, ...state.speciesSkills, ...state.classSkills,
    ...state.extras.filter((e) => e.kind === 'skill').map((e) => e.name),
  ]);
}

/**
 * The background's skill picks that count: within its count and list, each
 * once, none the character already has from elsewhere. Steps are free to jump
 * between, so a pick a later species or class gives anyway drops out here.
 */
export function backgroundSkillPicks(state: BuilderState, numbers: SpeciesNumbers, background: BackgroundRow | undefined): string[] {
  const count = background?.data.skillChoices?.count ?? 0;
  const others = otherSkills(state, numbers, background);
  const out: string[] = [];
  for (const skill of state.backgroundSkills.slice(0, count)) {
    if (skill && choosable(background, skill) && !others.has(skill) && !out.includes(skill)) out.push(skill);
  }
  return out;
}

/** What the background's select number `index` offers: its list, less what the character has and the other selects hold. */
export function backgroundSkillOptions(state: BuilderState, numbers: SpeciesNumbers, background: BackgroundRow | undefined, index: number): string[] {
  const others = otherSkills(state, numbers, background);
  const elsewhere = new Set(state.backgroundSkills.filter((s, i) => i !== index && s));
  return FIFTH_EDITION_SKILLS.map((d) => d.label).filter((s) => choosable(background, s) && !others.has(s) && !elsewhere.has(s));
}

/** Where each skill the character is proficient in comes from, by its label. The first origin wins. */
export function skillOrigins(state: BuilderState, numbers: SpeciesNumbers, background: BackgroundRow | undefined): Map<string, Origin> {
  const out = new Map<string, Origin>();
  const add = (names: string[], origin: Origin) => names.forEach((n) => { if (!out.has(n)) out.set(n, origin); });
  add(background?.data.skills ?? [], 'background');
  add(backgroundSkillPicks(state, numbers, background), 'background');
  add(numbers.skills, 'species');
  add(state.speciesSkills, 'species');
  add(state.classSkills, 'class');
  add(state.extras.filter((e) => e.kind === 'skill').map((e) => e.name), 'extra');
  return out;
}

/** A row's text for the sheet: its own, or for an imported book's a pointer, so the sheet never hands a book's text to players. The SRD's text shown in a book's place is written out. */
function textFor(row: { name: string; source: string; textsOf?: string; featureTexts: Record<string, string> | null } | undefined, name: string, library: string): string {
  if (!row) return '';
  const text = featureText(row.featureTexts, name) ?? '';
  const book = row.textsOf === 'srd' && !text ? row.source : row.textsOf ?? row.source;
  return book.startsWith(IMPORTED_SPELL_PREFIX) ? `See ${row.name} in the ${library}.` : text;
}

/** The book an origin names: none for the player's own entry. */
const bookOf = (row: { source?: string } | undefined) => (row?.source ? { source: row.source } : {});

/** A feat as the sheet's feature: a library feat's text (by textFor's rule) and uses, or the player's own text. */
export function feat(chosen: BuilderFeat, rows: FeatRow[] | undefined) {
  const row = chosen.id ? pickedRow(rows, chosen) : undefined;
  return {
    name: chosen.name.trim(),
    // A feat's text is its description.
    description: row ? textFor({ ...row, featureTexts: { [row.name]: row.description ?? '' } }, row.name, 'character options') : chosen.description?.trim() ?? '',
    ...(row?.data.uses ? { uses: { max: row.data.uses.max, used: 0, recharge: row.data.uses.recharge } } : {}),
    ...bookOf(row),
  };
}

// shortcut: the background's feat raises no score; add its bonus to startingScores when a background gives a feat that does.
function backgroundFeat(background: BackgroundRow | undefined, rows: FeatRow[] | undefined, chosen: BuilderFeat[]): BuilderFeat[] {
  const name = background?.data.feat;
  const same = (f: { name: string }) => sameName(f.name, name);
  if (!name || chosen.some(same)) return [];
  return [{ name, id: rows?.find(same)?.id }];
}

const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

/**
 * A class without the builder's fields (an older book import): its armor,
 * weapons, tools, skill choice and starting equipment read from its own
 * Proficiencies and Equipment sections, as the SRD import reads them.
 */
export function withClassFields<T extends LibraryClass & { description: string | null }>(cls: T): T {
  const prog = cls.progression;
  if ((prog.proficiencies && prog.skillChoices && prog.startingEquipment) || !cls.description) return cls;
  const section = (title: RegExp) => {
    const m = new RegExp(`^#{2,5} (?:${title.source})\\s*$`, 'im').exec(cls.description!);
    const rest = m ? cls.description!.slice(m.index + m[0].length) : '';
    const end = rest.search(/^#{1,6} /m);
    return end < 0 ? rest : rest.slice(0, end);
  };
  const flat = section(/Proficiencies/).replace(/[*_]/g, '').replace(/\s+/g, ' ');
  const field = (label: string) => new RegExp(`${label}:\\s*(.*?)\\s*-?\\s*(?=(?:Armor|Weapons|Tools|Saving Throws|Skills):|$)`).exec(flat)?.[1].trim();
  const prof = (label: string) => { const v = field(label); return v && !/^none\.?$/i.test(v) ? v : undefined; };
  const skills = /Skills:\s*(.*)/.exec(flat)?.[1] ?? '';
  const m = /choose (any )?(\w+)/i.exec(skills);
  const count = m ? COUNT_WORDS[m[2].toLowerCase()] : undefined;
  const rest = m ? skills.slice(m.index + m[0].length).toLowerCase() : '';
  const lines = section(/Equipment|Starting Equipment/).split('\n').filter((l) => /^\s*[*-]\s/.test(l)).map((l) => {
    const plain = l.replace(/^\s*[*-]\s+/, '').replace(/[*_]/g, '').trim();
    const choice = /^your choice of (.+?) or (.+)$/i.exec(plain);
    return (choice ? [choice[1], choice[2]] : plain.split(/\(\s*[a-e]\s*\)/))
      .map((o) => o.trim().replace(/(,?\s+or|,)$/, '').trim().replace(/^an? /i, '')).filter(Boolean)
      .map((o) => o.charAt(0).toUpperCase() + o.slice(1));
  }).filter((options) => options.length > 0);
  return {
    ...cls,
    progression: {
      ...prog,
      proficiencies: prog.proficiencies ?? { armor: prof('Armor'), weapons: prof('Weapons'), tools: prof('Tools') },
      skillChoices: prog.skillChoices ?? (count ? { count, from: m![1] ? [] : FIFTH_EDITION_SKILLS.map((d) => d.label).filter((l) => rest.includes(l.toLowerCase())) } : undefined),
      startingEquipment: prog.startingEquipment ?? (lines.length ? lines : undefined),
    },
  };
}

/** "Light armor, medium armor, shields" as entries. */
const entries = (text: string | undefined) => (text ?? '').split(',').map(listEntry).filter(Boolean).map((t) => t.charAt(0).toUpperCase() + t.slice(1));

export interface BuildContext {
  species?: SpeciesRow;
  background?: BackgroundRow;
  /** The class read whole, with its texts as this reader may read them. */
  cls?: LibraryClass;
  subclass?: LibrarySubclass;
  library?: LibraryClass[];
  feats?: FeatRow[];
  /** The campaign's edition, for the slot rules; 2014 where absent. */
  edition?: string;
  /** The campaign's Optional features rule; off where absent. */
  optionalFeaturesOn?: boolean;
  /** The instance's feature mappings (rules/effects/resync.ts), read before the SRD table; the SRD table alone where absent. */
  mappings?: MappingRow[];
  /** The names of the campaign's items (the instance's without a campaign), which counted starting gear is named by. */
  items?: readonly string[];
  /** The campaign's spells, which a domain's or oath's rows take their level, concentration and link from. */
  spellLibrary?: AlwaysSpellSource[];
}

/** A line's picked weapons are kept under its place and the option's words, so another option starts empty. */
export const weaponPickKey = (line: number, option: string) => `${line}:${option}`;

/** The option taken on a starting-equipment line. */
const chosenOption = (options: readonly string[], choice: number | undefined) => options[Math.min(choice ?? 0, options.length - 1)];

/** A weapon to pick: the line it stands in, its place among that line's picks and what it may be. */
export interface WeaponSlot { line: number; key: string; n: number; kind: WeaponKind }

export function weaponSlots(lines: readonly (readonly string[])[], choices: readonly number[]): WeaponSlot[] {
  return lines.flatMap((options, line) => {
    const option = chosenOption(options, choices[line]);
    return gearRows(option).flatMap((row) => (row.pick ? Array.from({ length: row.pick.count }, (_, n) => ({ line, key: weaponPickKey(line, option), n, kind: row.pick! })) : []));
  });
}

/** The row of a kind as the weapons picked for it, the same one twice as two; what is not picked stays in words. */
function withPicked({ pick, ...row }: GearRow, picks: ReadonlyArray<BuilderItem | null>): BuilderItem[] {
  if (!pick) return [row];
  const chosen = picks.slice(0, pick.count).filter((w): w is BuilderItem => !!w);
  if (!chosen.length) return [row];
  const rows: BuilderItem[] = [];
  for (const weapon of chosen) {
    const same = rows.find((r) => r.name === weapon.name);
    if (same) same.quantity += 1;
    else rows.push({ ...weapon });
  }
  const left = pick.count - chosen.length;
  return left ? [...rows, { name: `${pick.category === 'simple' ? 'Simple' : 'Martial'}${pick.reach ? ` ${pick.reach}` : ''} weapon`, quantity: left }] : rows;
}

/** What the class gives on top at the new character's level: its highest `startingAtLevel` entry at or below it. */
export function startingExtra(prog: LibraryClass['progression'] | undefined, level: number) {
  return [...(prog?.startingAtLevel ?? [])].filter((e) => e.level <= level).sort((a, b) => b.level - a.level)[0];
}

/** Whether the starting wealth stands in place of what class and background give. */
export const takesWealth = (state: BuilderState, prog: LibraryClass['progression'] | undefined): boolean => state.wealth !== undefined && !!prog?.startingWealth;

/** The gold the choices give; what the player typed in its place. */
export function startingGold(state: BuilderState, prog: LibraryClass['progression'] | undefined, background: BackgroundRow | undefined): number | undefined {
  if (state.gold !== null) return state.gold;
  const parts = [takesWealth(state, prog) ? state.wealth : background?.data.gold, startingExtra(prog, state.cls?.level ?? 1)?.gold].filter((g): g is number => typeof g === 'number');
  return parts.length ? parts.reduce((sum, g) => sum + g, 0) : undefined;
}

/** Starting wealth as rolled: "5d4" times 10. */
export function rollWealth(wealth: { dice: string; times?: number }, random: () => number = Math.random): number {
  const [count, sides] = wealth.dice.split('d').map(Number);
  return Array.from({ length: count }, () => 1 + Math.floor(random() * sides)).reduce((sum, n) => sum + n, 0) * (wealth.times ?? 1);
}

/** The chosen starting equipment, a row for each thing. */
export function startingItems(state: BuilderState, cls: LibraryClass | undefined, background: BackgroundRow | undefined, library?: readonly string[]): BuilderItem[] {
  // Wealth taken is in place of the class's lines and the background's things; what the level gives stays.
  const wealth = takesWealth(state, cls?.progression);
  const lines = wealth ? [] : cls?.progression.startingEquipment ?? [];
  return [
    ...(startingExtra(cls?.progression, state.cls?.level ?? 1)?.items ?? []).flatMap((item) => gearRows(item, library).map(({ pick: _pick, ...row }) => row)),
    ...lines.flatMap((options, i) => {
      const option = chosenOption(options, state.equipmentChoices[i]);
      return gearRows(option, library).flatMap((row) => withPicked(row, state.weaponPicks?.[weaponPickKey(i, option)] ?? []));
    }),
    // The pouch of coins is the background's gold, which goes to the purse.
    ...(wealth ? [] : background?.data.equipment ?? []).filter((item) => !(background?.data.gold && /\b\d+\s*gp\b/i.test(item))).map((name) => ({ name, quantity: 1 })),
  ];
}

/**
 * The gear with the SRD's armor and shield read by name (a row that is exactly
 * "Chain mail" or "Shield") given its armor data, and the best body armor and
 * the best shield put on, so the Armor Class follows the sheet from the start.
 * The first weapon is taken in hand, a two-handed one only without a shield, so
 * its attack stands there too. Any other name, a magic armor included, is left
 * as it is.
 */
export function withWornGear(rows: FifthEditionInventoryItem[]): FifthEditionInventoryItem[] {
  const read = rows.map((row) => ({ row, armor: row.armor ?? srdArmorByName(row.name) }));
  const best = (shield: boolean) => read.filter((r) => r.armor && (r.armor.kind === 'shield') === shield)
    .reduce<(typeof read)[number] | null>((top, r) => (top === null || r.armor!.base > top.armor!.base ? r : top), null);
  const worn = new Set([best(false), best(true)]);
  const shield = !!best(true);
  const weapon = read.find((r) => {
    const stats = !r.armor && rowWeapon(r.row);
    return !!stats && !(shield && stats.twoHanded);
  });
  return read.map((r) => {
    if (r.armor) return { ...r.row, armor: r.armor, equippable: true, ...(worn.has(r) ? { equipped: true } : {}) };
    return r === weapon ? { ...r.row, equippable: true, equipped: true } : r.row;
  });
}

/** What the rules of the class's spells are read with (utils/rules/classSpells.ts). */
export const spellRulesOf = (ctx: Pick<BuildContext, 'cls' | 'subclass' | 'library' | 'mappings' | 'edition'>): SpellRules => ({
  classes: [...(ctx.cls ? [ctx.cls] : []), ...(ctx.library ?? [])], subclasses: ctx.subclass ? [ctx.subclass] : [], mappings: ctx.mappings, edition: ctx.edition,
});

/**
 * Which of the picked spells start prepared on the new sheet: a wizard's as they were chosen in the builder, else what the class's
 * way makes of them (pickedPrepared): all for a class that prepares from its list, one too many as well.
 */
function withPrepared(sheet: FifthEditionCharacterData, className: string, picked: BuilderSpell[], ctx: BuildContext): FifthEditionCharacterData {
  const low = (s: string) => s.trim().toLowerCase();
  const way = classSpells(sheet, spellRulesOf(ctx)).find((w) => low(w.name) === low(className));
  if (!way) return sheet;
  const names = new Set((way.way === 'book' && picked.some((s) => s.prepared !== undefined) ? picked.filter((s) => s.prepared).map((s) => s.name) : pickedPrepared(sheet, way, picked, ctx.mappings).prepared).map(low));
  if (!names.size) return sheet;
  return { ...sheet, spellcasting: { ...sheet.spellcasting!, spells: (sheet.spellcasting?.spells ?? []).map((s) => (!s.alwaysPrepared && s.level > 0 && !!s.class && low(s.class) === low(className) && names.has(low(s.name)) ? { ...s, prepared: true } : s)) } };
}

/**
 * The finished sheet: `starter` (the server's blank 5E sheet) with every
 * choice written as plain values.
 */
export function buildCharacter(starter: FifthEditionCharacterData, state: BuilderState, ctx: BuildContext): FifthEditionCharacterData {
  return build(starter, state, ctx).sheet;
}

/** The server's blank sheet as far as the builder reads it, for working out what the choices offer before the real one is fetched. */
const PREVIEW_STARTER = {
  characterName: 'New character', class: '', level: 1, race: '', proficiencyBonus: 2,
  stats: Object.fromEntries(ABILITIES.map((a) => [a, { score: 10, modifier: 0 }])),
  hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [],
  spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: {} },
} as unknown as FifthEditionCharacterData;

/** The proficiency and expertise choices the chosen species, class, subclass, background and feats offer, with the picks made (`state.grantPicks`). */
export function grantOffersForBuild(state: BuilderState, ctx: BuildContext): GrantOffer[] {
  return previewBuild(state, ctx).offers;
}

/** The sheet the choices make so far, on a blank of the builder's own, with the offers. */
export function previewBuild(state: BuilderState, ctx: BuildContext): { sheet?: FifthEditionCharacterData; offers: GrantOffer[]; lessons: Lesson[] } {
  try { return build(PREVIEW_STARTER, state, ctx); } catch { return { offers: [], lessons: [] }; }
}

/** A spell lesson of the species, a feat or the class with its subclass (`key`: owner and feature, numbered from the second time on). */
export type Lesson = LearnOffer & { key: string; owner: string; from: 'species' | 'feat' | 'class' };

/** How many spells of 1st level and higher a wizard's book holds from its class levels (SRD 5.1, Wizard: Your Spellbook); undefined for another class. */
export const spellbookSize = (className: string, level: number): number | undefined =>
  className.trim().toLowerCase() === 'wizard' ? 6 + 2 * (level - 1) : undefined;

/** What a lesson teaches: the cantrips it gives outright and, up to its count, the spells picked for it. */
export function lessonSpells(lesson: Lesson, state: BuilderState): BuilderState['spells'] {
  const picked = (lesson.pick ? (state.lessons?.[lesson.key]?.spells ?? []).slice(0, lesson.pick.count) : [])
    .map((s) => (lesson.pick?.alwaysPrepared ? { ...s, alwaysPrepared: true } : s));
  return [...(lesson.cantrips ?? []).map((name) => ({ name, level: 0 })), ...picked];
}

function build(starter: FifthEditionCharacterData, state: BuilderState, ctx: BuildContext): { sheet: FifthEditionCharacterData; offers: GrantOffer[]; lessons: Lesson[] } {
  const numbers = speciesNumbers(ctx.species, state.species?.subspecies);
  const totals = startingScores(state, numbers, ctx.feats);
  const species = ctx.species;
  // A merged-in subspecies' traits take their text from the row it came from.
  const sub = species?.data.subspecies.find((x) => x.name === state.species?.subspecies);
  const ownerOf = (trait: string) => (sub?.from && sub.traits.includes(trait) ? sub.from : species);
  const background = ctx.background;

  const picked = [...chosenSpeciesFeats(state, numbers), ...chosenExtraFeats(state)];
  const feats = [...picked, ...backgroundFeat(background, ctx.feats, picked)].map((f) => feat(f, ctx.feats));
  const features = [
    ...numbers.traits.map((name) => ({ name, description: textFor(ownerOf(name), name, 'character options') })),
    ...(background?.data.feature ? [{ name: background.data.feature, description: textFor(background, background.data.feature, 'character options') }] : []),
    ...feats.map(({ source: _source, ...f }) => f),
  ];
  // Where each came from, in the same order: a species' own trait is the species', a subspecies' its own.
  const ownTraits = numbers.traits.length - (sub?.traits.length ?? 0);
  const featureOrigins: FeatureOrigin[] = [
    ...numbers.traits.map((_, i) => ({ kind: 'species' as const, owner: i < ownTraits || !sub ? species!.name : sub.name, ...bookOf(i < ownTraits || !sub?.from ? species : sub.from) })),
    ...(background?.data.feature ? [{ kind: 'background' as const, owner: background.name, ...bookOf(background) }] : []),
    ...feats.map((f) => ({ kind: 'feat' as const, owner: f.name, ...bookOf(f) })),
  ];
  const languages = [...new Set([
    ...numbers.languages, ...(background?.data.languages ?? []), ...state.languages,
    ...state.extras.filter((e) => e.kind === 'language').map((e) => e.name),
  ])];
  const prog = ctx.cls?.progression;
  const proficiencies = [...new Set([
    ...entries(prog?.proficiencies?.armor), ...entries(prog?.proficiencies?.weapons), ...(prog?.proficiencies?.tools ? [prog.proficiencies.tools] : []),
    ...numbers.proficiencies, ...(background?.data.tools ?? []),
    ...state.extras.filter((e) => e.kind === 'tool').map((e) => e.name),
    ...languages,
  ])];
  const inventory = withWornGear([
    ...startingItems(state, ctx.cls, background, ctx.items),
    ...state.items.map((i) => ({ ...i })),
  ]);
  const gold = startingGold(state, ctx.cls?.progression, background) ?? starter.currency?.gp ?? 0;

  let sheet: FifthEditionCharacterData = {
    ...starter,
    characterName: state.name.trim() || 'New character',
    race: state.species ? state.species.subspecies || state.species.name : '',
    ...(state.background ? { background: state.background.name } : {}),
    ...(state.alignment ? { alignment: state.alignment } : {}),
    ...(state.personality ? { personality: { ...starter.personality, ...state.personality } } : {}),
    ...(state.backstory?.trim() ? { backstory: state.backstory } : {}),
    ...(state.appearance ? { appearance: { ...starter.appearance, ...state.appearance } } : {}),
    ...(state.portraitUrl ? { portraitUrl: state.portraitUrl } : {}),
    ...(numbers.speed ? { speed: numbers.speed } : {}),
    ...(numbers.darkvision ? { darkvisionFeet: numbers.darkvision } : {}),
    stats: Object.fromEntries(ABILITIES.map((a) => [a, { score: totals[a], modifier: abilityModifier(totals[a]) }])) as unknown as FifthEditionCharacterData['stats'],
    // Each level's increases are added as the level is built (prepareLevelUp).
    scoreParts: startingParts(state, numbers, ctx.feats),
    level: 0,
    class: '',
    classes: [],
    hitDice: [],
    hp: { maximum: 0, current: 0, temporary: 0 },
    // A species trait with a count of uses (Relentless Endurance) starts counted; the class's are counted as each level is built.
    featuresAndTraits: addFeaturesWithUses(starter.featuresAndTraits ?? [], features, {}, {}),
    proficienciesAndLanguages: proficiencies,
    inventory: [...(starter.inventory ?? []), ...inventory],
    currency: { cp: 0, sp: 0, ep: 0, pp: 0, ...starter.currency, gp: gold },
  };

  // Whose features may teach a spell: the species' and the feats', those of an improvement added below.
  const teachers = features.map((f, i) => ({ name: f.name, origin: featureOrigins[i] })).filter((t) => t.origin.kind === 'species' || t.origin.kind === 'feat');

  // What the class's and the subclass's own features teach at the level they come (Magical Secrets, Bonus Cantrip), with whose they are.
  const classLessons: Array<{ offer: LearnOffer; owner: string }> = [];

  // The class: each level through the level-up engine, the first at the die's maximum, the rest at its average.
  const level = Math.max(1, Math.min(20, state.cls?.level ?? 1));
  if (ctx.cls && state.cls) {
    const improvements = chosenImprovements(state, ctx.cls.progression);
    for (let i = 1; i <= level; i++) {
      const improvement = improvements.find((x) => x.level === i);
      if (improvement?.feat) { const name = improvement.feat.name.trim(); teachers.push({ name, origin: { kind: 'feat', owner: name } }); }
      const choices: LevelUpChoices = {
        cls: ctx.cls,
        hp: i === 1 ? { roll: ctx.cls.progression.hitDie } : 'average',
        ...(ctx.subclass && i >= ctx.cls.progression.subclassLevel ? { subclass: ctx.subclass } : {}),
        ...(improvement?.asi ? { asi: improvement.asi } : {}),
        ...(improvement?.feat ? { feat: { ...feat(improvement.feat, ctx.feats), asi: featBonus(improvement.feat, ctx.feats) } } : {}),
        ...(i === level && state.spells.length ? { spells: state.spells } : {}),
        library: ctx.library,
        ...(ctx.optionalFeaturesOn && state.optionalFeatures?.length ? { optionalFeaturesOn: true, optionalFeatures: state.optionalFeatures } : {}),
        ...(ctx.edition ? { edition: ctx.edition } : {}),
        ...(ctx.mappings ? { mappings: ctx.mappings } : {}),
        ...(ctx.spellLibrary ? { spellLibrary: ctx.spellLibrary } : {}),
      };
      for (const offer of learnOffers(sheet, { ...choices, feat: undefined })) {
        const ofSubclass = ctx.subclass?.progression.features.some((f) => f.name === offer.feature);
        classLessons.push({ offer, owner: ofSubclass ? ctx.subclass!.name : ctx.cls.name });
      }
      sheet = levelUp(sheet, choices).sheet;
    }
    // A built character has no level-up to undo.
    delete sheet.levelUps;
  } else if (state.cls) {
    // A class of the player's own: its levels and hit points from the die they gave.
    const con = abilityModifier(totals.constitution);
    const hp = Math.max(1, state.cls.hitDie + con + (level - 1) * (averageHitDie(state.cls.hitDie) + con));
    sheet = {
      ...sheet,
      level, class: state.cls.name,
      classes: [{ name: state.cls.name, level, ...(state.cls.subclass ? { subclass: state.cls.subclass } : {}) }],
      hitDice: [{ class: state.cls.name, die: `d${state.cls.hitDie}`, maximum: level, remaining: level }],
      hp: { maximum: hp, current: hp, temporary: 0 },
    };
  } else {
    sheet = { ...sheet, level: 1, classes: undefined };
  }

  // The species', background's and feats' features (after the starter's) carry their origin and their mapping's blocks, counted on the finished levels.
  const first = (starter.featuresAndTraits ?? []).length;
  sheet.featuresAndTraits = sheet.featuresAndTraits?.map((f, i, all) => (i >= first && i < first + featureOrigins.length && typeof f === 'object'
    ? mappedEntry(f as FeatureEntry, featureOrigins[i - first], ctx.mappings ?? [], sheet, all.slice(0, i))
    : f));

  // Without a library class no level-up has written the spells.
  if (!(ctx.cls && state.cls) && state.spells.length) sheet.spellcasting = addSpells(sheet.spellcasting, state.spells);

  // What the species and the feats teach: the cantrips given outright and the spells picked, with the lesson's ability.
  const times: Record<string, number> = {};
  const lessons: Lesson[] = [
    ...teachers.flatMap((t) => offersOf([t], ctx.mappings ?? []).map((offer) => ({ offer, owner: t.origin.owner!, from: t.origin.kind as Lesson['from'] }))),
    ...classLessons.map((l) => ({ ...l, from: 'class' as const })),
  ].map(({ offer, owner, from }) => {
    // A feat taken twice teaches twice, and Magical Secrets comes at three levels: from the second on a lesson has a key of its own.
    const name = `${owner}:${offer.feature}`;
    const n = (times[name] = (times[name] ?? 0) + 1);
    const key = n > 1 ? `${name}:${n}` : name;
    return { ...offerFromList(offer, state.lessons?.[key]?.list, from !== 'class'), key, owner, from };
  });
  // A lesson's spell replaces the class's row of the same name (chosen or given), with the lesson's ability; a second lesson, and a spell always prepared, keep theirs.
  const low = (n: string) => n.trim().toLowerCase();
  const taught = new Set((sheet.spellcasting?.spells ?? []).filter((s) => s.alwaysPrepared).map((s) => low(s.name)));
  for (const lesson of lessons) {
    const spells = lessonSpells(lesson, state).filter((s) => !taught.has(low(s.name))).map((s) => ({ ...s, ...(lesson.ability && { ability: lesson.ability }) }));
    if (!spells.length) continue;
    for (const s of spells) taught.add(low(s.name));
    const names = new Set(spells.map((s) => low(s.name)));
    const held = sheet.spellcasting;
    sheet.spellcasting = addSpells(held && {
      ...held,
      ...(held.cantrips && { cantrips: held.cantrips.filter((n) => !names.has(low(n))) }),
      ...(held.spells && { spells: held.spells.filter((s) => !names.has(low(s.name))) }),
    }, spells, ...(lesson.from === 'class' && ctx.cls ? [ctx.cls.name, rowSpellAbility(ctx.cls.name, ctx.cls.progression)] as const : []));
  }

  // Proficiencies and every total that follows from them, written once.
  const pb = proficiencyBonusForLevel(sheet.level);
  const saves = new Set(prog?.savingThrows ?? []);
  const origins = skillOrigins(state, numbers, background);
  // The sheet's scores: the levels' improvements are in them.
  const mod = (a: Ability) => abilityModifier(sheet.stats[a].score);
  sheet.proficiencyBonus = pb;
  sheet.experiencePoints = XP_BY_LEVEL[sheet.level - 1];
  sheet.savingThrows = Object.fromEntries(ABILITIES.map((a) => {
    const proficient = saves.has(a);
    const otherBonus = starter.savingThrows?.[a]?.otherBonus;
    return [a, { proficient, bonus: derivedBonus(mod(a), pb, proficient ? 'proficient' : 'none') + (otherBonus ?? 0), ...(otherBonus ? { otherBonus } : {}) }];
  })) as unknown as FifthEditionCharacterData['savingThrows'];
  sheet.skills = Object.fromEntries(FIFTH_EDITION_SKILLS.map((def) => {
    const proficient = origins.has(def.label);
    const ability = ABILITY_LABELS[def.ability].toLowerCase() as Ability;
    return [def.key, { proficient, expertise: false, bonus: derivedBonus(mod(ability), pb, proficient ? 'proficient' : 'none') }];
  })) as unknown as FifthEditionCharacterData['skills'];
  // What the features give (expertise, a subclass's skills, the Dwarf's tools), added to what the origins above gave; the picks are the player's.
  const tools = ctx.cls && classToolSource(ctx.cls.name, ctx.cls.progression.proficiencies?.tools);
  // What the species and the background both give is gained twice: another of its kind may be picked in its place.
  const both = (what: 'skill' | 'tool', given: readonly string[], held: (name: string) => boolean) => given.filter(held).map((name) => twiceSource(what, name));
  const has = (list: readonly string[]) => (name: string) => list.some((x) => boxHas(x, name));
  const twice = [
    ...both('skill', background?.data.skills ?? [], (name) => numbers.skills.includes(name)),
    ...both('tool', background?.data.tools ?? [], has([...numbers.proficiencies, ...(prog?.proficiencies?.tools && !tools ? [prog.proficiencies.tools] : [])])),
  ];
  const sources = [...grantSources(sheet.featuresAndTraits ?? [], ctx.mappings ?? []), ...(tools ? [tools.source] : []), ...twice];
  // The class's own sentence goes once its choice is made.
  // A feature of a row that gives what the row itself wrote gives it once.
  const carried = {
    species: [...numbers.skills, ...numbers.proficiencies],
    background: [...(background?.data.skills ?? []), ...(background?.data.tools ?? [])],
    class: prog?.proficiencies?.tools && !tools ? [prog.proficiencies.tools] : [],
  };
  if (tools && grantOffers(sheet, sources, state.grantPicks, carried).some((o) => o.id.startsWith(`${tools.source.id}/`) && o.chosen.length >= o.count)) {
    sheet.proficienciesAndLanguages = (sheet.proficienciesAndLanguages as string[]).filter((p) => p.toLowerCase() !== tools.sentence.toLowerCase());
  }
  const offers = grantOffers(sheet, sources, state.grantPicks, carried);
  sheet = applyGrants(sheet, sources, state.grantPicks, carried);
  // What was picked, which no row of the library tells later (originPicks.ts).
  const gear = (from: BuilderItem[]) => from.map((i) => `${i.quantity} ${i.name}`);
  const ownLanguages = numbers.languageChoices ?? 0;
  const records = withPickRecords(sheet.originPicks, [
    ...(state.species ? [
      { id: originId('species', state.species.name, 'origin'), names: [state.species.name, state.species.subspecies ?? ''] },
      { id: originId('species', state.species.name, 'skills'), names: state.speciesSkills },
      { id: originId('species', state.species.name, 'languages'), names: state.languages.slice(0, ownLanguages) },
      { id: originId('species', state.species.name, 'feats'), names: chosenSpeciesFeats(state, numbers).map((f) => f.name) },
    ] : []),
    ...(state.background ? [
      { id: originId('background', state.background.name, 'origin'), names: [state.background.name] },
      { id: originId('background', state.background.name, 'skills'), names: backgroundSkillPicks(state, numbers, background) },
      { id: originId('background', state.background.name, 'languages'), names: state.languages.slice(ownLanguages) },
      { id: originId('background', state.background.name, 'gear'), names: takesWealth(state, prog) ? [] : gear(startingItems(state, undefined, background, ctx.items)) },
    ] : []),
    ...(state.cls ? [
      { id: originId('class', state.cls.name, 'origin'), names: [state.cls.name] },
      { id: originId('class', state.cls.name, 'skills'), names: state.classSkills },
      { id: originId('class', state.cls.name, 'gear'), names: gear(startingItems(state, ctx.cls, undefined, ctx.items)) },
    ] : []),
    ...offers.map((o) => ({ id: o.id, names: o.chosen })),
    ...lessons.map((l) => ({ id: lessonId(l.key), names: lessonSpells(l, state).map((s) => s.name) })),
  ]);
  if (records.length > 0) sheet.originPicks = records;
  if (prog && ctx.cls) sheet = withPrepared(sheet, ctx.cls.name, state.spells, ctx);
  sheet.passivePerception = 10 + (sheet.skills as unknown as Record<string, { bonus: number }>).perception.bonus;
  // Without effects: the stored total is read back as the Dexterity modifier plus the other bonus.
  sheet.initiative = fifthEditionInitiativeModifier(sheet, []);
  // Armor Class follows the sheet from the start. The SRD's armor and shield, read by name, carry their data and are worn (withWornArmor).
  // Gear that looks like armor but has none (a magic armor) would make the sum read 10 + Dexterity as computed: such a character has a
  // typed number, the starter's, until armor is set on the sheet.
  if (!(sheet.inventory ?? []).some((row) => !row.armor && fifthEditionLooksLikeArmor(row as unknown as Record<string, unknown>))) {
    sheet.acMode = 'computed';
    sheet.armorClass = Math.max(1, fifthEditionArmorClassBreakdown(sheet).total);
  } else {
    sheet.acMode = 'manual';
  }
  // The species' speed is kept as the base armor can lower.
  if (numbers.speed) {
    sheet.baseSpeed = numbers.speed;
    sheet.speedMode = 'computed';
  }
  return { sheet, offers, lessons };
}
