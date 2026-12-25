// Added for Mistwarden on 2026-12-22.
// ============================================
// /dev/sheet-head: the shared head of a sheet and a stat block (components/sheet-head), every state with sample data
// typed by hand. Nothing in the app mounts it yet. Dev only.
//   ?w=390           the cards' width in px (default 384)
//   ?theme=<id>      a preset theme
//   ?only=a,b        these cases only
// ============================================

import { useState, type ReactNode } from 'react';
import {
  Backpack, BookOpen, Check, CircleCheckBig, CirclePlus, Footprints, MoreHorizontal, PawPrint, Pin, ScrollText, Shield,
  Sparkles, Star, RotateCcw, UserRound, X, Zap,
  type LucideIcon,
} from 'lucide-react';
import HeadAbilities, { type HeadAbility, type HeadSave } from '@/components/sheet-head/HeadAbilities';
import HeadFacts, { type HeadFact } from '@/components/sheet-head/HeadFacts';
import InkIcon, { SKETCH_LINE } from '@/components/sheet-head/InkIcon';
import HeadState from '@/components/sheet-head/HeadState';
import StateIcon from '@/components/ui/StateIcon';
import HeadHitPoints from '@/components/sheet-head/HeadHitPoints';
import type { Identity } from '@/components/campaign/identityParts';
import HeadName from '@/components/sheet-head/HeadName';
import HeadShrunk from '@/components/sheet-head/HeadShrunk';
import HeadTabs, { type HeadTab } from '@/components/sheet-head/HeadTabs';
import HeadTurn from '@/components/sheet-head/HeadTurn';
import { INK, ON_BRAND } from '@/components/sheet-head/types';
import type { Turn, TurnSlotId } from '@/components/sheet-head/turnState';
import ActionIcon from '@/components/ui/ActionIcon';
import Button from '@/components/ui/Button';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { DieIcon } from '@/components/ui/DieButton';
import IconButton from '@/components/ui/IconButton';
import { Row } from '@/components/ui/Row';
import { sheetTabPanel } from '@/components/character-sheets/SheetTabs';
import type { FlatMenuItem } from '@/components/ui/menu';
import { getThemeById, applyThemeColors } from '@/themes';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { cn } from '@/utils/cn';

const Q = new URLSearchParams(window.location.search);
const WIDTH = Number(Q.get('w')) || 384;
const ONLY = Q.get('only')?.split(',');
const theme = getThemeById(Q.get('theme') ?? '');
if (theme) applyThemeColors(theme.colors);

const noop = () => {};
const PRESSABLE = { onClick: noop };

const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
const abilities = (scores: number[], pressable = true): HeadAbility[] => ABILITIES.map((ability, i) => ({
  ability, score: scores[i], modifier: signed(Math.floor((scores[i] - 10) / 2)), buttonProps: pressable ? PRESSABLE : undefined,
}));
const saves = (bonuses: number[], proficient: number[], extra: (i: number) => Partial<HeadSave> = () => ({})): HeadSave[] => ABILITIES.map((ability, i) => ({
  ability, bonus: signed(bonuses[i]), proficient: proficient.includes(i), buttonProps: PRESSABLE, ...extra(i),
}));

const ICON = 'size-3.5 shrink-0';
const ac = (figure: number, pressable = true): HeadFact => ({ id: 'ac', figure, word: 'AC', icon: <Shield className={ICON} aria-hidden="true" />, buttonProps: pressable ? PRESSABLE : undefined });
const init = (figure: string, word = 'Initiative', pressable = true): HeadFact => ({ id: 'init', figure, word, icon: <Zap className={ICON} aria-hidden="true" />, buttonProps: pressable ? PRESSABLE : undefined });
const speed = (figure: number, word = 'Speed'): HeadFact => ({ id: word, figure, word, icon: <Footprints className={ICON} aria-hidden="true" /> });
const move = (kind: 'fly' | 'swim' | 'climb', figure: number, word: string): HeadFact => ({ id: kind, figure, word, icon: <ActionIcon name={kind} size={16} className="shrink-0" /> });
const prof = (figure: string): HeadFact => ({ id: 'prof', figure, word: 'Prof.', icon: <CircleCheckBig className={ICON} aria-hidden="true" /> });
const characterFacts = (armor: number, pressable = true) => [ac(armor, pressable), speed(30), init('+0', 'Initiative', pressable), prof('+3')];

