/** The choices still open on a step, for the count on the step rail: what the class, species and background ask for and have not got. */
import { lessonSpells, weaponSlots, type BuilderState, type Lesson, type speciesNumbers, takesWealth } from '@/utils/characterBuilder';
import { picksFor } from '@/utils/startingGear';
import type { ItemSummary } from '@/types/items';
import type { ClassProgression } from '@/utils/levelUp';
import type { GrantOffer } from '@/utils/profGrants';

export function openChoices(state: BuilderState, numbers: ReturnType<typeof speciesNumbers>, prog: ClassProgression | undefined, offers: GrantOffer[], freeLanguages: number, choices: ReadonlyArray<{ open: number }> = [], lessons: readonly Lesson[] = [], items: readonly ItemSummary[] = []) {
  const left = (asked: number | undefined, got: number) => Math.max(0, (asked ?? 0) - got);
  const skills = left(prog?.skillChoices?.count, state.classSkills.length)
    + left(numbers.skillChoices, state.speciesSkills.length)
    + offers.reduce((sum, o) => sum + left(o.count, o.chosen.length), 0)
    + choices.reduce((sum, c) => sum + c.open, 0)
    + left(freeLanguages, state.languages.slice(0, freeLanguages).filter(Boolean).length);
  const row = state.cls ? prog?.levels[state.cls.level - 1] : undefined;
  // Magical Secrets (`withinKnown`) are part of Spells Known, cantrips too. Counted by name: once each, and not what
  // the class list holds or another lesson teaches on top (as `build` skips what is taught already).
  const low = (s: { name: string }) => s.name.trim().toLowerCase();
  const names = (within: boolean) => lessons.filter((l) => !!l.pick?.withinKnown === within).flatMap((l) => lessonSpells(l, state)).map(low);
  const outside = new Set(names(false));
  const own = state.spells.filter((s) => !outside.has(low(s)));
  const cantrips = own.filter((s) => s.level === 0).length;
  const taken = new Set([...own.map(low), ...outside]);
  const within = new Set(names(true).filter((n) => !taken.has(n))).size;
  const spells = left(row?.cantripsKnown, cantrips) + left(row?.spellsKnown, own.length - cantrips + within);
  // A weapon or instrument still to pick, where there is one to choose.
  const gear = weaponSlots(takesWealth(state, prog) ? [] : prog?.startingEquipment ?? [], state.equipmentChoices).filter((s) => !state.weaponPicks?.[s.key]?.[s.n] && picksFor(items, s.kind).length).length;
  return { skills, spells, gear };
}
