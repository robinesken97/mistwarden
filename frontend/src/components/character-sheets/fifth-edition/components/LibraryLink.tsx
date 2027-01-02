/**
 * Under a 5E sheet's row linked to the Item or Spell Library: what the
 * library says of it, read live (the sheet keeps only the fields it copied),
 * and "Library changed" once the library row it resolves to changed since it
 * was copied (in the editor with Apply). Draws nothing for a link that
 * resolves to nothing (a deleted row, or a hidden item another player holds).
 *
 * A link resolves through the campaign's list, and where the list lacks it
 * through a read by id: a campaign that turns a book off leaves that book's
 * rows out of its lists, while a read by id still answers, so a sheet linked
 * to one keeps its data (useLinkedSpells, useLinkedItems).
 */

import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { createContext, useContext, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight } from 'lucide-react';
import BackTo from '@/components/ui/BackTo';
import Button from '@/components/ui/Button';
import { useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import api from '@/services/api';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { libraryChanged, linkedItem, linkedSpell, itemSummary, noSemicolons } from '@/utils/libraryRows';
import { apiErrorStatus } from '@/utils/errors';
import { sheetSpellSymbol } from '@/utils/sheetAttacks';
import type { SpellSymbolSpec } from '@/utils/libraryRowContent';
import type { FifthEditionCharacterData, FifthEditionInventoryItem, FifthEditionSpell } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';

const READ_AGAIN_AFTER = 5 * 60_000;

/**
 * Set by a page that shows a sheet without a campaign and may read the
 * instance's library for it (the play page, GET /api/spells and /api/items,
 * open to any signed-in user). Off, a sheet without a campaign asks nothing.
 */
export const InstanceLibraryContext = createContext(false);

/** Whether a sheet's library links can be read: in its campaign, or from the instance where the page says so. */
export function useLibraryReadable(campaignId: string | null): boolean {
  const instance = useContext(InstanceLibraryContext);
  return campaignId !== null || instance;
}

/** What a sheet's links resolve to, one per row (null for a row typed by hand, a link gone, or one still read); `loading` until every read settled. */
export interface LinkedRows<T> { linked: (T | null)[]; loading: boolean }

/** A row to link: by its id, or (`byName`, for a spell a feature gives, which the sheet holds no row of) by the spell's name. */
export type SpellLinkRow = Pick<FifthEditionSpell, 'librarySpellId'> & { byName?: string };

const spellNamed = (spells: readonly SpellSummary[], name: string): SpellSummary | null => spells.find((s) => s.name.toLowerCase() === name.toLowerCase()) ?? null;

/** The library spell each row links to, as this reader may read it. */
export function useLinkedSpells(campaignId: string | null, rows: readonly SpellLinkRow[]): LinkedRows<SpellSummary> {
  const readable = useLibraryReadable(campaignId);
  const needed = readable && rows.some((row) => row.librarySpellId || row.byName);
  // With nothing to look up it does not listen either: the whole sheet was drawn again whenever somebody else read the list.
  const list = useCampaignSpellsQuery(needed ? campaignId : null, needed);
  const fromList = rows.map((row) => (list.data ? (row.byName ? spellNamed(list.data, row.byName) : linkedSpell(list.data, row)) : null));
  const missing = list.data ? [...new Set(rows.flatMap((row, i) => (row.librarySpellId && !fromList[i] ? [row.librarySpellId] : [])))] : [];
  // The library's own detail view reads the same key, so a spell read there is reused.
  const reads = useQueries({
    queries: missing.map((id) => ({
      queryKey: ['campaign-spell', campaignId, id],
      queryFn: () => api.getCampaignSpell(campaignId, id),
      retry: false,
      staleTime: READ_AGAIN_AFTER,
    })),
  });
  const byId = new Map(missing.map((id, i) => [id, reads[i]?.data ?? null]));
  return {
    linked: rows.map((row, i) => fromList[i] ?? (row.librarySpellId ? byId.get(row.librarySpellId) ?? null : null)),
    loading: list.isLoading || reads.some((read) => read.isLoading),
  };
}

type SymbolOf = (name: string) => SpellSymbolSpec | undefined;
interface SpellSymbolsProps { campaignId: string | null; data: FifthEditionCharacterData; children: (symbolOf: SymbolOf) => React.ReactElement }

function LinkedSymbols({ campaignId, data, children }: SpellSymbolsProps) {
  const { linked } = useLinkedSpells(campaignId, data.spellcasting?.spells ?? []);
  return children((name) => sheetSpellSymbol(data, name, linked));
}

/** Hands `children` the sheet's spells as the Spells tab draws them, by name; the library is read only where a spell links to it. */
export function SpellSymbols(props: SpellSymbolsProps) {
  const linked = useLibraryReadable(props.campaignId) && !!props.data.spellcasting?.spells?.some((spell) => spell.librarySpellId);
  return linked ? <LinkedSymbols {...props} /> : props.children((name) => sheetSpellSymbol(props.data, name));
}

/** The library item each row links to: by its root (the campaign's override where there is one), else the row applied. */
export function useLinkedItems(campaignId: string | null, rows: readonly FifthEditionInventoryItem[]): LinkedRows<ItemSummary> {
  const linked = (row: FifthEditionInventoryItem) => !!(row.libraryItemId || row.libraryAppliedId);
  const readable = useLibraryReadable(campaignId);
  const needed = readable && rows.some(linked);
  const list = useCampaignItemsQuery(needed ? campaignId : null, needed);
  const fromList = rows.map((row) => (list.data ? linkedItem(list.data, row) : null));
  const ids = (row: FifthEditionInventoryItem) => [...new Set([row.libraryItemId, row.libraryAppliedId].filter((id): id is string => !!id))];
  const missing = list.data ? [...new Map(rows.flatMap((row, i) => (linked(row) && !fromList[i] ? [[ids(row).join(' '), ids(row)] as const] : []))).values()] : [];
  const reads = useQueries({
    queries: missing.map((tries) => ({
      queryKey: ['campaign-item-link', campaignId, ...tries],
      // A read refused as not found (deleted, or hidden from this reader) tries the next id, then gives none.
      queryFn: async (): Promise<ItemSummary | null> => {
        for (const id of tries) {
          try { return await api.getCampaignItem(campaignId, id); } catch (error) { if (apiErrorStatus(error) !== 404) throw error; }
        }
        return null;
      },
      retry: false,
      staleTime: READ_AGAIN_AFTER,
    })),
  });
  const byIds = new Map(missing.map((tries, i) => [tries.join(' '), reads[i]?.data ?? null]));
  return {
    linked: rows.map((row, i) => fromList[i] ?? (linked(row) ? byIds.get(ids(row).join(' ')) ?? null : null)),
    loading: list.isLoading || reads.some((read) => read.isLoading),
  };
}

/** The linked items' descriptions as the opened Inventory row reads them: null where there is none, or the server keeps it from this reader. */
export function useItemTexts(campaignId: string | null, items: ReadonlyArray<ItemSummary | null>): { texts: (string | null)[]; loading: boolean } {
  const reads = useQueries({
    queries: items.map((item) => ({
      queryKey: ['campaign-item', campaignId, item?.id, item?.updatedAt],
      queryFn: () => api.getCampaignItem(campaignId, item!.id),
      enabled: !!item,
      retry: false,
      staleTime: READ_AGAIN_AFTER,
    })),
  });
  return { texts: reads.map((read) => read.data?.description || null), loading: reads.some((read) => read.isLoading) };
}

export function LinkedItem({ campaignId, row, onApply, differs, onReset }: {
  campaignId: string | null;
  row: FifthEditionInventoryItem;
  /** The editor's: copies the library's fields onto the row. */
  onApply?: (item: ItemSummary) => void;
  /** Whether the row was changed by hand, and the way back to the library's numbers. */
  differs?: (row: FifthEditionInventoryItem, item: ItemSummary) => boolean;
  onReset?: (item: ItemSummary) => void;
}) {
  const [item] = useLinkedItems(campaignId, [row]).linked;
  if (!item) return null;
  return (
    <LinkedRow name={row.name} changed={libraryChanged(row, item)} onApply={onApply ? () => onApply(item) : undefined}
      reset={differs?.(row, item) && onReset ? { to: `the library's ${item.name}`, run: () => onReset(item) } : undefined}>
      <ItemDetails campaignId={campaignId} item={item} />
    </LinkedRow>
  );
}

export function LinkedSpell({ campaignId, row, onApply, differs }: {
  campaignId: string | null;
  row: FifthEditionSpell;
  onApply?: (spell: SpellSummary) => void;
  /** Whether the row was changed by hand: applying the library's spell is the way back too. */
  differs?: (row: FifthEditionSpell, spell: SpellSummary) => boolean;
}) {
  const [spell] = useLinkedSpells(campaignId, [row]).linked;
  if (!spell) return null;
  return (
    <LinkedRow name={row.name} changed={libraryChanged(row, spell)} onApply={onApply ? () => onApply(spell) : undefined}
      reset={differs?.(row, spell) && onApply ? { to: `the library's ${spell.name}`, run: () => onApply(spell) } : undefined}>
      <SpellDetails campaignId={campaignId} spell={spell} />
    </LinkedRow>
  );
}

/** "Library changed": with Apply in the editor; on the sheet, where it cannot be applied, a note that Edit can. */
export function LibraryChangedNotice({ name, onApply }: { name: string; onApply?: () => void }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs text-warning-ink">
      {onApply ? (
        <>
          <span>Library changed — apply?</span>
          <Button type="button" variant="secondary" size="sm" onClick={onApply} aria-label={`Apply the library's changes to ${name}`}>
            Apply
          </Button>
        </>
      ) : <span>Library changed since this was added. Edit can apply it.</span>}
    </span>
  );
}

