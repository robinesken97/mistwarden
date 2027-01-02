// Added for Mistwarden on 2026-12-05.
// ============================================
// ItemLibrary: the GM's Library › Items
//
// The campaign's items as the server lists them for its GM (services/
// itemLinks.ts): the server's items, each in place of this campaign's own
// version of it where there is one, the campaign's own items, and hidden ones
// marked. The GM changes a server item for this campaign (its price, say),
// which saves the campaign's own version of it (an override) and leaves the
// server's as it is; Reset deletes that version again. The GM also makes,
// changes, hides and deletes the campaign's own items and gives any item to
// a 5E character of the campaign. Players have no Items tab: they reach the
// items they may see from a sheet's Add from library (LibraryPicker).
//
// The server sends no event when an item changes, so the list is read again
// each time the tab opens and after each change made here.
// ============================================

import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { memo, useCallback, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Check, Coins, Eye, EyeOff, Gift, Heart, Info, Pencil, RotateCcw, Shield, Trash2, Weight, type LucideIcon } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import api from '@/services/api';
import { queryKeys, useCampaignItemsQuery } from '@/hooks/queries';
import { useRowsNear } from '@/hooks/useRowsNear';
import { apiErrorMessage } from '@/utils/errors';
import { coinsInWords, priceForRow } from '@/utils/itemCost';
import SlideOver, { SlideOverHeader } from '@/components/ui/SlideOver';
import { Button, Modal } from '@/components/ui';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import SrdCredit from '@/components/common/SrdCredit';
import { FilterSelect, ICON_PART, SourceFilter, marked, metaNodes, useLibrarySources } from './LibraryRow';
import { ItemForm, draftInput, draftOf } from './ItemEditor';
import { ItemEffects } from './ItemEffects';
import { SymbolDisc, SymbolGlyph } from './TokenSymbol';
import { LibraryScroll } from './LibraryScroll';
import { LibraryFilterRow, LibrarySearch, LibraryStatus, OpenedRowActions } from './LibraryControls';
import { LIST_SCROLL, NONE, RowMore, useRowMenu } from './panelList';
import ScenesMenu from './ScenesMenu';
import SheetRow, { SheetRowButton, type SheetFact } from '@/components/sheet/SheetRow';
import { PartsLine, WeaponFact } from '@/components/ui/TermParts';
import { Row, RowGroup } from '@/components/ui/Row';
import { characterRing } from '@/components/character/characterFacts';
import { EditorField, EditorHead } from './EditorWindow';
import { CURSE_NEEDS_TEXT, CurseFields, NEW_CURSE } from './CurseFields';
import FoldHead from './npcEditor/FoldHead';
import { FIELD_BOX, NUMBER_BOX } from './npcEditor/shared';
import { ICON_ON_CAPS_14, ICON_ON_CAPS_18, VALUE_WORD } from '@/components/ui/AbilityWord';
import type { MenuAction, MenuItem } from '@/components/ui/menu';
import { dmOnlyNote, fromSources, itemDisplayName, itemKindWord, itemMeta, itemSourceTitle, itemSymbol, itemType, libraryItemFacts, pounds, type SourceGroup } from '@/utils/libraryRowContent';
import Price from '@/components/ui/Price';
import { nameSymbol } from '@/components/ui/nameSymbol';
import { Block, BlockStack, Hint } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import LibraryField from '@/components/ui/LibraryField';
import { PickerDialog } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { armorOf } from '@/utils/rules/fifthEdition';
import { sameName } from '@/utils/onePerName';
import { armorClassPart } from '@/utils/libraryRows';
import { damageParts } from '@/utils/spellDice';
import DiceTerm from '@/components/ui/DiceTerm';
import { baseFits, dependentName, familyOfBase, isBaseDependent, variantName, type VariantBonus } from '@/utils/rules/effects/itemVariants';
import { ITEM_KINDS, ITEM_RARITIES, type ItemInput, type ItemSummary } from '@/types/items';
import { cn } from '@/utils/cn';
import { LIBRARY_ICONS } from './libraryIcons';
import { useUnsaved } from '@/components/common/useUnsaved';

// shortcut: the first 200 matches are drawn, as in the sheet's picker, so thousands of imported items stay light on an old iPad; a virtual list if that is ever too few.
const SHOWN_MAX = 200;
const MUNDANE = 'mundane';
/** Where a listed item comes from: the server's, the campaign's version of one of them, or the campaign's own. */
export type ItemOrigin = 'server' | 'changed' | 'campaign';
export const itemOrigin = (i: ItemSummary): ItemOrigin => (i.campaignId === null ? 'server' : i.baseItemId ? 'changed' : 'campaign');

/** What the Source filter also narrows by: no sources, so they do not add rows but leave some out, and All sources keeps them. */
const STATES: SourceGroup = { label: 'State', state: true, choices: [{ value: 'changed', label: 'Changed here', short: 'Changed' }, { value: 'hidden', label: 'Hidden', short: 'Hidden' }] };

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function ItemLibrary({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <SlideOver open={isOpen} onClose={onClose} side="left" backdropClassName="bg-black/40" className="max-w-md bg-paper-white shadow-2xl flex flex-col">
      <ItemLibraryContent />
    </SlideOver>
  );
}

