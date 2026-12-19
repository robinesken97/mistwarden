/**
 * A 5E sheet editor's "Add from library": the campaign's Item or Spell
 * Library as a searchable list, each row adding to the sheet's form. Nothing
 * is saved until the sheet is; the server checks the links then. The lists
 * are the campaign's as the server shows this reader (a player never gets a
 * hidden item), read again when the dialog opens.
 *
 * PickerDialog is the one picker design of every screen (Robin 13.12., night
 * briefs B15; mocks aura-zone 6, itemvar 12, round 5 and 7): a search field
 * with the hit count in it, up to two ghost filters side by side, the rows as
 * library rows (40 px ring, name 16/20 bold, the key facts 6 px under it with
 * short hairlines) grouped under 16/20 headers with their count (by level,
 * by kind), one action in a fixed 80 px slot ("Add", "Use"), and the row
 * already chosen filled one step lighter with an accent check in that slot.
 */

import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Package, Search, Sparkles, type LucideIcon } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import { BlockHeader } from '@/components/ui/Block';
import { queryKeys, useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import { cn } from '@/utils/cn';
import { apiErrorMessage } from '@/utils/errors';
import { levelInWords, spellOnClassList } from '@/utils/spells';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { itemDisplayName, itemMeta, itemSymbol, libraryItemFacts, rangeInBrief, spellSymbol } from '@/utils/libraryRowContent';
import { metaNodes } from '@/components/campaign/LibraryRow';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';

// shortcut: the first 200 matches are drawn, so an imported library of thousands stays light on an old iPad; a virtual list if that is ever too few.
const SHOWN_MAX = 200;
const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const MUNDANE = 'mundane';

interface Row {
  id: string;
  name: string;
  /** The key facts as one part; `parts` instead for several. */
  meta?: string;
  /** The key facts, whole, with short hairlines between them; a node for a die with its damage type's symbol (metaNodes). */
  parts?: React.ReactNode[];
  /** The group the row is listed under ("Level 3", "Armor"); the caller sorts the rows by group, a group's rows come together under its first. */
  group?: string;
  /** The Library's symbol for it (kind or school, ringed in rarity or school colour). */
  symbol?: { src: string; ring: string };
  /** Shown under the row behind a chevron toggle; the toggle does not add the row. */
  details?: React.ReactNode;
  /** In a picker that `toggles`: the row is picked (filled, a check button that takes it back). */
  chosen?: boolean;
  /** The row's action cannot be pressed (its prerequisite is unmet, or the count is full: the picker's count line says so once for the list). */
  disabled?: boolean;
  /** The id of the text that says why a disabled row is off, for its button's accessible description. */
  describedBy?: string;
}

/**
 * A picker that takes several, each pressed on and taken back (the sheet's choices: Invocations, Metamagic). The rows say which are
 * `chosen`; the dialog changes nothing itself.
 */
export interface PickerToggles {
  /** Takes a chosen row back (its check is the button, filled as the Choose beside it, so every row keeps the same air around its hairlines). */
  onUnpick: (id: string) => void;
  /** Under the search field: the count ("2 of 3 chosen"), or a question a pick needs. */
  summary?: React.ReactNode;
  /** The server's refusal, in the status line in place of what the last pick said. */
  problem?: string;
  /** A short list (up to 8 options) needs no search field. */
  noSearch?: boolean;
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

/** `title`, `action`, `chosenId` and the first `kind` for a field that takes one item (the hand damage's Weapon: "Use", weapons first). */
export function ItemPicker({ campaignId, onClose, onPick, title = 'Add item from library', action, chosenId, kind: firstKind = '' }: PickerProps<ItemSummary> & { title?: string; action?: string; chosenId?: string; kind?: string }) {
  const query = useCampaignItemsQuery(campaignId, true);
  const trackEncumbrance = useOptionalCampaign()?.trackEncumbrance ?? false;
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState(firstKind);
  const [rarity, setRarity] = useState('');
  const items = useMemo(() => query.data ?? [], [query.data]);
  const kinds = useMemo(() => [...new Set(items.map((i) => i.kind))].sort(), [items]);
  const rarities = useMemo(() => [...new Set(items.flatMap((i) => (i.rarity ? [i.rarity] : [])))], [items]);
  // By kind, then name: the picker lists them under their kind.
  const shown = items.filter((i) =>
    (contains(i.name, search) || contains(itemDisplayName(i.name), search))
    && (kind === '' || i.kind === kind)
    && (rarity === '' || (rarity === MUNDANE ? i.rarity === null : i.rarity === rarity)))
    .sort((a, b) => a.kind.localeCompare(b.kind) || itemDisplayName(a.name).localeCompare(itemDisplayName(b.name)));
  return (
    <PickerDialog
      campaignId={campaignId}
      title={title}
      icon={Package}
      what="items"
      search={search}
      onSearch={setSearch}
      filters={<>
        <Select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All kinds</option>
          {kinds.map((k) => <option key={k} value={k}>{capital(k)}</option>)}
        </Select>
        <Select aria-label="Rarity" value={rarity} onChange={(e) => setRarity(e.target.value)}>
          <option value="">All rarities</option>
          <option value={MUNDANE}>Mundane</option>
          {rarities.map((r) => <option key={r} value={r}>{capital(r)}</option>)}
        </Select>
      </>}
      query={query}
      total={items.length}
      rows={shown.map((i) => ({
        id: i.id,
        name: itemDisplayName(i.name),
        // The Library row's meta line (the ring is the rarity). No price: with it the line does not fit the 360 px dialog beside Add.
        parts: metaNodes(itemMeta(libraryItemFacts(i), { weight: trackEncumbrance })),
        group: capital(i.kind),
        symbol: itemSymbol(i.kind, i.rarity),
      }))}
      onPick={(id) => onPick(items.find((i) => i.id === id)!)}
      onClose={onClose}
      action={action}
      chosenId={chosenId}
    />
  );
}

/** `maxLevel`: only spells up to that level, as a level-up may learn (Mistwarden, 2026-12-06). */
/** `classLists`: only the spells on one of these classes' lists (spellOnClassList), as a feature's pick from a list (Bonus Cantrip) asks. */
/** `title`, `action`, `chosenId`: as PickerDialog's, for a field that takes one spell ("Use", Apply effect). */
/** `toggles` and `rowState`: a picker that takes several, each taken back by its check (a feature's spells to learn: Pact of the Tome's cantrips), as PickerDialog's `toggles`. */
export function SpellPicker({ campaignId, onClose, onPick, maxLevel = 9, initialLevel, classLists, title = 'Add spell from library', action, chosenId, toggles, rowState }: PickerProps<SpellSummary> & {
  maxLevel?: number; initialLevel?: number; classLists?: readonly string[]; title?: string; action?: string; chosenId?: string;
  toggles?: Omit<PickerToggles, 'onUnpick'> & { onUnpick: (spell: SpellSummary) => void };
  rowState?: (spell: SpellSummary) => Pick<Row, 'chosen' | 'disabled' | 'describedBy'>;
}) {
  const query = useCampaignSpellsQuery(campaignId, true);
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState(initialLevel === undefined ? '' : String(initialLevel));
  const spells = useMemo(() => (query.data ?? []).filter((s) => s.level <= maxLevel && (!classLists?.length || classLists.some((c) => spellOnClassList(s, c)))), [query.data, maxLevel, classLists]);
  // By level, then name: the picker lists them under their level.
  const shown = spells.filter((s) => contains(s.name, search) && (level === '' || s.level === Number(level)))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  return (
    <PickerDialog
      campaignId={campaignId}
      title={title}
      icon={Sparkles}
      action={action}
      chosenId={chosenId}
      what="spells"
      search={search}
      onSearch={setSearch}
      filters={
        <Select aria-label="Level" value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">All levels</option>
          {LEVELS.filter((l) => l <= maxLevel).map((l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
        </Select>
      }
      query={query}
      total={spells.length}
      rows={shown.map((s) => {
        const facts: React.ReactNode[] = [s.school, s.castingTime, s.range && rangeInBrief(s.range)].filter((p): p is string => !!p);
        return { id: s.id, name: s.name, parts: facts, group: levelInWords(s.level), symbol: spellSymbol(s.school), details: <SpellDetails campaignId={campaignId} spell={s} />, ...rowState?.(s) };
      })}
      onPick={(id) => onPick(spells.find((s) => s.id === id)!)}
      onClose={onClose}
      toggles={toggles && { ...toggles, onUnpick: (id) => toggles.onUnpick(spells.find((s) => s.id === id)!) }}
    />
  );
}

/** Rows of one group together, the groups in the order their first row comes; rows without a group first. */
function grouped(rows: Row[]): Array<{ group?: string; rows: Row[] }> {
  const groups = new Map<string | undefined, Row[]>();
  for (const r of rows) groups.set(r.group, [...(groups.get(r.group) ?? []), r]);
  return [...groups].map(([group, list]) => ({ group, rows: list }));
}

/** The hit count's word: "1 spell", "3 spells". */
const hits = (n: number, what: string) => `${n} ${n === 1 ? what.replace(/s$/, '') : what}`;

export function PickerDialog({ campaignId, title, icon, what, search, onSearch, filters, query, total, rows, onPick, onClose, action = 'Add', chosenId, toggles }: {
  /** Left out for a list that is not the item or spell library (feats): nothing to read again. */
  campaignId?: string | null;
  title: string;
  /** The title's tile: the library's icon (items, spells), as its tab shows it. */
  icon: LucideIcon;
  what: string;
  search: string;
  onSearch: (value: string) => void;
  /** Up to two ghost Selects; they share the row in equal columns. */
  filters: React.ReactNode;
  query: { isLoading: boolean; isError: boolean; error: unknown };
  total: number;
  rows: Row[];
  onPick: (id: string) => string;
  onClose: () => void;
  /** The action's word in each row's slot: "Add" (a sheet), "Use" (a field that takes one). Its button is named "<action> <name>". */
  action?: string;
  /** The row already chosen (a field's value): filled one step lighter, an accent check in place of the action. */
  chosenId?: string;
  toggles?: PickerToggles;
}) {
  const [said, setSaid] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  const shownRows = rows.slice(0, SHOWN_MAX);
  // One set of columns for the whole list, so every row's toggle and action stand in the same place.
  const symbols = shownRows.some((r) => r.symbol);
  const details = shownRows.some((r) => r.details);
  const columns = [symbols && '2.5rem', 'minmax(0,1fr)', details && '2.75rem', '5rem'].filter(Boolean).join(' ');
  return (
    // Over the editor, which may itself be a dialog; Escape closes this one only.
    <Modal
      open
      onClose={onClose}
      title={title}
      icon={icon}
      layer="overlay"
      fitViewport
      footer={<Button type="button" variant="soft" onClick={onClose}>Done</Button>}
    >
      {campaignId !== undefined && <RefreshLibraryLists campaignId={campaignId} />}
      <div className="flex shrink-0 flex-col gap-3 pb-4">
        {/* The search field: the icon, the query, the hit count; the field is the input's frame. */}
        {!toggles?.noSearch && <label className="grid h-11 grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-2 rounded-xl bg-fill pr-4 pl-3 text-ink-muted has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand">
          <Search className="size-4" aria-hidden="true" />
          <input type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder={`Search ${what}`} aria-label={`Search ${what}`}
            className="h-full min-w-0 bg-transparent text-base text-ink outline-none placeholder:text-ink-muted [&::-webkit-search-cancel-button]:hidden" />
          {!query.isLoading && !query.isError && <span aria-live="polite" className="text-[13px] whitespace-nowrap">{hits(rows.length, what)}</span>}
        </label>}
        {toggles?.summary}
        {filters && <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">{filters}</div>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto border-y border-ink/12">
        {query.isLoading && <p className="py-6 text-sm text-ink-muted">Loading {what}...</p>}
        {query.isError && <p className="py-6 text-sm text-danger-ink">{apiErrorMessage(query.error) ?? `Could not load the ${what}.`}</p>}
        {!query.isLoading && !query.isError && rows.length === 0 && (
          <p className="py-6 text-sm text-ink-muted">{total === 0 ? `The library has no ${what} yet.` : `No ${what} match.`}</p>
        )}
        {grouped(shownRows).map(({ group, rows: list }, g, groups) => (
          // The count is every match of the group, also past the 200 drawn. After a group whose last row is the chosen one, its fill stands in for the hairline, as between rows.
          <section key={group ?? ''} aria-label={group} className={cn('relative flow-root border-t pb-[calc(var(--grp-line)-var(--row-air))] first:border-t-0', chosenId !== undefined && groups[g - 1]?.rows[groups[g - 1].rows.length - 1].id === chosenId ? 'border-transparent' : 'border-ink/12')}>
            {group && (
              // ROWS group break: 16 px of ink on both sides of the group's hairline (the last row's 12 of air and the section's 4), 16 from the
              // sub-header's baseline to the first row's ink (--sub-gap, 12 of it that row's own air). flow-root: the first group's margin stays inside it, under its count.
              // The count muted 16/400 on the header's baseline, outside the heading so the heading names the group alone.
              <>
                <BlockHeader tone="sub" as="h3" className="mt-(--grp-line) mb-[calc(var(--sub-gap)-var(--row-air))] pr-11">{group}</BlockHeader>
                <span className="absolute top-(--grp-line) right-0 flex h-(--row-sub) items-center text-base leading-5 text-ink-muted"><span className="[text-box:trim-both_cap_alphabetic]">{rows.filter((r) => r.group === group).length}</span></span>
              </>
            )}
            {/* No hairline over the first row, under a sub-header or not (ROWS). */}
            <ul className="[&>li:first-child]:border-t-0">
              {list.map((r, i) => {
                const chosen = r.id === chosenId || !!r.chosen;
                // Several can be chosen at once in a toggling picker: no fill then (two filled rows would lose the line between them), the check button says it.
                const filled = chosen && !toggles;
                const parts = r.parts ?? (r.meta ? [r.meta] : []);
                return (
                  // The chosen row's fill stands in for the hairlines on either side of it (r5 G1, as a menu's chosen row).
                  <li key={r.id} className={cn('border-t', filled || list[i - 1]?.id === chosenId ? 'border-transparent' : 'border-ink/12')}>
                    {/* ROWS: the row air (12 px of ink, the 44 px button's frame included), the name cap-trimmed so the meta sits 8 px under it and the symbol and button centre on the text block. */}
                    <div className={cn('grid items-center gap-x-3 rounded-lg py-(--row-air)', filled && 'bg-fill')} style={{ gridTemplateColumns: columns }}>
                      {symbols && (r.symbol ? <SymbolDisc {...r.symbol} className="size-10" /> : <span />)}
                      <span className="library-picker-text min-w-0">
                        <span className={cn('row-title block text-base font-bold', r.disabled && !chosen ? 'text-ink-muted' : 'text-ink')}>{r.name}</span>
                        {parts.length > 0 && <span className="library-row-parts text-sm">{parts.map((part, n) => <span key={n}>{part}</span>)}</span>}
                      </span>
                      {details && (r.details ? (
                        <button type="button" aria-label={`Show description of ${r.name}`} aria-expanded={open.has(r.id)} aria-controls={`pick-details-${r.id}`} onClick={() => toggle(r.id)}
                          className="touch-target grid size-11 place-items-center rounded-[10px] text-ink-muted hover:bg-fill focus-visible:outline-2 focus-visible:outline-brand">
                          <ChevronDown className={cn('size-5 transition-transform', open.has(r.id) && 'rotate-180')} aria-hidden="true" />
                        </button>
                      ) : <span />)}
                      {chosen && toggles
                        ? <Button type="button" variant="soft" className="w-full px-0!" aria-pressed disabled={r.disabled} onClick={() => toggles.onUnpick(r.id)} aria-label={`Take back ${r.name}`}><Check className="size-4 text-brand-ink" strokeWidth={2} aria-hidden="true" /></Button>
                        : chosen
                        ? <span className="flex justify-end pr-3"><Check className="size-4 text-brand-ink" strokeWidth={2} aria-hidden="true" /><span className="sr-only">Chosen</span></span>
                        : <Button type="button" variant="soft" className="w-full px-0!" disabled={r.disabled} aria-describedby={r.disabled ? r.describedBy : undefined} onClick={() => setSaid(onPick(r.id))} aria-label={`${action} ${r.name}`}>{action}</Button>}
                    </div>
                    {r.details && open.has(r.id) && <div id={`pick-details-${r.id}`}>{r.details}</div>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {rows.length > SHOWN_MAX && (
          <p className="py-2 text-xs text-ink-muted">Showing {SHOWN_MAX} of {rows.length}. Search to narrow the list.</p>
        )}
      </div>
      {/* 12 px of ink under the list: the words cap-trimmed, the line keeps its 20 px so a refusal moves nothing. */}
      <p role="status" className={cn('min-h-5 shrink-0 pt-3 text-sm', toggles?.problem ? 'text-danger-ink' : 'text-success-ink')}>{(toggles?.problem ?? said) && <span className="block [text-box:trim-both_cap_alphabetic]">{toggles?.problem ?? said}</span>}</p>
    </Modal>
  );
}
