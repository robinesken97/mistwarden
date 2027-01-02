// Added for Mistwarden on 2027-01-02.
/**
 * Every spell a class can choose from, by level, each with where it comes from. A press on a row reads it (beside the list, on a narrow screen
 * under the row), the ring at its end alone chooses, and pressing it again takes it back. What is given stands first in its level with a
 * lock. A wizard's row has two rings: in the book, then prepared.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { BookOpen, BookOpenCheck, ChartNoAxesColumnIncreasing, Check, Lock, Sparkles, Target, TriangleAlert } from 'lucide-react';
import Button from '@/components/ui/Button';
import { BlockRows } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { SearchBox } from '@/components/ui/SearchBox';
import SlotGem from '@/components/ui/SlotGem';
import Tooltip from '@/components/ui/Tooltip';
import SheetRow from '@/components/sheet/SheetRow';
import { ringOf, SpellSymbol } from '@/components/sheet/tab-spells/SpellLine';
import { markOf, type SpellsRow } from '@/components/sheet/tab-spells/model';
import { Fact, FactList, FACT_ICON } from '@/components/character-sheets/fifth-edition/components/FactList';
import { LibraryFilterRow } from '@/components/campaign/LibraryControls';
import { FilterSelect } from '@/components/campaign/LibraryRow';
import { SpellText, spellFacts } from '@/components/campaign/SpellLibrary';
import { StepColumns } from '@/components/character/StepFrame';
import { HowItWorks, type Term } from '@/components/character/StepTask';
import { PROSE } from '@/components/character/builder/lists';
import { COMPACT_LAYOUT_QUERY, PHONE_QUERY } from '@/constants/layout';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { RING_TONE } from '@/utils/spellKinds';
import { rangeInBrief } from '@/utils/libraryRowContent';
import { givenCantrip, listName, ordinalLevel, spellKey } from '@/utils/spellTask';
import { cn } from '@/utils/cn';
import type { OpenClassSpells, OpenSpell } from '@/utils/rules/classSpells';
import type { SpellSummary } from '@/types/spells';
import type { FifthEditionCharacterData } from '@/types/game-systems';

type Entry = OpenSpell<SpellSummary>;

/** Both filters are as wide as the longest word of either. */
const WIDEST = ['Casting time', 'Transmutation'];
const TIMES: Record<string, string> = { action: 'Action', bonus: 'Bonus action', reaction: 'Reaction', long: 'Longer' };
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const meaning = (v: string) => `${[/V/.test(v) && 'V is your voice', /S/.test(v) && 'S is a gesture with a free hand', /M/.test(v) && 'M is a material or your focus'].filter(Boolean).join(', ')}.`;

/** What the slots' gem is drawn in (SlotGem). */
const ACCENT = { '--sheet-accent': 'var(--color-accent)' } as CSSProperties;
const RING = 'group/ring -my-0.5 grid size-11 place-items-center rounded-lg outline-hidden focus-visible:outline-2 focus-visible:outline-brand';

/** A ring that chooses; `book`: the wizard's first one. */
function Ring({ label, on, book, onChange }: { label: string; on: boolean; book?: boolean; onChange: () => void }) {
  const Glyph = book ? BookOpen : Check;
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} title={label} onClick={onChange} className={RING}>
      <span className={cn('grid size-6 place-items-center rounded-full border-[1.5px]', on ? 'border-accent bg-accent text-accent-text' : 'border-ink/40 group-hover/ring:border-brand-ink', book && !on && 'text-ink-muted')}>
        {(on || book) && <Glyph className="size-3.5" strokeWidth={book ? 2.25 : 3} aria-hidden="true" />}
      </span>
    </button>
  );
}

export interface ClassSpellListProps {
  cls: OpenClassSpells<SpellSummary>;
  /** Spells of a species, a feat or a feature, which stand in their level too. */
  others?: readonly Entry[];
  campaignId: string | null;
  sheet: FifthEditionCharacterData;
  /** What lessons teach, by lower-cased name, with who teaches it. */
  taught?: ReadonlyMap<string, string>;
  onToggle: (spell: Entry) => void;
  /** A wizard's second ring. */
  onPrepare?: (spell: Entry) => void;
  /** Cantrips chosen, of how many. */
  chosen: { count: number; limit?: number };
  /** Over the columns (StepTask). */
  task: ReactNode;
  /** Groups before the list, and after it. */
  first?: ReactNode;
  children?: ReactNode;
}

