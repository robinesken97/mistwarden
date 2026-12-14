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
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShoppingBag } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import api from '@/services/api';
import { queryKeys, useCampaignItemsQuery } from '@/hooks/queries';
import { apiErrorMessage } from '@/utils/errors';
import { coinsInWords, coinsOf, costFromCoins, priceForRow, priceInBrief, type Coins } from '@/utils/itemCost';
import SlideOver, { SlideOverHeader } from '@/components/ui/SlideOver';
import { Button, CheckChip, Field, Modal } from '@/components/ui';
import { Input, Select, Textarea } from '@/components/ui/Input';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { ItemRow, useLibraryColumns } from './LibraryRow';
import { SymbolDisc } from './TokenSymbol';
import { LibraryScroll } from './LibraryScroll';
import { LibraryEmpty, LibrarySearchRow } from './LibraryControls';
import FilterBar from './FilterBar';
import { importedSourceOptions, itemMeta, itemSourceTitle, itemSymbol, itemType, RARITY_WORDS } from '@/utils/libraryRowContent';
import Price from '@/components/ui/Price';
import { Block, BlockHeader, BlockStack, Hint } from '@/components/ui/Block';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import LibraryField from '@/components/ui/LibraryField';
import { PickerDialog } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { armorOf } from '@/utils/rules/fifthEdition';
import { armorClassPart, armorParts } from '@/utils/libraryRows';
import { baseFits, dependentName, familyOfBase, isBaseDependent, variantName, type VariantBonus } from '@/utils/rules/effects/itemVariants';
import { ITEM_KINDS, ITEM_RARITIES, type ItemInput, type ItemSummary } from '@/types/items';
import { cn } from '@/utils/cn';

// shortcut: the first 200 matches are drawn, as in the sheet's picker, so thousands of imported items stay light on an old iPad; a virtual list if that is ever too few.
const SHOWN_MAX = 200;
const MUNDANE = 'mundane';
/** Where a listed item comes from: the server's, the campaign's version of one of them, or the campaign's own. */
export type ItemOrigin = 'server' | 'changed' | 'campaign';
export const itemOrigin = (i: ItemSummary): ItemOrigin => (i.campaignId === null ? 'server' : i.baseItemId ? 'changed' : 'campaign');

const ORIGIN_FILTERS: Array<[string, string]> = [
  ['', 'All sources'], ['campaign', 'Campaign’s own'], ['changed', 'Changed here'], ['server', 'Server’s'], ['hidden', 'Hidden'],
];
/** The same in a narrow row (FilterSelect). */
const ORIGIN_WORDS: Record<string, string> = { campaign: 'Own', changed: 'Changed', server: 'Server', hidden: 'Hidden', imported: 'Imports' };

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

