// Added for Mistwarden on 2026-12-08.
/** The abilities step's improvements and feats: one slot per Ability Score Improvement of the class up to the chosen level, the species' feats and extra feats. */

import { useOriginWords } from '@/hooks/useOriginWords';
import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { PickerDialog, pickerSubtitle } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { SHORT } from './originSteps';
import { CHOICE_RING, originSymbol } from '@/utils/optionIcons';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { Input, Select } from '@/components/ui/Input';
import IconButton from '@/components/ui/IconButton';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { BlockRows } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import { EditorField } from '@/components/campaign/EditorWindow';
import { AREA_BOX, FIELD_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { cn } from '@/utils/cn';
import { asiLevels, finalScores, type BuilderFeat, type BuilderState, type Improvement } from '@/utils/characterBuilder';
import type { Ability, ClassProgression } from '@/utils/levelUp';
import { aClass, noteWords, unmetNote } from '@/utils/spellTask';
import { pickedRow } from '@/utils/onePerName';
import VersionSelect, { SourceLine } from './VersionSelect';
import type { FeatRow, SpeciesNumbers } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { featStanding } from '@/utils/featPrerequisite';
import RaiseTiles from '../RaiseTiles';
import { Warnings } from '../StepTask';
import { AddRow, PROSE, Ruled } from './lists';

// Where the sketch's words would take a second line (a phone, two columns on an iPad), the last word goes.
const more = (word: string) => <span className="@max-[29rem]:hidden">{word}</span>;
const MODES: Array<[Improvement['mode'], ReactNode]> = [['one', <>+2 to one {more('score')}</>], ['two', <>+1 to two {more('scores')}</>], ['feat', <>A feat {more('instead')}</>]];
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const DONE_QUERY = { isLoading: false, isError: false, error: null };

/** What the picker's rows are read against: the sheet, the library's species names, and whether the sheet holds this row's own feat already (the builder's preview does). */
export interface FeatFacts { sheet?: FifthEditionCharacterData; species: readonly string[]; holdsChoice?: boolean }

/** The feat as the campaign lists it: prerequisite, a fixed ability bonus, text. */
function FeatText({ row }: { row: FeatRow }) {
  const bonus = row.data.abilityBonus?.from.length === 1 ? row.data.abilityBonus : undefined;
  return (
    <>
      {row.data.prerequisite && <p><b className="text-ink">Prerequisite:</b> {row.data.prerequisite}</p>}
      {bonus && <p><b className="text-ink">+{bonus.value} {capital(bonus.from[0])}</b></p>}
      {row.description && <div className="prose-notes text-[0.875rem]" style={{ color: 'rgb(var(--rgb-ink-muted))' }}><Markdown terms>{row.description}</Markdown></div>}
    </>
  );
}
const hasFeatText = (row: FeatRow) => !!(row.data.prerequisite || (row.data.abilityBonus?.from.length === 1) || row.description);

/** The campaign's feats in a dialog (search, a description under each row), or one of the player's own, and beside it the ability where the feat raises one of several; `className` places both in the row. */
export function FeatSelect({ feat, feats, onChange, className, facts, subtitle }: { subtitle?: string[]; feat: BuilderFeat | null; feats: FeatRow[]; onChange: (f: BuilderFeat | null) => void; className?: string; facts?: FeatFacts }) {
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const bonus = pickedRow(feats, feat?.id ? feat : null)?.data.abilityBonus;
  const BTN = cn(FIELD_BOX, 'hover:bg-fill');
  const shown = [...feats].sort((a, b) => a.name.localeCompare(b.name)).filter((f) => f.name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className={cn(className, 'flex gap-2 max-sm:flex-col')}>
      <div className="flex min-w-0 gap-2 sm:flex-1">
        <button type="button" onClick={() => setPicking(true)} className={cn(BTN, 'min-w-0 flex-1 truncate text-left')}>
          {feat ? feat.name || 'Feat of your own' : 'Choose a feat'}
        </button>
        <button type="button" onClick={() => { if (!feat || feat.id) onChange({ name: '' }); }} className={BTN}>Own feat</button>
        {feat && <button type="button" aria-label="Clear feat" onClick={() => onChange(null)} className={cn(BTN, 'w-11 px-0')}><X className="mx-auto size-4" aria-hidden="true" /></button>}
      </div>
      {feat && bonus && bonus.from.length > 1 && (
        <Select aria-label="Ability the feat raises" value={feat.ability ?? ''} onChange={(e) => onChange({ ...feat, ability: (e.target.value || undefined) as Ability | undefined })} className={cn(SELECT_BOX, 'sm:flex-1')}
          optionIcon={(v) => v && <AbilityIcon ability={v as Ability} size={14} />}>
          <option value="">+{bonus.value} to an ability</option>
          {bonus.from.map((a) => <option key={a} value={a}>+{bonus.value} {SHORT[a]}</option>)}
        </Select>
      )}
      {picking && (
        <PickerDialog title="Choose a feat" subtitle={subtitle} icon={<SymbolGlyph src={originSymbol('feat', { name: '' }).src} />} what="feats" search={search} onSearch={setSearch} filters={null} query={DONE_QUERY} total={feats.length}
          rows={shown.map((f) => {
            const s = facts?.sheet && featStanding(f, facts.sheet, facts.species, facts.holdsChoice ? feat?.name : undefined);
            return {
              id: f.id, name: f.name, group: 'Feats', disabled: s?.blocked,
              symbol: { src: originSymbol('feat', f).src, ring: CHOICE_RING },
              parts: [f.data.prerequisite, s?.unmet && <span className="text-warning-ink">Not met</span>, s?.taken && (s.blocked ? 'Taken already' : 'Taken, can be taken again')].filter(Boolean),
              details: hasFeatText(f) ? <div className="flex flex-col gap-1 text-[0.875rem] leading-5 text-ink-muted"><FeatText row={f} /></div> : undefined,
            };
          })}
          onPick={(id) => { const f = feats.find((x) => x.id === id)!; onChange({ id, name: f.name, source: f.source }); setPicking(false); return ''; }}
          onClose={() => setPicking(false)} />
      )}
    </div>
  );
}

/** A row's second line: the library feat's prerequisite, fixed bonus and text, or the fields of the player's own. */
export function FeatDetails({ feat, feats, onChange, facts }: { feat: BuilderFeat | null; feats: FeatRow[]; onChange: (f: BuilderFeat) => void; facts?: FeatFacts }) {
  if (feat && !feat.id) {
    return (
      <>
        <Input aria-label="Feat name" placeholder="Feat name" maxLength={120} value={feat.name} onChange={(e) => onChange({ ...feat, name: e.target.value })} className={FIELD_BOX} />
        <textarea aria-label="What it does (optional)" placeholder="What it does (optional)" rows={2} maxLength={5000} value={feat.description ?? ''} onChange={(e) => onChange({ ...feat, description: e.target.value })} className={AREA_BOX} />
      </>
    );
  }
  const row = pickedRow(feats, feat?.id ? feat : null);
  const entry = row && feats.find((f) => f.id === row.id || f.versions?.some((v) => v.id === row.id));
  if (!row || (!hasFeatText(row) && !entry?.versions)) return null;
  const unmet = !!facts?.sheet && featStanding(row, facts.sheet, facts.species, row.name).unmet;
  return (
    <div data-feat-text="" className="flex flex-col gap-1 text-[0.875rem] leading-5 text-ink-muted [&>:not(:first-child)]:max-w-[75ch]">
      <div className="mb-3 empty:hidden"><VersionSelect id={`feat-version-${entry?.id}`} entry={entry} value={row.id} onChange={(v) => onChange({ id: v.id, name: v.name, source: v.source })} /></div>
      <FeatText row={row} />
      <div role="status"><Warnings of={unmet ? [noteWords(unmetNote(row.name, [row.data.prerequisite!.trim().replace(/\.$/, '')]))] : []} className="my-2" /></div>
      <div className="mt-0.5"><SourceLine sources={[row.source]} /></div>
    </div>
  );
}

export function ImprovementsCard({ state, set, numbers, prog, feats, facts, featsAllowed = true, freeFeat = false, children, only }: {
  /** The list's last rows: bonuses from something else. */
  children?: ReactNode;
  state: BuilderState; set: (patch: Partial<BuilderState>) => void; numbers: SpeciesNumbers; prog: ClassProgression | undefined; feats: FeatRow[];
  facts?: FeatFacts;
  /** The campaign's Feats rule: off, an improvement is scores only and no extra feat is offered. A species feat stays: it is the species'. */
  featsAllowed?: boolean;
  /** The campaign's free feat at level 1 (tableRules.ts freeFeatAtLevel1): the first extra feat is offered from the start and has no remove button. Only with Feats on. */
  freeFeat?: boolean;
  /** A finished character's change: only the choices it asks for, without the extra feats. */
  only?: { levels: readonly number[]; speciesFeats: boolean };
}) {
  const words = useOriginWords();
  const free = freeFeat && featsAllowed;
  useEffect(() => { if (free && state.extraFeats.length === 0) set({ extraFeats: [null] }); }, [free, state.extraFeats.length, set]);
  const modes = featsAllowed ? MODES : MODES.filter(([m]) => m !== 'feat');
  const levels = only?.levels ?? asiLevels(prog, state.cls?.level ?? 0);
  const setExtra = (i: number, f: BuilderFeat | null) => set({ extraFeats: state.extraFeats.map((x, j) => (j === i ? f : x)) });

  const setSpecies = (i: number, f: BuilderFeat | null) => { const next = [...state.speciesFeats]; next[i] = f; set({ speciesFeats: next }); };

  const subtitle = pickerSubtitle(state.name, { class: state.cls?.name, level: state.cls?.level });
  /** A feat's picker and what the chosen one says, under one label. */
  const featField = (label: string, feat: BuilderFeat | null, onChange: (f: BuilderFeat | null) => void) => (
    <>
      <EditorField label={label}><FeatSelect subtitle={subtitle} facts={facts} feat={feat} feats={feats} onChange={onChange} /></EditorField>
      <FeatDetails feat={feat} feats={feats} onChange={onChange} facts={facts} />
    </>
  );

  const slot = (level: number) => {
    const stored: Improvement = state.improvements[level] ?? { mode: 'one', abilities: [], feat: null };
    // A feat chosen before the campaign turned Feats off reads as +2 to one, to choose again.
    const chosen: Improvement = stored.mode === 'feat' && !featsAllowed ? { mode: 'one', abilities: [], feat: null } : stored;
    const change = (patch: Partial<Improvement>) => set({ improvements: { ...state.improvements, [level]: { ...chosen, ...patch } } });
    // The scores without this slot: one at 20 takes no more.
    const { [level]: _own, ...others } = state.improvements;
    const scores = finalScores({ ...state, improvements: others }, numbers, prog, feats);
    const places = chosen.mode === 'one' ? 1 : 2;
    const picked = chosen.abilities.filter((a): a is Ability => !!a).slice(0, places);
    return (
      <div key={level} role="group" aria-label={`Level ${level}`} className="flex flex-col gap-6">
        {/* One slot needs no caption of its own: the group head names the class and its level. */}
        <ChoiceSegments label={`Level ${level}`} className="@container" hideLabel={levels.length === 1} wraps options={modes} value={chosen.mode} onChange={(mode) => change({ mode })} />
        {chosen.mode === 'feat' ? featField('Feat', chosen.feat, (feat) => change({ feat }))
          : <RaiseTiles scores={scores} picked={picked} places={places} label={`Level ${level}`} onPick={(abilities) => change({ abilities })} />}
      </div>
    );
  };

  const speciesFeats = only && !only.speciesFeats ? 0 : numbers.featChoices ?? 0;
  const count = speciesFeats + levels.length + (only ? 0 : state.extraFeats.length);
  const all = asiLevels(prog, 20);
  const next = all.find((l) => l > (state.cls?.level ?? 0));
  const listed = all.length > 1 ? `levels ${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : `level ${all[0]}`;
  const note = !state.cls ? 'Choose a class first, it says when you raise abilities.'
    : all.length ? `${capital(aClass(state.cls.name))} raises abilities${featsAllowed ? ' or takes a feat' : ''} at ${listed}.${next ? ` Your next one is at level ${next}.` : ''}`
      : `${state.cls.name} lists no ability score improvements here. Use the rows below.`;

  return (
    <RowGroup title="Improvements and feats" count={only && state.cls ? `${state.cls.name} ${state.cls.level}` : undefined}>
      {!only && <p className={cn(PROSE, 'max-w-none')}>{note}</p>}
      {!only && !numbers.featChoices && numbers.traits.some((t) => /(^|: )feat$/i.test(t)) && <p className={cn(PROSE, 'mt-4')}>Your {words.one} gives a feat: add it as an extra feat.</p>}
      {/* Without a note the one slot's segments stand right under the head. */}
      {count > 0 && <div data-box={!speciesFeats && levels.length === 1 ? '' : undefined} className="flex flex-col gap-6 [&:not(:first-child,.group-head+*)]:mt-6">
        {Array.from({ length: speciesFeats }, (_, i) => (
          <div key={`s${i}`} role="group" aria-label={`${words.One} feat ${i + 1}`} className="flex flex-col gap-3">
            {featField(`${words.One} feat`, state.speciesFeats[i] ?? null, (f) => setSpecies(i, f))}
          </div>
        ))}
        {levels.map(slot)}
        {!only && state.extraFeats.map((feat, i) => (
          <div key={i} role="group" aria-label={free && i === 0 ? 'Level 1 feat' : `Extra feat ${i + 1}`} className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-3">{featField(free && i === 0 ? 'Level 1 feat' : 'Extra feat', feat, (f) => setExtra(i, f))}</div>
            {!(free && i === 0) && (
              <IconButton ghost size="hit" icon={X} className="mt-8" label={`Remove extra feat ${feat?.name ?? ''}`.trim()} onClick={() => set({ extraFeats: state.extraFeats.filter((_, j) => j !== i) })} />
            )}
          </div>
        ))}
      </div>}
      {/* The list's rows under a hairline: 12 from a feat's words, 16 from a box. */}
      {!only && (featsAllowed || children) && (
        <div className={cn(count > 0 ? 'mt-4 border-t border-hairline [:has(>:last-child_[data-feat-text]:last-child)+&]:mt-3' : 'mt-6')}>
          <BlockRows>
            {featsAllowed && <Ruled><AddRow label="Extra feat, if your DM allows it" onClick={() => set({ extraFeats: [...state.extraFeats, null] })} /></Ruled>}
            {children}
          </BlockRows>
        </div>
      )}
    </RowGroup>
  );
}