function LinkedRow({ name, changed, onApply, reset, children }: { name: string; changed: boolean; onApply?: () => void; reset?: { to: string; run: () => void }; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="w-full space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="touch-target inline-flex items-center gap-1 rounded-sm text-xs text-brand-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand"
        >
          {open ? <ChevronDown className="w-3 h-3" aria-hidden="true" /> : <ChevronRight className="w-3 h-3" aria-hidden="true" />}
          From the library
        </button>
        {changed && <LibraryChangedNotice name={name} onApply={onApply} />}
      </div>
      {/* A library entry that changed is offered by its own line. */}
      {reset && !changed && <BackTo to={reset.to} onClick={reset.run} />}
      {open && children}
    </div>
  );
}

/** The item as the library has it now, its description read from the server. */
function ItemDetails({ campaignId, item }: { campaignId: string | null; item: ItemSummary }) {
  const full = useQuery({ queryKey: ['campaign-item', campaignId, item.id, item.updatedAt], queryFn: () => api.getCampaignItem(campaignId, item.id) });
  const facts: Array<[string, string | null]> = [
    ['Type', [item.subtype ?? item.kind, item.rarity].filter(Boolean).join(', ')],
    ['Attunement', item.requiresAttunement ? (item.attunementNote ? `Required (${item.attunementNote})` : 'Required') : null],
    ['Stats', noSemicolons(itemSummary(item)) || null],
  ];
  return (
    <div className="pb-1 space-y-2 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        {facts.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-ink-muted">{k}</dt><dd className="text-ink">{v}</dd></div>
        ))}
      </dl>
      {full.isLoading && <p className="text-xs text-ink-muted">Loading description.</p>}
      {full.data?.description && <div className="prose-notes text-xs text-ink"><Markdown terms>{full.data.description}</Markdown></div>}
      {full.data && full.data.description === null && <p className="text-xs text-ink-muted italic">Description available to the DM</p>}
    </div>
  );
}

const ItemRows: React.FC<{ campaignId: string | null; rows: FifthEditionInventoryItem[]; children: (linked: (ItemSummary | null)[]) => React.ReactNode }> = ({ campaignId, rows, children }) =>
  <>{children(useLinkedItems(campaignId, rows).linked)}</>;

/** `children` with the library item of each row. Reads the links only where there are some, so a sheet without a campaign never asks the server. */
export const WithLinkedItems: typeof ItemRows = (props) =>
  (useLibraryReadable(props.campaignId) && props.rows.some((row) => row.libraryItemId || row.libraryAppliedId)
    ? <ItemRows {...props} />
    : <>{props.children(props.rows.map(() => null))}</>);
