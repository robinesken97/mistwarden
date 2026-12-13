/**
 * A 5E sheet editor's "Add from library": the campaign's Item or Spell
 * Library as a searchable list, each row adding to the sheet's form. Nothing
 * is saved until the sheet is; the server checks the links then. The lists
 * are the campaign's as the server shows this reader (a player never gets a
 * hidden item), read again when the dialog opens.
 */

import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Plus, Search } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { queryKeys, useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import { cn } from '@/utils/cn';
import { apiErrorMessage } from '@/utils/errors';
import { levelInWords, spellOnClassList } from '@/utils/spells';
import { ROW, SpellDetails } from '@/components/campaign/SpellLibrary';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { itemSymbol, rangeInBrief, spellSymbol } from '@/utils/libraryRowContent';
import { priceInBrief } from '@/utils/itemCost';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';

// shortcut: the first 200 matches are drawn, so an imported library of thousands stays light on an old iPad; a virtual list if that is ever too few.
const SHOWN_MAX = 200;
const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const MUNDANE = 'mundane';

interface Row {
  id: string;
  name: string;
  meta: string;
  /** The Library's symbol for it (kind or school, ringed in rarity or school colour). */
  symbol?: { src: string; ring: string };
  /** Shown under the row behind a chevron toggle; the toggle does not add the row. */
  details?: React.ReactNode;
}

interface PickerProps<T> {
  /** null: the instance's library (the builder without a campaign). */
  campaignId: string | null;
  onClose: () => void;
  /** Adds the row to the form; says what it did ("Added Rope"). */
  onPick: (row: T) => string;
}

/**
 * Reads the campaign's item and spell lists again when mounted (the editor
 * opening, a picker opening), so a change the GM just made reaches this
 * reader's picker and its "Library changed" notices.
 */
export function RefreshLibraryLists({ campaignId }: { campaignId: string | null }) {
  const queryClient = useQueryClient();
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.campaignItems(campaignId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.campaignSpells(campaignId) });
  }, [campaignId, queryClient]);
  return null;
}

const contains = (name: string, search: string) => name.toLowerCase().includes(search.trim().toLowerCase());
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function ItemPicker({ campaignId, onClose, onPick }: PickerProps<ItemSummary>) {
  const query = useCampaignItemsQuery(campaignId, true);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [rarity, setRarity] = useState('');
  const items = useMemo(() => query.data ?? [], [query.data]);
  const kinds = useMemo(() => [...new Set(items.map((i) => i.kind))].sort(), [items]);
  const rarities = useMemo(() => [...new Set(items.flatMap((i) => (i.rarity ? [i.rarity] : [])))], [items]);
  const shown = items.filter((i) =>
    contains(i.name, search)
    && (kind === '' || i.kind === kind)
    && (rarity === '' || (rarity === MUNDANE ? i.rarity === null : i.rarity === rarity)));
  return (
    <PickerDialog
      campaignId={campaignId}
      title="Add item from library"
      what="items"
      search={search}
      onSearch={setSearch}
      filters={<>
        <Select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} className="text-sm flex-1">
          <option value="">All kinds</option>
          {kinds.map((k) => <option key={k} value={k}>{capital(k)}</option>)}
        </Select>
        <Select aria-label="Rarity" value={rarity} onChange={(e) => setRarity(e.target.value)} className="text-sm flex-1">
          <option value="">All rarities</option>
          <option value={MUNDANE}>Mundane</option>
          {rarities.map((r) => <option key={r} value={r}>{capital(r)}</option>)}
        </Select>
      </>}
      query={query}
      total={items.length}
      rows={shown.map((i) => ({
        id: i.id,
        name: i.name,
        meta: [i.subtype ?? capital(i.kind), i.rarity, priceInBrief(i.costCp)].filter(Boolean).join(' · '),
        symbol: itemSymbol(i.kind, i.rarity),
      }))}
      onPick={(id) => onPick(items.find((i) => i.id === id)!)}
      onClose={onClose}
    />
  );
}

