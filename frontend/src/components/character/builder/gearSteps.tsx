// Added for Mistwarden on 2026-12-06.
/** The builder's last three steps: equipment, spells, name and picture. */

import { Fragment, useState } from 'react';
import { Library, Upload } from 'lucide-react';
import { Input, Select, Textarea } from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { cn } from '@/utils/cn';
import { levelInWords } from '@/utils/spells';
import { offerLine, spellSlotsFor, type ClassProgression } from '@/utils/levelUp';
import { lessonSpells, spellsByLevel, type BuilderState, type Lesson } from '@/utils/characterBuilder';
import { armorOf } from '@/utils/rules/fifthEdition';
import { libraryRowData } from '@/utils/libraryRows';
import type { BackgroundRow } from '@/types/characterOptions';
import { ItemPicker, pickerSubtitle, SpellPicker } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { SpellStep, type SpellDraft } from '@/components/character-sheets/fifth-edition/components/ChoicePicker';
import ListChoice from '@/components/character-sheets/fifth-edition/components/ListChoice';
import { RowGroup } from '@/components/ui/Row';
import { CARD, CARD_TITLE, DotList, Sep } from './ui';
import { Aside } from './originSteps';
import BackstoryHelp from '@/components/ai/BackstoryHelp';
import { AddedItem, EntryList, ItemEntry, SpellEntry } from './libraryEntries';

interface StepProps {
  state: BuilderState;
  set: (patch: Partial<BuilderState>) => void;
  /** null: the instance's library, no campaign. */
  campaignId: string | null;
}

/** A name and an "Add" button, for an entry of the player's own. */
function OwnEntry({ label, onAdd, extra }: { label: string; onAdd: (name: string) => void; extra?: React.ReactNode }) {
  const [name, setName] = useState('');
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onAdd(name.trim()); setName(''); } }}>
      <Input aria-label={label} placeholder={label} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className="h-11 min-w-40 flex-1 rounded-[10px]" />
      {extra}
      <Button type="submit" disabled={!name.trim()} className={cn('h-11 rounded-[10px]', !!extra && 'w-full justify-center')}>Add</Button>
    </form>
  );
}

