// Added for Mistwarden on 2026-12-15.
// ============================================
// The pilot page: the UI values the owner decided on 15.12., together in one look, built only from the shared components
// (dev-only route /dev/pilot, App.tsx, never in a production build). Every value is an opt-in prop of a shared
// component, so the app itself is unchanged. data-pilot marks each sample (its id is the screenshot's name); the legend
// lives outside the page (the capture script's compose step); the section banners and captions are mock-only (magenta,
// dashed, German) and sit above the samples, never inside one. Book names are invented, other names SRD 5.1.
//   H  the head (K3) in three contexts;  U  16 px under a sub-header, over clickable inventory rows
//   c  a stack of three fields, 12 px;  d  the Library's item rows and the coins, list prices from 10.000 short (30k, 160k)
//   e1 choosing several of few options: pills;  g  theme D's inks;  h  the "Local only" pill;  i  small controls
// ============================================

import { useLayoutEffect, useRef, useState } from 'react';
import { Backpack, Book, BookOpen, ListFilter, MapPin, Monitor, Palette, Pencil, ShoppingBag, Sparkles, WandSparkles, X, type LucideIcon } from 'lucide-react';
import IconButton from '@/components/ui/IconButton';
import CheckChip from '@/components/ui/CheckChip';
import Price, { UnitCoin, type Coin } from '@/components/ui/Price';
import StateIcon from '@/components/ui/StateIcon';
import QuantitySelect from '@/components/ui/QuantitySelect';
import TogglePill from '@/components/ui/TogglePill';
import { Row, RowGroup } from '@/components/ui/Row';
import { Block, BlockHeader, BlockRows, BlockStack } from '@/components/ui/Block';
import { FIELD, FieldLabel, OnOff, SettingsCard, SettingsRow, Tag } from '@/components/ui/SettingsBlocks';
import { Input } from '@/components/ui/Input';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { ItemRow, metaNodes, StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { itemMeta, itemSymbol, itemType, type ItemFacts } from '@/utils/libraryRowContent';
import { cn } from '@/utils/cn';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';

/** Ink from a sub-header to its first row (Robin 15.12.). */
const SUB = 16;

const ring = (icon: StateIconName) => (
  <span aria-hidden="true" className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted">
    <StateIcon name={icon} size={20} />
  </span>
);

/**
 * One slot width per card (rules §2), measured, never written: the widest of the matched controls, set as a custom property
 * (in rem, so it scales with the root size at 1920) on the returned wrapper.
 */
function useWidest<T extends HTMLElement>(selector: string, prop: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const set = () => {
      const w = Math.max(0, ...[...el.querySelectorAll<HTMLElement>(selector)].map((e) => e.getBoundingClientRect().width));
      el.style.setProperty(prop, `${w / parseFloat(getComputedStyle(document.documentElement).fontSize)}rem`);
    };
    set();
    window.addEventListener('resize', set);
    return () => window.removeEventListener('resize', set);
  }, [selector, prop]);
  return ref;
}

/** The trailing controls of a card's head and rows: one centred column, as wide as the widest of them (SettingsCard trail). */
const TRAIL = '[data-head-action] > *, .row > .row-trail > *';

// ---- mock-only pieces -----------------------------------------------------------------------------------------
// Magenta, dashed, German: nothing here is app UI (rules §8). Caption and section banner are outside every sample.

const MOCK_INK = 'text-[rgb(247,110,224)]';
const MOCK_LINE = 'border-[rgb(232,40,200)]';

/** The section title and, optionally, the question the section asks the owner. */
function Banner({ id, title, question }: { id: string; title: string; question?: string }) {
  return (
    <div className={`legend flex flex-col gap-1 rounded-lg border-2 border-dashed ${MOCK_LINE} bg-[rgb(232,40,200)]/10 px-4 py-3 text-sm ${MOCK_INK}`}>
      <p className="font-bold uppercase tracking-wide">Abschnitt {id} · {title}</p>
      {question && <p>{question}</p>}
    </div>
  );
}