const RINGS = [
  <HeadState key="conc" label="Concentrating on Bless" tone="concentration" onClick={noop}><StateIcon name="concentrating" size={18} /></HeadState>,
  <HeadState key="deaf" label="Deafened" tone="harm" onClick={noop}><StateIcon name="deafened" size={18} /></HeadState>,
  <HeadState key="insp" label="Heroic Inspiration" tone="ready" onClick={noop}><Star className="size-4.5" aria-hidden="true" /></HeadState>,
];
const more = <IconButton ghost size="hit" icon={MoreHorizontal} label="Sheet menu" />;
const creatureButtons = <><IconButton ghost size="hit" icon={Pin} label="Pin" /><IconButton ghost size="hit" icon={X} label="Close" /></>;

const SHEET_TABS: HeadTab<string>[] = [
  { id: 'sheet', label: 'Sheet', icon: UserRound }, { id: 'inventory', label: 'Inventory', icon: Backpack },
  { id: 'spells', label: 'Spells', icon: BookOpen }, { id: 'effects', label: 'Effects', icon: Sparkles, badge: 4 },
];
const noSpells = SHEET_TABS.filter((t) => t.id !== 'spells').map((t) => ({ ...t, badge: undefined }));
const FORM_TABS = SHEET_TABS.map((t) => (t.badge ? { ...t, badge: 2 } : t));
const BLOCK_TABS: HeadTab<string>[] = [{ id: 'sheet', label: 'Block', icon: ScrollText }, { id: 'effects', label: 'Effects', icon: Sparkles }];
const MAGE_TABS: HeadTab<string>[] = [BLOCK_TABS[0], { id: 'spells', label: 'Spells', icon: BookOpen }, BLOCK_TABS[1]];

const one = { left: 1 };
const FRESH: Turn = { action: one, bonus: one, reaction: one, movement: { left: 30 } };
const command = (id: string, label: string): FlatMenuItem => ({ kind: 'command', id, label, run: noop });
const turnMenu = (slot: TurnSlotId): FlatMenuItem[] => slot === 'movement'
  ? [command('use', 'Use 5 ft'), command('undo', 'Undo last'), command('dash', 'Dash')]
  : [command('use', 'Use'), command('undo', 'Undo last'), command('add', 'Add one')];

/** A part the owner puts between the head's own: 12 under what is above it. */
const Sentence = ({ children }: { children: string }) => <p className={cn('mt-3 text-sm text-ink-muted', INK)}>{children}</p>;

function Marks({ label, filled, mark: Mark, tone }: { label: string; filled: number; mark: LucideIcon; tone: string }) {
  return (
    <span className="flex items-center gap-2 text-sm text-ink-muted" role="img" aria-label={`${label}: ${filled} of 3`}>
      <span className={INK}>{label}</span>
      <span className="flex gap-1.5">{[0, 1, 2].map((i) => (
        <i key={i} className={cn('flex size-4.5 items-center justify-center rounded-full', i < filled ? tone : 'ring-[1.5px] ring-ink/30 ring-inset')}>
          {i < filled && <Mark className="size-3" strokeWidth={6} aria-hidden="true" />}
        </i>
      ))}</span>
    </span>
  );
}

const deathSaves = (
  <>
    {/* The sketch's primary button: a lilac fill with the glyph's dark ink. */}
    <button type="button" className={cn('mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-brand-ink text-sm font-semibold', ON_BRAND)}>
      <DieIcon face={20} size={22} className="text-current!" /><span className={INK}>Death save</span>
    </button>
    <div className="mt-3 flex items-center justify-between">
      <Marks label="Successes" filled={1} mark={Check} tone="bg-success-ink text-canvas" />
      <Marks label="Failures" filled={2} mark={X} tone="bg-ring-harm text-ink" />
    </div>
  </>
);

