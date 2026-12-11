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
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { cn } from '@/utils/cn';
import { PlaceSpellArea } from './PlaceSpellArea';
import { LibraryChangedNotice, useLinkedSpells } from './LibraryLink';
import { PIP, PIP_ON, ROW_EXPAND, ROW_META, ROW_NAME, ROW_PILL, SECTION_HEADING, SECTION_NOTE, SHEET_TILE, TILE_LABEL, TILE_NOTE, TILE_VALUE } from '../sheetStyle';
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

const ordinal = (level: number) => `${level}${['th', 'st', 'nd', 'rd'][level] ?? 'th'} level`;

/** "8 + prof 3 + Int 4": a breakdown's terms as the tile's note. */
function termsInBrief(value: Breakdown): string {
  return value.terms.map((term) => (term.label === 'Base' ? `${term.amount}`
    : `${term.label === 'Proficiency' ? 'prof' : term.label === 'Other' ? 'other' : term.label.slice(0, 3)} ${term.amount}`)).join(' + ');
}

const TAG = 'grid size-5 place-items-center rounded-full border border-ink/25 text-[11px] font-bold text-ink-secondary';

function Tags({ spell }: { spell: Spell }) {
  return (
    <>
      {spell.concentration && <span className={TAG} title="Concentration" aria-label="Concentration">C</span>}
      {spell.ritual && <span className={TAG} title="Ritual" aria-label="Ritual">R</span>}
    </>
  );
}

function CostPill({ linked }: { linked: SpellSummary | null }) {
  const cost = spellCost(linked?.castingTime);
  if (!cost) return null;
  return <span className={cn(ROW_PILL, 'w-19 bg-transparent px-1 text-(--sheet-accent)', cost.cost === 'reaction' && 'border-success-ink text-success-ink', cost.cost === 'bonus' && 'border-warning-ink text-warning-ink')}>{cost.label}</span>;
}

