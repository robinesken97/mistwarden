/**
 * InventoryList Component
 *
 * The sheet's Inventory section: the Sort field (Type, Name, Weight, Recent;
 * utils/inventorySort.ts), attunement and weight against what the character
 * can carry, the five coins, then the items, Equipped first and the rest
 * grouped by the sort, drawn as the Library draws its rows (symbol, bold name,
 * grey line below). An item linked to the Item Library takes its symbol and
 * line from there; one typed by hand shows its notes. Each row opens below
 * itself: value, notes, and what the library says of it.
 */

import React, { useContext, useId, useState } from 'react';
import type { FifthEditionInventoryItem as InventoryItem, FifthEditionCurrency as Currency, FifthEditionAttack as Attack } from '@/types/game-systems';
import { ATTUNEMENT_MAX, chargesLine, chargeSpendChoice, chargesHint, equipConflicts, equipSlotUse, equipSlotWarnings, rowWeapon, takeOffQuestion } from '@/utils/sheetMechanics';
import { libraryWeaponStats, rowWeaponStats, srdWeaponByName } from '@/utils/rules/effects/attacks';
import { readFeatureUses, type FeatureUses } from '@/utils/featureEntries';
import { UsePips } from './FeatureUses';
import { attackPurpose } from '@/utils/rollPurposes';
import { AlertTriangle, Minus, Plus } from 'lucide-react';
import type { ItemSummary } from '@/types/items';
import { carryingCapacity } from '@/utils/rules/fifthEdition';
import { equipProficiency } from '@/utils/equipProficiency';
import { canEquip, inventoryParts, libraryChanged, noSemicolons } from '@/utils/libraryRows';
import { itemDisplayName, itemKindWord, itemSymbol } from '@/utils/libraryRowContent';
import { effectiveSort, entryKind, groupInventory, INVENTORY_SORTS, useInventorySort, type InventorySort } from '@/utils/inventorySort';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { cn } from '@/utils/cn';
import { StaticLibraryRow, metaNodes, type RowSlot } from '@/components/campaign/LibraryRow';
import Tooltip from '@/components/ui/Tooltip';
import { Block, Hint } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import Button from '@/components/ui/Button';
import QuantitySelect from '@/components/ui/QuantitySelect';
import { Select } from '@/components/ui/Select';
import { OnOff, RowLabel } from '@/components/ui/SettingsBlocks';
import ChargeSpend, { SpendAsk } from './ChargeSpend';
import AutomationHint from '@/components/ui/AutomationHint';
import { PlaceItemArea } from './PlaceSpellArea';
import { makesArea } from '@/utils/itemAreas';
import { SpellAreaCampaign } from '@/utils/spells';
import { ItemDetails, LibraryChangedNotice, useLibraryReadable, useLinkedItems } from './LibraryLink';
import { SHEET_CHIP, SHEET_FIELD, CAP } from '../sheetStyle';
import { wholeNumber } from './LivePanels';
import type { SheetLive } from '../sheetLive';

interface InventoryListProps {
  inventory?: InventoryItem[];
  currency?: Currency;
  /** The character's Strength score, which sets what they can carry. */
  strengthScore?: number;
  /** The carried weight and what the character can carry; off (a campaign that does not track encumbrance), neither is shown. */
  showWeight?: boolean;
  /** The character's campaign, whose Item Library a linked row reads; null for none. */
  campaignId?: string | null;
  /** The sheet's attacks: an equipped item named as one gets an Attack button, which rolls its to-hit. */
  attacks?: Attack[];
  /** The sheet's Armor and Weapons proficiencies, as free text: what an equipped item is checked against. */
  proficiencies?: { armor: string; weapons: string };
  onRollAttack?: (expression: string, purpose: string) => void;
  /** The sheet's id: the Sort field's choice is kept for it, per device. Absent, the choice lasts as long as the page. */
  characterId?: string | null;
  /** The owner's and the GM's taps: Equip, Attune, Drink and the coins. Absent, the list is read-only. */
  live?: SheetLive;
  /** Sizes larger the features count the character as for carrying (Powerful Build: 1), each doubling the capacity. */
  carrySizesLarger?: number;
  /** How many items the character may attune to, with its features counted; absent, ATTUNEMENT_MAX. */
  attunementMax?: number;
}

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
      className="mb-1.5 flex flex-wrap items-center gap-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3 py-3"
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
              <span aria-hidden="true" className={cn('grid size-6 place-items-center rounded-full text-[10px] font-bold text-[#1c1c20] shadow-[inset_0_-2px_0_rgb(0_0_0/0.25)]', disc)}>{label}</span>
              <b className="text-[17px] leading-none text-ink tabular-nums">{currency[key] ?? 0}</b>
              <span className="text-[0.75rem] leading-[1.15] text-ink-secondary">{name}</span>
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

