/**
 * SpellcastingBlock Component
 *
 * The sheet's Spells tab: the save DC and attack bonus as tiles, a filter,
 * then the cantrips and each spell level with its slots, the spells drawn as
 * the Library draws its rows. A spell linked to the Spell Library takes its
 * school's symbol, its range, area and duration and its casting cost from
 * there; one typed by hand shows its name and tags. Each row opens below
 * itself: the text, the library's details, Place area. Where the tab is
 * narrow, the cost and the tags move into the opened part.
 */

import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { fifthEditionSpellSaveDCBreakdown, fifthEditionSpellAttackBreakdown, fifthEditionSpellSaveDC, fifthEditionSpellAttackBonus, type Breakdown } from '@/utils/rules/fifthEdition';
import { SPELL_SLOTS_MAX } from '@/constants/sheetLimits';
import { libraryChanged } from '@/utils/libraryRows';
import { rangeInBrief, spellSymbol } from '@/utils/libraryRowContent';
import { areaInWords } from '@/utils/spells';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { castLevels, levelName, spendsOnCast } from '@/utils/sheetMechanics';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { cn } from '@/utils/cn';
import { PlaceSpellArea } from './PlaceSpellArea';
import { LibraryChangedNotice, useLibraryReadable, useLinkedSpells } from './LibraryLink';
import { CAP, EX, LINE_LABEL, ROW_META, ROW_NAME, ROW_PILL, SECTION_HEADING, SECTION_NOTE, SHEET_CHIP, SHEET_PILL, SHEET_PILL_OFF, SHEET_PILL_ON, SHEET_TILE, TILE_LABEL, TILE_NOTE, TILE_VALUE } from '../sheetStyle';
import type { SheetLive } from '../sheetLive';
import type {
  FifthEditionSpellcasting as Spellcasting,
  FifthEditionSpell as Spell,
  FifthEditionSpellSlot as SpellSlot,
} from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';

interface SpellcastingBlockProps {
  spellcasting: Spellcasting;
  /**
   * The whole sheet, so the save DC and attack bonus can be derived rather than
   * read from the stored copy. Both used to be typed in by hand and could sit
   * out of step with the proficiency bonus and ability that define them.
   */
  character?: unknown;
  /** The character's campaign, whose Spell Library a linked spell row reads; null for none. */
  campaignId?: string | null;
  /** The owner's and the GM's taps: slot gems and Cast. Absent, the tab is read-only. */
  live?: SheetLive;
}

/** A stored slot, or null when it is not one with a usable count. */
function readSlot(value: unknown): SpellSlot | null {
  if (typeof value !== 'object' || value === null) return null;
  const { total, expended } = value as Record<string, unknown>;
  if (typeof total !== 'number' || !Number.isFinite(total)) return null;
  return { total, expended: typeof expended === 'number' && Number.isFinite(expended) ? expended : 0 };
}

/** A slot's total and what is left of it, never fewer than none. */
function slotCount(slot: SpellSlot) {
  const total = Math.max(0, slot.total);
  return { total, left: Math.min(total, Math.max(0, total - slot.expended)) };
}

/** Every list is optional on the stored sheet; reading a missing one threw. */
const spellRows = (spellcasting: Spellcasting): Spell[] => (Array.isArray(spellcasting.spells) ? spellcasting.spells : []);
const typedCantrips = (spellcasting: Spellcasting): string[] => (Array.isArray(spellcasting.cantrips) ? spellcasting.cantrips : []);

/** For the tab's label: how many spells, and the slots left of all slots. */
export function spellCounts(spellcasting: Spellcasting | undefined): { spells: number; left: number; total: number } {
  if (!spellcasting) return { spells: 0, left: 0, total: 0 };
  const slots = Object.values(spellcasting.slots ?? {}).flatMap((stored) => {
    const slot = readSlot(stored);
    return slot ? [slotCount(slot)] : [];
  });
  return {
    spells: spellRows(spellcasting).length + typedCantrips(spellcasting).length,
    left: slots.reduce((sum, slot) => sum + slot.left, 0),
    total: slots.reduce((sum, slot) => sum + slot.total, 0),
  };
}

type Cost = 'action' | 'bonus' | 'reaction';
const COST_LABEL: Record<Cost, string> = { action: 'Action', bonus: 'Bonus', reaction: 'Reaction' };

