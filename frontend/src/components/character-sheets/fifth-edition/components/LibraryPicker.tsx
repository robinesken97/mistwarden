/**
 * A 5E sheet editor's "Add from library": the campaign's Item or Spell
 * Library as a searchable list, each row adding to the sheet's form. Nothing
 * is saved until the sheet is; the server checks the links then. The lists
 * are the campaign's as the server shows this reader (a player never gets a
 * hidden item), read again when the dialog opens.
 *
 * PickerDialog is the one picker design of every screen (sketch bibliothek,
 * 8-picker): the title with who it is for under it, the search field and the
 * Library's filter track over one line (a filter with nothing to choose is not
 * passed), then the sheet's rows (SheetRow: pressed, a row opens its facts and
 * text in place) under group heads with their count, one action in an 80 px
 * slot ("Add", "Use"), and a row already chosen with only an accent check there.
 *
 * Two buttons below (Robin 19.12.): Cancel, the X and Escape are one way out
 * (`onClose`), and the caller takes back what was pressed since the dialog
 * opened; Done (`onDone`) keeps it. A picker that closes on its first press
 * has no `onDone` and so only Cancel.
 */

import { Children, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Package, Sparkles, type LucideIcon } from 'lucide-react';
import Modal, { OVER_FOOTER } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { BlockHeader, Hint } from '@/components/ui/Block';
import { queryKeys, useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import { useRowsNear } from '@/hooks/useRowsNear';
import { cn } from '@/utils/cn';
import { apiErrorMessage } from '@/utils/errors';
import { levelInWords, spellOnClassList } from '@/utils/spells';
import { sheetClassLevels } from '@/utils/rules/fifthEdition';
import Tooltip from '@/components/ui/Tooltip';
import SheetRow, { type SheetDetails, type SheetRowProps } from '@/components/sheet/SheetRow';
import { ringOf, SpellSymbol } from '@/components/sheet/tab-spells/SpellLine';
import { markOf, type SpellsRow } from '@/components/sheet/tab-spells/model';
import { useScrollMore } from '@/components/ui/ScrollCue';
import { SearchBox } from '@/components/ui/SearchBox';
import { itemDetailFacts, itemLine, itemSourceLine, ItemText } from '@/components/campaign/ItemLibrary';
import { spellFacts, spellSourceLine, SpellText } from '@/components/campaign/SpellLibrary';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { fromSources, itemDisplayName, itemSymbol, libraryItemFacts, rangeInBrief, type SpellSymbolSpec } from '@/utils/libraryRowContent';
import type { RingKind } from '@/utils/spellKinds';
import { FilterSelect, SourceFilter, useLibrarySources } from '@/components/campaign/LibraryRow';
import { LibraryFilterRow } from '@/components/campaign/LibraryControls';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import { classPicture } from '@/utils/libraryRowContent';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';

// shortcut: the first 200 matches are drawn, so an imported library of thousands stays light on an old iPad; a virtual list if that is ever too few.
/** Who a pick is for, under the dialog's title: ["Jonas", "Paladin 5"]. */
export const pickerSubtitle = (name: string, data: unknown): string[] =>
  [name, ...sheetClassLevels(data).map((c) => `${c.name} ${c.level}`)].filter(Boolean);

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
  /** The key facts, whole, with short hairlines between them; a node for a die with its damage type's symbol (metaNodes). A function: opened, the line drops what the facts below repeat. */
  parts?: ReactNode[] | ((open: boolean) => ReactNode[]);
  /** The group the row is listed under ("Level 3", "Armor"); the caller sorts the rows by group, a group's rows come together under its first. */
  group?: string;
  /** A glyph for the row's own ring (`tone`, `mark` as a sheet row's), or a whole 40 px disc (SymbolDisc). */
  symbol?: ReactElement | (SpellSymbolSpec & { fill?: string; glyph?: string });
  tone?: RingKind;
  mark?: SheetRowProps['mark'];
  /** What a press on the row opens in place; it does not add the row. A function is asked only for a row that is drawn: a library has thousands. */
  details?: ReactElement | SheetDetails | (() => SheetDetails);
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
  /** Why the Choose buttons are off while the choice is full ("Remove one to choose another."): not drawn, but the text `countId` names for a screen reader. Not with a `countId` that names a visible line. */
  offReason?: string;
  /**
   * The choice's count. While it is not met the closing button is off and reads "1 of 3 chosen" (Robin 20.12.: no line of its own for the number); met,
   * or left out (a replace, a choice with nothing to count), it reads "Done".
   */
  count?: { picked: number; of: number };
  /** The draft is being saved: no way out until the server has answered. */
  busy?: boolean;
  /** A button in the first group's head, after a short hairline (Replace one); on a list without groups, a row of its own at the right. */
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
  onPick: (row: T, group?: string) => PickReply;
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

/** A picker that takes several, each taken back by its check; `rowState` says which rows are `chosen`. */
interface TakenBack<T> {
  toggles?: Omit<PickerToggles, 'onUnpick'> & { onUnpick: (row: T) => void };
  rowState?: (row: T) => Pick<Row, 'chosen' | 'disabled' | 'describedBy' | 'action'>;
}

/** `title`, `action`, `chosenId` and the first `kind` for a field that takes one item (the hand damage's Weapon: "Use", weapons first). */
export function ItemPicker({ campaignId, onClose, onDone, onPick, title = 'Add item from library', subtitle, action, chosenId, kind: firstKind = '', toggles, rowState }: PickerProps<ItemSummary> & { title?: string; subtitle?: string | readonly string[]; action?: string; chosenId?: string; kind?: string } & TakenBack<ItemSummary>) {
  const query = useCampaignItemsQuery(campaignId, true);
  const trackEncumbrance = useOptionalCampaign()?.trackEncumbrance ?? false;
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState(firstKind);
  const [rarity, setRarity] = useState('');
  const [sources, setSources] = useState<string[]>([]);
  const { titles } = useLibrarySources(campaignId);
  const items = useMemo(() => query.data ?? [], [query.data]);
  const kinds = useMemo(() => [...new Set(items.map((i) => i.kind))].sort(), [items]);
  const rarities = useMemo(() => [...new Set(items.flatMap((i) => (i.rarity ? [i.rarity] : [])))], [items]);
  // By kind, then name: the picker lists them under their kind.
  const shown = items.filter((i) =>
    (contains(i.name, search) || contains(itemDisplayName(i.name), search))
    // One entry a name; a book's own is found under its source.
    && (!i.sameAs || sources.length > 0)
    && (kind === '' || i.kind === kind)
    && (rarity === '' || (rarity === MUNDANE ? i.rarity === null : i.rarity === rarity))
    // The campaign's version of a server item keeps that item's source, as in the Library.
    && fromSources({ source: i.source, campaignId: i.baseItemId ? null : i.campaignId }, sources))
    .sort((a, b) => a.kind.localeCompare(b.kind) || itemDisplayName(a.name).localeCompare(itemDisplayName(b.name)));
  return (
    <PickerDialog
      campaignId={campaignId}
      title={title}
      subtitle={subtitle}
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
        new Set(items.map((i) => i.source)).size > 1 && <SourceFilter key="source" campaignId={campaignId} sources={items.map((i) => i.source)} picks={sources} onPicks={setSources} />,
      ]}
      query={query}
      total={items.length}
      rows={shown.map((i) => ({
        id: i.id,
        name: itemDisplayName(i.name),
        parts: (open: boolean) => itemLine(i, trackEncumbrance, open, false),
        group: capital(i.kind),
        symbol: <SymbolGlyph src={itemSymbol(i.kind, i).src} className="size-5 text-ink" />,
        tone: i.kind === 'potion' && libraryItemFacts(i).useRoll ? 'helps' as const : undefined,
        details: () => ({ facts: itemDetailFacts(i, trackEncumbrance), actions: <ItemText campaignId={campaignId} item={i} />, source: itemSourceLine(i, titles) }),
        ...rowState?.(i),
      }))}
      onPick={(id) => onPick(items.find((i) => i.id === id)!)}
      onClose={onClose}
      onDone={onDone}
      toggles={toggles && { ...toggles, onUnpick: (id) => toggles.onUnpick(items.find((i) => i.id === id)!) }}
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
/** `ritual`: only those with the ritual tag. */
/** `schools`, `names`: only spells of these schools, or of these names (a feature's pick). */
/** `only`: only the spells of these ids, where the list is worked out by the caller (a replacement: the class's list and what features add to it). */
/** `byClass`: the spells stand under the class lists they are on, each head with the class's symbol (a spell on several lists under each; chosen in one is chosen in all); true where the pick draws on several lists (Pact of the Tome: any class's), by default where `classLists` names more than one. One list, or none asked: by level. */
/** `groupBy`: as `byClass`, but offering every spell, under each of the names it gives a spell (a character's casting classes), else "Other spells"; `onPick` hears the group. */
/** `title`, `action`, `chosenId`: as PickerDialog's, for a field that takes one spell ("Use", Apply effect). `icon`: the title tile's. */
/** `toggles` and `rowState`: a picker that takes several, each taken back by its check (a feature's spells to learn: Pact of the Tome's cantrips), as PickerDialog's `toggles`. `rowState` alone: a word in place of "Add" on a spell the character has (the builder). */
export function SpellPicker({ campaignId, onClose, onDone, onPick, maxLevel = 9, minLevel = 0, initialLevel, ritual, schools, names, classLists, only, byClass, groupBy, icon = Sparkles, title = 'Add spell from library', subtitle, action, chosenId, toggles, rowState, phoneSheetHandle }: PickerProps<SpellSummary> & {
  subtitle?: string | readonly string[]; maxLevel?: number; minLevel?: number; initialLevel?: number; ritual?: boolean; schools?: readonly string[]; names?: readonly string[]; classLists?: readonly string[]; only?: ReadonlySet<string>; byClass?: boolean; groupBy?: (spell: SpellSummary) => readonly string[]; icon?: ReactElement | LucideIcon; title?: string; action?: string; chosenId?: string;
  /** Off over a phone sheet (the level-up), as Modal's: that one already shows its grab handle. */
  phoneSheetHandle?: boolean;
} & TakenBack<SpellSummary>) {
  const query = useCampaignSpellsQuery(campaignId, true);
  const { titles } = useLibrarySources(campaignId);
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState(initialLevel === undefined ? '' : String(initialLevel));
  const [list, setList] = useState('');
  const classed = !!groupBy || (byClass ?? (classLists?.length ?? 0) > 1);
  const under = (s: SpellSummary) => {
    if (!groupBy) return listsOf(s, classLists);
    const on = groupBy(s);
    return on.length ? on : [NO_LIST];
  };
  const spells = useMemo(() => (query.data ?? []).filter((s) => s.level <= maxLevel && s.level >= minLevel && (!ritual || s.ritual) && (!schools || schools.includes(s.school?.toLowerCase() ?? '')) && (!names || names.some((n) => n.toLowerCase() === s.name.toLowerCase())) && (!only || only.has(s.id)) && (!classLists?.length || classLists.some((c) => spellOnClassList(s, c)))), [query.data, maxLevel, minLevel, ritual, schools, names, only, classLists]);
  const lists = [...new Set(spells.flatMap(under))].sort((a, b) => Number(a === NO_LIST) - Number(b === NO_LIST) || a.localeCompare(b));
  // Rows: by level, then name, under their level; or under each class list they are on, each list's by level then name.
  const found = spells.filter((s) => contains(s.name, search) && (level === '' || s.level === Number(level)))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const placed = classed ? lists.flatMap((l) => (list === '' || list === l ? found.filter((s) => under(s).includes(l)).map((s) => [l, s] as const) : [])) : found.map((s) => [levelInWords(s.level), s] as const);
  // A filter with nothing to choose is not drawn: one level (cantrips only) leaves the level filter out, and a classed list with one level offers the class instead.
  const levelFilter = maxLevel > minLevel;
  const classFilter = classed && (!levelFilter || !!groupBy) && lists.length > 1;
  // A level beside the facts only where the rows differ in it: not under a level filter, and not where the list offers one level.
  const levelPart = classed && levelFilter && level === '' && new Set(spells.map((s) => s.level)).size > 1;
  return (
    <PickerDialog
      campaignId={campaignId}
      phoneSheetHandle={phoneSheetHandle}
      title={title}
      subtitle={subtitle}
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
      rows={placed.map(([group, s]) => ({
        id: s.id,
        name: s.name,
        // As the Library's row: the mark says bonus action and reaction, a long casting time stays in words.
        parts: (open: boolean) => [levelPart && levelInWords(s.level), s.school && capital(s.school), markOf(s.castingTime) === 'long' && s.castingTime, !open && s.range && rangeInBrief(s.range)].filter((p): p is string => !!p),
        group,
        symbol: <SpellSymbol row={{ spell: s, linked: s } as unknown as SpellsRow} />,
        tone: ringOf(s),
        mark: markOf(s.castingTime),
        details: () => ({ facts: spellFacts(s), actions: <SpellText campaignId={campaignId} spell={s} />, source: spellSourceLine(s, titles) }),
        ...rowState?.(s),
      }))}
      onPick={(id, group) => onPick(spells.find((s) => s.id === id)!, group)}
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

export function PickerDialog({ campaignId, title, subtitle, icon, what, search, onSearch, filters, query, total, rows, groupPicture, onPick, onClose, onDone, action = 'Add', chosenId, toggles, summary = toggles?.summary, noSearch = toggles?.noSearch, size, phoneSheetHandle }: {
  /** Left out for a list that is not the item or spell library (feats): nothing to read again. */
  campaignId?: string | null;
  title: string;
  /** Who or what the pick is for, under the title: ["Jonas", "Paladin 5"]. */
  subtitle?: string | readonly React.ReactNode[];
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
  onPick: (id: string, group?: string) => PickReply;
  /** Cancel, the X and Escape. */
  onClose: () => void;
  /** Done; left out: the picker closes on its first press and has only Cancel. */
  onDone?: () => void;
  /** The action's word in each row's slot: "Add" (a sheet), "Use" (a field that takes one). Its button is named "<action> <name>". */
  action?: string;
  /** The row already chosen (a field's value): filled one step lighter, an accent check in place of the action. */
  chosenId?: string;
  toggles?: PickerToggles;
  /** The same two as `toggles` holds them, for a picker that takes one. */
  summary?: React.ReactNode;
  noSearch?: boolean;
  /** A wider dialog, for rows whose facts need it (beasts and their speeds). */
  size?: 'lg';
  phoneSheetHandle?: boolean;
}) {
  const [said, setSaid] = useState<PickReply>('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  const shownRows = rows.slice(0, SHOWN_MAX);
  const filterList = Children.toArray(filters);
  // A row under two groups (a spell on two class lists) is one row of the list: counted once, chosen in both.
  const found = new Set(rows.map((r) => r.id)).size;
  // A list without groups has one head too, with its count ("All options").
  const groupless = !rows.some((r) => r.group);
  const headed = groupless ? rows.map((r) => ({ ...r, group: `All ${what}` })) : rows;
  const near = useRowsNear(shownRows.length, search);
  const byGroup = grouped(headed.slice(0, near.drawn));
  // A spell that stands under two groups says its group in the names of its buttons (a screen reader reads no region before each).
  const twice = new Set(shownRows.filter((r, i) => shownRows.findIndex((o) => o.id === r.id) !== i).map((r) => r.id));
  // The refusal, an alert, takes the place of what the last pick said.
  const refusal = toggles?.problem ?? (typeof said === 'object' ? said.refused : '');
  // A list without a single symbol has no ring column.
  const symbols = shownRows.some((r) => r.symbol);
  // Without a search field or filters nothing can shrink the list, so it stands at its own height under the head.
  const headless = noSearch && filterList.length === 0;
  // As tall as the whole list needs (a choice of three is no sheet of 90 % of the screen), never shorter than HEIGHT_MIN, at most the screen's share. Taken
  // while the list is whole and no row is open (without a head, an opened row too: a list of two leaves no room to read it), and it never shrinks (without a head it follows its rows): a search or a filter leaves the dialog where it stands. Until a list is read, and where
  // it opens filtered (a level first, weapons first), the full height.
  const [height, setHeight] = useState<number>();
  const headRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const whole = !query.isLoading && !query.isError && found === total && (headless || open.size === 0);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!whole || !list) return;
    // offsetHeight: the dialog opens scaled. 1 for the pixel's fraction offsetHeight drops, so a list that fits has no scrollbar.
    const measure = () => {
      const needed = headRef.current!.offsetHeight + list.offsetHeight + 1;
      setHeight((h) => (headless ? needed : Math.max(h ?? HEIGHT_MIN, needed)));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [whole, headless]);
  // More under the fold fades out (sketch bibliothek, .scroll.more).
  const scrollRef = useRef<HTMLDivElement>(null);
  const { ref: scroller, more } = useScrollMore(scrollRef, 'y');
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
      subtitle={subtitle}
      icon={icon}
      size={size}
      layer="overlay"
      fitContent
      phoneSheet
      phoneSheetHandle={phoneSheetHandle}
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
      <div className="flex min-h-0 flex-col" style={{ height: query.isLoading || query.isError ? undefined : height ?? '90dvh' }}>
      <div ref={headRef} className="shrink-0 empty:hidden">
        {(!noSearch || filterList.length > 0 || (toggles?.beside && !byGroup[0]?.group)) && (
          <div className="-mx-u16 flex flex-col gap-3 border-b border-hairline px-u16 pb-u16">
            {!noSearch && <div className="flex"><SearchBox aria-label={`Search ${what}`} placeholder={`Search ${what}`} value={search} onChange={onSearch} /></div>}
            {/* Without a group head to stand in, the lone button has a row of its own, at the right. */}
            {toggles?.beside && !byGroup[0]?.group && <div className="flex justify-end">{toggles.beside}</div>}
            {filterList.length > 0 && <LibraryFilterRow>{filterList}</LibraryFilterRow>}
          </div>
        )}
      </div>
      <div ref={scroller} className={cn('relative -mx-u16 min-h-0 flex-1 overflow-y-auto px-u16', (more === 'end' || more === 'both') && '[mask-image:linear-gradient(#000_calc(100%-2rem),transparent)]')}>
      {/* Under such a list the footer's 16 px stand from the last row's ink: that row gives its own air back, all but the 4 px its second line's symbols reach lower. */}
      <div ref={listRef} className={cn('flow-root', headless && '[&>section:last-child>ul>li:last-child>[data-row-item]:not([data-open])>.row]:pb-0! [&>section:last-child>ul>li:last-child>[data-row-item]:not([data-open])>.row:has(.library-row-parts_svg)]:pb-1!')}>
        {/* What the whole list is, and a question a pick needs ("Name the humanoids to finish."). */}
        {summary && <div data-summary="" className="pt-3 empty:hidden">{summary}</div>}
        {/* The count of matches, for a screen reader: each group head says its own on screen. */}
        {!noSearch && !query.isLoading && !query.isError && (groupless || byGroup.length !== 1) && <span aria-live="polite" className="sr-only">{hits(found, what)}</span>}
        {query.isLoading && <p className="py-6 text-center text-sm text-ink-muted">Loading {what}.</p>}
        {query.isError && <p className="py-6 text-center text-sm text-danger-ink">{apiErrorMessage(query.error) ?? `Could not load the ${what}.`}</p>}
        {!query.isLoading && !query.isError && rows.length === 0 && (
          <p className="py-6 text-center text-sm text-ink-muted">{total === 0 ? `The library has no ${what} yet.` : `No ${what} match.`}</p>
        )}
        {byGroup.map(({ group, rows: list }, g) => {
          const note = group !== undefined && toggles?.groupNote?.group === group ? toggles.groupNote.text : undefined;
          return (
          // The count is every match of the group, also past the 200 drawn.
          <section key={group ?? ''} aria-label={group} className="relative flow-root">
            {group && (
              <BlockHeader tone="sub" as="h3" count={headed.filter((r) => r.group === group).length} icon={groupPicture?.(group) && <SymbolGlyph src={groupPicture(group)!} />}
                // "Replace one" stands in the first group's head, after a short hairline.
                end={g === 0 && toggles?.beside ? <><span aria-hidden="true" className="h-3.5 w-px bg-hairline" />{toggles.beside}</> : undefined}
                // With no head block the modal head's own 16 px are part of the first group head's 28.
                className={cn(g > 0 && '[--sub-air:var(--row-air)]', g === 0 && headless && !toggles?.beside && '[--sub-above:1rem] [[data-summary]:not(:empty)~section_&]:[--sub-above:0rem]', note ? '[--sub-gap:var(--row-note)]' : '[--sub-has:var(--row-air)]')}>{group}</BlockHeader>
            )}
            {/* A note on the whole group: under the sub-header's words, centred with them. */}
            {note && <Hint id={toggles!.groupNote!.id} className="mb-[calc(1.5rem-var(--row-air))] text-center lining-nums">{note}</Hint>}
            {/* No hairline over the first row, under a sub-header or not (ROWS); none over or under an opened row's surface. */}
            <ul className="[&>li:first-child]:border-t-0">
              {list.map((r) => {
                const chosen = r.id === chosenId || !!r.chosen;
                // A row under two groups opens in its own, kept by the group's name and the row (the groups' places shift under a search or a filter).
                const rk = `${group ?? ''}|${r.id}`;
                const shown = !!r.details && open.has(rk);
                const where = twice.has(r.id) && group ? ` (${group})` : '';
                const parts = typeof r.parts === 'function' ? r.parts(shown) : r.parts ?? (r.meta ? [r.meta] : []);
                const details = typeof r.details === 'function' ? r.details() : r.details;
                const glyph = isValidElement(r.symbol);
                return (
                  <li key={r.id} className={cn('border-t border-hairline [&:has(>[data-open])]:border-transparent [&:has(>[data-open])+li]:border-transparent',
                    // The sheet's room between an opened row and a group head, which finds siblings only.
                    '[&:first-child>[data-open]]:mt-4 [&:last-child>[data-open]]:mb-3',
                    ((r.disabled && !chosen) || r.struck) && '[&_.row-title]:text-ink-muted', r.struck && '[&_.row-title]:line-through',
                    !symbols && '[&_.row-ring]:hidden! [&_.row.row-lead]:grid-cols-[minmax(0,1fr)_auto]!')}>
                    <SheetRow
                      symbol={!r.symbol ? null : isValidElement(r.symbol) ? r.symbol : <SymbolDisc {...r.symbol} className="size-10" />}
                      bare={!glyph}
                      tone={r.tone}
                      mark={r.mark}
                      title={r.name}
                      titleLabel={where ? `${r.name}${where}` : undefined}
                      parts={parts}
                      open={shown}
                      onToggle={r.details ? () => toggle(rk) : undefined}
                      details={isValidElement(details) ? { actions: details } : details as SheetDetails | undefined}
                      // Chosen where the pick closes the dialog: the check alone. Else one button, so the keyboard stays on it as it turns into its take-back.
                      trailing={chosen && !toggles ? (
                        <span className="flex w-20 justify-center"><Check className="size-5 text-brand-ink" strokeWidth={2} aria-hidden="true" /><span className="sr-only">Chosen</span></span>
                      ) : (
                        <Tooltip content={chosen ? 'Remove' : ''}>
                          <Button type="button" variant={chosen ? 'ghost' : 'soft'} className="h-10! min-h-0! w-20 px-0! text-sm" aria-pressed={chosen || undefined} disabled={r.disabled}
                            aria-describedby={!chosen && r.disabled ? r.describedBy : undefined}
                            onClick={() => { if (chosen) toggles!.onUnpick(r.id); setSaid(chosen ? '' : onPick(r.id, r.group)); }}
                            aria-label={chosen ? `Take back ${r.name}${where}` : `${r.action ?? action} ${r.name}${where}`}>
                            {chosen ? <Check className="mx-auto size-5 text-brand-ink" strokeWidth={2} aria-hidden="true" /> : r.action ?? action}
                          </Button>
                        </Tooltip>
                      )}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
          );
        })}
        {near.drawn < shownRows.length && <div ref={near.end} />}
        {rows.length > SHOWN_MAX && (
          <p className="py-2 text-center text-sm text-ink-muted">Showing {SHOWN_MAX} of {rows.length}. Search to narrow the list.</p>
        )}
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
