// Added for Mistwarden on 2026-12-23.
/**
 * What the shared head (components/sheet-head) shows: name, type, states, hit points, the four facts, abilities, saves
 * and the turn. Pure: a press is a `RollSpec`, which useSheetModel wires to the sheet's one roll state.
 */

import type { NpcStatBlock } from '@/types';
import type { Identity } from '@/components/campaign/identityParts';
import type { RollWorkings } from '@/components/character-sheets/RollWorkings';
import { turnMovement, type Turn } from '@/components/sheet-head/turnState';
import type { TurnEconomy } from '@/types/economy';
import type { Ability } from '@/utils/levelUp';
import { inspirationCount } from '@/utils/inspiration';
import { diedOfExhaustion, effectiveMaxHitPoints } from '@/utils/rules/hitPoints';
import { checkTerms, hpMaxBonus } from '@/utils/rules/effects';
import { fifthEditionInitiativeAdvantage, fifthEditionInitiativeBreakdown, INITIATIVE_ROLL } from '@/utils/rules/initiative';
import { abilityTermOf,
  ABILITY_KEYS,
  FIFTH_EDITION_ABILITY_NAMES,
  OTHER_SPEED_KINDS,
  breakdown,
  conditionSpeed,
  conditionsOnRollsMode,
  exhaustionHitPointMaximum,
  fifthEditionArmorClass,
  fifthEditionOtherSpeeds,
  fifthEditionSaveBreakdown,
  fifthEditionSpeed,
  formatModifier,
  rollModeFor,
  speedZeroCondition,
  typedSpeed,
  type BreakdownTerm,
  type EffectiveStat,
  type OtherSpeedKind,
  sheetAbilityModifier,
  sheetAbilityScore,
} from '@/utils/rules/fifthEdition';
import { breakdownText } from '@/utils/breakdownText';
import { applyRollMode, type RollMode } from '@/utils/rollModes';
import { conditionState, type TokenState } from '@/utils/tokenStates';
import { stateRingKind, type RingKind } from '@/utils/spellKinds';
import type { RollTest } from '@/components/character-sheets/useSheetRolls';
import type { SheetProps } from '../types';
import type { SheetCore } from './core';
import { capitalWords } from '@/utils/capitalWords';

export interface RollSpec {
  expression: string;
  purpose: string;
  test: RollTest;
  notes?: string;
  workings: RollWorkings;
}

export interface HeadRing {
  key: string;
  /** What it says on a hover and to readers. */
  label: string;
  tone: RingKind;
  /** The state's pictogram; none for heroic inspiration, which is a star. */
  state?: TokenState;
}

export interface HeadStat {
  id: 'ac' | 'speed' | 'climb' | 'init' | 'prof';
  figure: string;
  word: string;
  /** Initiative's roll, a plain d20 with the initiative mode; none where it may not be rolled. */
  roll?: RollSpec & { rollMode: RollMode };
  /** What a figure that does not roll is made of. */
  parts?: RollWorkings;
  /** Said after its name: typed by hand, another speed, advantage. */
  note?: string;
  mark?: 'typed' | 'missing' | 'advantage';
  /** Another speed that beats walking. */
  faster?: { kind: OtherSpeedKind; feet: number };
}

export interface HeadScore {
  ability: Ability;
  modifier: string;
  score: number;
  dim?: boolean;
  check?: RollSpec;
}

export interface HeadSaveModel {
  ability: Ability;
  bonus: string;
  proficient?: boolean;
  /** A condition fails it outright. */
  fail?: boolean;
  dim?: boolean;
  save?: RollSpec;
}

export interface HeadModel {
  name: string;
  /** Race, each class, alignment. */
  type: string[];
  /** The same, for the symbols; none for a form. */
  identity?: Identity;
  rings: HeadRing[];
  /** Heroic inspiration: the count, shown as one while points are off. */
  inspiration: number;
  hp?: { current: number; max: number; temp: number; word?: 'Dying' | 'Stable' | 'Dead'; note?: string };
  facts: HeadStat[];
  abilities: HeadScore[];
  saves: HeadSaveModel[];
  /** In a running fight only. */
  turn?: Turn;
}

