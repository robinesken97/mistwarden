// Added for Mistwarden on 2026-12-14.
// ============================================
// The shared blocks on one page, for ui-check at the five widths: a dev-only
// route (/dev/blocks, App.tsx, never in a production build). Sample names are
// SRD 5.1 or neutral.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bomb, ShieldCheck, Sparkles, Undo2, Wand2, X } from 'lucide-react';
import ElementIcon from '@/components/ui/ElementIcon';
import { DieButton, DieIcon } from '@/components/ui/DieButton';
import RolledDie from '@/components/ui/RolledDie';
import DiceTerm from '@/components/ui/DiceTerm';
import RollEntry from '@/components/ui/RollEntry';
import CastMenu from '@/components/character-sheets/fifth-edition/components/castMenu';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import StateIcon from '@/components/ui/StateIcon';
import StatusPill from '@/components/ui/StatusPill';
import Button from '@/components/ui/Button';
import Markdown from '@/components/common/Markdown';
import RuleText from '@/components/ui/RuleText';
import { RULE_TEXTS } from './ruleTextSamples';
import '@/styles/note-markdown.css';
import Price from '@/components/ui/Price';
import QuantitySelect from '@/components/ui/QuantitySelect';
import AutomationHint from '@/components/ui/AutomationHint';
import Tooltip from '@/components/ui/Tooltip';
import { CAP, OnOff, SettingsCard } from '@/components/ui/SettingsBlocks';
import { FilterSelect, ItemRow, StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { itemType } from '@/utils/libraryRowContent';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import { Block, BlockHeader, BlockStack, Hint } from '@/components/ui/Block';
import EffectRow from '@/components/ui/EffectRow';
import LibraryField from '@/components/ui/LibraryField';
import PromptCard from '@/components/ui/PromptCard';
import { FeedLine, What, Who } from '@/components/ui/FeedLine';
import DiceResult from '@/components/campaign/DiceResult';
import HealChipSample from './HealChipSample';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { OriginGlyph } from '@/components/campaign/OptionIcon';
import { PickerDialog } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { ButtonRow, CardButton } from '@/components/campaign/map/cardParts';
import { drawMapTip, type MapTipTone } from '@/components/campaign/map/mapTip';
import { spellSymbol } from '@/utils/libraryRowContent';
import { KIND_RING, type SpellKind } from '@/utils/spellKinds';
import type { DiceRolledEvent } from '@/types';

const EFFECTS: StateIconName[] = ['bless', 'mark', 'crown', 'ghost', 'glyph', 'target', 'sun', 'portal', 'waves', 'wall', 'frightened', 'prone', 'charmed'];

const ring = (icon: StateIconName) => (
  <span aria-hidden="true" className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted">
    <StateIcon name={icon} size={20} />
  </span>
);

/** A 40 px disc in a kind's ring with an effect symbol (EffectRow, LibraryField). */
const disc = (icon: StateIconName, kind: SpellKind) => (
  <SymbolDisc ring={KIND_RING[kind]} className="size-10"><StateIcon name={icon} size={20} /></SymbolDisc>
);

/** A dice log roll for the gallery: the dice, the modifiers, the total. */
const roll = (purpose: string, expression: string, dice: { sides: number; results: number[] } | null, mods: number[], result: number): DiceRolledEvent => ({
  userId: 'u1', userName: 'Robin', characterName: 'Ilse', expression, result, purpose, timestamp: new Date().toISOString(),
  breakdown: {
    expression, total: result, formula: '',
    rolls: [
      ...(dice ? [{ type: 'dice' as const, notation: `${dice.results.length}d${dice.sides}`, sides: dice.sides, count: dice.results.length, results: dice.results }] : []),
      ...mods.map((value) => ({ type: 'modifier' as const, value })),
    ],
  },
});

const TIPS: Array<{ text: string; tone: MapTipTone; x: number; y: number }> = [
  { text: 'Spirit Guardians', tone: 'accent', x: 0.3, y: 0.3 },
  { text: '15 ft', tone: 'neutral', x: 0.7, y: 0.3 },
  { text: 'Can be seen', tone: 'ok', x: 0.3, y: 0.72 },
  { text: 'Blocked by the wall', tone: 'danger', x: 0.68, y: 0.72 },
];

/** Map tips on a grid, at the size they take on this screen (11 px below 820 px, 13 px from it, as the mock). */
function MapTips() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = 'rgb(38, 42, 34)';
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      for (let x = 0; x <= width; x += width / 12) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke(); }
      for (let y = 0; y <= height; y += height / 6) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); }
      const size = window.innerWidth >= 820 ? 13 : 11;
      for (const tip of TIPS) drawMapTip(ctx, tip.text, tip.x * width, tip.y * height, size, 1, { tone: tip.tone });
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, []);
  return <canvas ref={ref} aria-label="Map tips on a grid" className="block aspect-[2/1] w-full rounded-[10px]" />;
}

