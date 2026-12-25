// Added for Mistwarden on 2026-12-25.
/**
 * The picks a level-up or the builder brings (a Fighting Style, invocations), kept until the save: per feature, made on the
 * sheet by the engine the server holds them to, and sent with the save as `choiceChanges`.
 */
import { changeChoices, type ChoiceStep, type MappingRow } from '@/utils/rules/effects';
import type { ChoiceChange } from '@/services/api';

export type FeaturePicks = Record<string, ChoiceStep[]>;

export const toChanges = (steps: readonly ChoiceStep[]): ChoiceChange[] => steps.map((step) => {
  if (step.action !== 'learn') return step;
  const { spell, ...of } = step;
  return { ...of, spellId: spell.librarySpellId! };
});

/** The sheet with the picks made, and what to send for them. A feature whose picks the rules now refuse (another class since) is left out. */
export function withPicks<T>(sheet: T, rows: readonly MappingRow[], picks: FeaturePicks): { sheet: T; changes: ChoiceChange[] } {
  const changes: ChoiceChange[] = [];
  let made = sheet;
  for (const [first, ...rest] of Object.values(picks)) {
    if (!first) continue;
    const result = changeChoices(made, rows, [first, ...rest]);
    if (!result.ok) continue;
    made = result.sheet as T;
    changes.push(...toChanges([first, ...rest]));
  }
  return { sheet: made, changes };
}

/** A feature's picks with further steps; taking back what was picked here drops both steps. */
export function addPicks(picks: FeaturePicks, feature: string, steps: readonly ChoiceStep[]): FeaturePicks {
  let own = picks[feature] ?? [];
  for (const step of steps) {
    const undoes = (s: ChoiceStep) => (step.action === 'unpick' ? s.action === 'pick' && s.option === step.option
      : step.action === 'forget' && s.action === 'learn' && s.option === step.option && s.spell.name === step.spell);
    if (!own.some(undoes)) own = [...own, step];
    // An option going takes the spells picked through it.
    else own = own.filter((s) => !undoes(s) && !(step.action === 'unpick' && s.action === 'learn' && s.option === step.option));
  }
  return { ...picks, [feature]: own };
}