export interface HeadInput extends Pick<SheetProps, 'onRoll' | 'rollMode' | 'rollRules' | 'inspirationAsPoints'> {
  /** The character's combatant in a running fight. */
  combatant?: { economy?: TurnEconomy };
  /** Movement is counted (the campaign's movement rule is Auto). */
  movementCounted: boolean;
  gameSystem: string | null;
  /** The character's own name, which the form's replaces. */
  characterName: string;
  /** The campaign whose library picks a species' drawing. */
  campaignId?: string | null;
}

const ABILITIES: readonly [Ability, string][] = [['strength', 'Strength'], ['dexterity', 'Dexterity'], ['constitution', 'Constitution'], ['intelligence', 'Intelligence'], ['wisdom', 'Wisdom'], ['charisma', 'Charisma']];

function classLine(data: SheetCore['data']): string[] {
  const classes = data.classes?.length
    ? data.classes.map((c) => `${c.name} ${c.level}${c.subclass ? ` (${c.subclass})` : ''}`)
    : [[data.class, data.level].filter(Boolean).join(' ')];
  // One part each, as HeadName sets them apart.
  return [data.race ?? '', ...classes, capitalWords(data.alignment ?? '')].filter(Boolean);
}

function identityOf(data: SheetCore['data'], campaignId: string | null | undefined): Identity {
  const classes = data.classes?.length ? data.classes : [{ name: data.class, level: data.level }].filter((c) => c.name || c.level);
  return { species: data.race, classes, alignment: data.alignment && capitalWords(data.alignment), ...(campaignId && { campaignId }) };
}

/** The type line of a form: the creature, its size and kind, its challenge rating. */
function formLine({ form, formView }: SheetCore): string[] {
  // The creature's type holds its size word ("Large beast").
  const { creatureType, challengeRating }: Partial<NpcStatBlock> = formView?.printed ?? {};
  // With the form's page given, the switch under the line says the name.
  return [formView ? undefined : form?.name, creatureType, challengeRating && `CR ${challengeRating}`].filter((part): part is string => !!part);
}

/** A figure to read, with a true minus sign as the sketches set it; a roll's expression keeps the hyphen. */
const shown = (n: number) => formatModifier(n).replace('-', '\u2212');

/** The turn as the server keeps it: spent or not (no counts yet); movement only where it is counted and the reader is told the budget (null: an unknown speed). */
function turnModel({ combatant, movementCounted }: HeadInput): Turn | undefined {
  if (!combatant) return undefined;
  const economy = combatant.economy;
  const left = (spent: boolean | undefined) => ({ left: spent ? 0 : 1 });
  return {
    action: left(economy?.action),
    bonus: left(economy?.bonus),
    reaction: left(economy?.reaction),
    ...(movementCounted && economy?.budgetFt !== undefined && { movement: turnMovement(economy?.budgetFt, economy?.movementFt ?? 0) }),
  };
}

/** Concentration, conditions and exhaustion, each with its pictogram and what its ring says. None once dead. */
function stateRings({ data, mods, down, held }: SheetCore): HeadRing[] {
  if (down === 'Dead') return [];
  const rings: HeadRing[] = [];
  // Concentration ends as its caster falls unconscious.
  const spell = down ? undefined : data.concentration?.spell;
  if (spell) rings.push({ key: 'concentration', label: `Concentrating on ${spell}`, tone: 'concentration', state: conditionState('Concentrating') });
  // The form's ring stands on both pages; it has no pictogram of a state (the head draws its paw).
  // The paw is Wild Shape's: a spell's form says itself in its own line under the switch.
  if (held && held.source?.kind !== 'spell') rings.push({ key: 'form', label: `${held.source?.name ?? 'Wild Shape'}: ${held.name}`, tone: 'plain' });
  for (const condition of mods.conditions) {
    const state = conditionState(condition);
    rings.push({ key: `condition:${condition}`, label: condition, tone: stateRingKind(state), state });
  }
  if ((data.exhaustionLevel ?? 0) > 0) rings.push({ key: 'exhaustion', label: `Exhaustion ${data.exhaustionLevel}`, tone: 'harms', state: conditionState('Exhaustion') });
  return rings;
}