const UNCONSCIOUS = <HeadState label="Unconscious" tone="harm" onClick={noop}><StateIcon name="unconscious" size={18} /></HeadState>;
const DOWN_TABS = SHEET_TABS.map((t) => (t.badge ? { ...t, badge: 1 } : t));
const DEAD_TABS = SHEET_TABS.map((t) => (t.badge ? { ...t, badge: undefined } : t));

/** The sketch's Wild Shape block: a view switch (`.seg.two`), then the form's row with its bonus action mark. */
function FormSwitch() {
  // Where the card is too narrow for equal halves (a 360 phone), the halves share the room by their words: no label wraps.
  // shortcut: a much longer form name overflows; let it wrap over its figures when the real view switch is built.
  const half = cn('flex items-center justify-center gap-1.5 rounded-lg text-sm font-semibold whitespace-nowrap @max-[19rem]:gap-1', SKETCH_LINE);
  const figures = cn('font-normal', INK);
  return (
    <>
      <div className="@container mt-[9.4px]">
        <div className="grid h-11 grid-cols-2 gap-0.5 rounded-[10px] bg-fill p-0.5 @max-[19rem]:grid-cols-[repeat(2,auto)]" role="group" aria-label="Which sheet">
          <button type="button" aria-pressed="true" aria-label="Brown Bear, 34 / 34 hit points" className={cn(half, 'bg-brand-ink/22 text-ink')}>
            <PawPrint className="size-4 shrink-0 text-brand-ink" aria-hidden="true" /><span className={INK}>Brown Bear</span><span className={figures}>34 / 34</span>
          </button>
          <button type="button" aria-pressed="false" aria-label="Tamsin, 45 / 59 hit points" className={cn(half, 'text-ink-muted')}>
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-token-player-ink text-xs font-bold text-ink"><span className={INK}>T</span></span>
            <span className={INK}>Tamsin</span><span className={figures}>45 / 59</span>
          </button>
        </div>
      </div>
      {/* 1.7 px: the sketch's 16 px to the hit points, whose own margin is 14.3. A padding, which does not collapse with it. */}
      <div className="mt-3 pb-[1.7px]">
        <Row
          flush
          lead={(
            <span className={cn('relative flex size-10 items-center justify-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary', SKETCH_LINE)}>
              <PawPrint className="size-5" aria-hidden="true" />
              <span role="img" aria-label="Bonus action" title="Bonus action." className="absolute -right-1.5 -bottom-1.5 flex size-4.5 items-center justify-center rounded-full bg-surface text-brand-ink shadow-[0_0_0_2px_var(--color-surface)]">
                <CirclePlus className="size-3" aria-hidden="true" />
              </span>
            </span>
          )}
          title={<span className="font-semibold">You are a Brown Bear.</span>}
          line="4 hours left"
          trailing={<Button variant="soft" className="w-18 px-0! text-sm!">Revert</Button>}
        />
      </div>
    </>
  );
}

const WILD_SHAPE_RINGS = [
  <HeadState key="conc" label="Concentrating on Flaming Sphere" tone="concentration" onClick={noop}><StateIcon name="concentrating" size={18} /></HeadState>,
  <HeadState key="paw" label="Wild Shape, Brown Bear" tone="plain" onClick={noop}><PawPrint className="size-4.5" aria-hidden="true" /></HeadState>,
];

interface CaseProps {
  name: ReactNode;
  head: ReactNode;
  tabs?: HeadTab<string>[];
}

