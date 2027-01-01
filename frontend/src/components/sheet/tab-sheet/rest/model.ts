// Added for Mistwarden on 2026-12-23.
/** What Skills, Features, Rest and Senses derive from the core (5d S2). */

import type { RollWorkings } from '@/components/character-sheets/RollWorkings';
import { spentByAmount } from '@/components/character-sheets/fifth-edition/components/FeatureGroups';
import { SKILL_NAMES } from '@/components/character-sheets/fifth-edition/components/SkillsList';
import type { FifthEditionCharacterData, FifthEditionSkill } from '@/types/game-systems/fifthEdition';
import { breakdownText } from '@/utils/breakdownText';
import type { PoolView } from '@/utils/featureBlocks';
import type { FeatureEntry, FeatureUses } from '@/utils/featureEntries';
import { canSpendHitDie, hitDiceMaximum, hitDieExpression, hitDieSize, spendRoll } from '@/utils/hitDice';
import { listEntry, readProficiencyGroups } from '@/utils/proficiencies';
import { grantedProficiencyTerms } from '@/utils/rules/effects/evaluate';
import {
  ABILITY_KEYS,
  FIFTH_EDITION_ABILITY_NAMES,
  FIFTH_EDITION_SKILLS,
  fifthEditionCustomSkillBonus,
  fifthEditionPassiveBreakdown,
  fifthEditionSkillBreakdown,
  readCustomSkills,
  sheetProficiencyBonus,
  type AbilityKey,
  formatModifier,
  sheetAbilityModifier,
} from '@/utils/rules/fifthEdition';
import { baseFeatureName } from '@/utils/rules/effects/srdFeatures';
import type { SheetCore } from '../../model/core';
import type { SheetProps } from '../../types';

export type SkillMark = 'none' | 'half' | 'proficient' | 'expertise';

export interface SkillView {
  key: string;
  name: string;
  ability: string;
  mark: SkillMark;
  bonus: number;
  expression: string;
  purpose: string;
  breakdown?: string;
  workings?: RollWorkings;
  /** Out of the sheet's use in a form ('off' does not roll, 'dim' rolls but greyed). */
  rest?: 'off' | 'dim';
}

/** The pip: the sheet's own flags, raised by what an effect grants (half with Jack of All Trades). */
function markOf(data: FifthEditionCharacterData, core: SheetCore, skill: string | null, ability: AbilityKey, flags: { proficient?: boolean; expertise?: boolean }): SkillMark {
  const have = flags.expertise ? 'expertise' : flags.proficient ? 'proficient' : 'none';
  const proficiency = sheetProficiencyBonus(data);
  const held = have === 'expertise' ? 2 * proficiency : have === 'proficient' ? proficiency : 0;
  const gain = grantedProficiencyTerms({ what: 'skill', skill, ability }, have, core.mods.rolled, data)[0]?.amount ?? 0;
  const worth = held + gain;
  return worth <= 0 ? 'none' : worth >= 2 * proficiency ? 'expertise' : worth >= proficiency ? 'proficient' : 'half';
}

const restOf = (core: SheetCore, ability: AbilityKey): SkillView['rest'] => (core.restsOwn(ability) ? (core.locked ? 'off' : 'dim') : undefined);

const rollOf = (name: string, dice: string, bonus: number) => ({ bonus, expression: `1d20${dice}${formatModifier(bonus)}`, purpose: `${name} Check` });

/** The skills the sheet holds, alphabetical as the old list; then the player's own. */
export function skillViews(core: SheetCore): { skills: SkillView[]; own: SkillView[] } {
  const { data } = core;
  const stored = (data.skills ?? {}) as Partial<Record<string, FifthEditionSkill>>;
  const skills = Object.keys(SKILL_NAMES).filter((key) => stored[key]).map((key): SkillView => {
    const skill = stored[key]!;
    const ability = FIFTH_EDITION_SKILLS.find((s) => s.key === key)!.ability;
    const worked = fifthEditionSkillBreakdown(data, key, core.mods.rolled);
    const on = { kind: 'check', ability, skill: key } as const;
    const dice = [`skill.${key}`, `check.${ability}`, 'check.all'] as const;
    return {
      key,
      name: SKILL_NAMES[key]!,
      ability: ability.toUpperCase(),
      mark: markOf(data, core, key, ability, { proficient: core.formView?.skills[key]?.proficient ?? skill.proficient, expertise: skill.expertise }),
      ...rollOf(SKILL_NAMES[key]!, core.mods.bonusDice(...dice), worked.total),
      breakdown: core.notes(breakdownText(worked), on),
      workings: core.workings(worked, on, { label: SKILL_NAMES[key]!, amount: 0, kind: 'skill', key }, dice),
      rest: restOf(core, ability),
    };
  });
  const own = readCustomSkills(data).map((custom, i): SkillView => {
    const ability = ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.indexOf(custom.ability)]!;
    return {
      key: `own:${i}`,
      name: custom.name,
      ability: ability.toUpperCase(),
      mark: markOf(data, core, null, ability, custom),
      ...rollOf(custom.name, core.mods.bonusDice(`check.${ability}`, 'check.all'), fifthEditionCustomSkillBonus(data, custom, core.mods.rolled)),
      rest: restOf(core, ability),
    };
  });
  return { skills, own };
}

