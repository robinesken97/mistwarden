// Added for Mistwarden on 2026-12-15.
// ============================================
// The pilot page: the last open UI values side by side, for the owner to pick, built only from the shared components
// (dev-only route /dev/pilot, App.tsx, never in a production build). Every variant is an opt-in prop of a shared
// component, so the app itself is unchanged. data-pilot marks each variant for the screenshot script's markers;
// the legend lives outside the page. Book names are invented, other names SRD 5.1.
//   a  card and section heads, A (a 44 px head box) and B (the title line, a ghost icon button overhanging)
//   b  a block break with a hairline, 16 / line / 16
//   c  a stack of three fields, field to the next label 12 or 16 px
//   d  price coin variant D (the unit inside the coin) at two coin sizes
//   e  choosing: four inline pills, and a 12-book source list as the shared menu (32 px rows, centred check, search)
//   f  touch: the same menu and a row with a trailing control (the screenshot script sets a coarse pointer)
//   g  the old accent inks (origin/dev 8e7ea5e4) and theme D's, as text on the card surface, with their contrast
//   h  the "Local only" status tag: a pill beside the label, or a word starting the second line
//   i  small controls: a 32 px icon button and chip with a 44 px hit area, or a 44 px drawn box
// ============================================

import { useLayoutEffect, useRef, useState } from 'react';
import { Pencil, Wand2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import CheckChip from '@/components/ui/CheckChip';
import Price, { UnitCoin, type Coin } from '@/components/ui/Price';
import StateIcon from '@/components/ui/StateIcon';
import TogglePill from '@/components/ui/TogglePill';
import { Row } from '@/components/ui/Row';
import { Block, BlockHeader, BlockRows, BlockStack } from '@/components/ui/Block';
import { FIELD, FieldLabel, OnOff, SettingsCard, SettingsRow, Tag } from '@/components/ui/SettingsBlocks';
import { Input, Select } from '@/components/ui/Input';
import { MenuPanel, type MenuItem, type MenuLook } from '@/components/ui/MenuPanel';
import { ItemRow, StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { itemType } from '@/utils/libraryRowContent';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';

const ring = (icon: StateIconName) => (
  <span aria-hidden="true" className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted">
    <StateIcon name={icon} size={20} />
  </span>
);

// ---- a: heads --------------------------------------------------------------------------------------------------

/** Two settings rows, the body every head sample shares. */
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

function HeadSample({ id, head, frame, button }: { id: string; head: 'a' | 'b'; frame: boolean; button: boolean }) {
  // A today: a filled control in the head (as ProfilePage's Edit); framed, PromptCard's 44 px head box, flat, the untouched
  // SettingsCard head (24 px, the action overhanging). B: a ghost icon button on the title line.
  const action = !button ? undefined : head === 'a'
    ? <Button variant="soft">Edit</Button>
    : <Button variant="soft-ghost" iconOnly icon={Pencil} aria-label="Edit spellcasting" />;
  return (
    <div data-pilot={id}>
      <SettingsCard title="Spellcasting" head={head === 'b' ? 'b' : frame ? 'a' : undefined} frame={frame} action={action}><SampleRows /></SettingsCard>
    </div>
  );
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

/** The menu drawn open in the page (inline), one row under the pointer. */
function OpenMenu({ id, look }: { id: string; look: MenuLook }) {
  const anchor = useRef<HTMLElement>(null);
  const [active, setActive] = useState(4);
  return <MenuPanel id={id} anchor={anchor} items={BOOK_ITEMS} active={active} onActive={setActive} onChoose={() => {}} aria-label="Source" look={{ ...look, inline: true }} />;
}

const LOOK_12: MenuLook = { compact: true, width: 'words', search: { label: 'Search books', air: 12 } };
const LOOK_16: MenuLook = { compact: true, width: 'words', search: { label: 'Search books', air: 16 } };
const LOOK_WIDE: MenuLook = { compact: true, width: 'wide', search: { label: 'Search books', air: 12 } };

// ---- g: inks ---------------------------------------------------------------------------------------------------

// The accent inks of the default dark theme on origin/dev 8e7ea5e4 (index.css), before theme D.
const OLD_INKS: Record<string, string> = {
  brand: '202 195 237', spirit: '199 182 241', danger: '225 157 152', success: '50 204 100',
  warning: '237 176 71', info: '129 171 230', damage: '225 152 193', check: '53 202 216',
};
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

function InkRows({ old }: { old: boolean }) {
  // Theme D's values as the page has them (index.css), read once it is drawn.
  const [vars, setVars] = useState<Record<string, string> | null>(null);
  useLayoutEffect(() => {
    const cs = getComputedStyle(document.documentElement);
    setVars(Object.fromEntries(['surface', ...Object.keys(OLD_INKS)].map((k) => [k, cs.getPropertyValue(k === 'surface' ? '--rgb-bg-surface' : `--rgb-${k}-ink`).trim()])));
  }, []);
  if (!vars) return null;
  return (
    <>
      {Object.keys(OLD_INKS).map((k) => {
        const rgb = old ? OLD_INKS[k] : vars[k];
        return (
          <Row key={k} title={<span style={{ color: `rgb(${rgb})` }}>{INK_NAMES[k]}</span>} line={`${contrast(rgb, vars.surface).toFixed(1)}:1 on the card, rgb ${rgb}`} />
        );
      })}
    </>
  );
}

// ---- the page --------------------------------------------------------------------------------------------------

const COINS: Coin[] = ['gp', 'sp', 'cp', 'pp', 'ep'];
const ITEMS = [
  { name: 'Longsword', parts: ['Martial weapon', '3 lb'], cost: 1500, icon: 'target' as const },
  { name: 'Crowbar', parts: ['Adventuring gear', '5 lb'], cost: 200, icon: 'glyph' as const },
  { name: 'Torch', parts: ['Adventuring gear', '1 lb'], cost: 1, icon: 'sun' as const },
  { name: 'Potion of Healing', parts: ['Potion', 'Common'], cost: 5000, icon: 'drop' as const },
  { name: 'Lamp oil (flask)', parts: ['Adventuring gear', '1 lb'], cost: 10, icon: 'glyph' as const },
];

function CoinRows({ size }: { size: 20 | 24 }) {
  return (
    <ul className="@container library-rows-item">
      {ITEMS.map((it) => (
        <ItemRow key={it.name} symbol={ring(it.icon)} name={it.name} parts={it.parts} rarity={itemType('common').label} price={<Price costCp={it.cost} around={size} />} expanded={false} onToggle={() => {}} />
      ))}
    </ul>
  );
}

export default function Pilot() {
  const [pills, setPills] = useState<Record<string, boolean>>({ Self: true, Touch: false, '30 ft': false, '60 ft': false });
  const [conc, setConc] = useState(true);
  const [mark1, setMark1] = useState(true);
  const [mark2, setMark2] = useState(true);
  return (
    <main className="relative z-10 flex min-h-page flex-col items-center bg-canvas px-4 py-6 text-ink md:px-6">
      <div className="w-full max-w-[85rem]">
        <h1 className="font-heading text-xl font-semibold">Pilot: open values</h1>
        <div className="mt-6 grid gap-6 md:grid-cols-2">

          <section data-pilot-section="a" className="grid gap-6 md:col-span-2 md:grid-cols-2 xl:grid-cols-4">
            <HeadSample id="a1" head="a" frame button />
            <HeadSample id="a2" head="b" frame button />
            <HeadSample id="a3" head="a" frame={false} button />
            <HeadSample id="a4" head="b" frame={false} button />
            <HeadSample id="a5" head="a" frame button={false} />
            <HeadSample id="a6" head="b" frame button={false} />
            <HeadSample id="a7" head="a" frame={false} button={false} />
            <HeadSample id="a8" head="b" frame={false} button={false} />
          </section>

          <div data-pilot-section="b">
            <SettingsCard title="Block break">
              <div data-pilot="b1">
                <BlockStack>
                  <Block>
                    <BlockHeader icon={Wand2}>Spell</BlockHeader>
                    <Input aria-label="Spell" className={FIELD} defaultValue="Misty Step" />
                  </Block>
                  <Block className="block-group">
                    <BlockHeader icon={Wand2}>Destination</BlockHeader>
                    <Input aria-label="Destination" className={FIELD} defaultValue="30 ft, a space you can see" />
                  </Block>
                </BlockStack>
              </div>
            </SettingsCard>
          </div>

          <div data-pilot-section="c" className="grid gap-6 md:grid-cols-2">
            {[false, true].map((loose) => (
              <div key={String(loose)} data-pilot={loose ? 'c2' : 'c1'}>
                <SettingsCard title={loose ? 'Fields, 16 apart' : 'Fields, 12 apart'}>
                  <Block loose={loose}>
                    {['Name', 'Armor Class', 'Speed'].map((label, i) => (
                      <Block key={label}>
                        <FieldLabel htmlFor={`c${loose ? 2 : 1}-${i}`}>{label}</FieldLabel>
                        <Input id={`c${loose ? 2 : 1}-${i}`} className={FIELD} defaultValue={['Brann', '16', '30 ft'][i]} />
                      </Block>
                    ))}
                  </Block>
                </SettingsCard>
              </div>
            ))}
          </div>

          {([20, 24] as const).map((size, n) => (
            <div key={size} data-pilot-section={n === 0 ? 'd' : undefined} data-pilot={`d${n + 1}`}>
              <SettingsCard title={`Coin ${size} px`} body="list">
                <CoinRows size={size} />
                <div className="flex flex-wrap items-center gap-3 pt-3">{COINS.map((c) => <UnitCoin key={c} coin={c} size={size} named />)}</div>
              </SettingsCard>
            </div>
          ))}

          <div data-pilot-section="e" data-pilot="e1">
            <SettingsCard title="Choosing">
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
          </div>

          <div className="grid items-start gap-6 md:col-span-2 md:grid-cols-2 xl:grid-cols-3">
            <div data-pilot="e2"><OpenMenu id="pilot-menu-12" look={LOOK_12} /></div>
            <div data-pilot="e3"><OpenMenu id="pilot-menu-16" look={LOOK_16} /></div>
            <div data-pilot="e4"><OpenMenu id="pilot-menu-wide" look={LOOK_WIDE} /></div>
          </div>

          <div data-pilot-section="f" data-pilot="f1">
            <SettingsCard title="Touch">
              <BlockRows>
                <SettingsRow label="Concentration checks" hint="Asked when you take damage"><OnOff label="Concentration checks" checked={conc} onChange={setConc} /></SettingsRow>
                <SettingsRow label="Source" hint="Where the list comes from"><SourceSelect look={LOOK_12} /></SettingsRow>
              </BlockRows>
            </SettingsCard>
          </div>

          <div data-pilot-section="g" className="grid gap-6 md:col-span-2 md:grid-cols-2">
            {[false, true].map((old) => (
              <div key={String(old)} data-pilot={old ? 'g2' : 'g1'}>
                <SettingsCard title={old ? 'Old inks' : 'Theme D inks'} frame head="b">
                  <BlockRows><InkRows old={old} /></BlockRows>
                </SettingsCard>
              </div>
            ))}
          </div>

          <div data-pilot-section="h">
            <SettingsCard title="Status tag">
              <BlockRows>
                <Row data-pilot="h1" title="Reduce motion" pill={<Tag>Local only</Tag>} line="Calmer motion"
                  trailing={<OnOff label="Reduce motion" checked={mark1} onChange={setMark1} />} />
                <Row data-pilot="h2" title="Reduce motion" tag="Local only" line="Calmer motion"
                  trailing={<OnOff label="Reduce motion (status word)" checked={mark2} onChange={setMark2} />} />
              </BlockRows>
            </SettingsCard>
          </div>

          <div data-pilot-section="i" className="grid gap-6 md:col-span-2 md:grid-cols-2">
            {[true, false].map((small) => (
              <div key={String(small)} data-pilot={small ? 'i1' : 'i2'} className="flex flex-col gap-6">
                <SettingsCard title={small ? 'Drawn 32, hit 44' : 'Drawn 44'} body="list">
                  <ul>
                    <StaticLibraryRow symbol={ring('bless')} name="Bless" parts={['1 min']}
                      slots={[
                        { width: 96, node: <CheckChip chip={small ? 'hit' : 'box'} defaultChecked data-pilot-hit={small ? 'chip-small' : 'chip-box'}>Hidden</CheckChip> },
                        { width: 44, node: <IconButton icon={X} size={small ? 'hit' : 'box'} label={small ? 'End Bless' : 'End Bless (44)'} data-pilot-hit={small ? 'row-small' : 'row-box'} /> },
                      ]} />
                  </ul>
                </SettingsCard>
                <SettingsCard title="Bless" frame head={small ? 'b' : 'a'}
                  action={<IconButton icon={Pencil} size={small ? 'hit' : 'box'} label={small ? 'Edit Bless' : 'Edit Bless (44)'} data-pilot-hit={small ? 'head-small' : 'head-box'} />}>
                  <BlockRows>
                    <Row title="Concentration" line="1 minute" />
                  </BlockRows>
                </SettingsCard>
              </div>
            ))}
          </div>

        </div>
      </div>
    </main>
  );
}
