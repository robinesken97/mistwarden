// Added for Mistwarden on 2026-12-25.
/**
 * The picks a level-up or the builder brings (a Fighting Style, invocations), kept until the save: per feature, made on the
 * sheet by the engine the server holds them to, and sent with the save as `choiceChanges`.
 */
import { changeChoices, choiceMappings, sheetChoices, type ChoiceStep, type MappingRow } from '@/utils/rules/effects';
import type { ChoiceChange } from '@/services/api';

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

export type FeaturePicks = Record<string, ChoiceStep[]>;

export const toChanges = (steps: readonly ChoiceStep[]): ChoiceChange[] => steps.map((step) => {
  if (step.action !== 'learn') return step;
  const { spell, ...of } = step;
  return { ...of, spellId: spell.librarySpellId! };
});

/** What `withPicks` makes: the sheet with the picks that fit, what to send for them, those picks by themselves (`kept`), and what it left out, in words. */
export interface MadePicks<T> { sheet: T; changes: ChoiceChange[]; kept: FeaturePicks; leftOut: string[] }

/**
 * The sheet with the picks made. A step the rules refuse waits for the others (Book of Ancient Secrets for Pact of the Tome,
 * whichever was touched first) and is left out alone, with its reason, where it still does not fit.
 */
export function withPicks<T>(sheet: T, rows: readonly MappingRow[], picks: FeaturePicks): MadePicks<T> {
  const made: MadePicks<T> = { sheet, changes: [], kept: {}, leftOut: [] };
  let waiting = Object.values(picks).flat().map((step) => ({ step, why: '' }));
  for (let before = Infinity; waiting.length < before;) {
    before = waiting.length;
    waiting = waiting.flatMap(({ step }) => {
      const result = changeChoices(made.sheet, rows, [step]);
      if (!result.ok) return [{ step, why: result.error }];
      made.sheet = result.sheet as T;
      made.changes.push(...toChanges([step]));
      (made.kept[step.feature] ??= []).push(step);
      return [];
    });
  }
  // Spells of a pick left out go without a word of their own, and what is to be taken back is no loss where it is gone.
  const views = sheetChoices(made.sheet, rows);
  const isPicked = (s: ChoiceStep) => views.some((v) => v.feature === s.feature && v.picked.some((p) => sameName(p.option, s.option)));
  const mappings = choiceMappings(rows);
  made.leftOut = waiting.flatMap(({ step, why }) => {
    if (step.action !== 'pick' && step.action !== 'swap' && !isPicked(step)) return [];
    const choice = mappings.find((m) => m.key === step.feature)?.choice;
    const name = step.action === 'learn' ? step.spell.name : step.action === 'forget' ? step.spell : choice?.options.find((o) => sameName(o.name, step.option))?.name ?? step.option;
    const reason = choice && !views.some((v) => v.feature === step.feature) ? `The character has no ${choice.name} now.` : why;
    return [`${name} is ${step.action === 'unpick' || step.action === 'forget' ? 'kept' : 'left out'}. ${reason}`];
  });
  return made;
}

/** The step's muted note on what `withPicks` left out: the names in one line, a pick that is kept after all in its own words. */
export function leftOutNote(leftOut: readonly string[]): string | undefined {
  const LEFT = ' is left out.';
  const names = leftOut.filter((l) => l.includes(LEFT)).map((l) => l.slice(0, l.indexOf(LEFT)));
  return [...(names.length ? [`Left out, they no longer fit: ${names.join(', ')}.`] : []), ...leftOut.filter((l) => !l.includes(LEFT))].join(' ') || undefined;
}

/** The picks without those of a class, subclass or species just changed: they were for the old one. */
export const withoutPicksOf = (picks: FeaturePicks | undefined, ...kinds: Array<'class' | 'subclass' | 'species'>): FeaturePicks =>
  Object.fromEntries(Object.entries(picks ?? {}).filter(([feature]) => !kinds.some((kind) => feature.startsWith(`${kind}:`))));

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