/** What the open row gives (mock itemvar 4, 10 to 14): a base item's bonus (0 the plain item), or a base-dependent entry's base. */
interface Variant {
  bonus: 0 | VariantBonus;
  base: ItemSummary | null;
}
const PLAIN: Variant = { bonus: 0, base: null };

/** The SRD's cursed items (backend services/srdCurses.ts): the server gives them unidentified only. */
const CURSED = new Set(['armor of vulnerability', 'berserker axe', 'demon armor', 'shield of missile attraction']);

/** What the Give dialog gives: the item, and the variant chosen in its open row. */
interface Giving {
  item: ItemSummary;
  variant: Variant;
}

interface Editing {
  /** Null for a new item of the campaign's own. */
  item: ItemSummary | null;
  description: string;
}

interface LibraryItemRowProps {
  item: ItemSummary;
  open: boolean;
  menuOpen: boolean;
  trackEncumbrance: boolean;
  titles: ReadonlyMap<string, string | null>;
  onToggle: (id: string) => void;
  toggleMenu: (from: HTMLElement) => void;
  /** The open row's alone, as are `busy` and what it shows under its facts. */
  give?: () => void;
  busy: boolean;
  children?: ReactNode;
}

/** One listed item, drawn again only when something of its own changes: a letter typed in the search leaves the rows that stay as they are. */
const LibraryItemRow = memo(function LibraryItemRow({ item: i, open, menuOpen, trackEncumbrance, titles, onToggle, toggleMenu, give, busy, children }: LibraryItemRowProps) {
  const facts = libraryItemFacts(i);
  return (
    <SheetRow
      menuKey={i.id}
      symbol={<SymbolGlyph src={itemSymbol(i.kind, i).src} className="size-5 text-ink" />}
      tone={i.kind === 'potion' && facts.useRoll ? 'helps' : undefined}
      title={itemDisplayName(i.name)}
      parts={itemLine(i, trackEncumbrance, open)}
      open={open}
      onToggle={() => onToggle(i.id)}
      trailing={open ? (
        <OpenedRowActions>
          <SheetRowButton aria-label="Give to a character" onClick={give} disabled={busy}>Give</SheetRowButton>
          <RowMore name={itemDisplayName(i.name)} menuKey={i.id} open={menuOpen} onPress={toggleMenu} />
        </OpenedRowActions>
      ) : undefined}
      details={{
        facts: open ? itemDetailFacts(i, trackEncumbrance) : [],
        actions: children,
        source: itemSourceLine(i, titles),
        note: dmOnlyNote(i),
      }}
    />
  );
});

