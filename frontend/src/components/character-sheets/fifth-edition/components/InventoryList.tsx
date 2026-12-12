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
import type { FifthEditionInventoryItem as InventoryItem, FifthEditionCurrency as Currency, FifthEditionAttack as Attack } from '@/types/game-systems';
import { ATTUNEMENT_MAX, chargesLine } from '@/utils/sheetMechanics';
import { readFeatureUses } from '@/utils/featureEntries';
import { attackPurpose } from '@/utils/rollPurposes';
import { Minus, Plus } from 'lucide-react';
import type { ItemSummary } from '@/types/items';
import { carryingCapacity } from '@/utils/rules/fifthEdition';
import { itemSummary, libraryChanged } from '@/utils/libraryRows';
import { itemSymbol } from '@/utils/libraryRowContent';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { cn } from '@/utils/cn';
import { ItemDetails, LibraryChangedNotice, useLibraryReadable, useLinkedItems } from './LibraryLink';
import { ROW_ACTION, ROW_EXPAND, ROW_META, ROW_NAME, ROW_PILL, ROW_PILL_OFF, SECTION_HEADING, SECTION_NOTE, SHEET_CHIP, SHEET_FIELD, CAP } from '../sheetStyle';
import { wholeNumber } from './LivePanels';
import type { SheetLive } from '../sheetLive';

interface InventoryListProps {
  inventory?: InventoryItem[];
  currency?: Currency;
  /** The character's Strength score, which sets what they can carry. */
  strengthScore?: number;
  /** The character's campaign, whose Item Library a linked row reads; null for none. */
  campaignId?: string | null;
  /** The sheet's attacks: an equipped item named as one gets an Attack button, which rolls its to-hit. */
  attacks?: Attack[];
  onRollAttack?: (expression: string, purpose: string) => void;
  /** The owner's and the GM's taps: Equip, Attune, Drink and the coins. Absent, the list is read-only. */
  live?: SheetLive;
}

const MAX_ATTUNEMENT = ATTUNEMENT_MAX;

const COINS: Array<{ key: keyof Currency; label: string; name: string; disc: string; tile?: string }> = [
  { key: 'pp', label: 'PP', name: 'platinum', disc: 'bg-[#e3e1ea]' },
  { key: 'gp', label: 'GP', name: 'gold', disc: 'bg-[#e0b469]', tile: 'border-[#e0b469]/55' },
  { key: 'ep', label: 'EP', name: 'electrum', disc: 'bg-[#9fc3d8]' },
  { key: 'sp', label: 'SP', name: 'silver', disc: 'bg-[#c9c9d1]' },
  { key: 'cp', label: 'CP', name: 'copper', disc: 'bg-[#c98a5a]' },
];

/** Pounds as written on a sheet: "4", "2.5". */
const pounds = (lb: number) => `${Math.round(lb * 10) / 10}`;

const STEP = 'grid size-9 shrink-0 place-items-center rounded-[10px] border border-ink/20 bg-surface-light text-ink hover:bg-ink/10 pointer-coarse:size-11 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)';

/** A coin's amount typed over or stepped; saved as the change from what the tile showed. */
const CoinEditor: React.FC<{ coin: (typeof COINS)[number]; amount: number; live: SheetLive; onClose: () => void }> = ({ coin, amount, live, onClose }) => {
  const [text, setText] = useState(String(amount));
  const [problem, setProblem] = useState<string | null>(null);
  const typed = wholeNumber(text);
  const step = (by: number) => setText(String(Math.max(0, (typed ?? amount) + by)));
  const save = () => {
    if (typed === null) { setProblem('Enter a whole number of coins.'); return; }
    if (typed !== amount) live.changeCoins(coin.key, typed - amount);
    onClose();
  };
  return (
    <div role="group" aria-label={`Change ${coin.name} coins`} data-coin-editor
      className="mb-1.5 flex flex-wrap items-center gap-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-3"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <span className="mr-1 text-sm font-semibold text-ink capitalize">{coin.name}</span>
      <button type="button" className={STEP} aria-label={`One ${coin.name} coin less`} onClick={() => step(-1)}><Minus className="size-4" aria-hidden="true" /></button>
      <input aria-label={`${coin.name} coins`} value={text} onChange={(e) => setText(e.target.value)} inputMode="numeric" autoComplete="off" autoFocus
        onKeyDown={(e) => { if (e.key === 'Enter') save(); }} className={cn(SHEET_FIELD, 'w-24')} />
      <button type="button" className={STEP} aria-label={`One ${coin.name} coin more`} onClick={() => step(1)}><Plus className="size-4" aria-hidden="true" /></button>
      <span className="inline-grid grid-flow-col gap-2">
        <button type="button" className={cn(SHEET_CHIP, 'min-h-9')} onClick={save}><span className={CAP}>Save</span></button>
        <button type="button" className={cn(SHEET_CHIP, 'min-h-9')} onClick={onClose}><span className={CAP}>Cancel</span></button>
      </span>
      {problem && <span role="alert" className="text-sm text-danger-ink">{problem}</span>}
    </div>
  );
};