// As the live SpellPicker draws them: school, casting time, range, and a description behind the toggle (one row with a long SRD name).
const details = (text: string) => <p className="pb-3 text-sm text-ink-muted">{text}</p>;
const PICKER_ROWS = [
  { id: 'sg', name: 'Spirit Guardians', parts: ['Conjuration', '1 action', 'Self (15 ft)'], group: 'Level 3', symbol: spellSymbol({ name: 'Spirit Guardians', school: 'conjuration' }), details: details('Spirits flit around you to a distance of 15 feet.') },
  { id: 'gw', name: 'Glyph of Warding', parts: ['Abjuration', '1 hour', 'Touch'], group: 'Level 3', symbol: spellSymbol({ name: 'Glyph of Warding', school: 'abjuration' }), details: details('A glyph that harms creatures who enter it.') },
  { id: 'pe', name: 'Protection from Energy', parts: ['Abjuration', '1 action', 'Touch'], group: 'Level 3', symbol: spellSymbol({ name: 'Protection from Energy', school: 'abjuration' }), details: details('The willing creature you touch has resistance to one damage type.') },
  { id: 'gf', name: 'Guardian of Faith', parts: ['Conjuration', '1 action', '30 ft'], group: 'Level 4', symbol: spellSymbol({ name: 'Guardian of Faith', school: 'conjuration' }), details: details('A spectral guardian appears and occupies an unoccupied space.') },
];

/** The shared picker, open: /dev/blocks?picker (a dialog covers the page, so ui-check takes it on its own URL). */
function PickerSample() {
  const [search, setSearch] = useState('');
  const shown = PICKER_ROWS.filter((r) => r.name.toLowerCase().includes(search.toLowerCase()));
  return (
    <PickerDialog title="Choose a spell" icon={Sparkles} what="spells" search={search} onSearch={setSearch} action="Use" chosenId="sg"
      filters={[
        <FilterSelect key="level" aria-label="Level" widest={['Level', 'Lv 4']} short="Level" defaultValue=""><option value="">All levels</option><option value="3">Level 3</option><option value="4">Level 4</option></FilterSelect>,
        <FilterSelect key="shape" aria-label="Shape" widest={['Any shape', 'Area only']} short="Area only" defaultValue="area"><option value="">Any shape</option><option value="area">Area only</option></FilterSelect>,
      ]}
      query={{ isLoading: false, isError: false, error: null }} total={PICKER_ROWS.length} rows={shown}
      onPick={(id) => `Using ${PICKER_ROWS.find((r) => r.id === id)?.name}.`} onClose={() => {}} />
  );
}

