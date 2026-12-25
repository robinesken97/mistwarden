/**
 * InventoryList Component
 *
 * The sheet's Inventory section: the Sort field (Type, Name, Weight, Recent;
 * utils/inventorySort.ts), attunement and weight against what the character
 * can carry, the five coins, then the items grouped by the sort, drawn as the
 * Library draws its rows (symbol, bold name, grey line below, the value of one
 * last). Items are put on and taken off in the equipment places above
 * (EquipmentPlaces.tsx); here a check on the symbol says an item is in use.
 * An item linked to the Item Library takes its symbol and line from there; one
 * typed by hand shows its notes. Each row opens below itself: value, notes,
 * and what the library says of it.
 */

import React, { Fragment, useContext, useId, useRef, useState } from 'react';
import type { FifthEditionInventoryItem as InventoryItem, FifthEditionCurrency as Currency, FifthEditionAttack as Attack } from '@/types/game-systems';
import { chargesLine, chargeSpendChoice, chargesHint, rowThen, type RowSeen } from '@/utils/sheetMechanics';
import { readFeatureUses, type FeatureUses } from '@/utils/featureEntries';
import { UsePips } from './FeatureUses';
import { attackPurpose } from '@/utils/rollPurposes';
import { ArrowDownWideNarrow, Backpack, Check, Minus, Plus } from 'lucide-react';
import type { ItemSummary } from '@/types/items';
import { carryingCapacity } from '@/utils/rules/fifthEdition';
import { carriedWeight } from '@/utils/rules/tableRules';
import { equipProficiency } from '@/utils/equipProficiency';
import { inventoryParts, libraryChanged, noSemicolons } from '@/utils/libraryRows';
import { carriedSymbol, itemDisplayName, itemKindWord, spellSymbol } from '@/utils/libraryRowContent';
import { effectiveSort, entryKind, groupInventory, INVENTORY_SORTS, useInventorySort, type InventorySort } from '@/utils/inventorySort';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { cn } from '@/utils/cn';
import { StaticLibraryRow, metaNodes, type RowSlot } from '@/components/campaign/LibraryRow';
import { Block, Hint } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import Button from '@/components/ui/Button';
import Price, { UnitCoin, type Coin } from '@/components/ui/Price';
import QuantitySelect from '@/components/ui/QuantitySelect';
import { Select } from '@/components/ui/Select';
import ChargeSpend, { SpendAsk, useFocusBack } from './ChargeSpend';
import { ammoKindOf, chargesOf, itemSpellsOf, scrollSpellOf, type ItemSpell } from '@/utils/rules/itemUse';
import AutomationHint from '@/components/ui/AutomationHint';
import DcPart, { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import { PlaceItemArea } from './PlaceSpellArea';
import { makesArea } from '@/utils/itemAreas';
import { SpellAreaCampaign } from '@/utils/spells';
import { ItemDetails, LibraryChangedNotice, useLibraryReadable, useLinkedItems } from './LibraryLink';
import { SHEET_CHIP, SHEET_FIELD, CAP, OUT_OF_USE } from '../sheetStyle';
import { SheetHead } from './SheetHead';
import { wholeNumber } from './LivePanels';
import type { SheetLive } from '../sheetLive';
import type { WeaponMark } from '@/utils/rules/effects/model';
import { libraryWeaponStats, rowWeaponStats, srdWeaponByName } from '@/utils/rules/effects/attacks';

interface InventoryListProps {
  inventory?: InventoryItem[];
  currency?: Currency;
  /** The character's Strength score, which sets what they can carry. */
  strengthScore?: number;
  /** The carried weight and what the character can carry; off (a campaign that does not track encumbrance), neither is shown. */
  showWeight?: boolean;
  /** The coins count in the weight (the campaign's `coinWeight` rule). */
  coinWeight?: boolean;
  /** The character's campaign, whose Item Library a linked row reads; null for none. */
  campaignId?: string | null;
  /** The sheet's attacks: an equipped item named as one gets an Attack button, which rolls its to-hit. */
  attacks?: Attack[];
  /** The sheet's Armor and Weapons proficiencies, as free text: what an equipped item is checked against. */
  proficiencies?: { armor: string; weapons: string };
  onRollAttack?: (expression: string, purpose: string) => void;
  /** The sheet's id: the Sort field's choice is kept for it, per device. Absent, the choice lasts as long as the page. */
  characterId?: string | null;
  /** The owner's and the GM's taps: quantity, Drink, charges and the coins. Absent, the list is read-only. */
  live?: SheetLive;
  /** Sizes larger the features count the character as for carrying (Powerful Build: 1), each doubling the capacity. */
  carrySizesLarger?: number;
  /** The weapons the sheet's features name (utils/sheetMechanics.ts weaponMarksOf): each a mark in a weapon's open row. */
  weaponMarks?: readonly WeaponMark[];
  /** A form is on: the rows of what is worn, held or attuned rest in the muted ink, as under Equipment. Loose items stay bright. */
  restsWhileWorn?: boolean;
  /** No longer read here: the attunement count and its limit are the equipment block's. Kept so a caller that passes it still compiles. */
  attunementMax?: number;
}

const COINS: Array<{ key: Coin; name: string; tile?: string }> = [
  { key: 'pp', name: 'platinum' },
  { key: 'gp', name: 'gold', tile: 'border-coin-gp/55' },
  { key: 'ep', name: 'electrum' },
  { key: 'sp', name: 'silver' },
  { key: 'cp', name: 'copper' },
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
      <div className="grid grid-cols-5 gap-2">
        {COINS.map(({ key, name, tile }) => {
          const inside = (
            <>
              <span aria-hidden="true"><UnitCoin coin={key} size={24} /></span>
              <b className="text-[17px] leading-none text-ink tabular-nums">{currency[key] ?? 0}</b>
              <span className="text-[0.75rem] leading-[1.15] text-ink-secondary">{name}</span>
            </>
          );
          const box = cn('flex h-18 min-w-0 flex-col items-center justify-center gap-[3px] rounded-xl border border-hairline bg-ink/5 px-1 py-1.5', tile);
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

export const MARK_NAMES: Record<WeaponMark, string> = { pactWeapon: 'Pact weapon', sacredWeapon: 'Sacred Weapon' };
/** Whether a row can be the weapon a feature names: a weapon, and for the pact weapon a melee one (SRD 5.1, Pact of the Blade). */
export function canCarryMark(item: InventoryItem, linked: ItemSummary | null, mark: WeaponMark): boolean {
  const stats = (linked ? libraryWeaponStats(linked) : undefined) ?? rowWeaponStats(item) ?? srdWeaponByName(item.name);
  return !!stats && (mark !== 'pactWeapon' || !stats.ranged);
}

/** What a row's one action says: a potion is drunk, anything else consumable is used. */
const DRINKABLE = /\b(potion|elixir)\b/i;

/** The Cast button's slot in an item's spell row, as the Use slot of the standard actions. */
const CAST_SLOT = 80;

/**
 * One item, a library row (StaticLibraryRow slots): symbol, with a check while the item is in use | the name over one meta line of key
 * values (inventoryParts), one item's value last | the quantity, its own small select. A tap on the row opens it: details and the row's
 * actions (Use, Drink, Attack, charges by hand), in the text column, 12 px apart.
 */
const ItemRow: React.FC<{
  item: InventoryItem; index: number; linked: ItemSummary | null; campaignId?: string | null; attack?: Attack; proficiencies?: InventoryListProps['proficiencies'];
  onRollAttack?: InventoryListProps['onRollAttack']; live?: SheetLive; showWeight: boolean;
  /** The kind word of the group the row is under ("Potion"): its sub-header says it, so the grey line leaves it out. */
  dropKind?: string;
  /** The marks this row's weapon may carry. */
  marks?: readonly WeaponMark[];
  /** The row rests (what is worn or held while a form is on). */
  rests?: boolean;
}> = ({ item, index, linked, campaignId, attack, proficiencies, onRollAttack, live, showWeight, dropKind, marks = [], rests }) => {
  const [open, setOpen] = useState(false);
  const areaCampaign = useContext(SpellAreaCampaign);
  const [editingCharges, setEditingCharges] = useState(false);
  // Suggest asks before one-tap Use takes a charge off, as the Spend charges die does (ChargeSpend).
  const [askingUse, setAskingUse] = useState(false);
  // The row as it stood when its quantity's select, and when that question, opened.
  const opened = useRef<RowSeen | undefined>(undefined);
  const asked = useRef<RowSeen | undefined>(undefined);
  // The spell an item's Cast asks about under Suggest.
  const [asking, setAsking] = useState<ItemSpell | null>(null);
  const panelId = useId();
  useFocusBack(askingUse, () => document.getElementById(panelId)?.querySelector<HTMLElement>('button[aria-label^="Use "]'));
  useFocusBack(!!asking, () => document.getElementById(panelId)?.querySelector<HTMLElement>('button[aria-label^="Cast "]'));
  const symbol = carriedSymbol(item, linked);
  const charges = readFeatureUses(item.charges);
  const chargeCount = chargesLine(item);
  const quantity = item.quantity ?? 1;
  // Equipped without proficiency: said, never refused.
  const proficiency = proficiencies && item.equipped ? equipProficiency(item, linked, proficiencies) : null;
  const unproficient = proficiency && !proficiency.proficient ? proficiency : null;
  // The meta line's facts (itemMeta's schema), then what one of it is worth; the exact number is in the open row.
  const parts = [
    ...metaNodes(inventoryParts(item, linked).filter((part) => part.text !== dropKind)),
    ...(item.value ? [<Price key="value" costCp={Math.round(item.value * 100)} small className="flex! [&>i]:-my-1" />] : []),
  ];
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
  // A Spell Scroll of a campaign is read by the server (class list, ability check), never just used up; ammunition is spent and searched for.
  const items = live?.items;
  const table = items?.table;
  const scroll = !!live && quantity >= 1 && !!scrollSpellOf(item);
  const spent = item.ammoSpent ?? 0;
  const ammo = !!items && (!!ammoKindOf(item) || spent > 0);
  const consumable = !!live && !ammo && !(scroll && campaignId) && quantity >= 1 && (!!item.consumable || DRINKABLE.test(item.name) || linked?.kind === 'potion' || (!charges && (linked?.kind === 'scroll' || /\bscroll\b/i.test(item.name))));
  const drinks = consumable && (DRINKABLE.test(item.name) || linked?.kind === 'potion');
  const uses = !!live && !!charges;
  // A roll that grows with each charge past the first (Wand of Magic Missiles): Spend charges and its die take the place of Use (p10).
  const scales = uses && !!item.useRoll && !!item.useRollPerCharge;
  const attacks = !!onRollAttack && !!attack && !!item.equipped;
  const marking = !!live?.markWeapon && marks.length > 0;
  const actions = uses || consumable || attacks || ammo || (scroll && !!table) || marking;
  // The spells a wand or staff casts, at a table. What grows with charges is cast by its own die (scales).
  const itemSpells = live ? itemSpellsOf(item) : undefined;
  const spells = table ? itemSpells?.spells.filter((spell) => !(scales && spell.perCharge)) ?? [] : [];
  // Use only spends charges where the item rolls nothing: beside Cast rows (which spend them) it is left out, Charges stays for by hand.
  const plainUse = uses && !scales && !(spells.length && !item.useRoll);
  const chargesLeft = chargesOf(item);
  const left = chargesLeft ? chargesLeft.max - chargesLeft.used : 0;
  const chargeChoice = chargeSpendChoice(live?.ammoCharges ?? 'auto');
  // An item that makes an area opens for its Place area (utils/itemAreas.ts), shown where the campaign page has a map.
  const opens = details.length > 0 || !!linked || actions || scroll || spells.length > 0 || !!unproficient || changed || (!!areaCampaign && makesArea(item.name));

  // The check's place is the ring: the open button itself is not positioned, its ::after spans the row.
  const disc = (
    <span className="relative block size-10" {...(!opens && item.equipped ? { role: 'img', 'aria-label': 'In use' } : {})}>
      <SymbolDisc {...symbol} className="size-10" />
      {item.equipped && <span data-in-use="" className="absolute top-0 right-0 grid size-4 place-items-center rounded-full bg-accent text-accent-text ring-2 ring-canvas"><Check className="size-3" strokeWidth={3} aria-hidden="true" /></span>}
    </span>
  );
  // 40 px for one or two figures, 52 from three on; 64 while it is typed (index.css .slot-quantity).
  const slots: RowSlot[] = [{
    width: quantity < 100 ? 40 : 52,
    node: live?.setItemQuantity
      ? <span className="slot-quantity"><QuantitySelect value={quantity} onOpen={() => { opened.current = live.rowSeen?.(index); }} aria-label={`Quantity of ${item.name}`}
          onChange={(n) => {
            const seen = opened.current;
            // A second number typed goes by the row the first one left.
            opened.current = undefined;
            if (seen && seen.row !== item) live.setItemQuantity!(index, seen.row.name, n, seen);
            else live.setItemQuantity!(index, item.name, n);
          }} /></span>
      : <span data-item-qty className="text-base text-ink-secondary lining-nums tabular-nums"><span className={CAP}>{quantity}</span></span>,
  }];

  return (
    <StaticLibraryRow
      data-item-row
      // The open button covers the row (its ::after); the slots' controls sit above it.
      className={cn('[&>.library-row-static]:relative [&_.library-row-cell]:relative [&>.library-row-static]:hover:bg-ink/[.03]', rests && OUT_OF_USE)}
      symbol={opens ? (
        <button type="button" aria-expanded={open} aria-controls={panelId} aria-label={`Details of ${item.name}${item.equipped ? ', in use' : ''}`} onClick={() => setOpen(!open)}
          className="block size-10 rounded-full after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)">{disc}</button>
      ) : disc}
      name={itemDisplayName(item.name)}
      parts={parts}
      slots={slots}
    >
      {open && (
        // In the text column: the 40 px symbol and its 12 px gap. A list of spell rows that ends the block brings its own air to the item's hairline.
        <Block id={panelId} className="pb-2.5 pl-13 has-[>ul:last-child]:pb-0">
          {unproficient && (
            <div data-proficiency-warning className="text-sm text-warning-ink">
              <p className="font-semibold">Not proficient. Fine if your DM allows it.</p>
              <p className="text-ink-secondary">{unproficient.effect}</p>
            </div>
          )}
          {details.map((part) => <Hint key={part}>{part}</Hint>)}
          {scales && !spells.length && itemSpells?.saveDc !== undefined && (
            // The spell and the DC with their symbols; 24 px of ink to "Spend charges" below, the next block.
            <Hint className="mb-3">
              {itemSpells.spells.map((spell) => <Fragment key={spell.name}><span className="whitespace-nowrap"><CastSymbol name={spell.name} className={cn('mr-1 inline-block size-4', ICON_ON_CAPS_16)} />{spell.name}</span>, </Fragment>)}
              save <DcPart save said dc={itemSpells.saveDc} />.
            </Hint>
          )}
          {scales && <ChargeSpend item={item} index={index} charges={charges!} live={live!} />}
          {askingUse && uses && !scales && <SpendAsk count={1} onBack={() => setAskingUse(false)} onAnswer={(spend) => { setAskingUse(false); live!.useItem(index, asked.current?.row.name ?? item.name, 1, spend, ...rowThen(asked.current, item)); }} />}
          {actions && !askingUse && !asking && (
            // Style B soft buttons in one row of equal columns, as the Item Library's open row.
            <div className="grid auto-cols-fr grid-flow-col gap-2">
              {plainUse && (
                <Button variant="soft" className="px-0!" disabled={!charges || charges.used >= charges.max} aria-label={`Use ${item.name}${item.useRoll ? `, rolls ${item.useRoll}` : ''}, ${charges ? charges.max - charges.used : 0} charges left`}
                  onClick={() => {
                    // The ammunition and charges rule, as the Spend charges die follows it: auto spends, suggest asks, by hand only rolls.
                    const choice = chargeSpendChoice(live!.ammoCharges ?? 'auto');
                    if (choice === 'ask') { asked.current = live!.rowSeen?.(index); setAskingUse(true); }
                    else live!.useItem(index, item.name, 1, choice === 'spend');
                  }}>Use</Button>
              )}
              {uses && <Button variant="soft" className="px-0!" aria-expanded={editingCharges} aria-label={`Change charges of ${item.name}, ${chargeCount}`} onClick={() => setEditingCharges(!editingCharges)}>Charges</Button>}
              {consumable && (
                <Button variant="soft" className="px-0!" aria-label={`${drinks ? 'Drink' : 'Use'} ${item.name}`}
                  onClick={() => (drinks ? live!.drinkItem(index, item.name) : (live!.useUpItem ?? live!.drinkItem)(index, item.name))}>{drinks ? 'Drink' : 'Use'}</Button>
              )}
              {scroll && table && <Button variant="soft" className="px-0!" loading={items!.busy === `read ${index}`} disabled={!!items!.busy} aria-label={`Read ${item.name}`} onClick={() => table.read(index, item.name)}>Read</Button>}
              {ammo && <Button variant="soft" className="px-0!" disabled={quantity < 1} aria-label={`Spend one of ${item.name}`} onClick={() => items!.fire(index, item.name)}>Spend</Button>}
              {ammo && table && <Button variant="soft" className="px-0!" loading={items!.busy === 'recover' && !!spent} disabled={!spent || !!table.noSearch || !!items!.busy} aria-label={`Recover ${item.name}`} onClick={() => table.recover()}>Recover</Button>}
              {attacks && (
                <Button variant="soft" className="px-0!" aria-label={`Attack with ${item.name}`}
                  onClick={() => onRollAttack!(`1d20${attack!.attackBonus >= 0 ? '+' : ''}${attack!.attackBonus}`, attackPurpose(attack!.name))}>Attack</Button>
              )}
              {marking && marks.map((mark) => (
                <Button key={mark} variant={item[mark] ? 'primary' : 'soft'} className="px-0!" aria-pressed={!!item[mark]} aria-label={`${MARK_NAMES[mark]}: ${item.name}`}
                  onClick={() => live!.markWeapon!(index, item.name, mark, !item[mark])}>{MARK_NAMES[mark]}</Button>
              ))}
            </div>
          )}
          {uses && !scales && <AutomationHint ruleKey="ammoCharges">{chargesHint(live!.ammoCharges ?? 'auto')}</AutomationHint>}
          {scroll && <Hint>{table ? "A spell above the highest slot takes an ability check, and a failed one loses the scroll." : campaignId ? 'Read it at the table.' : 'Whether you can read it is up to the table.'}</Hint>}
          {ammo && spent > 0 && <Hint>{`${spent} spent, ${Math.floor(spent / 2)} to recover.`}{table?.noSearch ? ` ${table.noSearch}` : ''}</Hint>}
          {ammo && !spent && table && <Hint>Nothing spent to recover yet.</Hint>}
          {asking && (
            <SpendAsk count={asking.charges} without="Just cast" onBack={() => setAsking(null)}
              onAnswer={(spend) => { setAsking(null); table!.cast(index, item.name, asking.name, spend); }} />
          )}
          {!asking && spells.length > 0 && (
            <ul aria-label={`Spells of ${item.name}`} className="border-t border-hairline">
              {spells.map((spell) => (
                <StaticLibraryRow
                  key={spell.name}
                  symbol={<SymbolDisc {...spellSymbol({ name: spell.name })} className="size-10" />}
                  name={spell.name}
                  parts={[spell.level ? `Level ${spell.level}` : 'Cantrip', `${left < spell.charges ? 'Needs ' : ''}${spell.charges} charge${spell.charges === 1 ? '' : 's'}`]}
                  slots={[{
                    width: CAST_SLOT,
                    node: <Button variant="soft" className="w-full px-0!" loading={items!.busy === `cast ${index} ${spell.name}`} disabled={left < spell.charges || !!items!.busy} aria-label={`Cast ${spell.name} from ${item.name}`}
                      onClick={() => (chargeChoice === 'ask' && spell.charges ? setAsking(spell) : table!.cast(index, item.name, spell.name))}>Cast</Button>,
                  }]}
                />
              ))}
            </ul>
          )}
          <PlaceItemArea name={item.name} symbol={symbol} />
          {live && charges && editingCharges && <ChargesEditor name={item.name} index={index} uses={charges} live={live} onClose={() => setEditingCharges(false)} />}
          {changed && <LibraryChangedNotice name={item.name} />}
          {linked && <ItemDetails campaignId={campaignId ?? null} item={linked} />}
        </Block>
      )}
    </StaticLibraryRow>
  );
};

const SORT_LABELS: Record<InventorySort, string> = { type: 'Type', name: 'Name', weight: 'Weight', recent: 'Recent' };

const InventoryBody: React.FC<InventoryListProps & { rows: InventoryItem[]; linked: (ItemSummary | null)[] }> = ({ rows, linked, currency, strengthScore, showWeight = true, campaignId, characterId, attacks, proficiencies, onRollAttack, live, restsWhileWorn, carrySizesLarger = 0, coinWeight, weaponMarks = [] }) => {
  const totalWeight = carriedWeight(rows, { coinWeight }, currency);
  const capacity = showWeight && strengthScore != null ? carryingCapacity(strengthScore, carrySizesLarger) : null;
  const [kept, setSort] = useInventorySort(characterId);
  const sort = effectiveSort(kept, showWeight);
  const shown = rows.map((item, index) => ({ item, index, linked: linked[index] }));
  const groups = groupInventory(shown, sort, showWeight);

  // Beside the title like a count ("Attuned 2 of 3").
  const weightNote = showWeight ? (
    <span className="whitespace-nowrap lining-nums" title={capacity ? `Push, drag or lift ${capacity.pushDragLift} lb` : undefined}>
      {pounds(totalWeight)}{capacity ? ` / ${capacity.carry}` : ''} lb
    </span>
  ) : undefined;

  return (
    <section data-head-ctx="flat" className="sheet-ends-in-rows">
      {/* The Sort field, a ghost select, at the head's right: its symbol and value, its 44 px hit area over the line (a head never grows with a control). Where a long weight and the value do not fit side by side, the symbol stands alone; the groups and the menu's check say the value. */}
      <div className="@container">
        <SheetHead icon={Backpack} count={weightNote} end={
        <Select value={sort} onChange={(e) => setSort(e.target.value as InventorySort)} aria-label="Sort inventory" data-inventory-sort
          display={<span className="flex items-center gap-2"><ArrowDownWideNarrow className="size-4 text-ink-muted" aria-hidden="true" /><span className={cn(CAP, '@max-[22rem]:sr-only')}>{SORT_LABELS[sort]}</span></span>}
          className="-my-[calc((2.75rem-round(down,1cap,1px))/2)] -mr-3 min-h-11! w-auto shrink-0 gap-1.5 py-0! pr-2! pl-3! text-base">
          {INVENTORY_SORTS.filter((option) => option !== 'weight' || showWeight).map((option) => <option key={option} value={option}>{SORT_LABELS[option]}</option>)}
        </Select>
        }>Inventory</SheetHead>
      </div>
      {currency && <div className="mt-3 flex flex-col gap-3"><Coins currency={currency} live={live} /></div>}
      {groups.length === 0 ? (
        <p className="py-4 text-center text-ink-muted">No items</p>
      ) : (
        // The rows' columns follow the section's width, not the screen's. Every group starts with its group head.
        <div className="@container">
          {/* The row groups of every list (ui/Row RowGroup, ROWS): the group head and its count. */}
          {groups.map((group) => (
            <RowGroup key={group.label} as="div" headAs="h4" data-inventory-group={group.label} title={group.label} count={group.entries.length}>
              <ul>
                {group.entries.map((entry) => {
                  const kind = group.byKind ? entryKind(entry) : undefined;
                  return (
                    <ItemRow key={entry.index} item={entry.item} index={entry.index} linked={entry.linked} campaignId={campaignId} live={live} proficiencies={proficiencies} onRollAttack={onRollAttack} showWeight={showWeight} rests={restsWhileWorn && (!!entry.item.equipped || !!entry.item.attuned)}
                      dropKind={kind ? itemKindWord(kind) : undefined} marks={weaponMarks.filter((mark) => canCarryMark(entry.item, entry.linked, mark))}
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

const LinkedRows: React.FC<{ campaignId: string | null; rows: InventoryItem[]; children: (linked: (ItemSummary | null)[]) => React.ReactNode }> = ({ campaignId, rows, children }) =>
  <>{children(useLinkedItems(campaignId, rows).linked)}</>;

/** `children` with the library item of each row. Reads the links only where there are some, so a sheet without a campaign never asks the server. */
export const WithLinkedItems: typeof LinkedRows = (props) =>
  (useLibraryReadable(props.campaignId) && props.rows.some((row) => row.libraryItemId || row.libraryAppliedId)
    ? <LinkedRows {...props} />
    : <>{props.children(props.rows.map(() => null))}</>);

export const InventoryList: React.FC<InventoryListProps> = (props) => {
  const rows = props.inventory ?? [];
  return <WithLinkedItems campaignId={props.campaignId ?? null} rows={rows}>{(linked) => <InventoryBody {...props} rows={rows} linked={linked} />}</WithLinkedItems>;
};