const Coins: React.FC<{ currency: Currency; live?: SheetLive }> = ({ currency, live }) => {
  const [editing, setEditing] = useState<keyof Currency | null>(null);
  const coin = COINS.find((c) => c.key === editing);
  return (
    <>
      <div className="mb-1.5 grid grid-cols-5 gap-2">
        {COINS.map(({ key, label, name, disc, tile }) => {
          const inside = (
            <>
              <span aria-hidden="true" className={cn('grid size-6 place-items-center rounded-full text-[9.5px] font-bold text-[#1c1c20] shadow-[inset_0_-2px_0_rgb(0_0_0/0.25)]', disc)}>{label}</span>
              <b className="text-[17px] leading-none text-ink tabular-nums">{currency[key] ?? 0}</b>
              <span className="text-[11.5px] leading-[1.15] text-ink-secondary">{name}</span>
            </>
          );
          const box = cn('flex h-18 min-w-0 flex-col items-center justify-center gap-[3px] rounded-xl border border-ink/8 bg-ink/5 px-1 py-1.5', tile);
          return live ? (
            <button key={key} type="button" aria-expanded={editing === key} aria-label={`Change ${name} coins, ${currency[key] ?? 0} now`}
              onClick={() => setEditing(editing === key ? null : key)}
              className={cn(box, 'cursor-pointer hover:bg-(--sheet-accent-bg) focus-visible:outline-2 focus-visible:outline-(--sheet-accent)', editing === key && 'border-(--sheet-accent) bg-(--sheet-accent-bg)')}>{inside}</button>
          ) : <div key={key} className={box}>{inside}</div>;
        })}
      </div>
      {live && coin && <CoinEditor key={coin.key} coin={coin} amount={currency[coin.key] ?? 0} live={live} onClose={() => setEditing(null)} />}
    </>
  );
};

/** An item's charges by hand, one at a time as the slot gems are: spend one, or get one back (a mistaken Use undone). Each tap is saved. */
const ChargesEditor: React.FC<{ name: string; index: number; uses: { max: number; used: number }; live: SheetLive; onClose: () => void }> = ({ name, index, uses, live, onClose }) => {
  const left = uses.max - uses.used;
  return (
    <div role="group" aria-label={`Change charges of ${name}`} data-charges-editor
      className="mb-1.5 flex flex-wrap items-center gap-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-3"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <span className="mr-1 text-sm font-semibold text-ink">Charges</span>
      <button type="button" className={STEP} aria-label={`Spend one charge of ${name}`} disabled={left <= 0} onClick={() => live.setCharges(index, name, uses.used + 1)}><Minus className="size-4" aria-hidden="true" /></button>
      <span className="min-w-16 text-center text-base font-semibold text-ink tabular-nums" aria-live="polite"><span className={CAP}>{left} / {uses.max}</span></span>
      <button type="button" className={STEP} aria-label={`Get one charge of ${name} back`} disabled={uses.used <= 0} onClick={() => live.setCharges(index, name, uses.used - 1)}><Plus className="size-4" aria-hidden="true" /></button>
      <button type="button" className={cn(SHEET_CHIP, 'ml-auto min-h-9')} onClick={onClose}><span className={CAP}>Done</span></button>
    </div>
  );
};

/** An on/off pill showing the current state: accent border and tint when on, grey border and muted text when off. */
const StatusPill: React.FC<{ on: boolean; onLabel: string; offLabel: string; name: string; hint: string; onClick: () => void }> = ({ on, onLabel, offLabel, name, hint, onClick }) => (
  <button type="button" onClick={onClick} aria-pressed={on} aria-label={`${name}: ${on ? onLabel : offLabel} (${hint})`}
    className={cn(on ? ROW_PILL : ROW_PILL_OFF, 'w-full cursor-pointer pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)')}>
    <span className={CAP}>{on ? onLabel : offLabel}</span>
  </button>
);

/**
 * One item: symbol | name over its grey lines (the library's line, then
 * "×qty · weight") | the status and action slots | open. Under 30 rem the two
 * slots stack in one 96 px column, the status above the action. Every column
 * has the same width in every row, so the short separators line up.
 */
