// Added for Mistwarden on 2026-12-25.
// The check or save as the server rolls it, for the number window of real dice (TableCards, the contest card).
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { AskedCheck, D20Ruling } from '@/types/tableCards';
import { collectModifiers, type Effect, type RollSelector, type StatTarget } from '@/utils/rules/effects';
import { checkTerms, rollDiceExpression, rollDiceTerms, sheetRollReasons, type SourcedModifier } from '@/utils/rules/effects/evaluate';
import { ABILITY_LABELS, fifthEditionCustomSkillBreakdown, fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, formatModifier, rollModeFor, sheetAbilityModifier, type RollModeReason } from '@/utils/rules/fifthEdition';
import { toolSkill } from '@/utils/toolChecks';
import type { Ability } from '@/utils/levelUp';

/** What a d20 under it counts as (Reliable Talent), where a feature says so. */
export function d20Floor(sheet: unknown, of: RollSelector, mods: readonly SourcedModifier[]): number | undefined {
  const floors = sheetRollReasons(sheet, of, mods).filter((r) => r.effect === 'min' && !r.conditional).map((r) => r.amount!);
  return floors.length ? Math.max(...floors) : undefined;
}

/** The d20 with what the sheet and its effects add to the asked check or save, as the server rolls it; null where the sheet does not say (a form, no score). */
export function askedRoll(sheet: FifthEditionCharacterData, { kind, ability, skill, tool }: AskedCheck, applied: Effect[]): { expression: string; floor?: number; reasons: RollModeReason[] } | null {
  const name = ABILITY_LABELS[ability].toLowerCase() as Ability;
  const own = kind === 'save' ? sheet.savingThrows?.[name] : skill ? sheet.skills?.[skill as keyof typeof sheet.skills] : undefined;
  if ((sheet.hp as { form?: unknown } | undefined)?.form || (typeof sheet.stats?.[name]?.score !== 'number' && typeof (own as { bonus?: unknown } | undefined)?.bonus !== 'number')) return null;
  const mods = collectModifiers({ sheet, applied });
  const bonus = kind === 'save' ? fifthEditionSaveBreakdown(sheet, name, mods).total
    : skill ? fifthEditionSkillBreakdown(sheet, skill, mods, ability).total
      : tool ? fifthEditionCustomSkillBreakdown(sheet, toolSkill(sheet, tool, name), mods).total
      : sheetAbilityModifier(sheet, name) + checkTerms(sheet, ability, mods).reduce((sum, t) => sum + t.amount, 0);
  const targets: StatTarget[] = kind === 'save' ? [`save.${ability}`, 'save.all'] : [...(skill ? [`skill.${skill}` as StatTarget] : []), `check.${ability}`, 'check.all'];
  const on: RollSelector = kind === 'save' ? { kind, ability } : { kind: 'check', ability, skill };
  const { reasons } = rollModeFor({ kind: on.kind, ability: name, conditions: sheet.conditions, exhaustion: sheet.exhaustion, extra: sheetRollReasons(sheet, on, mods) });
  const floor = kind === 'save' ? undefined : d20Floor(sheet, { kind: 'check', ability, skill }, mods);
  return { expression: `1d20${rollDiceExpression(rollDiceTerms(targets, mods, sheet))}${formatModifier(bonus)}`, ...(floor !== undefined && { floor }), reasons };
}

/** Why the d20 is thrown twice, where the sheet says it: "Disadvantage: Chain Mail." The mode is the server's. */
export function modeWords(mode: D20Ruling['mode'], reasons: readonly RollModeReason[] = []): string | undefined {
  const why = [...new Set(reasons.filter((r) => r.effect === (mode === 'advantage' ? 'adv' : 'dis') && !r.conditional).map((r) => r.label))];
  return mode && why.length > 0 ? `${mode === 'advantage' ? 'Advantage' : 'Disadvantage'}: ${why.join(', ')}.` : undefined;
}

/** What the player adds to the d20 they throw, in words: "Bonus +5 +1d4". */
export function addedWords(expression: string): string {
  const terms = expression.replace(/^\d*d20(k[hl]1)?/i, '').match(/[+-][^+-]+/g) ?? [];
  const flat = terms.filter((t) => !/d/i.test(t)).reduce((sum, t) => sum + Number(t), 0);
  const all = [...(flat ? [formatModifier(flat)] : []), ...terms.filter((t) => /d/i.test(t))];
  return all.length ? `Bonus ${all.join(' ')}` : 'No bonus';
}

export interface TotalHint {
  /** Another line says already how the d20 is thrown. */ said?: boolean;
  /** What a d20 under it counts as. */ floor?: number;
  /** The app's own dice are off here: nothing else can be done, so nothing is asked. */ byHand?: boolean;
  /** The bonus cannot be read, so no row names it. */ noBonus?: boolean;
  /** A held die put on this roll. */ die?: { die: number; featureName: string };
}

/** Under a field for the typed total: how the d20 is thrown where it is not once, and what goes with it. */
export function totalHint(mode: D20Ruling['mode'], { said, floor, byHand, noBonus, die }: TotalHint = {}): string {
  const bonus = noBonus ? '' : ' with your bonus';
  return [
    ...(byHand ? [] : ['Real dice?']),
    mode && !said ? `Roll the d20 twice and type the total of the ${mode === 'advantage' ? 'higher' : 'lower'}${bonus}.` : `Type ${byHand ? 'your' : 'the'} ${noBonus ? 'whole ' : ''}total${bonus}.`,
    ...(die ? [`Add the d${die.die} of ${die.featureName}.`] : []),
    ...(floor === undefined ? [] : [`A d20 under ${floor} counts as ${floor}.`]),
  ].join(' ');
}

/** A d20 expression as the server rules it: the d20 thrown twice and one kept, its flat number at the end. */
export const ruledD20 = (expression: string, { mode, modifier = 0, plus }: D20Ruling = {}) =>
  `${mode ? expression.replace(/^1d20/, mode === 'advantage' ? '2d20kh1' : '2d20kl1') : expression}${plus ? formatModifier(plus.amount) : ''}${modifier ? formatModifier(modifier) : ''}`;