function hitPoints(core: SheetCore): HeadModel['hp'] {
  const { data, form, mods, exhaustionRule, down: word } = core;
  if (!data.hp) return undefined;
  const max = effectiveMaxHitPoints(data.hp.maximum, hpMaxBonus(data, mods.table, exhaustionRule));
  const halved = exhaustionHitPointMaximum(data.hp.maximum, data.exhaustionLevel, exhaustionRule) < data.hp.maximum;
  const note = diedOfExhaustion(data.exhaustionLevel) ? 'dead: exhaustion 6' : halved ? `max ${max} while exhausted` : undefined;
  const shown = form ? { current: form.current, max: form.maximum } : { current: data.hp.current, max };
  return { ...shown, temp: data.hp.temporary ?? 0, ...(word && { word }), ...(note && { note }) };
}

const parts = (terms: BreakdownTerm[], hints: string[] = [], worked?: BreakdownTerm): RollWorkings => ({ terms, notes: [], hints, ...(worked && { worked }) });

/** The sheet's own AC or Speed: its parts, and the mark of a number typed by hand or of missing armor data, as the old head told it. */
function statParts({ computed, mode, incomplete }: EffectiveStat, kind: 'ac' | 'speed', typed: BreakdownTerm[]): Pick<HeadStat, 'parts' | 'mark' | 'note'> {
  if (mode === 'computed' && computed) {
    if (!incomplete) return { parts: parts(computed.terms) };
    return { parts: parts(computed.terms, ['Armor in use has no armor data, so the sum leaves it out.']), mark: 'missing', note: 'armor data missing' };
  }
  // Nothing to set the typed number against: it just stands.
  if (!computed) return { parts: parts(typed) };
  if (incomplete) return { parts: parts(typed, ['Armor data is missing, so it cannot be worked out.']), mark: 'missing', note: 'typed by hand, armor data missing' };
  return { parts: parts(typed, [], { label: kind === 'ac' ? 'AC' : 'Speed', amount: computed.total, kind, base: true }), mark: 'typed', note: 'typed by hand' };
}

/** The speeds besides walking, in Speed's parts; the fastest at the figure where it beats walking. A form's climb is a fact of its own. */
function otherSpeeds({ data, form, formView, mods, exhaustionRule, load }: SheetCore, walk: number, told: Pick<HeadStat, 'parts' | 'note'>): Pick<HeadStat, 'parts' | 'note' | 'faster'> {
  const given = !form ? fifthEditionOtherSpeeds(data, exhaustionRule, mods.table, load)
    : OTHER_SPEED_KINDS.filter((kind) => kind !== 'climb').flatMap((kind) => (formView?.speeds[kind] ? [{ kind, feet: formView.speeds[kind] }] : []));
  const others = given.map(({ kind, feet }) => ({ kind, feet: conditionSpeed(feet, mods.conditions) }));
  if (!others.length || !told.parts) return told;
  const fastest = others.reduce((best, next) => (next.feet > best.feet ? next : best));
  const notes = others.map(({ kind, feet }) => ({ term: { label: kind.charAt(0).toUpperCase() + kind.slice(1), amount: 0, kind: 'speed' as const, key: kind }, text: `${feet} ft` }));
  const faster = fastest.feet > walk ? fastest : undefined;
  return {
    parts: { ...told.parts, notes },
    ...(faster && { faster }),
    note: [told.note, faster && `${faster.kind} ${faster.feet} ft`].filter(Boolean).join(', ') || undefined,
  };
}

/** The walking speed before the conditions' cut, with the parts it is worked from. */
export function walkSpeed({ data, form, formView, mods, exhaustionRule, load }: SheetCore) {
  const worked = fifthEditionSpeed(data, exhaustionRule, mods.table, load);
  // The load and exhaustion count on a typed speed too.
  const typed = !form && worked.mode === 'manual' && worked.value !== undefined ? typedSpeed(worked.value, data, exhaustionRule, load) : null;
  return { worked, typed, speed: form ? formView?.speeds.walk : typed?.total ?? worked.value };
}