/** An item's charges by hand, one at a time as the slot gems are: spend one, or get one back (a mistaken Use undone). Each tap is saved. In the open row's text column, no frame of its own (p12). */
const ChargesEditor: React.FC<{ name: string; index: number; uses: { max: number; used: number; recharge: FeatureUses['recharge'] }; live: SheetLive; onClose: () => void }> = ({ name, index, uses, live, onClose }) => (
  <div role="group" aria-label={`Change charges of ${name}`} data-charges-editor className="flex flex-wrap items-center gap-2"
    onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
    {/* The same pips and tag as a feature's uses; a tap spends it or gives it back, each saved. */}
    <UsePips name={name} uses={uses} noun="charge" onSet={(used) => live.setCharges(index, name, used)} />
    <Button variant="soft" className="ml-auto" onClick={onClose}>Done</Button>
  </div>
);

/** What a row's one action says: a potion is drunk, anything else consumable is used. */
const DRINKABLE = /\b(potion|elixir)\b/i;

/** The two trailing slots (mock itemvar 18): the quantity select, 64 px, and the Equipped switch, 44 px. */
const QUANTITY_SLOT = 64;
const SWITCH_SLOT = 44;

/**
 * One item, a library row (StaticLibraryRow slots, mock itemvar 18): symbol | the name over one meta line of key values (inventoryParts)
 * | the quantity, its own small select | the Equipped switch, empty for what is not worn or wielded. The slots are the same at every
 * width, so each kind lines up in its own column. A tap on the row opens it: details and the row's other actions (Use, Drink, Attack,
 * Attune, charges by hand), in the text column, 12 px apart.
 */
