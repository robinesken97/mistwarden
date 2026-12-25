// Added for Mistwarden on 2026-12-26.
/** The sheet's own numbers for a spell's description (utils/ruleTerms.ts RuleFigures), the same in the Spells tab and on paper. */

import { fifthEditionSpellAttackBreakdown, fifthEditionSpellSaveDC, type BreakdownTerm } from '@/utils/rules/fifthEdition';
import type { DamageType } from '@/utils/rules/effects/model';
import type { RuleFigures } from '@/utils/ruleTerms';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';

/** `sheet`: as it casts this spell (withSpellAbility). `heal`, `damage`: what the sheet's features add at the spell's own level. */
export function spellFigures(
  sheet: FifthEditionCharacterData, spell: Pick<SpellSummary, 'attackType' | 'saveAbility'> | null,
  heal: readonly BreakdownTerm[], damage: ReadonlyArray<{ type: string; terms: readonly BreakdownTerm[] }>,
): RuleFigures {
  // A modifier of 0 stays: "your spellcasting ability modifier" is then +0, whatever a feature adds beside it.
  const attack = fifthEditionSpellAttackBreakdown(sheet).terms.filter((t) => t.amount !== 0 || t.kind === 'ability');
  // A feature's dice have no place in a term ("+0"): the row's own dice show them.
  const flat = (terms: readonly BreakdownTerm[]) => terms.filter((t) => t.amount !== 0);
  return {
    modifier: [...attack.filter((t) => t.kind === 'ability'), ...flat(heal)],
    ...(spell?.attackType && { attack }),
    ...(spell?.saveAbility && { save: { ability: spell.saveAbility, text: `DC ${fifthEditionSpellSaveDC(sheet)}` } }),
    damage: Object.fromEntries(damage.flatMap((part) => (flat(part.terms).length ? [[part.type.toLowerCase() as DamageType, flat(part.terms)]] : []))),
  };
}
