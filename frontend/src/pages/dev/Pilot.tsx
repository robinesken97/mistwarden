// Added for Mistwarden on 2026-12-15.
// ============================================
// The pilot page: the last open UI values side by side, for the owner to pick, built only from the shared components
// (dev-only route /dev/pilot, App.tsx, never in a production build). Every variant is an opt-in prop of a shared
// component, so the app itself is unchanged. data-pilot marks each variant (its id is the screenshot's name); the legend
// lives outside the page (the capture script's compose step); the section banners and captions are mock-only (magenta,
// dashed, German) and sit above the samples, never inside one. Book names are invented, other names SRD 5.1.
// Round 3 (owner 15.12.): the head gap counts to a clickable row's box (its hover fill), so a ring sits gap + 12 under the
// title; today's heads (H-heute) beside the variants; the source menu left for its own mock (PR #338).
//   H  headings over a card's rows, a list of ringed rows (the sheet's title) and a flat section with groups
//   a  card and section heads, A (a 44 px head box) and B (the title line, a ghost icon button)
//   c  a stack of three fields, field to the next label 12 or 16 px (still open)
//   d  inventory rows with the decided coin, one price slot per card sized for the longest price
//   e1 choosing several of few options: pills;  g  theme D's inks;  h  the "Local only" pill;  i  small controls
// ============================================