function facts(core: SheetCore, input: HeadInput): HeadStat[] {
  const { data, form, formView, mods, heavy, locked, notes, workings } = core;
  // A form that climbs has five figures, so its words are the short ones (bogen-zustaende, "Tiergestalt").
  const climb = form ? formView?.speeds.climb : undefined;
  const stop = speedZeroCondition(mods.conditions);
  const out: HeadStat[] = [];
  const acStat = fifthEditionArmorClass(data, mods.table);
  const ac = form ? formView?.ac : acStat.value;
  if ((form || data.armorClass !== undefined || data.acMode === 'computed') && ac !== undefined && ac !== null) {
    const note = formView?.printed.armorDescription;
    // A form without the parts of its AC names the creature.
    const told = form ? { parts: parts(formView?.acTerms?.length ? formView.acTerms : [{ label: form.name, amount: ac, base: true }], note ? [note] : []) } : statParts(acStat, 'ac', [{ label: 'Set by hand', amount: ac, base: true }]);
    out.push({ id: 'ac', figure: String(ac), word: 'AC', ...told });
  }
  const { worked, typed, speed } = walkSpeed(core);
  if ((form || data.speed !== undefined || data.speedMode === 'computed') && speed !== undefined && speed !== null) {
    const told = form ? { parts: parts([{ label: form.name, amount: speed, base: true }]) }
      : statParts(worked, 'speed', typed?.terms ?? []);
    // A typed or a form's speed does not know the conditions, nor does the sum one that only the token carries.
    const left = conditionSpeed(speed, mods.conditions);
    if (stop && speed > left && told.parts) told.parts = { ...told.parts, terms: [...told.parts.terms, { label: stop, amount: left - speed, kind: 'condition' }] };
    out.push({ id: 'speed', figure: String(left), word: climb ? 'Walk' : 'Speed', ...told, ...otherSpeeds(core, left, told) });
  }
  if (climb) out.push({ id: 'climb', figure: String(conditionSpeed(climb, mods.conditions)), word: 'Climb' });
  if (data.stats?.dexterity !== undefined) {
    // The token's conditions cancel it too, as the roll counts them.
    const advantage = fifthEditionInitiativeAdvantage({ ...data, conditions: mods.conditions });
    const bonus = fifthEditionInitiativeBreakdown(data, mods.rolled);
    const { automation, rules } = input.rollRules ?? {};
    const counted = conditionsOnRollsMode(automation) === 'auto';
    const adv = counted ? advantage !== 'none' : advantage === 'advantage';
    const rollMode: RollMode = adv ? (input.rollMode === 'disadvantage' ? 'normal' : 'advantage') : (input.rollMode ?? 'normal');
    const test = { kind: 'check' as const, ability: 'dexterity' as const, skill: INITIATIVE_ROLL.skill, sheet: data, effects: mods.rolled, conditions: mods.conditions, exhaustion: data.exhaustionLevel, automation, rules, heavyLoad: heavy };
    // Where the rules set the mode, the mark says what a click rolls: a heavy load and effects count too.
    const ruled = counted ? applyRollMode('1d20', 'Initiative', adv ? 'advantage' : 'normal', 'FIFTH_EDITION', test).mode : undefined;
    const stands = ruled ? ruled === 'advantage' : advantage === 'advantage';
    const said = stands ? 'With advantage' : advantage !== 'none' ? 'Advantage cancelled' : undefined;
    const worked = workings(bonus, INITIATIVE_ROLL);
    const told = said ? { ...worked, hints: [`${said}.`, ...worked.hints] } : worked;
    const roll = !!input.onRoll && !locked ? {
      expression: `1d20${formatModifier(bonus.total)}`,
      purpose: 'Initiative',
      test,
      notes: notes(breakdownText(bonus), INITIATIVE_ROLL),
      workings: told,
      rollMode,
    } : undefined;
    out.push({
      id: 'init', figure: shown(bonus.total), word: climb ? 'Init.' : 'Initiative',
      ...(roll ? { roll } : { parts: told }),
      ...(said && { note: said.toLowerCase() }),
      ...(stands && { mark: 'advantage' as const }),
    });
  }
  out.push({ id: 'prof', figure: shown(data.proficiencyBonus), word: 'Prof.' });
  // The card's head: the fact's name in full and its figure, a speed's in feet.
  return out.map((s) => (s.parts ? { ...s, parts: { title: s.id === 'init' ? 'Initiative' : s.word, total: s.id === 'speed' ? `${s.figure} ft` : s.figure, ...s.parts } } : s));
}