export interface SenseView {
  /** The passive senses, the breakdown as a title where there is one. */
  passive: Array<{ label: string; value: string; title?: string }>;
  darkvision: number;
  languages: string[];
  armorAndWeapons: string[];
  tools: string[];
}

/** One sheet box's text as the row's parts, split at commas and lines outside brackets. */
const split = (text: string): string[] => text.split(/[,\n](?![^(]*\))/).map(listEntry).filter(Boolean)
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1));

export function senseView(core: SheetCore, rollRules: SheetProps['rollRules']): SenseView {
  const { data } = core;
  const passive = (skill: string, bonus = 0) => fifthEditionPassiveBreakdown(data, skill, bonus, core.mods.table, rollRules);
  const perception = passive('perception', data.passivePerceptionBonus ?? 0);
  const groups = readProficiencyGroups(data);
  return {
    passive: [
      { label: 'Perception', value: `${perception.total}`, title: breakdownText(perception, 'score') },
      ...(data.skills?.insight ? [{ label: 'Insight', value: `${passive('insight').total}` }] : []),
      ...(data.skills?.investigation ? [{ label: 'Investigation', value: `${passive('investigation').total}` }] : []),
    ],
    darkvision: Math.max(0, data.darkvisionFeet ?? 0),
    languages: split(groups.languages),
    armorAndWeapons: [...split(groups.armor), ...split(groups.weapons)],
    tools: split(groups.tools),
  };
}

export interface HitDiceView {
  index: number;
  className: string;
  /** "d10"; a homebrew pool's own expression. */
  die: string;
  /** The die's size for its symbol; none for a homebrew expression. */
  sides: number | null;
  left: number;
  max: number | null;
  spendable: boolean;
  expression: string;
  purpose: string;
}

export function hitDiceViews(data: FifthEditionCharacterData): HitDiceView[] {
  const con = sheetAbilityModifier(data, 'constitution');
  return (data.hitDice ?? []).map((hd, index) => {
    const die = hitDieExpression(hd, con);
    return {
      index,
      className: hd.class ?? '',
      die: die === null ? '' : die.replace(/^1(?=d\d+$)/i, ''),
      sides: die === null ? null : hitDieSize(die),
      left: hd.remaining ?? 0,
      max: hitDiceMaximum(hd),
      spendable: canSpendHitDie(hd, con),
      expression: die === null ? '' : spendRoll(die, con),
      purpose: `Spend a Hit Die${hd.class ? ` (${hd.class})` : ''}`,
    };
  });
}

export const RECHARGE_WORDS: Record<FeatureUses['recharge'], string> = { short: 'Short rest', long: 'Long rest', dawn: 'At dawn', none: '' };

/** Features whose ring is green: they heal, or give another a die (the data says no more about a feature). */
const HELPS = ['lay on hands', 'second wind', 'wholeness of body'];
export const featureHelps = (feature: FeatureEntry): boolean => !!feature.grant || HELPS.includes(baseFeatureName(feature.name));

export interface FeatureCount {
  /** "3 of 4", "25 of 25 HP left". */
  text?: string;
  /** "Long rest", under the count; an amount pool's stands in the opened row only. */
  recharge?: string;
  /** What is left and the most: what Use and "Give one back" go by. */
  left: number;
  max: number;
  /** Spent in any amount (Lay on Hands): Use opens the amount field. */
  amount: boolean;
  /** The pool, shown in place of the uses (ki, sorcery points). */
  points?: PoolView;
}

/** What a feature row counts: its pool, else its uses, else the d20s it holds. `pooledAbove`: a second sorcery row counts nothing. */
export function featureCount(feature: FeatureEntry, pool: PoolView | undefined, foretold: number[], pooledAbove = false): FeatureCount {
  // A pool of 0 (ki at 1st level) is not there yet.
  const points = !pooledAbove && pool && pool.max > 0 ? pool : undefined;
  if (points) {
    const amount = spentByAmount(feature);
    return {
      text: `${points.remaining} of ${points.max} ${amount ? 'HP left' : 'points'}`,
      recharge: amount ? undefined : RECHARGE_WORDS[points.recharge] || undefined,
      left: points.remaining, max: points.max, amount, points,
    };
  }
  if (pooledAbove) return { left: 0, max: 0, amount: false };
  if (feature.uses) {
    const { max, used, recharge } = feature.uses;
    return { text: `${Math.max(0, max - used)} of ${max}`, recharge: RECHARGE_WORDS[recharge] || undefined, left: Math.max(0, max - used), max, amount: false };
  }
  if (feature.foretold) {
    const held = Math.min(foretold.length, feature.foretold.count);
    return { text: `${held} of ${feature.foretold.count} held`, left: held, max: feature.foretold.count, amount: false };
  }
  return { left: 0, max: 0, amount: false };
}