/** `maxLevel`: only spells up to that level, as a level-up may learn (Mistwarden, 2026-12-06). */
/** `classLists`: only the spells on one of these classes' lists (spellOnClassList), as a feature's pick from a list (Bonus Cantrip) asks. */
export function SpellPicker({ campaignId, onClose, onPick, maxLevel = 9, initialLevel, classLists }: PickerProps<SpellSummary> & { maxLevel?: number; initialLevel?: number; classLists?: readonly string[] }) {
  const query = useCampaignSpellsQuery(campaignId, true);
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState(initialLevel === undefined ? '' : String(initialLevel));
  const spells = useMemo(() => (query.data ?? []).filter((s) => s.level <= maxLevel && (!classLists?.length || classLists.some((c) => spellOnClassList(s, c)))), [query.data, maxLevel, classLists]);
  const shown = spells.filter((s) => contains(s.name, search) && (level === '' || s.level === Number(level)));
  return (
    <PickerDialog
      campaignId={campaignId}
      title="Add spell from library"
      what="spells"
      search={search}
      onSearch={setSearch}
      filters={
        <Select aria-label="Level" value={level} onChange={(e) => setLevel(e.target.value)} className="text-sm flex-1">
          <option value="">All levels</option>
          {LEVELS.filter((l) => l <= maxLevel).map((l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
        </Select>
      }
      query={query}
      total={spells.length}
      rows={shown.map((s) => ({ id: s.id, name: s.name, meta: [levelInWords(s.level), s.school, s.castingTime, s.range && rangeInBrief(s.range)].filter(Boolean).join(' · '), symbol: spellSymbol(s.school), details: <SpellDetails campaignId={campaignId} spell={s} /> }))}
      onPick={(id) => onPick(spells.find((s) => s.id === id)!)}
      onClose={onClose}
    />
  );
}

export function PickerDialog({ campaignId, title, what, search, onSearch, filters, query, total, rows, onPick, onClose }: {
  /** Left out for a list that is not the item or spell library (feats): nothing to read again. */
  campaignId?: string | null;
  title: string;
  what: string;
  search: string;
  onSearch: (value: string) => void;
  filters: React.ReactNode;
  query: { isLoading: boolean; isError: boolean; error: unknown };
  total: number;
  rows: Row[];
  onPick: (id: string) => string;
  onClose: () => void;
}) {
  const [said, setSaid] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  return (
    // Over the editor, which may itself be a dialog; Escape closes this one only.
    <Modal
      open
      onClose={onClose}
      title={title}
      layer="overlay"
      fitViewport
      footer={<Button type="button" onClick={onClose}>Done</Button>}
    >
      {campaignId !== undefined && <RefreshLibraryLists campaignId={campaignId} />}
      <div className="space-y-2 shrink-0 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 z-10 -translate-y-1/2 w-4 h-4 text-ink-muted" aria-hidden="true" />
          <Input type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder={`Search ${what}...`} aria-label={`Search ${what}`} className="pl-8 text-sm" />
        </div>
        <div className="flex gap-2">{filters}</div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto rounded-ui border border-ink/10">
        {query.isLoading && <p className="px-3 py-6 text-sm text-ink-muted">Loading {what}...</p>}
        {query.isError && <p className="px-3 py-6 text-sm text-danger-ink">{apiErrorMessage(query.error) ?? `Could not load the ${what}.`}</p>}
        {!query.isLoading && !query.isError && rows.length === 0 && (
          <p className="px-3 py-6 text-sm text-ink-muted">{total === 0 ? `The library has no ${what} yet.` : `No ${what} match.`}</p>
        )}
        <ul className="divide-y divide-ink/10">
          {rows.slice(0, SHOWN_MAX).map((r) => (
            <li key={r.id}>
              <div className="flex items-center">
                <button type="button" className={cn(ROW, 'flex-1 min-w-0')} onClick={() => setSaid(onPick(r.id))} aria-label={`Add ${r.name}`}>
                  {r.symbol && <SymbolDisc {...r.symbol} className="size-10 shrink-0" />}
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-ink break-words">{r.name}</span>
                    {r.meta && <span className="block text-xs text-ink-muted">{r.meta}</span>}
                  </span>
                  <Plus className="w-4 h-4 shrink-0 text-brand-ink" aria-hidden="true" />
                </button>
                {r.details && (
                  <button type="button" aria-label={`Show description of ${r.name}`} aria-expanded={open.has(r.id)} aria-controls={`pick-details-${r.id}`} onClick={() => toggle(r.id)}
                    className="touch-target grid size-11 shrink-0 place-items-center text-ink-muted hover:bg-moss-green/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                    <ChevronDown className={cn('size-4 transition-transform', open.has(r.id) && 'rotate-180')} aria-hidden="true" />
                  </button>
                )}
              </div>
              {r.details && open.has(r.id) && <div id={`pick-details-${r.id}`}>{r.details}</div>}
            </li>
          ))}
        </ul>
        {rows.length > SHOWN_MAX && (
          <p className="px-3 py-2 text-xs text-ink-muted">Showing {SHOWN_MAX} of {rows.length}. Search to narrow the list.</p>
        )}
      </div>
      <p role="status" className="shrink-0 min-h-5 pt-2 text-sm text-success-ink">{said}</p>
    </Modal>
  );
}