/** "1 bonus action" → bonus; a longer casting time ("1 minute") has no cost of the three, and keeps its words. */
export function spellCost(castingTime: string | null | undefined): { cost: Cost | null; label: string } | null {
  const text = (castingTime ?? '').trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  if (/^1 bonus action/.test(lower)) return { cost: 'bonus', label: COST_LABEL.bonus };
  if (/^1 reaction/.test(lower)) return { cost: 'reaction', label: COST_LABEL.reaction };
  if (/^1 action/.test(lower)) return { cost: 'action', label: COST_LABEL.action };
  return { cost: null, label: text.split(',')[0] };
}

type Filter = 'all' | Cost | 'ritual' | 'concentration';

/** One row of the tab: a sheet spell, or a cantrip typed by name alone. */
interface Row { spell: Spell; linked: SpellSummary | null }

const ordinal = levelName;

/** "8 + prof 3 + Int 4": a breakdown's terms as the tile's note. */
function termsInBrief(value: Breakdown): string {
  return value.terms.map((term) => (term.label === 'Base' ? `${term.amount}`
    : `${term.label === 'Proficiency' ? 'prof' : term.label === 'Other' ? 'other' : term.label.slice(0, 3)} ${term.amount}`)).join(' + ');
}

const TAG = 'grid size-5 place-items-center rounded-full border border-ink/25 text-[11px] font-bold text-ink-secondary';

function Tags({ spell }: { spell: Spell }) {
  return (
    <>
      {spell.concentration && <span className={TAG} title="Concentration"><span aria-hidden="true" className={CAP}>C</span><span className="sr-only">Concentration</span></span>}
      {spell.ritual && <span className={TAG} title="Ritual"><span aria-hidden="true" className={CAP}>R</span><span className="sr-only">Ritual</span></span>}
    </>
  );
}

function CostPill({ linked }: { linked: SpellSummary | null }) {
  const cost = spellCost(linked?.castingTime);
  if (!cost) return null;
  return <span className={cn(ROW_PILL, 'w-19 bg-transparent px-1 text-(--sheet-accent)', cost.cost === 'reaction' && 'border-success-ink text-success-ink', cost.cost === 'bonus' && 'border-warning-ink text-warning-ink')}><span className={CAP}>{cost.label}</span></span>;
}