export function EquipmentStep({ state, set, campaignId, prog, className, background, showWeight = true }: StepProps & { prog: ClassProgression | undefined; className: string; background: BackgroundRow | undefined; /** The campaign tracks encumbrance (p12). */ showWeight?: boolean }) {
  /** The items as the library picker opened over them, which its Cancel gives back; null while it is closed. */
  const [before, setBefore] = useState<BuilderState['items'] | null>(null);
  const lines = prog?.startingEquipment ?? [];
  const gold = state.gold ?? background?.data.gold ?? 0;
  return (
    <div className="flex flex-1 flex-col gap-3 lg:min-h-0 lg:flex-row lg:gap-4">
      <section className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        <div className={cn(CARD, 'flex flex-col gap-2 p-4')}>
          <div className={CARD_TITLE}>Starting equipment{className && <><Sep />{className}</>}</div>
          {lines.length === 0 && <p className="text-[13px] text-ink-muted">{className ? `${className} lists no starting equipment here. Add what you carry on the right.` : 'Choose a class for its starting equipment, or add items on the right.'}</p>}
          {lines.map((options, i) => {
            const chosen = Math.min(state.equipmentChoices[i] ?? 0, options.length - 1);
            if (options.length === 1) return null;
            return (
              <div key={i} role="radiogroup" aria-label={`Starting equipment, line ${i + 1}`} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
                {options.map((o, j) => (
                  <button key={j} type="button" role="radio" aria-checked={j === chosen}
                    onClick={() => { const next = [...state.equipmentChoices]; next[i] = j; set({ equipmentChoices: next }); }}
                    className={cn('min-h-11 rounded-[10px] border-2 px-2.5 py-1.5 text-left text-[0.875rem] leading-[1.3] focus-visible:outline-2 focus-visible:outline-brand',
                      j === chosen ? 'border-info-ink/60 bg-info-ink/13 text-ink' : 'border-ink/12 text-ink-muted hover:bg-ink/5')}>
                    {o}
                  </button>
                ))}
              </div>
            );
          })}
          {lines.some((options) => options.length === 1) && (
            <EntryList campaignId={campaignId}>
              {lines.filter((options) => options.length === 1).map(([item], i) => <ItemEntry key={i} campaignId={campaignId} name={item} origin="class" showWeight={showWeight} />)}
            </EntryList>
          )}
        </div>
        {background && background.data.equipment.length > 0 && (
          <div className={cn(CARD, 'flex flex-col gap-2 p-4')}>
            <div className={CARD_TITLE}>From the background<Sep />{background.name}</div>
            <EntryList campaignId={campaignId}>
              {background.data.equipment.map((e, i) => <ItemEntry key={i} campaignId={campaignId} name={e} origin="background" showWeight={showWeight} />)}
            </EntryList>
          </div>
        )}
      </section>
      <Aside label="More equipment">
        <div className={CARD_TITLE}>More equipment</div>
        {state.items.length === 0 && <p className="text-[13px] text-ink-muted">Nothing added yet.</p>}
        {state.items.length > 0 && (
          // Never shrunk by the aside's column: the aside scrolls instead.
          <div className="shrink-0">
            <EntryList campaignId={campaignId}>
              {state.items.map((item, i) => (
                <AddedItem key={i} campaignId={campaignId} item={item} showWeight={showWeight}
                  onQuantity={(quantity) => set({ items: state.items.map((x, j) => (j === i ? { ...x, quantity } : x)) })}
                  onRemove={() => set({ items: state.items.filter((_, j) => j !== i) })} />
              ))}
            </EntryList>
          </div>
        )}
        <Button type="button" variant="secondary" icon={Library} onClick={() => setBefore(state.items)} className="h-11 shrink-0 justify-center rounded-[10px]">Add from the Item Library</Button>
        <OwnEntry label="Item of your own" onAdd={(name) => set({ items: [...state.items, { name, quantity: 1 }] })} />
        <label className="flex flex-col gap-1.5 border-t-2 border-brand/50 pt-2 text-xs font-bold tracking-[.04em] text-brand-ink uppercase">Gold pieces
          <Input type="number" min={0} max={100000} value={gold} onChange={(e) => set({ gold: Math.max(0, Number(e.target.value) || 0) })} className="h-11 rounded-[10px] text-base font-normal normal-case tracking-normal" />
        </label>
      </Aside>
      {before && (
        <ItemPicker subtitle={pickerSubtitle(state.name, { class: state.cls?.name, level: state.cls?.level })} campaignId={campaignId} onClose={() => { set({ items: before }); setBefore(null); }} onDone={() => setBefore(null)} onPick={(row) => {
          const armor = armorOf(row);
          set({ items: [...state.items, { name: row.name, quantity: 1, libraryItemId: row.id, ...libraryRowData(row), ...(armor && { armor }) }] });
          return `Added ${row.name}.`;
        }} />
      )}
    </div>
  );
}

