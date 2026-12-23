// Added for Mistwarden on 2026-12-23.
/**
 * What the shared head (components/sheet-head) shows: name, type, states, hit points, the four facts, abilities, saves
 * and the turn. Pure: a press is a `RollSpec`, which useSheetModel wires to the sheet's one roll state. Copied from
 * FifthEditionCharacterView (header, tiles, abilities).
 */

import type { NpcStatBlock } from '@/types';
import type { RollWorkings } from '@/components/character-sheets/RollWorkings';
import type { Turn } from '@/components/sheet-head/turnState';
import type { TurnEconomy } from '@/types/economy';
import type { Ability } from '@/utils/levelUp';
import { inspirationCount } from '@/utils/inspiration';
import { diedOfExhaustion, effectiveMaxHitPoints } from '@/utils/rules/hitPoints';
import { checkTerms, hpMaxBonus } from '@/utils/rules/effects';
import { fifthEditionInitiativeAdvantage, fifthEditionInitiativeBreakdown, INITIATIVE_ROLL } from '@/utils/rules/initiative';
import {
  ABILITY_KEYS,
  FIFTH_EDITION_ABILITY_NAMES,
  breakdown,
  conditionsOnRollsMode,
  exhaustionHitPointMaximum,
  fifthEditionArmorClass,
  fifthEditionSaveBreakdown,
  fifthEditionSpeed,
  formatModifier,
  rollModeFor,
} from '@/utils/rules/fifthEdition';
import { breakdownText } from '@/utils/breakdownText';
import type { RollMode } from '@/utils/rollModes';
import { conditionState, type TokenState } from '@/utils/tokenStates';
import { stateRingKind, type RingKind } from '@/utils/spellKinds';
import type { RollTest } from '@/components/character-sheets/useSheetRolls';
import type { SheetProps } from '../types';
import type { SheetCore } from './core';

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
}

const ABILITIES: readonly [Ability, string][] = [['strength', 'Strength'], ['dexterity', 'Dexterity'], ['constitution', 'Constitution'], ['intelligence', 'Intelligence'], ['wisdom', 'Wisdom'], ['charisma', 'Charisma']];

function classLine(data: SheetCore['data']): string[] {
  const classes = data.classes?.length
    ? data.classes.map((c) => `${c.name} ${c.level}${c.subclass ? ` (${c.subclass})` : ''}`)
    : [[data.class, data.level].filter(Boolean).join(' ')];
  // One part each, as HeadName sets them apart.
  return [data.race ?? '', ...classes, data.alignment ?? ''].filter(Boolean);
}

/** The type line of a form: the creature, its size and kind, its challenge rating. */
function formLine({ form, formView }: SheetCore): string[] {
  // The creature's type holds its size word ("Large beast").
  const { creatureType, challengeRating }: Partial<NpcStatBlock> = formView?.printed ?? {};
  return [form?.name, creatureType, challengeRating && `CR ${challengeRating}`].filter((part): part is string => !!part);
}

/** A figure to read, with a true minus sign as the sketches set it; a roll's expression keeps the hyphen. */
const shown = (n: number) => formatModifier(n).replace('-', '\u2212');