/** "Cast at": the levels a spell can go at with what is left, As ritual where it can, and the question suggest mode asks. */
function CastPicker({ spell, spellcasting, live, onClose }: { spell: Spell; spellcasting: Spellcasting; live: SheetLive; onClose: () => void }) {
  const [asking, setAsking] = useState<number | null>(null);
  const mode = spendsOnCast(live.slotsOnCast);
  const request = (slotLevel: number | null, spend: boolean) => {
    live.cast({ name: spell.name, spellLevel: spell.level, slotLevel, ritual: slotLevel === null, spend });
    onClose();
  };
  const choose = (level: number) => (mode === 'ask' ? setAsking(level) : request(level, mode === 'spend'));
  return (
    <div data-cast-picker className="@container mb-3 grid gap-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-3 text-sm text-ink">
      {asking === null ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className={LINE_LABEL}>Cast at</span>
            {spell.ritual && <button type="button" className={cn(SHEET_PILL, SHEET_PILL_ON)} onClick={() => request(null, false)}><span className={CAP}>As ritual</span></button>}
            <button type="button" className={cn(SHEET_CHIP, 'ml-auto')} onClick={onClose}><span className={CAP}>Cancel</span></button>
          </div>
          {/* The levels in one row of equal columns at any count: each the slot strip's gem with what is left under it (beside it from 34 rem). */}
          <div className="grid auto-cols-fr grid-flow-col gap-1">
            {castLevels({ spellcasting }, spell.level).map(({ level, left }) => {
              const blocked = mode !== 'leave' && left === 0;
              return (
                <button key={level} type="button" disabled={blocked} onClick={() => choose(level)}
                  aria-label={`Cast at ${levelName(level)}${mode === 'leave' ? '' : left === 0 ? ', no slot left' : `, ${left} left`}`}
                  className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border py-1 enabled:border-(--sheet-accent)/40 enabled:hover:bg-(--sheet-accent-bg) disabled:cursor-not-allowed disabled:border-ink/15 @min-[34rem]:flex-row @min-[34rem]:gap-1.5 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)">
                  <LevelGem level={level} left={mode === 'leave' || left > 0} />
                  {mode !== 'leave' && <span className={cn(EX, 'text-[13px] whitespace-nowrap tabular-nums')}><b className={cn('font-semibold', blocked ? 'text-ink-muted' : 'text-ink')}>{left}</b></span>}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className={LINE_LABEL}>Spend a {levelName(asking).replace(' level', '-level')} slot?</span>
          <button type="button" className={cn(SHEET_PILL, SHEET_PILL_ON)} onClick={() => request(asking, true)}><span className={CAP}>Spend slot</span></button>
          <button type="button" className={cn(SHEET_PILL, SHEET_PILL_OFF)} onClick={() => request(asking, false)}><span className={CAP}>Just log it</span></button>
          <button type="button" className={cn(SHEET_CHIP, 'ml-auto')} onClick={() => setAsking(null)}><span className={CAP}>Back</span></button>
        </div>
      )}
    </div>
  );
}

/** The mockup's Cast button (118 px by 32, 44 px high on a touch screen) and its 44 px chevron column, the same at every width. */
const CAST_BUTTON = 'inline-flex h-8 w-full items-center justify-center rounded-[9px] border border-ink/20 bg-ink/[.03] px-1 text-[13.5px] font-medium text-ink whitespace-nowrap transition-colors hover:bg-(--sheet-accent-bg) pointer-coarse:h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)';
const SPELL_EXPAND = 'grid size-11 place-items-center rounded-[10px] text-ink-secondary hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)';

const SpellRow: React.FC<Row & { campaignId?: string | null; live?: SheetLive; spellcasting: Spellcasting }> = ({ spell, linked, campaignId, live, spellcasting }) => {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const meta = [
    linked?.range ? rangeInBrief(linked.range) : null,
    linked?.area ? areaInWords(linked.area) : null,
    linked?.duration ? linked.duration.toLowerCase() : null,
    spell.level > 0 && !spell.prepared ? 'not prepared' : null,
  ].filter(Boolean).join(' · ');
  const hasTags = spell.ritual || spell.concentration;
  return (
    <li className="border-t border-ink/8">
      <div className={cn('grid min-h-16 items-center gap-x-3 py-2 [--chev:2.75rem]',
        // The Cast slot: 96 px on a phone, 118 px from 40 rem, a short separator before it.
        live ? 'grid-cols-[2.5rem_minmax(0,1fr)_1px_6rem_var(--chev)] @min-[40rem]:grid-cols-[2.5rem_minmax(0,1fr)_1px_5.25rem_3.25rem_1px_7.375rem_var(--chev)]'
          : 'grid-cols-[2.5rem_minmax(0,1fr)_var(--chev)] @min-[40rem]:grid-cols-[2.5rem_minmax(0,1fr)_1px_5.25rem_3.25rem_var(--chev)]')}>
        <SymbolDisc {...spellSymbol(linked?.school)} className="size-10" />
        <span className="min-w-0">
          <span className={cn(ROW_NAME, 'block italic', spell.level > 0 && !spell.prepared && 'text-ink-secondary')}>{spell.name}</span>
          {meta && <span className={cn(ROW_META, 'block')}>{meta}</span>}
        </span>
        <span aria-hidden="true" className="hidden h-7 w-px justify-self-center bg-ink/15 @min-[40rem]:block" />
        <span className="hidden justify-center @min-[40rem]:flex"><CostPill linked={linked} /></span>
        <span className="hidden justify-center gap-1 @min-[40rem]:flex"><Tags spell={spell} /></span>
        {live && <span aria-hidden="true" className="h-7 w-px justify-self-center bg-ink/15" />}
        {live && (
          <button type="button" aria-expanded={spell.level > 0 ? picking : undefined} aria-label={`Cast ${spell.name}`} className={cn(CAST_BUTTON, picking && 'border-(--sheet-accent) bg-(--sheet-accent-bg)')}
            onClick={() => (spell.level === 0
              ? live.cast({ name: spell.name, spellLevel: 0, slotLevel: null, ritual: false, spend: false })
              : setPicking(!picking))}>
            <span className={CAP}>{spell.level > 0 && spell.ritual ? 'Cast · Ritual' : 'Cast'}</span>
          </button>
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Details of ${spell.name}`}
          onClick={() => setOpen(!open)}
          className={cn(SPELL_EXPAND, open && 'bg-ink/10')}
        >
          <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>
      {live && picking && <CastPicker spell={spell} spellcasting={spellcasting} live={live} onClose={() => setPicking(false)} />}
      {open && (
        <div className="mb-3 space-y-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-3 text-sm text-ink">
          {(spellCost(linked?.castingTime) || hasTags) && (
            <div className="flex items-center gap-2 @min-[40rem]:hidden"><CostPill linked={linked} /><Tags spell={spell} /></div>
          )}
          {spell.description && <p className="whitespace-pre-wrap">{spell.description}</p>}
          {linked && libraryChanged(spell, linked) && <LibraryChangedNotice name={spell.name} />}
          {linked && <div className="-mx-3.5 -mb-3"><SpellDetails campaignId={campaignId ?? null} spell={linked} /></div>}
          {!spell.description && !linked && <p className="text-ink-muted">No description.</p>}
          <PlaceSpellArea name={spell.name} spellId={spell.librarySpellId} resolved={linked} />
        </div>
      )}
    </li>
  );
};

/** A slot: the mockup's gem, filled in the accent with its facets while it is left, an outline once used. */
const GEM_PATH = 'M7 1 13 5.5 7 15 1 5.5Z';
const GEM_EDGE = 'stroke-[color-mix(in_srgb,var(--sheet-accent),white_35%)]';
export function SlotGem({ left, slotMark = false }: { left: boolean; slotMark?: boolean }) {
  return (
    <svg viewBox="0 0 14 16" aria-hidden="true" data-slot={slotMark ? (left ? 'left' : 'used') : undefined} className="h-4.5 w-4 shrink-0">
      <path d={GEM_PATH} strokeLinejoin="round"
        className={left ? `fill-(--sheet-accent) ${GEM_EDGE}` : 'fill-none stroke-(--sheet-accent)/50'} strokeWidth={left ? 1 : 1.3} />
      {left && <path d="M1 5.5H13M4.3 5.5 7 1 9.7 5.5 7 15 4.3 5.5Z" className="fill-none stroke-[#1c1c20]/35" strokeWidth="1" />}
    </svg>
  );
}

/** One gem per slot up to the most a sheet saves; a total above that, stored before the limit, as a count alone. */
const gems = (total: number, left: number, slotMark = false, onTap?: (use: boolean) => void, level?: number) =>
  total <= SPELL_SLOTS_MAX ? Array.from({ length: total }, (_, i) => (onTap ? (
    // A gem to tap: a slot left is marked used, a used one is free again. 28 px with a mouse, 44 px on a touch screen.
    <button key={i} type="button" onClick={() => onTap(i < left)} aria-label={`Level ${level} slot ${i + 1} of ${total}, ${i < left ? 'left: mark it used' : 'used: free it'}`}
      className="grid size-7 place-items-center rounded-lg hover:bg-(--sheet-accent-bg) pointer-coarse:size-11 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)">
      <SlotGem left={i < left} slotMark={slotMark} />
    </button>
  ) : <SlotGem key={i} left={i < left} slotMark={slotMark} />)) : null;

function Slots({ slot, level, live }: { slot: SpellSlot; level: number; live?: SheetLive }) {
  const { total, left } = slotCount(slot);
  return (
    <span className={cn('inline-flex flex-wrap items-center justify-end', live ? 'gap-0' : 'gap-1')}>
      {gems(total, left, true, live && ((use) => live.markSlot(level, use)), level)}
      {/* Not x-height trimmed: the gem's mass is in its upper half, and the line box puts the words where the mockup does, on the gem's. */}
      <span className="ml-1.5 text-[12.5px] leading-[1.2] font-normal tracking-normal text-ink-secondary normal-case tabular-nums">{left} of {total} left</span>
    </span>
  );
}

/** The slot levels a sheet holds, lowest first, each with its count. */
function slotLevels(spellcasting: Spellcasting) {
  return Object.entries(spellcasting.slots ?? {}).flatMap(([level, stored]) => {
    const slot = readSlot(stored);
    return slot && slot.total > 0 ? [{ level: Number(level), ...slotCount(slot) }] : [];
  }).sort((a, b) => a.level - b.level);
}

/** A slot level's gem: its digit in a diamond, filled in the accent while a slot of it is left, an outline once none is. */
function LevelGem({ level, left }: { level: number; left: boolean }) {
  return (
    <svg viewBox="0 0 14 16" aria-hidden="true" className="h-5.5 w-4.75 shrink-0">
      <path d="M7 .8 13.2 5.4 7 15.2.8 5.4Z" strokeWidth=".9" strokeLinejoin="round"
        className={left ? `fill-(--sheet-accent) ${GEM_EDGE}` : 'fill-none stroke-ink/40'} />
      <text x="7" y="8" textAnchor="middle" dominantBaseline="central" fontSize="7.5" fontWeight="700"
        className={left ? 'fill-(--sheet-on-fill)' : 'fill-ink-secondary'}>{level}</text>
    </svg>
  );
}

/**
 * The slots left at a glance, on either tab: per level its gem and
 * "left/total", on one line at every width for all nine levels. Beside the
 * tabs from 46 rem (the label too from 62.5 rem); on a phone a row of its own
 * under them, each level's count under its gem. With `live` a level is a button: tapped,
 * it marks a slot used, or frees one when none is left.
 */
export function SpellSlotStrip({ spellcasting, live }: { spellcasting: Spellcasting; live?: SheetLive }) {
  const levels = slotLevels(spellcasting);
  if (levels.length === 0) return null;
  return (
    <div data-slot-strip className="py-2.5 @min-[46rem]:flex @min-[46rem]:items-center @min-[46rem]:border-b @min-[46rem]:border-ink/10 @min-[46rem]:py-0 @min-[46rem]:pl-4">
      <div className="flex flex-nowrap items-center justify-between gap-1 @min-[46rem]:justify-end @min-[46rem]:gap-2.5">
        <span className={cn(TILE_LABEL, CAP, 'mr-1.5 hidden @min-[62.5rem]:block')}>Spell slots</span>
        {levels.map((slot) => {
          const gem = (
            <>
              <LevelGem level={slot.level} left={slot.left > 0} />
              <span className={cn(EX, 'text-[13px] whitespace-nowrap tabular-nums')}>
                <b className="font-semibold text-ink">{slot.left}</b><span className="text-ink-secondary">/{slot.total}</span>
              </span>
            </>
          );
          const layout = 'flex flex-col items-center gap-1 @min-[46rem]:flex-row';
          // Tapped: a slot of the level is used, or, with none left, one is free again.
          return live ? (
            <button key={slot.level} type="button" onClick={() => live.markSlot(slot.level, slot.left > 0)}
              aria-label={`Level ${slot.level} slots: ${slot.left} of ${slot.total} left. ${slot.left > 0 ? 'Mark one used' : 'Free one'}`}
              className={cn(layout, 'rounded-lg px-1 py-1 hover:bg-(--sheet-accent-bg) pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)')}>{gem}</button>
          ) : (
            <span key={slot.level} role="img" aria-label={`Level ${slot.level} slots: ${slot.left} of ${slot.total} left`} className={layout}>{gem}</span>
          );
        })}
      </div>
    </div>
  );
}

const LEVEL_HEADING = 'mt-3 flex font-body min-h-10 flex-wrap items-center justify-between gap-x-3 border-b border-(--sheet-accent)/45 text-[13px] leading-[1.2] font-semibold tracking-[.06em] text-(--sheet-accent) uppercase';

const SpellsBody: React.FC<SpellcastingBlockProps & { linked: (SpellSummary | null)[] }> = ({ spellcasting, character, campaignId, linked, live }) => {
  const [filter, setFilter] = useState<Filter>('all');
  const saveDC = character ? fifthEditionSpellSaveDC(character) : spellcasting.spellSaveDC;
  const attackBonus = character ? fifthEditionSpellAttackBonus(character) : (spellcasting.spellAttackBonus ?? 0);
  const spells = spellRows(spellcasting);
  const rows: Row[] = [
    ...spells.map((spell, i) => ({ spell, linked: linked[i] ?? null })),
    ...typedCantrips(spellcasting).map((name) => ({ spell: { name, level: 0, prepared: true, ritual: false, concentration: false }, linked: null })),
  ];
  const slots = new Map(Object.entries(spellcasting.slots ?? {}).flatMap(([level, stored]) => {
    const slot = readSlot(stored);
    return slot && slot.total > 0 ? [[Number(level), slot] as const] : [];
  }));
  const levels = [...new Set([...rows.map((row) => row.spell.level), ...slots.keys()])].sort((a, b) => a - b);
  const costs = rows.some((row) => spellCost(row.linked?.castingTime));
  const filters: Array<[Filter, string]> = [
    ['all', 'All'],
    ...(costs ? [['action', 'Action'], ['bonus', 'Bonus action'], ['reaction', 'Reaction']] as Array<[Filter, string]> : []),
    ['ritual', 'Ritual'],
    ['concentration', 'Concentration'],
  ];
  const shows = (row: Row) => filter === 'all'
    || (filter === 'ritual' ? row.spell.ritual : filter === 'concentration' ? row.spell.concentration : spellCost(row.linked?.castingTime)?.cost === filter);
  const prepared = spells.filter((spell) => spell.level > 0 && spell.prepared).length;
  const tiles: Array<{ key: string; label: string; value: React.ReactNode; note: string | null }> = [
    { key: 'dc', label: 'Spell Save DC', value: saveDC, note: character ? termsInBrief(fifthEditionSpellSaveDCBreakdown(character)) : null },
    { key: 'attack', label: 'Spell Attack', value: attackBonus >= 0 ? `+${attackBonus}` : attackBonus, note: character ? termsInBrief(fifthEditionSpellAttackBreakdown(character)) : null },
  ];

  return (
    <section>
      <h3 className={SECTION_HEADING}>
        <span>Spellcasting</span>
        <span className={SECTION_NOTE}>{[spellcasting.ability, `${prepared} prepared`].filter(Boolean).join(' · ')}</span>
      </h3>
      {/* The tiles share the row: two equal columns while there are two; from three, four columns where there is room (more tiles later). */}
      <div className={cn('mt-2.5 mb-3.5 grid grid-cols-2 gap-2', tiles.length > 2 && '@min-[40rem]:grid-cols-4')}>
        {tiles.map(({ key, label, value, note }) => (
          <div key={key} className={SHEET_TILE}>
            <div data-tile-label className={TILE_LABEL}>{label}</div>
            <div data-tile-value className={TILE_VALUE}>{value}</div>
            {note ? <div className={TILE_NOTE}>{note}</div> : null}
          </div>
        ))}
      </div>
      <div role="group" aria-label="Filter spells" className={cn('grid grid-cols-3 gap-y-2 rounded-[10px] border border-ink/8 bg-ink/5 p-[3px]', filters.length > 3 ? '@min-[40rem]:grid-cols-6' : '')}>
        {filters.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={cn('inline-flex min-h-8.5 items-center justify-center rounded-[7px] px-1 text-[13px] pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)',
              filter === value ? 'bg-(--sheet-fill) font-semibold text-(--sheet-on-fill)' : 'font-medium text-ink-secondary hover:bg-ink/10')}
          >
            <span className={CAP}>{label}</span>
          </button>
        ))}
      </div>
      {levels.map((level) => {
        const shown = rows.filter((row) => row.spell.level === level && shows(row));
        const slot = slots.get(level);
        if (shown.length === 0 && (filter !== 'all' || !slot)) return null;
        return (
          <div key={level}>
            <h4 className={LEVEL_HEADING}>
              <span>{level === 0 ? 'Cantrips' : ordinal(level)}</span>
              {level === 0 ? <span className="text-[12.5px] font-normal tracking-normal text-ink-secondary normal-case">at will</span> : slot && <Slots slot={slot} level={level} live={live} />}
            </h4>
            <ul>
              {shown.map((row, index) => <SpellRow key={index} {...row} campaignId={campaignId} live={live} spellcasting={spellcasting} />)}
            </ul>
          </div>
        );
      })}
      {rows.length === 0 && <p className="py-4 text-center text-ink-muted">No spells recorded</p>}
    </section>
  );
};

/** Reads the links only where there are some, so a sheet without a campaign never asks the server. */
const LinkedSpells: React.FC<SpellcastingBlockProps> = (props) => {
  const { linked } = useLinkedSpells(props.campaignId ?? null, spellRows(props.spellcasting));
  return <SpellsBody {...props} linked={linked} />;
};

export const SpellcastingBlock: React.FC<SpellcastingBlockProps> = (props) =>
  useLibraryReadable(props.campaignId ?? null) && spellRows(props.spellcasting).some((spell) => spell.librarySpellId)
    ? <LinkedSpells {...props} />
    : <SpellsBody {...props} linked={[]} />;