function abilitiesAndSaves(core: SheetCore, input: HeadInput): Pick<HeadModel, 'abilities' | 'saves'> {
  const { data, form, formView, mods, locked, restsOwn, notes, workings, down } = core;
  const abilities: HeadScore[] = [];
  const saves: HeadSaveModel[] = [];
  // Told only where a press would fail it too: by hand, the roll is the player's.
  const told = conditionsOnRollsMode(input.rollRules?.automation) !== 'manual';
  for (const [key, fullName] of ABILITIES) {
    const stat = data.stats?.[key];
    if (!stat) continue;
    const abilityKey = ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.indexOf(key)]!;
    const rolls = !!input.onRoll && !(restsOwn(abilityKey) && locked);
    const checkOn = { kind: 'check' as const, ability: abilityKey };
    // With what items in use make of the score, as the saves and skills count it.
    const modifier = sheetAbilityModifier(data, key);
    const checkWorked = breakdown([abilityTermOf(abilityKey, modifier), ...checkTerms(data, abilityKey, mods.rolled)]);
    const checkDice = [`check.${abilityKey}`, 'check.all'] as const;
    const check: RollSpec = {
      expression: `1d20${mods.bonusDice(...checkDice)}${formatModifier(checkWorked.total)}`,
      purpose: `${fullName} Check`,
      test: { kind: 'check', ability: key },
      notes: notes(checkWorked.terms.length > 1 ? breakdownText(checkWorked) : '', checkOn),
      workings: workings(checkWorked, checkOn, undefined, checkDice),
    };
    abilities.push({ ability: key, modifier: shown(modifier), score: sheetAbilityScore(data, key, stat.score), ...(rolls && { check }) });

    // A sheet that stores no save for an ability is not proficient in it: the figure still stands.
    const save = data.savingThrows?.[key];
    const saveOn = { kind: 'save' as const, ability: abilityKey };
    const worked = fifthEditionSaveBreakdown(data, key, mods.rolled);
    const saveDice = [`save.${abilityKey}`, 'save.all'] as const;
    const spec: RollSpec = {
      expression: `1d20${mods.bonusDice(...saveDice)}${formatModifier(worked.total)}`,
      purpose: `${fullName} Save`,
      test: { kind: 'save', ability: key },
      notes: notes(breakdownText(worked), saveOn),
      workings: workings(worked, saveOn, { label: 'Saving throw', amount: 0, kind: 'save' }, saveDice),
    };
    saves.push({
      ability: key,
      bonus: shown(worked.total),
      proficient: form ? formView?.saves[abilityKey]?.proficient : save?.proficient ?? false,
      ...(told && down !== 'Dead' && rollModeFor({ kind: 'save', ability: key, conditions: mods.conditions }).autoFail && { fail: true }),
      ...(down === 'Dead' && { dim: true }),
      ...(rolls && { save: spec }),
    });
  }
  return { abilities, saves };
}

export function headModel(core: SheetCore, input: HeadInput): HeadModel {
  const { data, form, down } = core;
  const inspiration = inspirationCount(data.inspiration);
  return {
    name: data.characterName || input.characterName,
    type: form ? formLine(core) : classLine(data),
    ...(!form && { identity: identityOf(data, input.campaignId) }),
    rings: stateRings(core),
    inspiration: down ? 0 : input.inspirationAsPoints ? inspiration : Math.min(1, inspiration),
    hp: hitPoints(core),
    facts: facts(core, input),
    ...abilitiesAndSaves(core, input),
    turn: down ? undefined : turnModel(input),
  };
}