const ItemRow: React.FC<{
  item: InventoryItem; index: number; linked: ItemSummary | null; campaignId?: string | null; attack?: Attack; proficiencies?: InventoryListProps['proficiencies'];
  onRollAttack?: InventoryListProps['onRollAttack']; live?: SheetLive; showWeight: boolean;
  /** The kind word of the group the row is under ("Potion"): its sub-header says it, so the grey line leaves it out. */
  dropKind?: string;
  /** What equipping it would take off (Equipment slots); null when it fits. */
  conflict: ReturnType<typeof equipConflicts>;
  /** Past the slots ("Two armors equipped"): said in the warning badge's tooltip, never refused. */
  slotWarning?: string;
}> = ({ item, index, linked, campaignId, attack, proficiencies, onRollAttack, live, showWeight, dropKind, conflict, slotWarning }) => {
  const [open, setOpen] = useState(false);
  const areaCampaign = useContext(SpellAreaCampaign);
  // Suggest asks in the row before equipping what takes something off.
  const [asking, setAsking] = useState(false);
  const [editingCharges, setEditingCharges] = useState(false);
  // Suggest asks before one-tap Use takes a charge off, as the Spend charges die does (ChargeSpend).
  const [askingUse, setAskingUse] = useState(false);
  const panelId = useId();
  const handsHintId = useId();
  // A variant links to its plain base ("+1 Chain Mail" to Chain Mail): the row's own rarity rings it.
  const symbol = itemSymbol(linked?.kind ?? '', item.rarity ?? linked?.rarity ?? null);
  const charges = readFeatureUses(item.charges);
  const chargeCount = chargesLine(item);
  const quantity = item.quantity ?? 1;
  // Equipped without proficiency: said, never refused.
  const proficiency = proficiencies && item.equipped ? equipProficiency(item, linked, proficiencies) : null;
  const unproficient = proficiency && !proficiency.proficient ? proficiency : null;
  // The meta line's facts (itemMeta's schema); not proficient is the warning badge on the symbol, not a part.
  const parts = metaNodes(inventoryParts(item, linked).filter((part) => part.text !== dropKind));
  const details = [
    // Weight only where the campaign tracks encumbrance (mock itemvar 23).
    showWeight && item.weight != null ? `${pounds(item.weight * quantity)} lb` : null,
    charges && item.charges && charges.recharge !== 'none'
      ? `Regains ${item.charges.rechargeRoll ? `${item.charges.rechargeRoll} charges` : 'all its charges'} at ${charges.recharge === 'dawn' ? 'dawn' : `a ${charges.recharge} rest`}`
      : null,
    item.value != null ? `Value ${item.value} gp` : null,
    item.requiresAttunement && !item.attuned ? 'Requires attunement' : null,
    // A hand-typed row's notes (its meta line holds only the facts read from them); a linked row's text is read from the library below.
    !linked && item.notes?.trim() ? noSemicolons(item.notes.trim()) : null,
    linked && item.notes ? item.notes : null,
  ].filter((part): part is string => !!part);
  const changed = !!linked && libraryChanged(item, linked);
  const equippable = !!live && canEquip(item, linked, !!attack);
  const consumable = !!live && quantity >= 1 && (!!item.consumable || DRINKABLE.test(item.name) || linked?.kind === 'potion' || linked?.kind === 'scroll' || /\bscroll\b/i.test(item.name));
  const drinks = consumable && (DRINKABLE.test(item.name) || linked?.kind === 'potion');
  const uses = !!live && !!charges;
  // A roll that grows with each charge past the first (Wand of Magic Missiles): Spend charges and its die take the place of Use (p10).
  const scales = uses && !!item.useRoll && !!item.useRollPerCharge;
  const attunes = !!live && (!!item.requiresAttunement || !!item.attuned);
  const attacks = !!onRollAttack && !!attack && !!item.equipped;
  const actions = uses || consumable || attacks;
  // Every weapon is held in one hand or both (Mistwarden, 2026-12-14): the switch is prefilled from its two-handed property (equipSlotUse).
  const weapon = live?.setItemHands ? rowWeapon(item) : null;
  const bothHands = !!weapon && equipSlotUse(item).hands === 2;
  const versatileDice = weapon?.versatile ? ((linked && libraryWeaponStats(linked)) || rowWeaponStats(item) || srdWeaponByName(item.name))?.versatile : undefined;
  // An item that makes an area opens for its Place area (utils/itemAreas.ts), shown where the campaign page has a map.
  const opens = details.length > 0 || !!linked || actions || attunes || !!weapon || !!unproficient || changed || (!!areaCampaign && makesArea(item.name));

  const disc = <SymbolDisc {...symbol} className="size-10" />;
  // Every warning the row has (worn without proficiency, past the equipment slots), one line each in the badge's tooltip (Robin 14.12.).
  const warnings = [unproficient && 'Not proficient', slotWarning && item.equipped && slotWarning].filter((w): w is string => !!w);
  // A warning badge on the symbol's corner, the same place in every row, its words in a styled tooltip. In the symbol and not in a
  // trailing slot or a line of its own: the text column is 112 px at 360 px, and a 44 px slot would leave the meta line 56 (Robin 14.12.).
  const warning = warnings.length > 0 && (
    // Placed on the row (the symbol cell is not positioned: the open button's cover spans the row), in the ring's lower right corner,
    // inside its 40 px box, so the row's air is measured from the ring alone (12 above and below by ink). Its tooltip opens under it,
    // never over the row's own name; each warning one sentence.
    <span data-proficiency-badge className="absolute flex top-[calc(50%+var(--row-ring)/2-1.125rem)] left-[calc(var(--row-ring)-1.125rem)] z-1">
      <Tooltip side="bottom" content={warnings.length === 1 && unproficient ? 'Not proficient. Fine if your DM allows it.' : `${warnings.map((w) => `${w}.`).join('\n')}\nFine if your DM allows it.`} tap>
        <span role="img" aria-label={warnings.join(', ')} className="grid size-[1.125rem] place-items-center rounded-full bg-surface text-warning-ink">
          <AlertTriangle aria-hidden="true" className="size-3" strokeWidth={2.25} />
        </span>
      </Tooltip>
    </span>
  );
  const slots: RowSlot[] = [
    {
      width: QUANTITY_SLOT,
      node: live?.setItemQuantity
        ? <QuantitySelect value={quantity} onChange={(n) => live.setItemQuantity!(index, item.name, n)} aria-label={`Quantity of ${item.name}`} />
        : <span data-item-qty className="pr-3 text-base text-ink-secondary lining-nums tabular-nums"><span className={CAP}>{quantity}</span></span>,
    },
    {
      width: SWITCH_SLOT,
      node: equippable && (
        <OnOff label={`${item.name}: equipped${unproficient ? ', not proficient' : ''}`} checked={!!item.equipped} onChange={() => {
          if (!item.equipped && conflict && live!.equipSlots === 'suggest' && live!.equipTakingOff) setAsking(true);
          else { setAsking(false); live!.toggleItemStatus(index, item.name, 'equip'); }
        }}
          />
      ),
    },
  ];

  return (
    <StaticLibraryRow
      data-item-row
      // The open button covers the row (its ::after); the slots' controls sit above it.
      className="[&>.library-row-static]:relative [&_.library-row-cell]:relative [&>.library-row-static]:hover:bg-ink/[.03]"
      symbol={<>{opens ? (
        <button type="button" aria-expanded={open} aria-controls={panelId} aria-label={`Details of ${item.name}`} onClick={() => setOpen(!open)}
          className="block size-10 rounded-full after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)">{disc}</button>
      ) : disc}{warning}</>}
      name={itemDisplayName(item.name)}
      parts={parts}
      slots={slots}
    >
      {asking && conflict && !item.equipped && (
        <div role="group" aria-label={`Equip ${item.name}`} data-equip-confirm className="flex flex-wrap items-center gap-2 pb-2.5 pl-13">
          <p className="mr-auto text-sm text-ink">{takeOffQuestion(conflict)}</p>
          <Button variant="soft" onClick={() => { setAsking(false); live!.equipTakingOff!(index, item.name); }}>Take off</Button>
          <Button variant="soft" onClick={() => setAsking(false)}>Cancel</Button>
        </div>
      )}
      {open && (
        // In the text column: the 40 px symbol and its 12 px gap.
        <Block id={panelId} className="pb-2.5 pl-13">
          {unproficient && (
            <div data-proficiency-warning className="text-sm text-warning-ink">
              <p className="font-semibold">Not proficient. Fine if your DM allows it.</p>
              <p className="text-ink-secondary">{unproficient.effect}</p>
            </div>
          )}
          {details.map((part) => <Hint key={part}>{part}</Hint>)}
          {scales && <ChargeSpend item={item} index={index} charges={charges!} live={live!} />}
          {askingUse && uses && !scales && <SpendAsk count={1} onBack={() => setAskingUse(false)} onAnswer={(spend) => { setAskingUse(false); live!.useItem(index, item.name, 1, spend); }} />}
          {actions && !askingUse && (
            // Style B soft buttons in one row of equal columns, as the Item Library's open row.
            <div className="grid auto-cols-fr grid-flow-col gap-2">
              {uses && !scales && (
                <Button variant="soft" className="px-0!" disabled={!charges || charges.used >= charges.max} aria-label={`Use ${item.name}${item.useRoll ? `, rolls ${item.useRoll}` : ''}, ${charges ? charges.max - charges.used : 0} charges left`}
                  onClick={() => {
                    // The ammunition and charges rule, as the Spend charges die follows it: auto spends, suggest asks, by hand only rolls.
                    const choice = chargeSpendChoice(live!.ammoCharges ?? 'auto');
                    if (choice === 'ask') setAskingUse(true);
                    else live!.useItem(index, item.name, 1, choice === 'spend');
                  }}>Use</Button>
              )}
              {uses && <Button variant="soft" className="px-0!" aria-expanded={editingCharges} aria-label={`Change charges of ${item.name}, ${chargeCount}`} onClick={() => setEditingCharges(!editingCharges)}>Charges</Button>}
              {consumable && (
                <Button variant="soft" className="px-0!" aria-label={`${drinks ? 'Drink' : 'Use'} ${item.name}`}
                  onClick={() => (drinks ? live!.drinkItem(index, item.name) : (live!.useUpItem ?? live!.drinkItem)(index, item.name))}>{drinks ? 'Drink' : 'Use'}</Button>
              )}
              {attacks && (
                <Button variant="soft" className="px-0!" aria-label={`Attack with ${item.name}`}
                  onClick={() => onRollAttack!(`1d20${attack!.attackBonus >= 0 ? '+' : ''}${attack!.attackBonus}`, attackPurpose(attack!.name))}>Attack</Button>
              )}
            </div>
          )}
          {uses && !scales && <AutomationHint ruleKey="ammoCharges">{chargesHint(live!.ammoCharges ?? 'auto')}</AutomationHint>}
          <PlaceItemArea name={item.name} symbol={symbol} />
          {live && charges && editingCharges && <ChargesEditor name={item.name} index={index} uses={charges} live={live} onClose={() => setEditingCharges(false)} />}
          {attunes && (
            <div className="flex min-h-11 items-center justify-between gap-3">
              <span className="text-base text-ink">Attuned</span>
              <OnOff label={`${item.name}: attuned`} checked={!!item.attuned} onChange={() => live!.toggleItemStatus(index, item.name, 'attune')} />
            </div>
          )}
          {weapon && (
            <div data-hands-row className="flex min-h-11 items-center justify-between gap-3">
              <RowLabel label={<span className="text-base text-ink">Two-handed</span>} hintId={handsHintId}
                hint={versatileDice ? `Versatile: both hands roll ${versatileDice}` : 'Takes both hands'} />
              <OnOff label={`${item.name}: two-handed`} describedBy={handsHintId} checked={bothHands} onChange={(on) => live!.setItemHands!(index, item.name, on ? 2 : 1)} />
            </div>
          )}
          {changed && <LibraryChangedNotice name={item.name} />}
          {linked && <ItemDetails campaignId={campaignId ?? null} item={linked} />}
        </Block>
      )}
    </StaticLibraryRow>
  );
};

