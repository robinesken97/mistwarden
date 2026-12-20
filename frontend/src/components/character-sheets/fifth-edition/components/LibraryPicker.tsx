/**
 * A 5E sheet editor's "Add from library": the campaign's Item or Spell
 * Library as a searchable list, each row adding to the sheet's form. Nothing
 * is saved until the sheet is; the server checks the links then. The lists
 * are the campaign's as the server shows this reader (a player never gets a
 * hidden item), read again when the dialog opens.
 *
 * PickerDialog is the one picker design of every screen (Robin 13.12., night
 * briefs B15; mocks aura-zone 6, itemvar 12, round 5 and 7): a search field
 * with the hit count in it (left out where the one group's own count says it),
 * up to two filters in the Library's filter row (a filter with nothing to
 * choose is not passed; a lone one stands flush left), the rows as library
 * rows (40 px ring, name 16/20 bold, the key facts 6 px under it with short
 * hairlines) grouped under 16/20 headers with their count beside them (by
 * level, by kind, by class with the class's symbol), one action in a fixed
 * 80 px slot ("Add", "Use"), and the row already chosen filled one step
 * lighter with an accent check in that slot.
 *
 * Two buttons below (Robin 19.12.): Cancel, the X and Escape are one way out
 * (`onClose`), and the caller takes back what was pressed since the dialog
 * opened; Done (`onDone`) keeps it. A picker that closes on its first press
 * has no `onDone` and so only Cancel.
 */

import { Children, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Package, Search, Sparkles, type LucideIcon } from 'lucide-react';
import Modal, { OVER_FOOTER, SCROLL_TO_EDGE } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { BlockHeader, Hint } from '@/components/ui/Block';
import { queryKeys, useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import { cn } from '@/utils/cn';
import { apiErrorMessage } from '@/utils/errors';
import { levelInWords, spellOnClassList } from '@/utils/spells';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { itemDisplayName, itemMeta, itemSymbol, libraryItemFacts, rangeInBrief, spellSymbol, type SpellSymbolSpec } from '@/utils/libraryRowContent';
import { FilterSelect, metaNodes } from '@/components/campaign/LibraryRow';
import { LibraryFilterRow } from '@/components/campaign/LibraryControls';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import { classPicture } from '@/utils/libraryRowContent';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';

// shortcut: the first 200 matches are drawn, so an imported library of thousands stays light on an old iPad; a virtual list if that is ever too few.
const SHOWN_MAX = 200;
/** The least height (px) of a picker's search field, count and list together, for a list of one or two, or none. */
const HEIGHT_MIN = 200;
const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const MUNDANE = 'mundane';
/** The last group of a spell picker by class: spells on no class's list. */
const NO_LIST = 'Other spells';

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
  symbol?: SpellSymbolSpec;
  /** Shown under the row behind a chevron toggle; the toggle does not add the row. */
  details?: React.ReactNode;
  /** In a picker that `toggles`: the row is picked (filled, a check button that takes it back). */
  chosen?: boolean;
  /** The row's action cannot be pressed (its prerequisite is unmet, or the count is full: the picker's count line says so once for the list). */
  disabled?: boolean;
  /** The id of the text that says why a disabled row is off, for its button's accessible description. */
  describedBy?: string;
  /** This row's word in place of the picker's `action` ("Replace" on a known option, "Keep" on the one going out). */
  action?: string;
  /** The row goes out with Done (the option being replaced): its name struck through. */
  struck?: boolean;
}

/** What a pick answers: the line saying what it did ("Added Rope."), or `{ refused }` for the words of a pick that was not made (shown as an alert in the danger colour). */
export type PickReply = string | { refused: string };

/**
 * A picker that takes several, each pressed on and taken back (the sheet's choices: Invocations, Metamagic). The rows say which are
 * `chosen`; the dialog changes nothing itself.
 */