/** The group heads of the approved sketches (sheet, then log), in their column (384 px, 16 inset), to lay one over the other. */
function HeadSample() {
  const heads = [
    ...['Attacks', 'Actions', 'Reactions', 'Skills'].map((t) => <BlockHeader tone="sub">{t}</BlockHeader>),
    <BlockHeader tone="sub" end="Level 5"><OriginGlyph kind="class" name="Paladin">Paladin</OriginGlyph></BlockHeader>,
    <BlockHeader tone="sub">Rest</BlockHeader>,
    <BlockHeader tone="sub">Senses and proficiencies</BlockHeader>,
    <BlockHeader tone="sub" size={14} icon={<svg viewBox="1 3 22 18" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-3 w-[.9167rem]"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>}>Abilities</BlockHeader>,
    <BlockHeader tone="sub" size={14} icon={ShieldCheck}>Saves</BlockHeader>,
    <BlockHeader tone="sub">Outside a fight</BlockHeader>,
    <BlockHeader tone="sub">Round 2</BlockHeader>,
  ];
  return (
    <main className="flex min-h-page flex-col items-start bg-canvas p-4 text-ink">
      <div className="flex w-96 flex-col bg-paper px-4">
        {/* The log's column is 372 px wide, the sheet's 352. */}
        {heads.map((head, i) => <div key={i} data-head className={`py-2 [&>.group-head]:m-0! ${i > 8 ? '-mx-2.5' : ''}`}>{head}</div>)}
      </div>
    </main>
  );
}

export default function BlocksGallery() {
  const [type, setType] = useState<DamageType>('bludgeoning');
  const [arrows, setArrows] = useState(12);
  const [potions, setPotions] = useState(3);
  const [equipped, setEquipped] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const [hidden, setHidden] = useState(true);
  const [darkness, setDarkness] = useState(false);
  if (new URLSearchParams(window.location.search).has('picker')) return <main className="min-h-page bg-canvas"><PickerSample /></main>;
  if (new URLSearchParams(window.location.search).has('heal')) return <HealChipSample />;
  if (new URLSearchParams(window.location.search).has('heads')) return <HeadSample />;
  return (
    <main className="relative z-10 flex min-h-page flex-col items-center bg-canvas px-4 py-6 text-ink md:px-6">
      <div className="w-full max-w-[85rem]">
      <h1 className="font-heading text-xl font-semibold">Shared blocks</h1>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        {/* The content of the approved dice sketch (wuerfel-text A), to lay over it: a 368 px card body, so not on a phone. The level choice is inert, so it takes no focus. */}
        <div className="max-md:hidden">
          <SettingsCard title="Dice terms as sketched" note="The damage line and the level choice">
            <div className="flex w-92 max-w-full flex-col gap-6 bg-surface">
              <div data-sample="dice-single"><RollEntry expression="1d8+3" headline="1d8 + 3" label="Damage, Longsword" onRoll={() => {}} dice={[{ expression: '1d8+3', type: 'slashing', source: 'Longsword' }]} /></div>
              <div data-sample="dice-two"><RollEntry expression="1d8+3+3d8" headline="1d8 + 3 + 3d8" label="Damage, Longsword and Divine Smite" onRoll={() => {}} dice={[{ expression: '1d8+3', type: 'slashing', source: 'Longsword' }, { expression: '3d8', type: 'radiant', source: 'Divine Smite, undead' }]} /></div>
              <div data-sample="dice-level" inert>
                <CastMenu name="Divine Smite" verb="Add" onChoose={() => {}}
                  rows={[1, 2].map((level) => ({ choice: level, label: level === 1 ? '1st level' : '2nd level', left: '', what: { text: <DiceTerm groups={[{ expression: `${level + 1}d8` }]} />, after: <DamageTypeIcon type="radiant" size={20} named /> } }))} />
              </div>
            </div>
          </SettingsCard>
        </div>

        <SettingsCard title="Damage types" note="Each symbol in its colour, beside its word">
          <div className="flex flex-wrap gap-x-4 gap-y-3">
            {DAMAGE_TYPES.map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5 text-base">
                <DamageTypeIcon type={t} />
                <span className={CAP}>{damageTypeName(t)}</span>
              </span>
            ))}
          </div>
          <label htmlFor="gallery-dt" className="mt-4 text-sm text-ink-muted"><span className={CAP}>Amount and type</span></label>
          <div className="mt-1.5 flex">
            <DamageTypeSelect id="gallery-dt" aria-label="Damage type" value={type} onChange={setType} className="w-auto" />
          </div>
        </SettingsCard>

        <SettingsCard title="Dice" note="44 px die buttons, then two d20 for advantage and disadvantage, then the 20 px dice of chips">
          <div className="flex flex-wrap items-center gap-2">
            {['1d4', '1d6', '1d8', '1d10', '1d12', '1d20+7'].map((e) => <DieButton key={e} expression={e} />)}
            <DieButton expression="1d20+7" mode="adv" />
            <DieButton expression="1d20+7" mode="dis" />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {([4, 6, 8, 10, 12, 20] as const).map((f) => <DieIcon key={f} face={f} label={`+1d${f}`} />)}
          </div>
          {[16, 28].map((size) => (
            <div key={size} className="mt-3 flex flex-wrap items-center gap-3">
              {([4, 6, 8, 10, 12, 20] as const).map((f) => <DieIcon key={f} face={f} size={size} />)}
            </div>
          ))}
        </SettingsCard>

        <SettingsCard title="Rolled dice" note="24, 30, 32 and 48 px: a roll, a natural 20 and 1, a die that does not count, a d100, a d7">
          {[24, 30, 32, 48].map((size) => (
            <div key={size} className="mt-3 flex flex-wrap items-center gap-3 first:mt-0">
              {([[4, 3], [6, 5], [8, 5], [10, 10], [12, 11], [20, 14]] as const).map(([f, v]) => <RolledDie key={f} faces={f} value={v} size={size} />)}
              <RolledDie faces={20} value={20} size={size} state="critical" />
              <RolledDie faces={20} value={1} size={size} state="fumble" />
              <RolledDie faces={20} value={4} size={size} state="dropped" />
              <RolledDie faces={100} value={57} size={size} />
              <RolledDie faces={7} value={6} size={size} />
            </div>
          ))}
        </SettingsCard>

        <SettingsCard title="Dice terms" note="One group, a flat modifier, two groups, with their sources, a fixed damage">
          <div className="flex flex-col items-start gap-4 [&>*]:[text-box:trim-both_cap_alphabetic]">
            <DiceTerm groups={[{ expression: '2d6', type: 'fire' }]} size={18} />
            <DiceTerm groups={[{ expression: '1d20+7' }]} />
            <DiceTerm groups={[{ expression: '1d8+3', type: 'slashing' }, { expression: '3d8', type: 'radiant' }]} size={18} />
            <DiceTerm groups={[{ expression: '1d8+3', type: 'slashing', source: 'Longsword' }, { expression: '3d8', type: 'radiant', source: 'Divine Smite' }]} />
            <DiceTerm groups={[{ expression: '5', type: 'bludgeoning' }]} />
          </div>
          <div className="mt-6 flex flex-col [&>*+*]:border-t [&>*+*]:border-hairline [&>*+*]:pt-3 [&>*:not(:last-child)]:pb-3">
            {/* Two long groups: on a phone the second wraps as a whole. */}
            <RollEntry expression="10d10+15+12d6+20" headline="10d10 + 15 + 12d6 + 20" label="Damage" onRoll={() => {}}
              dice={[{ expression: '10d10+15', type: 'piercing' }, { expression: '12d6+20', type: 'necrotic' }]} />
            {/* An attack with riders, a critical hit: each group with its source, the longest names. */}
            <RollEntry expression="2d10+5+10d8+2d8" headline="2d10 + 5 + 10d8 + 2d8" at="critical" label="Critical damage" onRoll={() => {}}
              dice={[{ expression: '2d10+5', type: 'piercing', source: 'Heavy Crossbow +1' }, { expression: '10d8', type: 'radiant', source: 'Improved Divine Smite' }, { expression: '2d8', type: 'piercing', source: 'Colossus Slayer' }]} />
          </div>
        </SettingsCard>

        <SettingsCard title="Rule terms in texts" note="Every kind of term in the text of an opened spell, feature or item, then in a stat block's small text">
          <div className="flex flex-col gap-5">
            {Object.entries(RULE_TEXTS).map(([name, text]) => (
              <section key={name} data-rule-sample={name}>
                <h4 className="mb-2 font-body text-base font-semibold text-ink">{name}</h4>
                <div className="prose-notes text-sm leading-5 text-ink-secondary! [&_p]:my-2 [&>:first-child]:mt-0 [&>:last-child]:mb-0"><Markdown terms>{text}</Markdown></div>
              </section>
            ))}
            <p data-rule-sample="Bite" className="text-xs leading-snug text-ink-secondary"><span className="font-semibold text-ink italic">Bite.</span> <RuleText text="Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone." /></p>
          </div>
        </SettingsCard>

        <SettingsCard title="Effect symbols" note="The map pictograms in a panel, named on a tap">
          <div className="flex flex-wrap items-center gap-3 text-accent-ink">
            {EFFECTS.map((name) => <StateIcon key={name} name={name} label={name} />)}
          </div>
        </SettingsCard>

        <SettingsCard title="Chips" note="Terms, riders, reasons and states">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill size="md">WIS +3</StatusPill>
            <StatusPill size="md" tone="brand" icon={<StateIcon name="mark" size={14} />}>Hunter&apos;s Mark</StatusPill>
            <StatusPill size="md" tone="brand" icon={<DieIcon face={6} size={14} />}>Divine Favor</StatusPill>
            <StatusPill size="md" tone="ok">Supreme Healing, maximised</StatusPill>
            <StatusPill size="md" tone="warn">Used</StatusPill>
            <StatusPill size="md" tone="danger" icon={<DamageTypeIcon type="fire" size={14} />}>Resisted</StatusPill>
          </div>
        </SettingsCard>

        <SettingsCard title="Buttons" note="One soft button system, the main action in the accent">
          <div className="grid grid-cols-2 gap-3">
            <Button variant="soft">Cancel</Button>
            <Button variant="soft-accent">Cast</Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button variant="soft" icon={ArrowRight}>Move</Button>
            <Button variant="soft">End</Button>
            <Button variant="soft" iconOnly icon={X} aria-label="Close" />
          </div>
        </SettingsCard>

        <SettingsCard title="Prices" note="A coin in its metal, the number, the unit muted">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-base">
            <Price costCp={500000} named />
            <Price costCp={3000000} exact named />
            <Price costCp={1250000} named />
            <Price costCp={150} named />
            <Price costCp={7} named />
          </div>
          <div className="mt-3 text-[13px] leading-[18px] text-ink-muted">
            <Price costCp={5000} small />
          </div>
        </SettingsCard>

        <SettingsCard title="Rows with slots" note="Quantity and a switch in fixed columns, an empty slot keeps its width" body="list">
          <ul>
            <StaticLibraryRow symbol={ring('target')} name="Arrows" parts={['Ammunition', '1 lb']} slots={[{ width: 64, node: <QuantitySelect value={arrows} onChange={setArrows} aria-label="Quantity of Arrows" /> }, { width: 44 }]} />
            <StaticLibraryRow symbol={ring('faith')} name="Longsword" parts={['Martial weapon', '1d8 slashing']} slots={[{ width: 64, node: <QuantitySelect value={1} onChange={() => {}} aria-label="Quantity of Longsword" /> }, { width: 44, node: <OnOff label="Equipped" checked={equipped} onChange={setEquipped} /> }]} />
            <StaticLibraryRow symbol={ring('drop')} name="Potion of Healing" parts={['Potion', 'Common']} slots={[{ width: 64, node: <QuantitySelect value={potions} onChange={setPotions} aria-label="Quantity of Potion of Healing" /> }, { width: 44 }]} />
            <StaticLibraryRow symbol={ring('bless')} name="Bless" parts={['3 creatures', '1 min']} slots={[{ width: 64, node: <Button variant="soft" className="w-full px-0!">Move</Button> }, { width: 64, node: <Button variant="soft" className="w-full px-0!">End</Button> }]} />
          </ul>
        </SettingsCard>

        <SettingsCard title="Rarity over price" note="One right slot, the pills one width" body="list">
          <ul className="@container library-rows-item">
            {[
              { name: 'Flame Tongue', parts: ['Weapon', 'Sword'], rarity: 'rare', cost: 500000 },
              { name: 'Ring of Protection', parts: ['Ring'], rarity: 'rare', cost: 350000 },
              { name: 'Potion of Healing', parts: ['Potion'], rarity: 'common', cost: 5000 },
              { name: 'Cloak of Displacement', parts: ['Wondrous item'], rarity: 'rare', cost: 1600000 },
            ].map((item, i) => (
              <ItemRow key={item.name} symbol={ring('glyph')} name={item.name} parts={item.parts} rarity={itemType(item.rarity).label} price={<Price costCp={item.cost} />} expanded={open === i} onToggle={() => setOpen(open === i ? null : i)} />
            ))}
          </ul>
        </SettingsCard>

        <SettingsCard title="Section headers and rhythm" note="16/20 semibold headers with a 20 px accent icon, group heads between two lines. 12 px inside a block, 24 px between blocks">
          <BlockStack>
            <Block>
              <BlockHeader icon={Wand2}>Spell</BlockHeader>
              <LibraryField ghost aria-label="Spell: Misty Step" symbol={disc('portal', 'plain')} name="Misty Step" parts={['Level 2', '30 ft', 'Bonus action']} placeholder="Choose a spell" />
              <Hint>Opens the spell picker. The destination is the green ghost on the map.</Hint>
            </Block>
            <Block>
              <BlockHeader tone="sub" count="2 left">Spell slots</BlockHeader>
              <Hint>A higher slot heals more.</Hint>
            </Block>
          </BlockStack>
        </SettingsCard>

        <SettingsCard title="Library fields" note="The picked spell or item, a press opens the shared picker">
          <BlockStack>
            <LibraryField aria-label="Effect or spell: Dominate Person" symbol={disc('crown', 'harms')} name="Dominate Person" parts={['Level 5', 'Wisdom save']} placeholder="Choose an effect or spell" />
            <LibraryField aria-label="Effect or spell" placeholder="Choose an effect or spell" />
          </BlockStack>
        </SettingsCard>

        <SettingsCard title="Effect rows" note="Library rows: the ring, one meta line, chips, actions in fixed slots" body="list">
          <ul>
            <EffectRow icon={<StateIcon name="crown" size={20} />} ring={KIND_RING.harms} name="Dominate Person" parts={['Odo', '3 rounds']}
              chips={<StatusPill size="md" tone="brand">Ends on damage</StatusPill>}
              slotWidth={[72, 64]} actions={[{ label: 'Return', ariaLabel: 'Give back Dominate Person', onClick: () => {} }, { label: 'End', onClick: () => {} }]} />
            <EffectRow icon={<StateIcon name="mark" size={20} />} ring={KIND_RING.harms} name="Hunter's Mark" parts={['Bandit Captain', '58 min']}
              slotWidth={[72, 64]} actions={[{ label: 'Move', onClick: () => {} }, { label: 'End', onClick: () => {} }]} />
            <EffectRow icon={<StateIcon name="bless" size={20} />} ring={KIND_RING.helps} name="Bless" parts={['8 rounds left', 'Tamsin']}
              chips={hidden ? <StatusPill size="md" tone="warn">Hidden</StatusPill> : undefined}
              slotWidth={[72, 64]} actions={[{ label: 'Hide', pressed: hidden, onClick: () => setHidden(!hidden) }, { label: 'End', onClick: () => {} }]} />
            <EffectRow icon={<StateIcon name="frightened" size={20} />} ring={KIND_RING.harms} name="Frightened" parts={['Until the end of its next turn']}
              slotWidth={[72, 64]} actions={[null, null]} />
          </ul>
        </SettingsCard>

        <SettingsCard title="Effect rows without actions" note="A player's view: the text runs to the right edge" body="list">
          <ul>
            <EffectRow icon={<StateIcon name="ghost" size={20} />} ring={KIND_RING.harms} name="Spirit Guardians" parts={['Ilse', 'Speed halved']} />
            <EffectRow icon={<StateIcon name="prone" size={20} />} ring={KIND_RING.harms} name="Prone" />
            <EffectRow icon={<StateIcon name="faith" size={20} />} ring={KIND_RING.helps} name="Shield of Faith" parts={['8 rounds left']} chips={<StatusPill size="md" tone="ok">+2 AC</StatusPill>} />
          </ul>
        </SettingsCard>

        <SettingsCard title="Dice log" note="Heal in green, the slot level muted, the terms as chips; a typed damage roll names its type">
          <div className="flex flex-col gap-2">
            <DiceResult dense isCurrentUser roll={roll('Cure Wounds Healing (2nd level, Disciple of Life +4)', '2d8+3+4', { sides: 8, results: [5, 6] }, [3, 4], 18)} />
            <DiceResult dense isCurrentUser roll={roll('Cure Wounds Healing (2nd level, Disciple of Life +4, Supreme Healing: highest)', '16+3+4', null, [16, 3, 4], 23)} />
            <DiceResult dense isCurrentUser roll={roll('Longbow Damage (piercing)', '1d8+3', { sides: 8, results: [6] }, [3], 9)} />
          </div>
          <ul className="mt-3">
            <FeedLine when="Round 4"><Who>Ilse</Who> regains <What>4 HP</What> from <What>Blessed Healer</What> for healing Brann</FeedLine>
            <FeedLine when="Round 4"><Who>Brann</Who> set off <What>Glyph of Warding</What> and takes <What>26</What> fire damage</FeedLine>
          </ul>
        </SettingsCard>

        <SettingsCard title="Prompt cards" note="One question, one row, two equal buttons; the countdown is the caller's">
          <BlockStack>
            <PromptCard title="Reaction" icon={<ElementIcon name="reaction" size={20} />} countdown={{ left: 8 }}
              lead={<><Who>Bandit Captain</Who> hits you with <What>Scimitar</What>.</>} note="17 to hit against your AC 15"
              row={<StaticLibraryRow symbol={disc('faith', 'helps')} name="Shield" parts={['+5 AC until your next turn']} slots={[{ width: 80, node: <StatusPill size="md">2 slots</StatusPill> }]} />}
              primary={{ label: 'Use', onClick: () => {} }} secondary={{ label: 'Skip', onClick: () => {} }} />
            <PromptCard title="Trigger" icon={Bomb}
              lead={<><Who>Brann</Who> enters the <What>Glyph of Warding</What> square.</>}
              row={<StaticLibraryRow symbol={disc('glyph', 'harms')} name="Explosive runes" parts={['5d8 fire', 'DC 14 DEX']} slots={[{ width: 80, node: <StatusPill size="md" tone="warn">Hidden</StatusPill> }]} />}
              primary={{ label: 'Resolve', onClick: () => {} }} secondary={{ label: 'Skip', onClick: () => {} }}>
              <AutomationHint ruleKey="attackDamage">Resolve rolls the damage and the save by itself.</AutomationHint>
            </PromptCard>
          </BlockStack>
        </SettingsCard>

        <SettingsCard title="Map tips and card buttons" note="Tooltip labels on the map, bordered by state; the rail cards' soft buttons">
          <MapTips />
          <div className="mt-4">
            <ButtonRow>
              <CardButton icon={Undo2} onClick={() => {}}>Undo</CardButton>
              <CardButton pressed={darkness} onClick={() => setDarkness(!darkness)}>Darkness</CardButton>
              <CardButton danger onClick={() => {}}>Clear</CardButton>
            </ButtonRow>
          </div>
        </SettingsCard>

        <SettingsCard title="Hints and tooltips" note="What the app does by itself, and a tooltip">
          <AutomationHint ruleKey="opportunityAttacks">Asked by the app.</AutomationHint>
          <div className="mt-3">
            <AutomationHint ruleKey="standardActions">Use marks the action as used above. Tap a used field to undo it by hand.</AutomationHint>
          </div>
          <div className="mt-3 flex items-center gap-2 text-base">
            <Tooltip content="Radiant" tap><DamageTypeIcon type="radiant" /></Tooltip>
            <span className={CAP}>Tap the sun for its name</span>
          </div>
        </SettingsCard>
      </div>
      </div>
    </main>
  );
}
