// Added for Mistwarden on 2026-12-15.
// ============================================
// The pilot page: the last open UI values side by side, for the owner to pick, built only from the shared components
// (dev-only route /dev/pilot, App.tsx, never in a production build). Every variant is an opt-in prop of a shared
// component, so the app itself is unchanged. data-pilot marks each sample (its id is the screenshot's name); the legend
// lives outside the page (the capture script's compose step); the section banners and captions are mock-only (magenta,
// dashed, German) and sit above the samples, never inside one. Book names are invented, other names SRD 5.1.
// Round 4 (owner 15.12.): gaps are measured to the ink (a ringed row: its ring), as rules and checker measure.
//   H    today's live heads, and head candidates K1-K3 at a 24 px gap in the same three contexts (head B)
//   U    sub-header to the first row 12 or 16, over clickable inventory rows (one hovered)
//   c    a stack of three fields, field to the next label 12 or 16 px (still open)
//   d    inventory rows with the decided coin, list prices from 10.000 short (30k, 160k); the coin letters' two trims
//   e1 choosing several of few options: pills;  g  theme D's inks;  h  the "Local only" pill;  i  small controls
// ============================================

import { useLayoutEffect, useRef, useState } from 'react';
import { Backpack, Crown, Ellipsis, Pencil, Sparkles, UserMinus, UserPlus, WandSparkles, X, Book } from 'lucide-react';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import CheckChip from '@/components/ui/CheckChip';
import Price, { UnitCoin, type Coin } from '@/components/ui/Price';
import StateIcon from '@/components/ui/StateIcon';
import TogglePill from '@/components/ui/TogglePill';
import { Row, RowGroup, RowText } from '@/components/ui/Row';
import { Block, BlockHeader, BlockRows, BlockStack } from '@/components/ui/Block';
import { CAP, FIELD, FieldLabel, OnOff, SettingsCard, SettingsRow, Tag } from '@/components/ui/SettingsBlocks';
import { Input, Select } from '@/components/ui/Input';
import { Avatar, ItemRow, RowPill, StaticLibraryRow } from '@/components/campaign/LibraryRow';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import type { MenuItem } from '@/components/ui/menu';
import { CampaignRole } from '@/types';
import { CAMPAIGN_ROLE_LABEL as ROLE_FULL, CAMPAIGN_ROLE_SHORT as ROLE_SHORT } from '@/utils/campaignRoles';
import { itemType } from '@/utils/libraryRowContent';
import { cn } from '@/utils/cn';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';

type Gap = 12 | 16 | 20 | 24;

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

/** The one head button of head B: a ghost pencil, 32 px drawn, 44 px hit area (i1). */
function GhostEdit({ label }: { label: string }) {
  return <IconButton icon={Pencil} size="hit" ghost label={label} data-pilot-hit="head" />;
}

// ---- shared sample bodies --------------------------------------------------------------------------------------