/** What the species or a feat teaches: the spells picked for it, in the picker a choice's option has on the sheet. */
function LessonCard({ lesson, state, set, campaignId }: StepProps & { lesson: Lesson }) {
  const [draft, setDraft] = useState<SpellDraft | null>(null);
  /** The spells picked in the open picker, by lower-cased name. */
  const [found] = useState(() => new Map<string, BuilderState['spells'][number]>());
  const mine = state.lessons?.[lesson.key];
  const spells = mine?.spells ?? [];
  const pick = lesson.pick!;
  const done = spells.length >= pick.count;
  const write = (next: { list?: string; spells: BuilderState['spells'] }) => set({ lessons: { ...state.lessons, [lesson.key]: next } });
  return (
    <div className={cn(CARD, 'flex flex-col gap-2 p-4')}>
      <div className={CARD_TITLE}>{lesson.feature}</div>
      <p className={cn('text-[13px] text-ink-muted', spells.length > 0 && '[text-box:trim-end_cap_alphabetic]')}>{offerLine(lesson.owner, pick)}.</p>
      {pick.lists && <ListChoice label={`${lesson.feature}: spell list`} value={pick.list!} options={pick.lists} onChange={(list) => write({ list, spells: [] })} />}
      {spells.length > 0 && (
        <ul className="mt-1">
          {spells.map((s) => <SpellEntry key={s.name} campaignId={campaignId} spell={s} onRemove={() => write({ ...mine, spells: spells.filter((x) => x !== s) })} />)}
        </ul>
      )}
      <Button type="button" variant="secondary" icon={Library} onClick={() => setDraft({ out: new Set(), in: new Map() })} className="h-11 justify-center rounded-[10px]">{done ? 'Change' : 'Choose'} {pick.level === 0 ? (pick.count === 1 ? (done ? 'cantrip' : 'a cantrip') : 'cantrips') : 'spells'}</Button>
      {draft && (
        <SpellStep subtitle={pickerSubtitle(state.name, { class: state.cls?.name, level: state.cls?.level })} choice={{ feature: lesson.feature, className: pick.list }} option={lesson.feature} name={lesson.feature} learn={pick} saved={spells.map((s) => s.name)} draft={draft} onDraft={setDraft} campaignId={campaignId}
          onSpell={(s) => found.set(s.name.trim().toLowerCase(), { name: s.name, level: s.level, ritual: s.ritual, concentration: s.concentration, librarySpellId: s.id })}
          onClose={() => setDraft(null)}
          onDone={() => {
            write({ ...mine, spells: [...spells.filter((s) => !draft.out.has(s.name.trim().toLowerCase())), ...[...draft.in.keys()].flatMap((n) => found.get(n) ?? [])] });
            setDraft(null);
          }} />
      )}
    </div>
  );
}