export interface PickerToggles {
  /** Takes a chosen row back (its check is the button, filled as the Choose beside it, so every row keeps the same air around its hairlines). Nothing is saved by a press: Done sends the whole draft. */
  onUnpick: (id: string) => void;
  /** Under the search field: a question a pick needs ("Name the humanoids to finish."). Never a line that comes and goes with the count: it would move the list under the finger. */
  summary?: React.ReactNode;
  /** The server's refusal, in the status line in place of what the last pick said. */
  problem?: string;
  /** A short list (up to 8 options) needs no search field. */
  noSearch?: boolean;
  /** The choice has a target number: false while a pick is open (the closing button is off), true once it is complete or nothing is left to choose (the button is primary). Left out: no number, the button stays as it is. */
  complete?: boolean;
  /** The id of the line that says why the Choose buttons or the closing button are off (the buttons' accessible description). */
  countId?: string;
  /** Why the Choose buttons are off while the choice is full ("Remove one to choose another."): not drawn, but their tooltip, and the text `countId` names for a screen reader. Not with a `countId` that names a visible line. */
  offReason?: string;
  /**
   * The choice's count. While it is not met the closing button is off and reads "1 of 3 chosen" (Robin 20.12.: no line of its own for the number); met,
   * or left out (a replace, a choice with nothing to count), it reads "Done".
   */
  count?: { picked: number; of: number };
  /** The draft is being saved: no way out until the server has answered. */
  busy?: boolean;
  /** A button on the search field's row, at its right (Replace one); on a list without a search field, a row of its own at the right. */
  beside?: React.ReactNode;
  /** A line directly under one group's sub-header that explains the whole group (Replace: "Choose one to replace."); it carries the id the Choose buttons it holds back are described by. */
  groupNote?: { group: string; text: string; id: string };
}

interface PickerProps<T> {
  /** null: the instance's library (the builder without a campaign). */
  campaignId: string | null;
  /** Cancel, the X and Escape: the caller takes back what was added since the dialog opened. */
  onClose: () => void;
  /** Done: what was added stays. Left out by a picker that closes on its first press. */
  onDone?: () => void;
  /** Adds the row to the form; says what it did ("Added Rope.") or why it did not ({ refused }). */
  onPick: (row: T) => PickReply;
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
export function ItemPicker({ campaignId, onClose, onDone, onPick, title = 'Add item from library', action, chosenId, kind: firstKind = '' }: PickerProps<ItemSummary> & { title?: string; action?: string; chosenId?: string; kind?: string }) {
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
      // A filter with one thing to choose is not drawn (the library's own filters, LibraryFilterRow).
      filters={[
        kinds.length > 1 && (
          <FilterSelect key="kind" aria-label="Kind" widest={['Kind', ...kinds.map(capital)]} short={kind === '' ? 'Kind' : capital(kind)} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">All kinds</option>
            {kinds.map((k) => <option key={k} value={k}>{capital(k)}</option>)}
          </FilterSelect>
        ),
        rarities.length > 0 && (
          <FilterSelect key="rarity" aria-label="Rarity" widest={['Rarity', MUNDANE, ...rarities].map(capital)} short={rarity === '' ? 'Rarity' : capital(rarity)} value={rarity} onChange={(e) => setRarity(e.target.value)}>
            <option value="">All rarities</option>
            <option value={MUNDANE}>Mundane</option>
            {rarities.map((r) => <option key={r} value={r}>{capital(r)}</option>)}
          </FilterSelect>
        ),
      ]}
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
      onDone={onDone}
      action={action}
      chosenId={chosenId}
    />
  );
}

/** The class lists a spell stands under: those it is on (of the asked ones), else the last group. */
function listsOf(spell: SpellSummary, classLists?: readonly string[]): string[] {
  const on = (spell.classes ?? []).filter((c) => !classLists?.length || classLists.some((l) => l.trim().toLowerCase() === c.toLowerCase()));
  return on.length > 0 ? on : [NO_LIST];
}

