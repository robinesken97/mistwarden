// Added for Mistwarden on 2026-12-23.
/**
 * The Inventory tab (5d S3): worn and held, attuned, carried and the purse, as the approved sheet sketches draw them
 * (nacht/skizzen/bogen-offen, "3 inventory"). A row opens to its facts, its place, its actions and its source.
 * Every control writes through `live`.
 * "Add item" ends Carried; a row's menu ("..." on the opened row, right click, long press, the context menu key) edits or
 * removes it (ItemWindows.tsx). An opened row shows at most three buttons, the others stand in that menu.
 * At a campaign's table a row also has what only the server does (gear.tsx) and, for the DM, what its player does not know (secrets.tsx).
 */

import { PREVIEW_OFF, useTableChrome } from '@/stores/tableChromeStore';
import { Fragment, useContext, useEffect, useLayoutEffect, useRef, useState, type FC, type ReactNode, useId } from 'react';
import { createPortal } from 'react-dom';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import { Coins, FlameKindling, Hash, Heart, Info, Plus, ShieldHalf, Skull, Sparkles, Sword, Trash2, WandSparkles, Weight, type LucideIcon } from 'lucide-react';
import type { FifthEditionInventoryItem as InventoryItem, FifthEditionCurrency } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { pickConflict, type SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { LibraryChangedNotice, WithLinkedItems } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import ChargeSpend, { SpendAsk } from '@/components/character-sheets/fifth-edition/components/ChargeSpend';
import { itemAreaAoE, makesArea } from '@/utils/itemAreas';
import { campaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import { packedAgain, unpackPack } from '@/utils/unpackPack';
import { UsePips } from '@/components/character-sheets/fifth-edition/components/FeatureUses';
import { wholeNumber } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import { CAP, OUT_OF_USE } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { metaNodes, useLibrarySources } from '@/components/campaign/LibraryRow';
import { RowMore, useRowMenu } from '@/components/campaign/panelList';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { NEW_ITEM } from '@/components/character-sheets/fifth-edition/components/ItemFields';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import Markdown from '@/components/common/Markdown';
import { ICON_ON_CAPS_14, ICON_ON_CAPS_18, VALUE_WORD } from '@/components/ui/AbilityWord';
import Later from '@/components/ui/Later';
import DcPart, { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import AutomationHint from '@/components/ui/AutomationHint';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { BlockHeader, Hint } from '@/components/ui/Block';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import Button from '@/components/ui/Button';
import type { MenuItem } from '@/components/ui/menu';
import Price, { UnitCoin, type Coin } from '@/components/ui/Price';
import { spraysFire, reloadSize, shotsFired } from '@/utils/firearms';
import QuantitySelect from '@/components/ui/QuantitySelect';
import { RowGroup } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import { WEAPON_FACTS } from '@/components/ui/TermParts';
import { useLongPress } from '@/hooks/useLongPress';
import { api } from '@/services/api';
import { cn } from '@/utils/cn';
import { equipProficiency } from '@/utils/equipProficiency';
import { equipChangeOf, equipKindOf } from '@/utils/equipChange';
import { readFeatureUses, type FeatureUses } from '@/utils/featureEntries';
import { effectiveSort, groupInventory, INVENTORY_SORTS, useInventorySort, type InventorySort } from '@/utils/inventorySort';
import { libraryChanged, noSemicolons, pickedScrollSpell } from '@/utils/libraryRows';
import { carriedSymbol, itemDisplayName, itemSourceTitle, type MetaPart, carriedGlyph } from '@/utils/libraryRowContent';
import { readProficiencyGroups } from '@/utils/proficiencies';
import { attackPurpose } from '@/utils/rollPurposes';
import { attackReach, statTerms } from '@/utils/rules/effects';
import { carriedFlask, type DerivedAttack } from '@/utils/rules/effects/attacks';
import { bonusActions } from '@/utils/bonusMoves';
import { useCharacterChoices } from '@/hooks/useCharacterChoices';
import { choiceDisc } from '@/components/campaign/OptionIcon';
import { readImbued } from '@/utils/rules/effects/imbue';
import { apiErrorText } from '@/utils/errors';
import { GEAR_LIGHTS, packContentsOf } from '@/utils/rules/gearRules';
import { isNet } from '@/utils/rules/worldRules';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { useGameStore } from '@/stores/gameStore';
import { chooseTargets } from '@/stores/targetStore';
import { useAimPlace, useWeaponAim } from '../target/useWeaponAim';
import { carryingCapacity, equipPlaces, equipSlotWarnings, fifthEditionAttunementMax, sheetAbilityScore } from '@/utils/rules/fifthEdition';
import { carriedWeight, containerCapacityOf, containerLoads, tableRulesOf } from '@/utils/rules/tableRules';
import { ammoKindOf, chargesOf, healingPotionOf, itemSpellsOf, scrollSpellOf, usedGearOf, type ItemSpell } from '@/utils/rules/itemUse';
import { chargesHint, chargeSpendChoice, pickAttuned, seenRow, unableToAct, weaponMarksOf, type ItemRef, type RowSeen, coinExchange } from '@/utils/sheetMechanics';
import { levelLabel } from '@/utils/combatEventRows';
import { PlaceAreaButton } from '@/components/sheet/AreaRow';
import { requestSpellArea, SpellAreaCampaign } from '@/utils/spells';
import TotalField from '@/components/ui/TotalField';
import { typedTotal, TOTAL_WRONG } from '@/utils/typedTotal';
import SheetRow, { SheetRowButton, type SheetFact } from '../SheetRow';
import { useTabFoot } from '../SheetFrame';
import { useAskRoll } from '../useAskRoll';
import type { TabProps } from '../types';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalToast, useToast } from '@/contexts/ToastContext';
import type { socketClient } from '@/services/socket';
import { CampaignRole, type Campaign } from '@/types';
import type { CurseRef, ItemCurse, ItemSecretEntry, RowRef } from '@/types/itemSecrets';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { GearPanel, leftWords, lightOf, sentence, usedOnOneself, useLights, useTableItems } from './gear';
import ImbueWindow from './ImbueWindow';
import { CurseWindow, entryName, hiddenCurse, IdentifyWindow, LostItems, SecretNotes, ShownCurse, useItemSecrets, useSecretChange } from './secrets';
import { AddItemRow, ItemLibrary, ItemWindow } from './ItemWindows';
import { armorClassOf, attackNamed, chargesLeft, footKinds, groupRows, placeFact, pounds, quantityInRow, rowParts, rowWeight, spotsOf, takeOffCost, weaponFacts, type GroupId, type Spot, canCarryMark, MARK_NAMES } from './model';
import '@/styles/note-markdown.css';

type Linked = ItemSummary | null | undefined;

/** Versatile's symbol, the one it has everywhere. */
const VersatileSymbol = WEAPON_FACTS.versatile as LucideIcon;
const DRINKABLE = /\b(potion|elixir)\b/i;
const SORT_WORDS: Record<InventorySort, string> = { type: 'type', name: 'name', weight: 'weight', recent: 'recent' };
const COINS: Array<{ key: Coin; name: string }> = [
  { key: 'pp', name: 'platinum' }, { key: 'gp', name: 'gold' }, { key: 'ep', name: 'electrum' }, { key: 'sp', name: 'silver' }, { key: 'cp', name: 'copper' },
];

/** The quantity under the buttons: its box is the select's own height (32 px on a mouse, 44 on touch), so the column's 12 px hold to the fill. */
const UNDER_PRESS = 'pointer-fine:-my-1.5 pointer-fine:[&_[role=combobox]]:h-8!';
/** The same for the line's end only, where it ends the opened row. */
const INK_END = 'last:mb-[calc((1cap-2.75rem)/2)] pointer-fine:last:[&_[role=combobox]]:h-8!';

/** The buttons an opened row shows; the others stand behind its "...". */
const BUTTONS_SHOWN = 3;
/** One thing to do with a row: a button of its own, or a line of its menu. */
interface RowAct { id: string; word: string; /** The whole of it, for a screen reader and the menu. */ label: string; run: () => void; disabled?: boolean; loading?: boolean; /** A mark that is on or off. */ on?: boolean; /** It asks something in the opened row. */ asks?: boolean; /** What it costs in a fight, said beside it. */ note?: string }

/** What the DM is asked before it is done. */
interface SecretQuestion { title: string; message: string; confirm: string; work: () => Promise<void>; said: string }

/** What "Use" does on a row. `off`: no charge left. */
interface Press { label: string; verb: 'Drink' | 'Use'; off?: boolean; asks?: boolean; press: () => void }

/** A healing item's dice carry the sketch's green heart (rules §5 "Dice terms"). */
function partNodes(row: InventoryItem, parts: MetaPart[]): ReactNode[] {
  return metaNodes(parts).map((node, i) => (row.heals && parts[i].text === row.useRoll
    ? <span className="whitespace-nowrap">{node}<Heart role="img" aria-label="Healing" className={cn('ml-1 inline size-4.5 text-success-ink', ICON_ON_CAPS_18)} /></span>
    : node));
}

/** The option a feature put into the item (imbue.ts), with its symbol, first on the second line. */
function imbuedPart(row: InventoryItem): ReactNode[] {
  const held = readImbued(row);
  if (!held) return [];
  return [<span key="imbued" className="whitespace-nowrap"><SymbolGlyph src={choiceDisc(/^class:([^:]+):/.exec(held.feature)?.[1], held.feature, held.option).src} className="mr-1.5 inline-block size-4.5 align-middle" />{held.name}</span>];
}

/** The spell picked onto a scroll, where the name does not say it: its symbol and name. */
function scrollPart(row: InventoryItem): ReactNode[] {
  const spell = pickedScrollSpell(row);
  if (!spell) return [];
  return [<span key="scroll" className="whitespace-nowrap"><CastSymbol name={spell} className={cn('mr-1.5 inline-block size-4.5', ICON_ON_CAPS_18)} />{spell}</span>];
}

/** A spell an item casts. One that grows with its charges has them to choose, as many as are left and its highest level takes. */
function ItemSpellRow({ item, spell, left, loading, disabled, onCast }: { item: string; spell: ItemSpell; left: number; loading: boolean; disabled: boolean; onCast: (charges: number) => void }) {
  const [chosen, setChosen] = useState(spell.charges);
  const most = spell.perCharge ? Math.max(spell.charges, Math.min(left, spell.charges + (spell.maxLevel ?? 9) - spell.level)) : spell.charges;
  const spent = Math.min(chosen, most);
  const words = (n: number) => `${n} charge${n === 1 ? '' : 's'}`;
  return (
    <li className="flex min-h-11 items-center justify-between gap-3">
      <span>
        {spell.name}
        {most > spell.charges
          ? <Select aria-label={`Charges for ${spell.name}`} value={spent} onChange={(e) => setChosen(Number(e.target.value))} className="-ml-3 mt-1 w-auto gap-1.5! text-sm text-ink-secondary! [&_svg]:size-3.5!">
              {Array.from({ length: most - spell.charges + 1 }, (_, i) => <option key={i} value={spell.charges + i}>{`${words(spell.charges + i)}, ${levelLabel(spell.level + i)}`}</option>)}
            </Select>
          : <span className="text-ink-muted">, {left < spell.charges ? 'needs ' : ''}{words(spell.charges)}</span>}
      </span>
      <SheetRowButton loading={loading} disabled={left < spell.charges || disabled} aria-label={`Cast ${spell.name} from ${item}`} onClick={() => onCast(spent)}>Cast</SheetRowButton>
    </li>
  );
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
  return full.data?.description ? <div className="prose-notes leading-5! text-ink-secondary!"><Markdown terms>{full.data.description}</Markdown></div> : null;
}

/** Coins in two steps: press a tile, then add or spend an amount of that coin. */
function Purse({ currency, live }: { currency: FifthEditionCurrency; live?: SheetLive }) {
  const [picked, setPicked] = useState<Coin | null>(null);
  const [text, setText] = useState('');
  const [into, setInto] = useState<Coin | null>(null);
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
  // Into gold unless another is chosen; gold itself into silver.
  const target = coin ? (into && into !== coin.key ? into : coin.key === 'gp' ? 'sp' : 'gp') : 'gp';
  const traded = coin && typed ? coinExchange(coin.key, target, typed) : null;
  const affords = !!coin && !!traded && traded.got > 0 && traded.given <= (currency[coin.key] ?? 0);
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
          <input autoFocus aria-label={`${coin.name} coins`} placeholder="Amount" inputMode="numeric" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)}
            className="h-11 min-w-0 rounded-[10px] border border-ink/20 bg-surface-dark text-center text-base font-bold text-ink tabular-nums placeholder:font-normal placeholder:text-ink-muted focus:outline-2 focus:-outline-offset-1 focus:outline-brand" />
          <Button type="submit" variant="soft" disabled={!typed}>Add</Button>
          <Button type="button" variant="soft" disabled={!typed || typed > (currency[coin.key] ?? 0)} onClick={() => change(-typed!)}>Spend</Button>
          <Select aria-label="Exchange into" value={target} onChange={(e) => setInto(e.target.value as Coin)} className="min-w-0">
            {COINS.filter((c) => c.key !== coin.key).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </Select>
          <Button type="button" variant="soft" className="col-span-2" disabled={!affords}
            onClick={() => { live!.exchangeCoins?.(coin.key, target, typed!); setPicked(null); }}>
            {affords ? `Exchange ${traded!.given} ${coin.key} for ${traded!.got} ${target}` : 'Exchange'}
          </Button>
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

/** What a campaign's table adds to the rows (AtTable below); absent on a character's own page and without a campaign. */
interface TableKit {
  campaignId: string;
  isDm: boolean;
  /** The player's own characters; null for the DM. */
  own: ReadonlySet<string> | null;
  gear: ReturnType<typeof useTableItems>;
  lights: ReturnType<typeof useLights>;
  secrets: ReturnType<typeof useItemSecrets>;
  secretBusy: boolean;
  /** The app's own dice are off here: a potion's total is typed. */
  typesDice: boolean;
  /** One change of the DM's, `said` once the server made it. */
  changeSecret: (work: () => Promise<void>, said: string) => void;
}

const Inventory: FC<TabProps & { inventory: InventoryItem[]; linked: Linked[]; kit?: TableKit }> = ({ data, roll, live, core, openRow, props, inventory, linked, kit }) => {
  const toast = useOptionalToast();
  const campaignId = props.character.campaignId ?? null;
  const client = useContext(QueryClientContext);
  const [unpacking, setUnpacking] = useState(false);
  // Undo in a message is pressed later: on the sheet as it is then.
  const liveNow = useRef(live);
  useEffect(() => { liveNow.current = live; });
  const firearms = tableRulesOf(props.rollRules?.rules).firearms;
  const selected = useGameStore((s) => s.selectedTokenId);
  const showWeight = props.trackEncumbrance ?? true;
  const previewing = useTableChrome((s) => s.playerPreview);
  const combatant = useGameStore((s) => (s.combat.active ? s.combat.combatants.find((c) => c.characterId === props.character.id) : undefined));
  const standardActions = useOptionalCampaign()?.campaign?.automation?.standardActions ?? 'suggest';
  const fastHands = !!combatant && !core.form && bonusActions(data, core.mods.applied).some((a) => a.does.includes('useObject'));
  const choices = useCharacterChoices(props.character.id, props.character.updatedAt, props.onChoicesChanged);
  const [typedHeal, setTypedHeal] = useState<{ row: string; text: string } | null>(null);
  const [imbuing, setImbuing] = useState<{ index: number; name: string } | null>(null);
  /** The choices whose picks go into items. */
  const givers = (choices?.list ?? []).filter((c) => c.imbue && c.picked.length > 0);
  const areaCampaign = useContext(SpellAreaCampaign);
  // Only an opened row names its book.
  const sources = useLibrarySources(campaignId, openRow.key !== null);
  // Suggest's question under a Place select, a Use that asks for its charge, a Cast that does. `was` is the row as it
  // was asked about: once the list moves under the question, it is gone rather than spending another item's charge.
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const foot = useTabFoot(root);
  const [askingPlace, setAskingPlace] = useState<{ index: number; spot: Spot } | null>(null);
  const [askingUse, setAskingUse] = useState<{ index: number; was: string } | null>(null);
  const [askingCast, setAskingCast] = useState<{ index: number; was: string; spell: ItemSpell } | null>(null);
  const [askingGear, setAskingGear] = useState<{ index: number; was: string; /** Put on as the bonus action (Fast Hands). */ bonus?: true; /** A potion for who carries it. */ drink?: true } | null>(null);
  const placeBar = useRef<HTMLDivElement>(null);
  const dm = kit?.isDm ? kit : undefined;
  const noteId = useId();
  const [identifying, setIdentifying] = useState<{ entry: ItemSecretEntry; row: RowRef | null } | null>(null);
  const [cursing, setCursing] = useState<{ name: string; target: CurseRef; start: ItemCurse | null; shown: boolean } | null>(null);
  const [question, setQuestion] = useState<SecretQuestion | null>(null);
  useEffect(() => { if (askingPlace) placeBar.current?.focus({ preventScroll: true }); }, [askingPlace]);
  // The row a question was asked on takes the focus back once it is answered, and again if the answer moves it.
  const back = useRef<{ name: string; from: InventoryItem[] | null } | null>(null);
  // `saves`: the answer changes the list, which may move the row. Cancel, Back and "just roll" save nothing.
  const answered = (name: string, saves = false) => { back.current = { name, from: saves ? inventory : null }; };
  useLayoutEffect(() => {
    const to = back.current;
    if (!to) return;
    if (!document.activeElement || document.activeElement === document.body) {
      const titles = [...(root?.querySelectorAll<HTMLElement>('[data-row-item] button[aria-expanded]') ?? [])]
        .filter((title) => title.textContent === itemDisplayName(to.name));
      (titles.find((title) => title.closest('[data-open]')) ?? titles[0])?.focus({ preventScroll: true });
    }
    if (!to.from || inventory !== to.from) back.current = null;
  });
  // Rows are changed only where the sheet may be: someone who only looks gets no menu and no "Add item".
  const canChange = !!live?.changeItem && !!live.removeItem;
  const { menu, setMenu, toggleMenu, handlers: menuHandlers } = useRowMenu(canChange);
  // Only for what a wand casts over an area, caltrops and ball bearings (utils/itemAreas): Place area in the row's menu.
  const areaSpells = useCampaignSpellsQuery(areaCampaign);
  const [library, setLibrary] = useState(false);
  // The window over a row, holding the row as it was opened; 'new' is one typed by hand.
  const [editing, setEditing] = useState<{ index: number; start: InventoryItem; seen?: RowSeen } | 'new' | null>(null);
  const [removing, setRemoving] = useState<{ index: number; name: string; key: string; seen?: RowSeen } | null>(null);
  // The list as it stood when the "..." menu opened, and when a select did: another player may move the rows under either.
  const [menuList, setMenuList] = useState<{ menu: typeof menu; rows: InventoryItem[] }>({ menu: null, rows: inventory });
  if (menuList.menu !== menu) setMenuList({ menu, rows: inventory });
  const opened = useRef<{ rows: InventoryItem[]; spots?: Spot[] } | null>(null);
  /** The row a select's pick means, as the select opened on it; only where the list changed since. */
  const seenAtOpening = (index: number) => (opened.current && opened.current.rows !== inventory ? seenRow(opened.current.rows, index) : undefined);
  const refSeen = <T extends ItemRef>(ref: T | null): T | null => {
    const seen = ref && seenAtOpening(ref.index);
    return ref && seen ? { ...ref, seen } : ref;
  };
  /** The same for a question, always: its answer comes later, and the list may change until then. */
  const refAsked = <T extends ItemRef>(ref: T | null): T | null => ref && { ...ref, seen: ref.seen ?? seenRow(opened.current?.rows ?? inventory, ref.index) };
  const openRowNow = useRef(openRow);
  useEffect(() => { openRowNow.current = openRow; });
  const [kept, setSort] = useInventorySort(props.character.id);
  const sort = effectiveSort(kept, showWeight);
  const attacks = data.attacks ?? [];
  const attackOf = (name: string) => attackNamed(attacks, name);
  const aim = useWeaponAim(props, core, live?.recordRiders);
  const stand = useAimPlace(props, core, true);
  // With real dice only an attack and a potion, whose total is typed, go by the map.
  const place = props.realDice ? null : stand;
  /** A carried flask or the equipped net: thrown from its row too, at a creature chosen on the map. */
  const thrownOf = (index: number) => {
    const { name, equipped } = inventory[index];
    if (core.form || !(carriedFlask(data, name)?.index === index || (equipped && isNet(name)))) return undefined;
    return sheetDerivedAttacks(data, linked.map((l) => l ?? null), { applied: core.mods.applied }).find((a) => a.derivedFrom.inventoryIndex === index);
  };
  const throwIt = (index: number, thrown: DerivedAttack, today: (() => void) | null, bonus?: true) => {
    const { name } = inventory[index];
    if (!aim) return today?.();
    aim({ key: `item:${index}`, name, symbol: <SymbolGlyph src={carriedGlyph(inventory[index], linked[index] ?? null)} /> }, attackReach(thrown), () => ({
      attack: { name: thrown.name, attackBonus: thrown.attackBonus, range: thrown.range ?? undefined, riders: [], properties: thrown.properties, ability: thrown.ability, ...(thrown.damageRoll && { damageRoll: thrown.damageRoll, damageType: thrown.damageType ?? undefined }) },
      once: [], hit: () => {}, ...(bonus && { turn: { bonus: 'feature' as const } }),
    }), today);
  };
  const proficiencies = readProficiencyGroups(data);
  const attunementMax = fifthEditionAttunementMax(data, core.mods.table);
  const larger = statTerms(['carry'], core.mods.table, data).reduce((n, t) => n + Math.max(0, t.amount), 0);
  const strength = data.stats?.strength?.score;
  const capacity = showWeight && typeof strength === 'number' ? carryingCapacity(sheetAbilityScore(data, 'strength', strength), larger) : null;
  const total = Number(carriedWeight(inventory, tableRulesOf(props.rollRules?.rules), data.currency).toFixed(2));
  const groups = groupRows(inventory);
  const carried = groupInventory(groups.carried.map((index) => ({ item: inventory[index], index, linked: linked[index] ?? null })), sort, showWeight)
    .flatMap((group) => group.entries.map((entry) => entry.index));
  const mainHand = equipPlaces(inventory).main;
  const slotWarnings = equipSlotWarnings(inventory);
  const onAttack = props.onRoll && !props.realDice && !core.locked ? roll.rollItemAttack : undefined;
  // Real dice: a throw at a target alone, its d20 typed in the bar.
  const throws = !!onAttack || (!!props.realDice && !!aim && !core.locked);
  const rollThrow = (thrown: DerivedAttack) => onAttack ? () => onAttack(`1d20${thrown.attackBonus >= 0 ? '+' : ''}${thrown.attackBonus}`, attackPurpose(thrown.name)) : null;

  // The campaign's container rule (SRD 5.1, "Container Capacity"): what each holds, said where it is more than it can.
  const containers = showWeight && tableRulesOf(props.rollRules?.rules).containerCapacity;
  const loads = containers ? containerLoads(inventory) : [];
  const loadOf = (index: number) => loads.find((l) => l.name.toLowerCase() === inventory[index].name.trim().toLowerCase());
  /** The names of the containers a row can be put in: the others on the sheet. */
  const holdersOf = (index: number): string[] => {
    if (!containers) return [];
    const own = inventory[index].name.trim().toLowerCase();
    const names = inventory.filter((row) => containerCapacityOf(row.name) !== null && row.name.trim().toLowerCase() !== own).map((row) => row.name.trim());
    return [...new Map(names.map((name) => [name.toLowerCase(), name])).values()];
  };

  const warningsOf = (group: GroupId, index: number): string[] => [...overloadOf(index), ...placeWarningsOf(group, index)];
  const overloadOf = (index: number): string[] => {
    const load = loadOf(index);
    return load && load.weight > load.capacity ? [`Holds ${pounds(load.weight)}, more than its ${pounds(load.capacity)}. Fine if your DM allows it.`] : [];
  };
  const placeWarningsOf = (group: GroupId, index: number): string[] => {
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

  // What real dice came to for a potion, typed in its opened row.
  const healText = (index: number) => (typedHeal?.row === `${index}:${inventory[index].name}` ? typedHeal.text : '');
  const healed = (taken: boolean | null) => { if (taken) setTypedHeal(null); };
  /** How a healing potion of the row is used at a table: its dice, the total typed (null: none the server takes), and whether the list is kept by hand. */
  const potionUse = (index: number) => {
    const expression = kit ? healingPotionOf(inventory[index]) : null;
    const text = healText(index);
    return expression ? { dice: { expression, icon: <SymbolGlyph src={carriedGlyph(inventory[index], linked[index])} />, typed: text ? typedTotal(text) : undefined }, byHand: chargeSpendChoice(live?.ammoCharges ?? 'auto') === 'roll' } : undefined;
  };

  /** Drink or use one up, and spend a charge (asking first under Suggest) or open a wand's spells: an item may do both. */
  const pressesOf = (index: number): Press[] => {
    if (!live) return [];
    const row = inventory[index];
    const link = linked[index];
    const name = row.name;
    // At a table the server uses these on somebody and counts it: a second count here would take two.
    if (kit && (usedGearOf(row) || healingPotionOf(row) || lightOf(row))) return [];
    const charges = readFeatureUses(row.charges);
    const quantity = row.quantity ?? 1;
    const ammo = live.items && (ammoKindOf(row) || (row.ammoSpent ?? 0) > 0);
    const scroll = quantity >= 1 && scrollSpellOf(row);
    const consumable = !ammo && !(scroll && campaignId) && quantity >= 1
      && (!!row.consumable || DRINKABLE.test(name) || link?.kind === 'potion' || (!charges && (link?.kind === 'scroll' || /\bscroll\b/i.test(name))));
    const presses: Press[] = [];
    if (consumable) {
      const drinks = DRINKABLE.test(name) || link?.kind === 'potion';
      presses.push({ label: `${drinks ? 'Drink' : 'Use'} ${name}`, verb: drinks ? 'Drink' : 'Use', press: () => (drinks ? live.drinkItem : live.useUpItem ?? live.drinkItem)(index, name) });
    }
    if (!charges) return presses;
    const left = charges.max - charges.used;
    const use = { label: consumable ? `Use ${name}, ${left} charge${left === 1 ? '' : 's'} left` : `Use ${name}`, verb: 'Use' as const, off: left <= 0 };
    // A roll that grows with each charge past the first, or an item whose charges go on its Cast rows: those take the charges, no "Use".
    if ((row.useRoll && row.useRollPerCharge) || (live.items?.table && itemSpellsOf(row)?.spells.length && !row.useRoll)) return presses;
    return [...presses, {
      ...use,
      asks: chargeSpendChoice(live.ammoCharges ?? 'auto') === 'ask',
      press: () => {
        // The ammunition and charges rule, as the Spend charges die follows it: auto spends, suggest asks, by hand only rolls.
        const choice = chargeSpendChoice(live.ammoCharges ?? 'auto');
        if (choice !== 'ask') return live.useItem(index, name, 1, choice === 'spend');
        setAskingUse({ index, was: JSON.stringify(row) });
      },
    }];
  };

  /** Everything a press does with the row, the first ones as its buttons. The DM's come first: they are what the DM opened it for. */
  const unpack = async (index: number, name: string) => {
    const shownName = itemDisplayName(name);
    let [before, after]: InventoryItem[][] = [[], []];
    setUnpacking(true);
    try {
      // What is in it comes from the library; one that cannot be read leaves the names.
      const library = (await client?.fetchQuery(campaignItemsQuery(campaignId)).catch(() => null)) ?? [];
      const done = await live?.addItems?.((stored) => {
        // The list may have moved since: the pack is found again by its name.
        const at = stored[index]?.name === name ? index : stored.findIndex((r) => r.name === name);
        before = stored;
        after = at < 0 ? stored : unpackPack(stored, at, library, containers);
        return after;
      });
      if (!done || after === before) return;
      toast?.(`${shownName} is unpacked.`, 'success', undefined, { label: 'Undo', onClick: () => void liveNow.current?.addItems?.((stored) => packedAgain(stored, before, after)) });
    } finally {
      setUnpacking(false);
    }
  };

  const actsOf = (index: number): RowAct[] => {
    if (!live) return [];
    const row = inventory[index];
    const link = linked[index] ?? null;
    const { name } = row;
    const quantity = row.quantity ?? 1;
    const items = live.items;
    const table = items?.table;
    const spent = row.ammoSpent ?? 0;
    const ammo = items && (ammoKindOf(row) || spent > 0);
    const attack = attackOf(name);
    const shownName = itemDisplayName(name);
    // A weapon that is reloaded or sprays fire (the campaign's `firearms` rule).
    const arms = !!kit && firearms && quantity >= 1;
    const at: RowRef = { inventoryIndex: index, expectedName: name };
    const acts: RowAct[] = [];
    if (dm) {
      const { secretBusy } = dm;
      for (const entry of dm.secrets.of(index)) {
        if (entry.kind === 'unidentified') acts.push({ id: `identify ${entry.id}`, word: 'Identify', label: `Identify ${entryName(entry)}`, run: () => setIdentifying({ entry, row: at }) });
        if (hiddenCurse(entry) && !row.curse) acts.push({ id: `reveal ${entry.id}`, word: 'Reveal', label: `Reveal the curse of ${entryName(entry)}`, disabled: secretBusy, run: () => setQuestion({
          title: 'Reveal the curse', message: `The player reads the curse of ${shownName} on the sheet from now on.`, confirm: 'Reveal', said: `The curse of ${shownName} is revealed.`,
          work: () => api.revealItemCurse(dm.campaignId, props.character.id, entry.id, at) }) });
      }
      if (row.curse && !row.curse.lifted) acts.push({ id: 'lift', word: 'Lift', label: `Lift the curse of ${shownName}`, disabled: secretBusy, run: () => setQuestion({
        title: 'Lift the curse', message: `The attunement to ${shownName} ends and it can be given up. The curse stays with the item.`, confirm: 'Lift', said: `The curse of ${shownName} is lifted.`,
        work: () => api.liftItemCurse(dm.campaignId, props.character.id, at) }) });
    }
    for (const p of pressesOf(index)) acts.push({ id: p.label, word: p.verb, label: p.label, disabled: p.off, asks: p.asks, run: p.press });
    // The server refuses a player's action here; the DM's goes through.
    const unable = kit && !dm ? unableToAct(data) : undefined;
    const expression = kit && quantity >= 1 ? healingPotionOf(row) : null;
    if (expression) {
      const { gear } = kit!;
      const suggest = chargeSpendChoice(live.ammoCharges ?? 'auto') === 'ask';
      const symbol = <SymbolGlyph src={carriedGlyph(row, link)} />;
      const potion = potionUse(index)!;
      const panel = (drink?: true) => setAskingGear({ index, was: JSON.stringify(row), drink });
      acts.push({ id: 'drink', word: 'Drink', label: `Drink ${shownName}`, disabled: gear.busy || !!unable || potion.dice.typed === null, ...(unable && { note: `${unable}: no actions. Somebody else can give you one.` }), asks: suggest, run: () => (suggest ? panel(true) : void gear.use(index, name, potion, props.character.name).then(healed)) });
      acts.push({ id: 'give', word: 'Give', label: `Give ${shownName} to someone`, disabled: gear.busy || !!unable || potion.dice.typed === null, asks: true, run: () => {
        if (!stand || suggest) return panel();
        chooseTargets({
          ...stand.ctx, source: { key: `give:${index}`, name: shownName, symbol, sheet: props.character.id },
          need: { kind: 'one' }, words: { line: 'Choose who drinks it.', done: 'Give' }, self: false, reachFt: { near: 5 }, without: () => panel(), withoutWord: 'From a list',
          send: async ([tokenId]) => {
            let error = 'It could not be sent.';
            const taken = await gear.use(index, name, { ...potion, targetTokenId: tokenId }, tokenDisplayName(useGameStore.getState().tokens[tokenId]), (text) => { error = text; });
            healed(taken);
            return taken ? { ok: true, eventIds: [] } : { ok: false, error, ...(taken === null && { cancelled: true as const }) };
          },
        });
      } });
    }
    const light = kit ? lightOf(row) : null;
    const burns = !!light && kit!.lights.lit === light;
    // The last one still burns once it is off the count.
    if (light && (quantity >= 1 || burns)) {
      const { gear, lights } = kit!;
      const act = (id: string, word: string, label: string, how: 'lit' | 'hooded' | 'out') => acts.push({ id, word, label, disabled: gear.busy || !!unable, ...(unable && id === 'light' && { note: `${unable}: no actions.` }), run: () => void gear.use(index, name, { light: how }, shownName) });
      act('light', burns ? 'Put out' : 'Light', `${burns ? 'Put out' : 'Light'} ${shownName}`, burns ? 'out' : 'lit');
      if (burns && light === 'lantern') act('hood', lights.hooded ? 'Hood up' : 'Hood down', `${lights.hooded ? 'Hood up' : 'Hood down'}: ${shownName}`, lights.hooded ? 'lit' : 'hooded');
    }
    const used = kit && quantity >= 1 && !light ? usedGearOf(row) : null;
    const asksSpend = chargeSpendChoice(live.ammoCharges ?? 'auto') === 'ask';
    if (used && usedOnOneself(used)) {
      // A climber's kit is not used up, so there is nothing to count.
      const asks = asksSpend && used !== 'climbersKit';
      acts.push({ id: 'use-self', word: 'Use', label: `Use ${shownName}`, disabled: kit!.gear.busy, asks, run: () => (asks ? setAskingGear({ index, was: JSON.stringify(row) }) : void kit!.gear.use(index, name, {}, props.character.name)) });
    } else if (used) acts.push({ id: 'use-on', word: used === 'poison' ? 'Coat a weapon' : 'Use on', label: used === 'poison' ? `Coat a weapon with ${shownName}` : `Use ${shownName} on someone`, disabled: kit!.gear.busy, asks: true, run: () => {
      const panel = () => setAskingGear({ index, was: JSON.stringify(row) });
      // Whom is chosen on the map where the panel has nothing else to ask; the panel's list stays behind "Without target".
      if (used === 'poison' || !place || asksSpend) return panel();
      chooseTargets({
        ...place.ctx, source: { key: `use:${index}`, name: shownName, symbol: <SymbolGlyph src={carriedGlyph(row, link)} />, sheet: props.character.id },
        need: { kind: 'one' }, self: true, reachFt: { near: 5 }, without: panel,
        send: async ([tokenId]) => {
          const self = tokenId === place.ctx.actorTokenId;
          let error = 'It could not be sent.';
          const taken = await kit!.gear.use(index, name, self ? {} : { targetTokenId: tokenId }, self ? props.character.name : tokenDisplayName(useGameStore.getState().tokens[tokenId]), (text) => { error = text; });
          return taken ? { ok: true, eventIds: [] } : { ok: false, error };
        },
      });
    } });
    if (quantity >= 1 && scrollSpellOf(row) && table) {
      acts.push({ id: 'read', word: 'Read', label: `Read ${name}`, loading: items!.busy === `read ${index}`, disabled: !!items!.busy, run: () => table.read(index, name) });
    }
    if (quantity >= 1 && !row.curse && live.addItems && packContentsOf(name)) acts.push({ id: 'unpack', word: 'Unpack', label: `Unpack ${shownName}`, disabled: unpacking, loading: unpacking, run: () => void unpack(index, name) });
    if (ammo) acts.push({ id: 'spend', word: 'Spend', label: `Spend one of ${name}`, disabled: quantity < 1, run: () => items!.fire(index, name) });
    if (ammo && table) acts.push({ id: 'recover', word: 'Recover', label: `Recover ${name}`, loading: items!.busy === 'recover' && !!spent, disabled: !spent || !!table.noSearch || !!items!.busy, run: () => table.recover() });
    if (arms && reloadSize(row) !== null) acts.push({ id: 'reload', word: 'Reload', label: `Reload ${shownName}`, disabled: !shotsFired(row) || kit!.gear.busy, run: () => void kit!.gear.use(index, name, { fire: 'reload' }, shownName) });
    if (arms && spraysFire(row) && row.equipped) acts.push({ id: 'spray', word: 'Spray', label: `Spray fire with ${shownName} at the creature selected on the map`, disabled: !selected || kit!.gear.busy, run: () => void kit!.gear.use(index, name, { fire: 'spray', targetTokenId: selected! }, shownName) });
    const thrown = throws ? thrownOf(index) : undefined;
    if (thrown) acts.push({ id: 'throw', word: 'Throw', label: `Throw ${name}`, run: () => throwIt(index, thrown, rollThrow(thrown)) });
    else if (onAttack && attack && row.equipped) acts.push({ id: 'attack', word: 'Attack', label: `Attack with ${name}`, run: () => onAttack(`1d20${attack.attackBonus >= 0 ? '+' : ''}${attack.attackBonus}`, attackPurpose(attack.name)) });
    if (live.markWeapon) for (const mark of weaponMarksOf(data)) if (canCarryMark(row, link, mark)) acts.push({ id: mark, word: MARK_NAMES[mark], label: `${MARK_NAMES[mark]}: ${name}`, on: !!row[mark], run: () => live.markWeapon!(index, name, mark, !row[mark]) });
    // Attuning may put the item on and giving it up may take it off: in a fight that is charged as any change of equipment.
    const attuneCost = (from: ItemRef | null, pick: ItemRef | null) => {
      try {
        const change = equipChangeOf(inventory, pickAttuned(data, from, pick, { overrule: true }).inventory ?? []);
        return change ? live.equipFoot?.([change]) : undefined;
      } catch { return undefined; }
    };
    if (row.attuned) acts.push({ id: 'unattune', word: 'Unattune', label: `Unattune ${name}`, note: attuneCost({ index, name }, null), run: () => { answered(name, true); live.pickEquipment('attuned', { index, name }, null); } });
    if (row.requiresAttunement && !row.attuned) acts.push({ id: 'attune', word: 'Attune', label: `Attune to ${name}`, note: attuneCost(null, { index, name }), run: () => { answered(name, true); live.pickEquipment('attuned', null, { index, name }); } });
    return acts;
  };

  /** What stands in a row's menu alone. The owner may ask about any item: that one can be asked about tells nothing of it. */
  const menuActsOf = (index: number): MenuItem[] => {
    const row = inventory[index];
    const shownName = itemDisplayName(row.name);
    const at: RowRef = { inventoryIndex: index, expectedName: row.name };
    if (!kit) return [];
    // In the player preview the row stands as the player has it, off: a press would ask in the DM's name.
    if (!dm) return [{ kind: 'command', id: 'ask', label: `Ask ${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}`, disabled: kit.gear.busy || previewing, ...(previewing && { note: PREVIEW_OFF }), run: () => void kit.gear.ask(index, row.name) }];
    const characterId = props.character.id;
    const entries = dm.secrets.of(index);
    // Of several entries of one name each is changed by its own id; the server refuses to guess.
    const curses: Array<{ target: CurseRef; start: ItemCurse | null; of: string }> = row.curse
      ? [{ target: at, start: { text: row.curse.text, bindsAttunement: row.curse.bindsAttunement, bindsWearing: row.curse.bindsWearing, revealOn: 'dm' }, of: '' }]
      : entries.length > 0 ? entries.map((e) => ({ target: { secretId: e.id }, start: hiddenCurse(e), of: entries.length > 1 ? ` of ${entryName(e)}` : '' })) : [{ target: at, start: null, of: '' }];
    return [
      ...curses.map(({ target, start, of }, i): MenuItem => ({ kind: 'command', id: `curse ${i}`, label: `${start ? 'Change curse' : 'Curse'}${of}`, run: () => setCursing({ name: shownName, target, start, shown: !!row.curse }) })),
      ...curses.filter(({ start }) => start).map(({ target, of }, i): MenuItem => ({ kind: 'command', id: `uncurse ${i}`, label: `Remove curse${of}`, tone: 'danger', run: () => setQuestion({
        title: 'Remove the curse', message: `${shownName} is cursed no more. This cannot be undone.`, confirm: 'Remove', said: `The curse of ${shownName} is removed.`,
        work: () => api.removeItemCurse(dm.campaignId, characterId, target) }) })),
      ...entries.filter((e) => e.kind === 'unidentified').map((e): MenuItem => ({ kind: 'command', id: `forget ${e.id}`, label: `Forget ${entryName(e)}`, tone: 'danger', run: () => askForget(e) })),
    ];
  };
  const askForget = (entry: ItemSecretEntry) => setQuestion({
    title: 'Forget the item', confirm: 'Forget', said: `${entryName(entry)} is forgotten.`,
    message: entry.kind === 'curse' ? `The hidden curse of ${entryName(entry)} is forgotten. This cannot be undone.`
      : `What ${itemDisplayName(entry.visibleName)} truly is, ${entryName(entry)}, is forgotten. The sheet stays as the player knows it. This cannot be undone.`,
    work: () => api.forgetItemSecret(dm!.campaignId, props.character.id, entry.id),
  });

  /** Whether a closed row shows its quantity at its end; where it does not, the opened row does. An attuned row never. */
  const counts = (group: GroupId, index: number) => group !== 'attuned'
    && (group === 'carried' ? quantityInRow(inventory[index], linked[index] ?? null, attacks) : (inventory[index].quantity ?? 1) !== 1);

  const quantityControl = (index: number, className: string) => {
    const { name, quantity = 1 } = inventory[index];
    return live?.setItemQuantity
      ? <span className={className}><QuantitySelect value={quantity} onOpen={() => { opened.current = { rows: inventory }; }} aria-label={`Quantity of ${name}`}
          onChange={(n) => {
            const seen = seenAtOpening(index);
            // A second number typed goes by the row the first one left.
            opened.current = null;
            if (seen) live.setItemQuantity!(index, seen.row.name, n, seen);
            else live.setItemQuantity!(index, name, n);
          }} /></span>
      : <span className="text-base font-semibold text-ink tabular-nums">{quantity}</span>;
  };

  const facts = (group: GroupId, index: number): SheetFact[] => {
    const row = inventory[index];
    const link = linked[index];
    const weapon = weaponFacts(row, link, attacks);
    const out: SheetFact[] = [];
    const spell = pickedScrollSpell(row);
    if (spell) out.push({ icon: <WandSparkles aria-hidden="true" />, label: 'Spell', value: <span className={VALUE_WORD}><CastSymbol name={spell} className={cn('mr-1.5 inline-block size-3.5', ICON_ON_CAPS_14)} />{spell}</span> });
    const rarity = link?.rarity ?? row.rarity;
    if (rarity) out.push({ icon: <Sparkles aria-hidden="true" />, label: 'Rarity', value: <span className="capitalize">{rarity}</span> });
    if (weapon) {
      // The sketch's facts carry the 14 px damage symbol, rows the 18 px one.
      const factDice = (text: string) => <span className="[&_[role=img]>svg]:size-3.5!">{metaNodes([{ text, damageType: weapon.damageType }])[0]}</span>;
      if (weapon.damage) out.push({ icon: <Sword aria-hidden="true" />, label: 'Damage', value: factDice(weapon.damage) });
      if (weapon.versatile) out.push({ icon: <VersatileSymbol aria-hidden="true" />, label: 'Versatile', value: factDice(weapon.versatile) });
      // Also for a weapon still in the pack: the Attacks list shows only those in hand.
      if (weapon.properties.length) out.push({ icon: <Info aria-hidden="true" />, label: 'Properties', value: weapon.properties.join(', ') });
    } else {
      const ac = armorClassOf(placeFact(row, link));
      if (ac) out.push({ icon: <ShieldHalf aria-hidden="true" />, label: 'Armor Class', value: ac });
    }
    const load = loadOf(index);
    if (load) out.push({ icon: <Weight aria-hidden="true" />, label: 'Holds', value: `${pounds(load.weight)} of ${pounds(load.capacity)}` });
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
      // An item that never recharges has no line for it, as the old row.
      if (charges.recharge !== 'none') out.push({ icon: <FlameKindling aria-hidden="true" />, label: 'Recharge', value: <span>{rolled ? metaNodes([{ text: rolled }])[0] : 'All charges'} at {when}</span> });
    }
    if (row.value) out.push({ icon: <Coins aria-hidden="true" />, label: 'Value', value: <Price costCp={Math.round(row.value * 100)} around={20} exact /> });
    // A quantity nothing changes is a fact like any other.
    const quantity = row.quantity ?? 1;
    if (!counts(group, index) && !live?.setItemQuantity && quantity !== 1) out.push({ icon: <Hash aria-hidden="true" />, label: 'Quantity', value: quantity });
    if (link?.requiresAttunement && link.attunementNote) out.push({ icon: <Info aria-hidden="true" />, label: 'Attunement', value: `Requires attunement ${link.attunementNote}.` });
    if (row.requiresAttunement || row.attuned) out.push({ icon: <FlameKindling aria-hidden="true" />, label: row.attuned ? 'Unattune' : 'Attune', value: 'Takes a short rest.' });
    return out;
  };

  /** The buttons and selects of an opened row with what each needs said: `first` above the facts, `actions` below them. */
  const actions = (group: GroupId, index: number): { first?: ReactNode; actions?: ReactNode } => {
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
    const itemSpells = live ? itemSpellsOf(row) : undefined;
    const spells = table ? itemSpells?.spells ?? [] : [];
    // At a table a wand's spell is cast, told to the server, never its bare dice.
    const scales = !!live && !!charges && !!row.useRoll && !!row.useRollPerCharge && !spells.some((spell) => spell.perCharge);
    const max = chargesOf(row);
    const left = max ? max.max - max.used : 0;
    const { spots, current } = spotsOf(inventory, index, linked, attacks);
    // A row whose item changed since the question was asked shows its buttons again.
    const usesAsk = askingUse?.index === index && askingUse.was === JSON.stringify(row);
    const gearAsk = !!kit && askingGear?.index === index && askingGear.was === JSON.stringify(row);
    const castAsk = askingCast?.index === index && askingCast.was === JSON.stringify(row) ? askingCast.spell : null;
    const acts = actsOf(index);
    const potion = quantity >= 1 && !(kit && !dm && unableToAct(data)) ? potionUse(index) : undefined;
    // Without the row's menu (a sheet whose rows are not changed) every button stands here.
    const buttons: ReactNode[] = (canChange ? acts.slice(0, BUTTONS_SHOWN) : acts).map((a) => (
      <Button key={a.id} variant={a.on ? 'primary' : 'soft'} aria-pressed={a.on} aria-label={a.label} aria-describedby={a.note ? `${noteId}-${a.id}` : undefined} disabled={a.disabled} loading={a.loading} onClick={a.run}>{a.word}</Button>
    ));
    const costs = (canChange ? acts.slice(0, BUTTONS_SHOWN) : acts).filter((a) => a.note);

    const choose = (value: string) => {
      const picked = (opened.current?.spots ?? spots).find((s) => s.value === value);
      if (!picked) return;
      const spot = { ...picked, from: refSeen(picked.from), pick: refSeen(picked.pick) };
      setAskingPlace(null);
      if (spot.pick && live!.equipSlots === 'suggest' && pickConflict(inventory, spot.place, spot.from, spot.pick)) setAskingPlace({ index, spot: { ...spot, from: refAsked(spot.from), pick: refAsked(spot.pick) } });
      else live!.pickEquipment(spot.place, spot.from, spot.pick);
    };
    const notes = row.notes && (link ? row.notes : noSemicolons(row.notes));
    // What is pressed stands first, its note under it, then the quantity (Robin 23.12.). With nothing to press, under Place.
    const pressed = [
      usesAsk && <SpendAsk key="ask-use" count={1} onBack={() => { answered(name); setAskingUse(null); }}
        onAnswer={(spend) => { answered(name, spend); setAskingUse(null); live!.useItem(index, name, 1, spend); }} />,
      castAsk && (
        <SpendAsk key="ask-cast" count={castAsk.charges} without="Just cast" onBack={() => { answered(name); setAskingCast(null); }}
          onAnswer={(spend) => { answered(name, spend); setAskingCast(null); table!.cast(index, name, castAsk.name, spend, castAsk.perCharge && castAsk.charges); }} />
      ),
      gearAsk && (
        <GearPanel key="ask-gear" row={row} drink={askingGear.drink} inventory={inventory} character={props.character} busy={kit.gear.busy} own={kit.own} suggest={chargeSpendChoice(live!.ammoCharges ?? 'auto') === 'ask'}
          onBack={() => { answered(name); setAskingGear(null); }}
          onUse={(how, onWhom) => void kit.gear.use(index, name, { ...how, ...(askingGear.bonus && { slot: 'bonus' as const }), ...potionUse(index) }, onWhom).then((taken) => { healed(taken); if (taken) { answered(name, true); setAskingGear(null); } })} />
      ),
      // A sheet whose rows are not changed has no row menu: its area is a button of its own.
      !canChange && areaOf(index) && <div key="area" className="relative z-10 flex"><PlaceAreaButton area={areaOf(index)!.aoe} hint={areaOf(index)!.hint} /></div>,
      // Over the quantity's tap area, which reaches up to it on touch.
      buttons.length > 0 && !usesAsk && !gearAsk && (
        <div key="buttons" className="relative z-10 flex flex-wrap gap-2">
          {buttons}
          {potion && <span className="ml-auto w-20"><TotalField label={`Total of ${itemDisplayName(name)}`} value={healText(index)} onChange={(text) => setTypedHeal({ row: `${index}:${name}`, text })} invalid={potion.dice.typed === null} /></span>}
        </div>
      ),
      potion && !gearAsk && <Hint key="typed">{potion.dice.typed === null ? TOTAL_WRONG : `${kit?.typesDice ? '' : 'Real dice? '}Type what the potion heals.`}</Hint>,
      !usesAsk && !gearAsk && costs.length > 0 && <Fragment key="costs">{costs.map((a) => <Hint key={a.id} id={`${noteId}-${a.id}`}>{a.note}</Hint>)}</Fragment>,
      spells.length > 0 && !castAsk && (
        <ul key="spells" aria-label={`Spells of ${name}`}>
          {spells.map((spell) => (
            <ItemSpellRow key={spell.name} item={name} spell={spell} left={left} loading={items!.busy === `cast ${index} ${spell.name}`} disabled={!!items!.busy}
              onCast={(spent) => (chargeSpendChoice(live!.ammoCharges ?? 'auto') === 'ask' && spent ? setAskingCast({ index, was: JSON.stringify(row), spell: { ...spell, charges: spent } }) : table!.cast(index, name, spell.name, undefined, spell.perCharge && spent))} />
          ))}
        </ul>
      ),
      // What the die below casts and the DC to save against it: its Cast rows are left out.
      scales && !spells.length && itemSpells?.saveDc !== undefined && (
        <Hint key="scales-save">
          {itemSpells.spells.map((spell) => <Fragment key={spell.name}><span className="whitespace-nowrap"><CastSymbol name={spell.name} className={cn('mr-1 inline-block size-4', ICON_ON_CAPS_16)} />{spell.name}</span>, </Fragment>)}
          save <DcPart save dc={itemSpells.saveDc} />.
        </Hint>
      ),
      scales && <ChargeSpend key="scales" item={row} index={index} charges={charges!} live={live!} />,
    ].filter(Boolean);
    const under = pressed.length > 0;
    const quantityLine = !!live?.setItemQuantity && !counts(group, index) && (
      <div key="quantity" className={cn('flex min-h-11 items-center justify-between gap-3', under && UNDER_PRESS, !under && spots.length > 0 && '-mt-3', !under && !link && !notes && INK_END)}>
        <span className={cn(CAP, 'font-semibold')}>Quantity</span>
        {quantityControl(index, '-mr-2 flex [&_[role=combobox]]:text-sm! pointer-coarse:[&_[role=combobox]]:text-base! [&_[role=combobox]]:text-ink-secondary! [&_[role=combobox]_svg]:size-3.5!')}
      </div>
    );
    const first = [
      row.curse && <ShownCurse key="curse" curse={row.curse} />,
      !!dm?.secrets.of(index).length && <div key="secrets" className="flex flex-col gap-3"><SecretNotes entries={dm.secrets.of(index)} /></div>,
      ...pressed,
      // The link's own box is lower than the words around it: the margin keeps its ink off what follows.
      live && charges && !scales && <div key="charges-hint" className="mb-1"><AutomationHint ruleKey="ammoCharges">{chargesHint(live.ammoCharges ?? 'auto')}</AutomationHint></div>,
      scroll && <Hint key="scroll">{table ? 'A spell above the highest slot takes an ability check, and a failed one loses the scroll.' : campaignId ? 'Read it at the table.' : 'Whether you can read it is up to the table.'}</Hint>,
      firearms && reloadSize(row) !== null && <Hint key="loaded">{`${Math.max(0, reloadSize(row)! - shotsFired(row))} of ${reloadSize(row)} shots loaded.`}</Hint>,
      ammo && spent > 0 && <Hint key="ammo">{`${spent} spent, ${Math.floor(spent / 2)} to recover.`}{table?.noSearch ? ` ${table.noSearch}` : ''}</Hint>,
      ammo && !spent && table && <Hint key="ammo-none">Nothing spent to recover yet.</Hint>,
      under && quantityLine,
    ].filter(Boolean);
    const rest = [
      live && spots.length > 0 && (
        // With nothing under it (no text, no source), the row ends on its words.
        <div key="place" className={cn('flex min-h-11 items-center justify-between gap-3', !link && !notes && INK_END)}>
          <span className={cn(CAP, 'font-semibold')}>Place</span>
          <Select aria-label={`Place of ${name}`} value={current} note={live.equipFoot?.(footKinds(spots, inventory))}
            optionLine={(value) => {
              const spot = spots.find((s) => s.value === value);
              return spot?.pick ? takeOffCost(inventory, pickConflict(inventory, spot.place, spot.from, spot.pick), live.equipFoot) : undefined;
            }}
            onOpen={() => { opened.current = { rows: inventory, spots }; }} onChange={(e) => choose(e.target.value)} className="-mr-2 w-auto gap-1.5! text-sm text-ink-secondary! [&_svg]:size-3.5!">
            {spots.map((spot) => <option key={spot.value} value={spot.value}>{spot.label}</option>)}
          </Select>
        </div>
      ),
      !under && quantityLine,
      canChange && holdersOf(index).length > 0 && (
        <div key="kept" className="flex min-h-11 items-center justify-between gap-3">
          <span className={cn(CAP, 'font-semibold')}>Kept in</span>
          <Select aria-label={`${name} is kept in`} value={holdersOf(index).find((h) => h.toLowerCase() === row.containedIn?.trim().toLowerCase()) ?? ''}
            onChange={(e) => void live!.changeItem!(index, row, { ...row, containedIn: e.target.value || undefined })}
            className="-mr-2 w-auto gap-1.5! text-sm text-ink-secondary! [&_svg]:size-3.5!">
            <option value="">Nothing</option>
            {holdersOf(index).map((holder) => <option key={holder} value={holder}>{holder}</option>)}
          </Select>
        </div>
      ),
      // The text stands here, not in `details.text`: the shared row puts that in a <p>, which the library's Markdown may not be in.
      (notes || link) && <div key="text" className="empty:hidden last:[text-box:trim-end_cap_alphabetic]">{notes && <p>{notes}</p>}{link && <ItemText campaignId={campaignId} item={link} />}</div>,
      link && libraryChanged(row, link) && <div key="changed"><LibraryChangedNotice name={name} /></div>,
    ].filter(Boolean);
    const column = (all: ReactNode[]) => (all.length ? <div className="flex flex-col gap-3">{all}</div> : undefined);
    return { first: column(first), actions: column(rest) };
  };

  /** The row's area on the map, where there is one; it spends no charge: Use does. */
  const areaOf = (index: number) => {
    const row = inventory[index];
    return row && areaCampaign && areaSpells.data && makesArea(row.name) ? itemAreaAoE(row.name, areaSpells.data, carriedSymbol(row, linked[index] ?? null)) : null;
  };

  /** What a potion heals at a table, in place of the list's bare die. */
  const healParts = (row: InventoryItem): ReactNode[] => {
    const expression = kit ? healingPotionOf(row) : null;
    return expression ? [`Heals ${expression.replace(/\s*([+-])\s*/g, ' $1 ')}`] : [];
  };

  /** A light that burns, and how long it still does where the campaign counts the time; one never lit says nothing. */
  const lightParts = (row: InventoryItem): ReactNode[] => {
    const light = kit ? lightOf(row) : null;
    if (!light) return [];
    const { lit, left } = kit!.lights;
    const minutes = left[light];
    const whole = GEAR_LIGHTS[light === 'lantern' ? 'hoodedLantern' : light].hours * 60;
    return [...(lit === light ? ['Lit'] : []), ...(minutes !== undefined && (lit === light || minutes < whole) ? [leftWords(minutes)] : [])];
  };

  // Each row's place on the tab, for the ones under the screen to come after the first (Later). Not in one column, where a jump
  // to a block further down needs the heights above it.
  const places = props.column ? [] : [...groups.held, ...groups.attuned, ...carried];
  const renderRow = (group: GroupId, index: number) => <Later key={`${group}:${index}`} index={Math.max(0, places.indexOf(index))}>{() => drawRow(group, index)}</Later>;
  const drawRow = (group: GroupId, index: number) => {
    const row = inventory[index];
    const link = linked[index] ?? null;
    const rowKey = `${group}:${index}`;
    const open = openRow.key === rowKey;
    const name = row.name;
    // Only the amount stands at a closed row's end; what is pressed is in the opened row (Robin 23.12.).
    const more = open && canChange;
    const amount = counts(group, index) && quantityControl(index, cn('slot-quantity [&_[role=combobox]]:font-semibold! [&_[role=combobox]_svg]:size-3.5!', !more && 'mr-[calc(.25rem_-_.5rem_-_var(--chevron-ink-in))]!'));
    // The menu's 44 px hang over the title line, so an opened row is as tall as without it.
    const trailing = more ? (
      <>
        {amount}
        <span className="-my-2 -mr-2 flex"><RowMore name={itemDisplayName(name)} menuKey={rowKey} open={menu?.key === rowKey} onPress={toggleMenu} /></span>
      </>
    ) : amount;
    return (
      <SheetRow
        key={rowKey}
        menuKey={canChange ? rowKey : undefined}
        symbol={<SymbolGlyph src={carriedGlyph(row, link)} />}
        tone={DRINKABLE.test(name) || link?.kind === 'potion' ? 'helps' : undefined}
        title={itemDisplayName(name)}
        warnings={warningsOf(group, index)}
        parts={[...lightParts(row), ...healParts(row), ...imbuedPart(row), ...(open ? [] : scrollPart(row)), ...partNodes(row, rowParts(group, inventory, index, link, { showWeight, open }).filter((part) => !kit || !healingPotionOf(row) || part.text !== row.useRoll))]}
        dim={core.onOwnPage && group !== 'carried'}
        trailing={trailing || undefined}
        open={open}
        onToggle={() => openRow.toggle(rowKey)}
        details={open ? {
          facts: facts(group, index),
          ...actions(group, index),
          // The SRD by its short name, as the sketch and the Spells tab write it.
          source: link ? (link.source === 'srd' && (link.campaignId === null || link.baseItemId) ? 'SRD 5.1' : itemSourceTitle(link, sources.titles)) : undefined,
        } : {}}
      />
    );
  };

  /** Fast Hands (SRD 5.1): the same use as the bonus action, before the action is gone (after that the server moves it there by itself). */
  const bonusActsOf = (index: number): MenuItem[] => {
    if (!fastHands || !combatant) return [];
    const { name, quantity = 1 } = inventory[index];
    const spent = !!combatant.economy?.bonus && standardActions !== 'manual';
    const off = { disabled: spent || previewing, ...((spent || previewing) && { note: previewing ? PREVIEW_OFF : 'The bonus action is used this turn.' }) };
    const acts: MenuItem[] = [];
    if (kit && quantity >= 1 && usedGearOf(inventory[index]) === 'poison') acts.push({ id: 'coat-bonus', kind: 'command', label: 'Coat as a bonus action', ...off, run: () => {
      setAskingGear({ index, was: JSON.stringify(inventory[index]), bonus: true });
      if (openRow.key !== menu!.key) openRow.toggle(menu!.key);
    } });
    const thrown = (props.realDice ? aim : place) && throws && carriedFlask(data, name)?.index === index ? thrownOf(index) : undefined;
    if (thrown) acts.push({ id: 'throw-bonus', kind: 'command', label: 'Throw as a bonus action', ...off, run: () => throwIt(index, thrown, rollThrow(thrown), true) });
    return acts;
  };

  /** A change to the option in an item, said when it is done or refused. */
  const run = <T,>(work: Promise<T>, said: (answer: T) => string) => void work.then((answer) => toast?.(said(answer), 'success'), (error: unknown) => toast?.(sentence(apiErrorText(error) ?? 'It could not be saved.'), 'error'));
  /** Put in, naming the items whose option that ends: the limit's oldest. */
  const putIn = (feature: string, option: string, { index, name }: { index: number; name: string }) => {
    const before = givers.find((c) => c.feature === feature)?.imbue?.items ?? [];
    run(choices!.imbue({ feature, option, item: { index, name } }), ({ imbue }) => {
      const lost = before.filter((b) => b.index !== index && b.option !== option && !imbue?.items.some((a) => a.option === b.option));
      return [`Put into ${itemDisplayName(name)}.`, ...lost.map((b) => `${itemDisplayName(b.item)} has lost its option.`)].join(' ');
    });
  };
  /** The option in an item (artificer infusions and the like): put in, or taken out again. */
  const imbueActsOf = (index: number): MenuItem[] => {
    const { name } = inventory[index];
    const held = readImbued(inventory[index]);
    const off = { disabled: previewing, ...(previewing && { note: PREVIEW_OFF }) };
    return [
      ...(givers.length > 0 ? [{ id: 'imbue', kind: 'command' as const, label: 'Put an option in', ...off, run: () => setImbuing({ index, name }) }] : []),
      ...(held && choices ? [{ id: 'imbue-out', kind: 'command' as const, label: `Take ${held.name} out`, ...off, run: () => run(choices.imbue({ feature: held.feature, option: held.option }), () => `${held.name} is out of ${itemDisplayName(name)}.`) }] : []),
    ];
  };

  const menuIndex = menu ? Number(menu.key.split(':')[1]) : -1;
  const menuRow = menuList.rows[menuIndex];
  // Only while the row is the one the menu was opened on: what they do goes by the list as it is now.
  const sameRow = !!menu && !!menuRow && inventory[menuIndex]?.name === menuRow.name;
  const menuActs = canChange && menu && sameRow ? [
    ...actsOf(menuIndex).slice(BUTTONS_SHOWN).map((a): MenuItem => ({ kind: 'command', id: a.id, label: a.word, note: a.note, disabled: a.disabled || a.loading, checked: a.on, run: () => { if (a.asks && openRow.key !== menu.key) openRow.toggle(menu.key); a.run(); } })),
    ...bonusActsOf(menuIndex),
    ...imbueActsOf(menuIndex),
    ...menuActsOf(menuIndex),
  ] : [];
  const area = sameRow ? areaOf(menuIndex) : null;
  const placeArea: MenuItem[] = area ? [{ kind: 'command', id: 'place-area', label: 'Place area', note: area.hint, run: () => requestSpellArea(area.aoe) }] : [];
  const isDanger = (item: MenuItem) => item.kind === 'command' && item.tone === 'danger';
  const menuItems: MenuItem[] = !menu || !menuRow || !canChange ? [] : [
    ...menuActs.filter((item) => !isDanger(item)),
    ...placeArea,
    { kind: 'command', id: 'edit', label: 'Edit', run: () => setEditing({ index: menuIndex, start: menuRow, seen: seenRow(menuList.rows, menuIndex) }) },
    ...menuActs.filter(isDanger),
    { kind: 'command', id: 'remove', label: 'Remove', tone: 'danger', run: () => setRemoving({ index: menuIndex, name: menuRow.name, key: menu.key, seen: seenRow(menuList.rows, menuIndex) }) },
  ];

  /** The library's picker, the window over one row and the question before a row goes. */
  const windows = (): ReactNode => (
    <>
      {choices && imbuing && inventory[imbuing.index]?.name === imbuing.name && (
        <ImbueWindow choices={givers} item={itemDisplayName(imbuing.name)} onClose={() => setImbuing(null)}
          onPick={(feature, option) => putIn(feature, option, imbuing)} />
      )}
      {menu && menuRow && (
        <ScenesMenu key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`} label={`More for ${itemDisplayName(menuRow.name)}`} sheetTitle={itemDisplayName(menuRow.name)} asPanel items={menuItems} opened={menu} align={menu.align} onClose={() => setMenu(null)} />
      )}
      {library && campaignId && live?.addItems && <ItemLibrary inventory={inventory} campaignId={campaignId} addItems={live.addItems} onClose={() => setLibrary(false)} />}
      {editing === 'new' && live?.addItems && (
        <ItemWindow title="Add item" done="Add" start={NEW_ITEM} campaignId={campaignId} onClose={() => setEditing(null)}
          onSave={(item) => live.addItems!((stored) => [...stored, item])} />
      )}
      {editing && editing !== 'new' && live?.changeItem && (
        <ItemWindow title="Edit item" done="Save" start={editing.start} campaignId={campaignId} onClose={() => setEditing(null)}
          onSave={(item) => (JSON.stringify(item) === JSON.stringify(editing.start) ? Promise.resolve(true) : live.changeItem!(editing.index, editing.start, item, editing.seen))} />
      )}
      {dm && identifying && <IdentifyWindow {...identifying} campaignId={dm.campaignId} characterId={props.character.id} refetch={dm.secrets.refetch} onClose={() => setIdentifying(null)} />}
      {dm && cursing && <CurseWindow {...cursing} campaignId={dm.campaignId} characterId={props.character.id} refetch={dm.secrets.refetch} onClose={() => setCursing(null)} />}
      <ConfirmDialog
        isOpen={!!dm && question !== null}
        variant="quiet"
        icon={question?.confirm === 'Reveal' || question?.confirm === 'Lift' ? Skull : undefined}
        title={question?.title ?? ''}
        message={question?.message ?? ''}
        confirmLabel={question?.confirm}
        onCancel={() => setQuestion(null)}
        onConfirm={() => {
          const { work, said } = question!;
          setQuestion(null);
          dm!.changeSecret(work, said);
        }}
      />
      <ConfirmDialog
        isOpen={removing !== null}
        icon={Trash2}
        title="Remove item"
        message={`Remove "${itemDisplayName(removing?.name ?? '')}" from the inventory? This cannot be undone.`}
        confirmLabel="Remove"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const gone = removing!;
          setRemoving(null);
          // The rows below move up: the opened one would be another item's.
          if (openRow.key === gone.key) openRow.toggle(gone.key);
          const key = openRow.key;
          const [group, at] = key?.split(':') ?? [];
          void live?.removeItem?.(gone.index, gone.name, gone.seen).then((saved) => {
            // An opened row below it moved up by one, and its mark with it, unless another was opened meanwhile.
            if (saved && key && Number(at) > gone.index && openRowNow.current.key === key) openRowNow.current.toggle(`${group}:${Number(at) - 1}`);
          });
        }}
      />
    </>
  );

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
      <div ref={placeBar} tabIndex={-1} role="group" aria-label={`Place of ${row.name}`} data-equip-confirm="" className="sticky bottom-0 z-20 flex flex-none flex-col gap-4 border-t border-hairline bg-fill p-4 outline-none"
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); answered(row.name); setAskingPlace(null); } }}>
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary [&>svg]:size-5">
            <SymbolGlyph src={carriedGlyph(row, linked[index])} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <p role="alert" className={cn(CAP, 'text-base font-semibold text-ink')}>{`${conflict.reason[0].toUpperCase()}${conflict.reason.slice(1)}`}</p>
            {line && <p className={cn(CAP, 'text-sm text-ink-muted')}>{line}</p>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="primary" className="rounded-[10px]! text-sm! font-semibold!" onClick={() => { answered(row.name, true); setAskingPlace(null); live.pickEquipment(spot.place, spot.from, spot.pick, true); }}>
            {conflict.takeOff.length ? `Take off ${conflict.takeOff.map((t) => t.name).join(' and ')}` : 'One hand'}
          </Button>
          <Button variant="soft" className="bg-fill-on!" onClick={() => { answered(row.name); setAskingPlace(null); }}>Cancel</Button>
        </div>
      </div>
    );
    return foot ? createPortal(bar, foot) : bar;
  };

  // Wide, the purse stands in the top row: there in the tab order too. Keyed, so that a turned screen only moves it.
  const purse = (
    <RowGroup key="purse" as="div" data-inventory-group="purse" title="Purse">
      <Purse currency={data.currency ?? { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 }} live={live} />
    </RowGroup>
  );

  return (
    // An opened row's box is ink of its own: the sketch keeps 16 px from a head's words to it and 28 px from it to the next head.
    // The coins' letters are tinted by metal, as the sketch writes them.
    <div ref={setRoot} {...menuHandlers} data-inventory-tab="" className="[&_.group-head+[data-open]]:mt-4 [&_[data-open]:last-child]:mb-7 [&_.bg-coin-gp]:text-[rgb(40_28_6)] [&_.bg-coin-sp]:text-[rgb(30_30_36)] [&_.bg-coin-pp]:text-[rgb(30_30_36)] [&_.bg-coin-cp]:text-[rgb(40_20_8)]">
      {core.onOwnPage && core.held && <Hint>{`Worn and held items are out of use until you revert from ${core.held.name}.`}</Hint>}
      <p role="status" className={cn('text-sm text-ink-muted', live?.equipNote && 'mt-3')}>{live?.equipNote}</p>
      {!inventory.length && !live?.addItems && <Hint className="mt-4">No items.</Hint>}
      {groups.held.length > 0 && (
        <RowGroup as="div" data-inventory-group="worn" title="Worn and held" className={cn(core.onOwnPage && OUT_OF_USE)}>
          {groups.held.map((index) => renderRow('held', index))}
        </RowGroup>
      )}
      {(groups.attuned.length > 0 || attunable.length > 0) && (
        <RowGroup
          as="div"
          data-inventory-group="attuned"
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
                  note={groups.attuned.length >= attunementMax ? 'Limit reached.' : live!.equipFoot?.(attunable.map((i) => equipKindOf(inventory[i])).filter((kind) => kind === 'worn'))}
                  onOpen={() => { opened.current = { rows: inventory }; }}
                  optionIcon={(v, closed) => (v === '' ? null : <SymbolGlyph src={carriedGlyph(inventory[Number(v)]!, linked[Number(v)] ?? null)} className={closed ? 'size-3.5' : 'size-4'} />)}
                  onChange={(e) => { if (e.target.value === '') return; const index = Number(e.target.value); live!.pickEquipment('attuned', null, refSeen({ index, name: (opened.current?.rows ?? inventory)[index].name })); }}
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
      {props.wide && purse}
      {(carried.length > 0 || !!live?.addItems) && (
        <RowGroup as="div" data-inventory-group="carried">
          <CarriedHead
            sort={sort}
            showWeight={showWeight}
            onSort={setSort}
            weight={showWeight && (capacity
              ? <span title={`Push, drag or lift ${capacity.pushDragLift} lb.`}>{`${total} / ${capacity.carry} lb`}</span>
              : pounds(total))}
          />
          {carried.map((index) => renderRow('carried', index))}
          {/* Its last piece has left the list and it still burns: put out from here. */}
          {kit?.lights.lit && live && !inventory.some((row) => lightOf(row) === kit.lights.lit) && (
            <SheetRow symbol={<SymbolGlyph src={carriedGlyph({ name: kit.lights.lit })} />} title={kit.lights.lit[0].toUpperCase() + kit.lights.lit.slice(1)} parts={lightParts({ name: kit.lights.lit })}
              trailing={<SheetRowButton aria-label={`Put out the ${kit.lights.lit}`} disabled={kit.gear.busy} onClick={() => void kit.gear.use(-1, kit.lights.lit!, { light: 'out' }, '')}>Put out</SheetRowButton>} />
          )}
          {live?.addItems && (
            <AddItemRow inventory={inventory} onPress={() => (campaignId ? setLibrary(true) : setEditing('new'))}
              onHand={campaignId ? () => setEditing('new') : undefined} />
          )}
        </RowGroup>
      )}
      {dm?.secrets.failed && <Hint role="alert" className="mt-4">The hidden notes on these items could not be read. Open the sheet again.</Hint>}
      {dm && <LostItems entries={dm.secrets.lost} onIdentify={(entry) => setIdentifying({ entry, row: null })} onForget={askForget} />}
      {!props.wide && purse}
      {asking()}
      {windows()}
    </div>
  );
};

/** The rows with what the campaign's table does with them. Mounted at a table alone. */
const AtTable: FC<TabProps & { inventory: InventoryItem[]; linked: Linked[]; campaign: Campaign; isDm: boolean; socket: typeof socketClient }> = ({ campaign, isDm, socket, ...tab }) => {
  const { character } = tab.props;
  const { showToast } = useToast();
  const asked = useAskRoll();
  const typesDice = tab.props.realDice || campaign.automation?.dice === 'table';
  const gear = useTableItems(socket, character.id, typesDice ? asked.total : undefined);
  const lights = useLights(socket, character.id);
  const secrets = useItemSecrets(isDm ? { campaignId: campaign.id, characterId: character.id } : null, socket, tab.inventory);
  const { busy: secretBusy, change } = useSecretChange(secrets.refetch);
  const own = isDm ? null : new Set((campaign.characters ?? []).filter((c) => c.userId === character.userId).map((c) => c.id));
  return <>{asked.dialog}<Inventory {...tab} kit={{ campaignId: campaign.id, isDm, own, gear, lights, secrets, secretBusy, typesDice, changeSecret: (work, said) => void change(work, () => showToast(said, 'success')) }} /></>;
};

const NO_ITEMS: InventoryItem[] = [];

const InventoryTab: FC<TabProps> = (tab) => {
  const inventory = tab.data.inventory ?? NO_ITEMS;
  const { campaign, userRole } = useOptionalCampaign() ?? {};
  const socket = useOptionalWebSocket()?.socket;
  const { character } = tab.props;
  const previewing = useTableChrome((s) => s.playerPreview);
  // The DM's, or the owner's, whose controls the sheet has (`live`): a reader and a spectator get the rows alone.
  const atTable = !!tab.live && !!socket && !!campaign && campaign.id === character.campaignId && (userRole === CampaignRole.GM || userRole === CampaignRole.PLAYER);
  return (
    <WithLinkedItems campaignId={tab.props.character.campaignId ?? null} rows={inventory}>
      {(linked) => (atTable
        ? <AtTable {...tab} inventory={inventory} linked={linked} campaign={campaign} isDm={userRole === CampaignRole.GM && !previewing} socket={socket} />
        : <Inventory {...tab} inventory={inventory} linked={linked} />)}
    </WithLinkedItems>
  );
};

export default InventoryTab;