export default function ClassSpellList({ cls, others = [], campaignId, sheet, taught, chosen, onToggle, onPrepare, task, first, children }: ClassSpellListProps) {
  const [read, setRead] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [school, setSchool] = useState('');
  const [time, setTime] = useState('');
  const two = useMediaQuery('(width >= 90rem)');
  const wide = useMediaQuery('(width >= 140rem)');
  const phone = useMediaQuery(PHONE_QUERY);
  /** No room for a second column (an iPad held upright): a spell's text opens under its row, as on a phone. */
  const one = useMediaQuery(COMPACT_LAYOUT_QUERY);
  const book = cls.way === 'book';
  const rows = sheet.spellcasting?.spells ?? [];

  const teacher = (s: Entry) => taught?.get(spellKey(s.name));
  const given = (s: Entry) => s.state === 'always' || s.state === 'given' || teacher(s) !== undefined || givenCantrip(s);
  const inBook = (s: Entry) => s.state === 'book' || s.state === 'prepared';
  const on = (s: Entry) => (book && s.level > 0 ? inBook(s) : s.state === 'known' || s.state === 'prepared');
  const standing = (s: Entry) => (s.level === 0 || cls.way === 'known' ? 'Always known' : s.state === 'always' ? 'Always prepared' : 'Given');
  /** Who gives it, or whose list it is on. */
  const sourceOf = (s: Entry) => {
    const from = teacher(s) ?? (s.sources.find((x) => x.kind === 'always' || x.kind === 'given') ?? s.sources[0])?.text.split(':')[0];
    if (from && (given(s) || !s.sources.some((x) => x.kind === 'sheet'))) return from.replace(/ spell list$/, '');
    return s.spell ? 'Added' : 'Your own';
  };
  const symbolOf = (s: Entry) => <SpellSymbol row={{ spell: rows[s.rows[0]] ?? { name: s.name, level: s.level }, linked: s.spell ?? null, index: -1 } as SpellsRow} />;
  const ownText = (s: Entry) => rows[s.rows[0]]?.description;
  const textOf = (s: Entry) => (s.spell ? <SpellText campaignId={campaignId} spell={s.spell} /> : <p className="whitespace-pre-wrap">{ownText(s) || 'Not in the Spell Library.'}</p>);
  const partsOf = (s: Entry) => [
    given(s) ? standing(s) : markOf(s.spell?.castingTime) === 'long' ? s.spell!.castingTime : s.spell?.school && capital(s.spell.school),
    s.rule && capital(s.rule),
    s.spell?.range && rangeInBrief(s.spell.range),
    phone && sourceOf(s),
  ].filter((p): p is string => !!p);

  const ringsOf = (s: Entry) => {
    const lock = <Tooltip content={standing(s) === 'Always prepared' ? 'Always prepared. It does not count toward your number.' : `${sourceOf(s)} gives you ${s.name}. It does not count.`}><span role="img" aria-label={standing(s)} className="-my-0.5 grid size-11 place-items-center text-brand-ink"><Lock className="size-4.5" aria-hidden="true" /></span></Tooltip>;
    // A wizard's rows all keep both places, so the sources stand in one column.
    const room = book && <span className="w-11 max-sm:hidden" />;
    if (given(s)) return <>{room}{lock}</>;
    if (!book || s.level === 0) return <>{room}<Ring label={`${s.level > 0 && cls.way === 'list' ? 'Prepare' : 'Choose'} ${s.name}`} on={on(s)} onChange={() => onToggle(s)} /></>;
    return (
      <>
        <Ring book label={`${s.name}: in the book`} on={inBook(s)} onChange={() => onToggle(s)} />
        {inBook(s) ? <Ring label={`Prepare ${s.name}`} on={s.state === 'prepared'} onChange={() => onPrepare?.(s)} /> : <span className="w-11" />}
      </>
    );
  };

  const wanted = search.trim().toLowerCase();
  const shows = (s: Entry) => s.name.toLowerCase().includes(wanted) && (!school || s.spell?.school === school) && (!time || (!!s.spell && (markOf(s.spell.castingTime) ?? 'action') === time));
  const all: Entry[] = [...cls.cantripSpells, ...cls.levels.flatMap((l) => l.spells), ...others];
  const top = Math.max(cls.highest, ...all.map((s) => s.level));
  const spell = all.find((s) => s.name === read);
  const pact = sheet.spellcasting?.pactSlots;
  const slotsAt = (level: number) => (pact?.level === level ? pact.total : 0) + (sheet.spellcasting?.slots?.[level as 1]?.total ?? 0);

  const slotWords = (level: number) => `${slotsAt(level)} ${slotsAt(level) === 1 ? 'slot' : 'slots'}`;
  const rest = pact?.total ? 'short rest' : 'long rest';
  const slotted = all.find((s) => slotsAt(s.level))?.level;

  const row = (s: Entry) => (
    <SheetRow key={s.name} symbol={symbolOf(s)} tone={s.spell && ringOf(s.spell)} mark={markOf(s.spell?.castingTime)} title={s.name} warnings={s.note ? [s.note.why] : undefined} parts={partsOf(s)}
      details={{ facts: s.spell && spellFacts(s.spell), actions: textOf(s) }} open={one && read === s.name} onToggle={() => setRead(one && read === s.name ? null : s.name)}
      // The first row's fill ends 8 px under the head's word.
      rowProps={{ className: !one && read === s.name ? 'first:[clip-path:inset(4px_0_0_round_0.75rem)] mx-[-0.5rem] rounded-xl bg-fill-on px-2 [&>:first-child]:border-t-transparent! [&+[data-row-item]>:first-child]:border-t-transparent!' : undefined }}
      trailing={<>
        <span className="w-23 text-center text-sm text-ink-muted max-sm:hidden">{sourceOf(s)}</span>
        <span className="-mr-2.5 flex">{ringsOf(s)}</span>
      </>} />
  );
  const said = chosen.limit === undefined ? `${chosen.count} chosen` : `${chosen.count} of ${chosen.limit} chosen`;
  const cantrips = chosen.limit !== undefined && chosen.count > chosen.limit ? <span className="flex items-center gap-1.5 text-warning-ink"><TriangleAlert className="size-4 text-warning-ink!" aria-hidden="true" />{said}</span> : said;
  const group = (level: number) => {
    const held = all.filter((s) => s.level === level);
    const list = held.filter(shows).sort((a, b) => Number(given(b)) - Number(given(a)) || a.name.localeCompare(b.name));
    if (!list.length) return null;
    const half = two ? Math.ceil(list.length / 2) : list.length;
    const slots = slotsAt(level) ? (
      <Tooltip content={`Casting a spell uses one. A ${rest} brings ${slotsAt(level) === 1 ? 'it' : 'them all'} back.`}>
        <button type="button">{slotWords(level)}</button>
      </Tooltip>
    ) : undefined;
    return (
      <RowGroup key={level} title={level === 0 ? 'Cantrips' : ordinalLevel(level)} count={level === 0 ? cantrips : slots}>
        <div className={cn(two && 'grid grid-cols-2 items-start gap-x-6')}>
          <BlockRows>{list.slice(0, half).map(row)}</BlockRows>
          {half < list.length && <BlockRows>{list.slice(half).map(row)}</BlockRows>}
        </div>
      </RowGroup>
    );
  };

  const giver = all.find((s) => s.state === 'always');
  const terms: Term[] = [
    ['Cantrip', <Sparkles key="i" />, 'A small spell you cast as often as you like.'],
    ...(book ? [['In the book', <BookOpen key="i" />, 'A spell you have learned. You can copy more into your book as you find them.'] as const] : []),
    cls.way === 'known' ? ['Known', <BookOpenCheck key="i" />, 'Yours to cast at any time. When you gain a level, you can swap one for another.']
      : ['Prepared', <BookOpenCheck key="i" />, `Ready to cast today. Choose again after each long rest${book ? ', from the spells in your book' : ''}.`],
    ...(giver ? [['Always prepared', <Lock key="i" />, `Given by ${sourceOf(giver)}. Does not count toward your ${cls.max ?? 'number'}.`] as const] : []),
    ['Spell level', <ChartNoAxesColumnIncreasing key="i" />, 'How strong a spell is. It is not your character’s level.'],
    ['Slot', <SlotGem key="i" left />, `${slotted ? `“${slotWords(slotted)}” beside a level is how many you have. ` : ''}Casting a spell uses one${pact?.total ? '' : ' of its level or higher'}, a ${rest} brings them all back.`],
    ['Concentration', <Target key="i" />, 'Only one such spell at a time. Damage can end it.'],
    ['Symbol colour', <span key="i" className="size-3 rounded-full border-[1.5px] border-ring-harm" />, 'Red harms, green heals or helps, grey does neither.'],
  ];

  // A wizard's two buttons are too wide beside the name: they fill a line of their own.
  const inked = (s: Entry) => book && s.level > 0 && !given(s);
  const control = (s: Entry) => {
    if (given(s)) return <span className="flex items-center gap-1.5 text-sm font-semibold text-brand-ink"><Lock className="size-4" aria-hidden="true" />{standing(s)}</span>;
    const button = (active: boolean, verb: string, press: () => void, undo = 'Take back') => <Button type="button" variant={active ? 'soft' : 'soft-accent'} onClick={press}>{active ? undo : verb}</Button>;
    if (inked(s)) return <>{button(inBook(s), 'Add to book', () => onToggle(s), 'Take out of book')}{inBook(s) && button(s.state === 'prepared', 'Prepare', () => onPrepare?.(s))}</>;
    return button(on(s), s.level > 0 && cls.way === 'list' ? 'Prepare' : 'Choose', () => onToggle(s));
  };
  const aside = !one && (
    <div style={ACCENT} className="gap-x-12 min-[140rem]:grid min-[140rem]:grid-cols-2 min-[140rem]:[&>.row-group>.group-head]:[--sub-above:1rem]">
      {/* Keyed by what starts it closed: reading the first spell makes room for its text. */}
      <HowItWorks key={String(wide || !spell)} rows={terms} start={wide || !spell} />
      {spell && (
        <RowGroup title={spell.level === 0 ? 'Cantrip' : `${ordinalLevel(spell.level)} spell`} as="div">
          <Row lead={<span className={cn('grid size-10 place-items-center rounded-full border-[1.5px] [&>svg]:size-5', RING_TONE[(spell.spell && ringOf(spell.spell)) ?? 'plain'])}>{symbolOf(spell)}</span>}
            title={spell.name} line={given(spell) ? `From ${sourceOf(spell)}` : spell.sources.some((x) => x.kind === 'list') ? `From the ${listName(cls)} list` : sourceOf(spell)} trailing={inked(spell) ? undefined : control(spell)} />
          {inked(spell) && <div className="mb-3 grid auto-cols-fr grid-flow-col gap-2">{control(spell)}</div>}
          {spell.note && <p className="mb-3 text-sm leading-5 text-warning-ink">{spell.note.why}</p>}
          {spell.spell && (
            <div><FactList ruled="closed">
              {spellFacts(spell.spell).map((f) => <Fact key={f.label} icon={<span className={cn(FACT_ICON, '[&>svg]:size-3.5')}>{f.icon}</span>} label={f.label}>{f.label === 'Components' ? <Tooltip content={meaning(String(f.value))}><button type="button" className="underline decoration-dotted underline-offset-4">{f.value}</button></Tooltip> : f.value}</Fact>)}
            </FactList></div>
          )}
          <div className="mt-4 max-w-[40rem]">{textOf(spell)}</div>
        </RowGroup>
      )}
    </div>
  );
  const schools = [...new Set(all.flatMap((s) => s.spell?.school ?? []))].sort();
  const groups = Array.from({ length: top + 1 }, (_, level) => group(level));

  return (
    <StepColumns task={task} left={two ? '55rem' : 'minmax(0,1.3fr)'} aside={aside}>
      <div>
        {one && <div style={ACCENT} className="mb-4 [&_.group-head]:[--sub-above:1rem]"><HowItWorks rows={terms} start={false} /></div>}
        <div className="mb-6 empty:hidden">{first}</div>
        <div className="flex gap-4 max-sm:flex-col">
          <SearchBox value={search} onChange={setSearch} placeholder="Search" aria-label="Search spells" />
          <div className="shrink-0 sm:w-80"><LibraryFilterRow>
            <FilterSelect aria-label="School" widest={WIDEST} short={school ? capital(school) : 'School'} value={school} onChange={(e) => setSchool(e.target.value)}>
              <option value="">All schools</option>{schools.map((x) => <option key={x} value={x}>{capital(x)}</option>)}
            </FilterSelect>
            <FilterSelect aria-label="Casting time" widest={WIDEST} short={TIMES[time] ?? 'Casting time'} value={time} onChange={(e) => setTime(e.target.value)}>
              <option value="">Any casting time</option>{Object.entries(TIMES).map(([v, w]) => <option key={v} value={v}>{w}</option>)}
            </FilterSelect>
          </LibraryFilterRow></div>
        </div>
        {groups.some(Boolean) ? groups : <p className={cn(PROSE, 'mt-6')}>No spell fits the search and filters.</p>}
        {children}
      </div>
    </StepColumns>
  );
}