export function SpellsStep({ state, set, campaignId, prog, className, edition, lessons = [] }: StepProps & { prog: ClassProgression | undefined; className: string; edition?: string; lessons?: Lesson[] }) {
  /** The spells as the library picker opened over them, which its Cancel gives back; null while it is closed. */
  const [before, setBefore] = useState<BuilderState['spells'] | null>(null);
  const [level, setLevel] = useState(0);
  const [description, setDescription] = useState('');
  const classLevel = state.cls?.level ?? 1;
  const pools = prog && state.cls ? spellSlotsFor([{ name: state.cls.name, level: classLevel }], () => prog, edition) : null;
  const highest = Math.max(pools?.slots.reduce((top, n, i) => (n > 0 ? i + 1 : top), 0) ?? 0, pools?.pact?.level ?? 0);
  const row = prog?.levels[classLevel - 1];
  const caster = !!prog && prog.casterKind !== 'none' && (highest > 0 || !!row?.cantripsKnown);
  const add = (s: BuilderState['spells'][number]) => {
    if (state.spells.some((x) => x.name.toLowerCase() === s.name.toLowerCase())) return { refused: `${s.name} is chosen already.` };
    set({ spells: [...state.spells, s] });
    return `Added ${s.name}.`;
  };
  return (
    <div className="flex flex-1 flex-col gap-3 lg:min-h-0 lg:flex-row lg:gap-4">
      <section className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        <div className={cn(CARD, 'flex flex-col gap-2 p-4')}>
          <div className={CARD_TITLE}>Spells{className && <><Sep />{className} {classLevel}</>}</div>
          {!caster && <p className="text-[13px] text-ink-muted">{className ? `Not needed: ${className} casts no spells at level ${classLevel}. Spells from elsewhere can still be added.` : 'No class chosen. Spells can still be added.'}</p>}
          {caster && (
            <p className="text-[13px] text-ink-muted">
              {[row?.cantripsKnown ? `${row.cantripsKnown} cantrips known` : '', row?.spellsKnown ? `${row.spellsKnown} spells known` : '', highest ? `slots up to ${levelInWords(highest)}` : ''].filter(Boolean)
                .map((part, i) => <Fragment key={part}>{i > 0 && <Sep />}{part}</Fragment>)}
            </p>
          )}
          {state.spells.length === 0 && !lessons.some((l) => lessonSpells(l, state).length > 0) && <p className="text-[13px] text-ink-muted">None chosen yet.</p>}
          {lessons.flatMap((l) => lessonSpells(l, state)
            .filter((t) => state.spells.some((s) => s.name.trim().toLowerCase() === t.name.trim().toLowerCase()))
            .map((t) => <p key={`${l.key}:${t.name}`} className="text-[13px] text-warning-ink">{l.feature} teaches {t.name} already. It counts there, so choose another for the class.</p>))}
          {spellsByLevel(state.spells).map((group) => (
            <RowGroup key={group.level} title={group.level === 0 ? 'Cantrips' : levelInWords(group.level)} count={group.spells.length}>
              <ul>
                {group.spells.map((s) => (
                  <SpellEntry key={s.name} campaignId={campaignId} spell={s} onRemove={() => set({ spells: state.spells.filter((x) => x !== s) })} />
                ))}
              </ul>
            </RowGroup>
          ))}
        </div>
        {lessons.filter((l) => l.pick).map((l) => <LessonCard key={l.key} lesson={l} state={state} set={set} campaignId={campaignId} />)}
      </section>
      <Aside label="Add spells">
        <div className={CARD_TITLE}>Add spells</div>
        <Button type="button" variant="secondary" icon={Library} onClick={() => setBefore(state.spells)} className="h-11 justify-center rounded-[10px]">From the Spell Library</Button>
        <OwnEntry label="Spell of your own" onAdd={(name) => { if (typeof add({ name, level, ...(description.trim() ? { description: description.trim() } : {}) }) === 'string') setDescription(''); }}
          extra={(<>
            <Select aria-label="Spell level" value={level} onChange={(e) => setLevel(Number(e.target.value))} className="min-h-11! w-28! rounded-[10px]">
              {Array.from({ length: 10 }, (_, l) => <option key={l} value={l}>{l === 0 ? 'Cantrip' : `Level ${l}`}</option>)}
            </Select>
            <Textarea aria-label="Description (optional)" placeholder="Description (optional)" rows={3} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} className="rounded-[10px]" />
          </>)} />
      </Aside>
      {before && (
        <SpellPicker subtitle={pickerSubtitle(state.name, { class: state.cls?.name, level: state.cls?.level })} campaignId={campaignId} maxLevel={Math.max(highest, 0)} onClose={() => { set({ spells: before }); setBefore(null); }} onDone={() => setBefore(null)}
          onPick={(s) => add({ name: s.name, level: s.level, ritual: s.ritual, concentration: s.concentration, librarySpellId: s.id })} />
      )}
    </div>
  );
}

const PERSONALITY = [['traits', 'Personality traits'], ['ideals', 'Ideals'], ['bonds', 'Bonds'], ['flaws', 'Flaws']] as const;
const APPEARANCE = [['age', 'Age'], ['height', 'Height'], ['weight', 'Weight'], ['eyes', 'Eyes'], ['skin', 'Skin'], ['hair', 'Hair']] as const;
const FIELD = 'flex flex-col gap-1.5 text-[13px] text-ink-muted';
const AREA = 'min-h-[88px] rounded-[10px] text-base';

const ALIGNMENTS = ['Lawful good', 'Neutral good', 'Chaotic good', 'Lawful neutral', 'Neutral', 'Chaotic neutral', 'Lawful evil', 'Neutral evil', 'Chaotic evil'];

