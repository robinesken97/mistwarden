// Added for Mistwarden on 2026-12-06.
/**
 * The builder's first three steps: species, class, background. Each is a
 * list (cards for the classes, rows for the rest) with a search, a "+" for
 * an entry of the player's own, and the chosen one's details beside it
 * (below it on a phone and in portrait).
 */

import { useState } from 'react';
import { ChevronRight, Coins, Dices, Footprints, Moon, Plus, Ruler, Search, ShieldCheck, Star } from 'lucide-react';
import { ELEMENT_LUCIDE } from '@/components/ui/ElementIcon';
import { Input, Select } from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { cn } from '@/utils/cn';
import { featureText, type Ability } from '@/utils/levelUp';
import { proficiencyBonusForLevel } from '@/utils/rules/fifthEdition';
import { xpText } from '@/utils/sheetMechanics';
import { XP_BY_LEVEL, backgroundSkillOptions, backgroundSkillPicks, speciesNumbers, type BuilderState } from '@/utils/characterBuilder';
import { PREREQUISITES } from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import type { BackgroundData, BackgroundRow, SpeciesNumbers, SpeciesRow } from '@/types/characterOptions';
import type { ClassDetail, ClassListRow, SubclassListRow } from '@/types/classes';
import { BigStepper, CARD, DotList, SECTION, SECTION_LABEL, Tile } from './ui';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';
import RuleText from '@/components/ui/RuleText';

