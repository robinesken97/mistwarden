// Added for Mistwarden on 2026-12-25.
// The check or save as the server rolls it, for the number window of real dice (TableCards, the contest card).
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { AskedCheck, D20Ruling } from '@/types/tableCards';
import { collectModifiers, type Effect, type StatTarget } from '@/utils/rules/effects';
import { checkTerms, rollDiceExpression, rollDiceTerms, sheetRollReasons } from '@/utils/rules/effects/evaluate';
import { ABILITY_LABELS, fifthEditionCustomSkillBreakdown, fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, formatModifier, sheetAbilityModifier } from '@/utils/rules/fifthEdition';
import { TOTAL_HINT } from '@/utils/typedTotal';
import { toolSkill } from '@/utils/toolChecks';
import type { Ability } from '@/utils/levelUp';

/** The d20 with what the sheet and its effects add to the asked check or save, as the server rolls it; null where the sheet does not say (a form, no score). */
export function askedRoll(sheet: FifthEditionCharacterData, { kind, ability, skill, tool }: AskedCheck, applied: Effect[]): { expression: string; floor?: number } | null {
  const name = ABILITY_LABELS[ability].toLowerCase() as Ability;
  const own = kind === 'save' ? sheet.savingThrows?.[name] : skill ? sheet.skills?.[skill as keyof typeof sheet.skills] : undefined;
  if ((sheet.hp as { form?: unknown } | undefined)?.form || (typeof sheet.stats?.[name]?.score !== 'number' && typeof (own as { bonus?: unknown } | undefined)?.bonus !== 'number')) return null;
  const mods = collectModifiers({ sheet, applied });
  const bonus = kind === 'save' ? fifthEditionSaveBreakdown(sheet, name, mods).total
    : skill ? fifthEditionSkillBreakdown(sheet, skill, mods, ability).total
      : tool ? fifthEditionCustomSkillBreakdown(sheet, toolSkill(sheet, tool, name), mods).total
      : sheetAbilityModifier(sheet, name) + checkTerms(sheet, ability, mods).reduce((sum, t) => sum + t.amount, 0);
  const targets: StatTarget[] = kind === 'save' ? [`save.${ability}`, 'save.all'] : [...(skill ? [`skill.${skill}` as StatTarget] : []), `check.${ability}`, 'check.all'];
  const floors = kind === 'save' ? [] : sheetRollReasons(sheet, { kind: 'check', ability, skill }, mods).filter((r) => r.effect === 'min' && !r.conditional).map((r) => r.amount!);
  return { expression: `1d20${rollDiceExpression(rollDiceTerms(targets, mods, sheet))}${formatModifier(bonus)}`, ...(floors.length && { floor: Math.max(...floors) }) };
}

/** What the player adds to the d20 they throw, in words: "Bonus +5 +1d4". */
export function addedWords(expression: string): string {
  const terms = expression.replace(/^\d*d20(k[hl]1)?/i, '').match(/[+-][^+-]+/g) ?? [];
  const flat = terms.filter((t) => !/d/i.test(t)).reduce((sum, t) => sum + Number(t), 0);
  const all = [...(flat ? [formatModifier(flat)] : []), ...terms.filter((t) => /d/i.test(t))];
  return all.length ? `Bonus ${all.join(' ')}` : 'No bonus';
}

/** Under a field for the typed total: how the d20 is thrown where it is not once. `said`: another line has it already. */
export function totalHint(mode: D20Ruling['mode'], { said, floor }: { said?: boolean; floor?: number } = {}): string {
  const how = mode && !said ? `Real dice? Roll the d20 twice and type the total of the ${mode === 'advantage' ? 'higher' : 'lower'} with your bonus.` : TOTAL_HINT;
  return floor === undefined ? how : `${how} A d20 under ${floor} counts as ${floor}.`;
}

/** A d20 expression as the server rules it: the d20 thrown twice and one kept, its flat number at the end. */
export const ruledD20 = (expression: string, { mode, modifier = 0, plus }: D20Ruling = {}) =>
  `${mode ? expression.replace(/^1d20/, mode === 'advantage' ? '2d20kh1' : '2d20kl1') : expression}${plus ? formatModifier(plus.amount) : ''}${modifier ? formatModifier(modifier) : ''}`;