/** The library while it is open: only then does it ask the server for anything. */
function ItemLibraryContent() {
  const { campaign, trackEncumbrance } = useCampaign();
  const campaignId = campaign?.id ?? null;
  const queryClient = useQueryClient();
  const itemsQuery = useCampaignItemsQuery(campaignId);
  const status = useQuery({ queryKey: ['item-seed-status'], queryFn: () => api.getItemSeedStatus() });

  const [search, setSearch] = useState('');
  /** Picked sources and STATES; none for all. */
  const [sources, setSources] = useState<string[]>([]);
  const [rarity, setRarity] = useState('');
  const [kind, setKind] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [giving, setGiving] = useState<Giving | null>(null);
  const [variant, setVariant] = useState<Variant>(PLAIN);
  const [pickingBase, setPickingBase] = useState<ItemSummary | null>(null);
  const [confirming, setConfirming] = useState<{ item: ItemSummary; reset: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { menu, setMenu, toggleMenu, handlers: menuHandlers } = useRowMenu();
  const { titles } = useLibrarySources(campaignId);

  // Read again each time the tab opens: no event says an item changed.
  useEffect(() => {
    if (campaignId) void queryClient.invalidateQueries({ queryKey: queryKeys.campaignItems(campaignId) });
  }, [campaignId, queryClient]);

  const items = useMemo(() => itemsQuery.data ?? [], [itemsQuery.data]);
  const rarities = useMemo(() => ITEM_RARITIES.filter((r) => items.some((i) => i.rarity === r)), [items]);
  const kinds = useMemo(() => ITEM_KINDS.filter((k) => items.some((i) => i.kind === k)), [items]);
  const shown = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    const origins = sources.filter((v) => !STATES.choices.some((c) => c.value === v));
    return items.filter((i) =>
      // The stored name or the shown one ("+2 Longsword", "Longsword +2").
      (!wanted || i.name.toLowerCase().includes(wanted) || itemDisplayName(i.name).toLowerCase().includes(wanted))
      // One entry a name; a book's own is found under its source.
      && (!i.sameAs || origins.length > 0)
      // The campaign's version of a server item keeps that item's source, as its open row says.
      && fromSources({ source: i.source, campaignId: i.baseItemId ? null : i.campaignId }, origins)
      && (!sources.includes('changed') || itemOrigin(i) === 'changed')
      && (!sources.includes('hidden') || i.hidden)
      && (kind === '' || i.kind === kind)
      && (rarity === '' || (rarity === MUNDANE ? i.rarity === null : i.rarity === rarity)));
  }, [items, search, sources, rarity, kind]);

  const near = useRowsNear(Math.min(shown.length, SHOWN_MAX), JSON.stringify([search, sources, rarity, kind]));

  const onToggle = useCallback((id: string) => { setOpenId((open) => (open === id ? null : id)); setVariant(PLAIN); }, []);

  const refresh = () => campaignId && queryClient.invalidateQueries({ queryKey: queryKeys.campaignItems(campaignId) });

  /** `put`: the action puts what the server answered into the list itself (putInList), which is then not read again. */
  async function run(action: () => Promise<string>, put = false) {
    setBusy(true);
    setMessage(null);
    let read = !put;
    try {
      setMessage({ ok: true, text: await action() });
    } catch (err) {
      read = true;
      setMessage({ ok: false, text: apiErrorMessage(err) ?? 'Something went wrong. Try again.' });
    } finally {
      setBusy(false);
      if (read) await refresh();
    }
  }

  /**
   * `saved` in the place of `item`, whose own version in the campaign it may be. The whole list, read again for one row, kept the
   * change from showing for as long as a slow server takes for it. A read already on its way may be older than the change: it is
   * asked for again. Whoever opens a list of items next reads it anew, as ever.
   */
  async function putInList(item: ItemSummary, saved: ItemSummary) {
    const queryKey = queryKeys.campaignItems(campaignId);
    const reading = queryClient.isFetching({ queryKey, exact: true }) > 0;
    await queryClient.cancelQueries({ queryKey, exact: true });
    // What a listed row has, without the description.
    const row = { ...item };
    for (const key of Object.keys(item) as (keyof ItemSummary)[]) if (key in saved) Object.assign(row, { [key]: saved[key] });
    queryClient.setQueryData<ItemSummary[]>(queryKey, (list) => list?.map((i) => (i.id === item.id ? row : i)));
    await queryClient.invalidateQueries({ queryKey, refetchType: reading ? 'active' : 'none' });
  }

  const seed = () => run(async () => {
    const r = await api.seedSrdItems();
    await queryClient.invalidateQueries({ queryKey: ['item-seed-status'] });
    return `Imported the SRD items: ${r.created} new, ${r.updated} brought up to date.`;
  });
  const mayListSrd = items.some((i) => i.source === 'srd') || (status.data?.srdCount ?? 0) > 0;
  // The "+" button's import: an administrator's, as the spells' is.
  const imports: MenuAction[] = status.data?.canSeed === true ? [
    { kind: 'command', id: 'srd', label: status.data.srdCount > 0 ? 'Update SRD items' : 'Import SRD items', icon: BookOpen, run: () => void seed(), busy: { active: busy, label: 'Importing.' } },
  ] : [];

  async function edit(item: ItemSummary | null) {
    if (!campaignId) return;
    if (!item) { setEditing({ item: null, description: '' }); return; }
    // The list has no descriptions; without it the form would save over it with nothing.
    try {
      const full = await api.getCampaignItem(campaignId, item.id);
      setEditing({ item, description: full.description ?? '' });
    } catch (err) {
      setMessage({ ok: false, text: apiErrorMessage(err) ?? 'Could not open the item. Try again.' });
    }
  }

  /** Saves the form; throws, for the form to show, when the server refuses it. */
  async function save(input: ItemInput) {
    if (!campaignId || !editing) return;
    const { item } = editing;
    let text = `Saved ${input.name}.`;
    if (!item) await api.createCampaignItem(campaignId, input);
    else if (itemOrigin(item) !== 'server') await api.updateCampaignItem(campaignId, item.id, input);
    else if (unchanged(input, item, editing.description)) text = `Nothing changed; ${item.name} is still the server’s.`;
    else {
      // The row stays open on the campaign's version, which has an id of its own.
      setOpenId(await saveOverride(campaignId, item, input));
      text = `Saved ${input.name} for this campaign.`;
    }
    setEditing(null);
    setMessage({ ok: true, text });
    await refresh();
  }

  const setHidden = (item: ItemSummary, hidden: boolean) => void run(async () => {
    // A server item is hidden by way of the campaign's own version of it.
    const saved = itemOrigin(item) === 'server' ? await api.overrideCampaignItem(campaignId!, item.id, { hidden }) : await api.updateCampaignItem(campaignId!, item.id, { hidden });
    // The answer is the bare row: what the list says of a DM only item (services/itemLinks.ts toldItem) goes with the switch.
    await putInList(item, item.dmOnly ? { ...saved, dmOnly: true, shownToPlayers: !hidden } : saved);
    if (saved.id !== item.id) setOpenId(saved.id);
    return hidden ? `${item.name} is hidden from players.` : `Players can see ${item.name}.`;
    // Which entry of a name is listed hangs on the others (`sameAs`), and that only the server works out.
  }, !items.some((i) => i.id !== item.id && sameName(i.name, item.name)));

  const confirmed = () => {
    if (!confirming) return;
    const { item, reset } = confirming;
    setConfirming(null);
    if (openId === item.id) setOpenId(null);
    void run(async () => {
      await api.deleteCampaignItem(campaignId!, item.id);
      return reset ? `${item.name} is the server’s item again.` : `Deleted ${item.name}.`;
    });
  };

  const menuItem = menu ? items.find((i) => i.id === menu.key) : undefined;
  const menuFrom = menuItem ? itemOrigin(menuItem) : null;
  const menuItems: MenuItem[] = menuItem ? [
    { kind: 'command', id: 'edit', label: menuFrom === 'campaign' ? 'Edit' : 'Change', icon: Pencil, disabled: busy, run: () => void edit(menuItem) },
    { kind: 'command', id: 'hide', label: menuItem.hidden ? 'Show to players' : 'Hide from players', icon: menuItem.hidden ? Eye : EyeOff, disabled: busy, run: () => setHidden(menuItem, !menuItem.hidden) },
    ...(menuFrom === 'server' ? [] : [
      { kind: 'separator' as const, id: 'sep' },
      menuFrom === 'changed'
        ? { kind: 'command' as const, id: 'reset', label: 'Reset', icon: RotateCcw, tone: 'danger' as const, disabled: busy, run: () => setConfirming({ item: menuItem, reset: true }) }
        : { kind: 'command' as const, id: 'delete', label: 'Delete', icon: Trash2, tone: 'danger' as const, disabled: busy, run: () => setConfirming({ item: menuItem, reset: false }) },
    ]),
  ] : [];

  return (
    <>
      <SlideOverHeader icon={LIBRARY_ICONS.items} title="Item Library" />

      <LibraryStatus message={message} />

      <LibraryScroll className={LIST_SCROLL} of={kind} head={(
        <LibrarySearch noun="items" value={search} onChange={setSearch} add={{ label: 'New item', run: () => void edit(null) }} imports={imports}
          filters={
            <LibraryFilterRow>
            <FilterSelect aria-label="Kind" widest={ITEM_KINDS.map(capital)} short={kind === '' ? 'Kind' : capital(kind)} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">All kinds</option>
              {kinds.map((k) => <option key={k} value={k}>{capital(k)}</option>)}
            </FilterSelect>
            <FilterSelect aria-label="Rarity" widest={[MUNDANE, ...ITEM_RARITIES].map(capital)} short={rarity === '' ? 'Rarity' : capital(rarity)} value={rarity} onChange={(e) => setRarity(e.target.value)}>
              <option value="">All rarities</option>
              {[MUNDANE, ...rarities].map((r) => <option key={r} value={r} data-color={itemType(r === MUNDANE ? null : r).color}>{capital(r)}</option>)}
            </FilterSelect>
            <SourceFilter campaignId={campaignId} sources={items.map((i) => i.source)} states={STATES} picks={sources} onPicks={setSources} />
            </LibraryFilterRow>
          }
        />
      )}>
        <div {...menuHandlers}>
          {itemsQuery.isLoading && <p className={NONE}>Loading items.</p>}
          {itemsQuery.isError && <p className={cn(NONE, 'text-danger-ink')}>{apiErrorMessage(itemsQuery.error) ?? 'Could not load the items.'}</p>}
          {itemsQuery.isSuccess && shown.length === 0 && (
            <p className={NONE}>{items.length === 0 ? 'No items yet. Add one of your own with New item.' : 'No items match.'}</p>
          )}
          {shown.length > 0 && (
            <RowGroup as="div" title={search.trim() ? 'Results' : 'All items'} count={shown.length}>
              {shown.slice(0, near.drawn).map((i) => {
                const open = openId === i.id;
                return (
                  <LibraryItemRow key={i.id} item={i} open={open} menuOpen={menu?.key === i.id} trackEncumbrance={trackEncumbrance} titles={titles}
                    onToggle={onToggle} toggleMenu={toggleMenu} give={open ? () => setGiving({ item: i, variant }) : undefined} busy={open && busy}>
                    {/* Not `details.text`: the row puts that in a <p>, which the library's Markdown may not be in. */}
                    {open && campaignId ? (
                      <BlockStack className="empty:hidden">
                        <ItemText campaignId={campaignId} item={i} />
                        <GiveAs item={i} variant={variant} onChange={setVariant} onPickBase={() => setPickingBase(i)} />
                      </BlockStack>
                    ) : undefined}
                  </LibraryItemRow>
                );
              })}
            </RowGroup>
          )}
          {near.drawn < Math.min(shown.length, SHOWN_MAX) && <div ref={near.end} />}
          {shown.length > SHOWN_MAX && <p className={NONE}>Showing the first {SHOWN_MAX}.</p>}
        </div>
        {mayListSrd && <SrdCredit />}
      </LibraryScroll>

      {menu && menuItem && (
        <ScenesMenu key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`} label={`More for ${itemDisplayName(menuItem.name)}`} sheetTitle={itemDisplayName(menuItem.name)}
          asPanel opened={menu} align={menu.align} onClose={() => setMenu(null)} items={menuItems} />
      )}
      {editing && (
        <ItemForm item={editing.item} description={editing.description} origin={editing.item ? itemOrigin(editing.item) : 'campaign'} showWeight={trackEncumbrance} campaignName={campaign?.name}
          extra={({ name, effects, setEffects }) => <ItemEffects name={name} effects={effects} onChange={setEffects} />}
          onSave={save} onClose={() => setEditing(null)} />
      )}
      {giving && campaignId && (
        <GiveDialog campaignId={campaignId} giving={giving} onClose={() => setGiving(null)} onGiven={(text) => { setGiving(null); setMessage({ ok: true, text }); }} />
      )}
      {pickingBase && (
        <BasePicker campaignId={campaignId} entry={pickingBase} items={items} chosenId={variant.base?.id}
          onPick={(base) => { setVariant({ bonus: 0, base }); setPickingBase(null); }} onClose={() => setPickingBase(null)} />
      )}
      <ConfirmDialog
        isOpen={confirming !== null}
        title={confirming?.reset ? 'Reset item' : 'Delete item'}
        icon={confirming?.reset ? RotateCcw : Trash2}
        subtitle={confirming?.item.name}
        message={confirming?.reset
          ? 'Drop this campaign’s changes? The campaign gets the server’s version again. Sheets holding it offer to apply that.'
          : 'Delete it from this campaign? Sheets holding it keep their copy. This cannot be undone.'}
        confirmLabel={confirming?.reset ? 'Reset' : 'Delete'}
        variant={confirming?.reset ? 'warning' : 'danger'}
        onConfirm={confirmed}
        onCancel={() => setConfirming(null)}
      />
    </>
  );
}

/** Whether the form says what the server item says already (what the form, left as it opened, would save): then no version of the campaign's own is made. */
export function unchanged(input: ItemInput, item: ItemSummary, description: string): boolean {
  return JSON.stringify(input) === JSON.stringify(draftInput(draftOf(item, description)));
}

/**
 * The campaign's own version of a server item, with the form's fields: the
 * override made (or the one made meanwhile found), then changed. If the change
 * is refused, an override made here is deleted again, so a refused save leaves
 * nothing behind.
 */
async function saveOverride(campaignId: string, item: ItemSummary, input: ItemInput): Promise<string> {
  let id: string;
  let made = false;
  try {
    id = (await api.overrideCampaignItem(campaignId, item.id)).id;
    made = true;
  } catch (err) {
    const existing = (err as { response?: { status?: number; data?: { itemId?: string } } }).response;
    if (existing?.status !== 409 || !existing.data?.itemId) throw err;
    id = existing.data.itemId;
  }
  try {
    await api.updateCampaignItem(campaignId, id, input);
  } catch (err) {
    if (made) await api.deleteCampaignItem(campaignId, id).catch(() => undefined);
    throw err;
  }
  return id;
}

/** The item with its text, under the key LibraryLink's details use, so a sheet and the library share what they read. */
const useFullItem = (campaignId: string | null, item: ItemSummary) =>
  useQuery({ queryKey: ['campaign-item', campaignId, item.id, item.updatedAt], queryFn: () => api.getCampaignItem(campaignId, item.id) });

/** An opened row's "Source:" line: the SRD by its short name, as the sheet and the Spells tab write it. */
export const itemSourceLine = (i: ItemSummary, titles: Parameters<typeof itemSourceTitle>[1]) =>
  (i.source === 'srd' && (i.campaignId === null || i.baseItemId) ? 'SRD 5.1' : itemSourceTitle(i, titles));

/** An opened row's description. */
export function ItemText({ campaignId, item }: { campaignId: string | null; item: ItemSummary }) {
  const full = useFullItem(campaignId, item);
  if (full.isLoading) return <p className="text-ink-muted">Loading description.</p>;
  return full.data?.description ? <div className="prose-notes leading-5! text-ink-secondary!"><Markdown terms>{full.data.description}</Markdown></div> : null;
}

/**
 * A row's second line: its kind's facts (itemMeta), the price with its coin, and "Hidden". Opened, the line drops what the
 * facts under it repeat (damage, AC, attunement, weight, price) and keeps at least the kind's word.
 */
export function itemLine(i: ItemSummary, showWeight: boolean, open: boolean, /** Off in the picker: no room for it beside Add. */ price = true): ReactNode[] {
  const facts = libraryItemFacts(i);
  if (open) {
    const kept = itemMeta(facts).filter((p) => !(i.kind === 'weapon' && p.damageType) && !/^AC /.test(p.text) && p.text !== 'Attunement');
    const line = kept.length ? kept : [{ text: itemKindWord(i.kind) }];
    return metaNodes(line).map((node, n) => healing(i, line[n].text, node));
  }
  const meta = itemMeta(facts);
  if (i.requiresAttunement && !meta.some((p) => p.text === 'Attunement')) meta.push({ text: 'Attunement' });
  if (showWeight && facts.weightLb) meta.push({ text: pounds(facts.weightLb) });
  return [
    ...metaNodes(meta).map((node, n) => healing(i, meta[n].text, node)),
    ...(price && priceForRow(i.costCp) ? [<span className={ICON_PART}><Price costCp={i.costCp} bare className="gap-1" /></span>] : []),
    ...(i.hidden ? [marked(EyeOff, 'Hidden from players', 'size-3.5', null)] : []),
  ];
}

/** A healing potion's dice carry the green heart (rules §5 "Dice terms"). */
function healing(i: ItemSummary, text: string | null, node: ReactNode): ReactNode {
  if (i.kind !== 'potion' || !text || text !== libraryItemFacts(i).useRoll) return node;
  return <span className="whitespace-nowrap">{node}<Heart role="img" aria-label="Healing" className={cn('ml-1 inline size-4.5 text-success-ink', ICON_ON_CAPS_18)} /></span>;
}

/** A weapon's properties as parts with their symbols, never a comma list. */
const PropertyParts = ({ properties }: { properties: string[] }) => <PartsLine spoken parts={properties.map((p) => <WeaponFact key={p} word={capital(p)} />)} />;

const FACT_SYMBOL = cn('mr-1.5 inline-block', ICON_ON_CAPS_14);

/** An opened row's facts, the calm list: only what this item has. */
export function itemDetailFacts(i: ItemSummary, showWeight = true): SheetFact[] {
  const armor = (i.kind === 'armor' || i.kind === 'shield') && i.armorClass;
  const dice = damageParts(i.damage);
  const icon = (Icon: LucideIcon) => <Icon aria-hidden="true" />;
  const rows: Array<[ReactNode, string, ReactNode]> = [
    [icon(Info), 'Rarity', i.rarity && capital(i.rarity)],
    [icon(Info), 'Attunement', i.requiresAttunement && (i.attunementNote ? `Required ${i.attunementNote}` : 'Required')],
    [icon(Pencil), 'Changed here', itemOrigin(i) === 'changed' && 'Yes, by the DM'],
    [icon(EyeOff), 'Hidden from players', i.hidden && 'Yes'],
    // A weapon's damage and properties, an armor's or shield's AC: an item whose type changed keeps the other kind's text unseen.
    [<SymbolGlyph src={itemSymbol('weapon', i).src} className="size-3.5" />, 'Damage', i.kind === 'weapon' && i.damage && (dice.length ? <span className="[&_[role=img]>svg]:size-3.5!"><DiceTerm groups={dice} size={18} /></span> : i.damage)],
    [icon(Info), 'Properties', i.kind === 'weapon' && i.properties.length > 0 && <PropertyParts properties={i.properties} />],
    [icon(Shield), 'Armor Class', armor],
    [icon(Info), 'Requirement', i.strengthReq && <span className={VALUE_WORD}>{nameSymbol('STR', { what: 'ability', size: 14, className: FACT_SYMBOL })}STR {i.strengthReq}</span>],
    [icon(Info), 'Stealth', i.stealthDisadvantage && <span className={VALUE_WORD}>{nameSymbol('Disadvantage', { size: 14, className: FACT_SYMBOL })}Disadvantage</span>],
    [icon(Weight), 'Weight', showWeight && i.weightLb !== null && pounds(i.weightLb)],
    [icon(Coins), 'Cost', i.costCp !== null && <Price costCp={i.costCp} exact around={24} />],
  ];
  return rows.flatMap(([mark, label, value]) => (value ? [{ icon: mark, label, value }] : []));
}

/**
 * An item's details where no row carries them (the builder), each fact on its own line, then the description, 12 px apart ink to ink
 * (Block, Hint). campaignId null: an instance item, read outside any campaign.
 */
export function ItemDescription({ campaignId, item, showWeight = true }: { campaignId: string | null; item: ItemSummary; /** Off where the campaign does not track encumbrance: no weight (mock itemvar 23). */ showWeight?: boolean }) {
  const full = useFullItem(campaignId, item);
  const cost = item.costCp !== null && coinsInWords(item.costCp);
  const extra = [
    item.campaignId !== null && item.baseItemId !== null && 'Changed here',
    item.hidden && 'Hidden from players',
    item.subtype,
    item.requiresAttunement && (item.attunementNote ? `Requires attunement ${item.attunementNote}` : 'Requires attunement'),
    // A weapon's damage and properties, an armor's or shield's AC: an item whose type changed keeps the other kind's text unseen.
    item.kind === 'weapon' && item.damage, item.kind === 'weapon' && item.properties.length > 0 && item.properties.join(', '),
    (item.kind === 'armor' || item.kind === 'shield') && item.armorClass && `AC ${item.armorClass}`,
    item.strengthReq && `Requirement: Str ${item.strengthReq}`,
    item.stealthDisadvantage && 'Disadvantage on Stealth checks',
    cost,
    showWeight && item.weightLb !== null && `${item.weightLb.toLocaleString('en-US')} lb`,
  ].filter((part): part is string => !!part);
  const dice = damageParts(item.damage);
  // Nothing to say (no fact the row lacks, no description): nothing at all, no placeholder.
  if (extra.length === 0 && !full.isLoading && !full.data?.description) return null;
  return (
    <Block>
      {extra.map((part) => (item.kind === 'weapon' && part === item.properties.join(', ')
        ? <Hint as="div" key={part}><PropertyParts properties={item.properties} /></Hint>
        : <Hint key={part}>{part === item.damage && dice.length ? <DiceTerm groups={dice} size={18} /> : part}</Hint>))}
      {full.isLoading && <Hint>Loading description</Hint>}
      {/* prose-notes sets its own size and colour (unlayered CSS), so the Hint's are forced. */}
      {full.data?.description && <Hint as="div" className="prose-notes text-[13px]! leading-[18px]! text-ink!"><Markdown terms>{full.data.description}</Markdown></Hint>}
    </Block>
  );
}

/** What a given copy reads: an armor's AC with its bonus ("AC 15 + Dex (max 2)"), a weapon's "+1 to hit and damage" or its damage. */
function variantValue(base: ItemSummary, bonus: number): string | null {
  const armor = armorOf(base);
  if (armor) return armorClassPart({ ...armor, bonus: bonus || undefined });
  return bonus ? `+${bonus} to hit and damage` : base.damage;
}

/** A base's meta line (itemMeta), as its row in the Library reads it: "Heavy | AC 16". */
const baseParts = (base: ItemSummary) => metaNodes(itemMeta(libraryItemFacts(base)));

/** The name a give writes (services/itemGive.ts), as it is shown: "Breastplate +1", "Adamantine Armor (Breastplate)", or the item's own. */
function givenName({ item, variant }: Giving): string {
  if (variant.bonus) return itemDisplayName(variantName(item.name, variant.bonus));
  return itemDisplayName(variant.base ? dependentName(item.name, variant.base.name) : item.name);
}

const BONUS_CHOICES = [['0', 'Base'], ['1', '+1'], ['2', '+2'], ['3', '+3']] as const;

/**
 * "Give as" in an open row (mock itemvar 4, 5, 10, 14): a base armor, shield, weapon or ammunition gets the bonus as a segmented
 * Base / +1 / +2 / +3 (Base, the plain item, first); a base-dependent entry (Adamantine Armor) its base, a field that opens the
 * item picker, and no bonus. Under it the copy's name and only its new value. Nothing for any other item.
 */
function GiveAs({ item, variant, onChange, onPickBase }: { item: ItemSummary; variant: Variant; onChange: (v: Variant) => void; onPickBase: () => void }) {
  const hintId = useId();
  const family = familyOfBase(item);
  const dependent = !family && isBaseDependent(item);
  if (!family && !dependent) return null;
  const base = family ? item : variant.base;
  const value = base && variantValue(base, variant.bonus);
  const dice = damageParts(value);
  const noun = item.kind === 'weapon' ? 'weapon' : 'armor';
  return (
    <>
      {family ? (
        <Block>
          <FieldLabel as="div">Give as</FieldLabel>
          <ChoiceSegments label="Give as" hideLabel describedBy={hintId} value={String(variant.bonus) as (typeof BONUS_CHOICES)[number][0]} options={BONUS_CHOICES}
            onChange={(v) => onChange({ bonus: Number(v) as Variant['bonus'], base: null })} />
          <Hint id={hintId}>The bonus the copy gets. Base is the plain item.</Hint>
        </Block>
      ) : (
        <Block>
          <FieldLabel as="div">Base {noun}</FieldLabel>
          <LibraryField aria-describedby={hintId} onClick={onPickBase} placeholder={`Choose a base ${noun}`}
            symbol={base && <SymbolDisc {...itemSymbol(base.kind, base)} className="size-10" />} name={base ? itemDisplayName(base.name) : undefined} parts={base ? baseParts(base) : []} />
          <Hint id={hintId}>Opens the item picker. {noun === 'armor' ? 'The base gives the armor type and AC.' : 'The base gives the damage.'}</Hint>
        </Block>
      )}
      {base && (
        <p className="text-sm leading-5 text-ink-muted"><b className="font-bold text-ink">{givenName({ item, variant })}</b>{value && <> {dice.length ? <DiceTerm groups={dice} size={18} /> : value}</>}</p>
      )}
    </>
  );
}

/** The picker for a base-dependent entry's base (mock itemvar 12): the library's items that fit it (baseFits), by armor weight or weapon kind. */
function BasePicker({ campaignId, entry, items, chosenId, onPick, onClose }: {
  campaignId: string | null;
  entry: ItemSummary;
  items: ItemSummary[];
  chosenId?: string;
  onPick: (base: ItemSummary) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  const { trackEncumbrance } = useCampaign();
  const groupOf = (i: ItemSummary) => (i.subtype ? capital(i.subtype) : capital(i.kind));
  const fitting = useMemo(() => items.filter((i) => baseFits(entry, i)).sort((a, b) => groupOf(a).localeCompare(groupOf(b)) || itemDisplayName(a.name).localeCompare(itemDisplayName(b.name))), [items, entry]);
  const groups = [...new Set(fitting.map(groupOf))];
  const noun = entry.kind === 'weapon' ? 'weapon' : 'armor';
  const shown = fitting.filter((i) => i.name.toLowerCase().includes(search.trim().toLowerCase()) && (group === '' || groupOf(i) === group));
  return (
    <PickerDialog
      campaignId={campaignId}
      title={`Choose a base ${noun}`}
      subtitle={itemDisplayName(entry.name)}
      icon={LIBRARY_ICONS.items}
      what="items"
      search={search}
      onSearch={setSearch}
      filters={groups.length > 1 && (
        <FilterSelect aria-label={noun === 'armor' ? 'Armor weight' : 'Weapon kind'} widest={[noun === 'armor' ? 'Weight' : 'Kind', ...groups]} short={group || (noun === 'armor' ? 'Weight' : 'Kind')} value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">{noun === 'armor' ? 'Any weight' : 'Any kind'}</option>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </FilterSelect>
      )}
      query={{ isLoading: false, isError: false, error: null }}
      total={fitting.length}
      // The dice or AC, and the weight where the campaign counts it; the kind is the group's head.
      rows={shown.map((i) => ({ id: i.id, name: itemDisplayName(i.name), parts: [...metaNodes(itemMeta(libraryItemFacts(i)).slice(-1)), trackEncumbrance && i.weightLb ? pounds(i.weightLb) : null].filter(Boolean), group: groupOf(i), symbol: itemSymbol(i.kind, i) }))}
      action="Use"
      chosenId={chosenId}
      onPick={(id) => { onPick(fitting.find((i) => i.id === id)!); return ''; }}
      onClose={onClose}
    />
  );
}

/** The Give dialog (mock itemvar 15 to 17): its title names the variant; the character, whose player the hint names; the quantity. */
export function GiveDialog({ campaignId, giving: given, onClose, onGiven }: {
  campaignId: string;
  giving: Giving;
  onClose: () => void;
  onGiven: (text: string) => void;
}) {
  const roster = useQuery({ queryKey: ['campaign-roster', campaignId], queryFn: () => api.getCampaignCharacters(campaignId) });
  // The server gives items to a 5E character only.
  const characters = useMemo(() => (roster.data?.roster ?? []).flatMap((m) =>
    m.characters.filter((c) => c.gameSystem === 'FIFTH_EDITION').map((c) => ({ id: c.id, name: c.name, tokenImageUrl: c.tokenImageUrl, player: m.userName }))), [roster.data]);
  const [characterId, setCharacterId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unidentified, setUnidentified] = useState('');
  const [curse, setCurse] = useState(NEW_CURSE);
  const [error, setError] = useState<string | null>(null);
  const [giving, setGiving] = useState(false);
  const formId = useId();
  const quantityField = useId();
  const unidentifiedField = useId();
  const chosen = characters.find((c) => c.id === characterId) ?? characters[0];
  const count = /^\d+$/.test(quantity.trim()) ? Number(quantity) : NaN;
  const name = givenName(given);
  const { item, variant } = given;
  const cursed = CURSED.has(item.name.trim().toLowerCase());
  const valid = chosen !== undefined && count >= 1 && count <= 10_000 && (!cursed || !!unidentified.trim());

  const unsaved = useUnsaved(unidentified !== '' || JSON.stringify(curse) !== JSON.stringify(NEW_CURSE), onClose, { busy: giving });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const text = curse.text.trim();
    // Switches set for a curse that says nothing: the server takes none without a text, and giving without it would drop them unsaid.
    if (!text && JSON.stringify({ ...curse, text }) !== JSON.stringify(NEW_CURSE)) { setError(CURSE_NEEDS_TEXT); return; }
    setGiving(true);
    setError(null);
    try {
      await api.giveItem(campaignId, chosen.id, {
        itemId: item.id, quantity: count, ...(variant.bonus ? { bonus: variant.bonus } : {}), ...(variant.base ? { baseItemId: variant.base.id } : {}),
        ...(unidentified.trim() ? { unidentified: { name: unidentified.trim() } } : {}),
        ...(text ? { curse: { ...curse, text } } : {}),
      });
      onGiven(`Gave ${count} × ${name} to ${chosen.name}.`);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not give the item. Try again.');
      setGiving(false);
    }
  };

  return (
    <Modal mid
      icon={Gift}
      open
      onClose={unsaved.close}
      closeDisabled={giving}
      size="sm"
      title="Give item"
      subtitle={name}
      footer={<>
        {/* Two equal buttons at every width (mock itemvar 15). */}
        <Button type="button" variant="soft" className="sm:grow! sm:basis-0!" onClick={unsaved.close} disabled={giving}>Cancel</Button>
        <Button type="submit" variant="soft-accent" className="sm:grow! sm:basis-0!" form={formId} loading={giving} disabled={!valid}>Give</Button>
      </>}
    >
      {unsaved.dialog}
      <form id={formId} onSubmit={(e) => void submit(e)}>
        <BlockStack>
          {roster.isLoading && <p className="text-sm text-ink-muted">Loading characters</p>}
          {roster.isError && <p className="text-sm text-danger-ink">{apiErrorMessage(roster.error) ?? 'Could not load the characters.'}</p>}
          {roster.isSuccess && characters.length === 0 && (
            <p className="text-sm text-ink-secondary">No 5E character in this campaign yet. Items can be given to a 5E character only.</p>
          )}
          {characters.length > 0 && (
            <>
              <RowGroup as="div" title="Party" count={characters.length}>
                {characters.map((c) => (
                  <Row
                    key={c.id}
                    as="label"
                    className="cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand"
                    lead={characterRing(c, 'border-token-player text-ink')}
                    title={c.name}
                    line={`Played by ${c.player}`}
                    trailing={<>
                      <input type="radio" name={formId} className="peer sr-only" checked={chosen?.id === c.id} onChange={() => setCharacterId(c.id)} />
                      <Check aria-hidden="true" className="invisible size-5 text-brand-ink peer-checked:visible" />
                    </>}
                  />
                ))}
              </RowGroup>
              <EditorHead>How many</EditorHead>
              <Block>
                <input type="number" inputMode="numeric" min={1} max={10_000} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)}
                  aria-label="Quantity" aria-describedby={`${quantityField}-hint`} className={cn(NUMBER_BOX, 'w-18 self-center')} />
                <Hint id={`${quantityField}-hint`}>The copy lands in the backpack, not equipped.</Hint>
              </Block>
              <EditorField label="Unidentified name" htmlFor={unidentifiedField} hintId={`${unidentifiedField}-hint`}
                hint={cursed ? 'This item is cursed: players get it under this name.' : 'Players see only this name. Leave it empty to give the item openly.'}>
                <input id={unidentifiedField} maxLength={200} required={cursed} value={unidentified} onChange={(e) => setUnidentified(e.target.value)}
                  aria-describedby={`${unidentifiedField}-hint`} className={cn(FIELD_BOX, 'w-full')} />
              </EditorField>
              {/* The SRD's cursed items bring their own curse, which the server fills in. */}
              {!cursed && (
                <FoldHead title="Cursed" className="[--sub-above:1.5rem] [--sub-has:1.5rem]" value={curse.text.trim() ? 'Yes' : ''}>
                  <CurseFields curse={curse} onChange={(next) => { setError(null); setCurse(next); }} hint="The player reads this once the curse shows itself. Leave it empty to give the item without a curse." />
                </FoldHead>
              )}
            </>
          )}
          {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
        </BlockStack>
      </form>
    </Modal>
  );
}