/** The turn as the server keeps it: spent or not (no counts yet); movement only where it is counted. */
function turnModel({ combatant, movementCounted }: HeadInput): Turn | undefined {
  if (!combatant) return undefined;
  const economy = combatant.economy;
  const left = (spent: boolean | undefined) => ({ left: spent ? 0 : 1 });
  const budget = economy?.budgetFt;
  return {
    action: left(economy?.action),
    bonus: left(economy?.bonus),
    reaction: left(economy?.reaction),
    ...(movementCounted && typeof budget === 'number' && { movement: { left: Math.max(0, budget - (economy?.movementFt ?? 0)) } }),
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
  if (held) rings.push({ key: 'form', label: `${held.source?.name ?? 'Wild Shape'}: ${held.name}`, tone: 'plain' });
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
  const max = effectiveMaxHitPoints(data.hp.maximum, hpMaxBonus(data, mods.table));
  const halved = exhaustionHitPointMaximum(data.hp.maximum, data.exhaustionLevel, exhaustionRule);
  const note = diedOfExhaustion(data.exhaustionLevel) ? 'dead: exhaustion 6' : halved < data.hp.maximum ? `max ${halved} while exhausted` : undefined;
  const shown = form ? { current: form.current, max: form.maximum } : { current: data.hp.current, max };
  return { ...shown, temp: data.hp.temporary ?? 0, ...(word && { word }), ...(note && { note }) };
}

function facts(core: SheetCore, input: HeadInput): HeadStat[] {
  const { data, form, formView, mods, exhaustionRule, loadFeet, heavy, locked, notes, workings } = core;
  // A form that climbs has five figures, so its words are the short ones (bogen-zustaende, "Tiergestalt").
  const climb = form ? formView?.speeds.climb : undefined;
  const out: HeadStat[] = [];
  const ac = form ? formView?.ac : fifthEditionArmorClass(data, mods.table).value;
  if ((form || data.armorClass !== undefined || data.acMode === 'computed') && ac !== undefined && ac !== null) out.push({ id: 'ac', figure: String(ac), word: 'AC' });
  const worked = fifthEditionSpeed(data, exhaustionRule, mods.table, loadFeet);
  const speed = form ? formView?.speeds.walk
    : worked.value === undefined ? undefined
    : worked.mode === 'manual' && loadFeet > 0 ? Math.max(0, worked.value - loadFeet) : worked.value;
  if ((form || data.speed !== undefined || data.speedMode === 'computed') && speed !== undefined && speed !== null) out.push({ id: 'speed', figure: String(speed), word: climb ? 'Walk' : 'Speed' });
  if (climb) out.push({ id: 'climb', figure: String(climb), word: 'Climb' });
  if (data.stats?.dexterity !== undefined) {
    const advantage = fifthEditionInitiativeAdvantage(data);
    const bonus = fifthEditionInitiativeBreakdown(data, mods.rolled);
    const { automation, rules } = input.rollRules ?? {};
    const counted = conditionsOnRollsMode(automation) === 'auto';
    const adv = counted ? advantage !== 'none' : advantage === 'advantage';
    const rollMode: RollMode = adv ? (input.rollMode === 'disadvantage' ? 'normal' : 'advantage') : (input.rollMode ?? 'normal');
    const roll = !!input.onRoll && !locked ? {
      expression: `1d20${formatModifier(bonus.total)}`,
      purpose: 'Initiative',
      test: { kind: 'check' as const, ability: 'dexterity' as const, skill: INITIATIVE_ROLL.skill, sheet: data, effects: mods.rolled, conditions: mods.conditions, exhaustion: data.exhaustionLevel, automation, rules, heavyLoad: heavy },
      notes: notes(breakdownText(bonus), INITIATIVE_ROLL),
      workings: workings(bonus, INITIATIVE_ROLL),
      rollMode,
    } : undefined;
    out.push({ id: 'init', figure: shown(bonus.total), word: climb ? 'Init.' : 'Initiative', ...(roll && { roll }) });
  }
  out.push({ id: 'prof', figure: shown(data.proficiencyBonus), word: 'Prof.' });
  return out;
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
    const checkWorked = breakdown([{ label: fullName, amount: stat.modifier }, ...checkTerms(data, abilityKey, mods.rolled)]);
    const check: RollSpec = {
      expression: `1d20${mods.bonusDice(`check.${abilityKey}`, 'check.all')}${formatModifier(checkWorked.total)}`,
      purpose: `${fullName} Check`,
      test: { kind: 'check', ability: key },
      notes: notes(checkWorked.terms.length > 1 ? breakdownText(checkWorked) : '', checkOn),
      workings: workings(checkWorked, checkOn),
    };
    abilities.push({ ability: key, modifier: shown(stat.modifier), score: stat.score, ...(rolls && { check }) });

    // A sheet that stores no save for an ability is not proficient in it: the figure still stands.
    const save = data.savingThrows?.[key];
    const saveOn = { kind: 'save' as const, ability: abilityKey };
    const worked = fifthEditionSaveBreakdown(data, key, mods.rolled);
    const spec: RollSpec = {
      expression: `1d20${mods.bonusDice(`save.${abilityKey}`, 'save.all')}${formatModifier(worked.total)}`,
      purpose: `${fullName} Save`,
      test: { kind: 'save', ability: key },
      notes: notes(breakdownText(worked), saveOn),
      workings: workings(worked, saveOn, { label: 'Saving throw', amount: 0, kind: 'save' }),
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
    rings: stateRings(core),
    inspiration: down ? 0 : input.inspirationAsPoints ? inspiration : Math.min(1, inspiration),
    hp: hitPoints(core),
    facts: facts(core, input),
    ...abilitiesAndSaves(core, input),
    turn: down ? undefined : turnModel(input),
  };
}