/** `maxLevel`: only spells up to that level, as a level-up may learn (Mistwarden, 2026-12-06). */
/** `classLists`: only the spells on one of these classes' lists (spellOnClassList), as a feature's pick from a list (Bonus Cantrip) asks. */
/** `byClass`: the spells stand under the class lists they are on, each head with the class's symbol (a spell on several lists under each; chosen in one is chosen in all); true where the pick draws on several lists (Pact of the Tome: any class's), by default where `classLists` names more than one. One list, or none asked: by level. */
/** `title`, `action`, `chosenId`: as PickerDialog's, for a field that takes one spell ("Use", Apply effect). `icon`: the title tile's. */
/** `toggles` and `rowState`: a picker that takes several, each taken back by its check (a feature's spells to learn: Pact of the Tome's cantrips), as PickerDialog's `toggles`. */
export function SpellPicker({ campaignId, onClose, onDone, onPick, maxLevel = 9, initialLevel, classLists, byClass, icon = Sparkles, title = 'Add spell from library', action, chosenId, toggles, rowState }: PickerProps<SpellSummary> & {
  maxLevel?: number; initialLevel?: number; classLists?: readonly string[]; byClass?: boolean; icon?: ReactElement | LucideIcon; title?: string; action?: string; chosenId?: string;
  toggles?: Omit<PickerToggles, 'onUnpick'> & { onUnpick: (spell: SpellSummary) => void };
  rowState?: (spell: SpellSummary) => Pick<Row, 'chosen' | 'disabled' | 'describedBy'>;
}) {
  const query = useCampaignSpellsQuery(campaignId, true);
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState(initialLevel === undefined ? '' : String(initialLevel));
  const [list, setList] = useState('');
  const classed = byClass ?? (classLists?.length ?? 0) > 1;
  const spells = useMemo(() => (query.data ?? []).filter((s) => s.level <= maxLevel && (!classLists?.length || classLists.some((c) => spellOnClassList(s, c)))), [query.data, maxLevel, classLists]);
  const lists = useMemo(() => [...new Set(spells.flatMap((s) => listsOf(s, classLists)))].sort((a, b) => Number(a === NO_LIST) - Number(b === NO_LIST) || a.localeCompare(b)), [spells, classLists]);
  // Rows: by level, then name, under their level; or under each class list they are on, each list's by level then name.
  const found = spells.filter((s) => contains(s.name, search) && (level === '' || s.level === Number(level)))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const placed = classed ? lists.flatMap((l) => (list === '' || list === l ? found.filter((s) => listsOf(s, classLists).includes(l)).map((s) => [l, s] as const) : [])) : found.map((s) => [levelInWords(s.level), s] as const);
  // A filter with nothing to choose is not drawn: one level (cantrips only) leaves the level filter out, and a classed list with one level offers the class instead.
  const levelFilter = maxLevel > 0;
  const classFilter = classed && !levelFilter && lists.length > 1;
  // A level beside the facts only where the rows differ in it: not under a level filter, and not where the list offers one level.
  const levelPart = classed && levelFilter && level === '' && new Set(spells.map((s) => s.level)).size > 1;
  return (
    <PickerDialog
      campaignId={campaignId}
      title={title}
      icon={icon}
      action={action}
      chosenId={chosenId}
      what="spells"
      search={search}
      onSearch={setSearch}
      filters={[
        levelFilter && (
          <FilterSelect key="level" aria-label="Level" widest={['Level', 'Lv 9', 'Cantrip']} short={level === '' ? 'Level' : level === '0' ? 'Cantrip' : `Lv ${level}`} value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">All levels</option>
            {LEVELS.filter((l) => l <= maxLevel).map((l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
          </FilterSelect>
        ),
        classFilter && (
          <FilterSelect key="class" aria-label="Class" widest={['Class', ...lists]} short={list === '' ? 'Class' : list} value={list} onChange={(e) => setList(e.target.value)}>
            <option value="">All classes</option>
            {lists.map((l) => <option key={l} value={l}>{l}</option>)}
          </FilterSelect>
        ),
      ]}
      query={query}
      total={spells.length}
      groupPicture={classed ? (group) => classPicture({ name: group }) : undefined}
      rows={placed.map(([group, s]) => {
        const facts: React.ReactNode[] = [levelPart && levelInWords(s.level), s.school, s.castingTime, s.range && rangeInBrief(s.range)].filter((p): p is string => !!p);
        return { id: s.id, name: s.name, parts: facts, group, symbol: spellSymbol(s), details: <SpellDetails campaignId={campaignId} spell={s} bare />, ...rowState?.(s) };
      })}
      onPick={(id) => onPick(spells.find((s) => s.id === id)!)}
      onClose={onClose}
      onDone={onDone}
      // Complete also where picks are open but every spell the list offers is chosen (or it has none): judged on the whole list, never on the rows a search leaves.
      toggles={toggles && { ...toggles, onUnpick: (id) => toggles.onUnpick(spells.find((s) => s.id === id)!), complete: toggles.complete === false ? !query.isLoading && !spells.some((s) => !rowState?.(s).chosen) : toggles.complete }}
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

export function PickerDialog({ campaignId, title, icon, what, search, onSearch, filters, query, total, rows, groupPicture, onPick, onClose, onDone, action = 'Add', chosenId, toggles }: {
  /** Left out for a list that is not the item or spell library (feats): nothing to read again. */
  campaignId?: string | null;
  title: string;
  /** The title's tile: the library's icon (items, spells), as its tab shows it; a drawn 20 px element for a class's symbol (SymbolGlyph). */
  icon: LucideIcon | ReactElement;
  what: string;
  search: string;
  onSearch: (value: string) => void;
  /** Up to two FilterSelects as a list (an entry that is false is left out), drawn in the Library's filter row; a filter with one thing to choose is not passed, none passed draws no row. */
  filters: React.ReactNode;
  query: { isLoading: boolean; isError: boolean; error: unknown };
  total: number;
  rows: Row[];
  /** A group's symbol picture before its head (a class's), where it has one. */
  groupPicture?: (group: string) => string | undefined;
  onPick: (id: string) => PickReply;
  /** Cancel, the X and Escape. */
  onClose: () => void;
  /** Done; left out: the picker closes on its first press and has only Cancel. */
  onDone?: () => void;
  /** The action's word in each row's slot: "Add" (a sheet), "Use" (a field that takes one). Its button is named "<action> <name>". */
  action?: string;
  /** The row already chosen (a field's value): filled one step lighter, an accent check in place of the action. */
  chosenId?: string;
  toggles?: PickerToggles;
}) {
  const [said, setSaid] = useState<PickReply>('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  const shownRows = rows.slice(0, SHOWN_MAX);
  const filterList = Children.toArray(filters);
  // A row under two groups (a spell on two class lists) is one row of the list: counted once, chosen in both.
  const found = new Set(rows.map((r) => r.id)).size;
  const byGroup = grouped(shownRows);
  // A spell that stands under two groups says its group in the names of its buttons (a screen reader reads no region before each).
  const twice = new Set(shownRows.filter((r, i) => shownRows.findIndex((o) => o.id === r.id) !== i).map((r) => r.id));
  // The refusal, an alert, takes the place of what the last pick said.
  const refusal = toggles?.problem ?? (typeof said === 'object' ? said.refused : '');
  // One set of columns for the whole list, so every row's toggle and action stand in the same place.
  const symbols = shownRows.some((r) => r.symbol);
  const details = shownRows.some((r) => r.details);
  const columns = [symbols && '2.5rem', 'minmax(0,1fr)', details && '2.75rem', '5rem'].filter(Boolean).join(' ');
  // As tall as the whole list needs (a choice of three is no sheet of 90 % of the screen), never shorter than HEIGHT_MIN, at most the screen's share. Taken
  // while the list is whole and no row is open, and it never shrinks: a search or a filter leaves the dialog where it stands. Until a list is read, and where
  // it opens filtered (a level first, weapons first), the full height.
  const [height, setHeight] = useState<number>();
  const headRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const whole = !query.isLoading && !query.isError && found === total && open.size === 0;
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!whole || !list) return;
    // offsetHeight: the dialog opens scaled. 2 for the list's lines, 1 for the pixel's fraction offsetHeight drops, so a list that fits has no scrollbar.
    const measure = () => setHeight((h) => Math.max(h ?? HEIGHT_MIN, headRef.current!.offsetHeight + list.offsetHeight + 3));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [whole]);
  // The list ends on a whole row: a row cut by the footer's hairline reads as text over text, and its own line 4 px over that hairline as two lines.
  // The room left under the last whole row is taken off the dialog's height, so the footer's line stands right under that row. Measured by
  // offsets from the list's top (the dialog opens scaled; the edges do not move with the scroll), again when the window, the fonts or the rows change.
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const scroller = scrollRef.current;
    if (!whole || !body || !scroller) return;
    const fit = () => {
      body.style.maxHeight = '';
      const room = scroller.clientHeight;
      if (scroller.scrollHeight <= room) return;
      let edge = 0;
      scroller.querySelectorAll('li').forEach((li) => {
        let top = 0;
        for (let n: HTMLElement | null = li; n && n !== scroller; n = n.offsetParent as HTMLElement | null) top += n.offsetTop;
        const bottom = top + li.offsetHeight;
        if (bottom <= room && bottom > edge) edge = bottom;
      });
      if (edge > 0 && edge < room) body.style.maxHeight = `${body.offsetHeight - (room - edge)}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    void document.fonts?.ready.then(fit);
    // A frame later: fitting changes the scroller's size, which inside the observer's own delivery is a loop.
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => requestAnimationFrame(fit));
    // The list's own size, and the scroller's: a refusal under the list takes room from it.
    if (listRef.current) observer?.observe(listRef.current);
    observer?.observe(scroller);
    return () => { window.removeEventListener('resize', fit); observer?.disconnect(); };
  }, [whole, height, rows.length]);
  // A choice with a target number: the closing button is off until it is complete and says how far the count is, "1 of 3 chosen" (Robin 20.12.); a met count (the
  // choice is held back by something else) and a replace read "Done", off.
  const off = toggles?.complete === false;
  const count = toggles?.count;
  const label = off && count && count.picked !== count.of ? `${count.picked} of ${count.of} chosen` : 'Done';
  const reasonId = useId();
  // The count said aloud when it changes, never when the dialog opens: "2 of 3 chosen", and "Complete" once nothing is open. The button's own words are read
  // on focus only, so the two never read together.
  const spoken = count ? `${count.picked} of ${count.of} chosen${toggles?.complete ? '. Complete.' : ''}` : '';
  const [announced, setAnnounced] = useState('');
  const lastSaid = useRef(spoken);
  useEffect(() => {
    if (lastSaid.current === spoken) return;
    lastSaid.current = spoken;
    setAnnounced(spoken);
  }, [spoken]);
  const reason = off && count && count.picked !== count.of ? (count.picked < count.of ? `Choose ${count.of - count.picked} more to finish.` : `Remove ${count.picked - count.of} to finish.`) : '';
  return (
    // Over the editor, which may itself be a dialog; Escape closes this one only.
    <Modal
      open
      onClose={onClose}
      title={title}
      icon={icon}
      layer="overlay"
      fitContent
      closeDisabled={toggles?.busy}
      footer={<>
        <Button type="button" variant="soft" disabled={toggles?.busy} onClick={onClose}>Cancel</Button>
        {/* A choice with a target number: off until it is complete, then the primary button, as it is where there is no number. */}
        {onDone && <Button type="button" variant={off ? 'soft' : 'soft-accent'} disabled={off} loading={toggles?.busy} aria-describedby={off ? [reason && reasonId, toggles?.countId].filter(Boolean).join(' ') || undefined : undefined}
          // Off, its words stay readable (muted ink, 6.3:1), not the half-faded ink of any other off button.
          // The fill as dimmed as an off Choose button's (opacity 50 % of fill over the card), the words not dimmed at all.
          className={off ? 'disabled:opacity-100 disabled:bg-fill/50 disabled:text-ink-muted' : undefined} onClick={onDone}>{label}</Button>}
      </>}
    >
      {campaignId !== undefined && <RefreshLibraryLists campaignId={campaignId} />}
      <div ref={bodyRef} className="flex min-h-0 flex-col" style={{ height: height ?? '90dvh' }}>
      <div ref={headRef} className="flex shrink-0 flex-col gap-3 pb-3">
        {/* The search field: the icon, the query, the hit count; the field is the input's frame. */}
        {!toggles?.noSearch && <div className={cn(!!toggles?.beside && 'flex items-center gap-3')}><label className={cn('grid h-11 grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-2 rounded-xl bg-fill pr-4 pl-3 text-ink-muted has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand', !!toggles?.beside && 'min-w-0 flex-1')}>
          <Search className="size-4" aria-hidden="true" />
          <input type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder={`Search ${what}`} aria-label={`Search ${what}`}
            className="h-full min-w-0 bg-transparent text-base text-ink outline-none placeholder:text-ink-muted [&::-webkit-search-cancel-button]:hidden" />
          {/* One group says its own count: the hit count is left out then, so no number stands twice. */}
          {!query.isLoading && !query.isError && !(byGroup.length === 1 && byGroup[0].group) && <span aria-live="polite" className={cn('text-sm whitespace-nowrap tabular-nums [text-box:trim-both_cap_alphabetic]', !!toggles?.beside && 'max-sm:hidden')}>{hits(found, what)}</span>}
        </label>{toggles?.beside && <div className="shrink-0">{toggles.beside}</div>}</div>}
        {/* No search field: the lone button has a row of its own, at the right. */}
        {toggles?.noSearch && toggles.beside && <div className="flex justify-end">{toggles.beside}</div>}
        {toggles?.summary}
        {/* 12 px from the last box or note to the list's hairline (a filled box keeps 12 from its frame to a hairline). The Library's filter row: the first filter's words on the text line, 4 px of box (about 20 of ink) from the search field and from the list's hairline. */}
        {/* Under a hint line the filter's fill (open, 44 px) stands 12 px from it, so it never runs into the words (rules §3, the pending ghost select under a label: 12 to the fill). Otherwise the Library's row: the words 4 px of box from the field. */}
        {filterList.length > 0 && <div className={cn('-mb-2', !toggles?.summary && '-mt-2')}><LibraryFilterRow inline>{filterList}</LibraryFilterRow></div>}
      </div>
      {/* The hairlines stand on the text line (this box); the scroll area inside reaches the card's edge, so the bar is in the margin and not on the Choose buttons. */}
      <div className="flex min-h-0 flex-1 flex-col border-y border-ink/12">
      <div ref={scrollRef} className={cn('relative min-h-0 flex-1 overflow-y-auto', SCROLL_TO_EDGE)}>
      <div ref={listRef} className="flow-root">
        {query.isLoading && <p className="py-6 text-sm text-ink-muted">Loading {what}...</p>}
        {query.isError && <p className="py-6 text-sm text-danger-ink">{apiErrorMessage(query.error) ?? `Could not load the ${what}.`}</p>}
        {!query.isLoading && !query.isError && rows.length === 0 && (
          <p className="py-6 text-sm text-ink-muted">{total === 0 ? `The library has no ${what} yet.` : `No ${what} match.`}</p>
        )}
        {byGroup.map(({ group, rows: list }, g, groups) => {
          const note = group !== undefined && toggles?.groupNote?.group === group ? toggles.groupNote.text : undefined;
          return (
          // The count is every match of the group, also past the 200 drawn. After a group whose last row is the chosen one, its fill stands in for the hairline, as between rows.
          <section key={group ?? ''} aria-label={group} className={cn('relative flow-root border-t pb-[calc(var(--grp-line)-var(--row-air))] first:border-t-0 last:pb-0', chosenId !== undefined && groups[g - 1]?.rows[groups[g - 1].rows.length - 1].id === chosenId ? 'border-transparent' : 'border-ink/12')}>
            {group && (
              // ROWS group break: 16 px of ink on both sides of the group's hairline (the last row's 12 of air and the section's 4), 16 from the
              // sub-header's baseline to the first row's ink (--sub-gap, 12 of it that row's own air). flow-root: the first group's margin stays inside it.
              // The count muted 16/400 on the header's baseline right beside it (BlockHeader count, as the token roster's and the creature library's); a class's symbol before it, 20 px in the accent ink.
              <BlockHeader tone="sub" as="h3" count={rows.filter((r) => r.group === group).length} icon={groupPicture?.(group) && <SymbolGlyph src={groupPicture(group)!} />} className={cn(
                // The first group, under the filter row or not: the group break's 16 of ink under the list's hairline.
                'mt-(--grp-line)',
                // A filled first row (the chosen one) starts at its frame, which is its ink: the whole 16 px, not the 4 that its own air completes.
                note ? 'mb-3' : !toggles && (list[0].id === chosenId || list[0].chosen) ? 'mb-(--sub-gap)' : 'mb-[calc(var(--sub-gap)-var(--row-air))]')}>{group}</BlockHeader>
            )}
            {/* A note on the whole group: 12 px of ink under the sub-header's words (describing text under its title), then 24 to the first row (a lead text's, rules §1). */}
            {note && <Hint id={toggles!.groupNote!.id} className="mb-[calc(1.5rem-var(--row-air))] lining-nums">{note}</Hint>}
            {/* No hairline over the first row, under a sub-header or not (ROWS). */}
            <ul className="[&>li:first-child]:border-t-0">
              {list.map((r, i) => {
                const chosen = r.id === chosenId || !!r.chosen;
                // Several can be chosen at once in a toggling picker: no fill then (two filled rows would lose the line between them), the check button says it.
                const filled = chosen && !toggles;
                const parts = r.parts ?? (r.meta ? [r.meta] : []);
                // A row under two groups opens in its own, kept by the group's name and the row (the groups' places shift under a search or a filter); the page's ids are slugs (an aria link is a list split at spaces).
                const rk = `${group ?? ''}|${r.id}`;
                const domId = `pick-details-${`${group ?? ''}-${r.id}`.replace(/\W+/g, '-')}`;
                const where = twice.has(r.id) && group ? ` (${group})` : '';
                return (
                  // The chosen row's fill stands in for the hairlines on either side of it (r5 G1, as a menu's chosen row).
                  <li key={r.id} className={cn('border-t', filled || list[i - 1]?.id === chosenId ? 'border-transparent' : 'border-ink/12')}>
                    {/* ROWS: the row air (12 px of ink, the 44 px button's frame included), the name cap-trimmed so the meta sits 8 px under it and the symbol and button centre on the text block. */}
                    <div className={cn('grid items-center gap-x-3 rounded-lg py-(--row-air)', filled && 'bg-fill')} style={{ gridTemplateColumns: columns }}>
                      {symbols && (r.symbol ? <SymbolDisc {...r.symbol} className="size-10" /> : <span />)}
                      <span className="library-picker-text min-w-0">
                        <span className={cn('row-title block text-base font-bold', (r.disabled && !chosen) || r.struck ? 'text-ink-muted' : 'text-ink', r.struck && 'line-through')}>{r.name}</span>
                        {parts.length > 0 && <span className="library-row-parts text-sm">{parts.map((part, n) => <span key={n}>{part}</span>)}</span>}
                      </span>
                      {details && (r.details ? (
                        <button type="button" aria-label={`Show description of ${r.name}${where}`} aria-expanded={open.has(rk)} aria-controls={domId} onClick={() => toggle(rk)}
                          className="touch-target grid size-11 place-items-center rounded-[10px] text-ink-muted hover:bg-fill focus-visible:outline-2 focus-visible:outline-brand">
                          <ChevronDown className={cn('size-5 transition-transform', open.has(rk) && 'rotate-180')} aria-hidden="true" />
                        </button>
                      ) : <span />)}
                      {chosen && toggles
                        ? <Button type="button" variant="soft" className="w-full px-0!" aria-pressed disabled={r.disabled} onClick={() => toggles.onUnpick(r.id)} aria-label={`Take back ${r.name}${where}`}><Check className="size-4 text-brand-ink" strokeWidth={2} aria-hidden="true" /></Button>
                        : chosen
                        ? <span className="flex justify-center"><Check className="size-4 text-brand-ink" strokeWidth={2} aria-hidden="true" /><span className="sr-only">Chosen</span></span>
                        : (() => {
                          const choose = <Button type="button" variant="soft" className="w-full px-0!" disabled={r.disabled} aria-describedby={r.disabled ? r.describedBy : undefined} onClick={() => setSaid(onPick(r.id))} aria-label={`${r.action ?? action} ${r.name}${where}`}>{r.action ?? action}</Button>;
                          // A button off for the count says why in a tooltip too (the line itself is not drawn: it would move the list).
                          return r.disabled && r.describedBy && toggles?.offReason ? <Tooltip content={toggles.offReason} className="w-full">{choose}</Tooltip> : choose;
                        })()}
                    </div>
                    {r.details && open.has(rk) && <div className="grid gap-x-3" style={{ gridTemplateColumns: columns }}><div id={domId} className={cn('picker-row-details min-w-0', symbols ? 'col-[2/-1]' : 'col-[1/-1]')}>{r.details}</div></div>}
                  </li>
                );
              })}
            </ul>
          </section>
          );
        })}
        {rows.length > SHOWN_MAX && (
          <p className="py-2 text-xs text-ink-muted">Showing {SHOWN_MAX} of {rows.length}. Search to narrow the list.</p>
        )}
      </div>
      </div>
      </div>
      {/* A refusal or what was done: 16 px of ink under the list's hairline, 12 over the footer's buttons (OVER_FOOTER); empty it takes no room, so the hairline is as far over Done as the card's padding under it, like any dialog's body. */}
      <Hint role="status" className={cn('mt-4 shrink-0 text-success-ink! empty:mt-0', OVER_FOOTER)}>{refusal ? '' : typeof said === 'string' ? said : ''}</Hint>
      <Hint role="alert" className={cn('mt-4 shrink-0 text-danger-ink! empty:mt-0', OVER_FOOTER)}>{refusal}</Hint>
      {reason && <span id={reasonId} className="sr-only">{reason}</span>}
      {toggles?.offReason && toggles.countId && <span id={toggles.countId} className="sr-only">{toggles.offReason}</span>}
      {count && <span role="status" className="sr-only">{announced}</span>}
      </div>
    </Modal>
  );
}
