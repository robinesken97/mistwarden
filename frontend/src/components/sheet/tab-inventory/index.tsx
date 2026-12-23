// Added for Mistwarden on 2026-12-23.
/**
 * The Inventory tab (5d S3): worn and held, attuned, carried and the purse, as the approved sheet sketches draw them
 * (nacht/skizzen/bogen-offen, "3 inventory"). A row opens to its facts, its place, its actions and its source.
 * What each control does is the old sheet's (InventoryList.tsx, EquipmentPlaces.tsx), through the same `live`.
 * Adding, editing and removing items wait for 5d S6.
 */

import { useContext, useState, type FC, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Coins, FlameKindling, Hand, Heart, Plus, ShieldHalf, Sparkles, Sword, Weight } from 'lucide-react';
import type { FifthEditionInventoryItem as InventoryItem, FifthEditionCurrency } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { pickConflict, type SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { WithLinkedItems } from '@/components/character-sheets/fifth-edition/components/InventoryList';
import { LibraryChangedNotice } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import ChargeSpend, { SpendAsk } from '@/components/character-sheets/fifth-edition/components/ChargeSpend';
import { PlaceItemArea } from '@/components/character-sheets/fifth-edition/components/PlaceSpellArea';
import { UsePips } from '@/components/character-sheets/fifth-edition/components/FeatureUses';
import { wholeNumber } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import { CAP, OUT_OF_USE } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { metaNodes, useLibrarySources } from '@/components/campaign/LibraryRow';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import Markdown from '@/components/common/Markdown';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import AutomationHint from '@/components/ui/AutomationHint';
import { BlockHeader, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import type { MenuItem } from '@/components/ui/menu';
import Price, { UnitCoin, type Coin } from '@/components/ui/Price';
import QuantitySelect from '@/components/ui/QuantitySelect';
import { RowGroup } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import { useLongPress } from '@/hooks/useLongPress';
import { api } from '@/services/api';
import { cn } from '@/utils/cn';
import { equipProficiency } from '@/utils/equipProficiency';
import { readFeatureUses, type FeatureUses } from '@/utils/featureEntries';
import { effectiveSort, groupInventory, INVENTORY_SORTS, useInventorySort, type InventorySort } from '@/utils/inventorySort';
import { libraryChanged, noSemicolons } from '@/utils/libraryRows';
import { carriedSymbol, itemDisplayName, itemSourceTitle, type MetaPart } from '@/utils/libraryRowContent';
import { readProficiencyGroups } from '@/utils/proficiencies';
import { attackPurpose } from '@/utils/rollPurposes';
import { statTerms } from '@/utils/rules/effects';
import { carryingCapacity, equipPlaces, equipSlotWarnings, fifthEditionAttunementMax } from '@/utils/rules/fifthEdition';
import { ammoKindOf, chargesOf, itemSpellsOf, scrollSpellOf, type ItemSpell } from '@/utils/rules/itemUse';
import { chargesHint, chargeSpendChoice } from '@/utils/sheetMechanics';
import { SpellAreaCampaign } from '@/utils/spells';
import SheetRow, { SheetRowButton, type SheetFact } from '../SheetRow';
import type { TabProps } from '../types';
import { chargesLeft, footKinds, groupRows, placeFact, pounds, quantityInRow, rowParts, rowWeight, spotsOf, takeOffCost, weaponOf, type GroupId, type Spot } from './model';
import '@/styles/note-markdown.css';

type Linked = ItemSummary | null | undefined;

const DRINKABLE = /\b(potion|elixir)\b/i;
const DICE = /^\d*d\d+(\s*[+-]\s*\d+)?$/;
const SORT_WORDS: Record<InventorySort, string> = { type: 'type', name: 'name', weight: 'weight', recent: 'recent' };
const COINS: Array<{ key: Coin; name: string }> = [
  { key: 'pp', name: 'platinum' }, { key: 'gp', name: 'gold' }, { key: 'ep', name: 'electrum' }, { key: 'sp', name: 'silver' }, { key: 'cp', name: 'copper' },
];
const key = (name: string) => name.trim().toLowerCase();

/** A healing item's dice carry the sketch's green heart (rules §5 "Dice terms"). */
function partNodes(row: InventoryItem, parts: MetaPart[]): ReactNode[] {
  return metaNodes(parts).map((node, i) => (row.heals && parts[i].text === row.useRoll
    ? <span className="whitespace-nowrap">{node}<Heart role="img" aria-label="Healing" className={cn('ml-1 inline size-4.5 text-success-ink', ICON_ON_CAPS_18)} /></span>
    : node));
}

/** An item's charges as the sketch's dots, the ones left first: pressed, a dot spends it and those after it, or gives it back. */
function ChargeDots({ name, uses, onSet }: { name: string; uses: FeatureUses; onSet: (used: number) => void }) {
  return (
    <span role="group" aria-label={`${name} charges`} className="flex flex-wrap items-center gap-1.5">
      {Array.from({ length: uses.max }, (_, i) => {
        const left = i < uses.max - uses.used;
        return (
          <button key={i} type="button" aria-pressed={!left} aria-label={`${name}: charge ${i + 1} of ${uses.max}`}
            onClick={() => onSet(left ? uses.max - i : uses.max - i - 1)}
            // The finger's target is 44 px high and the dot's share of the row wide: ten columns of 44 px do not fit the panel.
            className={cn('relative block size-2.5 min-h-0! min-w-0! rounded-full after:absolute after:-inset-x-[3px] after:-inset-y-[17px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
              left ? 'bg-brand' : 'shadow-[inset_0_0_0_1.5px_rgb(var(--rgb-ink)/0.3)]')} />
        );
      })}
    </span>
  );
}

/** The library's text of a linked item, under the same query key as the old row's, so both read it once. */
function ItemText({ campaignId, item }: { campaignId: string | null; item: ItemSummary }) {
  const full = useQuery({ queryKey: ['campaign-item', campaignId, item.id, item.updatedAt], queryFn: () => api.getCampaignItem(campaignId, item.id) });
  if (full.isLoading) return <p className="text-ink-muted">Loading description.</p>;
  if (full.data && full.data.description === null) return <p className="text-ink-muted">Description available to the DM.</p>;
  return full.data?.description ? <div className="prose-notes leading-5! text-ink-secondary!"><Markdown>{full.data.description}</Markdown></div> : null;
}

/** Coins in two steps: press a tile, then add or spend an amount of that coin. */
function Purse({ currency, live }: { currency: FifthEditionCurrency; live?: SheetLive }) {
  const [picked, setPicked] = useState<Coin | null>(null);
  const [text, setText] = useState('');
  // All five always, electrum too, so the first one can be entered. Five equal tiles leave a number beside its coin room
  // for two figures at 360 px: from three on, every tile stacks them, so none wraps to a line of its own.
  const stacked = COINS.some((c) => (currency[c.key] ?? 0) >= 100);
  const tile = stacked ? 'h-16 min-w-0 flex-col gap-1.5 px-0!' : 'h-11 min-w-0 gap-1.5 px-0!';
  const coin = live && COINS.find((c) => c.key === picked);
  const typed = wholeNumber(text);
  const change = (by: number) => {
    live!.changeCoins(coin!.key, by);
    setPicked(null);
  };
  return (
    <div>
      <div className="grid grid-cols-5 gap-2" data-purse={stacked ? 'stacked' : 'beside'}>
        {COINS.map(({ key: id, name }) => {
          const amount = currency[id] ?? 0;
          const inside = (
            <>
              <span aria-hidden="true" className="flex"><UnitCoin coin={id} size={24} /></span>
              {/* From five digits a point between thousands, whatever the locale. */}
              <span className={cn('text-base font-bold lining-nums proportional-nums', CAP)}>{amount >= 10_000 ? amount.toLocaleString('de-DE') : amount}</span>
            </>
          );
          return live ? (
            <Button key={id} type="button" variant="soft" aria-expanded={picked === id} aria-label={`Change ${name} coins, ${amount} now`}
              className={cn(tile, picked === id && 'bg-fill-on! shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-brand-ink)_50%,transparent)]')}
              onClick={() => { setText(''); setPicked(picked === id ? null : id); }}>{inside}</Button>
          ) : (
            <div key={id} role="img" aria-label={`${amount} ${name} coins`} className={cn('flex items-center justify-center rounded-[10px] bg-fill text-ink', tile)}>{inside}</div>
          );
        })}
      </div>
      {coin && (
        <form className="mt-3 grid grid-cols-[5.5rem_1fr_1fr] gap-2" onSubmit={(e) => { e.preventDefault(); if (typed) change(typed); }}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setPicked(null); } }}>
          <input autoFocus aria-label={`${coin.name} coins`} inputMode="numeric" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)}
            className="h-11 min-w-0 rounded-[10px] border border-ink/20 bg-well text-center text-base font-bold text-ink tabular-nums focus:outline-2 focus:-outline-offset-1 focus:outline-brand" />
          <Button type="submit" variant="soft" disabled={!typed}>Add</Button>
          <Button type="button" variant="soft" disabled={!typed || typed > (currency[coin.key] ?? 0)} onClick={() => change(-typed!)}>Spend</Button>
        </form>
      )}
    </div>
  );
}