export const SHORT: Record<Ability, string> = { strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA' };
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const contains = (name: string, search: string) => name.toLowerCase().includes(search.trim().toLowerCase());
const firstSentence = (text: string | undefined) => (text ?? '').replace(/\s+/g, ' ').match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? '';

/** The SRD classes' marks, drawn for Mistwarden: an icon and its ring's colour. */
const CLASS_MARKS: Record<string, { icon: string; ring: string }> = {
  barbarian: { icon: 'M6 21 18 9M14 3c3 0 7 4 7 7l-4 1-4-4z', ring: '#e05a4f' },
  bard: { icon: 'M14 4l6 6M9 11a5 5 0 1 0 4 4l5-5-4-4z', ring: '#e07ab8' },
  cleric: { icon: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v3M12 20v3M1 12h3M20 12h3', ring: '#e8c45a' },
  druid: { icon: 'M5 19c0-9 6-14 15-14 0 9-5 15-14 15M5 19l7-7', ring: '#5bbf7a' },
  fighter: { icon: 'M20 3v4L9 18l-3-3L17 4zM5 16l3 3M3 21l3-3', ring: '#9aa3b5' },
  monk: { icon: 'M7 11V6a2 2 0 0 1 4 0v4M11 9V5a2 2 0 0 1 4 0v5M15 10V7a2 2 0 0 1 4 0v6c0 4-3 8-7 8s-6-2-7-5l-1-3a2 2 0 0 1 3-2z', ring: '#4fc0b0' },
  paladin: { icon: 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z', ring: '#f0d98a' },
  ranger: { icon: 'M5 3c8 2 14 8 16 16M5 3l14 14M5 3v6M5 3h6', ring: '#8fb85a' },
  rogue: { icon: 'M14 3l7 7-9 9-3-3zM9 16l-6 6', ring: '#8d8b96' },
  sorcerer: { icon: 'M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-6 1-9z', ring: '#e8774a' },
  warlock: { icon: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', ring: '#a06ee0' },
  wizard: { icon: 'M12 2 6 20h12L12 2zM9 14h6', ring: '#5b9be0' },
};
/** The SRD species' marks, all in the species green (origin colour coding). */
const SPECIES_RING = '#5bbf7a';
const SPECIES_MARKS: Record<string, { icon: string; ring: string }> = {
  dragonborn: { icon: 'M3 20c4-1 7-4 8-9 2 3 5 4 10 4-3-5-7-11-10-12-1 5-4 9-8 17z', ring: SPECIES_RING },
  dwarf: { icon: 'M14 4l6 6-3 3-6-6zM11 7l-8 8 3 3 8-8', ring: SPECIES_RING },
  elf: { icon: 'M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z', ring: SPECIES_RING },
  gnome: { icon: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2', ring: SPECIES_RING },
  'half-elf': { icon: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18', ring: SPECIES_RING },
  'half-orc': { icon: 'M7 4c0 8 2 12 5 14M17 4c0 8-2 12-5 14M7 13h10', ring: SPECIES_RING },
  halfling: { icon: 'M8 13c-2 0-3 2-3 4s1 3 3 3 3-1 3-3-1-4-3-4zM16 3c-2 0-3 2-3 4s1 3 3 3 3-1 3-3-1-4-3-4z', ring: SPECIES_RING },
  human: { icon: 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 4-7 8-7s8 3 8 7', ring: SPECIES_RING },
  aarakocra: { icon: 'M20 4C10 4 5 10 5 17M20 4c0 8-6 13-14 13M5 17l-2 4M10 14h5', ring: SPECIES_RING },
  aasimar: { icon: 'M7 5a5 2 0 1 0 10 0 5 2 0 1 0-10 0zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM5 22c0-3 3-5 7-5s7 2 7 5', ring: SPECIES_RING },
  bugbear: { icon: 'M5 4c2 5 2 11 0 16M12 4c2 5 2 11 0 16M19 4c2 5 2 11 0 16', ring: SPECIES_RING },
  centaur: { icon: 'M5 21c-1-8 0-17 7-17s8 9 7 17M5 17h3M16 17h3', ring: SPECIES_RING },
  changeling: { icon: 'M4 5c5 2 11 2 16 0v7c0 5-4 8-8 8s-8-3-8-8zM8 11h2M14 11h2M9 15c2 1.5 4 1.5 6 0', ring: SPECIES_RING },
  dhampir: { icon: 'M6 4h12c0 7-3 11-6 17-3-6-6-10-6-17z', ring: SPECIES_RING },
  firbolg: { icon: 'M12 21V10M12 10c-5 0-7-4-7-7 5 0 7 3 7 7zM12 14c4 0 7-3 7-6-4 0-7 2-7 6z', ring: SPECIES_RING },
  genasi: { icon: 'M3 8h11a3 3 0 1 0-3-3M3 13h16a3 3 0 1 1-3 3M3 18h8', ring: SPECIES_RING },
  gith: { icon: 'M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10z', ring: SPECIES_RING },
  goblin: { icon: 'M2 5l8 4c4 0 8 2 8 7 0 3-2 5-5 5s-5-2-5-5M13 13h2', ring: SPECIES_RING },
  goliath: { icon: 'M2 20 9 6l4 7 3-4 6 11z', ring: SPECIES_RING },
  hexblood: { icon: 'M12 2l9 5v10l-9 5-9-5V7zM12 8l4 7H8z', ring: SPECIES_RING },
  hobgoblin: { icon: 'M4 14a8 8 0 0 1 16 0v3H4zM12 6v5M4 17v3h16v-3', ring: SPECIES_RING },
  kalashtar: { icon: 'M12 4c3 3 3 9 0 14-3-5-3-11 0-14zM4 9c4 0 7 3 8 9M20 9c-4 0-7 3-8 9', ring: SPECIES_RING },
  kenku: { icon: 'M3 7c10 0 17 3 18 10H9c-3 0-6-3-6-10zM9 12h12', ring: SPECIES_RING },
  kobold: { icon: 'M7 3l2 6M17 3l-2 6M6 9h12l-2 8-4 4-4-4zM10 14h.01M14 14h.01', ring: SPECIES_RING },
  lizardfolk: { icon: 'M3 7a3 3 0 0 0 6 0M9 7a3 3 0 0 0 6 0M15 7a3 3 0 0 0 6 0M6 13a3 3 0 0 0 6 0M12 13a3 3 0 0 0 6 0M3 19a3 3 0 0 0 6 0M9 19a3 3 0 0 0 6 0M15 19a3 3 0 0 0 6 0', ring: SPECIES_RING },
  loxodon: { icon: 'M8 6a4 4 0 0 0-5 5c0 4 2 6 5 6M16 6a4 4 0 0 1 5 5c0 4-2 6-5 6M8 4h8v9c0 3 0 4-2 6s-2-2-2-3M10 9h.01M14 9h.01', ring: SPECIES_RING },
  minotaur: { icon: 'M4 3c-1 5 1 8 5 9h6c4-1 6-4 5-9M9 12v5a3 3 0 0 0 6 0v-5M10 16h.01M14 16h.01', ring: SPECIES_RING },
  orc: { icon: 'M3 14c0 5 4 7 9 7s9-2 9-7M8 15V5l2 7M16 15V5l-2 7', ring: SPECIES_RING },
  reborn: { icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M9 7h3M12 11h3M9 15h3', ring: SPECIES_RING },
  shifter: { icon: 'M5 10a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0zM8.5 6a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0zM12.5 6a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0zM16 10a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0zM12 12c-3 0-5 3-5 5s2 3 5 3 5-1 5-3-2-5-5-5z', ring: SPECIES_RING },
  'simic hybrid': { icon: 'M8 3c0 6 8 6 8 9s-8 3-8 9M16 3c0 6-8 6-8 9s8 3 8 9M9.5 6h5M9.5 18h5', ring: SPECIES_RING },
  tabaxi: { icon: 'M4 20V5l5 4h6l5-4v15zM9 14h.01M15 14h.01M11 17l1 1 1-1', ring: SPECIES_RING },
  tortle: { icon: 'M3 15a9 8 0 0 1 18 0zM12 7v8M7 10l2 5M17 10l-2 5M5 18h14', ring: SPECIES_RING },
  triton: { icon: 'M2 9c3-3 5 3 8 0s5 3 8 0 3 0 4 0M2 15c3-3 5 3 8 0s5 3 8 0 3 0 4 0', ring: SPECIES_RING },
  vedalken: { icon: 'M3 12c3-5 8-6 12-4l6-3v14l-6-3c-4 2-9 1-12-4zM8 11h.01', ring: SPECIES_RING },
  warforged: { icon: 'M13 2 4 14h7l-1 8 9-12h-7z', ring: SPECIES_RING },
  'yuan-ti pureblood': { icon: 'M5 20c7 1 13-1 13-5s-10-2-10-6c0-3 3-5 6-4M14 5l4 1-3 3', ring: SPECIES_RING },
  tiefling: { icon: 'M6 3c0 5 2 8 6 8s6-3 6-8M12 11v10M8 17h8', ring: SPECIES_RING },
};
const OWN_MARK = { icon: 'M12 5v14M5 12h14', ring: 'rgb(var(--rgb-brand))' };
/** Any library species without a mark of its own: the step tab's symbol in the species green. */
const SPECIES_FALLBACK = { icon: 'M12 3c3 3 5 6 5 9a5 5 0 0 1-10 0c0-3 2-6 5-9z', ring: SPECIES_RING };
// A scroll (lucide's scroll-text, ISC), in the background pink.
const BACKGROUND_MARK = { icon: 'M15 12h-5M15 8h-5M19 17V5a2 2 0 0 0-2-2H4M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3', ring: '#e07ab8' };
type Mark = { icon: string; ring: string };
const mark = (name: string, fallback: Mark) => CLASS_MARKS[name.toLowerCase()] ?? SPECIES_MARKS[name.toLowerCase()] ?? fallback;
const PILL = 'inline-flex h-[18px] shrink-0 items-center rounded-md border border-ink/18 px-1.5 text-[11px] font-bold tracking-[.03em] text-brand-ink';

function Ring({ name, size, fallback }: { name: string; size: 36 | 40 | 52; fallback?: Mark }) {
  const m = mark(name, fallback ?? OWN_MARK);
  return (
    <span aria-hidden="true" className="grid shrink-0 place-items-center rounded-full"
      style={{ width: size, height: size, background: 'radial-gradient(circle at 50% 40%,var(--color-disc-centre),var(--color-disc-edge))', boxShadow: `inset 0 0 0 ${size === 52 ? 3 : 2}px ${m.ring}` }}>
      <svg width={size / 2} height={size / 2} viewBox="0 0 24 24" fill="none" stroke="var(--color-disc-glyph)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={m.icon} /></svg>
    </span>
  );
}

/** A list row's ring: 36 px on a phone, 40 above. */
const rowRing = (name: string, fallback?: Mark) => (
  <><span className="sm:hidden"><Ring name={name} size={36} fallback={fallback} /></span><span className="max-sm:hidden"><Ring name={name} size={40} fallback={fallback} /></span></>
);

/** A class's main abilities: the SRD's multiclass prerequisites, else its spellcasting ability. */
function primary(row: ClassListRow): string[] {
  const p = PREREQUISITES[row.name.toLowerCase()];
  if (p?.any) return [p.any.map((a) => SHORT[a]).join('/')];
  if (p?.all) return p.all.map((a) => SHORT[a]);
  return row.progression.spellcastingAbility ? [SHORT[row.progression.spellcastingAbility]] : [];
}

/** The search box and the "+" for one of the player's own, the "+" opening a name field below. */
function SearchRow({ noun, search, onSearch, onOwn, ownFields }: {
  noun: string; search: string; onSearch: (s: string) => void; onOwn: (name: string, extra?: number) => void; ownFields?: 'hitDie';
}) {
  const [own, setOwn] = useState<string | null>(null);
  const [hitDie, setHitDie] = useState(8);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <label className="relative block flex-1">
          <span className="sr-only">Search {noun}</span>
          <Search className="pointer-events-none absolute left-3.5 top-3.5 z-10 size-4 text-ink-muted" aria-hidden="true" />
          <Input value={search} onChange={(e) => onSearch(e.target.value)} placeholder={`Search ${noun}…`} className="h-11 rounded-[10px] bg-surface pl-10 text-base" />
        </label>
        <button type="button" aria-label={`Create a custom ${noun.replace(/(e?s)$/, '')}`} title={`Create a custom ${noun.replace(/(e?s)$/, '')}`}
          aria-expanded={own !== null} onClick={() => setOwn(own === null ? '' : null)}
          className="grid size-11 shrink-0 place-items-center rounded-[10px] border border-ink/12 bg-surface hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand">
          <Plus className="size-[18px]" aria-hidden="true" />
        </button>
      </div>
      {own !== null && (
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (own.trim()) { onOwn(own.trim(), hitDie); setOwn(null); } }}>
          <Input autoFocus value={own} onChange={(e) => setOwn(e.target.value)} maxLength={60} aria-label={`Name of your own ${noun.replace(/(e?s)$/, '')}`}
            placeholder={`Your own ${noun === 'species' ? noun : noun.replace(/(e?s)$/, '')}`} className="h-11 flex-1 rounded-[10px]" />
          {ownFields === 'hitDie' && (
            <Select aria-label="Hit die" value={hitDie} onChange={(e) => setHitDie(Number(e.target.value))} className="min-h-11! w-24 rounded-[10px]">
              {[6, 8, 10, 12].map((d) => <option key={d} value={d}>d{d}</option>)}
            </Select>
          )}
          <Button type="submit" disabled={!own.trim()} className="h-11 rounded-[10px]">Use</Button>
        </form>
      )}
    </div>
  );
}

/**
 * A row of a list: 2-px border, the chosen one in the brand colour; name, its line ~6 px below.
 * `more` (subspecies): a right-hand column in a card of 448 px and more, else a third line (kept when empty, so all rows match).
 */
function OptionRow({ selected, name, line, more, onClick, lead }: { selected: boolean; name: string; line: React.ReactNode; more?: string; onClick: () => void; lead?: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick}
      className={cn('flex min-h-[60px] w-full items-center gap-2.5 rounded-xl border-2 px-2.5 py-2 text-left focus-visible:outline-2 focus-visible:outline-brand',
        selected ? 'border-brand bg-brand/12' : 'border-ink/12 bg-surface hover:bg-ink/5')}>
      {lead}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-semibold leading-5 text-ink">{name}</span>
        <span className="mt-1.5 flex min-h-[18px] min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap text-[13px] leading-4 text-ink-muted">{line}</span>
        {more !== undefined && <span className="mt-1 min-h-[18px] text-[13px] leading-[18px] text-ink-muted min-[1400px]:hidden">{more}</span>}
      </span>
      {more !== undefined && (
        // From 1400 px the cards are wide enough for a subspecies column (a container query let the grid size rows before the text wrapped). A divider only beside subspecies; the column keeps its width either way, so names and pills line up.
        <span className={cn('flex shrink-0 basis-1/2 items-center self-stretch pl-2.5 text-[13px] leading-[18px] text-ink-muted max-[1399px]:hidden', more && 'border-l border-hairline')}>{more}</span>
      )}
      <ChevronRight className="size-4 shrink-0 text-ink-muted sm:hidden" aria-hidden="true" />
    </button>
  );
}

/** The chosen one's details: beside the list from 1024 px, below it under that. */
export function Aside({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <aside aria-label={label} className={cn(CARD, 'flex flex-col gap-3 p-4 lg:w-[340px] lg:shrink-0 lg:overflow-y-auto xl:w-[380px]', className)}>
      {children}
    </aside>
  );
}

function AsideHead({ ring, title, sub }: { ring?: React.ReactNode; title: string; sub: string }) {
  return (
    <div className="flex items-center gap-3">
      {ring}
      <div className="min-w-0 flex-1">
        <div className={cn('break-words leading-6', CARD_TITLE_CLASS)}>{title}</div>
        <div className="mt-1.5 truncate text-[13px] text-ink-muted">{sub}</div>
      </div>
    </div>
  );
}

const bonuses = (list: Array<{ ability: Ability; value: number }>) => list.map((b) => `${SHORT[b.ability]} ${b.value >= 0 ? '+' : ''}${b.value}`).join(' · ');

export interface OriginStepProps {
  state: BuilderState;
  set: (patch: Partial<BuilderState>) => void;
}

/** A species row's numbers as pills: bonuses (all six +1 folded to "+1 all") and speed; its subspecies wrap on the line below. */
function SpeciesLine({ s }: { s: SpeciesRow }) {
  const list = s.data.abilityBonuses;
  const all = list.length === 6 && list.every((b) => b.value === list[0].value);
  const pills = all ? [`${list[0].value >= 0 ? '+' : ''}${list[0].value} all`] : list.map((b) => `${SHORT[b.ability]} ${b.value >= 0 ? '+' : ''}${b.value}`);
  if (s.data.abilityChoices) pills.push(`+1 ×${s.data.abilityChoices}`);
  if (s.data.flexibleAbilities) pills.push('+2 +1 any');
  return (
    <>
      {pills.map((p) => <span key={p} className={PILL}>{p}</span>)}
      {s.data.speed ? <b className="ml-1 shrink-0 font-semibold text-ink first:ml-0">{s.data.speed} ft.</b> : null}
    </>
  );
}

export function SpeciesStep({ state, set, species }: OriginStepProps & { species: SpeciesRow[] }) {
  const [search, setSearch] = useState('');
  const row = species.find((s) => s.id === state.species?.id);
  const numbers = speciesNumbers(row, state.species?.subspecies);
  const choose = (s: SpeciesRow) => set({ species: { name: s.name, id: s.id, subspecies: s.data.subspecies.find((x) => !x.replacesAbilityBonuses)?.name }, speciesChoices: [], speciesSkills: [], speciesFeats: [], customOrigin: null });
  return (
    <div className="flex flex-1 flex-col gap-4 lg:min-h-0 lg:flex-row">
      <section className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1">
        <SearchRow noun="species" search={search} onSearch={setSearch} onOwn={(name) => set({ species: { name }, speciesChoices: [], speciesSkills: [], speciesFeats: [] })} />
        {/* The scroll box wraps the grid, so the grid itself has no fixed height and its rows size to their cards. */}
        <div className="lg:min-h-0 lg:overflow-y-auto">
        <div className="grid grid-cols-1 auto-rows-[minmax(4.5rem,auto)] content-start gap-2 sm:grid-cols-2">
          {species.filter((s) => contains(s.name, search)).map((s) => (
            <OptionRow key={s.id} selected={s.id === row?.id} name={s.name} onClick={() => choose(s)}
              lead={rowRing(s.name, SPECIES_FALLBACK)}
              line={<SpeciesLine s={s} />} more={s.data.subspecies.map((x) => x.name).join(', ')} />
          ))}
          {state.species && !row && <OptionRow selected name={state.species.name} line="Your own species" lead={rowRing(state.species.name)} onClick={() => undefined} />}
        </div>
        </div>
      </section>
      <Aside label="Selected species">
        {!state.species ? <p className="text-sm text-ink-muted">Choose a species, or add your own with +.</p> : (
          <>
            <AsideHead ring={<Ring name={state.species.name} size={52} fallback={row ? SPECIES_FALLBACK : undefined} />} title={state.species.subspecies || state.species.name} sub={row ? [row.data.size, state.species.subspecies ? row.name : ''].filter(Boolean).join(' · ') || 'Species' : 'Your own species'} />
            {row && (
              <>
                <div className="grid grid-cols-3 gap-1.5">
                  <Tile label="Size" icon={Ruler} value={row.data.size ?? '—'} />
                  <Tile label="Speed" icon={Footprints} value={row.data.speed ? `${row.data.speed} ft` : '—'} />
                  <Tile label="Darkvision" icon={Moon} value={numbers.darkvision ? `${numbers.darkvision} ft` : '—'} />
                </div>
                {row.data.subspecies.length > 0 && (
                  <label className="flex flex-col gap-1.5 text-[13px] text-ink-muted">Subspecies
                    <Select value={state.species.subspecies ?? ''} onChange={(e) => set({ species: { ...state.species!, subspecies: e.target.value || undefined }, speciesChoices: [], speciesSkills: [], speciesFeats: [] })} className="min-h-11! rounded-[10px]">
                      <option value="">None</option>
                      {row.data.subspecies.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
                    </Select>
                  </label>
                )}
                <div className={SECTION}>
                  <div className={SECTION_LABEL}>Ability scores</div>
                  <p className="mt-1.5 text-[0.875rem] text-ink-muted">{[bonuses(numbers.abilityBonuses), numbers.abilityChoices ? `+1 to ${numbers.abilityChoices} of your choice` : '', numbers.flexibleAbilities ? '+2 and +1, or +1 to three, of your choice' : ''].filter(Boolean).join(' · ') || 'None'}</p>
                </div>
                {numbers.traits.length > 0 && (
                  <div className={SECTION}>
                    <div className={SECTION_LABEL}>Traits</div>
                    <div className="mt-1.5">
                      <DotList items={numbers.traits.map((t) => ({
                        key: t, origin: 'species',
                        children: <><b className="text-brand-ink">{t}.</b> <span><RuleText text={firstSentence(featureText(row.featureTexts, t)) || (row.featureTexts ? '' : 'Text in the character options.')} /></span></>,
                      }))} />
                    </div>
                  </div>
                )}
                <div className={cn(SECTION, 'text-[0.875rem] leading-[1.45] text-ink-muted')}>
                  <div className={SECTION_LABEL}>Languages</div>
                  {[numbers.languages.join(', '), numbers.languageChoices ? `${numbers.languageChoices} of your choice` : ''].filter(Boolean).join(' · ') || 'None'}
                </div>
              </>
            )}
          </>
        )}
      </Aside>
    </div>
  );
}

export function ClassStep({ state, set, classes, subclasses, detail }: OriginStepProps & { classes: ClassListRow[]; subclasses: SubclassListRow[]; detail: ClassDetail | undefined }) {
  const [search, setSearch] = useState('');
  const row = classes.find((c) => c.id === state.cls?.id);
  const level = state.cls?.level ?? 1;
  const prog = (detail?.id === row?.id ? detail : row)?.progression;
  const own = subclasses.filter((s) => row && sameName(s.className, row.name));
  const choose = (c: ClassListRow) => set({ cls: { name: c.name, id: c.id, level, hitDie: c.progression.hitDie }, classSkills: [], equipmentChoices: [], spells: [] });
  const features = prog?.levels[0]?.features ?? [];
  const caster = prog ? { full: 'Full spellcaster', half: 'Half spellcaster', 'half-up': 'Half spellcaster', third: 'Third spellcaster', pact: 'Pact spellcaster', none: 'No spellcasting' }[prog.casterKind] : '';
  const skills = prog?.skillChoices;
  return (
    <div className="flex flex-1 flex-col gap-4 lg:min-h-0 lg:flex-row">
      <section className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1">
        <SearchRow noun="classes" search={search} onSearch={setSearch} ownFields="hitDie"
          onOwn={(name, hitDie) => set({ cls: { name, level, hitDie: hitDie ?? 8 }, classSkills: [], equipmentChoices: [], spells: [] })} />
        <div className="grid grid-cols-1 content-start gap-2 sm:grid-cols-3 xl:grid-cols-4 lg:min-h-0 lg:overflow-y-auto">
          {classes.filter((c) => contains(c.name, search)).map((c) => {
            const selected = c.id === row?.id;
            return (
              <button key={c.id} type="button" aria-pressed={selected} onClick={() => choose(c)}
                className={cn('flex min-h-[60px] items-center gap-2.5 rounded-xl border-2 px-2.5 py-2 text-left sm:h-16 sm:py-0 xl:h-[72px] focus-visible:outline-2 focus-visible:outline-brand',
                  selected ? 'border-brand bg-brand/12' : 'border-ink/12 bg-surface hover:bg-ink/5')}>
                <span className="sm:hidden"><Ring name={c.name} size={36} /></span>
                <span className="max-sm:hidden"><Ring name={c.name} size={40} /></span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-semibold leading-5 text-ink">{c.name}</span>
                  <span className="mt-1.5 flex items-center gap-1">
                    <b className="inline-flex h-[18px] w-[30px] items-center text-[13px] text-ink">d{c.progression.hitDie}</b>
                    {primary(c).map((a) => (
                      <span key={a} className="inline-flex h-[18px] items-center rounded-md border border-ink/18 px-1.5 text-[11px] font-bold tracking-[.03em] text-brand-ink">{a}</span>
                    ))}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-ink-muted sm:hidden" aria-hidden="true" />
              </button>
            );
          })}
          {state.cls && !row && (
            <div className="flex min-h-[60px] items-center gap-2.5 rounded-xl border-2 border-brand bg-brand/12 px-2.5 sm:h-16 xl:h-[72px]">
              <Ring name={state.cls.name} size={40} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-semibold text-ink">{state.cls.name}</span>
                <span className="mt-1.5 text-[13px] font-bold text-ink">d{state.cls.hitDie}</span>
              </span>
            </div>
          )}
        </div>
      </section>
      <Aside label="Selected class" className="md:max-lg:grid md:max-lg:grid-cols-2 md:max-lg:gap-x-5">
        {!state.cls ? <p className="text-sm text-ink-muted md:max-lg:col-span-2">Choose a class, or add your own with +.</p> : (
          <>
            <div className="md:max-lg:col-span-2">
              <AsideHead ring={<Ring name={state.cls.name} size={52} />} title={state.cls.name}
                sub={prog ? [caster, prog.spellcastingAbility ? SHORT[prog.spellcastingAbility] : ''].filter(Boolean).join(' · ') : 'Your own class'} />
            </div>
            <div className="grid grid-cols-3 gap-1.5 md:max-lg:col-span-2">
              <Tile label="Hit die" icon={Dices} value={`d${state.cls.hitDie}`} />
              <Tile label="Primary" icon={Star} value={row ? primary(row).join(' · ') || '—' : '—'} />
              <Tile label="Saves" icon={ShieldCheck} value={prog?.savingThrows.map((a) => SHORT[a]).join(' · ') || '—'} />
            </div>
            {prog && (
              <>
                <div className={SECTION}>
                  <div className={SECTION_LABEL}>Level 1</div>
                  <ul className="mt-1.5 flex flex-col gap-1.5 text-[0.875rem] leading-[1.4]">
                    {features.map((f) => (
                      <li key={f} className="line-clamp-2"><b className="text-brand-ink">{f}.</b> <span className="text-ink-muted"><RuleText text={firstSentence(featureText(detail?.featureTexts, f))} /></span></li>
                    ))}
                    {prog.subclassTitle && <li><b className="text-brand-ink">Subclass</b> <span className="text-ink-muted">from level {prog.subclassLevel} ({prog.subclassTitle}).</span></li>}
                  </ul>
                </div>
                <div className={cn(SECTION, 'text-[0.875rem] leading-[1.4] text-ink-muted')}>
                  <div className={SECTION_LABEL}>Proficient with</div>
                  {[prog.proficiencies?.armor, prog.proficiencies?.weapons, skills ? `${skills.count} skills from ${skills.from.length || 'any'}` : ''].filter(Boolean).join(' · ') || '—'}
                </div>
              </>
            )}
            <div className="flex-1 max-lg:hidden" />
            <div className={cn(SECTION, 'flex flex-col gap-3 pt-2.5 md:max-lg:col-span-2 md:max-lg:items-center')}>
              <div className="w-full md:max-lg:w-auto md:max-lg:[&_.grid]:grid-cols-[52px_160px_52px]">
                <BigStepper label="Starting level" value={level} min={1} max={20} onChange={(n) => set({ cls: { ...state.cls!, level: n } })}
                  note={`Proficiency +${proficiencyBonusForLevel(level)} · ${xpText(XP_BY_LEVEL[level - 1])} XP`} />
              </div>
              {prog && level >= prog.subclassLevel && (
                <label className="flex w-full flex-col gap-1.5 text-[13px] text-ink-muted">{prog.subclassTitle ?? 'Subclass'}
                  <Select value={state.cls.subclass ?? ''} onChange={(e) => set({ cls: { ...state.cls!, subclass: e.target.value || undefined } })} className="min-h-11! rounded-[10px]">
                    <option value="">Choose later</option>
                    {own.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                  </Select>
                </label>
              )}
            </div>
          </>
        )}
      </Aside>
    </div>
  );
}

/** "2 skills of your choice", or nothing for a background without a choice. */
const skillChoiceText = (d: BackgroundData) => (d.skillChoices ? `${d.skillChoices.count} skill${d.skillChoices.count === 1 ? '' : 's'} of your choice` : '');

export function BackgroundStep({ state, set, backgrounds, numbers }: OriginStepProps & { backgrounds: BackgroundRow[]; numbers: SpeciesNumbers }) {
  const [search, setSearch] = useState('');
  const row = backgrounds.find((b) => b.id === state.background?.id);
  const d = row?.data;
  const picks = backgroundSkillPicks(state, numbers, row);
  return (
    <div className="flex flex-1 flex-col gap-4 lg:min-h-0 lg:flex-row">
      <section className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1">
        <SearchRow noun="backgrounds" search={search} onSearch={setSearch} onOwn={(name) => set({ background: { name }, backgroundSkills: [] })} />
        <div className="grid grid-cols-1 content-start gap-2 sm:grid-cols-2 lg:min-h-0 lg:overflow-y-auto">
          {backgrounds.filter((b) => contains(b.name, search)).map((b) => (
            <OptionRow key={b.id} selected={b.id === row?.id} name={b.name} lead={rowRing(b.name, BACKGROUND_MARK)} onClick={() => set({ background: { name: b.name, id: b.id }, gold: null, backgroundSkills: [] })}
              line={[b.data.skills.join(', '), skillChoiceText(b.data), b.data.feature].filter(Boolean).join(' · ')} />
          ))}
          {state.background && !row && <OptionRow selected name={state.background.name} line="Your own background" lead={rowRing(state.background.name)} onClick={() => undefined} />}
        </div>
      </section>
      <Aside label="Selected background">
        {!state.background ? <p className="text-sm text-ink-muted">Choose a background, or add your own with +.</p> : (
          <>
            <AsideHead ring={<Ring name={state.background.name} size={52} fallback={row ? BACKGROUND_MARK : undefined} />} title={state.background.name} sub={row ? 'Background' : 'Your own background'} />
            {d && (
              <>
                <div className="grid grid-cols-3 gap-1.5">
                  <Tile label="Skills" icon={Star} value={d.skills.length + (d.skillChoices?.count ?? 0)} />
                  <Tile label="Languages" icon={ELEMENT_LUCIDE.languages} value={d.languages.length + (d.languageChoices ?? 0)} />
                  <Tile label="Gold" icon={Coins} value={d.gold ? `${d.gold} gp` : '—'} />
                </div>
                <div className={cn(SECTION, 'text-[0.875rem] leading-[1.45] text-ink-muted')}>
                  <div className={SECTION_LABEL}>Proficient with</div>
                  {[d.skills.join(', '), skillChoiceText(d), d.tools.join(', '), d.languageChoices ? `${d.languageChoices} languages of your choice` : d.languages.join(', ')].filter(Boolean).join(' · ') || '—'}
                </div>
                {d.skillChoices && (
                  <div className={cn(SECTION, 'flex flex-col gap-2')}>
                    <div className={SECTION_LABEL}>Choose {d.skillChoices.count === 1 ? 'a skill' : `${d.skillChoices.count} skills`}</div>
                    {Array.from({ length: d.skillChoices.count }, (_, i) => {
                      const value = picks.includes(state.backgroundSkills[i] ?? '') ? state.backgroundSkills[i] : '';
                      return (
                        <Select key={i} aria-label={`Background skill ${i + 1} of ${d.skillChoices!.count}`} value={value}
                          onChange={(e) => { const next = [...state.backgroundSkills]; next[i] = e.target.value; set({ backgroundSkills: next }); }}
                          className={cn('h-11 rounded-[10px] border-2 border-damage-ink/60', !value && 'border-dashed')}>
                          <option value="">Choose a skill…</option>
                          {backgroundSkillOptions(state, numbers, row, i).map((s) => <option key={s} value={s}>{s}</option>)}
                        </Select>
                      );
                    })}
                  </div>
                )}
                {d.feature && (
                  <div className={SECTION}>
                    <div className={SECTION_LABEL}>Feature</div>
                    <p className="mt-1.5 text-[0.875rem] leading-[1.4]"><b className="text-brand-ink">{d.feature}.</b> <span className="text-ink-muted"><RuleText text={firstSentence(featureText(row.featureTexts, d.feature))} /></span></p>
                  </div>
                )}
                {d.equipment.length > 0 && (
                  <div className={SECTION}>
                    <div className={SECTION_LABEL}>Equipment</div>
                    <div className="mt-1.5"><DotList items={d.equipment.map((e, i) => ({ key: `${i}`, origin: 'background', children: e }))} /></div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </Aside>
    </div>
  );
}
