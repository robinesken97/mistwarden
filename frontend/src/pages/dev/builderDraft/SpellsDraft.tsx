// Added for Mistwarden on 2027-01-02.
/** Draft of the Spells step for a class with a fixed list: every spell of it is there by level, only the ring chooses, a press reads. */
import { useState, type ReactNode } from 'react';
import { BookOpenCheck, ChartNoAxesColumnIncreasing, Check, ChevronDown, Lock, Sparkles, Target, TriangleAlert, WandSparkles } from 'lucide-react';
import Button from '@/components/ui/Button';
import { BlockRows } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { SearchBox } from '@/components/ui/SearchBox';
import SlotGem from '@/components/ui/SlotGem';
import Tooltip from '@/components/ui/Tooltip';
import SheetRow from '@/components/sheet/SheetRow';
import { ringOf, SpellSymbol } from '@/components/sheet/tab-spells/SpellLine';
import { markOf, type SpellsRow } from '@/components/sheet/tab-spells/model';
import { AddRow, Ruled } from '@/components/character/builder/lists';
import { Fact, FactList, FACT_ICON } from '@/components/character-sheets/fifth-edition/components/FactList';
import { LibraryFilterRow } from '@/components/campaign/LibraryControls';
import { FilterSelect } from '@/components/campaign/LibraryRow';
import { SpellText, spellFacts } from '@/components/campaign/SpellLibrary';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { RING_TONE } from '@/utils/spellKinds';
import { rangeInBrief } from '@/utils/libraryRowContent';
import { cn } from '@/utils/cn';
import type { SpellSummary } from '@/types/spells';
import { CLERIC_SPELLS, CLERIC_STATE, DOMAIN, GIVEN } from '../clericSample';
import { Halves, Task, Terms } from './parts';

const KNOWN = 3;
const PREPARES = 6;
const SLOTS = [0, 4, 2];
const GROUPS = ['Cantrips', '1st level', '2nd level'];
const SUGGESTED = ['Guidance', 'Sacred Flame', 'Thaumaturgy', 'Bless', 'Cure Wounds', 'Guiding Bolt', 'Healing Word', 'Aid', 'Spiritual Weapon'];
/** ?over: one prepared spell too many. */
const OVER = new URLSearchParams(window.location.search).has('over');
/** ?read=Name: the spell that is open. */
const READ = new URLSearchParams(window.location.search).get('read');
/** Both filters are as wide as the longest word of either. */
const WIDEST = ['Casting time', 'Transmutation'];
const TIMES: Record<string, string> = { action: 'Action', bonus: 'Bonus action', reaction: 'Reaction', long: 'Longer' };

const given = (s: SpellSummary) => GIVEN.includes(s.name);
const OFFERED = CLERIC_SPELLS.filter((s) => given(s) || s.classes?.includes('Cleric'));
const levelOf = (name: string) => OFFERED.find((s) => s.name === name)?.level ?? 0;
const symbolOf = (s: SpellSummary) => <SpellSymbol row={{ spell: s, linked: s } as unknown as SpellsRow} />;
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const meaning = (v: string) => `${[/V/.test(v) && 'V is your voice', /S/.test(v) && 'S is a gesture with a free hand', /M/.test(v) && 'M is a material or your focus'].filter(Boolean).join(', ')}.`;
const STANDING = (s: SpellSummary) => (s.level === 0 ? 'Always known' : 'Always prepared');
/** One line in a row: what is given says so in the school's place, a long casting time too. */
const partsOf = (s: SpellSummary) => [given(s) ? STANDING(s) : markOf(s.castingTime) === 'long' ? s.castingTime : s.school && capital(s.school), s.range && rangeInBrief(s.range)].filter((p): p is string => !!p);

/** The ring that chooses, or the lock of a spell nobody has to choose. */
function Choose({ spell, on, onChange }: { spell: SpellSummary; on: boolean; onChange: () => void }) {
  if (given(spell)) return <Tooltip content={`${DOMAIN} gives you ${spell.name}. It does not count.`}><span role="img" aria-label={STANDING(spell)} className="-my-0.5 -mr-2.5 grid size-11 place-items-center text-brand-ink"><Lock className="size-4.5" aria-hidden="true" /></span></Tooltip>;
  const word = spell.level === 0 ? 'Choose' : 'Prepare';
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={`${word} ${spell.name}`} onClick={onChange}
      className="group/ring -my-0.5 -mr-2.5 grid size-11 place-items-center rounded-lg outline-hidden focus-visible:outline-2 focus-visible:outline-brand">
      <span className={cn('grid size-6 place-items-center rounded-full border-[1.5px]', on ? 'border-accent bg-accent text-accent-text' : 'border-ink/40 group-hover/ring:border-brand-ink')}>{on && <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />}</span>
    </button>
  );
}

