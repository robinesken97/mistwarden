// Added for Mistwarden on 2027-01-01.
/** The ability scores of the sheet in the editor's form as base and bonuses (utils/rules/scoreParts.ts), and the one way to change them. */

import type { Ability } from '@/utils/levelUp';
import { bonusSum, type ScoreBonus } from '@/utils/rules/scoreParts';
import type { EditorForm } from './shared';

export const LOWEST = 1;
export const HIGHEST = 30;

export function storedScores({ data, update }: EditorForm) {
  const totalOf = (ability: Ability, sheet = data) => sheet.stats?.[ability]?.score ?? 10;
  const bonuses = (ability: Ability, sheet = data) => sheet.scoreParts?.[ability]?.bonuses ?? [];
  // The total counts: what the bonuses do not explain is base.
  const baseOf = (ability: Ability, sheet = data) => totalOf(ability, sheet) - bonusSum(bonuses(ability, sheet));
  /** A score of these parts; one that keeps none gets none by its base alone. */
  const set = (ability: Ability, base: number, next: ScoreBonus[] = bonuses(ability)) => {
    const total = base + bonusSum(next);
    if (total < LOWEST || total > HIGHEST) return;
    update(`stats.${ability}.score`, total);
    if (data.scoreParts?.[ability] || next.length > 0) update(`scoreParts.${ability}`, { base, bonuses: next });
  };
  return { totalOf, bonuses, baseOf, set };
}