/** The Carried head, whose menu (a press, right click, long press, the context menu key) picks the order. */
function CarriedHead({ weight, sort, showWeight, onSort }: { weight: ReactNode; sort: InventorySort; showWeight: boolean; onSort: (sort: InventorySort) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number; from: HTMLElement } | null>(null);
  const openAt = (from: HTMLElement) => { const b = from.getBoundingClientRect(); setMenu({ x: b.left, y: b.bottom, from }); };
  const { takeContextMenu, ...press } = useLongPress((at, on) => setMenu({ x: at.clientX, y: at.clientY, from: on as HTMLElement }), { within: '[data-inventory-sort]' });
  const items: MenuItem[] = INVENTORY_SORTS.filter((s) => s !== 'weight' || showWeight)
    .map((s) => ({ kind: 'command', id: s, label: `Sort by ${SORT_WORDS[s]}`, strong: s === sort, run: () => onSort(s) }));
  return (
    <>
      <BlockHeader as="h3" tone="sub" size={16}>
        <Tooltip className="flex!" side="bottom" content="Press to sort.">
          <button type="button" data-inventory-sort="" aria-haspopup="menu" {...press}
            onContextMenu={(e) => { if (takeContextMenu(e)) return; e.preventDefault(); openAt(e.currentTarget); }}
            onClick={(e) => openAt(e.currentTarget)}
            className="hit-44 block min-h-0! my-0! rounded-sm text-center select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
            <span className={cn('block', CAP)}>Carried{weight && <span className="ml-2 font-normal whitespace-nowrap text-ink-muted">{weight}</span>}</span>
          </button>
        </Tooltip>
      </BlockHeader>
      {menu && (
        <ScenesMenu key={`${menu.x}:${menu.y}`} label="Sort carried items" sheetTitle="Sort" items={items} align="left"
          opened={{ rect: { left: menu.x, right: menu.x, top: menu.y, bottom: menu.y }, from: menu.from }} onClose={() => setMenu(null)} />
      )}
    </>
  );
}