export default function SpellsDraft({ foot }: { foot: (words: ReactNode, warning?: boolean) => ReactNode }) {
  const [chosen, setChosen] = useState<readonly string[]>(OVER ? [...SUGGESTED, 'Sanctuary'] : CLERIC_STATE.spells.map((s) => s.name));
  const [read, setRead] = useState<string | null>(READ);
  const [search, setSearch] = useState('');
  const [school, setSchool] = useState('');
  const [time, setTime] = useState('');
  const two = useMediaQuery('(width >= 90rem)');
  const phone = useMediaQuery('(max-width: 639px)');
  const cantrips = chosen.filter((n) => levelOf(n) === 0).length;
  const prepared = chosen.length - cantrips;
  const over = cantrips > KNOWN ? `${cantrips} of ${KNOWN} cantrips. A cleric of level 3 knows ${KNOWN}.` : prepared > PREPARES ? `${prepared} of ${PREPARES} prepared. A cleric of level 3 with Wisdom 16 prepares ${PREPARES}.` : '';
  const toggle = (s: SpellSummary) => setChosen((c) => (c.includes(s.name) ? c.filter((n) => n !== s.name) : [...c, s.name]));
  const shown = OFFERED.filter((s) => s.name.toLowerCase().includes(search.trim().toLowerCase()) && (!school || s.school === school) && (!time || (markOf(s.castingTime) ?? 'action') === time));
  const [help, setHelp] = useState<boolean | null>(null);
  const wide = useMediaQuery('(width >= 140rem)');
  const helpOpen = help ?? (wide || !read);
  const spell = OFFERED.find((s) => s.name === read);
  const more = [cantrips < KNOWN && `${KNOWN - cantrips} cantrip${KNOWN - cantrips > 1 ? 's' : ''}`, prepared < PREPARES && `${PREPARES - prepared} spell${PREPARES - prepared > 1 ? 's' : ''}`].filter(Boolean).join(' and ');

  const row = (s: SpellSummary) => (
    <SheetRow key={s.id} symbol={symbolOf(s)} tone={ringOf(s)} mark={markOf(s.castingTime)} title={s.name}
      parts={phone ? [...partsOf(s), given(s) ? DOMAIN : 'Cleric'] : partsOf(s)}
      details={{ facts: spellFacts(s), actions: <SpellText campaignId="cmp1" spell={s} /> }} open={phone && read === s.name} onToggle={() => setRead(phone && read === s.name ? null : s.name)}
      rowProps={{ className: !phone && read === s.name ? 'mx-[-0.5rem] rounded-xl bg-fill-on px-2 [&>:first-child]:border-t-transparent! [&+[data-row-item]>:first-child]:border-t-transparent!' : undefined }}
      trailing={<>
        <span className={cn('w-23 text-center text-sm max-sm:hidden', 'text-ink-muted')}>{given(s) ? DOMAIN : 'Cleric'}</span>
        <Choose spell={s} on={chosen.includes(s.name)} onChange={() => toggle(s)} />
      </>} />
  );
  const group = (level: number) => {
    const rows = shown.filter((s) => s.level === level).sort((a, b) => Number(given(b)) - Number(given(a)) || a.name.localeCompare(b.name));
    if (!rows.length) return null;
    const half = two ? Math.ceil(rows.length / 2) : rows.length;
    return (
      <RowGroup key={level} title={GROUPS[level]} count={level === 0 ? `${cantrips} of ${KNOWN} chosen` : `${SLOTS[level]} slots`}>
        <div className={cn(two && 'grid grid-cols-2 items-start gap-x-6')}>
          <BlockRows>{rows.slice(0, half).map(row)}</BlockRows>
          {half < rows.length && <BlockRows>{rows.slice(half).map(row)}</BlockRows>}
        </div>
      </RowGroup>
    );
  };

  const on = !!spell && chosen.includes(spell.name);
  const verb = spell?.level === 0 ? ['Choose', 'Chosen'] : ['Prepare', 'Prepared'];
  const aside = !phone && (
    <div className="grid gap-x-12 min-[140rem]:grid-cols-2">
      <RowGroup as="div" title={<button type="button" aria-expanded={helpOpen} onClick={() => setHelp(!helpOpen)} className="relative flex items-center gap-1.5 before:absolute before:-inset-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">How it works<ChevronDown className={cn('size-4', helpOpen && 'rotate-180')} aria-hidden="true" /></button>}>
        {helpOpen && <Terms rows={[
          ['Cantrip', <Sparkles key="i" />, 'A small spell you cast as often as you like.'],
          ['Prepared', <BookOpenCheck key="i" />, 'Ready to cast today. Choose again after each long rest.'],
          ['Always prepared', <Lock key="i" />, `Given by your ${DOMAIN}. Does not count toward your ${PREPARES}.`],
          ['Spell level', <ChartNoAxesColumnIncreasing key="i" />, 'How strong a spell is. It is not your character’s level.'],
          ['Slot', <SlotGem key="i" left />, 'Casting a spell uses one of its level or higher. A long rest brings them all back.'],
          ['Concentration', <Target key="i" />, 'Only one such spell at a time. Damage can end it.'],
          ['Symbol colour', <span key="i" className="size-3 rounded-full border-[1.5px] border-ring-harm" />, 'Red harms, green heals or helps, grey does neither.'],
        ]} />}
      </RowGroup>
      {spell && <RowGroup className={cn(!helpOpen && '[&>.group-head]:[--sub-air:4px]')} title={spell.level === 0 ? 'Cantrip' : `${GROUPS[spell.level]} spell`} as="div">
        <Row lead={<span className={cn('grid size-10 place-items-center rounded-full border-[1.5px] [&>svg]:size-5', RING_TONE[ringOf(spell) ?? 'plain'])}>{symbolOf(spell)}</span>}
          title={spell.name} line={given(spell) ? `From ${DOMAIN}` : 'From the cleric list'}
          trailing={given(spell) ? <span className="flex items-center gap-1.5 text-sm font-semibold text-brand-ink"><Lock className="size-4" aria-hidden="true" />{STANDING(spell)}</span>
            : <Button type="button" variant={on ? 'soft' : 'soft-accent'} onClick={() => toggle(spell)}>{on ? verb[1] : verb[0]}</Button>} />
        <FactList ruled="closed" className="mt-1">
          {spellFacts(spell).map((f) => <Fact key={f.label} icon={<span className={cn(FACT_ICON, '[&>svg]:size-3.5')}>{f.icon}</span>} label={f.label}>{f.label === 'Components' ? <Tooltip content={meaning(String(f.value))}><button type="button" className="underline decoration-dotted underline-offset-4">{f.value}</button></Tooltip> : f.value}</Fact>)}
        </FactList>
        <div className="mt-4 max-w-[40rem]"><SpellText campaignId="cmp1" spell={spell} /></div>
      </RowGroup>}
    </div>
  );

  return (
    <>
      <Task title="Choose 3 cantrips and prepare 6 spells"
        end={<>
          <span className={cn('flex items-center gap-1.5 text-base font-semibold whitespace-nowrap', over ? 'text-warning-ink' : 'text-ink')}>{over && <TriangleAlert className="size-4.5" aria-hidden="true" />}Prepared <span className={over ? undefined : 'font-normal text-ink-muted'}>{prepared} of {PREPARES}</span></span>
          <Button type="button" variant="soft" onClick={() => setChosen(SUGGESTED)}><WandSparkles className="size-4.5" aria-hidden="true" />Suggest for a cleric</Button>
        </>}
        warning={over && <>{over} Take one away, or keep it if your DM allows it.</>} undo={() => setChosen((c) => c.slice(0, -1))}>
        Pick 3 cantrips. From all cleric spells of 1st and 2nd level, prepare 6 in total. Press a spell to read it, press the circle at the right to choose it.
      </Task>
      <Halves left={two ? '55rem' : 'minmax(0,1.3fr)'} aside={aside}>
        <div className="flex gap-4 max-sm:flex-col">
          <SearchBox value={search} onChange={setSearch} placeholder="Search spells" aria-label="Search spells" />
          <LibraryFilterRow inline>
            <FilterSelect aria-label="School" widest={WIDEST} short={school ? capital(school) : 'School'} value={school} onChange={(e) => setSchool(e.target.value)}>
              <option value="">All schools</option>{[...new Set(OFFERED.map((s) => s.school))].sort().map((x) => <option key={x} value={x ?? ''}>{capital(x ?? '')}</option>)}
            </FilterSelect>
            <FilterSelect aria-label="Casting time" widest={WIDEST} short={TIMES[time] ?? 'Casting time'} value={time} onChange={(e) => setTime(e.target.value)}>
              <option value="">Any casting time</option>{Object.entries(TIMES).map(([v, w]) => <option key={v} value={v}>{w}</option>)}
            </FilterSelect>
          </LibraryFilterRow>
        </div>
        {GROUPS.map((_, level) => group(level))}
        <RowGroup title="Something else" as="div"><BlockRows><Ruled><AddRow label="Spell of your own" onClick={() => {}} /></Ruled></BlockRows></RowGroup>
      </Halves>
      {over ? foot('1 thing differs from the rules', true) : more && foot(`${more} left`)}
    </>
  );
}