/** The library while it is open: only then does it ask the server for anything. */
function ItemLibraryContent() {
  const { campaign, trackEncumbrance } = useCampaign();
  const campaignId = campaign?.id ?? null;
  const queryClient = useQueryClient();
  const itemsQuery = useCampaignItemsQuery(campaignId);

  const [search, setSearch] = useState('');
  const [origin, setOrigin] = useState('');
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

  // Read again each time the tab opens: no event says an item changed.
  useEffect(() => {
    if (campaignId) void queryClient.invalidateQueries({ queryKey: queryKeys.campaignItems(campaignId) });
  }, [campaignId, queryClient]);

  const items = useMemo(() => itemsQuery.data ?? [], [itemsQuery.data]);
  const rarities = useMemo(() => ITEM_RARITIES.filter((r) => items.some((i) => i.rarity === r)), [items]);
  const kinds = useMemo(() => ITEM_KINDS.filter((k) => items.some((i) => i.kind === k)), [items]);
  // Every value the columns may show, so a search or SHOWN_MAX leaves them where they are.
  const rowsRef = useLibraryColumns<HTMLDivElement>({
    line2: [],
    types: [...new Set([...RARITY_WORDS, ...items.map((i) => itemType(i.rarity).label)])],
  });
  // The books' titles an administrator gave, for the last line of an open row; the list reads without them while they load or if they cannot.
  const sourcesQuery = useQuery({ queryKey: ['campaign-sources', campaignId], queryFn: () => api.getCampaignSources(campaignId!), enabled: !!campaignId, retry: false });
  const titles = useMemo(() => new Map((sourcesQuery.data?.sources ?? []).map((s) => [s.tag, s.name] as const)), [sourcesQuery.data]);
  const shown = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    return items.filter((i) =>
      (!wanted || i.name.toLowerCase().includes(wanted))
      && (origin === '' || (origin === 'hidden' ? i.hidden : origin === 'imported' ? i.source.startsWith('custom:') : itemOrigin(i) === origin || i.source === origin))
      && (kind === '' || i.kind === kind)
      && (rarity === '' || (rarity === MUNDANE ? i.rarity === null : i.rarity === rarity)));
  }, [items, search, origin, rarity, kind]);

  const refresh = () => campaignId && queryClient.invalidateQueries({ queryKey: queryKeys.campaignItems(campaignId) });

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ ok: true, text: await action() });
    } catch (err) {
      setMessage({ ok: false, text: apiErrorMessage(err) ?? 'Something went wrong. Try again.' });
    } finally {
      setBusy(false);
      await refresh();
    }
  }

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
    if (itemOrigin(item) === 'server') setOpenId((await api.overrideCampaignItem(campaignId!, item.id, { hidden })).id);
    else await api.updateCampaignItem(campaignId!, item.id, { hidden });
    return hidden ? `${item.name} is hidden from players.` : `Players can see ${item.name}.`;
  });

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

  return (
    <>
      <SlideOverHeader title="Item Library" count={shown.length} countLabel={`${shown.length} item${shown.length === 1 ? '' : 's'}`} />

      <LibrarySearchRow noun="items" value={search} onChange={setSearch} add={{ label: 'New item', run: () => void edit(null) }} />

      {message && (
        <p role="status" className={cn('mx-4 mt-2 text-xs rounded-sm px-2 py-1', message.ok ? 'text-success-ink bg-success/10' : 'text-danger-ink bg-danger/10')}>{message.text}</p>
      )}

      <LibraryScroll>
        <FilterBar fields={[
          { label: 'Kind', value: kind, allLabel: 'All kinds', onChange: setKind, choices: kinds.map((k) => ({ value: k, label: capital(k) })) },
          {
            label: 'Rarity', value: rarity, allLabel: 'All rarities', onChange: setRarity,
            choices: [MUNDANE, ...rarities].map((r) => ({ value: r, label: capital(r), color: itemType(r === MUNDANE ? null : r).color })),
          },
          {
            label: 'Source', value: origin, allLabel: 'All sources', onChange: setOrigin,
            choices: [
              ...ORIGIN_FILTERS.filter(([value]) => value).map(([value, label]) => ({ value, label, short: ORIGIN_WORDS[value] })),
              // An import's items: its server items and the campaign's changed versions of them.
              { value: 'imported', label: 'All imported', short: ORIGIN_WORDS.imported },
              ...importedSourceOptions(items.map((i) => i.source), titles).map((o) => ({ ...o, hint: o.label === o.short ? undefined : o.short, group: 'Books' })),
            ],
          },
        ]} />

      <div ref={rowsRef} className="@container library-rows-item border-t border-moss-green/10">
        {itemsQuery.isLoading && <p className="px-4 py-6 text-sm text-stone-gray">Loading items...</p>}
        {itemsQuery.isError && <p className="px-4 py-6 text-sm text-danger-ink">{apiErrorMessage(itemsQuery.error) ?? 'Could not load the items.'}</p>}
        {itemsQuery.isSuccess && shown.length === 0 && (
          <LibraryEmpty icon={ShoppingBag} title={items.length === 0 ? 'No items yet. Add one of your own with + (New item).' : 'No items match.'} />
        )}
        <ul>
          {shown.slice(0, SHOWN_MAX).map((i) => {
            const from = itemOrigin(i);
            const open = openId === i.id;
            return (
              <ItemRow
                key={i.id}
                name={i.name}
                parts={itemMeta(i)}
                type={itemType(i.rarity)}
                price={<Price costCp={i.costCp} />}
                stacked
                expanded={open}
                onToggle={() => { setOpenId(open ? null : i.id); setVariant(PLAIN); }}
                symbol={<SymbolDisc {...itemSymbol(i.kind, i.rarity)} className="size-10" />}
              >
                {open && campaignId && (
                  // In the text column: the 16 px row inset, then the 40 px symbol and its 12 px gap. Groups 16 px apart, the parts of one 12 px (BlockStack, Block, Hint).
                  <div className="px-4 pt-0.5 pb-2.5"><BlockStack className="ml-13">
                    <ItemDescription campaignId={campaignId} item={i} inRow showWeight={trackEncumbrance} />
                    <GiveAs item={i} variant={variant} onChange={setVariant} onPickBase={() => setPickingBase(i)} />
                    <Block>
                      {/* Style B soft buttons, one row of equal columns filling the width; the short verb shown, the full meaning in the name. */}
                      <div className="grid auto-cols-fr grid-flow-col gap-2">
                        <Button variant="soft" className="px-0!" aria-label={from === 'server' ? 'Change for this campaign' : 'Edit'} onClick={() => void edit(i)} disabled={busy}>
                          {from === 'server' ? 'Change' : 'Edit'}
                        </Button>
                        <Button variant="soft" className="px-0!" aria-label="Give to a character" onClick={() => setGiving({ item: i, variant })} disabled={busy}>Give</Button>
                        <Button variant="soft" className="px-0!" aria-label={i.hidden ? 'Show to players' : 'Hide from players'} onClick={() => setHidden(i, !i.hidden)} disabled={busy}>
                          {i.hidden ? 'Show' : 'Hide'}
                        </Button>
                        {from !== 'server' && (
                          <Button variant="soft" className={cn('px-0!', from === 'campaign' && 'text-danger-ink!')} aria-label={from === 'changed' ? 'Reset to the server’s item' : 'Delete'}
                            onClick={() => setConfirming({ item: i, reset: from === 'changed' })} disabled={busy}>
                            {from === 'changed' ? 'Reset' : 'Delete'}
                          </Button>
                        )}
                      </div>
                      <Hint>{from === 'server' ? 'Change edits it for this campaign. ' : ''}Give puts a copy on a character. {i.hidden ? 'Show lets the players see it' : 'Hide keeps it from the players'}</Hint>
                    </Block>
                    {/* The source only here, as the open row's last line (mock itemvar 7). */}
                    <Hint>Source: <b className="font-semibold text-ink-secondary">{itemSourceTitle(i, titles)}</b></Hint>
                  </BlockStack></div>
                )}
              </ItemRow>
            );
          })}
        </ul>
        {shown.length > SHOWN_MAX && (
          <p className="px-4 py-2 text-xs text-ink-muted">Showing {SHOWN_MAX} of {shown.length}. Search to narrow the list.</p>
        )}
      </div>
      </LibraryScroll>

      {editing && <ItemForm editing={editing} onSave={save} onClose={() => setEditing(null)} />}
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
        message={confirming?.reset
          ? `Drop this campaign’s changes to ${confirming.item.name}? The campaign gets the server’s version again. Sheets holding it offer to apply that.`
          : `Delete ${confirming?.item.name ?? ''} from this campaign? Sheets holding it keep their copy. This cannot be undone.`}
        confirmLabel={confirming?.reset ? 'Reset' : 'Delete'}
        variant={confirming?.reset ? 'warning' : 'danger'}
        onConfirm={confirmed}
        onCancel={() => setConfirming(null)}
      />
    </>
  );
}

