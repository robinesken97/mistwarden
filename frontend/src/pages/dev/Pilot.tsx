// Added for Mistwarden on 2026-12-15.
// ============================================
// The pilot page: the last open UI values side by side, for the owner to pick, built only from the shared components
// (dev-only route /dev/pilot, App.tsx, never in a production build). Every variant is an opt-in prop of a shared
// component, so the app itself is unchanged. data-pilot marks each variant (its id is the screenshot's name); the legend
// lives outside the page (the capture script's compose step); the section banners and captions are mock-only (magenta,
// dashed, German) and sit above the samples, never inside one. Book names are invented, other names SRD 5.1.
// Round 2 (owner 15.12.): the decided values are baked in (coin 24 px with 12 px letters, theme D inks, the "Local only"
// pill, 32 px small controls with a 44 px hit area, the 16 / line / 16 block break); trailing controls stand in one
// centred column per card (head action and rows alike).
//   H  headings: size 16 / 18 / 20 and head-to-first-row gap 12 / 16 / 20 / 24, in a card, over ringed rows, over a group
//   a  card and section heads, A (a 44 px head box) and B (the title line, a ghost icon button), with a button, gap 16
//   c  a stack of three fields, field to the next label 12 or 16 px (still open)
//   d  inventory rows with the decided coin, one price slot per card sized for the longest price
//   e  choosing: four inline pills, and the source list as the shared menu (three search-air and width variants)
//   f  touch: the same menu and a row with a trailing control (the screenshot script sets a coarse pointer)
//   g  theme D's inks; h  the "Local only" pill; i  small controls, row and head in one card
// ============================================

