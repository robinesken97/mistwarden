// Added for Mistwarden on 2026-12-08.
/** The abilities step's improvements and feats: one slot per Ability Score Improvement of the class up to the chosen level, the species' feats and extra feats. */

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { PickerDialog, pickerSubtitle } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import { CHOICE_RING, originSymbol } from '@/utils/optionIcons';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { cn } from '@/utils/cn';
import { ABILITIES, asiLevels, finalScores, type BuilderFeat, type BuilderState, type Improvement } from '@/utils/characterBuilder';
import type { Ability, ClassProgression } from '@/utils/levelUp';
import type { FeatRow, SpeciesNumbers } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { featStanding } from '@/utils/featPrerequisite';
import { AddButton, CARD, CARD_TITLE, RemoveButton, Segmented, Sep } from './ui';

const MODES: Array<{ value: Improvement['mode']; label: string }> = [{ value: 'one', label: '+2 to one' }, { value: 'two', label: '+1 to two' }, { value: 'feat', label: 'Feat' }];
// A phone: a card per slot, stacked. Wider: rows of one list, label | controls | remove; from 1024 px the controls are two columns, the same in every row.
const ROW = 'grid grid-cols-[minmax(0,1fr)_44px] gap-x-3 gap-y-2 border-l-[3px] p-3 max-sm:rounded-[10px] max-sm:border max-sm:border-l-[3px] max-sm:border-y-hairline max-sm:border-r-hairline sm:grid-cols-[96px_minmax(0,1fr)_44px] lg:grid-cols-[112px_340px_minmax(0,1fr)_44px]';
const LABEL = 'col-start-1 row-start-1 flex h-11 items-center text-[1rem] font-bold text-ink';
const COL_A = 'max-sm:col-span-2 sm:col-start-2 lg:col-start-2';
const COL_B = 'max-sm:col-span-2 sm:col-start-2 lg:col-start-3';
const COL_AB = 'max-sm:col-span-2 sm:col-start-2 lg:col-[2/4]';
// A feat row without the mode buttons: its ability select as wide as column B's second one.
const FEAT_AB = `${COL_AB} sm:row-start-1 lg:[&>select+select]:w-[calc(50%-180px)] lg:[&>select+select]:flex-none`;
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
  const bonus = feats.find((f) => f.id === feat?.id)?.data.abilityBonus;
  const BTN = 'h-11 rounded-[10px] border border-ink-muted/30 bg-surface-light px-3 text-sm text-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:text-base';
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
        <Select aria-label="Ability the feat raises" value={feat.ability ?? ''} onChange={(e) => onChange({ ...feat, ability: (e.target.value || undefined) as Ability | undefined })} className="min-h-11! min-w-0 sm:flex-1 rounded-[10px] border border-ink-muted/30 bg-surface-light text-sm">
          <option value="">+{bonus.value} to an ability</option>
          {bonus.from.map((a) => <option key={a} value={a}>+{bonus.value} {capital(a)}</option>)}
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
          onPick={(id) => { onChange({ id, name: feats.find((f) => f.id === id)!.name }); setPicking(false); return ''; }}
          onClose={() => setPicking(false)} />
      )}
    </div>
  );
}

/** A row's second line: the library feat's prerequisite, fixed bonus and text, or the fields of the player's own. */
export function FeatDetails({ feat, feats, onChange }: { feat: BuilderFeat | null; feats: FeatRow[]; onChange: (f: BuilderFeat) => void }) {
  if (feat && !feat.id) {
    return (
      <>
        <div className={COL_A}><Input aria-label="Feat name" placeholder="Feat name" maxLength={120} value={feat.name} onChange={(e) => onChange({ ...feat, name: e.target.value })} className="h-11 rounded-[10px]" /></div>
        <div className={COL_B}><Textarea aria-label="What it does (optional)" placeholder="What it does (optional)" rows={2} maxLength={5000} value={feat.description ?? ''} onChange={(e) => onChange({ ...feat, description: e.target.value })} className="block rounded-[10px]" /></div>
      </>
    );
  }
  const row = feats.find((f) => f.id === feat?.id);
  if (!row || !hasFeatText(row)) return null;
  return (
    <div className={cn(COL_AB, 'flex max-w-[75ch] flex-col gap-1 text-[0.875rem] leading-5 text-ink-muted [&>:last-child]:[text-box:trim-end_cap_text]')}>
      <FeatText row={row} />
    </div>
  );
}