const SpellRow: React.FC<Row & { campaignId?: string | null }> = ({ spell, linked, campaignId }) => {
  const [open, setOpen] = useState(false);
  const meta = [
    linked?.range ? rangeInBrief(linked.range) : null,
    linked?.area ? areaInWords(linked.area) : null,
    linked?.duration ? linked.duration.toLowerCase() : null,
    spell.level > 0 && !spell.prepared ? 'not prepared' : null,
  ].filter(Boolean).join(' · ');
  const hasTags = spell.ritual || spell.concentration;
  return (
    <li className="border-t border-ink/8">
      <div className="grid min-h-16 grid-cols-[2.5rem_minmax(0,1fr)_2.75rem] items-center gap-x-3 py-2 @min-[40rem]:grid-cols-[2.5rem_minmax(0,1fr)_1px_5.25rem_3.25rem_2.75rem]">
        <SymbolDisc {...spellSymbol(linked?.school)} className="size-10" />
        <span className="min-w-0">
          <span className={cn(ROW_NAME, 'block italic', spell.level > 0 && !spell.prepared && 'text-ink-secondary')}>{spell.name}</span>
          {meta && <span className={cn(ROW_META, 'block')}>{meta}</span>}
        </span>
        <span aria-hidden="true" className="hidden h-7 w-px justify-self-center bg-ink/15 @min-[40rem]:block" />
        <span className="hidden justify-center @min-[40rem]:flex"><CostPill linked={linked} /></span>
        <span className="hidden justify-center gap-1 @min-[40rem]:flex"><Tags spell={spell} /></span>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Details of ${spell.name}`}
          onClick={() => setOpen(!open)}
          className={cn(ROW_EXPAND, open && 'bg-ink/10')}
        >
          <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="mb-3 space-y-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-3 text-sm text-ink">
          {(spellCost(linked?.castingTime) || hasTags) && (
            <div className="flex items-center gap-2 @min-[40rem]:hidden"><CostPill linked={linked} /><Tags spell={spell} /></div>
          )}
          {spell.description && <p className="whitespace-pre-wrap">{spell.description}</p>}
          {linked && libraryChanged(spell, linked) && <LibraryChangedNotice name={spell.name} />}
          {linked && <div className="-mx-3.5 -mb-3"><SpellDetails campaignId={campaignId ?? null} spell={linked} /></div>}
          {!spell.description && !linked && <p className="text-ink-muted">No description.</p>}
          <PlaceSpellArea name={spell.name} spellId={spell.librarySpellId} />
        </div>
      )}
    </li>
  );
};

function Slots({ slot }: { slot: SpellSlot }) {
  const { total, left } = slotCount(slot);
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
      {/* One pip per slot up to the most a sheet saves; a total above that, stored before the limit, as a count alone. */}
      {total <= SPELL_SLOTS_MAX && Array.from({ length: total }, (_, i) => (
        <span key={i} data-slot aria-hidden="true" className={cn(PIP, 'size-3.5', i < left && PIP_ON)} />
      ))}
      <span className="ml-1 text-[12.5px] font-normal tracking-normal text-ink-secondary normal-case tabular-nums">{left} of {total} left</span>
    </span>
  );
}

const LEVEL_HEADING = 'mt-3 flex font-body min-h-10 flex-wrap items-center justify-between gap-x-3 border-b border-(--sheet-accent)/45 text-[13px] font-semibold tracking-[.06em] text-(--sheet-accent) uppercase';

const SpellsBody: React.FC<SpellcastingBlockProps & { linked: (SpellSummary | null)[] }> = ({ spellcasting, character, campaignId, linked }) => {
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

  return (
    <section>
      <h3 className={SECTION_HEADING}>
        <span>Spellcasting</span>
        <span className={SECTION_NOTE}>{[spellcasting.ability, `${prepared} prepared`].filter(Boolean).join(' · ')}</span>
      </h3>
      <div className="mt-2.5 mb-3.5 grid grid-cols-2 gap-2 @min-[40rem]:grid-cols-4">
        <div className={SHEET_TILE}>
          <div data-tile-label className={TILE_LABEL}>Spell Save DC</div>
          <div data-tile-value className={TILE_VALUE}>{saveDC}</div>
          {character ? <div className={TILE_NOTE}>{termsInBrief(fifthEditionSpellSaveDCBreakdown(character))}</div> : null}
        </div>
        <div className={SHEET_TILE}>
          <div data-tile-label className={TILE_LABEL}>Spell Attack</div>
          <div data-tile-value className={TILE_VALUE}>{attackBonus >= 0 ? `+${attackBonus}` : attackBonus}</div>
          {character ? <div className={TILE_NOTE}>{termsInBrief(fifthEditionSpellAttackBreakdown(character))}</div> : null}
        </div>
      </div>
      <div role="group" aria-label="Filter spells" className={cn('grid grid-cols-3 gap-1 rounded-[10px] border border-ink/8 bg-ink/5 p-[3px]', filters.length > 3 ? '@min-[40rem]:grid-cols-6' : '')}>
        {filters.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={cn('min-h-8.5 rounded-[7px] px-1 text-[13px] pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)',
              filter === value ? 'bg-(--sheet-fill) font-semibold text-(--sheet-on-fill)' : 'font-medium text-ink-secondary hover:bg-ink/10')}
          >
            {label}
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
              {level === 0 ? <span className="text-[12.5px] font-normal tracking-normal text-ink-secondary normal-case">at will</span> : slot && <Slots slot={slot} />}
            </h4>
            <ul>
              {shown.map((row, index) => <SpellRow key={index} {...row} campaignId={campaignId} />)}
            </ul>
          </div>
        );
      })}
      {rows.length === 0 && <p className="py-4 text-center text-ink-muted">No spells recorded</p>}
    </section>
  );
};

/** Reads the links only where there are some, so a sheet without a campaign never asks the server. */
const LinkedSpells: React.FC<SpellcastingBlockProps & { campaignId: string }> = (props) => {
  const { linked } = useLinkedSpells(props.campaignId, spellRows(props.spellcasting));
  return <SpellsBody {...props} linked={linked} />;
};

export const SpellcastingBlock: React.FC<SpellcastingBlockProps> = (props) =>
  props.campaignId && spellRows(props.spellcasting).some((spell) => spell.librarySpellId)
    ? <LinkedSpells {...props} campaignId={props.campaignId} />
    : <SpellsBody {...props} linked={[]} />;