const ItemRow: React.FC<{ item: InventoryItem; index: number; linked: ItemSummary | null; campaignId?: string | null; attack?: Attack; onRollAttack?: InventoryListProps['onRollAttack']; live?: SheetLive }> = ({ item, index, linked, campaignId, attack, onRollAttack, live }) => {
  const [open, setOpen] = useState(false);
  const [editingCharges, setEditingCharges] = useState(false);
  const symbol = linked ? itemSymbol(linked.kind, linked.rarity) : itemSymbol('', null);
  const charges = readFeatureUses(item.charges);
  // "5 / 7 charges" leads the grey line, as the mockup writes it.
  const chargeCount = chargesLine(item);
  const restLine = (linked && itemSummary(linked)) || item.notes || '';
  const line = [chargeCount, restLine].filter(Boolean).join(' · ');
  const quantity = item.quantity ?? 1;
  const weight = item.weight != null ? `${pounds(item.weight * quantity)} lb` : null;
  const details = [
    charges && item.charges && charges.recharge !== 'none'
      ? `Regains ${item.charges.rechargeRoll ? `${item.charges.rechargeRoll} charges` : 'all its charges'} at ${charges.recharge === 'dawn' ? 'dawn' : `a ${charges.recharge} rest`}`
      : null,
    item.value != null ? `Value ${item.value} gp` : null,
    item.requiresAttunement && !item.attuned ? 'Requires attunement' : null,
    linked && item.notes ? item.notes : null,
  ].filter(Boolean);
  const changed = !!linked && libraryChanged(item, linked);
  const opens = details.length > 0 || !!linked;
  // Read-only: the one state shown, Attuned over Equipped.
  const status = item.attuned ? 'Attuned' : item.equipped ? 'Equipped' : null;
  const editable = !!live && item.equippable !== false;
  // Two independent on/off pills, each showing its CURRENT state: Equipped / Equip, and for an item that needs it Attuned / Attune.
  const attunes = editable && (!!item.requiresAttunement || !!item.attuned);
  const drinks = !!live && quantity >= 1 && (item.consumable || /\b(potion|elixir)\b/i.test(item.name) || linked?.kind === 'potion');
  const attacks = !!onRollAttack && !!attack && !!item.equipped;
  // One control in the action slot: Attack first, then Use (an item with charges), then Drink.
  const uses = !!live && !!charges;

  return (
    <li className="border-t border-ink/8">
      {/* --chev: the open button's column, 32 px with a mouse, 44 px on a touch screen. */}
      <div className="grid min-h-16 grid-cols-[2.5rem_minmax(0,1fr)_1px_6rem_var(--chev)] items-center gap-x-3 py-2 [--chev:2rem] pointer-coarse:[--chev:2.75rem] @min-[30rem]:grid-cols-[2.5rem_minmax(0,1fr)_1px_9.5rem_var(--chev)]">
        <SymbolDisc {...symbol} className="size-10" />
        <span className="min-w-0">
          <span className={cn(ROW_NAME, 'block', linked?.rarity && 'italic')}>{item.name}</span>
          {(line || chargeCount) && (
            <span className={cn(ROW_META, 'block')}>
              {chargeCount && (live
                // The count is a button: it opens the charges by hand. Its touch area reaches past the words without growing the line.
                ? <button type="button" aria-expanded={editingCharges} aria-label={`Change charges of ${item.name}, ${chargeCount}`} onClick={() => setEditingCharges(!editingCharges)}
                  className="relative cursor-pointer text-ink underline decoration-dotted underline-offset-2 hover:decoration-solid pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:content-[''] focus-visible:outline-2 focus-visible:outline-(--sheet-accent)">{chargeCount}</button>
                : chargeCount)}
              {chargeCount && restLine ? ' · ' : ''}{restLine}
            </span>
          )}
          <span className={cn(ROW_META, 'block', line && 'mt-1')}>×{quantity}{weight ? ` · ${weight}` : ''}</span>
        </span>
        <span aria-hidden="true" className="h-7 w-px justify-self-center bg-ink/15" />
        {/* Two fixed slots, so statuses line up in one column and actions in the next: the status (84 px), the
            item's action (62 px). On a phone one 96 px column, the status above the action, an empty slot dropped. */}
        <span data-item-slots className="grid grid-cols-1 gap-1.5 @min-[30rem]:grid-cols-[5.25rem_3.875rem]">
          {editable ? (
            <span className="grid gap-1.5">
              <StatusPill on={!!item.equipped} onLabel="Equipped" offLabel="Equip" name={item.name} hint={item.equipped ? 'tap to put it away' : 'tap to equip it'} onClick={() => live!.toggleItemStatus(index, item.name, 'equip')} />
              {attunes && <StatusPill on={!!item.attuned} onLabel="Attuned" offLabel="Attune" name={item.name} hint={item.attuned ? 'tap to end the attunement' : 'tap to attune to it'} onClick={() => live!.toggleItemStatus(index, item.name, 'attune')} />}
            </span>
          ) : status ? <span className={cn(ROW_PILL, 'w-full')}><span className={CAP}>{status}</span></span> : <span aria-hidden="true" className="hidden @min-[30rem]:block" />}
          {attacks ? (
            <button type="button" className={ROW_ACTION} aria-label={`Attack with ${item.name}`}
              onClick={() => onRollAttack!(`1d20${attack!.attackBonus >= 0 ? '+' : ''}${attack!.attackBonus}`, attackPurpose(attack!.name))}><span className={CAP}>Attack</span></button>
          ) : uses ? (
            <button type="button" className={ROW_ACTION} disabled={charges!.used >= charges!.max} aria-label={`Use ${item.name}${item.useRoll ? `, rolls ${item.useRoll}` : ''}, ${charges!.max - charges!.used} charges left`}
              onClick={() => live!.useItem(index, item.name)}><span className={CAP}>Use</span></button>
          ) : drinks ? (
            <button type="button" className={ROW_ACTION} aria-label={`Drink ${item.name}`} onClick={() => live!.drinkItem(index, item.name)}><span className={CAP}>Drink</span></button>
          ) : <span aria-hidden="true" className="hidden @min-[30rem]:block" />}
        </span>
        {opens && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Details of ${item.name}`}
            onClick={() => setOpen(!open)}
            className={cn(ROW_EXPAND, open && 'bg-ink/10')}
          >
            <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
          </button>
        )}
      </div>
      {live && charges && editingCharges && <ChargesEditor name={item.name} index={index} uses={charges} live={live} onClose={() => setEditingCharges(false)} />}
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

const InventoryBody: React.FC<InventoryListProps & { rows: InventoryItem[]; linked: (ItemSummary | null)[] }> = ({ rows, linked, currency, strengthScore, campaignId, attacks, onRollAttack, live }) => {
  // The schema lets an item go without either: one with no weight weighs
  // nothing, and one with no quantity is one item.
  const totalWeight = rows.reduce((sum, item) => sum + (item.weight ?? 0) * (item.quantity ?? 1), 0);
  const attuned = rows.filter((item) => item.attuned).length;
  const capacity = strengthScore != null ? carryingCapacity(strengthScore) : null;
  const shown = rows.map((item, index) => ({ item, index, linked: linked[index] }));
  const groups = [
    { label: 'Equipped', entries: shown.filter(({ item }) => item.equipped) },
    { label: 'Backpack', entries: shown.filter(({ item }) => !item.equipped) },
  ].filter((group) => group.entries.length > 0);

  return (
    <section>
      <h3 className={SECTION_HEADING}>
        <span>Inventory</span>
        <span className={SECTION_NOTE} title={capacity ? `Push, drag or lift ${capacity.pushDragLift} lb` : undefined}>
          <span className={attuned > MAX_ATTUNEMENT ? 'font-semibold text-warning-ink' : undefined}>{attuned} / {MAX_ATTUNEMENT} attuned</span> · {pounds(totalWeight)}{capacity ? ` / ${capacity.carry}` : ''} lb
        </span>
      </h3>
      {/* Past the limit is the table's call (Mistwarden, 2026-12-12): said, never refused. */}
      {attuned > MAX_ATTUNEMENT && <p data-attunement-hint className="-mt-1 mb-2 text-[12.5px] text-warning-ink">Fine if your GM allows it</p>}
      {currency && <Coins currency={currency} live={live} />}
      {groups.length === 0 ? (
        <p className="py-4 text-center text-ink-muted">No items</p>
      ) : (
        // The rows' columns follow the section's width, not the screen's.
        <div className="@container">
          {groups.map((group) => (
            <div key={group.label}>
              <h4 className={GROUP_LABEL}>{group.label}</h4>
              <ul>
                {group.entries.map(({ item, index, linked: link }) => (
                  <ItemRow key={index} item={item} index={index} linked={link} campaignId={campaignId} live={live} onRollAttack={onRollAttack}
                    attack={(attacks ?? []).find((a) => a.name.trim().toLowerCase() === item.name.trim().toLowerCase())} />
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
const LinkedInventory: React.FC<InventoryListProps & { rows: InventoryItem[] }> = (props) => {
  const { linked } = useLinkedItems(props.campaignId ?? null, props.rows);
  return <InventoryBody {...props} linked={linked} />;
};

export const InventoryList: React.FC<InventoryListProps> = (props) => {
  const rows = props.inventory ?? [];
  return useLibraryReadable(props.campaignId ?? null) && rows.some((row) => row.libraryItemId || row.libraryAppliedId)
    ? <LinkedInventory {...props} rows={rows} />
    : <InventoryBody {...props} rows={rows} linked={rows.map(() => null)} />;
};
