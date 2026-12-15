// Added for Mistwarden on 2026-12-15.
// ============================================
// Mock (pilot page only, /dev/pilot): the sheet's equipment slots and the inventory beside them (Robin 15.12., variant B).
// Each slot is one row and one select: armor, the two hands, then attuned items and anything else worn, each list with one free
// place more; its menu lists what fits from the inventory. Nothing is refused (equipSlotWarnings): too much held is a warning. The slots are the one place to equip, so the inventory's rows have no switch: a check on the symbol says an
// item is in use. Built from the shared Select, the library rows' text and the item symbols; SRD 5.1 names only.
// shortcut: the sheet stores how many hands a weapon takes (`hands`), not which hand; the real build reads the first held
// item as the main hand, or needs a field.
// ============================================

import { useState } from 'react';
import { AlertTriangle, Check, Minus, Shield, X } from 'lucide-react';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import Price from '@/components/ui/Price';
import QuantitySelect from '@/components/ui/QuantitySelect';
import { Select } from '@/components/ui/Select';
import { BlockHeader } from '@/components/ui/Block';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { RowGroup } from '@/components/ui/Row';
import { OnOff, SEG, SettingsRow, SettingsSegRow } from '@/components/ui/SettingsBlocks';
import { metaNodes, StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { itemMeta, itemSymbol, type ItemFacts } from '@/utils/libraryRowContent';
import { cn } from '@/utils/cn';

interface Owned { name: string; group: string; facts: ItemFacts; cost: number | null; quantity?: number; hands?: 1 | 2; versatile?: string; attune?: boolean; /** Worn without attunement and without a place of its own; a hand-typed row always may be. */ wear?: boolean; gives?: string }
const weapon = (damageDice: string, damageType: ItemFacts['damageType'], weaponCategory = 'martial'): ItemFacts => ({ kind: 'weapon', weaponCategory, damageDice, damageType });
const OWNED: Owned[] = [
  { name: 'Longsword', group: 'Weapons', facts: weapon('1d8', 'slashing'), cost: 1500, hands: 1, versatile: '1d10' },
  { name: 'Greatsword', group: 'Weapons', facts: weapon('2d6', 'slashing'), cost: 5000, hands: 2 },
  { name: 'Flame Tongue', group: 'Weapons', facts: { ...weapon('1d6', 'piercing'), attunement: 'attuned' }, cost: 450_000, hands: 1, attune: true },
  { name: 'Dagger', group: 'Weapons', facts: weapon('1d4', 'piercing', 'simple'), cost: 200, quantity: 2, hands: 1 },
  { name: 'Plate Armor', group: 'Armor', facts: { kind: 'armor', armor: { kind: 'heavy', base: 18 } }, cost: 150_000 },
  { name: 'Shield', group: 'Armor', facts: { kind: 'shield', armor: { kind: 'shield', base: 2 } }, cost: 1000, hands: 1 },
  { name: 'Ring of Protection', group: 'Magic items', facts: { kind: 'ring', attunement: 'attuned' }, cost: 350_000, attune: true, gives: 'AC +1' },
  { name: 'Cloak of Protection', group: 'Magic items', facts: { kind: 'wondrous', attunement: 'needs' }, cost: 40_000, attune: true, gives: 'AC +1' },
  { name: 'Boots of Elvenkind', group: 'Magic items', facts: { kind: 'wondrous' }, cost: 25_000, wear: true, gives: 'Silent steps' },
  { name: 'Old signet ring', group: 'Adventuring gear', facts: { kind: '' }, cost: 500, wear: true, gives: 'Typed by hand' },
  { name: 'Arrows', group: 'Adventuring gear', facts: { kind: '' }, cost: 5, quantity: 120 },
  { name: 'Torch', group: 'Adventuring gear', facts: { kind: '' }, cost: 1, quantity: 10 },
];
const byName = new Map(OWNED.map((o) => [o.name, o] as const));
const symbol = (o: Owned) => itemSymbol(o.facts.kind || 'gear', null);

/** What the slots hold, by item name; `both` is a versatile weapon held in two hands. */
export interface Worn { armor: string; main: string; both?: boolean; off: string; attuned: string[]; other: string[] }
const NOTHING = '';
const BOTH = ':both';

const TRIM = '[text-box:trim-both_cap_alphabetic]';
/** What an item gives, at its menu row's right: the damage type's symbol with the dice (`wide`, as 1d10, where the menu holds one, so the symbols share a line), an AC, or a dash for Nothing. */
function optionValue(o: Owned | undefined, both: boolean, wide: boolean) {
  if (!o) return <Minus className="size-4" aria-hidden="true" />;
  const { damageType, damageDice } = o.facts;
  return damageType
    ? <span className="flex items-center gap-1.5"><DamageTypeIcon type={damageType} size={16} /><span className={cn(wide && 'min-w-[4ch]', TRIM)}>{both ? o.versatile : damageDice}</span></span>
    : <span className={TRIM}>{o.gives ?? itemMeta(o.facts).slice(-1)[0]?.text}</span>;
}

/** One slot: the whole row is its select. Its ring and hairline stand on the card's lines; its hover fill is a rounded box reaching 12 px past them, which stands in for the hairlines on either side (as a picker's chosen row). */
function Slot({ slot, value, options, onPick, note, warning, alike, state, cost }: { /** Whether an attuned item is worn or held too, or a worn one still needs attunement: first on the second line. */ state?: string; /** What a change costs in combat, at the menu's foot. */ cost?: string; slot: string; alike?: boolean; value: string; options: Array<{ value: string; label: string }>; onPick: (value: string) => void; note?: string; warning?: string }) {
  const both = value.endsWith(BOTH);
  const item = byName.get(both ? value.slice(0, -BOTH.length) : value);
  const facts: ItemFacts | null = item ? (both ? { ...item.facts, damageDice: item.versatile } : item.facts) : null;
  const parts = [
    // The attuned places are all alike, named by their group: only an empty one says what it is.
    ...(!alike || !item ? [<span key="slot" className="text-ink-secondary">{alike ? 'Free place' : slot}</span>] : []),
    ...(state ? [state] : []),
    ...(note && !item ? [note] : item && facts ? (item.gives ? [item.gives] : metaNodes(itemMeta(facts)).slice(-1)) : []),
  ];
  return (
    <li className="[&+&]:border-t border-(--row-rule) has-[button:hover]:border-transparent has-[[aria-expanded=true]]:border-transparent [li:has(button:hover)+&]:border-transparent [li:has([aria-expanded=true])+&]:border-transparent">
      <Select
        aria-label={slot} value={value} note={cost} onChange={(e) => onPick(e.target.value)}
        className="-mx-3 w-[calc(100%+1.5rem)]! gap-x-3! rounded-[10px]! py-(--row-air)! pl-3! pr-[calc(.75rem-var(--chevron-ink-in))]! [&>[data-option-icon]]:hidden"
        optionIcon={(name) => {
          const o = byName.get(name.replace(BOTH, ''));
          return (
            <span data-option-icon="" aria-hidden="true" className="grid size-5 shrink-0 place-items-center">
              {o ? <img src={symbol(o).src} alt="" className="size-5" /> : <X className="size-5 text-ink-muted" />}
            </span>
          );
        }}
        optionValue={(name) => optionValue(byName.get(name.replace(BOTH, '')), name.endsWith(BOTH), options.some((o) => o.value.endsWith(BOTH)))}
        display={(
          <span className="flex items-center gap-(--row-lead-gap)">
            {item ? (
              <span className="relative shrink-0">
                <SymbolDisc {...symbol(item)} className="size-10" />
                {warning && <span role="img" aria-label={warning} className="absolute right-0 bottom-0 grid size-[1.125rem] place-items-center rounded-full bg-canvas text-warning-ink"><AlertTriangle aria-hidden="true" className="size-3" strokeWidth={2.25} /></span>}
              </span>
            ) : <span aria-hidden="true" className="size-10 shrink-0 rounded-full border-2 border-dashed border-ink/20" />}
            <span className="library-picker-text min-w-0 flex-1">
              <span className={cn('row-title block text-base font-bold', item ? 'text-ink' : 'text-ink-muted')}>{item?.name ?? 'Nothing'}</span>
              <span className="library-row-parts text-sm">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>
            </span>
          </span>
        )}
      >
        <option value={NOTHING}>Nothing</option>
        {/* A to Z, whatever the inventory's own sort. */}
        {[...options].sort((a, b) => a.label.localeCompare(b.label)).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </Select>
    </li>
  );
}

const option = (o: Owned) => ({ value: o.name, label: o.name });

/** A list of like places: what is in them and one free place more. Past three attuned the count says so, nothing refuses. */
function Places({ title, count, held, from, state, onChange }: { state: (o: Owned) => string | undefined; title: string; count?: string; held: string[]; from: Owned[]; onChange: (held: string[]) => void }) {
  return (
    <RowGroup as="div" headAs="h4" title={title} count={count} subSize={16} gap={16}>
      <ul>
        {[...held, NOTHING].map((name, i) => (
          <Slot key={i} alike state={byName.has(name) ? state(byName.get(name)!) : undefined} slot={`${title}, place ${i + 1}`} value={name} options={from.filter((o) => o.name === name || !held.includes(o.name)).map(option)}
            onPick={(next) => onChange([...held.slice(0, i), next, ...held.slice(i + 1)].filter(Boolean))} />
        ))}
      </ul>
    </RowGroup>
  );
}

/** The costs below as the menus say them in combat. */
const COST_WEAPON = 'In combat, the first weapon change each turn is free, then an action.';
const COST_SHIELD = 'In combat, a shield costs an action.';

/** The warnings beside the card's title: the one there is in its words, several as a count. The row's badge says which item. */
function WarningPill({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <span role="status" className="-my-2 inline-flex h-6 items-center gap-1.5 rounded-full bg-warning/15 px-2.5 text-sm text-warning-ink">
      <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2.25} />
      <span className={TRIM}>{warnings.length === 1 ? warnings[0] : `${warnings.length} warnings`}</span>
    </span>
  );
}

export function EquipmentSlots({ initial, combat, unproficient = [] }: { initial: Worn; combat?: boolean; unproficient?: string[] }) {
  const [worn, setWorn] = useState(initial);
  const main = byName.get(worn.main);
  const full = !!main && (main.hands === 2 || !!worn.both);
  const held = OWNED.filter((o) => o.hands);
  // The main hand takes weapons: a versatile one once per grip. Two hands in use empty the other one.
  const mainOptions = held.filter((o) => o.facts.kind === 'weapon').flatMap((o) => [option(o), ...(o.versatile ? [{ value: o.name + BOTH, label: `${o.name}, 2 hands` }] : [])]);
  const pickMain = (value: string) => {
    const both = value.endsWith(BOTH);
    const name = value.replace(BOTH, '');
    const two = both || byName.get(name)?.hands === 2;
    setWorn({ ...worn, main: name, both, off: two || (worn.off === name && (byName.get(name)?.quantity ?? 1) < 2) ? NOTHING : worn.off });
  };
  // The other hand: one-handed things, the main hand's own only where there are two of it.
  const offOptions = held.filter((o) => o.hands === 1 && (o.name !== worn.main || (o.quantity ?? 1) > 1)).map(option);
  const noProficiency = (name: string) => (unproficient.includes(name) ? 'No proficiency' : undefined);
  const tooMany = full && worn.off ? 'Three hands in use' : undefined;
  const warnings = [...new Set([noProficiency(worn.armor), noProficiency(worn.main), noProficiency(worn.off), tooMany].filter((w): w is string => !!w))];
  return (
    <section data-head-ctx="flat" className="flex flex-col">
      <div className="flex items-center gap-3">
        <BlockHeader size={16} bold icon={Shield}>Equipment</BlockHeader>
        <WarningPill warnings={warnings} />
      </div>
      <div className="mt-6">
      <RowGroup as="div" headAs="h4" title="Worn and held" subSize={16} gap={16}>
        <ul>
          <Slot slot="Armor" value={worn.armor} options={OWNED.filter((o) => o.facts.kind === 'armor').map(option)} onPick={(armor) => setWorn({ ...worn, armor })} warning={noProficiency(worn.armor)} />
          <Slot slot="Main hand" value={worn.main + (worn.both ? BOTH : '')} options={mainOptions} onPick={pickMain} warning={noProficiency(worn.main)} cost={combat ? COST_WEAPON : undefined} />
          <Slot slot="Off hand" value={worn.off} options={offOptions} onPick={(off) => setWorn({ ...worn, off })} note={full ? 'Both hands in use' : undefined} warning={noProficiency(worn.off) ?? tooMany} cost={combat ? (byName.get(worn.off)?.facts.kind === 'shield' ? COST_SHIELD : COST_WEAPON) : undefined} />
        </ul>
      </RowGroup>
      <Places title="Attuned" count={`${worn.attuned.length} of 3`} held={worn.attuned} from={OWNED.filter((o) => o.attune)} state={(o) => (!o.hands ? 'Worn' : [worn.main, worn.off].includes(o.name) ? 'Held' : 'Not held')} onChange={(attuned) => setWorn({ ...worn, attuned })} />
      <Places title="Also worn" held={worn.other} from={OWNED.filter((o) => (o.wear || (o.attune && !o.hands)) && !worn.attuned.includes(o.name))} state={(o) => (o.attune ? 'Not attuned' : undefined)} onChange={(other) => setWorn({ ...worn, other })} />
      </div>
    </section>
  );
}

/** The quantity's chevron ink on the rows' right line, as a filter row's last select (index.css .library-filters): the 64 px select reaches 12 px past it, so its slot is 52, and 40 where the number has one or two figures (its left stays empty: line 2 gets the room at 360 px); 64 while it is typed. Its 44 px stand 2 px over the ring's 40 above and below, so it never sets the row's height. */
const EDGE_SELECT = '-my-0.5 flex justify-end has-[[role=combobox]]:mr-[calc(-.5rem_-_var(--chevron-ink-in))]';

/** The inventory (InventoryList's groups and meta lines, itemMeta) with one item's value as the last part, the quantity as the one column, and a check on what is in use. */
export function Inventory({ worn }: { worn: Worn }) {
  const [count, setCount] = useState<Record<string, number>>({});
  const used = new Set([worn.armor, worn.main, worn.off, ...worn.attuned.filter((name) => !byName.get(name)?.hands), ...worn.other]);
  return (
    <>
      {[...new Set(OWNED.map((o) => o.group))].map((group) => {
        const items = OWNED.filter((o) => o.group === group);
        return (
          <RowGroup key={group} as="div" headAs="h4" title={group} count={items.length} subSize={16} gap={16}>
            <ul>
              {items.map((it) => (
                <StaticLibraryRow key={it.name} data-item-row=""
                  className="[&>.library-row:has(input)]:[--slots:4rem]! [&>.library-row-static]:relative [&_.library-row-cell]:relative [&>.library-row-static]:hover:bg-ink/[.03]"
                  symbol={(
                    <button type="button" aria-expanded={false} aria-label={`Details of ${it.name}${used.has(it.name) ? ', in use' : ''}`} onClick={() => {}}
                      className="relative block size-10 rounded-full after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)">
                      <SymbolDisc {...symbol(it)} className="size-10" />
                      {used.has(it.name) && <span className="absolute top-0 right-0 grid size-4 place-items-center rounded-full bg-accent text-accent-text ring-2 ring-canvas"><Check className="size-3" strokeWidth={3} aria-hidden="true" /></span>}
                    </button>
                  )}
                  name={it.name}
                  parts={[...metaNodes(itemMeta(it.facts)), ...(it.cost === null ? [] : [<Price key="value" costCp={it.cost} small className="flex! [&>i]:-my-1" />])]}
                  slots={[{ width: (count[it.name] ?? it.quantity ?? 1) < 100 ? 40 : 52, node: <span className={EDGE_SELECT}><QuantitySelect value={count[it.name] ?? it.quantity ?? 1} onChange={(n) => setCount({ ...count, [it.name]: n })} aria-label={`Quantity of ${it.name}`} /></span> }]} />
              ))}
            </ul>
          </RowGroup>
        );
      })}
    </>
  );
}

type Cost = 'none' | 'bonus' | 'action';
const COSTS = [['none', 'None'], ['bonus', 'Bonus action'], ['action', 'Action']] as const;
const FREE_CHANGES = [['0', 'None'], ['1', '1'], ['2', '2']] as const;

/**
 * The campaign's Rules tab: what a change of equipment costs in combat, each kind its own choice, the 5E 2014 rules
 * preset (a shield an action, a weapon the turn's one object interaction; rings and the like by the owner's decision).
 */
export function EquipCosts() {
  const [weapon, setWeapon] = useState<Cost>('action');
  const [free, setFree] = useState<'0' | '1' | '2'>('1');
  const [shield, setShield] = useState<Cost>('action');
  const [worn, setWorn] = useState<Cost>('action');
  const [armor, setArmor] = useState(false);
  const cost = (label: string, hint: string, value: Cost, onChange: (cost: Cost) => void) => (
    <SettingsSegRow label={label} hint={hint}><ChoiceSegments label={label} hideLabel fit value={value} onChange={onChange} options={COSTS} className={SEG} /></SettingsSegRow>
  );
  // The first and last row's own air given back, so the head's 24 px and the card's 16 count to the ink.
  return (
    <div className="-my-(--row-air)">
      {cost('Weapons', 'Draw or stow, dropping one is always free', weapon, setWeapon)}
      <SettingsSegRow label="Free weapon changes" hint="How many each turn cost nothing">
        <ChoiceSegments label="Free weapon changes" hideLabel value={free} onChange={setFree} options={FREE_CHANGES} className={SEG} />
      </SettingsSegRow>
      {cost('Shields', 'Put on or take off', shield, setShield)}
      {cost('Rings, cloaks and other worn items', 'Put on or take off', worn, setWorn)}
      <SettingsRow label="Change armor in combat" hint="On: costs an action. Off: a warning">
        <OnOff label="Change armor in combat" checked={armor} onChange={setArmor} hit44 />
      </SettingsRow>
    </div>
  );
}