import { useLayoutEffect, useRef, useState } from 'react';
import { Pencil, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import CheckChip from '@/components/ui/CheckChip';
import Price, { UnitCoin, type Coin } from '@/components/ui/Price';
import StateIcon from '@/components/ui/StateIcon';
import TogglePill from '@/components/ui/TogglePill';
import { Row, RowGroup } from '@/components/ui/Row';
import { Block, BlockHeader, BlockRows, BlockStack } from '@/components/ui/Block';
import { FIELD, FieldLabel, OnOff, SettingsCard, SettingsRow, Tag } from '@/components/ui/SettingsBlocks';
import { Input, Select } from '@/components/ui/Input';
import { MenuPanel, type MenuItem, type MenuLook } from '@/components/ui/MenuPanel';
import { ItemRow, StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { itemType } from '@/utils/libraryRowContent';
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
const ITEMS = [
  { name: 'Longsword', parts: ['Martial weapon', '3 lb'], cost: 1500, icon: 'target' as const },
  { name: 'Crowbar', parts: ['Adventuring gear', '5 lb'], cost: 200, icon: 'glyph' as const },
  { name: 'Torch', parts: ['Adventuring gear', '1 lb'], cost: 1, icon: 'sun' as const },
  { name: 'Potion of Healing', parts: ['Potion', 'Common'], cost: 5000, icon: 'drop' as const },
  { name: 'Lamp oil (flask)', parts: ['Adventuring gear', '1 lb'], cost: 10, icon: 'glyph' as const },
];

/** Inventory rows with the decided coin (d2: 24 px, 12 px letters), the price slot sized for the card's longest price. */
function ItemRows({ count = ITEMS.length }: { count?: number }) {
  const ref = useWidest<HTMLUListElement>('.library-row-price > *', '--item-price');
  return (
    <ul ref={ref} className="@container library-rows-item">
      {ITEMS.slice(0, count).map((it) => (
        <ItemRow key={it.name} symbol={ring(it.icon)} name={it.name} parts={it.parts} rarity={itemType('common').label} price={<Price costCp={it.cost} around={24} />} expanded={false} onToggle={() => {}} />
      ))}
    </ul>
  );
}

/** The three heading contexts at one size, weight and gap: a framed settings card, a list head over ringed rows, a flat section with groups. */
function HeadSet({ id, size, gap, bold = false, caption }: { id: string; size: Size; gap: Gap; bold?: boolean; caption: string }) {
  return (
    <Stage id={id} caption={caption}>
      <div className="flex flex-col gap-6">
        <div data-ctx="1"><SettingsCard title="Spellcasting" frame head="b" gap={gap} titleSize={size} titleBold={bold}><SampleRows /></SettingsCard></div>
        <div data-ctx="2"><Flat><SettingsCard title="Inventory" head="b" body="list" gap={gap} titleSize={size} titleBold={bold}><ItemRows count={2} /></SettingsCard></Flat></div>
        <div data-ctx="3">
          <Flat>
            <SettingsCard title="Sources" head="b" gap={gap} titleSize={size} titleBold={bold}>
              <RowGroup title="Recent" subSize={size} gap={gap}>
                <Row title="Tome of Lanterns" line="Supplement, TOL" />
              </RowGroup>
              <RowGroup title="Core" subSize={size} gap={gap}>
                <Row title="Lantern Rules Primer" line="Core rules, LRP" />
                <Row title="Codex of the Hollow Vale" line="Core rules, CHV" />
              </RowGroup>
            </SettingsCard>
          </Flat>
        </div>
      </div>
    </Stage>
  );
}

// ---- a: heads --------------------------------------------------------------------------------------------------

function HeadSample({ id, head, frame, gap = 16 }: { id: string; head: 'a' | 'b'; frame: boolean; gap?: Gap }) {
  const trail = useWidest<HTMLDivElement>(TRAIL, '--trail-slot');
  const card = (
    <SettingsCard title="Spellcasting" head={head} frame={frame} gap={gap} trail
      action={head === 'a' ? <Button variant="soft" data-pilot-hit="head">Edit</Button> : <GhostEdit label="Edit spellcasting" />}>
      <SampleRows />
    </SettingsCard>
  );
  const caption = `${head === 'a' ? 'Kopf A (44-px-Kopfbox, „Edit“)' : 'Kopf B (Titelzeile, Ghost-Stift)'} · ${frame ? 'gerahmt' : 'flach'} · Kopf → erste Zeile ${gap}`;
  return <Stage id={id} caption={caption}><div ref={trail} className="flex flex-1 flex-col">{frame ? card : <Flat>{card}</Flat>}</div></Stage>;
}

// ---- e / f: the source list ------------------------------------------------------------------------------------

const BOOKS: Array<{ name: string; tag: string; group: string }> = [
  { name: 'Lantern Rules Primer', tag: 'LRP', group: 'Core' },
  { name: 'Codex of the Hollow Vale', tag: 'CHV', group: 'Core' },
  { name: 'Bestiary of the Ashen Marsh', tag: 'BAM', group: 'Core' },
  { name: 'Cinderfen Codex', tag: 'CFC', group: 'Supplements' },
  { name: 'Greywater Almanac', tag: 'GWA', group: 'Supplements' },
  { name: 'Tome of Lanterns', tag: 'TOL', group: 'Supplements' },
  { name: 'Saltmarch Gazetteer', tag: 'SMG', group: 'Supplements' },
  { name: 'Field Guide to Thornwood', tag: 'FGT', group: 'Supplements' },
  { name: 'The Drowned Bell', tag: 'TDB', group: 'Adventures' },
  { name: 'Night at Kettle Ford', tag: 'NKF', group: 'Adventures' },
  { name: 'Ruins of Varn Hollow', tag: 'RVH', group: 'Adventures' },
  { name: 'The Ninth Lantern', tag: 'TNL', group: 'Adventures' },
];
const CHOSEN = 'TOL';
const BOOK_ITEMS: MenuItem[] = BOOKS.map((b) => ({ label: b.name, hint: b.tag, group: b.group, selected: b.tag === CHOSEN }));

/** The source list as the app's Select, with the pilot's menu look. */
function SourceSelect({ look }: { look: MenuLook }) {
  const [value, setValue] = useState(CHOSEN);
  return (
    <Select aria-label="Source" value={value} onChange={(e) => setValue(e.target.value)} menuLook={look} className="w-auto">
      {['Core', 'Supplements', 'Adventures'].map((g) => (
        <optgroup key={g} label={g}>
          {BOOKS.filter((b) => b.group === g).map((b) => <option key={b.tag} value={b.tag} data-hint={b.tag} data-short={b.tag}>{b.name}</option>)}
        </optgroup>
      ))}
    </Select>
  );
}

/** The menu drawn open in the page (inline), the row next to the chosen one under the pointer (a simulated hover). */
function OpenMenu({ id, look }: { id: string; look: MenuLook }) {
  const anchor = useRef<HTMLElement>(null);
  const [active, setActive] = useState(4);
  return <MenuPanel id={id} anchor={anchor} items={BOOK_ITEMS} active={active} onActive={setActive} onChoose={() => {}} aria-label="Source" look={{ ...look, inline: true }} />;
}

// Rows' highlights 4 px apart (2 px inside each row), the sub-header 16 px of ink over its first row (as H); search air 12 or 16 from the frame.
const LOOK_12: MenuLook = { compact: true, width: 'words', apart: true, subGap: 16, search: { label: 'Search books', air: 12 } };
const LOOK_16: MenuLook = { ...LOOK_12, search: { label: 'Search books', air: 16 } };
const LOOK_WIDE: MenuLook = { ...LOOK_12, width: 'wide' };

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
      <SettingsCard title="Effects" frame head="b" body="list" gap={16} trail action={<GhostEdit label="Edit effects" />}>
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

// ---- the page --------------------------------------------------------------------------------------------------

const Section = ({ id, title, question, children }: { id: string; title: string; question?: string; children: React.ReactNode }) => (
  <section data-pilot-section={id} className="flex flex-col gap-4">
    <Banner id={id} title={title} question={question} />
    {children}
  </section>
);

export default function Pilot() {
  const [pills, setPills] = useState<Record<string, boolean>>({ Self: true, Touch: false, '30 ft': false, '60 ft': false });
  const [conc, setConc] = useState(true);
  const [motion, setMotion] = useState(true);
  return (
    <main className="relative z-10 flex min-h-page flex-col items-center bg-canvas px-4 py-6 text-ink md:px-6">
      <div className="flex w-full max-w-[85rem] flex-col gap-12">
        <h1 className="sr-only">Pilot: open values</h1>

        <Section id="H" title="Überschriften" question="Größe 16 / 18 / 20 bei Abstand 16, und Abstand 12 / 16 / 20 / 24 bei Größe 16. Unter-Überschriften folgen derselben Stufe.">
          <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2 xl:grid-cols-3">
            <HeadSet id="H-16-16" size={16} gap={16} caption="16 / 600, Abstand 16 (heute die Größe)" />
            <HeadSet id="H-size-18" size={18} gap={16} caption="18 / 600, Abstand 16" />
            <HeadSet id="H-size-20" size={20} gap={16} caption="20 / 600, Abstand 16" />
            <HeadSet id="H-gap-12" size={16} gap={12} caption="16 / 600, Abstand 12" />
            <HeadSet id="H-gap-20" size={16} gap={20} caption="16 / 600, Abstand 20" />
            <HeadSet id="H-gap-24" size={16} gap={24} caption="16 / 600, Abstand 24" />
            <HeadSet id="H-weight" size={16} gap={16} bold caption="16 / 700, Abstand 16 (Gewicht statt Größe)" />
          </div>
        </Section>

        <Section id="a" title="Kartenkopf" question="A oder B, beide mit Abstand 16 (der Wert kommt aus H). Kopf-Button und Zeilen-Schalter stehen in einer gemeinsamen, mittigen Spalte.">
          <div className="grid max-w-3xl grid-cols-1 gap-6 md:grid-cols-2">
            <HeadSample id="a-A-framed" head="a" frame />
            <HeadSample id="a-B-framed" head="b" frame />
            <HeadSample id="a-A-flat" head="a" frame={false} />
            <HeadSample id="a-B-flat" head="b" frame={false} />
            <HeadSample id="a-B-framed-nooverlap" head="b" frame gap={24} />
          </div>
        </Section>

        <Section id="c" title="Feldstapel" question="Noch offen: Feld bis zum nächsten Label 12 oder 16.">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {([12, 16] as const).map((step) => (
              <Stage key={step} id={`c-${step}`} caption={`Feld bis zum nächsten Label ${step} px`}>
                <SettingsCard title="Character">
                  <Block loose={step === 16}>
                    {['Name', 'Armor Class', 'Speed'].map((label, i) => (
                      <Block key={label}>
                        <FieldLabel htmlFor={`c${step}-${i}`}>{label}</FieldLabel>
                        <Input id={`c${step}-${i}`} className={FIELD} defaultValue={['Brann', '16', '30 ft'][i]} />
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
            <Stage id="d" caption="Münze 24 px, Buchstaben 12 px fett (entschieden), Preisspalte = längster Preis">
              <SettingsCard title="Inventory" head="b" body="list" gap={16}><ItemRows /></SettingsCard>
              {/* All five metals, for the centring measurement (mock strip under the card). */}
              <div data-coins="" className="flex flex-wrap items-center gap-3 pt-3">{COINS.map((c) => <UnitCoin key={c} coin={c} size={24} named />)}</div>
            </Stage>
          </div>
        </Section>

        <Section id="e" title="Auswählen">
          <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2 xl:grid-cols-3">
            <Stage id="e1" caption="4 Pillen, Quellen-Auswahl als Select (geschlossen)" className="md:col-span-2 xl:col-span-3">
              <SettingsCard title="Casting">
                <BlockStack>
                  <Block>
                    <BlockHeader tone="sub">Range</BlockHeader>
                    <div className="flex flex-wrap gap-2">
                      {Object.keys(pills).map((k) => <TogglePill key={k} on={pills[k]} onToggle={() => setPills({ ...pills, [k]: !pills[k] })}>{k}</TogglePill>)}
                    </div>
                  </Block>
                  <BlockRows ruleFirst>
                    <SettingsRow label="Source" hint="12 books in 3 groups"><SourceSelect look={LOOK_12} /></SettingsRow>
                  </BlockRows>
                </BlockStack>
              </SettingsCard>
            </Stage>
            <Stage id="e2" caption="Offen · Suche 12 · Wörterbreite"><OpenMenu id="pilot-menu-12" look={LOOK_12} /></Stage>
            <Stage id="e3" caption="Offen · Suche 16 · Wörterbreite"><OpenMenu id="pilot-menu-16" look={LOOK_16} /></Stage>
            <Stage id="e4" caption="Offen · Suche 12 · Zellenbreite"><OpenMenu id="pilot-menu-wide" look={LOOK_WIDE} /></Stage>
          </div>
        </Section>

        <Section id="f" title="Touch">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="f" caption="Zeile mit Schalter und Quellen-Auswahl">
              <SettingsCard title="Preferences">
                <BlockRows>
                  <SettingsRow label="Concentration checks" hint="Asked when you take damage"><OnOff label="Concentration checks" checked={conc} onChange={setConc} /></SettingsRow>
                  <SettingsRow label="Source" hint="Where the list comes from"><SourceSelect look={LOOK_12} /></SettingsRow>
                </BlockRows>
              </SettingsCard>
            </Stage>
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

        <Section id="i" title="Kleine Bedienelemente (32 px sichtbar, 44 px Fläche, entschieden)" question="Der Kopf folgt Abschnitt a (A/B offen), hier Kopf B.">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="i" caption="Zeile und Kopf in einer Karte: X und Stift in einer Spalte"><SmallControls /></Stage>
          </div>
        </Section>
      </div>
    </main>
  );
}