import { useLayoutEffect, useRef, useState } from 'react';
import { Backpack, Book, Pencil, Sparkles, WandSparkles, X, type LucideIcon } from 'lucide-react';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import CheckChip from '@/components/ui/CheckChip';
import Price, { UnitCoin, type Coin } from '@/components/ui/Price';
import StateIcon from '@/components/ui/StateIcon';
import TogglePill from '@/components/ui/TogglePill';
import { Row, RowGroup } from '@/components/ui/Row';
import { Block, BlockHeader, BlockRows, BlockStack, Hint } from '@/components/ui/Block';
import { FIELD, FieldLabel, OnOff, SettingsCard, SettingsRow, Tag } from '@/components/ui/SettingsBlocks';
import { Input } from '@/components/ui/Input';
import { ItemRow, StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SHEET_ROWS, SHEET_TITLE, SHEET_TITLE_TEXT, sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { itemType } from '@/utils/libraryRowContent';
import { cn } from '@/utils/cn';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';

type Gap = 12 | 16 | 20 | 24;
type Size = 16 | 18 | 20;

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

/** A flat sample has no card edge: a mock-only dashed frame (12 px air) sets it apart from the caption. */
function Flat({ children }: { children: React.ReactNode }) {
  return <div data-mock-frame="" className={`flex flex-1 flex-col rounded-lg border-2 border-dashed ${MOCK_LINE} p-3`}>{children}</div>;
}

/** The one head button of variant B: a ghost pencil, 32 px drawn, 44 px hit area (i1). */
function GhostEdit({ label }: { label: string }) {
  return <IconButton icon={Pencil} size="hit" ghost label={label} data-pilot-hit="head" />;
}

// ---- H: headings -----------------------------------------------------------------------------------------------

/** Two settings rows (toggle and second line), the body of every settings sample. */
function SampleRows() {
  const [a, setA] = useState(true);
  const [b, setB] = useState(false);
  return (
    <BlockRows>
      <SettingsRow label="Concentration checks" hint="Asked when you take damage"><OnOff label="Concentration checks" checked={a} onChange={setA} /></SettingsRow>
      <SettingsRow label="Spell slots on the sheet" hint="Shown as pips"><OnOff label="Spell slots on the sheet" checked={b} onChange={setB} /></SettingsRow>
    </BlockRows>
  );
}

const COINS: Coin[] = ['gp', 'sp', 'cp', 'pp', 'ep'];
type Item = { name: string; parts: string[]; cost: number; icon: StateIconName; exact?: boolean };
const ITEMS: Item[] = [
  { name: 'Longsword', parts: ['Martial weapon', '3 lb'], cost: 1500, icon: 'target' },
  { name: 'Crowbar', parts: ['Adventuring gear', '5 lb'], cost: 200, icon: 'glyph' },
  { name: 'Torch', parts: ['Adventuring gear', '1 lb'], cost: 1, icon: 'sun' },
  { name: 'Potion of Healing', parts: ['Potion', 'Common'], cost: 5000, icon: 'drop' },
  { name: 'Lamp oil (flask)', parts: ['Adventuring gear', '1 lb'], cost: 10, icon: 'glyph' },
];
// The longest prices a slot takes (rules §6, §7 maximum): the whole number and a list slot's short form.
const STRESS: Item[] = [
  { name: 'Silver ingots (crate)', parts: ['Treasure', '1 lb'], cost: 3_000_000, icon: 'glyph', exact: true },
  { name: 'Diamond hoard', parts: ['Treasure', '1 lb'], cost: 16_000_000, icon: 'glyph' },
];

/**
 * Inventory rows with the decided coin (d2: 24 px, 12 px letters), the price slot sized for the card's longest price.
 * `open`: the first row opened, its details under it (as the Item Library's open row), for the head-gap proof.
 */
function ItemRows({ items = ITEMS, count = items.length, open = false, className }: { items?: Item[]; count?: number; open?: boolean; className?: string }) {
  const ref = useWidest<HTMLUListElement>('.library-row-price > *', '--item-price');
  return (
    <ul ref={ref} className={cn('@container library-rows-item', className)}>
      {items.slice(0, count).map((it, i) => (
        <ItemRow key={it.name} symbol={ring(it.icon)} name={it.name} parts={it.parts} rarity={itemType('common').label}
          price={<Price costCp={it.cost} exact={it.exact} around={24} />} expanded={open && i === 0} onToggle={() => {}}>
          {open && i === 0 && (
            <BlockStack className="library-row-details">
              <Hint>Versatile: two hands deal 1d10 slashing damage.</Hint>
              <div className="grid auto-cols-fr grid-flow-col gap-2">
                <Button variant="soft" className="px-0!">Use</Button>
                <Button variant="soft" className="px-0!">Give</Button>
              </div>
            </BlockStack>
          )}
        </ItemRow>
      ))}
    </ul>
  );
}

const GAP_MT: Record<Gap, string> = { 12: 'mt-3', 16: 'mt-4', 20: 'mt-5', 24: 'mt-6' };
const TITLE_TEXT: Record<Size, string> = { 16: 'text-base', 18: 'text-lg', 20: 'text-xl' };

/** A heading's 20 px accent icon, 8 px before the words, overhanging the capitals so the head keeps their height (§1). */
const HeadIcon = ({ icon: Icon }: { icon: LucideIcon }) => <Icon aria-hidden="true" className="my-[calc(.5cap-.625rem)] size-5 shrink-0 text-brand-ink" />;

/** One of the three heading contexts' variants: size, weight, icon and the gap to the first ink (a clickable row's box). */
interface HeadLook { size: Size; gap: Gap; bold?: boolean; icon?: boolean }

/** The books of a campaign (RulesSettings BookRow): ring | name over its tag | the switch. */
const BOOK_RING = { builtIn: 'ring-success', imported: 'ring-brand', next: 'ring-warning' } as const;
function BookRow({ name, line, kind, on }: { name: string; line: string; kind: keyof typeof BOOK_RING; on: boolean }) {
  const [allowed, setAllowed] = useState(on);
  return (
    <Row as="li"
      lead={<span className={cn('grid size-10 place-items-center rounded-full bg-surface-light text-brand-ink ring-2 ring-inset', BOOK_RING[kind])}><Book className="size-5" aria-hidden="true" /></span>}
      title={name} line={line} trailing={<OnOff label={`Allow ${name}`} checked={allowed} onChange={setAllowed} />} />
  );
}

function BookGroups({ gap }: { gap?: Gap }) {
  return (
    <>
      <RowGroup as="div" title="2014 books" count="2 of 2 allowed" subSize={gap ? 16 : undefined} gap={gap}>
        <ul>
          <BookRow name="System Reference Document 5.1" line="Built in" kind="builtIn" on />
          <BookRow name="Tome of Lanterns" line="TOL" kind="imported" on />
        </ul>
      </RowGroup>
      <RowGroup as="div" title="2024 books" count="0 of 1 allowed" subSize={gap ? 16 : undefined} gap={gap}>
        <ul><BookRow name="Lantern Rules Primer" line="LRP" kind="next" on={false} /></ul>
      </RowGroup>
    </>
  );
}

/** The sheet's list head (sheetStyle SHEET_TITLE) in a variant's look: the candidate heading, no hairline, the gap to the first row's box. */
function SheetHead({ look, children }: { look: HeadLook; children: React.ReactNode }) {
  return (
    <h3 className={cn('sheet-title flex items-center gap-2 font-body leading-6 text-ink lining-nums', TITLE_TEXT[look.size], look.bold ? 'font-bold' : 'font-semibold')}>
      {look.icon && <HeadIcon icon={Backpack} />}
      <span className={SHEET_TITLE_TEXT}>{children}</span>
    </h3>
  );
}

/** The three heading contexts at one look: a framed settings card, the sheet's list head over ringed rows (the first one open), a flat section with groups. */
function HeadSet({ id, look, caption }: { id: string; look: HeadLook; caption: string }) {
  const { size, gap, bold, icon } = look;
  return (
    <Stage id={id} caption={caption}>
      <div className="flex flex-col gap-6">
        <div data-ctx="1"><SettingsCard title="Spellcasting" frame head="b" gap={gap} titleSize={size} titleBold={bold} icon={icon ? WandSparkles : undefined}><SampleRows /></SettingsCard></div>
        <div data-ctx="2">
          <Flat>
            <section data-head-ctx="sheet" style={sheetAccentVariables(undefined)}>
              <SheetHead look={look}>Inventory</SheetHead>
              <ItemRows count={2} open className={cn(SHEET_ROWS, GAP_MT[gap])} />
            </section>
          </Flat>
        </div>
        <div data-ctx="3">
          <Flat>
            <section data-head-ctx="flat" className="flex flex-col">
              <BlockHeader size={size} bold={bold} icon={icon ? Sparkles : undefined}>Books in this campaign</BlockHeader>
              <div className={GAP_MT[gap]}><BookGroups gap={gap} /></div>
            </section>
          </Flat>
        </div>
      </div>
    </Stage>
  );
}

/** Today's live heads in the same three contexts: SettingsCard's own head, the sheet's SHEET_TITLE (hairline, 20 / 700 serif), BlockHeader in a Block. */
function HeadToday() {
  return (
    <Stage id="H-heute" caption="heute: SettingsCard-Kopf, Bogen-Titel (SHEET_TITLE), BlockHeader">
      <div className="flex flex-col gap-6">
        <div data-ctx="1"><SettingsCard title="Spellcasting" frame><SampleRows /></SettingsCard></div>
        <div data-ctx="2">
          <Flat>
            <section data-head-ctx="sheet" style={sheetAccentVariables(undefined)}>
              <h3 className={SHEET_TITLE}><span className={SHEET_TITLE_TEXT}>Inventory</span></h3>
              <ItemRows count={2} open className={SHEET_ROWS} />
            </section>
          </Flat>
        </div>
        <div data-ctx="3">
          <Flat>
            <Block data-head-ctx="flat">
              <BlockHeader>Books in this campaign</BlockHeader>
              <div><BookGroups /></div>
            </Block>
          </Flat>
        </div>
      </div>
    </Stage>
  );
}

// ---- a: heads --------------------------------------------------------------------------------------------------

function HeadSample({ id, head, frame, gap }: { id: string; head: 'a' | 'b'; frame: boolean; gap: Gap }) {
  const trail = useWidest<HTMLDivElement>(TRAIL, '--trail-slot');
  const card = (
    <SettingsCard title="Spellcasting" head={head} frame={frame} gap={gap} trail
      action={head === 'a' ? <Button variant="soft" data-pilot-hit="head">Edit</Button> : <GhostEdit label="Edit spellcasting" />}>
      <SampleRows />
    </SettingsCard>
  );
  const caption = `${head === 'a' ? 'Kopf A (44-px-Kopfbox, „Edit“, heute)' : 'Kopf B (Titelzeile, Ghost-Stift)'} · ${frame ? 'gerahmt' : 'flach'} · Kopf → erste Zeile ${gap}`;
  return <Stage id={id} caption={caption}><div ref={trail} className="flex flex-1 flex-col">{frame ? card : <Flat>{card}</Flat>}</div></Stage>;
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

/** Row and head in one card: the row's 32 px X and the head's ghost pencil centred in one 44 px column, the head gap of a (24). */
function SmallControls() {
  // The X's slot is 44 px (its hit area), the head's column by default (SettingsCard trail): no measuring.
  return (
    <div>
      <SettingsCard title="Effects" frame head="b" body="list" gap={24} trail action={<GhostEdit label="Edit effects" />}>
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
    <SettingsCard title="Spell filter" frame head="b" gap={16}>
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
            <SettingsRow label="Ritual only" hint="Spells with the ritual tag"><OnOff label="Ritual only" checked={ritual} onChange={setRitual} /></SettingsRow>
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

        <Section id="H" title="Überschriften" question="Abstand Kopf → erste Tinte (bei klickbaren Zeilen: ihr Kasten) 12 / 16 / 20 / 24, Gewicht, Symbol, nur der Kopf größer. Daneben: heute.">
          <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2 xl:grid-cols-3">
            <HeadToday />
            <HeadSet id="H-16-16" look={{ size: 16, gap: 16 }} caption="16 / 600, Abstand 16" />
            <HeadSet id="H-gap-12" look={{ size: 16, gap: 12 }} caption="16 / 600, Abstand 12" />
            <HeadSet id="H-gap-20" look={{ size: 16, gap: 20 }} caption="16 / 600, Abstand 20" />
            <HeadSet id="H-gap-24" look={{ size: 16, gap: 24 }} caption="16 / 600, Abstand 24" />
            <HeadSet id="H-icon" look={{ size: 16, gap: 16, icon: true }} caption="16 / 600 mit 20-px-Symbol, Abstand 16" />
            <HeadSet id="H-weight" look={{ size: 16, gap: 16, bold: true, icon: true }} caption="16 / 700 mit Symbol, Abstand 16" />
            <HeadSet id="H-size-20-headonly" look={{ size: 20, gap: 16 }} caption="nur der Kopf 20 / 600, Unter-Überschrift 16, Abstand 16" />
          </div>
        </Section>

        <Section id="a" title="Kartenkopf" question="A (heute) oder B. B mit Abstand 24 (Skalenwert); ein Rest-Überlapp mit der 46 px hohen Schalterfläche steht in der Legende.">
          <div className="grid max-w-3xl grid-cols-1 gap-6 md:grid-cols-2">
            <HeadSample id="a-A-framed" head="a" frame gap={16} />
            <HeadSample id="a-B-framed" head="b" frame gap={24} />
            <HeadSample id="a-A-flat" head="a" frame={false} gap={16} />
            <HeadSample id="a-B-flat" head="b" frame={false} gap={24} />
          </div>
        </Section>

        <Section id="c" title="Feldstapel" question="Noch offen: Feld bis zum nächsten Label 12 oder 16 (Kopf → erstes Label gleich).">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {([12, 16] as const).map((step) => (
              <Stage key={step} id={`c-${step}`} caption={`Kopf → Label und Feld → nächstes Label ${step} px`}>
                <SettingsCard title="Teleport" frame head="b" gap={step}>
                  <Block loose={step === 16}>
                    {FIELDS.map(([label, value], i) => (
                      <Block key={label}>
                        <FieldLabel htmlFor={`c${step}-${i}`}>{label}</FieldLabel>
                        <Input id={`c${step}-${i}`} className={FIELD} defaultValue={value} />
                      </Block>
                    ))}
                  </Block>
                </SettingsCard>
              </Stage>
            ))}
          </div>
        </Section>

        <Section id="d" title="Inventar mit Münze D">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="d" caption="Münze 24 px, Buchstaben 12 px fett (entschieden), Preisspalte = längster Preis, Härtetest 30.000 gp und 160k gp">
              <SettingsCard title="Inventory" head="b" body="list" gap={16}><ItemRows items={[...ITEMS, ...STRESS]} /></SettingsCard>
              {/* All five metals, for the centring measurement: a mock strip, not UI. */}
              <div data-coins="" className={`legend mt-3 flex flex-wrap items-center gap-3 rounded-lg border-2 border-dashed ${MOCK_LINE} px-3 py-2`}>
                <span className={`text-sm font-bold ${MOCK_INK}`}>Mock</span>
                {COINS.map((c) => <UnitCoin key={c} coin={c} size={24} named />)}
              </div>
            </Stage>
          </div>
        </Section>

        <Section id="e" title="Mehrfachauswahl, wenige Optionen">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="e1" caption="Zauberkomponenten V / S / M als Pillen, 32 px sichtbar, 44 px Fläche"><ComponentPills /></Stage>
          </div>
        </Section>

        <Section id="g" title="Farben (Theme D, entschieden)">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="g" caption="Theme D, Text auf der Kartenfläche">
              <SettingsCard title="Inks" frame head="b" gap={16}><BlockRows><InkRows /></BlockRows></SettingsCard>
            </Stage>
          </div>
        </Section>

        <Section id="h" title="Status „Local only“ (entschieden)">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="h" caption="Gedämpfte Pille neben dem Titel">
              <SettingsCard title="Display">
                <BlockRows>
                  <Row title="Reduce motion" pill={<Tag>Local only</Tag>} line="Calmer motion"
                    trailing={<OnOff label="Reduce motion" checked={motion} onChange={setMotion} />} />
                </BlockRows>
              </SettingsCard>
            </Stage>
          </div>
        </Section>

        <Section id="i" title="Kleine Bedienelemente (32 px sichtbar, 44 px Fläche, entschieden)" question="Der Kopf folgt Abschnitt a (A/B offen), hier Kopf B mit Abstand 24.">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="i" caption="Zeile und Kopf in einer Karte: X und Stift in einer Spalte"><SmallControls /></Stage>
          </div>
        </Section>
      </div>
    </main>
  );
}