export function DetailsStep({ state, set, campaignId, picture, onPicture, summary }: StepProps & {
  picture: string | null; onPicture: (file: File | null) => void; summary: Array<{ key: string; origin: 'species' | 'class' | 'background' | 'extra'; children: React.ReactNode }>;
}) {
  return (
    <div className="flex flex-1 flex-col gap-3 lg:min-h-0 lg:flex-row lg:gap-4">
      <section className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        <div className={cn(CARD, 'grid grid-cols-1 gap-4 p-4 sm:grid-cols-[120px_minmax(0,1fr)]')}>
          <div className="flex flex-col items-center gap-2">
            <span className="grid size-[120px] place-items-center overflow-hidden rounded-full border-2 border-ink/12 bg-canvas">
              {picture ? <img src={picture} alt="" className="size-full object-cover" /> : <Upload className="size-6 text-ink-muted" aria-hidden="true" />}
            </span>
            <label className="flex h-11 w-full cursor-pointer items-center justify-center rounded-[10px] border border-ink/12 text-sm text-ink hover:bg-ink/5 focus-within:outline-2 focus-within:outline-brand">
              {picture ? 'Change picture' : 'Add picture'}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => onPicture(e.target.files?.[0] ?? null)} />
            </label>
            {picture && <button type="button" onClick={() => onPicture(null)} className="h-11 text-sm text-ink-muted underline">Remove picture</button>}
          </div>
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-[13px] text-ink-muted">Name
              <Input value={state.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} placeholder="Your character's name" className="h-11 rounded-[10px] text-base" />
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] text-ink-muted">Alignment
              <Select value={state.alignment ?? ''} onChange={(e) => set({ alignment: e.target.value || undefined })} className="min-h-11! rounded-[10px]">
                <option value="">Not set</option>
                {ALIGNMENTS.map((a) => <option key={a} value={a}>{a}</option>)}
              </Select>
            </label>
          </div>
        </div>
        <div className={cn(CARD, 'flex flex-col gap-3 p-4')}>
          <div className={CARD_TITLE}>Personality</div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {PERSONALITY.map(([key, label]) => (
              <label key={key} className={FIELD}>{label}
                <Textarea rows={3} maxLength={2000} value={state.personality?.[key] ?? ''} onChange={(e) => set({ personality: { ...state.personality, [key]: e.target.value } })} className={AREA} />
              </label>
            ))}
          </div>
        </div>
        <div className={cn(CARD, 'flex flex-col gap-3 p-4')}>
          <div className={CARD_TITLE}>Backstory and appearance</div>
          <div className={FIELD}>
            <BackstoryHelp
              campaignId={campaignId}
              fieldId="builder-backstory"
              facts={{ name: state.name, species: state.species?.subspecies || state.species?.name || '', className: state.cls?.name ?? '', background: state.background?.name ?? '', alignment: state.alignment ?? '' }}
              onUse={(text) => set({ backstory: text })}
            />
            <Textarea id="builder-backstory" rows={4} maxLength={10000} value={state.backstory ?? ''} onChange={(e) => set({ backstory: e.target.value })} className={AREA} />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {APPEARANCE.map(([key, label]) => (
              <label key={key} className={FIELD}>{label}
                <Input maxLength={60} value={state.appearance?.[key] ?? ''} onChange={(e) => set({ appearance: { ...state.appearance, [key]: e.target.value } })} className="h-11 rounded-[10px] text-base" />
              </label>
            ))}
          </div>
        </div>
      </section>
      <Aside label="Summary">
        <div className={CARD_TITLE}>What the sheet gets</div>
        {summary.length ? <DotList items={summary} /> : <p className="text-[13px] text-ink-muted">Nothing chosen yet: a blank sheet with this name.</p>}
        <p className="text-[13px] text-ink-muted">Everything stays editable on the sheet afterwards.</p>
      </Aside>
    </div>
  );
}