function Card({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  if (ONLY && !ONLY.includes(id)) return null;
  return (
    <section data-case={id} className="flex max-w-full flex-col gap-2" style={{ width: `${WIDTH / 16}rem` }}>
      <p className="font-mono text-xs text-accent-ink">{title}</p>
      <div className="overflow-hidden rounded-2xl bg-surface shadow-[0_0_0_1px_var(--color-float-edge)]">{children}</div>
    </section>
  );
}

function Case({ id, title, name, head, tabs }: CaseProps & { id: string; title: string }) {
  const [active, setActive] = useState('sheet');
  return (
    <Card id={id} title={title}>
      <div className="px-4 pt-3">
        {name}
        {head}
      </div>
      {tabs && (
        <>
          <HeadTabs id={`head-${id}`} tabs={tabs} active={active} onSelect={setActive} />
          <div {...sheetTabPanel(`head-${id}`, active)} className="h-0" />
        </>
      )}
    </Card>
  );
}

function Shrunk({ id, title, creature, ...props }: { id: string; title: string } & Omit<Parameters<typeof HeadShrunk>[0], 'onOpen'>) {
  return (
    <Card id={id} title={title}>
      <HeadShrunk onOpen={noop} end={creature ? <IconButton ghost size="hit" icon={X} label="Close" /> : more} creature={creature} {...props} />
      <HeadTabs id={`head-${id}`} tabs={creature ? BLOCK_TABS : SHEET_TABS} active="sheet" onSelect={noop} flush />
      <div {...sheetTabPanel(`head-${id}`, 'sheet')} className="h-0" />
    </Card>
  );
}

/** The class line's cases (one to thirteen classes, long names, a class of one's own). */
const c = (name: string, level: number) => ({ name, level });
const NINE = ['Wizard', 'Cleric', 'Bard', 'Druid', 'Monk', 'Sorcerer', 'Warlock', 'Barbarian', 'Paladin'];
const MULTI: Array<[string, string, Identity, string?]> = [
  ['one', 'One class', { species: 'Human', classes: [c('Paladin', 5)] }],
  ['two', 'Two classes', { species: 'Lightfoot Halfling', classes: [c('Paladin', 7), c('Sorcerer', 5)] }],
  ['three', 'Three classes', { species: 'Half-Elf', classes: [c('Fighter', 5), c('Wizard', 3), c('Rogue', 2)] }],
  ['thirteen', 'Thirteen classes', { species: 'Human', classes: [c('Paladin', 2), c('Ranger', 2), c('Fighter', 3), c('Rogue', 3), ...NINE.filter((n) => n !== 'Paladin').map((n) => c(n, 1)), c('Lamplighter', 1)] }],
  ['long', 'Long names', { species: 'Lightfoot Halfling of the Hills', classes: [c('Fighter', 5)] }, 'Seraphina Quillon Vanderbergen the Grey'],
  ['own', 'A class of the table', { species: 'Human', classes: [c('Gunsmith', 4), c('Cleric', 1)] }],
  ['nospecies', 'No species', { classes: [c('Paladin', 5)], alignment: 'Lawful Good' }],
];

const paladin = <HeadName name="Aldric" type={['Human', 'Paladin 5']} rings={RINGS} buttons={more} />;
const paladinNumbers = { abilities: abilities([18, 10, 14, 9, 12, 16]), saves: saves([4, 0, 2, -1, 4, 6], [4, 5]) };
const marenSaves = saves([7, 1, 6, 0, 1, -1], [0, 2]);
const maren = (turn: Turn) => (
  <>
    <HeadHitPoints current={44} max={44} onPress={noop} />
    <HeadFacts facts={characterFacts(18)} />
    <HeadAbilities abilities={abilities([18, 12, 16, 10, 12, 8])} saves={marenSaves} />
    <HeadTurn turn={turn} menu={turnMenu} />
  </>
);
const fighter = <HeadName name="Maren" type={['Human', 'Fighter 5']} buttons={more} />;

const down = (word: 'Dying' | 'Stable' | 'Dead', slot: ReactNode) => (
  <>
    <HeadHitPoints current={0} max={44} word={word} onPress={noop} />
    {slot}
    <HeadFacts facts={characterFacts(18, word !== 'Dead')} />
    <HeadAbilities
      abilities={abilities([18, 10, 14, 9, 12, 16], word !== 'Dead')}
      saves={saves([4, 0, 2, -1, 4, 6], [4, 5], (i) => word === 'Dead' ? { dim: true, buttonProps: undefined } : { fail: i < 2 })}
    />
  </>
);

export default function SheetHeadDev() {
  return (
    <LayoutProvider compact={false}>
      <main className="flex min-h-page flex-wrap items-start gap-6 bg-canvas p-4">
        <h1 className="sr-only">Sheet head states</h1>
        <Case id="aldric" title="Aldric, in a fight" name={paladin} tabs={SHEET_TABS} head={(
          <>
            <HeadHitPoints current={38} max={44} temp={5} onPress={noop} />
            <HeadFacts facts={characterFacts(18)} />
            <HeadAbilities {...paladinNumbers} />
            <HeadTurn turn={FRESH} menu={turnMenu} />
          </>
        )} />
        <Case id="haste" title="Two actions, bonus used" name={paladin} tabs={SHEET_TABS} head={(
          <>
            <HeadHitPoints current={38} max={44} temp={5} onPress={noop} />
            <HeadFacts facts={characterFacts(18)} />
            <HeadAbilities {...paladinNumbers} />
            <HeadTurn turn={{ ...FRESH, action: { left: 2 }, bonus: { left: 0 } }} menu={turnMenu} />
          </>
        )} />
        <Case id="peace" title="Outside a fight" name={paladin} tabs={SHEET_TABS} head={(
          <>
            <HeadHitPoints current={38} max={44} temp={5} onPress={noop} />
            <HeadFacts facts={characterFacts(18)} />
            <HeadAbilities {...paladinNumbers} />
          </>
        )} />
        <Case id="surge" title="Two actions" name={fighter} tabs={noSpells} head={maren({ ...FRESH, action: { left: 2 } })} />
        <Case id="attack" title="One attack left" name={fighter} tabs={noSpells} head={maren({ ...FRESH, action: { left: 0, label: '1 attack' } })} />
        <Case id="attack-plus" title="One attack and one action" name={fighter} tabs={noSpells} head={maren({ ...FRESH, action: { left: 1, label: '1 attack', extra: 1 }, bonus: { left: 0 }, movement: { left: 10 } })} />
        <Case id="used" title="All used" name={fighter} tabs={noSpells} head={maren({ action: { left: 0 }, bonus: { left: 0 }, reaction: { left: 0 }, movement: { left: 0 } })} />
        <Case id="counts" title="Two of each" name={fighter} tabs={noSpells} head={maren({ action: { left: 2 }, bonus: { left: 2 }, reaction: { left: 2 }, movement: { left: 60 } })} />
        <Case id="unknown" title="Unknown speed" name={fighter} tabs={noSpells} head={maren({ ...FRESH, movement: { left: null, label: 'Moved 15 ft' } })} />
        <Case id="no-movement" title="No movement rule" name={fighter} tabs={noSpells} head={maren({ action: one, bonus: one, reaction: one })} />

        <Case id="bandit" title="Bandit" tabs={BLOCK_TABS} name={<HeadName creature name="Bandit" type={['Medium humanoid', 'CR 1/8', 'non-lawful']} buttons={creatureButtons} />} head={(
          <>
            <HeadHitPoints current={11} max={11} onPress={noop} />
            <HeadFacts facts={[ac(12), speed(30), init('+1')]} />
            <HeadAbilities creature abilities={abilities([11, 12, 12, 10, 10, 10])} saves={saves([0, 1, 1, 0, 0, 0], [])} />
            <HeadTurn turn={FRESH} menu={turnMenu} creature />
          </>
        )} />
        <Case id="dragon" title="Adult dragon" tabs={BLOCK_TABS} name={<HeadName creature name="Adult Black Dragon" type={['Huge dragon', 'CR 14', 'chaotic evil']} buttons={creatureButtons} />} head={(
          <>
            <HeadHitPoints current={119} max={195} onPress={noop} right={(
              <>
                <span className="flex items-center gap-1.5 text-sm text-ink-muted"><InkIcon size={16}><DamageTypeIcon type="acid" size={16} /></InkIcon><span className={INK}>Immune</span></span>
                <button type="button" className="hit-44 flex items-center gap-1.5 text-sm font-semibold text-brand-ink"><InkIcon size={16}><RotateCcw className="size-4" aria-hidden="true" /></InkIcon><span className={INK}>Undo −76</span></button>
              </>
            )} />
            <HeadFacts facts={[ac(19), speed(40, 'Walk'), move('fly', 80, 'Fly'), move('swim', 40, 'Swim'), init('+2', 'Init.')]} />
            <HeadAbilities creature abilities={abilities([23, 14, 21, 14, 13, 17])} saves={saves([6, 7, 10, 2, 6, 8], [1, 2, 4, 5])} />
            <HeadTurn turn={{ ...FRESH, movement: { left: 40 } }} menu={turnMenu} creature />
          </>
        )} />
        <Case id="mage" title="Mage" tabs={MAGE_TABS} name={<HeadName creature name="Mage" type={['Medium humanoid', 'CR 6', 'any alignment']} rings={<HeadState label="Concentrating on Greater Invisibility" tone="concentration" onClick={noop}><StateIcon name="concentrating" size={18} /></HeadState>} buttons={creatureButtons} />} head={(
          <>
            <HeadHitPoints current={40} max={40} onPress={noop} />
            <HeadFacts facts={[ac(12), speed(30), init('+2')]} />
            <HeadAbilities creature abilities={abilities([9, 14, 11, 17, 12, 11])} saves={saves([-1, 2, 0, 6, 4, 0], [3, 4])} />
            <HeadTurn turn={FRESH} menu={turnMenu} creature />
          </>
        )} />

        <Case id="dying" title="Dying" tabs={DOWN_TABS} name={<HeadName name="Aldric" type={['Human', 'Paladin 5']} rings={UNCONSCIOUS} buttons={more} />} head={down('Dying', deathSaves)} />
        <Case id="stable" title="Stable" tabs={DOWN_TABS} name={<HeadName name="Aldric" type={['Human', 'Paladin 5']} rings={UNCONSCIOUS} buttons={more} />} head={down('Stable', <Sentence>Unconscious. 1 HP returns in 1d4 hours.</Sentence>)} />
        <Case id="dead" title="Dead" tabs={DEAD_TABS} name={<HeadName name="Aldric" type={['Human', 'Paladin 5']} buttons={more} />} head={down('Dead', <Sentence>Only magic brings Aldric back.</Sentence>)} />

        <Case id="form" title="Wild Shape" tabs={FORM_TABS} name={<HeadName name="Tamsin" type={['Brown Bear', 'Large beast', 'CR 1']} rings={WILD_SHAPE_RINGS} buttons={more} />} head={(
          <>
            <FormSwitch />
            <HeadHitPoints current={34} max={34} onPress={noop} />
            <HeadFacts facts={[ac(11), speed(40, 'Walk'), move('climb', 30, 'Climb'), init('+0', 'Init.'), prof('+3')]} />
            <HeadAbilities abilities={abilities([19, 10, 16, 10, 18, 12])} saves={saves([4, 0, 3, 3, 7, 1], [3, 4])} />
            <HeadTurn turn={{ ...FRESH, movement: { left: 40 } }} menu={turnMenu} />
          </>
        )} />
        <Case id="effects" title="Many effects" tabs={SHEET_TABS.map((t) => (t.badge ? { ...t, badge: 12 } : t))} name={(
          <HeadName name="Aldric" type={['Human', 'Paladin 5']} buttons={more} rings={(
            <>
              {RINGS.slice(0, 2)}
              <button type="button" className="hit-44 inline-flex h-7 min-w-8 items-center justify-center rounded-full border border-hairline px-2 text-sm font-bold text-ink"><span className={INK}>+10</span></button>
              {RINGS[2]}
            </>
          )} />
        )} head={(
          <>
            <HeadHitPoints current={43} max={49} onPress={noop} />
            <HeadFacts facts={characterFacts(20)} />
            <HeadAbilities {...paladinNumbers} />
            <HeadTurn turn={{ ...FRESH, movement: { left: 15 } }} menu={turnMenu} />
          </>
        )} />
        <Case id="long" title="Long name and type line" tabs={SHEET_TABS} name={<HeadName name="Seraphina Quillon Vanderbergen" type={['Half-Elf', 'Fighter 5 (Champion)', 'Wizard 3 (School of Evocation)', 'Rogue 2', 'chaotic good']} rings={[RINGS[0], RINGS[2]]} buttons={more} />} head={(
          <>
            <HeadHitPoints current={76} max={76} onPress={noop} />
            <HeadFacts facts={characterFacts(15)} />
            <HeadAbilities {...paladinNumbers} />
          </>
        )} />
        <Case id="view" title="View only" tabs={SHEET_TABS} name={<HeadName name="Aldric" pill="View only" type={['Human', 'Paladin 5']} rings={RINGS} />} head={(
          <>
            <HeadHitPoints current={38} max={44} temp={5} />
            <HeadFacts facts={characterFacts(18, false)} />
            <HeadAbilities abilities={abilities([18, 10, 14, 9, 12, 16], false)} saves={saves([4, 0, 2, -1, 4, 6], [4, 5], () => ({ buttonProps: undefined }))} />
            <HeadTurn turn={FRESH} />
          </>
        )} />
        <Case id="big" title="Three digits and temporary points" tabs={SHEET_TABS} name={<HeadName name="Ilse" type={['Human', 'Wizard 17']} buttons={more} />} head={(
          <>
            <HeadHitPoints current={104} max={104} temp={12} onPress={noop} />
            <HeadFacts facts={characterFacts(15)} />
            <HeadAbilities abilities={abilities([8, 14, 14, 20, 12, 10])} saves={saves([-1, 2, 2, 11, 7, 0], [3, 4])} />
            <HeadTurn turn={FRESH} menu={turnMenu} />
          </>
        )} />
        <Case id="widest" title="Widest head" tabs={SHEET_TABS} name={(
          <HeadName name="Ilse" type={['Human', 'Wizard 17']} buttons={more} rings={(
            <>
              {RINGS}
              <button type="button" className="hit-44 inline-flex h-7 min-w-8 items-center justify-center rounded-full border border-hairline px-2 text-sm font-bold text-ink"><span className={INK}>+10</span></button>
            </>
          )} />
        )} head={(
          <>
            <HeadHitPoints current={104} max={104} temp={12} onPress={noop} />
            <HeadFacts facts={characterFacts(15)} />
            <HeadAbilities abilities={abilities([8, 14, 14, 20, 12, 10])} saves={saves([-1, 2, 2, 11, 7, 0], [3, 4])} />
            <HeadTurn turn={{ ...FRESH, action: { left: 1, label: '1 attack', extra: 1 } }} menu={turnMenu} />
          </>
        )} />
        {MULTI.map(([id, title, who, extra]) => (
          <Case key={id} id={`who-${id}`} title={title} tabs={SHEET_TABS} name={<HeadName name={extra ?? 'Aldric'} identity={who} rings={RINGS} buttons={more} />} head={(
            <HeadHitPoints current={76} max={76} onPress={noop} />
          )} />
        ))}
        <Case id="bare" title="A viewer with no numbers" name={<HeadName name="Stranger" />} head={null} />

        <Shrunk id="shrunk-dragon" title="Shrunk, creature" name="Adult Black Dragon" hp={{ current: 119, max: 195 }} ac={19} turn={{ ...FRESH, movement: { left: 40 } }} creature />
        <Shrunk id="shrunk" title="Shrunk" name="Aldric" hp={{ current: 38, max: 44, temp: 5 }} ac={18} turn={FRESH} />
        <Shrunk id="shrunk-two" title="Shrunk, two actions" name="Maren" hp={{ current: 44, max: 44 }} ac={18} turn={{ ...FRESH, action: { left: 2 } }} />
        <Shrunk id="shrunk-used" title="Shrunk, all used" name="Maren" hp={{ current: 44, max: 44 }} ac={18} turn={{ action: { left: 0 }, bonus: { left: 0 }, reaction: { left: 0 }, movement: { left: 0 } }} />
        <Shrunk id="shrunk-widest" title="Shrunk, widest" name="Ilse" hp={{ current: 104, max: 104, temp: 12 }} ac={15} turn={{ ...FRESH, action: { left: 1, label: '1 attack', extra: 1 } }} />
        <Shrunk id="shrunk-long" title="Shrunk, long name" name="Seraphina Quillon Vanderbergen" hp={{ current: 104, max: 104, temp: 12 }} ac={15} turn={FRESH} />
        <Shrunk id="shrunk-peace" title="Shrunk, outside a fight" name="Aldric" hp={{ current: 38, max: 44 }} ac={18} />
        {/* kleinfragen/frage-4 B, lower: its sketch keeps the turn's symbols, the sheet leaves them out at 0 hit points. */}
        <Shrunk id="shrunk-down" title="Shrunk, dying" name="Maren of the Marsh" hp={{ current: 0, max: 31, word: 'Dying' }} ac={15} turn={FRESH} />
      </main>
    </LayoutProvider>
  );
}
