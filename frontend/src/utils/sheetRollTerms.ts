// Added for Mistwarden on 2026-12-26.
/**
 * What a roll made from a 5E sheet is made of, for its opened log row (`terms` of a roll, rules/effects/rollTerms.ts): read off what is
 * rolled (its expression and purpose) and the sheet's own workings. Terms that do not add up to the expression are none: a stored attack
 * row, an option the purpose does not name, a number typed by hand. They name effects, so the server sends them to the roller and the GMs only.
 */

import type { FifthEditionAttack, FifthEditionCharacterData } from '@/types';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, FIFTH_EDITION_SKILLS, fifthEditionCustomSkillBreakdown, fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, fifthEditionSpellAttackBreakdown, abilityTermOf, readCustomSkills, ruledTerms, sheetAbilityModifier, type AbilityKey, type BreakdownTerm } from '@/utils/rules/fifthEdition';
import { fifthEditionInitiativeBreakdown } from '@/utils/rules/initiative';
import { attackPurpose, damagePurpose } from '@/utils/rollPurposes';
import type { CombatRequest } from '@/utils/rules/effects/combatEvent';
import { attackFits, checkTerms, sourceTerm, type DerivedAttack, type SourcedModifier } from '@/utils/rules/effects';
import type { StatTarget } from '@/utils/rules/effects/model';
import { effectDiceTerms, soundRollTerms, type RollTerm } from '@/utils/rules/effects/rollTerms';
import type { EffectView } from '@/types/effects';
import { rollKindLabel, splitReason, type RollKind } from '@/utils/rollKinds';
import { sheetAttackModifiers, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { sheetSpellsNamed, withSpellAbility } from '@/utils/rules/spellAbility';
import { featureSourceOf } from '@/utils/termElement';

export interface RollingSheet {
  data: FifthEditionCharacterData;
  /** The table's effects on the character. */
  effects?: readonly EffectView[];
  /** The library items its inventory rows link to, in the rows' order. */
  linked?: Parameters<typeof sheetDerivedAttacks>[1];
}

/** What a feature, spell or option adds, by its name: a class feature stands with its class's symbol. */
export const namedTerm = (label: string, amount: number): BreakdownTerm => {
  const key = featureSourceOf(label);
  return key ? { label, amount, kind: 'feature', key } : { label, amount, kind: 'spell' };
};

interface Worked { terms: readonly BreakdownTerm[]; /** What the dice effects add are aimed at. */ dice?: readonly StatTarget[] }

const abilityOf = (word: string): { name: (typeof FIFTH_EDITION_ABILITY_NAMES)[number]; key: AbilityKey } | null => {
  const at = FIFTH_EDITION_ABILITY_NAMES.findIndex((name) => name === word.toLowerCase());
  return at < 0 ? null : { name: FIFTH_EDITION_ABILITY_NAMES[at], key: ABILITY_KEYS[at] };
};

function check(data: FifthEditionCharacterData, what: string, mods: readonly SourcedModifier[]): Worked | null {
  const skill = FIFTH_EDITION_SKILLS.find((s) => s.label === what);
  if (skill) return { terms: fifthEditionSkillBreakdown(data, skill.key, mods).terms, dice: [`skill.${skill.key}` as StatTarget, `check.${skill.ability}`, 'check.all'] };
  const custom = readCustomSkills(data).find((s) => s.name === what);
  const ability = abilityOf(custom?.ability ?? what);
  if (!ability) return null;
  return {
    terms: custom ? fifthEditionCustomSkillBreakdown(data, custom, mods).terms : [abilityTermOf(ability.name, sheetAbilityModifier(data, ability.name)), ...checkTerms(data, ability.key, mods)],
    dice: [`check.${ability.key}`, 'check.all'],
  };
}

/** The worked-out row of an attack; none for a name the player keeps a row of their own under. */
const attackRow = ({ data, effects, linked }: RollingSheet, name: string): DerivedAttack | undefined =>
  (data.attacks ?? []).some((a: FifthEditionAttack) => a.name === name) ? undefined : sheetDerivedAttacks(data, linked ?? [], { applied: effects }).find((a) => a.name === name);

function attack(sheet: RollingSheet, name: string, mods: readonly SourcedModifier[]): Worked | null {
  const row = attackRow(sheet, name);
  if (row) return { terms: row.toHit.terms, dice: [row.spellAttack ? 'attack.spell' : `attack.${attackFits(row, 'ranged') ? 'ranged' : 'melee'}`, 'attack.all'] };
  const spells = sheet.data.spellcasting?.spells?.some((s) => s.name === name) ? sheetSpellsNamed(sheet.data, { name }) : [];
  // Two rows of one name may cast with two abilities: which one rolls is not said.
  return spells.length === 1 ? { terms: fifthEditionSpellAttackBreakdown(withSpellAbility(sheet.data, spells[0]), mods).terms, dice: ['attack.spell', 'attack.all'] } : null;
}

/** The numbers a damage or healing roll names in its line: "WIS +3", "Disciple of Life +4", "Great Weapon Master +10". */
function namedNumbers(line: string, mods: readonly SourcedModifier[]): BreakdownTerm[] {
  return line.split(/,\s*/).flatMap((piece) => {
    const [, name, number] = /^(.+?)\s([+-]\d+)$/.exec(piece.trim()) ?? [];
    if (!name) return [];
    const amount = Number(number);
    if ((ABILITY_KEYS as readonly string[]).includes(name.toLowerCase())) return [abilityTermOf(name, amount)];
    const source = mods.find((m) => m.source.name === name)?.source;
    return [source ? sourceTerm(source, amount) : namedTerm(name, amount)];
  });
}

/** The candidates for what the roll is made of, the likeliest first. */
function worked(sheet: RollingSheet, kind: RollKind | null, what: string, mods: readonly SourcedModifier[]): Worked[] {
  const { data } = sheet;
  const one = (w: Worked | null) => (w ? [w] : []);
  switch (kind) {
    case 'check': return one(check(data, what, mods));
    case 'save': {
      const ability = abilityOf(what.replace(/\s*\([^()]*\)$/, ''));
      return ability ? [{ terms: fifthEditionSaveBreakdown(data, ability.name, mods).terms, dice: [`save.${ability.key}`, 'save.all'] }] : [];
    }
    case 'initiative': return what ? [] : [{ terms: fifthEditionInitiativeBreakdown(data, mods).terms, dice: ['check.dex', 'check.all', 'initiative'] }];
    case 'hitdie': return [{ terms: [abilityTermOf('constitution', sheetAbilityModifier(data, 'constitution'))] }];
    case 'attack': return one(attack(sheet, what, mods));
    case 'damage':
    case 'heal': {
      const [, name, line = ''] = /^(.+?)(?:\s*\(([^()]*)\))?$/.exec(what) ?? [];
      const named = namedNumbers(line, mods);
      const row = kind === 'damage' && name ? attackRow(sheet, name) : undefined;
      return [...(row ? [{ terms: [...row.damage.terms, ...named] }] : []), { terms: named }];
    }
    default: return [];
  }
}

/** The terms of a roll of `expression` for `purpose` from this sheet; undefined where they are not known. `extra`: what the caller knows was added beside the row's own (an attack option), or all of it (a healing spell's). */
export function sheetRollTerms(sheet: RollingSheet, expression: string, purpose: string, extra: readonly RollTerm[] = []): RollTerm[] | undefined {
  const { kind, label } = rollKindLabel({ purpose });
  const { what } = splitReason(label, purpose);
  const effects = sheet.effects ?? [];
  const diceOf = (terms: readonly RollTerm[]) => terms.filter((t) => t.dice).length;
  let best: RollTerm[] | undefined;
  // What only the GM knows is counted where the roll counts it: the numbers say which, and the dice that have a source.
  for (const applied of [effects.filter((e) => !e.hidden), effects]) {
    const mods = sheetAttackModifiers(sheet.data, applied);
    for (const { terms, dice } of worked({ ...sheet, effects: applied }, kind, what, mods)) {
      const added = effectDiceTerms(dice ?? [], mods, sheet.data);
      const ruled = ruledTerms({ modifier: -2 * (sheet.data.exhaustionLevel ?? 0) });
      for (const more of [[...ruled, ...added], ruled, added, []]) {
        const sound = soundRollTerms([...terms, ...extra, ...more], expression);
        if (sound && (!best || diceOf(sound) > diceOf(best))) best = sound;
      }
    }
  }
  return best;
}

/** A combat request with the terms of its own rolls, by what it rolls them with; one whose terms are not known goes without. */
export function requestWithTerms<R extends CombatRequest>(request: R, termsOf: (expression: string, purpose: string, extra?: readonly RollTerm[]) => { terms?: RollTerm[] }): R {
  const { spell, weapon, action, feature } = request as Partial<Record<'spell' | 'weapon' | 'action' | 'feature', { name: string }>>;
  const name = (spell ?? weapon ?? action ?? feature)?.name ?? '';
  const told = <T extends { expression: string; terms?: RollTerm[] }>({ terms, ...roll }: T, purpose: string) => ({ ...roll, ...termsOf(roll.expression, purpose, terms) });
  return {
    ...request,
    ...('roll' in request && request.roll && { roll: told(request.roll, attackPurpose(name)) }),
    ...('damage' in request && request.damage && { damage: told(request.damage, damagePurpose(name)) }),
    ...('heal' in request && request.heal && { heal: told(request.heal, `${name} Healing (1st level)`) }),
  };
}
