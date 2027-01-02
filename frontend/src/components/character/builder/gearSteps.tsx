// Added for Mistwarden on 2026-12-06.
/** The builder's last three steps: equipment, spells, name and picture (sketch nacht/skizzen/bauen). */

import { Fragment, useState, type ReactNode } from 'react';
import { ImageIcon, Weight } from 'lucide-react';
import { slotPart } from '@/components/ui/nameSymbol';
import { facts } from '@/components/common/rowParts';
import { CoinIcon } from '@/components/ui/Price';
import { Input, Select } from '@/components/ui/Input';
import { BlockRows, Hint } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { EditorField } from '@/components/campaign/EditorWindow';
import { AREA_BOX, FIELD_BOX, NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { ItemPicker, pickerSubtitle, SpellPicker } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { SpellStep, type SpellDraft } from '@/components/character-sheets/fifth-edition/components/ChoicePicker';
import ListChoice from '@/components/character-sheets/fifth-edition/components/ListChoice';
import BackstoryHelp from '@/components/ai/BackstoryHelp';
import { StepColumns } from '@/components/character/StepFrame';
import { useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { COMPACT_LAYOUT_QUERY } from '@/constants/layout';
import { cn } from '@/utils/cn';
import { classPickerIds, levelInWords } from '@/utils/spells';
import { itemSymbol } from '@/utils/libraryRowContent';
import { offerLine, outsideSchools, schoolRefusal, spellSlotsFor, type ClassProgression } from '@/utils/levelUp';
import { lessonSpells, rollWealth, spellbookSize, spellsByLevel, startingExtra, startingGold, takesWealth, weaponSlots, type BuilderState, type Lesson, type WeaponSlot } from '@/utils/characterBuilder';
import { picksFor } from '@/utils/startingGear';
import { armorOf, classPreparedMax } from '@/utils/rules/fifthEdition';
import { libraryRowData } from '@/utils/libraryRows';
import { ORDINAL } from '@/utils/featureUses';
import type { BackgroundRow } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { AddedItem, ItemEntry, itemLead, libraryItem, SpellEntry } from './libraryEntries';
import { AddRow, ChoiceList, ChoiceRow, OwnEntry, Ruled, PROSE } from './lists';
import { capitalWords } from '@/utils/capitalWords';

interface StepProps {
  state: BuilderState;
  set: (patch: Partial<BuilderState>) => void;
  /** null: the instance's library, no campaign. */
  campaignId: string | null;
}


/** A line of a list that is no row of something taken: an add row, ruled like the rows. */

/** Rows of which exactly one is taken: a starting-equipment line, equipment or wealth. */
function OneOf({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="radiogroup" aria-label={label}>
      <ChoiceList>{children}</ChoiceList>
    </div>
  );
}

/** A starting-equipment choice: the item's symbol, its words, the check. */
function Option({ campaignId, name, selected, onClick }: { campaignId: string | null; name: string; selected: boolean; onClick: () => void }) {
  const item = libraryItem(useCampaignItemsQuery(campaignId, true).data ?? [], name);
  return <ChoiceRow radio lead={itemLead(item, name)} title={name} selected={selected} onClick={onClick} />;
}

/** The picks of a line that names a kind: one select for each, of the library's weapons or the SRD's instruments. Nothing where there are none. */
function WeaponPicks({ campaignId, state, set, slots }: StepProps & { slots: WeaponSlot[] }) {
  const items = useCampaignItemsQuery(campaignId, true).data ?? [];
  const fields = slots.flatMap(({ key, n, kind }) => {
    const choices = picksFor(items, kind);
    if (!choices.length) return [];
    const name = kind.category === 'instrument' ? 'musical instrument' : `${kind.category}${kind.reach ? ` ${kind.reach}` : ''} weapon`;
    // The line picked above names the kind. The boxes stand under each other: half the column is too narrow for "Crossbow, heavy".
    const label = kind.count > 1 ? `${['First', 'Second'][n] ?? n + 1} weapon` : `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
    const id = `builder-weapon-${key.replace(/\W+/g, '-')}-${n}`;
    // By the library item's id, else by name: an instrument the library does not hold.
    const find = (value: string) => choices.find((c) => (c.item?.id ?? c.name) === value);
    const picked = state.weaponPicks?.[key]?.[n];
    const pick = (value: string) => {
      const choice = find(value);
      const row = choice?.item;
      const next = Array.from({ length: kind.count }, (_, i) => state.weaponPicks?.[key]?.[i] ?? null);
      next[n] = choice ? { name: choice.name, quantity: 1, ...(row && { libraryItemId: row.id, ...libraryRowData(row) }) } : null;
      set({ weaponPicks: { ...state.weaponPicks, [key]: next } });
    };
    return [(
      <EditorField key={`${key}-${n}`} label={label} htmlFor={id}>
        <Select id={id} aria-label={label} value={picked?.libraryItemId ?? picked?.name ?? ''} onChange={(e) => pick(e.target.value)} className={SELECT_BOX}
          optionIcon={(v, closed) => { const c = find(v); return c && <SymbolGlyph src={itemSymbol(c.item?.kind ?? 'gear', c.item ?? { name: c.name }).src} className={closed ? 'size-3.5' : 'size-4'} />; }}>
          <option value="">Choose</option>
          {choices.map((c) => <option key={c.name} value={c.item?.id ?? c.name}>{c.name}</option>)}
        </Select>
      </EditorField>
    )];
  });
  return fields.length ? <div className="field-row mt-4 grid gap-6">{fields}</div> : null;
}

/** A line of the class's starting equipment that offers several: which one, and the weapon where it names a kind. */
export function StartingLine({ state, set, campaignId, lines, line, note }: StepProps & { lines: readonly (readonly string[])[]; line: number; note?: string }) {
  const options = lines[line];
  const chosen = Math.min(state.equipmentChoices[line] ?? 0, options.length - 1);
  return (
    <RowGroup title="Choose one" as="div" note={note}>
      <OneOf label={`Starting equipment, line ${line + 1}`}>
        {options.map((o, j) => (
          <Option key={j} campaignId={campaignId} name={o} selected={j === chosen}
            onClick={() => { const next = [...state.equipmentChoices]; next[line] = j; set({ equipmentChoices: next }); }} />
        ))}
      </OneOf>
      <WeaponPicks campaignId={campaignId} state={state} set={set} slots={weaponSlots(lines, state.equipmentChoices).filter((s) => s.line === line)} />
    </RowGroup>
  );
}

export function EquipmentStep({ state, set, campaignId, prog, className, background, showWeight = true }: StepProps & { prog: ClassProgression | undefined; className: string; background: BackgroundRow | undefined; /** The campaign tracks encumbrance (p12). */ showWeight?: boolean }) {
  /** The items as the library picker opened over them, which its Cancel gives back; null while it is closed. */
  const [before, setBefore] = useState<BuilderState['items'] | null>(null);
  const wealth = prog?.startingWealth;
  const rolledInstead = takesWealth(state, prog);
  const lines = rolledInstead ? [] : prog?.startingEquipment ?? [];
  const extra = startingExtra(prog, state.cls?.level ?? 1);
  const fixed = lines.flatMap((options) => (options.length === 1 ? options : []));
  const gold = startingGold(state, prog, background) ?? 0;
  const slots = weaponSlots(lines, state.equipmentChoices);
  const picks = (line: number) => <WeaponPicks campaignId={campaignId} state={state} set={set} slots={slots.filter((s) => s.line === line)} />;
  const aside = (
    <>
      <RowGroup title="More equipment">
        <BlockRows>
          {state.items.map((item, i) => (
            <AddedItem key={i} campaignId={campaignId} item={item} showWeight={showWeight}
              onQuantity={(quantity) => set({ items: state.items.map((x, j) => (j === i ? { ...x, quantity } : x)) })}
              onRemove={() => set({ items: state.items.filter((_, j) => j !== i) })} />
          ))}
          <Ruled><AddRow label="Add from the Item Library" onClick={() => setBefore(state.items)} /></Ruled>
          <Ruled><OwnEntry label="Item of your own" submit="Add" keepOpen onOwn={(name) => set({ items: [...state.items, { name, quantity: 1 }] })} /></Ruled>
        </BlockRows>
      </RowGroup>
      <RowGroup title="Gold pieces" icon={<span className="grid place-items-center"><CoinIcon coin="gp" /></span>} as="div">
        {/* As wide as the largest value, 100000. */}
        <div className="flex justify-center"><Input aria-label="Gold pieces" type="number" min={0} max={100000} value={gold} onChange={(e) => set({ gold: Math.max(0, Number(e.target.value) || 0) })} className={cn(NUMBER_BOX, 'w-24!')} /></div>
      </RowGroup>
    </>
  );
  return (
    <StepColumns aside={aside}>
      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6 lg:[&>.row-group>.group-head]:[--sub-above:1rem]">
        <div>
          {wealth && (
            <RowGroup title="Choose one" as="div">
              <OneOf label="Starting equipment or wealth">
                <ChoiceRow radio lead={<span className="grid size-10 place-items-center"><CoinIcon coin="gp" /></span>} title={background?.data.equipment.length ? 'Class and background equipment' : 'Class equipment'} selected={!rolledInstead} onClick={() => set({ wealth: undefined })} />
                <ChoiceRow radio lead={<span className="grid size-10 place-items-center"><CoinIcon coin="gp" /></span>} title="Starting wealth instead"
                  line={`${wealth.dice}${wealth.times ? ` × ${wealth.times}` : ''} gp${rolledInstead ? `, rolled ${state.wealth}` : ''}`}
                  selected={rolledInstead} onClick={() => { if (!rolledInstead) set({ wealth: rollWealth(wealth) }); }} />
              </OneOf>
            </RowGroup>
          )}
          {!!extra?.items?.length && (
            <RowGroup title="From your level" as="div">
              <BlockRows>{extra.items.map((item, i) => <ItemEntry key={i} campaignId={campaignId} name={item} showWeight={showWeight} />)}</BlockRows>
            </RowGroup>
          )}
          {lines.length === 0 && !rolledInstead && <p className={PROSE}>{className ? `${className} lists no starting equipment here. Add what you carry under More equipment.` : 'Choose a class for its starting equipment, or add items under More equipment.'}</p>}
          {lines.map((options, i) => {
            if (options.length === 1) return null;
            return <StartingLine key={i} state={state} set={set} campaignId={campaignId} lines={lines} line={i} />;
          })}
          {fixed.length > 0 && (
            <RowGroup title="Always yours" as="div">
              <BlockRows>{fixed.map((item, i) => <ItemEntry key={i} campaignId={campaignId} name={item} showWeight={showWeight} />)}</BlockRows>
              {lines.map((options, i) => (options.length === 1 ? <Fragment key={i}>{picks(i)}</Fragment> : null))}
            </RowGroup>
          )}
        </div>
        {!rolledInstead && background && background.data.equipment.length > 0 && (
          <RowGroup title="From the background" count={background.name} as="div">
            <BlockRows>{background.data.equipment.map((e, i) => <ItemEntry key={i} campaignId={campaignId} name={e} showWeight={showWeight} />)}</BlockRows>
          </RowGroup>
        )}
      </div>
      {before && (
        <ItemPicker subtitle={pickerSubtitle(state.name, { class: state.cls?.name, level: state.cls?.level })} campaignId={campaignId} onClose={() => { set({ items: before }); setBefore(null); }} onDone={() => setBefore(null)}
          // Only what was added since the picker opened is taken back by its check.
          rowState={(row) => ({ chosen: state.items.slice(before.length).some((i) => i.libraryItemId === row.id) })}
          toggles={{ onUnpick: (row) => set({ items: state.items.filter((i, at) => at < before.length || i.libraryItemId !== row.id) }) }}
          onPick={(row) => {
          const armor = armorOf(row);
          set({ items: [...state.items, { name: row.name, quantity: 1, libraryItemId: row.id, ...libraryRowData(row), ...(armor && { armor }) }] });
          return `Added ${row.name}.`;
        }} />
      )}
    </StepColumns>
  );
}

/** What the species or a feat teaches: the spells picked for it, in the picker a choice's option has on the sheet. */
export function LessonCard({ lesson, state, set, campaignId }: StepProps & { lesson: Lesson }) {
  const [draft, setDraft] = useState<SpellDraft | null>(null);
  /** The spells picked in the open picker, by lower-cased name. */
  const [found] = useState(() => new Map<string, BuilderState['spells'][number]>());
  const mine = state.lessons?.[lesson.key];
  const spells = mine?.spells ?? [];
  const pick = lesson.pick!;
  const done = spells.length >= pick.count;
  const write = (next: { list?: string; spells: BuilderState['spells'] }) => set({ lessons: { ...state.lessons, [lesson.key]: next } });
  return (
    <RowGroup title={lesson.feature} note={`${offerLine(lesson.owner, pick)}.`}>
      {pick.lists && <ListChoice label={`${lesson.feature}: spell list`} value={pick.list!} options={pick.lists} onChange={(list) => write({ list, spells: [] })} />}
      <BlockRows>
        {spells.map((s) => <SpellEntry key={s.name} campaignId={campaignId} spell={s} onRemove={() => write({ ...mine, spells: spells.filter((x) => x !== s) })} />)}
        <Ruled><AddRow label={`${done ? 'Change' : 'Choose'} ${pick.level === 0 ? (pick.count === 1 ? (done ? 'cantrip' : 'a cantrip') : 'cantrips') : 'spells'}`} onClick={() => setDraft({ out: new Set(), in: new Map() })} /></Ruled>
      </BlockRows>
      {draft && (
        <SpellStep subtitle={pickerSubtitle(state.name, { class: state.cls?.name, level: state.cls?.level })} choice={{ feature: lesson.feature, className: pick.list }} option={lesson.feature} name={lesson.feature} learn={pick} saved={spells.map((s) => s.name)} draft={draft} onDraft={setDraft} campaignId={campaignId}
          onSpell={(s) => found.set(s.name.trim().toLowerCase(), { name: s.name, level: s.level, ritual: s.ritual, concentration: s.concentration, librarySpellId: s.id })}
          onClose={() => setDraft(null)}
          onDone={() => {
            write({ ...mine, spells: [...spells.filter((s) => !draft.out.has(s.name.trim().toLowerCase())), ...[...draft.in.keys()].flatMap((n) => found.get(n) ?? [])] });
            setDraft(null);
          }} />
      )}
    </RowGroup>
  );
}

/** A spell of the player's own words. `onAdd` says whether it was taken. */
export function OwnSpell({ onAdd }: { onAdd: (spell: BuilderState['spells'][number]) => boolean }) {
  const [level, setLevel] = useState(0);
  const [description, setDescription] = useState('');
  return (
    <OwnEntry label="Spell of your own" submit="Add" keepOpen onOwn={(name) => {
      if (!onAdd({ name, level, ...(description.trim() ? { description: description.trim() } : {}) })) return false;
      setDescription('');
      return true;
    }}>
      <Select aria-label="Spell level" value={level} onChange={(e) => setLevel(Number(e.target.value))} className={SELECT_BOX}>
        {Array.from({ length: 10 }, (_, l) => <option key={l} value={l}>{l === 0 ? 'Cantrip' : `Level ${l}`}</option>)}
      </Select>
      <textarea aria-label="Description (optional)" placeholder="Description (optional)" rows={3} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} className={AREA_BOX} />
    </OwnEntry>
  );
}

/** The Spells step without a class list to choose from: what is chosen, and the library beside it. */
export function SpellsStep({ state, set, campaignId, prog, className, edition, lessons = [], sheet }: StepProps & { prog: ClassProgression | undefined; className: string; edition?: string; lessons?: Lesson[]; /** The sheet the choices make so far: what a feature adds to the class's list. */ sheet?: FifthEditionCharacterData }) {
  const library = useCampaignSpellsQuery(campaignId, true).data;
  /** The spells as the library picker opened over them, which its Cancel gives back; null while it is closed. */
  const [before, setBefore] = useState<BuilderState['spells'] | null>(null);
  const wide = !useMediaQuery(COMPACT_LAYOUT_QUERY);
  const classLevel = state.cls?.level ?? 1;
  const pools = prog && state.cls ? spellSlotsFor([{ name: state.cls.name, level: classLevel }], () => prog, edition) : null;
  const highest = Math.max(pools?.slots.reduce((top, n, i) => (n > 0 ? i + 1 : top), 0) ?? 0, pools?.pact?.level ?? 0);
  const row = prog?.levels[classLevel - 1];
  const caster = !!prog && prog.casterKind !== 'none' && (highest > 0 || !!row?.cantripsKnown);
  // A caster's picker offers its class's list; a class no spell names is offered everything.
  const only = caster && library ? classPickerIds(library, className, sheet) : undefined;
  // A class of some schools only (`spellSchools`): one spell of another school for each level that gives one.
  const schools = prog?.spellSchools;
  const schoolOf = (name: string) => library?.find((x) => x.name.toLowerCase() === name.toLowerCase())?.school;
  const freeSchool = schools?.freeAt?.filter((l) => l <= classLevel).length ?? 0;
  const add = (s: BuilderState['spells'][number]) => {
    if (state.spells.some((x) => x.name.toLowerCase() === s.name.toLowerCase())) return { refused: `${s.name} is chosen already.` };
    // A spell of the player's own words has no library id and is theirs to add.
    const school = s.librarySpellId ? schoolOf(s.name) : undefined;
    if (outsideSchools(schools, { level: s.level, school }) && state.spells.filter((x) => x.librarySpellId && outsideSchools(schools, { level: x.level, school: schoolOf(x.name) })).length >= freeSchool) {
      return { refused: schoolRefusal(schools!, { name: s.name, school }) };
    }
    set({ spells: [...state.spells, s] });
    return `Added ${s.name}.`;
  };
  // What the class and its features write on the sheet without a pick (Domain Spells, a bonus cantrip).
  const given = [...new Set([
    ...lessons.filter((l) => l.from === 'class').flatMap((l) => l.cantrips ?? []),
    ...(sheet?.spellcasting?.spells ?? []).filter((s) => s.alwaysPrepared).map((s) => s.name),
  ])];
  // A spell the character has already says so in the picker, in place of "Add".
  const taught = [...given, ...lessons.flatMap((l) => lessonSpells(l, state).map((t) => t.name))].map((n) => n.trim().toLowerCase());
  const has = (s: { name: string }) => {
    const name = s.name.trim().toLowerCase();
    if (state.spells.some((x) => x.name.trim().toLowerCase() === name)) return { chosen: true };
    return taught.includes(name) ? { disabled: true, action: 'Given' } : {};
  };
  const prepares = caster && highest && sheet && edition !== '2024' ? classPreparedMax(sheet, className) : undefined;
  const book = caster ? spellbookSize(className, classLevel) : undefined;
  const tips = [
    book && `Your spellbook holds ${book} spells of 1st level and higher: six at level 1 and two more with each level. Pick them all here.`,
    prepares && `Prepared spells are the ones ready to cast, and you can change them after a long rest. ${book ? 'Choose them from your spellbook on the sheet.' : `Up to ${prepares} picks of 1st level and higher start prepared. With more, prepare them on the sheet.`}`,
    given.length > 0 && `Given by ${state.cls?.subclass ?? className}, without a pick: ${given.join(', ')}.`,
  ].filter((t): t is string => !!t);
  const told = (list: string[]) => list.map((t) => <span key={t}>{t}</span>);
  // A caster's note stands on the list it explains: under its first head. Side by side, its sentences have the room under "Add spells".
  const why = (
    <span className="flex flex-col gap-3">
      <span className="parts-line block">{facts(...[[row?.cantripsKnown, 'cantrips'], [row?.spellsKnown, 'spells']].map(([n, kind]) => (!n ? '' : state.spells.length ? `${n} ${kind} known` : `Choose ${n} ${kind}`)),
        prepares ? `You can prepare ${prepares}` : '', highest ? slotPart(`Slots up to ${levelInWords(highest)}`) : '')}</span>
      {told([...(wide ? [] : tips), ...(state.spells.length > 0 ? ['The check mark beside a spell removes it.'] : [])])}
    </span>
  );
  const empty = state.spells.length === 0 && !lessons.some((l) => lessonSpells(l, state).length > 0);
  const listed = empty || state.spells.length > 0;
  const groups = spellsByLevel(state.spells).map((group, i) => (
    // Side by side, the second column keeps the same room under its first head, so both columns' rows and hairlines stand on one line.
    <RowGroup key={group.level} as="div" note={!caster ? undefined : i === 0 ? why : i === 1 && wide ? <span aria-hidden="true" className="invisible">{why}</span> : undefined}
      title={group.level === 0 ? 'Cantrips' : ORDINAL[group.level - 1] ? `${ORDINAL[group.level - 1]} level` : levelInWords(group.level)}
      count={group.level === 0 && row?.cantripsKnown ? `${group.spells.length} of ${row.cantripsKnown}` : group.spells.length}>
      <BlockRows>
        {group.spells.map((s) => (
          <SpellEntry key={s.name} campaignId={campaignId} spell={s} onRemove={() => set({ spells: state.spells.filter((x) => x !== s) })} />
        ))}
      </BlockRows>
    </RowGroup>
  ));
  const aside = (
    <>
      <RowGroup title="Add spells" note={caster ? (wide && tips.length > 0 ? <span className="flex flex-col gap-3">{!listed && why}{told(tips)}</span> : listed ? undefined : why)
        : className ? `Not needed: ${className} casts no spells at level ${classLevel}. Spells from elsewhere can still be added.` : 'No class chosen. Spells can still be added.'}>
        <BlockRows>
          <Ruled><AddRow label="From the Spell Library" onClick={() => setBefore(state.spells)} /></Ruled>
          <Ruled>
            <OwnSpell onAdd={(s) => typeof add(s) === 'string'} />
          </Ruled>
        </BlockRows>
      </RowGroup>
    </>
  );
  return (
    <StepColumns aside={aside}>
      {empty && <RowGroup title="Chosen spells" as="div" note={caster ? why : undefined}><p className={PROSE}>None chosen yet.</p></RowGroup>}
      {lessons.flatMap((l) => lessonSpells(l, state)
        .filter((t) => state.spells.some((s) => s.name.trim().toLowerCase() === t.name.trim().toLowerCase()))
        .map((t) => <p key={`${l.key}:${t.name}`} className="text-sm leading-5 text-warning-ink">{l.feature} teaches {t.name} already. It counts there, so choose another for the class.</p>))}
      {/* Two columns by level (cantrips and 2nd at the left, 1st at the right), one below 1024 px. */}
      {wide ? (
        <div className="grid grid-cols-2 items-start gap-x-6">
          <div>{groups.filter((_, i) => i % 2 === 0)}</div>
          <div>{groups.filter((_, i) => i % 2 === 1)}</div>
        </div>
      ) : groups}
      {lessons.filter((l) => l.pick).map((l) => <LessonCard key={l.key} lesson={l} state={state} set={set} campaignId={campaignId} />)}
      {before && (
        <SpellPicker subtitle={pickerSubtitle(state.name, { class: state.cls?.name, level: state.cls?.level })} campaignId={campaignId} maxLevel={Math.max(highest, 0)} only={only} rowState={has} toggles={{ onUnpick: (s) => set({ spells: state.spells.filter((x) => x.name.trim().toLowerCase() !== s.name.trim().toLowerCase()) }) }} onClose={() => { set({ spells: before }); setBefore(null); }} onDone={() => setBefore(null)}
          onPick={(s) => add({ name: s.name, level: s.level, ritual: s.ritual, concentration: s.concentration, librarySpellId: s.id })} />
      )}
    </StepColumns>
  );
}

const PERSONALITY = [['traits', 'Personality traits'], ['ideals', 'Ideals'], ['bonds', 'Bonds'], ['flaws', 'Flaws']] as const;
const APPEARANCE = [['age', 'Age'], ['height', 'Height'], ['weight', 'Weight'], ['eyes', 'Eyes'], ['skin', 'Skin'], ['hair', 'Hair']] as const;

const ALIGNMENTS = ['Lawful good', 'Neutral good', 'Chaotic good', 'Lawful neutral', 'Neutral', 'Chaotic neutral', 'Lawful evil', 'Neutral evil', 'Chaotic evil'];

/** One line of "What the sheet gets". */
export interface SheetGets { key: string; lead: ReactNode; title: string; text: ReactNode }

export function DetailsStep({ state, set, campaignId, picture, onPicture, summary, onWritten }: StepProps & {
  picture: string | null; onPicture: (file: File | null) => void; summary: SheetGets[]; onWritten: (written: boolean) => void;
}) {
  const aside = (
    <RowGroup title="What the sheet gets">
      {summary.length > 0 && (
        <BlockRows>
          {summary.map((g) => <div key={g.key} data-row-item=""><Row lead={g.lead} title={g.title} line={g.text} /></div>)}
        </BlockRows>
      )}
      {!summary.length && <p className={PROSE}>Nothing chosen yet: a blank sheet with this name.</p>}
      <p className={cn(PROSE, 'mt-4')}>Everything stays editable on the sheet afterwards.</p>
    </RowGroup>
  );
  return (
    <StepColumns aside={aside}>
      <div className="flex flex-col items-center gap-6 lg:flex-row lg:items-end lg:gap-4">
        <div className="flex shrink-0 flex-col items-center gap-3">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg text-sm font-semibold text-ink-secondary hover:text-ink focus-within:outline-2 focus-within:outline-brand">
            <span className="grid size-24 place-items-center overflow-hidden rounded-full bg-fill text-ink-muted">
              {picture ? <img src={picture} alt="" className="size-full object-cover" /> : <ImageIcon className="size-8" aria-hidden="true" />}
            </span>
            {picture ? 'Change portrait' : 'Add portrait'}
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => onPicture(e.target.files?.[0] ?? null)} />
          </label>
          {picture && <button type="button" onClick={() => onPicture(null)} className="touch-target text-sm text-ink-muted underline">Remove portrait</button>}
          <Hint className="text-center lg:max-w-44">The token picture is set on the sheet, under Edit.</Hint>
        </div>
        <div className="fields-mid field-row grid w-full min-w-0 flex-1 gap-4 sm:grid-cols-2">
          <EditorField label="Name" htmlFor="builder-name">
            <Input id="builder-name" value={state.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} placeholder="Your character's name" className={FIELD_BOX} />
          </EditorField>
          <EditorField label="Alignment" htmlFor="builder-alignment">
            <Select id="builder-alignment" aria-label="Alignment" value={state.alignment ?? ''} onChange={(e) => set({ alignment: e.target.value || undefined })} className={SELECT_BOX}>
              <option value="">Not set</option>
              {ALIGNMENTS.map((a) => <option key={a} value={a}>{capitalWords(a)}</option>)}
            </Select>
          </EditorField>
        </div>
      </div>
      <RowGroup title="Personality" as="div">
        <div className="fields-mid field-row grid gap-x-4 gap-y-6 md:grid-cols-2">
          {PERSONALITY.map(([key, label]) => (
            <EditorField key={key} label={label} htmlFor={`builder-${key}`}>
              <textarea id={`builder-${key}`} rows={3} maxLength={2000} value={state.personality?.[key] ?? ''} onChange={(e) => set({ personality: { ...state.personality, [key]: e.target.value } })} className={AREA_BOX} />
            </EditorField>
          ))}
        </div>
      </RowGroup>
      <RowGroup title="Backstory and appearance" as="div">
        <BackstoryHelp
          campaignId={campaignId}
          fieldId="builder-backstory"
          facts={{ name: state.name, species: state.species?.subspecies || state.species?.name || '', className: state.cls?.name ?? '', background: state.background?.name ?? '', alignment: state.alignment ?? '' }}
          onUse={(text) => set({ backstory: text })}
          onWritten={onWritten}
        />
        <textarea id="builder-backstory" rows={4} maxLength={10000} value={state.backstory ?? ''} onChange={(e) => set({ backstory: e.target.value })} className={cn(AREA_BOX, 'mt-3')} />
        <div className="fields-mid field-row mt-6 grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-3">
          {APPEARANCE.map(([key, label]) => (
            <EditorField key={key} label={label} icon={key === 'weight' ? <Weight /> : undefined} htmlFor={`builder-${key}`}>
              <Input id={`builder-${key}`} maxLength={60} value={state.appearance?.[key] ?? ''} onChange={(e) => set({ appearance: { ...state.appearance, [key]: e.target.value } })} className={FIELD_BOX} />
            </EditorField>
          ))}
        </div>
      </RowGroup>
    </StepColumns>
  );
}
