/**
 * InventoryList Component
 *
 * The sheet's Inventory section: attunement and weight against what the
 * character can carry, the five coins, then the items, Equipped first and
 * the Backpack after, drawn as the Library draws its rows (symbol, bold name,
 * grey line below). An item linked to the Item Library takes its symbol and
 * line from there; one typed by hand shows its notes. Each row opens below
 * itself: value, notes, and what the library says of it.
 */

import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { FifthEditionInventoryItem as InventoryItem, FifthEditionCurrency as Currency } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { carryingCapacity } from '@/utils/rules/fifthEdition';
import { itemSummary, libraryChanged } from '@/utils/libraryRows';
import { itemSymbol } from '@/utils/libraryRowContent';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { cn } from '@/utils/cn';
import { ItemDetails, LibraryChangedNotice, useLinkedItems } from './LibraryLink';
import { ROW_EXPAND, ROW_META, ROW_NAME, ROW_PILL, SECTION_HEADING, SECTION_NOTE, CAP } from '../sheetStyle';

interface InventoryListProps {
  inventory?: InventoryItem[];
  currency?: Currency;
  /** The character's Strength score, which sets what they can carry. */
  strengthScore?: number;
  /** The character's campaign, whose Item Library a linked row reads; null for none. */
  campaignId?: string | null;
}

const MAX_ATTUNEMENT = 3;

const COINS: Array<{ key: keyof Currency; label: string; name: string; disc: string; tile?: string }> = [
  { key: 'pp', label: 'PP', name: 'platinum', disc: 'bg-[#e3e1ea]' },
  { key: 'gp', label: 'GP', name: 'gold', disc: 'bg-[#e0b469]', tile: 'border-[#e0b469]/55' },
  { key: 'ep', label: 'EP', name: 'electrum', disc: 'bg-[#9fc3d8]' },
  { key: 'sp', label: 'SP', name: 'silver', disc: 'bg-[#c9c9d1]' },
  { key: 'cp', label: 'CP', name: 'copper', disc: 'bg-[#c98a5a]' },
];

/** Pounds as written on a sheet: "4", "2.5". */
const pounds = (lb: number) => `${Math.round(lb * 10) / 10}`;

const Coins: React.FC<{ currency: Currency }> = ({ currency }) => (
  <div className="mb-1.5 grid grid-cols-5 gap-2">
    {COINS.map(({ key, label, name, disc, tile }) => (
      <div key={key} className={cn('flex min-h-18 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border border-ink/8 bg-ink/5 px-1 py-1.5', tile)}>
        <span aria-hidden="true" className={cn('grid size-6 place-items-center rounded-full text-[10px] font-bold text-[#1c1c20] shadow-[inset_0_-2px_0_rgb(0_0_0/0.25)]', disc)}>{label}</span>
        <b className="text-[17px] leading-none text-ink tabular-nums">{currency[key] ?? 0}</b>
        <span className="text-xs text-ink-secondary">{name}</span>
      </div>
    ))}
  </div>
);

/**
 * One item. Narrow (under 30 rem): symbol | name, its line and count | the
 * pills stacked | open. Wider: symbol | name and line | count | pills | open,
 * each column the same width in every row so their short separators line up.
 */