const Inventory: FC<TabProps & { inventory: InventoryItem[]; linked: Linked[] }> = ({ data, roll, live, core, openRow, props, inventory, linked }) => {
  const campaignId = props.character.campaignId ?? null;
  const showWeight = props.trackEncumbrance ?? true;
  const areaCampaign = useContext(SpellAreaCampaign);
  const sources = useLibrarySources(campaignId);
  // Suggest's question under a Place select, a Use that asks for its charge, a Cast that does.
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [askingPlace, setAskingPlace] = useState<{ index: number; spot: Spot } | null>(null);
  const [askingUse, setAskingUse] = useState<number | null>(null);
  const [askingCast, setAskingCast] = useState<{ index: number; spell: ItemSpell } | null>(null);
  const [kept, setSort] = useInventorySort(props.character.id);
  const sort = effectiveSort(kept, showWeight);
  const attacks = data.attacks ?? [];
  const attackOf = (name: string) => attacks.find((a) => key(a.name) === key(name));
  const proficiencies = readProficiencyGroups(data);
  const attunementMax = fifthEditionAttunementMax(data, core.mods.table);
  const larger = statTerms(['carry'], core.mods.table, data).reduce((n, t) => n + Math.max(0, t.amount), 0);
  const strength = data.stats?.strength?.score;
  const capacity = showWeight && typeof strength === 'number' ? carryingCapacity(strength, larger) : null;
  const total = Number(inventory.reduce((sum, row) => sum + rowWeight(row), 0).toFixed(2));
  const groups = groupRows(inventory);
  const carried = groupInventory(groups.carried.map((index) => ({ item: inventory[index], index, linked: linked[index] ?? null })), sort, showWeight)
    .flatMap((group) => group.entries.map((entry) => entry.index));
  const mainHand = equipPlaces(inventory).main;
  const slotWarnings = equipSlotWarnings(inventory);
  const onAttack = props.onRoll && !core.locked ? roll.rollItemAttack : undefined;

  const warningsOf = (group: GroupId, index: number): string[] => {
    if (group === 'attuned') return groups.attuned.indexOf(index) >= attunementMax ? [`${groups.attuned.length} of ${attunementMax} attuned.`] : [];
    // Said on what is on the body or in the hands; the main hand keeps its item, so too many hands are the others' to say.
    if (group !== 'held') return [];
    const row = inventory[index];
    const proficiency = row.equipped ? equipProficiency(row, linked[index] ?? null, proficiencies) : null;
    const slots = index === mainHand ? undefined : slotWarnings.get(index);
    return [
      ...(proficiency && !proficiency.proficient ? [`Not proficient. Fine if your DM allows it. ${proficiency.effect}`] : []),
      ...(slots ? [`${slots}. Fine if your DM allows it.`] : []),
    ];
  };

  /** What "Use" does on a row: drink or use up one, spend a charge (asking first under Suggest), or open a wand's spells. */
  const pressOf = (group: GroupId, index: number): { label: string; press: () => void; opens?: boolean } | null => {
    if (!live) return null;
    const row = inventory[index];
    const link = linked[index];
    const name = row.name;
    const charges = readFeatureUses(row.charges);
    const quantity = row.quantity ?? 1;
    const ammo = live.items && (ammoKindOf(row) || (row.ammoSpent ?? 0) > 0);
    const scroll = quantity >= 1 && scrollSpellOf(row);
    const consumable = !ammo && !(scroll && campaignId) && quantity >= 1
      && (!!row.consumable || DRINKABLE.test(name) || link?.kind === 'potion' || (!charges && (link?.kind === 'scroll' || /\bscroll\b/i.test(name))));
    if (consumable) {
      const drinks = DRINKABLE.test(name) || link?.kind === 'potion';
      return { label: `${drinks ? 'Drink' : 'Use'} ${name}`, press: () => (drinks ? live.drinkItem : live.useUpItem ?? live.drinkItem)(index, name) };
    }
    if (!charges) return null;
    const rowKey = `${group}:${index}`;
    // A roll that grows with each charge past the first, or an item whose charges go on its Cast rows: the opened row holds both.
    if ((row.useRoll && row.useRollPerCharge) || (live.items?.table && itemSpellsOf(row)?.spells.length && !row.useRoll)) {
      return { label: `Use ${name}`, opens: true, press: () => openRow.toggle(rowKey) };
    }
    return {
      label: `Use ${name}`,
      press: () => {
        // The ammunition and charges rule, as the Spend charges die follows it: auto spends, suggest asks, by hand only rolls.
        const choice = chargeSpendChoice(live.ammoCharges ?? 'auto');
        if (choice !== 'ask') return live.useItem(index, name, 1, choice === 'spend');
        setAskingUse(index);
        if (openRow.key !== rowKey) openRow.toggle(rowKey);
      },
    };
  };

  const facts = (index: number): SheetFact[] => {
    const row = inventory[index];
    const link = linked[index];
    const weapon = weaponOf(row, link);
    const fact = placeFact(row, link);
    const out: SheetFact[] = [];
    const rarity = link?.rarity ?? row.rarity;
    if (rarity) out.push({ icon: <Sparkles aria-hidden="true" />, label: 'Rarity', value: <span className="capitalize">{rarity}</span> });
    if (weapon) {
      // The sketch's facts carry the 14 px damage symbol, rows the 18 px one.
      const factDice = (text: string, damageType?: MetaPart['damageType']) => <span className="[&_[role=img]>svg]:size-3.5!">{metaNodes([{ text, damageType }])[0]}</span>;
      // The sheet's own attack of the same name carries the modifier.
      const attack = attackOf(row.name)?.damageRoll?.trim();
      const damage = attack && DICE.test(attack) ? attack : fact?.text;
      const bonus = /\s*[+-]\s*\d+$/.exec(damage ?? '')?.[0] ?? '';
      if (damage) out.push({ icon: <Sword aria-hidden="true" />, label: 'Damage', value: factDice(damage, fact?.damageType) });
      if (weapon.versatile) out.push({ icon: <Hand aria-hidden="true" />, label: 'Versatile', value: factDice(`${weapon.versatile}${bonus}`, fact?.damageType) });
    } else if (fact && /^AC | AC$/.test(fact.text)) {
      out.push({ icon: <ShieldHalf aria-hidden="true" />, label: 'Armor Class', value: fact.text.replace(/^AC | AC$/g, '') });
    }
    // A charged item's weight stands on its second line (model.ts rowParts).
    if (showWeight && row.weight && !row.charges) out.push({ icon: <Weight aria-hidden="true" />, label: 'Weight', value: pounds(rowWeight(row)) });
    const charges = readFeatureUses(row.charges);
    if (charges) {
      out.push({ icon: <Sparkles aria-hidden="true" />, label: 'Charges', value: !live ? chargesLeft(row) : charges.max <= 10
        ? <ChargeDots name={row.name} uses={charges} onSet={(used) => live.setCharges(index, row.name, used)} />
        // The Recharge line says when, so the stepper carries no "Dawn" of its own.
        : <UsePips name={row.name} noun="charge" uses={{ ...charges, recharge: 'none' }} onSet={(used) => live.setCharges(index, row.name, used)} /> });
      const rolled = row.charges?.rechargeRoll;
      const when = charges.recharge === 'dawn' ? 'dawn' : `a ${charges.recharge} rest`;
      out.push({ icon: <FlameKindling aria-hidden="true" />, label: 'Recharge', value: <span>{rolled ? metaNodes([{ text: rolled }])[0] : 'All charges'} at {when}</span> });
    }
    if (row.value) out.push({ icon: <Coins aria-hidden="true" />, label: 'Value', value: <Price costCp={Math.round(row.value * 100)} around={20} exact /> });
    if (row.requiresAttunement || row.attuned) out.push({ icon: <FlameKindling aria-hidden="true" />, label: row.attuned ? 'Unattune' : 'Attune', value: 'Takes a short rest.' });
    return out;
  };

  /** The selects and buttons of an opened row, and what each needs said. */
  const actions = (group: GroupId, index: number): ReactNode => {
    const row = inventory[index];
    const link = linked[index] ?? null;
    const name = row.name;
    const quantity = row.quantity ?? 1;
    const charges = readFeatureUses(row.charges);
    const items = live?.items;
    const table = items?.table;
    const scroll = live && quantity >= 1 && scrollSpellOf(row);
    const spent = row.ammoSpent ?? 0;
    const ammo = items && (ammoKindOf(row) || spent > 0);
    const scales = !!live && !!charges && !!row.useRoll && !!row.useRollPerCharge;
    const spells = table ? itemSpellsOf(row)?.spells.filter((spell) => !(scales && spell.perCharge)) ?? [] : [];
    const max = chargesOf(row);
    const left = max ? max.max - max.used : 0;
    const attack = attackOf(name);
    const { spots, current } = spotsOf(inventory, index, linked, attacks);
    // A carried row's Use stands at its end.
    const use = group === 'carried' ? null : pressOf(group, index);
    const buttons: ReactNode[] = [];
    if (use && !use.opens) buttons.push(<Button key="use" variant="soft" aria-label={use.label} onClick={use.press}>Use</Button>);
    if (scroll && table) buttons.push(<Button key="read" variant="soft" loading={items!.busy === `read ${index}`} disabled={!!items!.busy} aria-label={`Read ${name}`} onClick={() => table.read(index, name)}>Read</Button>);
    if (ammo) buttons.push(<Button key="spend" variant="soft" disabled={quantity < 1} aria-label={`Spend one of ${name}`} onClick={() => items!.fire(index, name)}>Spend</Button>);
    if (ammo && table) buttons.push(<Button key="recover" variant="soft" loading={items!.busy === 'recover' && !!spent} disabled={!spent || !!table.noSearch || !!items!.busy} aria-label={`Recover ${name}`} onClick={() => table.recover()}>Recover</Button>);
    if (onAttack && attack && row.equipped) buttons.push(<Button key="attack" variant="soft" aria-label={`Attack with ${name}`} onClick={() => onAttack(`1d20${attack.attackBonus >= 0 ? '+' : ''}${attack.attackBonus}`, attackPurpose(attack.name))}>Attack</Button>);
    if (live && row.requiresAttunement && !row.attuned) buttons.push(<Button key="attune" variant="soft" aria-label={`Attune to ${name}`} onClick={() => live.pickEquipment('attuned', null, { index, name })}>Attune</Button>);

    const choose = (value: string) => {
      const spot = spots.find((s) => s.value === value);
      if (!spot) return;
      setAskingPlace(null);
      if (spot.pick && live!.equipSlots === 'suggest' && pickConflict(inventory, spot.place, spot.from, spot.pick)) setAskingPlace({ index, spot });
      else live!.pickEquipment(spot.place, spot.from, spot.pick);
    };
    const notes = row.notes && (link ? row.notes : noSemicolons(row.notes));
    const all = [
      // The text stands here, not in `details.text`: the shared row puts that in a <p>, which the library's Markdown may not be in.
      (notes || link) && <div key="text">{notes && <p>{notes}</p>}{link && <ItemText campaignId={campaignId} item={link} />}</div>,
      live && spots.length > 0 && (
        <div key="place" className="flex min-h-11 items-center justify-between gap-3">
          <span className={cn(CAP, 'font-semibold')}>Place</span>
          <Select aria-label={`Place of ${name}`} value={current} note={live.equipFoot?.(footKinds(spots, inventory))}
            optionLine={(value) => {
              const spot = spots.find((s) => s.value === value);
              return spot?.pick ? takeOffCost(inventory, pickConflict(inventory, spot.place, spot.from, spot.pick), live.equipFoot) : undefined;
            }}
            onChange={(e) => choose(e.target.value)} className="-mr-2 w-auto gap-1.5! text-sm text-ink-secondary! [&_svg]:size-3.5!">
            {spots.map((spot) => <option key={spot.value} value={spot.value}>{spot.label}</option>)}
          </Select>
        </div>
      ),
      askingUse === index && <SpendAsk key="ask-use" count={1} onBack={() => setAskingUse(null)} onAnswer={(spend) => { setAskingUse(null); live!.useItem(index, name, 1, spend); }} />,
      askingCast?.index === index && (
        <SpendAsk key="ask-cast" count={askingCast.spell.charges} without="Just cast" onBack={() => setAskingCast(null)}
          onAnswer={(spend) => { setAskingCast(null); table!.cast(index, name, askingCast.spell.name, spend); }} />
      ),
      buttons.length > 0 && askingUse !== index && <div key="buttons" className="flex flex-wrap gap-2">{buttons}</div>,
      spells.length > 0 && askingCast?.index !== index && (
        <ul key="spells" aria-label={`Spells of ${name}`}>
          {spells.map((spell) => (
            <li key={spell.name} className="flex min-h-11 items-center justify-between gap-3">
              <span>
                {spell.name}
                <span className="text-ink-muted">, {left < spell.charges ? 'needs ' : ''}{spell.charges} charge{spell.charges === 1 ? '' : 's'}</span>
              </span>
              <SheetRowButton loading={items!.busy === `cast ${index} ${spell.name}`} disabled={left < spell.charges || !!items!.busy} aria-label={`Cast ${spell.name} from ${name}`}
                onClick={() => (chargeSpendChoice(live!.ammoCharges ?? 'auto') === 'ask' && spell.charges ? setAskingCast({ index, spell }) : table!.cast(index, name, spell.name))}>Cast</SheetRowButton>
            </li>
          ))}
        </ul>
      ),
      scales && <ChargeSpend key="scales" item={row} index={index} charges={charges!} live={live!} />,
      live && charges && !scales && <AutomationHint key="charges-hint" ruleKey="ammoCharges">{chargesHint(live.ammoCharges ?? 'auto')}</AutomationHint>,
      scroll && <Hint key="scroll">{table ? 'A spell above the highest slot takes an ability check, and a failed one loses the scroll.' : campaignId ? 'Read it at the table.' : 'Whether you can read it is up to the table.'}</Hint>,
      ammo && spent > 0 && <Hint key="ammo">{`${spent} spent, ${Math.floor(spent / 2)} to recover.`}{table?.noSearch ? ` ${table.noSearch}` : ''}</Hint>,
      ammo && !spent && table && <Hint key="ammo-none">Nothing spent to recover yet.</Hint>,
      areaCampaign && <div key="area" className="empty:hidden"><PlaceItemArea name={name} symbol={carriedSymbol(row, link)} /></div>,
      link && libraryChanged(row, link) && <div key="changed"><LibraryChangedNotice name={name} /></div>,
    ].filter(Boolean);
    return all.length ? <div className="flex flex-col gap-3">{all}</div> : undefined;
  };

  const renderRow = (group: GroupId, index: number) => {
    const row = inventory[index];
    const link = linked[index] ?? null;
    const rowKey = `${group}:${index}`;
    const open = openRow.key === rowKey;
    const name = row.name;
    const quantity = row.quantity ?? 1;
    const use = group === 'carried' ? pressOf(group, index) : null;
    const counted = group === 'carried' ? quantityInRow(row, link, attacks) : quantity !== 1;
    const trailing = group === 'attuned' ? live && (
      <SheetRowButton className="w-[4.875rem]" aria-label={`Unattune ${name}`} onClick={() => live.pickEquipment('attuned', { index, name }, null)}>Unattune</SheetRowButton>
    ) : (use || counted) && (
      <span className="flex items-center gap-2">
        {use && <SheetRowButton aria-label={use.label} aria-expanded={use.opens ? open : undefined} onClick={use.press}>Use</SheetRowButton>}
        {counted && (live?.setItemQuantity
          ? <span className="slot-quantity mr-[calc(.25rem_-_.5rem_-_var(--chevron-ink-in))]! [&_[role=combobox]]:font-semibold! [&_[role=combobox]_svg]:size-3.5!"><QuantitySelect value={quantity} onChange={(n) => live.setItemQuantity!(index, name, n)} aria-label={`Quantity of ${name}`} /></span>
          : <span className="text-base font-semibold text-ink tabular-nums">{quantity}</span>)}
      </span>
    );
    return (
      <SheetRow
        key={rowKey}
        symbol={<SymbolGlyph src={carriedSymbol(row, link).src} />}
        tone={DRINKABLE.test(name) || link?.kind === 'potion' ? 'helps' : undefined}
        title={itemDisplayName(name)}
        warnings={warningsOf(group, index)}
        parts={partNodes(row, rowParts(group, inventory, index, link, { showWeight, open }))}
        dim={core.onOwnPage && group !== 'carried'}
        trailing={trailing || undefined}
        open={open}
        onToggle={() => openRow.toggle(rowKey)}
        details={open ? {
          facts: facts(index),
          actions: actions(group, index),
          // The SRD by its short name, as the sketch and the Spells tab write it.
          source: link ? (link.source === 'srd' && (link.campaignId === null || link.baseItemId) ? 'SRD 5.1' : itemSourceTitle(link, sources.titles)) : undefined,
        } : {}}
      />
    );
  };

  const attunable = live ? inventory.flatMap((row, index) => (row.requiresAttunement && !row.attuned ? [index] : [])) : [];

  /** Suggest's question, at the sheet's foot (sketch bogen-offen 3): what no longer fits, what that costs, take off or not. */
  const asking = (): ReactNode => {
    if (!askingPlace || !live) return null;
    const { index, spot } = askingPlace;
    const row = inventory[index];
    const conflict = row && pickConflict(inventory, spot.place, spot.from, spot.pick);
    if (!conflict) return null;
    const line = takeOffCost(inventory, conflict, live.equipFoot) ?? (conflict.oneHand && `The ${conflict.oneHand.name} is then held in one hand.`);
    const bar = (
      <div role="group" aria-label={`Place of ${row.name}`} data-equip-confirm="" className="sticky bottom-0 z-20 flex flex-none flex-col gap-4 border-t border-hairline bg-fill p-4">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary [&>svg]:size-5">
            <SymbolGlyph src={carriedSymbol(row, linked[index]).src} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <p role="alert" className={cn(CAP, 'text-base font-semibold text-ink')}>{`${conflict.reason[0].toUpperCase()}${conflict.reason.slice(1)}`}</p>
            {line && <p className={cn(CAP, 'text-sm text-ink-muted')}>{line}</p>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="primary" className="rounded-[10px]! text-sm! font-semibold!" onClick={() => { setAskingPlace(null); live.pickEquipment(spot.place, spot.from, spot.pick, true); }}>
            {conflict.takeOff.length ? `Take off ${conflict.takeOff.map((t) => t.name).join(' and ')}` : 'One hand'}
          </Button>
          <Button variant="soft" className="bg-fill-on!" onClick={() => setAskingPlace(null)}>Cancel</Button>
        </div>
      </div>
    );
    const foot = root?.closest('[role=tabpanel]')?.parentElement;
    return foot ? createPortal(bar, foot) : bar;
  };

  return (
    // An opened row's box is ink of its own: the sketch keeps 16 px from a head's words to it and 28 px from it to the next head.
    <div ref={setRoot} data-inventory-tab="" className="[&_.group-head+[data-open]]:mt-4 [&_[data-open]:last-child]:mb-7">
      {core.onOwnPage && core.held && <Hint>{`Worn and held items are out of use until you revert from ${core.held.name}.`}</Hint>}
      <p role="status" className={cn('text-sm text-ink-muted', live?.equipNote && 'mt-3')}>{live?.equipNote}</p>
      {!inventory.length && <Hint className="mt-4">No items.</Hint>}
      {groups.held.length > 0 && (
        <RowGroup as="div" title="Worn and held" className={cn(core.onOwnPage && OUT_OF_USE)}>
          {groups.held.map((index) => renderRow('held', index))}
        </RowGroup>
      )}
      {(groups.attuned.length > 0 || attunable.length > 0) && (
        <RowGroup
          as="div"
          title="Attuned"
          className={cn(core.onOwnPage && OUT_OF_USE)}
          count={(
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-flex gap-1.5">
                {Array.from({ length: Math.max(attunementMax, groups.attuned.length) }, (_, i) => (
                  <i key={i} className={cn('size-2.5 rounded-full', i < groups.attuned.length ? 'bg-brand' : 'shadow-[inset_0_0_0_1.5px_rgb(var(--rgb-ink)/0.3)]')} />
                ))}
              </span>
              <span className={cn(CAP, 'self-baseline')}>{groups.attuned.length} of {attunementMax}</span>
            </span>
          )}
        >
          {groups.attuned.map((index) => renderRow('attuned', index))}
          {attunable.length > 0 && (
            <ul className="select-rows" data-row-item="">
              <li>
                <Select
                  row
                  aria-label="Attune an item"
                  value=""
                  note={groups.attuned.length >= attunementMax ? 'Limit reached.' : undefined}
                  onChange={(e) => { if (e.target.value === '') return; const index = Number(e.target.value); live!.pickEquipment('attuned', null, { index, name: inventory[index].name }); }}
                  display={(
                    <span className="flex items-center gap-3 text-base font-semibold text-ink-secondary">
                      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full border-[1.5px] border-dashed border-ink/30"><Plus className="size-5" /></span>
                      <span className={CAP}>Attune an item</span>
                    </span>
                  )}
                >
                  {/* Without it the closed menu stands on its first item, and picking that one changes nothing. */}
                  <option value="">Nothing</option>
                  {attunable.map((index) => <option key={index} value={index}>{itemDisplayName(inventory[index].name)}</option>)}
                </Select>
              </li>
            </ul>
          )}
        </RowGroup>
      )}
      {carried.length > 0 && (
        <RowGroup as="div">
          <CarriedHead
            sort={sort}
            showWeight={showWeight}
            onSort={setSort}
            weight={showWeight && (capacity
              ? <span title={`Push, drag or lift ${capacity.pushDragLift} lb.`}>{`${total} / ${capacity.carry} lb`}</span>
              : pounds(total))}
          />
          {carried.map((index) => renderRow('carried', index))}
        </RowGroup>
      )}
      <RowGroup as="div" title="Purse">
        <Purse currency={data.currency ?? { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 }} live={live} />
      </RowGroup>
      {asking()}
    </div>
  );
};

const InventoryTab: FC<TabProps> = (tab) => {
  const inventory = tab.data.inventory ?? [];
  return (
    <WithLinkedItems campaignId={tab.props.character.campaignId ?? null} rows={inventory}>
      {(linked) => <Inventory {...tab} inventory={inventory} linked={linked} />}
    </WithLinkedItems>
  );
};

export default InventoryTab;
