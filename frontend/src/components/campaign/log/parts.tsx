// Added for Mistwarden on 2026-12-22.
// ============================================
// The small parts of a log row (sketch nacht/skizzen/log-a6): the ring, the 18 px disc of the second line, the slot gem and the
// advantage arrow. Symbols inside a row carry no tooltip of their own, since a row that opens is one button: their words are
// read out as hidden text (`Hidden`).
// ============================================

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { ArrowBigDown, ArrowBigUp, Dices, Heart, ShieldCheck, Sparkles, Sword, Zap } from 'lucide-react';
import { SymbolDisc, SymbolGlyph, TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import AbilityIcon from '@/components/ui/AbilityIcon';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { DieIcon } from '@/components/ui/DieButton';
import SlotGem from '@/components/ui/SlotGem';
import StateIcon from '@/components/ui/StateIcon';
import type { Ability } from '@/utils/levelUp';
import { FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import type { AbilityKey } from '@/utils/rules/effects/model';
import type { DieFace } from '@/utils/rollFormula';
import { cn } from '@/utils/cn';
import { itemSymbol, spellSymbol } from '@/utils/libraryRowContent';
import { creatureGlyph } from '@/components/sheet/tab-sheet/fight/creatureGlyph';
import { KIND_RING, type SpellKind } from '@/utils/spellKinds';
import type { LogRing as LogRingSpec, LogSymbol } from './model';

/** Text whose box is its capitals: gaps between such boxes are gaps between ink. */
export const CAP = '[text-box:trim-both_cap_alphabetic]';


/** Words for a screen reader only: a symbol's name, and the pause between two columns of a row's accessible name. */
export function Hidden({ children }: { children: ReactNode }) {
  return <span className="sr-only">{children}</span>;
}

/**
 * `ink`: a symbol alone, its stroke included all round. `word`: beside a word, 0.8 units a side. `name`: beside a name, its
 * width only. `tall`: `size` is the height of what is drawn (a condition's symbol, of whatever shape).
 */
export type CutMode = 'ink' | 'word' | 'name' | 'tall';

/**
 * Cuts a 24-unit symbol drawn at `size` px to what is drawn in it, so a gap is a gap between ink (the approved log's script
 * does the same). Run again on the cut box it changes nothing.
 */
export function cutToInk(svg: SVGSVGElement, size: number, mode: CutMode): boolean {
  if (!svg.getBBox) return false;
  const box = svg.getBBox();
  if (!box.width) return false;
  const k = size / 24;
  const stroked = [...svg.querySelectorAll('path')].some((path) => !['', 'none'].includes(getComputedStyle(path).stroke));
  const pad = stroked ? 0.8 : 0;
  const px = mode === 'tall' ? pad : pad / k;
  const x = mode === 'ink' ? px : pad;
  const [, top, , tall] = (svg.getAttribute('viewBox') ?? '0 0 24 24').split(' ').map(Number);
  const [y, height] = mode === 'name' ? [top, tall] : [box.y - px, box.height + 2 * px];
  svg.setAttribute('viewBox', `${box.x - x} ${y} ${box.width + 2 * x} ${height}`);
  const scale = mode === 'tall' ? size / height : k;
  svg.style.width = `${((box.width + 2 * x) * scale) / 16}rem`;
  svg.style.height = `${(height * scale) / 16}rem`;
  // The box is the ink of the shapes, the stroke's outer half outside it. Beside a name the sketch clips it at the box.
  svg.style.overflow = mode === 'name' ? 'hidden' : 'visible';
  return true;
}

/** A symbol cut to its ink. `flat`: it takes no height of its line and hangs out of it, so it never moves the words. */
export function Cut({ size, mode = 'ink', flat = false, className, children }: { size: number; mode?: CutMode; flat?: boolean; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const done = useRef<{ svg: SVGSVGElement; key: string }>(null);
  // Measuring forces a layout, so only for a symbol, size or mode not cut yet.
  // shortcut: one mounted in a hidden box stays uncut until its row is drawn again; watch its size if the log ever mounts hidden.
  useLayoutEffect(() => {
    const svg = ref.current?.querySelector('svg');
    if (!svg) return;
    const key = `${size} ${mode} ${svg.innerHTML}`;
    if (done.current?.svg === svg && done.current.key === key) return;
    if (cutToInk(svg, size, mode)) done.current = { svg, key };
  });
  // The stroke of a path and a rect keeps its 1.6 px at every size, the other shapes' is scaled, as the sketch draws its symbols.
  return <span ref={ref} className={cn('flex shrink-0 [&_:is(path,rect)]:[vector-effect:non-scaling-stroke]', flat && 'h-0 items-center', className)}>{children}</span>;
}

const FULL_ABILITY: Record<AbilityKey, Ability> = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' };
export const fullAbility = (key: AbilityKey): Ability => FULL_ABILITY[key];

// The row's ring is 40 px (32 in a narrow log); the letter in it is the sketch's 16 px (14).
const ROW_RING = 'size-10 @max-[23.125rem]/log:size-8 [&>span]:text-base @max-[23.125rem]/log:[&>span]:text-sm';
const HEAD_RING = 'size-6 [&>span]:text-sm';
// The sketch's discs (nacht/briefs/5a-6b-skizzenringe.md): a creature, skill, save or die on the page's near black, a spell
// or weapon on nothing. A symbol is 24 px in the 40 px ring (20 in a narrow log), dice 22, and the ink, or secondary on skill, save and die.
const FLAT = 'rgb(var(--rgb-bg-base))';
const INK = 'rgb(var(--rgb-ink))';
const SECONDARY = 'rgb(var(--rgb-ink-secondary))';
const GLYPH_PX = 'size-6! @max-[23.125rem]/log:size-5!';
const DISC_SVG = '[&>svg]:size-6! @max-[23.125rem]/log:[&>svg]:size-5!';

/**
 * A spell's or item's drawing in the disc's ink. A picture file is a mask over that ink: a filtered <img> is drawn soft
 * by WebKit, and the file itself is white. Line icons and damage symbols stay SymbolDisc's own.
 */
export function glyphOf({ src }: { src?: string }, size: string) {
  return src ? <span className={cn('bg-current [mask-size:contain] [mask-repeat:no-repeat] [mask-position:center]', size)} style={{ maskImage: `url("${src}")` }} /> : undefined;
}
const GLYPH = { attack: Sword, save: ShieldCheck, heal: Heart, effect: Sparkles, initiative: Zap, die: Dices, damage: Dices };

/** The ring of a row or a turn head. Decoration: the name beside it says who or what. */
export function LogRing({ ring, name, head = false }: { ring: LogRingSpec; name: string; head?: boolean }) {
  const className = head ? HEAD_RING : ROW_RING;
  if (ring.kind === 'creature') {
    const token = ring.token ?? undefined;
    return <span aria-hidden="true" className="flex"><TokenSymbolAvatar token={token} name={name} type={token?.type ?? (ring.player ? 'player' : undefined)} disposition={token?.disposition} className={className} /></span>;
  }
  const { symbol } = ring;
  const colour = KIND_RING[ring.tone];
  if (symbol.kind === 'spell' || symbol.kind === 'weapon' || symbol.kind === 'item') {
    // A creature's own attack (Bite, Tail) has its own drawing, as on the sheet.
    const own = symbol.kind === 'weapon' ? creatureGlyph(symbol.name) : undefined;
    const spec = symbol.kind === 'spell' ? spellSymbol({ name: symbol.name }) : symbol.kind === 'item' ? { src: symbol.src } : { ...itemSymbol('weapon'), ...(own && { src: own }) };
    return <span aria-hidden="true" className="flex"><SymbolDisc {...spec} ring={colour} fill="transparent" glyph={INK} inset className={cn(className, !head && DISC_SVG)}>{glyphOf(spec, head ? 'size-4' : GLYPH_PX)}</SymbolDisc></span>;
  }
  const ability = symbol.kind === 'ability' ? symbol.ability
    : symbol.kind === 'skill' ? FIFTH_EDITION_SKILLS.find((skill) => skill.label === symbol.name)?.ability : undefined;
  // Skill, save and die rings are flat with a secondary symbol; what a spell or effect does keeps the spell's look.
  const quiet = symbol.kind === 'ability' || symbol.kind === 'skill' || symbol.kind === 'save' || symbol.kind === 'die' || symbol.kind === 'initiative';
  const Icon = symbol.kind === 'ability' || symbol.kind === 'skill' ? Dices : GLYPH[symbol.kind];
  const iconClass = head ? 'size-3.5' : Icon === Dices ? 'size-[1.375rem] [&_:is(path,rect)]:[vector-effect:non-scaling-stroke] @max-[23.125rem]/log:size-5' : GLYPH_PX;
  return (
    <span aria-hidden="true" className="flex">
      <SymbolDisc ring={colour} fill={quiet ? FLAT : 'transparent'} glyph={quiet ? SECONDARY : INK} inset={!quiet} className={className}>
        {ability
          ? <AbilityIcon ability={fullAbility(ability)} size={head ? 14 : 24} className={head ? undefined : '@max-[23.125rem]/log:size-5!'} />
          : symbol.kind === 'damage' && symbol.type
            ? <DamageTypeIcon type={symbol.type} size={head ? 14 : 24} />
            : symbol.kind === 'die' && symbol.own && symbol.faces !== null
            // The size and ink of the ring's other symbols, smaller in a narrow log like them.
            ? <DieIcon face={symbol.faces as DieFace} size={head ? 14 : 22} className={cn('text-inherit', !head && '@max-[23.125rem]/log:size-5!')} />
            : <Icon strokeWidth={1.6} className={iconClass} />}
      </SymbolDisc>
    </span>
  );
}

/** What a roll is, as a bare 18 px symbol before its name in a menu: the drawings of LogRing without their ring. A die is its own drawing. */
export function RollSymbol({ symbol }: { symbol: LogSymbol }) {
  if (symbol.kind === 'item') return <SymbolGlyph src={symbol.src} className="size-4.5" />;
  if (symbol.kind === 'spell') {
    // A mark and a damage type come as `icon`, in place of the school's glyph.
    const { icon: Spell, src } = spellSymbol({ name: symbol.name });
    return Spell ? <Spell aria-hidden="true" strokeWidth={1.6} className="size-4.5 shrink-0" /> : <SymbolGlyph src={src!} className="size-4.5" />;
  }
  if (symbol.kind === 'weapon') return <SymbolGlyph src={creatureGlyph(symbol.name) ?? itemSymbol('weapon', { name: symbol.name }).src} className="size-4.5" />;
  if (symbol.kind === 'damage' && symbol.type) return <DamageTypeIcon type={symbol.type} size={18} />;
  const ability = symbol.kind === 'ability' ? symbol.ability : symbol.kind === 'skill' ? FIFTH_EDITION_SKILLS.find((skill) => skill.label === symbol.name)?.ability : undefined;
  if (ability) return <AbilityIcon ability={fullAbility(ability)} size={18} />;
  if (symbol.kind === 'die' && symbol.faces !== null) return <DieIcon face={symbol.faces as DieFace} size={18} className="text-ink-secondary!" />;
  const Icon = symbol.kind === 'ability' || symbol.kind === 'skill' ? Dices : GLYPH[symbol.kind];
  return <Icon aria-hidden="true" strokeWidth={1.6} className="size-4.5 shrink-0" />;
}

// 18 px with a 1 px ring, over the line box so the words keep their place.
const LINE_DISC = '-my-1 size-[1.125rem] [box-shadow:inset_0_0_0_1px_var(--disc-ring)]! [&>svg]:size-[0.8125rem]!';

/** A spell's disc in the second line. */
export function LineDisc({ spell, tone }: { spell: string; tone: SpellKind }) {
  const spec = spellSymbol({ name: spell });
  return <SymbolDisc {...spec} ring={KIND_RING[tone]} fill="transparent" glyph={INK} inset className={LINE_DISC}>{glyphOf(spec, 'size-[0.8125rem]')}</SymbolDisc>;
}

/** Concentration's lilac mark (rules §5), as large as a spell's disc. */
export function ConcentrationDisc() {
  return (
    <SymbolDisc ring={KIND_RING.concentration} fill="transparent" glyph={INK} inset className={LINE_DISC}>
      <StateIcon name="concentrating" size={13} />
    </SymbolDisc>
  );
}

/** The sheet's slot gem at the sketch's 13 px of ink, in the accent; it takes the room of the capitals and hangs out evenly. */
export function LogGem() {
  return (
    <span aria-hidden="true" className="-mx-[0.025rem] flex h-0 items-center [--sheet-accent:var(--color-brand-ink)] [&>svg]:h-[0.8125rem]! [&>svg]:w-[0.7109rem]!">
      <SlotGem left />
    </span>
  );
}

export type LogMode = 'advantage' | 'disadvantage';

export function ModeArrow({ mode }: { mode: LogMode }) {
  const Arrow = mode === 'advantage' ? ArrowBigUp : ArrowBigDown;
  return (
    <span data-mode={mode} className={cn('flex h-0 items-center', mode === 'advantage' ? 'text-success-ink' : 'text-danger-ink')}>
      <Cut size={15}><Arrow aria-hidden="true" size={15} strokeWidth={1.6} /></Cut>
      <Hidden>{mode === 'advantage' ? 'Advantage' : 'Disadvantage'}</Hidden>
    </span>
  );
}