/** A caption above (never inside) the sample; data-pilot is the sample's box and names its screenshot. */
function Stage({ id, caption, children, className }: { id: string; caption: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col gap-2 ${className ?? ''}`}>
      <p className={`legend text-sm font-bold ${MOCK_INK}`}>{id} · {caption}</p>
      <div data-pilot={id} className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}

/** A flat sample has no card edge: a mock-only dashed frame (16 px air) sets it apart from the caption. */
function Flat({ children }: { children: React.ReactNode }) {
  return <div data-mock-frame="" className={`flex flex-1 flex-col rounded-lg border-2 border-dashed ${MOCK_LINE} p-4`}>{children}</div>;
}

/** The one head button of head B: a ghost pencil, 32 px drawn, 44 px hit area (i1). */
function GhostEdit({ label }: { label: string }) {
  return <IconButton icon={Pencil} size="hit" ghost label={label} data-pilot-hit="head" />;
}

// ---- shared sample bodies --------------------------------------------------------------------------------------

/** Two settings rows (switch and second line), the switch's hit area exactly 44 px high (OnOff opt-in; today 46). */
function SampleRows() {
  const [a, setA] = useState(true);
  const [b, setB] = useState(false);
  return (
    <BlockRows>
      <SettingsRow label="Concentration checks" hint="Asked when you take damage"><OnOff label="Concentration checks" checked={a} onChange={setA} hit44 /></SettingsRow>
      <SettingsRow label="Spell slots on the sheet" hint="Shown as pips"><OnOff label="Spell slots on the sheet" checked={b} onChange={setB} hit44 /></SettingsRow>
    </BlockRows>
  );
}

const COINS: Coin[] = ['gp', 'sp', 'cp', 'pp', 'ep'];
type Item = { name: string; parts: string[]; cost: number; icon: StateIconName };
const ITEMS: Item[] = [
  { name: 'Longsword', parts: ['Martial weapon', '3 lb'], cost: 1500, icon: 'target' },
  { name: 'Crowbar', parts: ['Adventuring gear', '5 lb'], cost: 200, icon: 'glyph' },
  { name: 'Torch', parts: ['Adventuring gear', '1 lb'], cost: 1, icon: 'sun' },
  { name: 'Potion of Healing', parts: ['Potion', 'Common'], cost: 5000, icon: 'drop' },
  { name: 'Lamp oil (flask)', parts: ['Adventuring gear', '1 lb'], cost: 10, icon: 'glyph' },
];
// The longest prices a list slot takes (rules §6: from 10.000 short, k / M).
const STRESS: Item[] = [
  { name: 'Silver ingots (crate)', parts: ['Treasure', '1 lb'], cost: 3_000_000, icon: 'glyph' },
  { name: 'Diamond hoard', parts: ['Treasure', '1 lb'], cost: 16_000_000, icon: 'glyph' },
];

/**
 * A clickable library row carries 16 px inside its hover fill: given back here, so ring and price stand on the head's lines and the
 * fill reaches 16 px past them. The hairline (the row's top border) stops at those lines, as under every other card's rows.
 */
const FLUSH = '-mx-4 [&_.library-row]:[border-image:linear-gradient(to_right,transparent_1rem,var(--row-rule)_1rem,var(--row-rule)_calc(100%_-_1rem),transparent_calc(100%_-_1rem))_1]';

/** The Library's item rows (Items tab: the catalogue with prices, no quantity) with the decided coin (d2: 24 px, 12 px letters), the price slot sized for the card's longest price. */
function ItemRows({ items = ITEMS, count = items.length, className }: { items?: Item[]; count?: number; className?: string }) {
  const ref = useWidest<HTMLUListElement>('.library-row-price > *', '--item-price');
  return (
    <ul ref={ref} className={cn('@container library-rows-item', FLUSH, className)}>
      {items.slice(0, count).map((it) => (
        <ItemRow key={it.name} symbol={ring(it.icon)} name={it.name} parts={it.parts} rarity={itemType('common').label}
          price={<Price costCp={it.cost} around={24} />} expanded={false} onToggle={() => {}} />
      ))}
    </ul>
  );
}

/** The books of a campaign (RulesSettings BookRow): ring | name over its tag | the switch. Not clickable live (no hover fill). */
const BOOK_RING = { builtIn: 'ring-success', imported: 'ring-brand', next: 'ring-warning' } as const;
function BookRow({ name, line, kind, on, hit44 }: { name: string; line: string; kind: keyof typeof BOOK_RING; on: boolean; hit44?: boolean }) {
  const [allowed, setAllowed] = useState(on);
  return (
    <Row as="li"
      lead={<span className={cn('grid size-10 place-items-center rounded-full bg-surface-light text-brand-ink ring-2 ring-inset', BOOK_RING[kind])}><Book className="size-5" aria-hidden="true" /></span>}
      title={name} line={line} trailing={<OnOff label={`Allow ${name}`} checked={allowed} onChange={setAllowed} hit44={hit44} />} />
  );
}

/** The two book groups (RulesSettings BookGroup): sub-headers sized to their capitals (ink-exact), 16 px to the first ring, the 44 px switch. */
function BookGroups() {
  return (
    <>
      <RowGroup as="div" title="2014 books" count="2 of 2 allowed" subSize={16} gap={SUB}>
        <ul>
          <BookRow name="SRD 5.1" line="Built in" kind="builtIn" on hit44 />
          <BookRow name="Tome of Lanterns" line="TOL" kind="imported" on hit44 />
        </ul>
      </RowGroup>
      <RowGroup as="div" title="2024 books" count="0 of 1 allowed" subSize={16} gap={SUB}>
        <ul><BookRow name="The Drowned Bell" line="TDB" kind="next" on={false} hit44 /></ul>
      </RowGroup>
    </>
  );
}

// ---- H: heads --------------------------------------------------------------------------------------------------

/** The decided head (K3, Robin 15.12.): 16 px bold, a 20 px accent icon 8 px before the words, head B, 24 px to the first ink. */
const HEAD = { head: 'b', gap: 24, titleBold: true } as const;

/** The decided head in its three contexts: a framed card (switch rows, the ghost pencil), a list card over the Library's ringed item rows, a flat section with sub-headers. */
function HeadSet() {
  const trail = useWidest<HTMLDivElement>(TRAIL, '--trail-slot');
  return (
    <Stage id="K3" caption="16 / 700 mit 20-px-Akzentsymbol, Kopf B, Abstand 24">
      <div className="flex flex-col gap-6">
        <div data-ctx="1" ref={trail}>
          <SettingsCard title="Spellcasting" icon={WandSparkles} frame {...HEAD} trail action={<GhostEdit label="Edit spellcasting" />}>
            <SampleRows />
          </SettingsCard>
        </div>
        <div data-ctx="2">
          <Flat>
            <SettingsCard title="Items" icon={ShoppingBag} {...HEAD} body="list"><ItemRows count={2} /></SettingsCard>
          </Flat>
        </div>
        <div data-ctx="3"><Flat><FlatSection title="Books in this campaign" icon={BookOpen}><BookGroups /></FlatSection></Flat></div>
      </div>
    </Stage>
  );
}

/** A flat section under the decided head. */
function FlatSection({ title, icon, children }: { title: string; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <section data-head-ctx="flat" className="flex flex-col">
      <BlockHeader size={16} bold icon={icon}>{title}</BlockHeader>
      <div className="mt-6">{children}</div>
    </section>
  );
}

// ---- U: sub-header to the first row ---------------------------------------------------------------------------

/**
 * The sheet's inventory (InventoryList) with its real meta lines (itemMeta, the group's kind dropped as live) and, new (Robin 15.12.),
 * one item's value as their last part and the quantity as the last column: every row has one, only some have the Equipped switch.
 */
interface Owned { name: string; facts: ItemFacts; cost: number; quantity?: number; worn?: boolean }
const GROUPS: { label: string; items: Owned[] }[] = [
  { label: 'Weapons', items: [
    { name: 'Longsword', facts: { kind: 'weapon', weaponCategory: 'martial', damageDice: '1d8', damageType: 'slashing' }, cost: 1500, worn: true },
  ] },
  { label: 'Armor', items: [{ name: 'Plate Armor', facts: { kind: 'armor', armor: { kind: 'heavy', base: 18 } }, cost: 150_000, worn: true }] },
  { label: 'Adventuring gear', items: [
    { name: 'Crowbar', facts: { kind: '' }, cost: 200 },
    { name: 'Torch', facts: { kind: '' }, cost: 1, quantity: 10 },
  ] },
];
/** The quantity's chevron ink on the rows' right line, as a filter row's last select (index.css .library-filters). */
const EDGE_SELECT = 'block mr-[calc(-.5rem_-_var(--chevron-ink-in))]';

function InventoryGroups() {
  const [on, setOn] = useState<Record<string, boolean>>({ Longsword: true });
  const [count, setCount] = useState<Record<string, number>>({});
  return (
    <>
      {GROUPS.map((g) => (
        <RowGroup key={g.label} as="div" headAs="h4" title={g.label} count={g.items.length} subSize={16} gap={SUB}>
          <ul>
            {g.items.map((it) => (
              <StaticLibraryRow key={it.name} data-item-row=""
                className="[&>.library-row-static]:relative [&_.library-row-cell]:relative [&>.library-row-static]:hover:bg-ink/[.03]"
                symbol={<button type="button" aria-expanded={false} aria-label={`Details of ${it.name}`} onClick={() => {}}
                  className="block size-10 rounded-full after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)"><SymbolDisc {...itemSymbol(it.facts.kind || 'gear', null)} className="size-10" /></button>}
                name={it.name}
                parts={[...metaNodes(itemMeta(it.facts)), <Price key="value" costCp={it.cost} small className="flex! [&>i]:-my-1" />]}
                slots={[
                  { width: 44, node: it.worn && <OnOff label={`${it.name}: equipped`} checked={!!on[it.name]} onChange={(v) => setOn({ ...on, [it.name]: v })} hit44 /> },
                  { width: 64, node: <span className={EDGE_SELECT}><QuantitySelect value={count[it.name] ?? it.quantity ?? 1} onChange={(n) => setCount({ ...count, [it.name]: n })} aria-label={`Quantity of ${it.name}`} /></span> },
                ]} />
            ))}
          </ul>
        </RowGroup>
      ))}
    </>
  );
}

function SubSample() {
  return (
    <Stage id="sub-16" caption="Unter-Überschrift → erste Zeile 16 (Ring)">
      <Flat><FlatSection title="Inventory" icon={Backpack}><InventoryGroups /></FlatSection></Flat>
    </Stage>
  );
}

// ---- g: inks ---------------------------------------------------------------------------------------------------

const INK_NAMES: Record<string, string> = {
  brand: 'Brand and accent', spirit: 'Spirit', danger: 'Danger', success: 'Success', warning: 'Warning', info: 'Info', damage: 'Damage', check: 'Check',
};

const lum = (rgb: string) => {
  const [r, g, b] = rgb.trim().split(/\s+/).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast of two "r g b" colours. */
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

function InkRows() {
  // Theme D's values as the page has them (index.css), read once it is drawn.
  const [vars, setVars] = useState<Record<string, string> | null>(null);
  useLayoutEffect(() => {
    const cs = getComputedStyle(document.documentElement);
    setVars(Object.fromEntries(['surface', ...Object.keys(INK_NAMES)].map((k) => [k, cs.getPropertyValue(k === 'surface' ? '--rgb-bg-surface' : `--rgb-${k}-ink`).trim()])));
  }, []);
  if (!vars) return null;
  return (
    <>
      {Object.keys(INK_NAMES).map((k) => (
        <Row key={k} title={<span style={{ color: `rgb(${vars[k]})` }}>{INK_NAMES[k]}</span>} line={`${contrast(vars[k], vars.surface).toFixed(1)}:1 on the card, rgb ${vars[k]}`} />
      ))}
    </>
  );
}

// ---- i: small controls -----------------------------------------------------------------------------------------

/** Row and head in one card: the row's 32 px X and the head's ghost pencil centred in one 44 px column. */
function SmallControls() {
  // The X's slot is 44 px (its hit area), the head's column by default (SettingsCard trail): no measuring.
  return (
    <div>
      <SettingsCard title="Effects" icon={Sparkles} frame {...HEAD} body="list" trail action={<GhostEdit label="Edit effects" />}>
        <ul>
          <StaticLibraryRow symbol={ring('bless')} name="Bless" parts={['1 min']}
            slots={[
              { width: 96, node: <CheckChip chip="hit" defaultChecked data-pilot-hit="chip">Hidden</CheckChip> },
              { width: 44, center: true, node: <IconButton icon={X} size="hit" label="End Bless" data-pilot-hit="x" /> },
            ]} />
        </ul>
      </SettingsCard>
    </div>
  );
}

// ---- e1: several of few options --------------------------------------------------------------------------------

const COMPONENTS = [['V', 'Verbal'], ['S', 'Somatic'], ['M', 'Material']] as const;

function ComponentPills() {
  const [on, setOn] = useState<Record<string, boolean>>({ V: true, S: true, M: false });
  const [ritual, setRitual] = useState(false);
  return (
    <SettingsCard title="Spell filter" icon={ListFilter} frame {...HEAD}>
      <BlockStack>
        <Block loose>
          <BlockHeader tone="sub" size={16}>Components</BlockHeader>
          <div className="flex flex-wrap gap-3">
            {COMPONENTS.map(([k, name]) => (
              <TogglePill key={k} hit on={on[k]} onToggle={() => setOn({ ...on, [k]: !on[k] })} aria-label={name} data-pilot-hit={`pill-${k}`}>{k}</TogglePill>
            ))}
          </div>
        </Block>
        <div className="block-group">
          <BlockRows>
            <SettingsRow label="Ritual only" hint="Spells with the ritual tag"><OnOff label="Ritual only" checked={ritual} onChange={setRitual} hit44 /></SettingsRow>
          </BlockRows>
        </div>
      </BlockStack>
    </SettingsCard>
  );
}

// ---- the page --------------------------------------------------------------------------------------------------

const Section = ({ id, title, question, children }: { id: string; title: string; question?: string; children: React.ReactNode }) => (
  <section data-pilot-section={id} className="flex flex-col gap-4">
    <Banner id={id} title={title} question={question} />
    {children}
  </section>
);

const FIELDS = [['Name', 'Brann'], ['Spell', "Hunter's Mark"], ['Destination', 'The old mill by the north gate']] as const;

export default function Pilot() {
  const [motion, setMotion] = useState(true);
  return (
    <main className="relative z-10 flex min-h-page flex-col items-center bg-canvas px-4 py-6 text-ink md:px-6">
      <div className="flex w-full max-w-[85rem] flex-col gap-12">
        <h1 className="sr-only">Pilot: open values</h1>

        <Section id="H" title="Überschriften (entschieden: K3)">
          <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2"><HeadSet /></div>
        </Section>

        <Section id="U" title="Unter-Überschrift → erste Zeile (entschieden: 16)">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2"><SubSample /></div>
        </Section>

        <Section id="c" title="Feldstapel (entschieden: 12)">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="c-12" caption="Feld → nächstes Label 12 px">
              <SettingsCard title="Teleport" icon={MapPin} frame {...HEAD}>
                <Block>
                  {FIELDS.map(([label, value], i) => (
                    <Block key={label}>
                      <FieldLabel htmlFor={`c12-${i}`}>{label}</FieldLabel>
                      <Input id={`c12-${i}`} className={FIELD} defaultValue={value} />
                    </Block>
                  ))}
                </Block>
              </SettingsCard>
            </Stage>
          </div>
        </Section>

        <Section id="d" title="Items in der Bibliothek mit Münze D (entschieden: Buchstaben b)">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="d" caption="Münze 24 px, Buchstaben 12 px fett (entschieden), Preisspalte = längster Preis, Härtetest 30k gp und 160k gp">
              <SettingsCard title="Items" icon={ShoppingBag} {...HEAD} body="list"><ItemRows items={[...ITEMS, ...STRESS]} /></SettingsCard>
            </Stage>
            <Stage id="coins" caption="Alle fünf Münzen, ganze Tinte der Buchstaben mittig">
              {/* A mock strip for the centring measurement, not UI. */}
              <div data-coins="b" className={`legend flex flex-wrap items-center gap-3 rounded-lg border-2 border-dashed ${MOCK_LINE} px-3 py-2`}>
                {COINS.map((c) => <UnitCoin key={c} coin={c} size={24} named />)}
              </div>
            </Stage>
          </div>
        </Section>

        <Section id="e" title="Mehrfachauswahl, wenige Optionen (entschieden)">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="e1" caption="Zauberkomponenten V / S / M als Pillen, 32 px sichtbar, 44 px Fläche"><ComponentPills /></Stage>
          </div>
        </Section>

        <Section id="g" title="Farben (Theme D, entschieden)">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="g" caption="Theme D, Text auf der Kartenfläche">
              <SettingsCard title="Inks" icon={Palette} frame {...HEAD}><BlockRows><InkRows /></BlockRows></SettingsCard>
            </Stage>
          </div>
        </Section>

        <Section id="h" title="Status „Local only“ (entschieden)">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="h" caption="Gedämpfte Pille neben dem Titel">
              <SettingsCard title="Display" icon={Monitor} frame {...HEAD}>
                <BlockRows>
                  <Row title="Reduce motion" pill={<Tag>Local only</Tag>} line="Calmer motion"
                    trailing={<OnOff label="Reduce motion" checked={motion} onChange={setMotion} />} />
                </BlockRows>
              </SettingsCard>
            </Stage>
          </div>
        </Section>

        <Section id="i" title="Kleine Bedienelemente (32 px sichtbar, 44 px Fläche, entschieden)">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="i" caption="Zeile und Kopf in einer Karte: X und Stift in einer Spalte"><SmallControls /></Stage>
          </div>
        </Section>
      </div>
    </main>
  );
}