/** Two settings rows (switch and second line). `hit44`: the switch's hit area exactly 44 px high (OnOff opt-in; today 46). */
function SampleRows({ hit44 = false, bare = false }: { hit44?: boolean; bare?: boolean }) {
  const [a, setA] = useState(true);
  const [b, setB] = useState(false);
  const rows = (
    <>
      <SettingsRow label="Concentration checks" hint="Asked when you take damage"><OnOff label="Concentration checks" checked={a} onChange={setA} hit44={hit44} /></SettingsRow>
      <SettingsRow label="Spell slots on the sheet" hint="Shown as pips"><OnOff label="Spell slots on the sheet" checked={b} onChange={setB} hit44={hit44} /></SettingsRow>
    </>
  );
  // bare: the rows straight in the card, as the live cards hold them (CampaignSettings Chat, Export).
  return bare ? rows : <BlockRows>{rows}</BlockRows>;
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

/** Inventory rows with the decided coin (d2: 24 px, 12 px letters), the price slot sized for the card's longest price. */
function ItemRows({ items = ITEMS, count = items.length, className }: { items?: Item[]; count?: number; className?: string }) {
  const ref = useWidest<HTMLUListElement>('.library-row-price > *', '--item-price');
  return (
    <ul ref={ref} className={cn('@container library-rows-item', className)}>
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

/** The two book groups (RulesSettings BookGroup). `candidate`: sub-headers sized to their capitals (ink-exact) and the 44 px switch. */
function BookGroups({ candidate = false }: { candidate?: boolean }) {
  const sub = candidate ? 16 : undefined;
  return (
    <>
      <RowGroup as="div" title="2014 books" count="2 of 2 allowed" subSize={sub}>
        <ul>
          <BookRow name="SRD 5.1" line="Built in" kind="builtIn" on hit44={candidate} />
          <BookRow name="Tome of Lanterns" line="TOL" kind="imported" on hit44={candidate} />
        </ul>
      </RowGroup>
      <RowGroup as="div" title="2024 books" count="0 of 1 allowed" subSize={sub}>
        <ul><BookRow name="Lantern Rules Primer" line="LRP" kind="next" on={false} hit44={candidate} /></ul>
      </RowGroup>
    </>
  );
}

// ---- H: heads --------------------------------------------------------------------------------------------------

/** A head candidate: size, weight, a 20 px accent icon 8 px before the words. */
interface HeadLook { size: 16 | 20; bold?: boolean; icon?: boolean }
const LOOKS = {
  K1: { size: 20 },
  K2: { size: 20, bold: true },
  K3: { size: 16, bold: true, icon: true },
} as const satisfies Record<string, HeadLook>;
type LookId = keyof typeof LOOKS;
/** The candidate shown in the sub-header pair, the touch image and the c stacks. */
const STRONG: LookId = 'K2';
const GAP_MT: Record<Gap, string> = { 12: 'mt-3', 16: 'mt-4', 20: 'mt-5', 24: 'mt-6' };
const GAP: Gap = 24;

/** The three contexts in one candidate's look, head B: a framed card (switch rows, the ghost pencil), a list card over ringed item rows, a flat section with sub-headers. */
function HeadSet({ id, look, gap = GAP, caption }: { id: string; look: HeadLook; gap?: Gap; caption: string }) {
  const trail = useWidest<HTMLDivElement>(TRAIL, '--trail-slot');
  const { size, bold, icon } = look;
  return (
    <Stage id={id} caption={caption}>
      <div className="flex flex-col gap-6">
        <div data-ctx="1" ref={trail}>
          <SettingsCard title="Spellcasting" frame head="b" gap={gap} titleSize={size} titleBold={bold} icon={icon ? WandSparkles : undefined} trail
            action={<GhostEdit label="Edit spellcasting" />}>
            <SampleRows hit44 />
          </SettingsCard>
        </div>
        <div data-ctx="2">
          <Flat>
            <SettingsCard title="Inventory" head="b" body="list" gap={gap} titleSize={size} titleBold={bold} icon={icon ? Backpack : undefined}>
              <ItemRows count={2} />
            </SettingsCard>
          </Flat>
        </div>
        <div data-ctx="3">
          <Flat>
            <section data-head-ctx="flat" className="flex flex-col">
              <BlockHeader size={size} bold={bold} icon={icon ? Sparkles : undefined}>Books in this campaign</BlockHeader>
              <div className={GAP_MT[gap]}><BookGroups candidate /></div>
            </section>
          </Flat>
        </div>
      </div>
    </Stage>
  );
}

// The live members list (CampaignSettings MEMBERS, as /dev/settings shows it to its GM): copied markup, sample members.
const ROLE_SLOT = 64;
const ACTION_SLOT = 44;
const ROLE_PICKER = 'min-h-11! w-16 pl-2! text-base aria-disabled:opacity-60';
const MORE_BUTTON = '-my-2 inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-muted hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:border-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink';
const ROLE_CHOICES = [CampaignRole.PLAYER, CampaignRole.SPECTATOR] as const;
const MEMBERS: { id: string; name: string; role: CampaignRole; sheets: number }[] = [
  { id: 'dm', name: 'Arlo', role: CampaignRole.GM, sheets: 0 },
  { id: 'p1', name: 'Ilse', role: CampaignRole.PLAYER, sheets: 1 },
  { id: 'p2', name: 'Tomas', role: CampaignRole.PLAYER, sheets: 0 },
  { id: 's1', name: 'Mara', role: CampaignRole.SPECTATOR, sheets: 0 },
];

function MembersCard() {
  const [roles, setRoles] = useState<Record<string, CampaignRole>>({});
  return (
    <SettingsCard title="Members">
      <ul>
        {MEMBERS.map((m) => {
          const isGm = m.role === CampaignRole.GM;
          const current = roles[m.id] ?? m.role;
          const line = isGm ? '' : m.sheets === 0 ? 'No sheet' : m.sheets === 1 ? '1 sheet' : `${m.sheets} sheets`;
          const items: MenuItem[] = isGm ? [] : [
            { kind: 'command', id: 'make-dm', label: 'Make DM', icon: Crown, title: `Make ${m.name} the DM`, run: () => {} },
            { kind: 'command', id: 'remove', label: 'Remove', icon: UserMinus, tone: 'danger', title: 'Remove from campaign', run: () => {} },
          ];
          const role = !isGm ? (
            <Select aria-label={`Role of ${m.name}`} title={ROLE_FULL[current]} value={current}
              onChange={(e) => { const next = ROLE_CHOICES.find((r) => r === e.target.value); if (next) setRoles({ ...roles, [m.id]: next }); }}
              display={ROLE_SHORT[current]} className={ROLE_PICKER}>
              {ROLE_CHOICES.map((choice) => <option key={choice} value={choice}>{ROLE_FULL[choice]}</option>)}
            </Select>
          ) : (
            <RowPill full={ROLE_FULL[m.role]}>{ROLE_SHORT[m.role]}</RowPill>
          );
          return (
            <StaticLibraryRow key={m.id} data-member-row={m.id} symbol={<Avatar name={m.name} />} name={m.name} parts={line ? [line] : []}
              slots={[
                { width: ROLE_SLOT, node: role },
                { width: ACTION_SLOT, node: items.length > 0 && (
                  <ScenesMenu label={`More for ${m.name}`} sheetTitle={m.name} title="More" items={items} buttonClassName={MORE_BUTTON}>
                    <Ellipsis className="size-5" aria-hidden="true" />
                  </ScenesMenu>
                ) },
              ]} />
          );
        })}
        <li data-row-item="">
          <button type="button" onClick={() => {}} className="row row-lead w-full text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
            <span className="row-ring"><span className="grid size-full place-items-center rounded-full bg-fill text-ink-secondary"><UserPlus className="size-5" aria-hidden="true" /></span></span>
            <RowText title="Invite player" line="They join once they accept" />
          </button>
        </li>
      </ul>
    </SettingsCard>
  );
}

/** Today's live heads: a default SettingsCard with ProfilePage's head action, the live members list, BlockHeader over the book groups. */
function HeadToday() {
  return (
    <Stage id="heute" caption="live: SettingsCard mit Kopf-Knopf (wie ProfilePage), Mitgliederliste (/dev/settings), BlockHeader über Gruppen">
      <div className="flex flex-col gap-6">
        <div data-ctx="1">
          <Flat>
            {/* ProfilePage "Profile Information": its head action, as called there. */}
            <SettingsCard title="Spellcasting" action={(
              <Button onClick={() => {}} variant="secondary" className="text-sm py-1.5 px-3">
                Edit
              </Button>
            )}>
              <SampleRows bare />
            </SettingsCard>
          </Flat>
        </div>
        <div data-ctx="2"><Flat><MembersCard /></Flat></div>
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

// ---- U: sub-header to the first row ---------------------------------------------------------------------------

/** The sheet's inventory groups (InventoryList): a clickable row (the symbol's button covers it, a hover fill) under each sub-header. */
const bare = (item: Item): Item => ({ ...item, parts: item.parts.slice(1) }); // live drops the kind its group names (dropKind)
const GROUPS: { label: string; items: Item[] }[] = [
  { label: 'Weapons', items: [bare(ITEMS[0])] },
  { label: 'Adventuring gear', items: [bare(ITEMS[1]), bare(ITEMS[2])] },
];
function InventoryGroups({ subGap }: { subGap: 12 | 16 }) {
  const [on, setOn] = useState<Record<string, boolean>>({ Longsword: true });
  return (
    <>
      {GROUPS.map((g) => (
        <RowGroup key={g.label} as="div" headAs="h4" title={g.label} count={g.items.length} subSize={16} gap={subGap}>
          <ul>
            {g.items.map((it) => (
              <StaticLibraryRow key={it.name} data-item-row=""
                className="[&>.library-row-static]:relative [&_.library-row-cell]:relative [&>.library-row-static]:hover:bg-ink/[.03]"
                symbol={<button type="button" aria-expanded={false} aria-label={`Details of ${it.name}`} onClick={() => {}}
                  className="block size-10 rounded-full after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)">{ring(it.icon)}</button>}
                name={it.name} parts={it.parts}
                slots={[
                  { width: 64, node: <span data-item-qty className="pr-3 text-base text-ink-secondary lining-nums tabular-nums"><span className={CAP}>1</span></span> },
                  { width: 44, node: it.name === 'Longsword' && <OnOff label={`${it.name}: equipped`} checked={!!on[it.name]} onChange={(v) => setOn({ ...on, [it.name]: v })} hit44 /> },
                ]} />
            ))}
          </ul>
        </RowGroup>
      ))}
    </>
  );
}

function SubSample({ subGap }: { subGap: 12 | 16 }) {
  const look: HeadLook = LOOKS[STRONG];
  return (
    <Stage id={`sub-${subGap}`} caption={`Unter-Überschrift → erste Zeile ${subGap} (Ring), Kopf ${STRONG}, Abstand ${GAP}`}>
      <Flat>
        <section data-head-ctx="flat" className="flex flex-col">
          <BlockHeader size={look.size} bold={look.bold}>Inventory</BlockHeader>
          <div className={GAP_MT[GAP]}><InventoryGroups subGap={subGap} /></div>
        </section>
      </Flat>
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
      <SettingsCard title="Effects" frame head="b" body="list" gap={GAP} trail action={<GhostEdit label="Edit effects" />}>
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
    <SettingsCard title="Spell filter" frame head="b" gap={GAP}>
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

        <Section id="H" title="Überschriften" question="Kopf B bestätigen (Titelzeile, Ghost-Stift über der Schalterspalte), und welcher Kopf: K1, K2 oder K3. Abstand Kopf → erste Tinte 24.">
          {/* Two columns at most: a list card narrower than a phone would wrap its weights onto a third line. */}
          <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
            <HeadToday />
            <HeadSet id="K1" look={LOOKS.K1} caption="20 / 600 Tinte, Kopf B, Abstand 24" />
            <HeadSet id="K2" look={LOOKS.K2} caption="20 / 700 Tinte, Kopf B, Abstand 24" />
            <HeadSet id="K3" look={LOOKS.K3} caption="16 / 700 mit 20-px-Akzentsymbol, Kopf B, Abstand 24" />
          </div>
        </Section>

        <Section id="U" title="Unter-Überschrift → erste Zeile" question="12 (Regel heute) oder 16, bis zum Ring der ersten Zeile.">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <SubSample subGap={12} />
            <SubSample subGap={16} />
          </div>
        </Section>

        <Section id="c" title="Feldstapel" question="Noch offen: Feld bis zum nächsten Label 12 oder 16 (Kopf → erstes Label 24 in beiden).">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {([12, 16] as const).map((step) => (
              <Stage key={step} id={`c-${step}`} caption={`Feld → nächstes Label ${step} px`}>
                <SettingsCard title="Teleport" frame head="b" gap={GAP}>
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

        <Section id="d" title="Inventar mit Münze D" question="Münzbuchstaben: (a) x-Band mittig (heute) oder (b) ganze Tinte mittig.">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="d" caption="Münze 24 px, Buchstaben 12 px fett (entschieden), Preisspalte = längster Preis, Härtetest 30k gp und 160k gp">
              <SettingsCard title="Inventory" head="b" body="list" gap={GAP}><ItemRows items={[...ITEMS, ...STRESS]} /></SettingsCard>
            </Stage>
            <Stage id="coins" caption="Alle fünf Münzen: (a) x-Band mittig, heute · (b) ganze Tinte mittig (text-box-edge: ex text)">
              {/* Mock strips for the centring measurement, not UI. */}
              <div className="flex flex-col gap-3">
                {([['a', false], ['b', true]] as const).map(([k, ink]) => (
                  <div key={k} data-coins={k} className={`legend flex flex-wrap items-center gap-3 rounded-lg border-2 border-dashed ${MOCK_LINE} px-3 py-2`}>
                    <span className={`w-6 text-sm font-bold ${MOCK_INK}`}>({k})</span>
                    {COINS.map((c) => <UnitCoin key={c} coin={c} size={24} named ink={ink} />)}
                  </div>
                ))}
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
              <SettingsCard title="Inks" frame head="b" gap={GAP}><BlockRows><InkRows /></BlockRows></SettingsCard>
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

        <Section id="i" title="Kleine Bedienelemente (32 px sichtbar, 44 px Fläche, entschieden)" question="Kopf B mit Abstand 24 wie in H.">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Stage id="i" caption="Zeile und Kopf in einer Karte: X und Stift in einer Spalte"><SmallControls /></Stage>
          </div>
        </Section>
      </div>
    </main>
  );
}