const ItemRow: React.FC<{ item: InventoryItem; linked: ItemSummary | null; campaignId?: string | null }> = ({ item, linked, campaignId }) => {
  const [open, setOpen] = useState(false);
  const symbol = linked ? itemSymbol(linked.kind, linked.rarity) : itemSymbol('', null);
  const line = (linked && itemSummary(linked)) || item.notes;
  const quantity = item.quantity ?? 1;
  const weight = item.weight != null ? `${pounds(item.weight * quantity)} lb` : null;
  const details = [
    item.value != null ? `Value ${item.value} gp` : null,
    item.requiresAttunement && !item.attuned ? 'Requires attunement' : null,
    linked && item.notes ? item.notes : null,
  ].filter(Boolean);
  const changed = !!linked && libraryChanged(item, linked);
  const opens = details.length > 0 || !!linked;
  const status = item.attuned ? 'Attuned' : item.equipped ? 'Equipped' : null;

  return (
    <li className="border-t border-ink/8">
      <div className="grid min-h-16 grid-cols-[2.5rem_minmax(0,1fr)_1px_6rem_2.75rem] items-center gap-x-3 py-2 @min-[30rem]:grid-cols-[2.5rem_minmax(0,1fr)_1px_4.5rem_1px_9.5rem_2.75rem]">
        <SymbolDisc {...symbol} className="col-start-1 row-span-2 row-start-1 size-10 @min-[30rem]:row-span-1" />
        <span className="col-start-2 row-start-1 min-w-0">
          <span className={cn(ROW_NAME, 'block', linked?.rarity && 'italic')}>{item.name}</span>
          {line && <span className={cn(ROW_META, 'block')}>{line}</span>}
        </span>
        <span aria-hidden="true" className="col-start-3 row-start-1 hidden h-7 w-px justify-self-center bg-ink/15 @min-[30rem]:block" />
        {/* Narrow: a second grey line under the name's; wider: a column of its own. */}
        <span className="col-start-2 row-start-2 mt-1 self-start text-[12.5px] whitespace-nowrap text-ink-secondary tabular-nums @min-[30rem]:col-start-4 @min-[30rem]:row-start-1 @min-[30rem]:mt-0 @min-[30rem]:self-center @min-[30rem]:text-center">
          ×{quantity}{weight ? ` · ${weight}` : <span className="hidden @min-[30rem]:inline"> · —</span>}
        </span>
        <span aria-hidden="true" className="col-start-3 row-span-2 row-start-1 h-7 w-px justify-self-center bg-ink/15 @min-[30rem]:col-start-5 @min-[30rem]:row-span-1" />
        {/* Two fixed slots, so statuses line up in one column and actions in the next: the status (84 px), the
            item's action (62 px). On a phone one 96 px column, the status above the action, an empty slot dropped. */}
        <span data-item-slots className="col-start-4 row-span-2 row-start-1 grid grid-cols-1 gap-1.5 @min-[30rem]:col-start-6 @min-[30rem]:row-span-1 @min-[30rem]:grid-cols-[5.25rem_3.875rem]">
          {/* One state: an attuned item is worn. */}
          {status ? <span className={cn(ROW_PILL, 'w-full')}><span className={CAP}>{status}</span></span> : <span aria-hidden="true" className="hidden @min-[30rem]:block" />}
          {/* shortcut: no item actions in slice 1, so the slot stays empty; slice 2a puts its 62 × 28 px button here. */}
          <span aria-hidden="true" className="hidden @min-[30rem]:block" />
        </span>
        {opens && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Details of ${item.name}`}
            onClick={() => setOpen(!open)}
            className={cn(ROW_EXPAND, 'col-start-5 row-span-2 row-start-1 @min-[30rem]:col-start-7 @min-[30rem]:row-span-1', open && 'bg-ink/10')}
          >
            <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
          </button>
        )}
      </div>
      {open && (
        <div className="mb-3 space-y-1.5 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-3 text-sm text-ink">
          {details.length > 0 && <p className="text-ink-secondary">{details.join(' · ')}</p>}
          {changed && <LibraryChangedNotice name={item.name} />}
          {linked && <ItemDetails campaignId={campaignId ?? null} item={linked} />}
        </div>
      )}
    </li>
  );
};

const GROUP_LABEL = 'font-body pt-3 pb-1.5 text-xs tracking-[.08em] text-ink-secondary uppercase';

const InventoryBody: React.FC<InventoryListProps & { rows: InventoryItem[]; linked: (ItemSummary | null)[] }> = ({ rows, linked, currency, strengthScore, campaignId }) => {
  // The schema lets an item go without either: one with no weight weighs
  // nothing, and one with no quantity is one item.
  const totalWeight = rows.reduce((sum, item) => sum + (item.weight ?? 0) * (item.quantity ?? 1), 0);
  const attuned = rows.filter((item) => item.attuned).length;
  const capacity = strengthScore != null ? carryingCapacity(strengthScore) : null;
  const shown = rows.map((item, index) => ({ item, linked: linked[index] }));
  const groups = [
    { label: 'Equipped', entries: shown.filter(({ item }) => item.equipped) },
    { label: 'Backpack', entries: shown.filter(({ item }) => !item.equipped) },
  ].filter((group) => group.entries.length > 0);

  return (
    <section>
      <h3 className={SECTION_HEADING}>
        <span>Inventory</span>
        <span className={SECTION_NOTE} title={capacity ? `Push, drag or lift ${capacity.pushDragLift} lb` : undefined}>
          attuned {attuned} / {MAX_ATTUNEMENT} · {pounds(totalWeight)}{capacity ? ` / ${capacity.carry}` : ''} lb
        </span>
      </h3>
      {currency && <Coins currency={currency} />}
      {groups.length === 0 ? (
        <p className="py-4 text-center text-ink-muted">No items</p>
      ) : (
        // The rows' columns follow the section's width, not the screen's.
        <div className="@container">
          {groups.map((group) => (
            <div key={group.label}>
              <h4 className={GROUP_LABEL}>{group.label}</h4>
              <ul>
                {group.entries.map(({ item, linked: link }, index) => (
                  <ItemRow key={index} item={item} linked={link} campaignId={campaignId} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

/** Reads the links only where there are some, so a sheet without a campaign never asks the server. */
const LinkedInventory: React.FC<InventoryListProps & { campaignId: string; rows: InventoryItem[] }> = (props) => {
  const { linked } = useLinkedItems(props.campaignId, props.rows);
  return <InventoryBody {...props} linked={linked} />;
};

export const InventoryList: React.FC<InventoryListProps> = (props) => {
  const rows = props.inventory ?? [];
  return props.campaignId && rows.some((row) => row.libraryItemId || row.libraryAppliedId)
    ? <LinkedInventory {...props} campaignId={props.campaignId} rows={rows} />
    : <InventoryBody {...props} rows={rows} linked={rows.map(() => null)} />;
};
