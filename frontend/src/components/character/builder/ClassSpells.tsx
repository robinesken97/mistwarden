// Added for Mistwarden on 2027-01-02.
/** The builder's Spells step for a class whose list the library knows: the whole list (ClassSpellList) under what the step asks for. */
import { useState } from 'react';
import { BlockRows } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import ClassSpellList from '@/components/character/ClassSpellList';
import { SuggestButton, Task, TaskCount } from '@/components/character/StepTask';
import { pickerSubtitle, SpellPicker } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { lessonSpells, type BuilderState, type Lesson } from '@/utils/characterBuilder';
import { suggestSpells } from '@/utils/spellSuggestions';
import { spellKey, type SpellTask, type Taught } from '@/utils/spellTask';
import type { OpenClassSpells, OpenSpell } from '@/utils/rules/classSpells';
import type { SpellSummary } from '@/types/spells';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { LessonCard, OwnSpell } from './gearSteps';
import { AddRow, Ruled } from './lists';

type Picks = BuilderState['spells'];
const fromLibrary = (s: SpellSummary) => ({ name: s.name, level: s.level, ritual: s.ritual, concentration: s.concentration, librarySpellId: s.id });

export default function ClassSpells({ state, set, campaignId, cls, others, task, taught, lessons, sheet }: {
  state: BuilderState; set: (patch: Partial<BuilderState>) => void; campaignId: string | null;
  cls: OpenClassSpells<SpellSummary>; others: readonly OpenSpell<SpellSummary>[]; task: SpellTask; taught: Taught; lessons: readonly Lesson[]; sheet: FifthEditionCharacterData;
}) {
  /** The last change, which "Undo" takes back while nothing has come after it. */
  const [last, setLast] = useState<{ before: Picks; after: Picks; suggested?: boolean } | null>(null);
  /** The spells as the library picker opened over them, which its Cancel gives back. */
  const [before, setBefore] = useState<Picks | null>(null);
  const book = cls.way === 'book';
  const write = (after: Picks, suggested?: boolean) => { setLast({ before: state.spells, after, suggested }); set({ spells: after }); };
  const is = (name: string) => (s: { name: string }) => spellKey(s.name) === spellKey(name);
  const without = (name: string) => state.spells.filter((s) => !is(name)(s));
  const pick = (s: SpellSummary) => ({ ...fromLibrary(s), ...(book && s.level > 0 && { prepared: false }) });
  const add = (s: Picks[number]) => { if (!state.spells.some(is(s.name))) write([...state.spells, s]); };

  const toggle = (s: OpenSpell<SpellSummary>) => { if (state.spells.some(is(s.name))) write(without(s.name)); else if (s.spell) add(pick(s.spell)); };
  // A draft from before the two rings has no mark yet: what the sheet shows prepared is marked with the press.
  const ready = new Set(cls.levels.flatMap((l) => l.spells.filter((s) => s.state === 'prepared').map((s) => spellKey(s.name))));
  const marked = (spells: Picks, names: ReadonlySet<string>) => spells.map((s) => (s.level > 0 ? { ...s, prepared: names.has(spellKey(s.name)) } : s));
  const prepare = (s: OpenSpell<SpellSummary>) => {
    const names = new Set(ready);
    if (!names.delete(spellKey(s.name))) names.add(spellKey(s.name));
    write(marked(state.spells, names));
  };
  const idea = task.open ? suggestSpells(cls, taught) : null;
  const suggest = idea && (idea.add.length || idea.prepare.length) ? () => {
    const all = [...state.spells, ...idea.add.flatMap((s) => (s.spell ? [pick(s.spell as SpellSummary)] : []))];
    write(book ? marked(all, new Set([...ready, ...idea.prepare])) : all, true);
  } : undefined;
  const undo = last && last.after === state.spells ? () => { set({ spells: last.before }); setLast(null); } : undefined;
  const name = cls.name.toLowerCase();

  return (
    <ClassSpellList cls={cls} others={others} campaignId={campaignId} sheet={sheet} chosen={task.cantrips} onToggle={toggle} onPrepare={book ? prepare : undefined}
      taught={new Map(lessons.flatMap((l) => lessonSpells(l, state).map((s) => [spellKey(s.name), l.owner] as const)))}
      task={(
        <Task title={task.title} warnings={task.notes.map((n) => `${n.text} ${n.advice}`)} undo={last?.suggested ? undefined : undo}
          end={<>
            {task.counters.map((c) => <TaskCount key={c.word} {...c} />)}
            <SuggestButton label={`Suggest for ${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}`} onSuggest={suggest} onUndo={last?.suggested ? undo : undefined} />
          </>}>{task.text}</Task>
      )}
      first={lessons.filter((l) => l.pick).map((l) => <LessonCard key={l.key} lesson={l} state={state} set={set} campaignId={campaignId} />)}>
      <RowGroup title="Something else" as="div">
        <BlockRows>
          <Ruled><AddRow label="From the Spell Library" onClick={() => setBefore(state.spells)} /></Ruled>
          <Ruled><OwnSpell onAdd={(s) => { if (state.spells.some(is(s.name))) return false; add(s); return true; }} /></Ruled>
        </BlockRows>
      </RowGroup>
      {before && (
        <SpellPicker subtitle={pickerSubtitle(state.name, { class: state.cls?.name, level: state.cls?.level })} campaignId={campaignId} maxLevel={9}
          rowState={(s) => (state.spells.some(is(s.name)) ? { chosen: true } : taught.all.has(spellKey(s.name)) ? { disabled: true, action: 'Given' } : {})}
          toggles={{ onUnpick: (s) => write(without(s.name)) }} onPick={(s) => { add(pick(s)); return `Added ${s.name}.`; }}
          onClose={() => { set({ spells: before }); setBefore(null); }} onDone={() => setBefore(null)} />
      )}
    </ClassSpellList>
  );
}
