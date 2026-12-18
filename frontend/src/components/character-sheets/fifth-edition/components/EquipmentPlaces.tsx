// Added for Mistwarden on 2026-12-15.
// ============================================
// EquipmentPlaces: the sheet's Equipment block above the Inventory, the one place on the sheet to put on and take off
// (Robin 15.12.): armor and the two hands, then what is attuned and what else is worn, the last two with one free place
// more. A place is one row and one select (ui/Select `row`); its menu lists what fits from the inventory.
//
// The places are a view of the inventory rows (rules/fifthEdition.ts equipPlaces), never stored, so an older sheet's
// second armor and third held item have rows of their own to take them off. Nothing is refused: too much is a warning
// on the row's ring and beside the title; what comes off with a pick is the campaign's Equipment slots rule (Auto takes
// it off, Suggest asks in the row, by hand it stays). Without `live` the rows are read-only and free places left out.
// ============================================

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Minus, Shield, X } from 'lucide-react';
import type { FifthEditionAttack as Attack, FifthEditionInventoryItem as InventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import {
  ATTUNEMENT_MAX, equipPlaces, equipSlotUse, equipSlotWarnings, placeOptions, rowWeapon, takeOffQuestion,
  type EquipPlaces, type HandPick, type ItemRef, type PlaceOption,
} from '@/utils/sheetMechanics';
import { handsFilled, srdArmorByName } from '@/utils/rules/fifthEdition';
import { collectModifiers, statTerms } from '@/utils/rules/effects';
import { libraryWeaponStats, magicNameBonus, rowWeaponStats, srdWeaponByName } from '@/utils/rules/effects/attacks';
import { equipProficiency } from '@/utils/equipProficiency';
import { equipKindOf } from '@/utils/equipChange';
import type { EquipChange } from '@/utils/rules/equipCosts';
import { inventoryFacts } from '@/utils/libraryRows';
import { itemDisplayName, itemMeta, itemSymbol, type MetaPart } from '@/utils/libraryRowContent';
import { cn } from '@/utils/cn';
import { metaNodes, StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { BlockHeader } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { RowGroup } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import { pickConflict, type SheetLive } from '../sheetLive';
import { CAP } from '../sheetStyle';
import { AttunementBadge } from './AttunementBadge';
import { WithLinkedItems } from './InventoryList';

export interface EquipmentPlacesProps {
  inventory?: InventoryItem[];
  /** The character's campaign, whose Item Library a linked row reads; null for none. */
  campaignId?: string | null;
  /** The sheet's attacks: a row typed by hand and named as one can be held. */
  attacks?: Attack[];
  /** The sheet's Armor and Weapons proficiencies, as free text: what is worn and held is checked against them. */
  proficiencies?: { armor: string; weapons: string };
  /** How many items the character may attune to, with its features counted; absent, ATTUNEMENT_MAX. */
  attunementMax?: number;
  /** Dev picture A1: no Attuned group. An attuned item carries a badge on its ring where it stands, the count stands beside the title, and a worn item that needs no place lists under Also worn. */
  attunedInPlace?: boolean;
  /** The owner's and the GM's picks. Absent, the places are read-only. */
  live?: SheetLive;
}

type Linked = ItemSummary | null;

/** One row: the place, its select's name, and what is in it (null: free). */
interface PlaceRow {
  place: keyof EquipPlaces;
  /** The select's name: "Main hand", "Attuned, place 1". */
  name: string;
  /** First on the second line; absent for the attuned and worn places, all alike and named by their group. */
  says?: string;
  index: number | null;
}

/** "Armor", "Armor 2": a row past its place's first. */
const numbered = (name: string, at: number) => (at ? `${name} ${at + 1}` : name);

function placeGroups(places: EquipPlaces, worn: number[] | null): Array<{ title: string; rows: PlaceRow[] }> {
  const alike = (place: 'attuned' | 'worn', title: string) => ({
    title,
    rows: [...(place === 'worn' && worn ? worn : places[place]), null].map((index, i): PlaceRow => ({ place, name: `${title}, place ${i + 1}`, index })),
  });
  return [
    {
      title: 'Worn and held',
      rows: [
        ...(places.armor.length ? places.armor : [null]).map((index, i): PlaceRow => ({ place: 'armor', name: numbered('Armor', i), says: 'Armor', index })),
        { place: 'main', name: 'Main hand', says: 'Main hand', index: places.main },
        { place: 'off', name: 'Off-hand', says: 'Off-hand', index: places.off },
        ...places.moreHeld.map((index, i): PlaceRow => ({ place: 'moreHeld', name: numbered('Also held', i), says: 'Also held', index })),
      ],
    },
    ...(worn ? [] : [alike('attuned', 'Attuned')]),
    alike('worn', 'Also worn'),
  ];
}

const symbolOf = (row: InventoryItem, linked: Linked) => itemSymbol(linked?.kind ?? row.kind ?? '', row.rarity ?? linked?.rarity ?? null);

/**
 * The one fact a place shows of its item: a weapon's dice (`both`: held in two hands, a versatile one's larger die), an AC, what else
 * it adds to the Armor Class, else the last fact or the kind of its inventory line. Its attunement is the group's and the state's to say.
 * A row typed by hand reads the SRD tables by name, as its attack and Armor Class do. Undefined where the row has none.
 */
function placeFact(row: InventoryItem, linked: Linked, both: boolean): MetaPart | undefined {
  const facts = inventoryFacts(row, linked);
  const weapon = rowWeapon(row) && ((linked && libraryWeaponStats(linked)) || rowWeaponStats(row) || srdWeaponByName(row.name));
  if (weapon) return { text: (both && weapon.versatile) || facts.damageDice || weapon.damage, damageType: facts.damageType ?? weapon.damageType };
  const use = equipSlotUse(row);
  const byName = !facts.armor && (use.body || use.hands > 0) ? srdArmorByName(row.name.replace(/^\s*\+[1-3]\s+/, '')) : undefined;
  const armor = facts.armor ?? (byName && { ...byName, bonus: magicNameBonus(row.name) });
  if (armor) return itemMeta({ kind: armor.kind === 'shield' ? 'shield' : 'armor', armor }).slice(-1)[0];
  const ac = statTerms(['ac'], collectModifiers({ sheet: { inventory: [{ ...row, equipped: true, attuned: true }] } }), {}).reduce((sum, term) => sum + term.amount, 0);
  if (ac) return { text: `AC ${ac > 0 ? '+' : ''}${ac}` };
  return itemMeta({ ...facts, attunement: null }).slice(-1)[0];
}

/** A wand, rod or staff is not worn: what `equipped` switches on it is its effects, so it is in use or not. */
const CHARGED_KINDS = new Set(['wand', 'rod', 'staff']);

/** Whether an attuned item is worn, held or in use as well, and whether a worn one still waits for its attunement. */
function stateOf(place: keyof EquipPlaces, row: InventoryItem, linked: Linked): string | undefined {
  if (place === 'worn') return row.requiresAttunement && !row.attuned ? 'Not attuned' : undefined;
  if (place !== 'attuned') return undefined;
  if (equipSlotUse(row).hands > 0) return row.equipped ? 'Held' : 'Not held';
  if (CHARGED_KINDS.has(linked?.kind ?? row.kind ?? '')) return row.equipped ? 'In use' : 'Not in use';
  return row.equipped ? 'Worn' : 'Not worn';
}

/** The kinds of change a place's menu can make, for the cost its foot says: a weapon taken off is no change, attuning alone is none. */
function footKinds(place: keyof EquipPlaces, rows: readonly InventoryItem[]): EquipChange[] {
  const kinds = rows.map(equipKindOf);
  if (place === 'attuned') return kinds.filter((kind) => kind === 'worn');
  if (place === 'moreHeld') return kinds.filter((kind) => kind === 'shield');
  return kinds;
}

const NOTHING = '';
/** An option's value: the row's place in the inventory (names repeat), and the two-handed grip. */
const valueOf = ({ index, grip }: PlaceOption) => `${index}${grip === 2 ? ':2' : ''}`;

/** What an option gives, at its menu row's right: the damage type's symbol with the dice (`ch` wide, so the symbols share a line), an AC or a word, a dash for Nothing. */
function optionFact(fact: MetaPart | undefined, ch: number): ReactNode {
  if (!fact?.damageType) return fact && <span className={CAP}>{fact.text}</span>;
  return <span className="flex items-center gap-1.5"><DamageTypeIcon type={fact.damageType} size={16} /><span className={CAP} style={{ minWidth: `${ch}ch` }}>{fact.text}</span></span>;
}

/** The warnings beside the title: the one there is in its words, several as a count. Each row's badge says which item. */
function WarningPill({ warnings }: { warnings: string[] }) {
  return (
    <span role="status" className="inline-flex">
      {warnings.length > 0 && (
        <span data-equip-warning="" className="-my-2 inline-flex h-6 items-center gap-1.5 rounded-full bg-warning/15 px-3 text-sm whitespace-nowrap text-warning-ink">
          <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2.25} />
          <span className={CAP}>{warnings.length === 1 ? warnings[0] : `${warnings.length} warnings`}</span>
        </span>
      )}
    </span>
  );
}

const Places = ({ rows: inventory, linked, attacks = [], proficiencies, attunementMax = ATTUNEMENT_MAX, attunedInPlace, live }: EquipmentPlacesProps & { rows: InventoryItem[]; linked: Linked[] }) => {
  const root = useRef<HTMLElement>(null);
  // Suggest's question: the pick waiting for an answer, under its row.
  const [asking, setAsking] = useState<{ row: PlaceRow; from: ItemRef | null; pick: HandPick } | null>(null);
  // A pick can move or drop rows (the attuned ones are in inventory order, an emptied extra one goes): the focus follows the item
  // picked, else stays at the same row of the block.
  const picked = useRef<{ place: keyof EquipPlaces; index: number | undefined; at: number } | null>(null);
  const focusRow = (at: number) => {
    const boxes = root.current?.querySelectorAll<HTMLElement>('[role=combobox]');
    boxes?.[Math.min(at, boxes.length - 1)]?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const last = picked.current;
    picked.current = null;
    const focused = document.activeElement;
    if (!last || (focused && focused !== document.body && !root.current?.contains(focused))) return;
    const item = root.current?.querySelector<HTMLElement>(`[data-place="${last.place}"][data-item="${last.index}"] [role=combobox]`);
    if (item) item.focus({ preventScroll: true });
    else focusRow(last.at);
  }, [inventory]);

  const places = equipPlaces(inventory);
  // shortcut: under the flag every equipped row that takes no body place or hand lists under Also worn, attuned or not; an attuned item that is not worn or held is in no row (it shows in the Inventory with the badge), and Nothing on an attuned worn row is not wired (pickWorn): picture only.
  const worn = attunedInPlace ? inventory.flatMap((row, i) => { const use = equipSlotUse(row); return row.equipped && !use.body && use.hands === 0 ? [i] : []; }) : null;
  const groups = placeGroups(places, worn).map((group) => (live ? group : { ...group, rows: group.rows.filter((row) => row.index !== null) })).filter((group) => group.rows.length > 0);
  if (!groups.length) return null;

  const slotWarnings = equipSlotWarnings(inventory);
  const bothHands = places.main !== null && handsFilled(inventory[places.main]) === 2;
  // Said on the armor and held rows, never refused. Hands past two are the other hand's and the extra rows' to say: the main hand keeps its item.
  const warningsOf = ({ place, index }: PlaceRow) => {
    if (index === null || place === 'attuned' || place === 'worn') return { unproficient: false, slots: undefined };
    const proficiency = proficiencies && equipProficiency(inventory[index], linked[index], proficiencies);
    return { unproficient: !!proficiency && !proficiency.proficient, slots: place === 'main' ? undefined : slotWarnings.get(index) };
  };
  const all = groups.flatMap((group) => group.rows);
  // Past the attunement limit is the table's call: one more warning, said in the pill with the count (no row to put a badge on).
  const overLimit = places.attuned.length > attunementMax ? `${places.attuned.length} of ${attunementMax} attuned` : undefined;
  const warnings = [...new Set([...all.map(warningsOf).flatMap((w) => [w.unproficient && 'No proficiency', w.slots]), overLimit].filter((w): w is string => !!w))];

  const send = (row: PlaceRow, from: ItemRef | null, pick: HandPick | null, makeRoom?: boolean) => {
    picked.current = { place: row.place, index: pick?.index, at: all.findIndex((r) => r.name === row.name) };
    setAsking(null);
    live!.pickEquipment(row.place, from, pick, makeRoom);
  };

  const renderRow = (row: PlaceRow) => {
    const item = row.index === null ? null : inventory[row.index];
    const itemLinked = row.index === null ? null : linked[row.index];
    const { unproficient, slots } = warningsOf(row);
    const said = [unproficient && 'Not proficient', slots].filter((w): w is string => !!w);
    // Beside the select and not in it: a tap on it shows its words, every one a sentence, and opens no menu.
    const badge = said.length > 0 && (
      <span data-equip-badge="" className="absolute top-[calc(50%+var(--row-ring)/2-1.125rem)] left-[calc(var(--row-ring)-1.125rem)] z-1 flex">
        <Tooltip side="bottom" tap content={said.length === 1 && unproficient ? 'Not proficient. Fine if your DM allows it.' : `${said.map((w) => `${w}.`).join('\n')}\nFine if your DM allows it.`}>
          <span role="img" aria-label={said.join(', ')} className="grid size-[1.125rem] place-items-center rounded-full bg-canvas text-warning-ink">
            <AlertTriangle aria-hidden="true" className="size-3" strokeWidth={2.25} />
          </span>
        </Tooltip>
      </span>
    );
    const attuneBadge = attunedInPlace && item?.attuned && (
      <span data-equip-attune="" className="absolute top-[calc(50%+var(--row-ring)/2-1rem)] left-0 z-1 flex">
        <Tooltip side="bottom" tap content="Attuned."><AttunementBadge /></Tooltip>
      </span>
    );
    const inBoth = !!item && equipSlotUse(item).hands === 2;
    const fact = item ? placeFact(item, itemLinked, inBoth) : undefined;
    const parts: ReactNode[] = [
      ...(row.says ? [<span key="place" className="text-ink-secondary">{row.says}</span>] : item ? [] : [<span key="free" className="text-ink-secondary">{row.place === 'attuned' && places.attuned.length >= attunementMax ? 'Limit reached' : 'Free place'}</span>]),
      ...(item ? [stateOf(row.place, item, itemLinked)] : [row.place === 'off' && bothHands && 'Both hands in use']).filter(Boolean),
      ...metaNodes(fact ? [fact] : []),
    ];
    const symbol = item && <SymbolDisc {...symbolOf(item, itemLinked)} className="size-10" />;
    const name = item ? itemDisplayName(item.name) : 'Nothing';
    if (!live) return <StaticLibraryRow key={row.name} data-place={row.place} className="relative" symbol={<>{symbol}{badge}{attuneBadge}</>} name={name} parts={parts} slots={[]} />;

    const options = placeOptions(inventory, row.place, { own: row.index, linked, attacks })
      .map((option) => {
        // The off hand takes a weapon in one hand, whatever its grip is now (pickHand).
        const both = option.grip ? option.grip === 2 : row.place !== 'off' && equipSlotUse(inventory[option.index]).hands === 2;
        return { ...option, label: `${itemDisplayName(option.name)}${option.grip === 2 ? ', 2 hands' : ''}`, fact: placeFact(inventory[option.index], linked[option.index], both) };
      })
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true }) || a.index - b.index);
    const byValue = new Map(options.map((option) => [valueOf(option), option] as const));
    const own = options.filter((option) => option.index === row.index);
    const current = own.find((option) => option.grip === (inBoth ? 2 : 1)) ?? own[0];
    const foot = live.equipFoot?.(footKinds(row.place, [...options.map((option) => inventory[option.index]), ...(item ? [item] : [])]));
    const dice = Math.max(0, ...options.map((option) => (option.fact?.damageType ? option.fact.text.length : 0)));
    const from = item && { index: row.index!, name: item.name };
    const onPick = (value: string) => {
      const option = byValue.get(value);
      const pick = option ? { index: option.index, name: option.name, ...(option.grip && { grip: option.grip }) } : null;
      if (pick && live.equipSlots === 'suggest' && pickConflict(inventory, row.place, from, pick)) setAsking({ row, from, pick });
      else send(row, from, pick);
    };
    const conflict = asking?.row.name === row.name ? pickConflict(inventory, row.place, asking.from, asking.pick) : null;
    const answer = (yes: boolean) => {
      focusRow(all.indexOf(row));
      if (yes) send(row, asking!.from, asking!.pick, true);
      else setAsking(null);
    };
    return (
      // Keyed by place, not by item: the select keeps the focus when what is in it changes.
      <li key={row.name} data-place={row.place} data-item={row.index ?? undefined}>
        <div className="relative">
          <Select
            row
            note={foot}
            aria-label={row.name}
            value={current ? valueOf(current) : NOTHING}
            onChange={(e) => onPick(e.target.value)}
            optionIcon={(value) => {
              const option = byValue.get(value);
              return (
                <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center">
                  {option ? <img src={symbolOf(inventory[option.index], linked[option.index]).src} alt="" className="size-5" /> : <X className="size-5 text-ink-muted" />}
                </span>
              );
            }}
            optionValue={(value) => (value === NOTHING ? <Minus className="size-4" aria-hidden="true" /> : optionFact(byValue.get(value)?.fact, dice))}
            display={(
              <span className="flex items-center gap-(--row-lead-gap)">
                {symbol ?? <span aria-hidden="true" className="size-10 shrink-0 rounded-full border-2 border-dashed border-ink/20" />}
                <span className="library-picker-text min-w-0 flex-1">
                  <span className={cn('row-title block text-base font-bold', !item && 'text-ink-muted')}>{name}</span>
                  {parts.length > 0 && <span className="library-row-parts text-sm">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>}
                </span>
              </span>
            )}
          >
            <option value={NOTHING}>Nothing</option>
            {options.map((option) => <option key={valueOf(option)} value={valueOf(option)}>{option.label}</option>)}
          </Select>
          {badge}
          {attuneBadge}
        </div>
        {conflict && (
          // In the text column, under the place it asks about.
          <div role="group" aria-label={`${row.name}: ${itemDisplayName(asking!.pick.name)}`} data-equip-confirm="" className="select-ask flex flex-wrap items-center gap-x-2 gap-y-3 pb-3 pl-13">
            <p role="alert" className={cn('mr-auto text-sm text-ink', CAP)}>{takeOffQuestion(conflict)}</p>
            <Button variant="soft" onClick={() => answer(true)}>{conflict.takeOff.length ? 'Take off' : 'One hand'}</Button>
            <Button variant="soft" onClick={() => answer(false)}>Cancel</Button>
          </div>
        )}
      </li>
    );
  };

  return (
    <section ref={root} data-equipment-places="" data-head-ctx="flat" className="sheet-ends-in-rows flex flex-col">
      <div className={cn('flex items-center gap-3', attunedInPlace && 'flex-wrap gap-y-3')}>
        <BlockHeader size={16} bold icon={Shield} className={attunedInPlace ? 'shrink-0' : undefined} count={attunedInPlace ? `${inventory.filter((row) => row.attuned).length} of ${attunementMax} attuned` : undefined}>Equipment</BlockHeader>
        <WarningPill warnings={warnings} />
      </div>
      {/* What the Auto rule last took off, until the next pick: 12 px of ink under the title. */}
      <p role="status" className={cn('text-sm text-ink-muted', live?.equipNote && `mt-3 ${CAP}`)}>{live?.equipNote}</p>
      <div className="mt-6">
        {groups.map(({ title, rows }) => (
          <RowGroup key={title} as="div" headAs="h4" title={title} count={title === 'Attuned' ? `${places.attuned.length} of ${attunementMax}` : undefined}>
            <ul className={live && 'select-rows'}>{rows.map(renderRow)}</ul>
          </RowGroup>
        ))}
      </div>
    </section>
  );
};

/** The Equipment block (see above); nothing at all for a reader where nothing is worn, held or attuned. */
export function EquipmentPlaces(props: EquipmentPlacesProps) {
  const rows = props.inventory ?? [];
  return <WithLinkedItems campaignId={props.campaignId ?? null} rows={rows}>{(linked) => <Places {...props} rows={rows} linked={linked} />}</WithLinkedItems>;
}