export function ImprovementsCard({ state, set, numbers, prog, feats, facts, featsAllowed = true, freeFeat = false }: {
  state: BuilderState; set: (patch: Partial<BuilderState>) => void; numbers: SpeciesNumbers; prog: ClassProgression | undefined; feats: FeatRow[];
  facts?: FeatFacts;
  /** The campaign's Feats rule: off, an improvement is scores only and no extra feat is offered. A species feat stays: it is the species'. */
  featsAllowed?: boolean;
  /** The campaign's free feat at level 1 (tableRules.ts freeFeatAtLevel1): the first extra feat is offered from the start and has no remove button. Only with Feats on. */
  freeFeat?: boolean;
}) {
  const free = freeFeat && featsAllowed;
  useEffect(() => { if (free && state.extraFeats.length === 0) set({ extraFeats: [null] }); }, [free, state.extraFeats.length, set]);
  const modes = featsAllowed ? MODES : MODES.filter((m) => m.value !== 'feat');
  const levels = asiLevels(prog, state.cls?.level ?? 0);
  const first = asiLevels(prog, 20)[0];
  const setExtra = (i: number, f: BuilderFeat | null) => set({ extraFeats: state.extraFeats.map((x, j) => (j === i ? f : x)) });

  const setSpecies = (i: number, f: BuilderFeat | null) => { const next = [...state.speciesFeats]; next[i] = f; set({ speciesFeats: next }); };

  const slot = (level: number) => {
    const stored: Improvement = state.improvements[level] ?? { mode: 'one', abilities: [], feat: null };
    // A feat chosen before the campaign turned Feats off reads as +2 to one, to choose again.
    const chosen: Improvement = stored.mode === 'feat' && !featsAllowed ? { mode: 'one', abilities: [], feat: null } : stored;
    const change = (patch: Partial<Improvement>) => set({ improvements: { ...state.improvements, [level]: { ...chosen, ...patch } } });
    // The scores without this slot: one at 20 takes no more.
    const { [level]: _own, ...others } = state.improvements;
    const scores = finalScores({ ...state, improvements: others }, numbers, prog, feats);
    const abilitySelect = (i: 0 | 1, bonus: string, label: string) => (
      <Select aria-label={`Level ${level}: ${label}`} value={chosen.abilities[i] ?? ''} className="min-h-11! min-w-0 flex-1 rounded-[10px]"
        onChange={(e) => { const next: Improvement['abilities'] = chosen.mode === 'one' ? [] : [chosen.abilities[0] ?? '', chosen.abilities[1] ?? '']; next[i] = e.target.value as Ability | ''; change({ abilities: next }); }}>
        <option value="">{bonus} to…</option>
        {ABILITIES.filter((a) => chosen.mode === 'one' || a !== chosen.abilities[1 - i])
          .map((a) => <option key={a} value={a} disabled={scores[a] >= 20 && chosen.abilities[i] !== a}>{bonus} {capital(a)}</option>)}
      </Select>
    );
    return (
      <div key={level} role="group" aria-label={`Level ${level}`} className={cn(ROW, 'border-l-info-ink')}>
        <div className={LABEL}>Level {level}</div>
        {/* As tall as the fields beside it. */}
        <div className={cn(COL_A, 'sm:row-start-1')}>
          <Segmented label={`Level ${level} improvement`} options={modes} value={chosen.mode} onChange={(mode) => change({ mode })} className="p-0.5! [&>button]:h-[38px]" />
        </div>
        {chosen.mode === 'feat' ? (
          <>
            <FeatSelect subtitle={pickerSubtitle(state.name, { class: state.cls?.name, level: state.cls?.level })} facts={facts} feat={chosen.feat} feats={feats} onChange={(feat) => change({ feat })} className={cn(COL_B, 'lg:row-start-1')} />
            <FeatDetails feat={chosen.feat} feats={feats} onChange={(feat) => change({ feat })} />
          </>
        ) : (
          <div className={cn(COL_B, 'flex gap-2 lg:row-start-1')}>
            {chosen.mode === 'one' ? abilitySelect(0, '+2', '+2 to') : <>{abilitySelect(0, '+1', 'first +1 to')}{abilitySelect(1, '+1', 'second +1 to')}</>}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={cn(CARD, 'flex flex-col gap-2.5 p-4')}>
      <div className={CARD_TITLE}>Improvements and feats{state.cls && <><Sep />{state.cls.name} {state.cls.level}</>}</div>
      {levels.length === 0 && (
        <p className="text-[13px] text-ink-muted">
          {!state.cls ? 'Choose a class for its ability score improvements.'
            : first ? `${state.cls.name} gets its first ability score improvement at level ${first}.`
              : `${state.cls.name} lists no ability score improvements here. Use an extra feat or a bonus with a custom source.`}
        </p>
      )}
      {!numbers.featChoices && numbers.traits.some((t) => /(^|: )feat$/i.test(t)) && <p className="text-[13px] text-ink-muted">Your species gives a feat: add it as an extra feat.</p>}
      <div className="flex flex-col max-sm:gap-2.5 sm:divide-y sm:divide-hairline sm:overflow-hidden sm:rounded-[10px] sm:border sm:border-hairline">
        {Array.from({ length: numbers.featChoices ?? 0 }, (_, i) => {
          const feat = state.speciesFeats[i] ?? null;
          return (
            <div key={`s${i}`} role="group" aria-label={`Species feat ${i + 1}`} className={cn(ROW, 'border-l-success-ink')}>
              <div className={LABEL}>Species feat</div>
              <FeatSelect subtitle={pickerSubtitle(state.name, { class: state.cls?.name, level: state.cls?.level })} facts={facts} feat={feat} feats={feats} onChange={(f) => setSpecies(i, f)} className={FEAT_AB} />
              <FeatDetails feat={feat} feats={feats} onChange={(f) => setSpecies(i, f)} />
            </div>
          );
        })}
        {levels.map(slot)}
        {state.extraFeats.map((feat, i) => (
          <div key={i} role="group" aria-label={free && i === 0 ? 'Level 1 feat' : `Extra feat ${i + 1}`} className={cn(ROW, 'border-l-warning-ink')}>
            <div className={LABEL}>{free && i === 0 ? 'Level 1 feat' : 'Extra feat'}</div>
            {!(free && i === 0) && (
              <div className="col-start-2 row-start-1 sm:col-start-3 lg:col-start-4">
                <RemoveButton label={`Remove extra feat ${feat?.name ?? ''}`.trim()} onClick={() => set({ extraFeats: state.extraFeats.filter((_, j) => j !== i) })} />
              </div>
            )}
            <FeatSelect subtitle={pickerSubtitle(state.name, { class: state.cls?.name, level: state.cls?.level })} facts={facts} feat={feat} feats={feats} onChange={(f) => setExtra(i, f)} className={FEAT_AB} />
            <FeatDetails feat={feat} feats={feats} onChange={(f) => setExtra(i, f)} />
          </div>
        ))}
        {featsAllowed && <div className="flex">
          <AddButton onClick={() => set({ extraFeats: [...state.extraFeats, null] })} className="flex-1 sm:rounded-none! sm:border-0! sm:text-ink! focus-visible:-outline-offset-2">Extra feat</AddButton>
        </div>}
      </div>
    </div>
  );
}
