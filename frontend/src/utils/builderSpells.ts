// Added for Mistwarden on 2027-01-02.
/** The class's whole spell list for a sheet made from the creator's choices (creator, change of class): the list, who gives what, and what is still asked for. */
import { lessonSpells, type BuilderState, type Lesson } from '@/utils/characterBuilder';
import { sameName } from '@/utils/onePerName';
import { openSpells, type OpenClassSpells, type OpenSpell, type SpellRules } from '@/utils/rules/classSpells';
import { ON_SHEET, keptSpells, spellKey, spellTask, type SpellTask, type Taught } from '@/utils/spellTask';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { SpellSummary } from '@/types/spells';

export interface BuilderSpells {
  cls: OpenClassSpells<SpellSummary>;
  others: readonly OpenSpell<SpellSummary>[];
  taught: Taught & { within: number };
  /** Who gives a spell nobody chooses here, by its name: a lesson's owner, or the sheet, whose own rows are no choice of this step. */
  owners: ReadonlyMap<string, string>;
  task: SpellTask;
  sheet: FifthEditionCharacterData;
}

/** Null for a class without a list in the library, and under the 2024 rules, which have none of their own here yet. */
export function builderSpells(sheet: FifthEditionCharacterData, className: string, state: BuilderState, lessons: readonly Lesson[], library: readonly SpellSummary[], rules: SpellRules): BuilderSpells | null {
  if (rules.edition === '2024') return null;
  const { classes, others } = openSpells(sheet, library, rules);
  const cls = classes.find((c) => c.listed && sameName(c.name, className));
  if (!cls) return null;
  const owners = new Map(lessons.flatMap((l) => lessonSpells(l, state).map((s) => [spellKey(s.name), l.owner] as const)));
  const beside = new Set(lessons.filter((l) => !l.pick?.withinKnown).flatMap((l) => lessonSpells(l, state).map((s) => spellKey(s.name))));
  const picked = new Set(state.spells.map((s) => spellKey(s.name)));
  for (const key of keptSpells(cls, picked)) if (!owners.has(key)) { owners.set(key, ON_SHEET); beside.add(key); }
  const within = lessons.reduce((sum, { key, pick }) => sum + (pick?.withinKnown && pick.level > 0 ? Math.max(0, pick.count - (state.lessons?.[key]?.spells.length ?? 0)) : 0), 0);
  const taught = { all: new Set(owners.keys()), beside, within };
  return { cls, others, taught, owners, task: spellTask(cls, taught), sheet };
}