/** Whether the form says what the server item says already: then no version of the campaign's own is made. */
export function unchanged(input: ItemInput, item: ItemSummary, description: string): boolean {
  return (Object.keys(input) as Array<keyof ItemInput>).every((k) => input[k] === (k === 'description' ? description : item[k]));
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

/**
 * An item's open details, each fact on its own line, then the description, 12 px apart ink to ink (Block, Hint). campaignId null: an
 * instance item, read outside any campaign (the builder). `inRow`: under an Item Library row, which already shows the kind, subtype, AC and
 * price, so the lines name only what it does not ("Requirement: Str 13"; mock filters, legend 14).
 */
export function ItemDescription({ campaignId, item, inRow = false, showWeight = true }: { campaignId: string | null; item: ItemSummary; inRow?: boolean; /** Off where the campaign does not track encumbrance: no weight (mock itemvar 23). */ showWeight?: boolean }) {
  // The key LibraryLink's details use, so a sheet and the library share what they read.
  const full = useQuery({ queryKey: ['campaign-item', campaignId, item.id, item.updatedAt], queryFn: () => api.getCampaignItem(campaignId, item.id) });
  // The exact cost only where the row's short form ("12.5k gp") is not already it.
  const cost = item.costCp !== null && coinsInWords(item.costCp);
  const extra = [
    item.campaignId !== null && item.baseItemId !== null && 'Changed here',
    item.hidden && 'Hidden from players',
    !inRow && item.subtype,
    item.requiresAttunement && (item.attunementNote ? `Requires attunement ${item.attunementNote}` : 'Requires attunement'),
    item.damage, item.properties.length > 0 && item.properties.join(', '), !inRow && item.armorClass && `AC ${item.armorClass}`,
    item.strengthReq && `Requirement: Str ${item.strengthReq}`,
    item.stealthDisadvantage && 'Disadvantage on Stealth checks',
    cost && !(inRow && cost === priceForRow(item.costCp)) && cost,
    showWeight && item.weightLb !== null && `${item.weightLb.toLocaleString('en-US')} lb`,
  ].filter((part): part is string => !!part);
  return (
    <Block>
      {extra.map((part) => <Hint key={part}>{part}</Hint>)}
      {full.isLoading && <Hint>Loading description</Hint>}
      {/* prose-notes sets its own size and colour (unlayered CSS), so the Hint's are forced. */}
      {full.data?.description && <Hint as="div" className="prose-notes text-[13px]! leading-[18px]! text-ink!"><Markdown>{full.data.description}</Markdown></Hint>}
      {full.data && !full.data.description && <Hint>No description.</Hint>}
    </Block>
  );
}

interface Draft {
  name: string;
  kind: string;
  rarity: string;
  requiresAttunement: boolean;
  attunementNote: string;
  coins: Coins;
  weight: string;
  description: string;
  hidden: boolean;
}

function draftOf({ item, description }: Editing): Draft {
  return {
    name: item?.name ?? '',
    kind: item?.kind ?? 'gear',
    rarity: item?.rarity ?? '',
    requiresAttunement: item?.requiresAttunement ?? false,
    attunementNote: item?.attunementNote ?? '',
    coins: coinsOf(item?.costCp ?? null),
    weight: item?.weightLb === null || item?.weightLb === undefined ? '' : String(item.weightLb),
    description,
    hidden: item?.hidden ?? false,
  };
}

/** The draft as the server takes it, or what is wrong with it. */
function draftInput(d: Draft): ItemInput | string {
  const costCp = costFromCoins(d.coins);
  if (costCp === 'invalid') return 'Value is whole gold, silver and copper pieces.';
  const weight = d.weight.trim();
  const weightLb = weight === '' ? null : Number(weight);
  if (weightLb !== null && !(weightLb >= 0)) return 'Weight is a number of pounds.';
  return {
    name: d.name.trim(),
    kind: d.kind,
    rarity: d.rarity === '' ? null : d.rarity,
    requiresAttunement: d.requiresAttunement,
    attunementNote: d.requiresAttunement && d.attunementNote.trim() !== '' ? d.attunementNote.trim() : null,
    costCp,
    weightLb,
    description: d.description,
    hidden: d.hidden,
  };
}

function ItemForm({ editing, onSave, onClose }: { editing: Editing; onSave: (input: ItemInput) => Promise<void>; onClose: () => void }) {
  const [draft, setDraft] = useState(() => draftOf(editing));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formId = useId();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setCoin = (coin: keyof Coins, value: string) => setDraft((d) => ({ ...d, coins: { ...d.coins, [coin]: value } }));
  const from = editing.item ? itemOrigin(editing.item) : 'campaign';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = draftInput(draft);
    if (typeof input === 'string') { setError(input); return; }
    setSaving(true);
    setError(null);
    try {
      await onSave(input);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not save the item. Try again.');
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={saving}
      title={editing.item ? `Edit ${editing.item.name}` : 'New item'}
      footer={<>
        <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form={formId} loading={saving} disabled={draft.name.trim() === ''}>Save</Button>
      </>}
    >
      <form id={formId} onSubmit={(e) => void submit(e)} className="space-y-u16">
        {from !== 'campaign' && (
          <p className="text-sm text-ink-secondary">
            {from === 'server'
              ? 'Saving keeps a version of this server item for this campaign; the server’s item stays as it is.'
              : 'This campaign’s own version of a server item. Reset to server’s, under the item in the list, brings the server’s back.'}
          </p>
        )}
        <Field label="Name" required>
          {(p) => <Input {...p} value={draft.name} onChange={(e) => set('name', e.target.value)} maxLength={100} autoFocus />}
        </Field>
        <div className="grid grid-cols-2 gap-u12">
          <Field label="Type">
            {(p) => (
              <Select {...p} value={draft.kind} onChange={(e) => set('kind', e.target.value)}>
                {ITEM_KINDS.map((k) => <option key={k} value={k}>{capital(k)}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Rarity">
            {(p) => (
              <Select {...p} value={draft.rarity} onChange={(e) => set('rarity', e.target.value)}>
                <option value="">Mundane</option>
                {ITEM_RARITIES.map((r) => <option key={r} value={r}>{capital(r)}</option>)}
              </Select>
            )}
          </Field>
        </div>
        <fieldset>
          <legend className="block text-sm font-semibold text-ink mb-2">Value</legend>
          <div className="grid grid-cols-3 gap-u12">
            {(['gp', 'sp', 'cp'] as const).map((coin) => (
              <label key={coin} className="flex items-center gap-u8">
                <Input type="number" inputMode="numeric" min={0} step={1} value={draft.coins[coin]} onChange={(e) => setCoin(coin, e.target.value)} aria-label={`Value, ${coin}`} className="min-w-0" />
                <span aria-hidden="true" className="text-sm text-ink-secondary">{coin}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Weight (lb)">
          {(p) => <Input {...p} type="number" inputMode="decimal" min={0} step="any" value={draft.weight} onChange={(e) => set('weight', e.target.value)} />}
        </Field>
        <div className="flex flex-wrap gap-u8">
          <CheckChip checked={draft.requiresAttunement} onChange={(e) => set('requiresAttunement', e.target.checked)}>Requires attunement</CheckChip>
          <CheckChip checked={draft.hidden} onChange={(e) => set('hidden', e.target.checked)}>Hidden from players</CheckChip>
        </div>
        {draft.requiresAttunement && (
          <Field label="Attunement note" hint="Who may attune, as “by a cleric”.">
            {(p) => <Input {...p} value={draft.attunementNote} onChange={(e) => set('attunementNote', e.target.value)} maxLength={300} />}
          </Field>
        )}
        <Field label="Description">
          {(p) => <Textarea {...p} value={draft.description} onChange={(e) => set('description', e.target.value)} rows={6} />}
        </Field>
        {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
      </form>
    </Modal>
  );
}

/** What a given copy reads: an armor's AC with its bonus ("AC 15 + Dex (max 2)"), a weapon's "+1 to hit and damage" or its damage. */
function variantValue(base: ItemSummary, bonus: number): string | null {
  const armor = armorOf(base);
  if (armor) return armorClassPart({ ...armor, bonus: bonus || undefined });
  return bonus ? `+${bonus} to hit and damage` : base.damage;
}

/** A base's key values in brief, as the inventory row of its copy reads them (mock itemvar 10, 12): "Heavy", "AC 16"; else the Library's meta line. */
const baseParts = (base: ItemSummary): string[] => armorParts(armorOf(base)) ?? itemMeta(base);

/** The name a give writes (services/itemGive.ts): "+1 Breastplate", "Adamantine Armor (Breastplate)", or the item's own. */
function givenName({ item, variant }: Giving): string {
  if (variant.bonus) return variantName(item.name, variant.bonus);
  return variant.base ? dependentName(item.name, variant.base.name) : item.name;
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
  const noun = item.kind === 'weapon' ? 'weapon' : 'armor';
  return (
    <>
      {family ? (
        <Block>
          <BlockHeader as="div">Give as</BlockHeader>
          <ChoiceSegments label="Give as" hideLabel describedBy={hintId} value={String(variant.bonus) as (typeof BONUS_CHOICES)[number][0]} options={BONUS_CHOICES}
            onChange={(v) => onChange({ bonus: Number(v) as Variant['bonus'], base: null })} />
          <Hint id={hintId}>The bonus the copy gets. Base is the plain item</Hint>
        </Block>
      ) : (
        <Block>
          <BlockHeader as="div">Base {noun}</BlockHeader>
          <LibraryField aria-describedby={hintId} onClick={onPickBase} placeholder={`Choose a base ${noun}`}
            symbol={base && <SymbolDisc {...itemSymbol(base.kind, base.rarity)} className="size-10" />} name={base?.name} parts={base ? baseParts(base) : []} />
          <Hint id={hintId}>Opens the item picker. {noun === 'armor' ? 'The base gives the armor type and AC' : 'The base gives the damage'}</Hint>
        </Block>
      )}
      {base && (
        <p className="text-sm leading-5 text-ink-muted"><b className="font-bold text-ink">{givenName({ item, variant })}</b>{value && <> {value}</>}</p>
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
  const groupOf = (i: ItemSummary) => (i.subtype ? capital(i.subtype) : capital(i.kind));
  const fitting = useMemo(() => items.filter((i) => baseFits(entry, i)).sort((a, b) => groupOf(a).localeCompare(groupOf(b)) || a.name.localeCompare(b.name)), [items, entry]);
  const groups = [...new Set(fitting.map(groupOf))];
  const noun = entry.kind === 'weapon' ? 'weapon' : 'armor';
  const shown = fitting.filter((i) => i.name.toLowerCase().includes(search.trim().toLowerCase()) && (group === '' || groupOf(i) === group));
  return (
    <PickerDialog
      campaignId={campaignId}
      title={`Choose a base ${noun}`}
      what="items"
      search={search}
      onSearch={setSearch}
      filters={
        <Select aria-label={noun === 'armor' ? 'Armor weight' : 'Weapon kind'} value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">{noun === 'armor' ? 'Any weight' : 'Any kind'}</option>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </Select>
      }
      query={{ isLoading: false, isError: false, error: null }}
      total={fitting.length}
      rows={shown.map((i) => ({ id: i.id, name: i.name, parts: [...baseParts(i).slice(-1), priceInBrief(i.costCp)].filter((p): p is string => !!p), group: groupOf(i), symbol: itemSymbol(i.kind, i.rarity) }))}
      action="Use"
      chosenId={chosenId}
      onPick={(id) => { onPick(fitting.find((i) => i.id === id)!); return ''; }}
      onClose={onClose}
    />
  );
}

/** The Give dialog (mock itemvar 15 to 17): its title names the variant; the character, whose player the hint names; the quantity. */
function GiveDialog({ campaignId, giving: given, onClose, onGiven }: {
  campaignId: string;
  giving: Giving;
  onClose: () => void;
  onGiven: (text: string) => void;
}) {
  const roster = useQuery({ queryKey: ['campaign-roster', campaignId], queryFn: () => api.getCampaignCharacters(campaignId) });
  // The server gives items to a 5E character only.
  const characters = useMemo(() => (roster.data?.roster ?? []).flatMap((m) =>
    m.characters.filter((c) => c.gameSystem === 'FIFTH_EDITION').map((c) => ({ id: c.id, name: c.name, player: m.userName }))), [roster.data]);
  const [characterId, setCharacterId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [giving, setGiving] = useState(false);
  const formId = useId();
  const characterField = useId();
  const quantityField = useId();
  const chosen = characters.find((c) => c.id === characterId) ?? characters[0];
  const count = /^\d+$/.test(quantity.trim()) ? Number(quantity) : NaN;
  const valid = chosen !== undefined && count >= 1 && count <= 10_000;
  const name = givenName(given);
  const { item, variant } = given;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setGiving(true);
    setError(null);
    try {
      await api.giveItem(campaignId, chosen.id, {
        itemId: item.id, quantity: count, ...(variant.bonus ? { bonus: variant.bonus } : {}), ...(variant.base ? { baseItemId: variant.base.id } : {}),
      });
      onGiven(`Gave ${count} × ${name} to ${chosen.name}.`);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not give the item. Try again.');
      setGiving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={giving}
      size="sm"
      title={`Give ${name}`}
      footer={<>
        {/* Two equal buttons at every width (mock itemvar 15). */}
        <Button type="button" variant="soft" className="sm:grow! sm:basis-0!" onClick={onClose} disabled={giving}>Cancel</Button>
        <Button type="submit" variant="soft-accent" className="sm:grow! sm:basis-0!" form={formId} loading={giving} disabled={!valid}>Give</Button>
      </>}
    >
      <form id={formId} onSubmit={(e) => void submit(e)}>
        <BlockStack>
          {roster.isLoading && <p className="text-sm text-ink-muted">Loading characters</p>}
          {roster.isError && <p className="text-sm text-danger-ink">{apiErrorMessage(roster.error) ?? 'Could not load the characters.'}</p>}
          {roster.isSuccess && characters.length === 0 && (
            <p className="text-sm text-ink-secondary">No 5E character in this campaign yet. Items can be given to a 5E character only.</p>
          )}
          {characters.length > 0 && (
            <>
              <Block>
                <BlockHeader as="label" htmlFor={characterField}>Character</BlockHeader>
                <Select id={characterField} value={chosen?.id ?? ''} onChange={(e) => setCharacterId(e.target.value)} aria-describedby={`${characterField}-hint`}>
                  {characters.map((c) => <option key={c.id} value={c.id} data-hint={c.player}>{c.name}</option>)}
                </Select>
                {chosen && <Hint id={`${characterField}-hint`}>Played by {chosen.player}</Hint>}
              </Block>
              <Block>
                <BlockHeader as="label" htmlFor={quantityField}>Quantity</BlockHeader>
                <Input id={quantityField} type="number" inputMode="numeric" min={1} max={10_000} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)}
                  aria-describedby={`${quantityField}-hint`} className="input-field-number h-11 w-22!" />
                <Hint id={`${quantityField}-hint`}>The copy lands in the backpack, not equipped</Hint>
              </Block>
            </>
          )}
          {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
        </BlockStack>
      </form>
    </Modal>
  );
}
