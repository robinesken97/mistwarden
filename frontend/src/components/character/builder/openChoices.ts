/** The choices still open on a step, for the count on the step rail: what the class, species and background ask for and have not got. */
import type { BuilderState, speciesNumbers } from '@/utils/characterBuilder';
import type { ClassProgression } from '@/utils/levelUp';
import type { GrantOffer } from '@/utils/profGrants';

export function openChoices(state: BuilderState, numbers: ReturnType<typeof speciesNumbers>, prog: ClassProgression | undefined, offers: GrantOffer[], freeLanguages: number, choices: ReadonlyArray<{ open: number }> = []) {
  const left = (asked: number | undefined, got: number) => Math.max(0, (asked ?? 0) - got);
  const skills = left(prog?.skillChoices?.count, state.classSkills.length)
    + left(numbers.skillChoices, state.speciesSkills.length)
    + offers.reduce((sum, o) => sum + left(o.count, o.chosen.length), 0)
    + choices.reduce((sum, c) => sum + c.open, 0)
    + left(freeLanguages, state.languages.slice(0, freeLanguages).filter(Boolean).length);
  const row = state.cls ? prog?.levels[state.cls.level - 1] : undefined;
  const cantrips = state.spells.filter((s) => s.level === 0).length;
  const spells = left(row?.cantripsKnown, cantrips) + left(row?.spellsKnown, state.spells.length - cantrips);
  return { skills, spells };
}