/** A short hairline between two parts of a line, as the library rows' meta line draws them. */
const Hairline = () => <span aria-hidden="true" className="mx-2 inline-block h-3.5 w-px bg-ink/18 align-[-2px]" />;

const SORT_LABELS: Record<InventorySort, string> = { type: 'Type', name: 'Name', weight: 'Weight', recent: 'Recent' };

const InventoryBody: React.FC<InventoryListProps & { rows: InventoryItem[]; linked: (ItemSummary | null)[] }> = ({ rows, linked, currency, strengthScore, showWeight = true, campaignId, characterId, attacks, proficiencies, onRollAttack, live, carrySizesLarger = 0, attunementMax = ATTUNEMENT_MAX }) => {
  // The schema lets an item go without either: one with no weight weighs
  // nothing, and one with no quantity is one item.
  const totalWeight = rows.reduce((sum, item) => sum + (item.weight ?? 0) * (item.quantity ?? 1), 0);
  const attuned = rows.filter((item) => item.attuned).length;
  const capacity = showWeight && strengthScore != null ? carryingCapacity(strengthScore, carrySizesLarger) : null;
  const [kept, setSort] = useInventorySort(characterId);
  const sort = effectiveSort(kept, showWeight);
  const shown = rows.map((item, index) => ({ item, index, linked: linked[index] }));
  const slotWarnings = equipSlotWarnings(rows);
  const groups = groupInventory(shown, sort, showWeight);

  return (
    <section>
      {/* The card title in the heading face, as Features & Traits (mock itemvar 18), the Sort field at its right (mock invsort); the attunement and the carry line one line below, whatever the width. */}
      {/* 12 of air above the hairline; the sub-header's own 10 under it plus this 1 px (not rem, so it holds at 1920 px) read as 12 as well. */}
      <header className="mb-px border-b border-(--sheet-accent)/45 pb-3">
        <div className="flex h-11 items-baseline justify-between gap-x-3">
          <h3 className="font-heading text-xl leading-6 font-bold text-(--sheet-accent) lining-nums">Inventory</h3>
          <Select value={sort} onChange={(e) => setSort(e.target.value as InventorySort)} aria-label="Sort inventory" data-inventory-sort
            display={<><span className="text-ink-muted">Sort:</span> {SORT_LABELS[sort]}</>} note="Equipped always stays first"
            className="min-h-11! w-auto gap-1.5 py-0! pr-1! pl-3! text-base">
            {INVENTORY_SORTS.filter((option) => option !== 'weight' || showWeight).map((option) => <option key={option} value={option}>{SORT_LABELS[option]}</option>)}
          </Select>
        </div>
        <p className="-mt-1.5 flex h-[0.5625rem] items-center text-[13px] leading-[18px] text-ink-secondary lining-nums" title={capacity ? `Push, drag or lift ${capacity.pushDragLift} lb` : undefined}>
          <span className={cn(CAP, attuned > attunementMax && 'font-semibold text-warning-ink')}>{attuned} / {attunementMax} attuned</span>
          {showWeight && <><Hairline /><span className={CAP}>{pounds(totalWeight)}{capacity ? ` / ${capacity.carry}` : ''} lb</span></>}
        </p>
      </header>
      {/* Past the limit is the table's call (Mistwarden, 2026-12-12): said, never refused. */}
      {attuned > attunementMax && <p data-attunement-hint className="mt-2 mb-2 text-[13px] text-warning-ink">Fine if your DM allows it</p>}
      {live?.equipNote && <Hint className="mt-3 mb-1">{live.equipNote}</Hint>}
      {currency && <div className="mt-3"><Coins currency={currency} live={live} /></div>}
      {groups.length === 0 ? (
        <p className="py-4 text-center text-ink-muted">No items</p>
      ) : (
        // The rows' columns follow the section's width, not the screen's.
        <div className="@container">
          {/* The row groups of every list (ui/Row RowGroup, ROWS): a hairline with 16 px of ink on both sides, the sub-header and its count, 12 px to the first row. */}
          {groups.map((group, g) => (
            <RowGroup key={group.label} as="div" headAs="h4" data-inventory-group={group.label} title={group.label} count={group.entries.length} className={cn(g === 0 && 'mt-2.5')}>
              <ul>
                {group.entries.map((entry) => {
                  const kind = group.byKind ? entryKind(entry) : undefined;
                  return (
                    <ItemRow key={entry.index} item={entry.item} index={entry.index} linked={entry.linked} campaignId={campaignId} live={live} proficiencies={proficiencies} onRollAttack={onRollAttack} showWeight={showWeight}
                      dropKind={kind ? itemKindWord(kind) : undefined}
                      conflict={live?.equipSlots === 'suggest' ? equipConflicts(rows, entry.index) : null} slotWarning={slotWarnings.get(entry.index)}
                      attack={(attacks ?? []).find((a) => a.name.trim().toLowerCase() === entry.item.name.trim().toLowerCase())} />
                  );
                })}
              </ul>
            </RowGroup>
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
