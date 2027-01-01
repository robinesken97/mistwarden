// Added for Mistwarden on 2026-12-20.
// ============================================
// TermParts: the terms of a worked-out value as inline parts (rules §5, "inline part"): each term its symbol and name, then
// its amount, a short hairline between two (the rows' line of parts, index.css .parts-line). "Dexterity +2 + Proficiency +3"
// becomes "[symbol] DEX +2 | [symbol] Proficiency +3". The symbol comes from the term's `kind` (rules/fifthEdition.ts
// BreakdownTerm): an ability is AbilityWord (short name, full name in the title), a skill, save and proficiency their sheet
// symbols, a damage type, a condition or effect the symbol the table gives it, AC, HP, speed and distance the
// symbols the app uses for them. An item is its library kind's symbol (a weapon's bonus the weapon's), a class feature its class's
// until it has its own, a spell its own glyph, a condition the table's or the library's. Dice are written by DiceTerm, with no
// symbol before them. A term that has none (NO_SYMBOL) is its name alone.
// The sentence of today ("Dexterity +2 + Proficiency +3", breakdownText.ts) stays the accessible name; the parts are
// hidden from screen readers.
// ============================================

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import {
  ArrowLeftRight, ArrowRightFromLine, Asterisk, BowArrow, CirclePlus, Crosshair, Footprints, Heart, RedoDot, RefreshCcwDot,
  Ruler, ScrollText, Shield, Sparkles, Sword, WandSparkles, Weight, type LucideIcon,
} from 'lucide-react';
import type { ComponentType } from 'react';
import featherUrl from '@/assets/library-icons/choice-feather.svg?url';
import ammunitionUrl from '@/assets/library-icons/weapon-ammunition.svg?url';
import twoHandedUrl from '@/assets/library-icons/weapon-two-handed.svg?url';
import type { Ability } from '@/utils/levelUp';
import { cn } from '@/utils/cn';
import { NOT_PROFICIENT, termsText } from '@/utils/breakdownText';
import type { RollTerm } from '@/utils/rules/effects/rollTerms';
import Tooltip from './Tooltip';
import { formatModifier, type BreakdownTerm } from '@/utils/rules/fifthEdition';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import { readDamageType } from '@/utils/rules/effects/res';
import { knownStateIcon } from '@/utils/tokenStates';
import { classPicture, optionSymbol, smiteIcon, spellSymbol, type OptionKind } from '@/utils/libraryRowContent';
import { ITEM_KIND_SYMBOLS } from '@/utils/termElement';
import { EXPERTISE_ICON, PROFICIENCY_ICON, SAVE_ICON, SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import AbilityWord, { ICON_ON_CAPS_14 } from './AbilityWord';
import ActionIcon from './ActionIcon';
import DamageTypeIcon from './DamageTypeIcon';
import DiceTerm from './DiceTerm';
import StateIcon from './StateIcon';
import ItemKindIcon, { type ItemKindSymbol } from './ItemKindIcon';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';

const SYMBOL = cn('mr-1 inline-block', ICON_ON_CAPS_14);
const ABILITIES: readonly string[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const SOLO: Partial<Record<NonNullable<BreakdownTerm['kind']>, LucideIcon>> = {
  proficiency: PROFICIENCY_ICON, expertise: EXPERTISE_ICON, save: SAVE_ICON, ac: Shield, hp: Heart, speed: Footprints, distance: Ruler,
};

const lucide = (Icon: LucideIcon, dim?: boolean) => <Icon aria-hidden="true" strokeWidth={1.6} className={cn('size-3.5', SYMBOL, dim && 'opacity-50')} />;

/**
 * The one table of an attack's facts that are words: its kind and the SRD weapon properties, each with the symbol that stands
 * before it wherever it is written as a fact. A range in feet takes the ruler, the distance's symbol.
 */
export const WEAPON_FACTS: Readonly<Record<string, LucideIcon | string>> = { // a string is a shipped picture's URL
  'melee weapon': Sword, 'ranged weapon': BowArrow, weapon: Sword,
  ammunition: ammunitionUrl, finesse: Crosshair, heavy: Weight, light: featherUrl, loading: RefreshCcwDot, range: Ruler, reach: ArrowRightFromLine,
  special: Asterisk, thrown: RedoDot, 'two-handed': twoHandedUrl, versatile: ArrowLeftRight,
  'bonus action': CirclePlus, magical: WandSparkles,
};

/** A fact's symbol by its first words ("Thrown (20/60)" is Thrown's); none for a word outside the table. */
export function weaponFactIcon(word: string): LucideIcon | string | undefined {
  const lower = word.trim().toLowerCase();
  return Object.entries(WEAPON_FACTS).find(([name]) => lower === name || lower.startsWith(`${name} `))?.[1];
}

/** A fact as an inline part: its symbol and word, never apart. A word without a symbol stays the word. */
export function WeaponFact({ word }: { word: string }) {
  const Icon = weaponFactIcon(word);
  return Icon ? <span className="whitespace-nowrap">{typeof Icon === 'string' ? <PictureIcon src={Icon} /> : lucide(Icon)}{word}</span> : <>{word}</>;
}

/** That symbol alone, 16 px, for a menu's row. */
export function weaponSymbol(word: string) {
  const Icon = weaponFactIcon(word);
  return Icon ? <span className="contents [&>*]:size-4">{typeof Icon === 'string' ? <PictureIcon src={Icon} /> : lucide(Icon)}</span> : null;
}

/** The labels that stay words: no symbol exists for them. The list the owner reads (Robin, 20.12.): a test checks that every other term resolves. */
export const NO_SYMBOL: readonly string[] = ['Base', 'Other', 'Spellcasting ability', 'Set by hand'];

type PictureSpec = { picture: string };
type LineSpec = { line: ComponentType<{ className?: string; strokeWidth?: number }> };
/** What a term's symbol is, before it is drawn; null where it has none. */
export type SymbolSpec =
  | { lucide: LucideIcon } | LineSpec | PictureSpec
  | { ability: string } | { damage: DamageType } | { state: StateIconName } | { item: ItemKindSymbol }
  | { action: 'fly' | 'swim' | 'climb' };

const PICTURE_KINDS: readonly OptionKind[] = ['species', 'background', 'feat', 'class'];

/** The picture of a feature's source (`class:rogue`: the class symbol; `species`, `feat` ...: the library's symbol of that kind). */
function featurePicture(key: string | undefined): string | undefined {
  if (!key) return undefined;
  if (key.startsWith('class:')) return classPicture({ name: key.slice('class:'.length) }) ?? optionSymbol('class').src;
  const kind = key === 'subclass' ? 'class' : key;
  return (PICTURE_KINDS as readonly string[]).includes(kind) ? optionSymbol(kind as OptionKind).src : undefined;
}

export function symbolSpec(term: BreakdownTerm): SymbolSpec | null {
  const { kind, key, label } = term;
  // A creature's own numbers: the symbol of its Block tab.
  if (!kind) return label === 'Stat block' ? { lucide: ScrollText } : null;
  if (kind === 'ability') return key && ABILITIES.includes(key) ? { ability: key } : null;
  if (kind === 'skill') {
    const Icon = key && Object.prototype.hasOwnProperty.call(SKILL_ICONS, key) ? SKILL_ICONS[key] : undefined;
    return Icon ? { lucide: Icon } : null;
  }
  if (kind === 'damage') return key && (DAMAGE_TYPES as readonly string[]).includes(key) ? { damage: key as DamageType } : null;
  if (kind === 'item') return { item: ITEM_KIND_SYMBOLS.find((k) => k === key) ?? 'wondrous' };
  // Another way to move has its own symbol; a burrow speed keeps the footprints.
  if (kind === 'speed' && (key === 'fly' || key === 'swim' || key === 'climb')) return { action: key };
  // "Exhaustion 2" carries its level.
  const state = knownStateIcon(kind === 'condition' ? label.replace(/ \d+$/, '') : label);
  if (kind === 'feature') {
    if (state) return { state };
    const smite = smiteIcon(label);
    if (smite) return { line: smite };
    const picture = featurePicture(key);
    return picture ? { picture } : null;
  }
  if (kind === 'spell') {
    if (state) return { state };
    const own = spellSymbol({ name: label });
    return own.damage ? { damage: own.damage } : own.icon ? { line: own.icon } : own.src ? { picture: own.src } : null;
  }
  if (kind === 'condition') return state ? { state } : { item: 'condition' };
  if (kind === 'effect') return state ? { state } : { lucide: Sparkles };
  const Icon = SOLO[kind];
  return Icon ? { lucide: Icon } : null;
}

/** A picture drawn in the text colour (a mask, its ink centred in a square). */
const PictureIcon = ({ src }: { src: string }) => (
  <span aria-hidden="true" className={cn('inline-block size-3.5 shrink-0 bg-current', SYMBOL)}
    style={{ maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")`, maskSize: 'contain', WebkitMaskSize: 'contain', maskPosition: 'center', WebkitMaskPosition: 'center', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat' }} />
);

/** A term's symbol, or null where it has none (its name stands alone). */
export function symbolOf(term: BreakdownTerm, dim?: boolean): ReactNode {
  const spec = symbolSpec(term);
  if (!spec) return null;
  if ('lucide' in spec) return lucide(spec.lucide, dim);
  if ('line' in spec) { const Icon = spec.line; return <Icon aria-hidden="true" strokeWidth={1.6} className={cn('size-3.5', SYMBOL)} />; }
  if ('picture' in spec) return <PictureIcon src={spec.picture} />;
  if ('damage' in spec) return <DamageTypeIcon type={spec.damage} size={14} className={SYMBOL} />;
  if ('action' in spec) return <ActionIcon name={spec.action} size={14} className={SYMBOL} />;
  if ('state' in spec) return <StateIcon name={spec.state} size={14} className={SYMBOL} />;
  if ('item' in spec) return <ItemKindIcon kind={spec.item} size={14} className={SYMBOL} />;
  return null;
}

/** symbolOf's 14 px in a select: as it is in the closed box, 16 px in the menu. */
export const selectSymbol = (node: ReactNode, closed?: boolean): ReactNode => (closed || !node ? node : <span className="contents [&>*]:size-4">{node}</span>);

/** A term's symbol and name, no amount ("[symbol] Proficiency", "[symbol] STR"). */
export function TermName({ term }: { term: BreakdownTerm }) {
  if (term.kind === 'ability' && term.key && ABILITIES.includes(term.key)) {
    // A label with more than the ability's name ("Dexterity (max 2)") keeps what follows it.
    const rest = term.label.toLowerCase().startsWith(term.key) ? term.label.slice(term.key.length) : '';
    return <span data-term="ability" className="whitespace-nowrap"><AbilityWord ability={term.key as Ability} inherit />{rest}</span>;
  }
  // Dice are written as dice, with no symbol before them; a die's key may be its size instead of a damage type.
  if (term.kind === 'die') return <span data-term="die" className="whitespace-nowrap"><DiceTerm groups={[{ expression: term.label, type: readDamageType(term.key) }]} /></span>;
  return <span data-term={term.kind ?? 'plain'} className={cn('whitespace-nowrap', term.label === NOT_PROFICIENT ? 'text-ink-muted' : 'text-ink-secondary')}>{symbolOf(term, term.label === NOT_PROFICIENT)}{term.label}</span>;
}

/** A term's amount as the sentence writes it: signed, a "Base" and a die without a sign. */
export function TermAmount({ term }: { term: BreakdownTerm }) {
  if (term.kind === 'die' || term.label === NOT_PROFICIENT) return null;
  return <span data-term-amount="" className="font-semibold text-ink lining-nums tabular-nums">{term.base || term.label === 'Base' ? term.amount : formatModifier(term.amount)}</span>;
}

/** One term as an inline part: its symbol and name, a thin space, its amount, or the dice it adds to a roll ("Bless +1d4"). */
export function TermPart({ term }: { term: RollTerm }) {
  if (term.dice) return <span className="whitespace-nowrap"><TermName term={term} />{' '}<DiceTerm groups={[{ expression: term.dice.startsWith('-') ? term.dice.replace('-', '\u2212') : `+${term.dice}` }]} tap={false} /></span>;
  return <span className="whitespace-nowrap"><TermName term={term} />{term.kind === 'die' || term.label === NOT_PROFICIENT ? null : ' '}<TermAmount term={term} /></span>;
}

/** Marks the parts that open a line of a centred row of parts (`data-line-start`, index.css hides their hairline). */
function useLineStarts(center: boolean | undefined) {
  const line = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = line.current;
    if (!center || !el) return;
    const mark = () => {
      let top = -1;
      for (const part of Array.from(el.children) as HTMLElement[]) {
        part.toggleAttribute('data-line-start', part.offsetTop !== top);
        top = part.offsetTop;
      }
    };
    mark();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(mark);
    watch.observe(el);
    return () => watch.disconnect();
  });
  return line;
}

/**
 * The terms as a line of parts, a short hairline between two; whole parts wrap on a narrow line. `before` is a first part of the
 * caller's (the value the terms add up to), `after` more parts at the end (dice an effect adds, which are no number). The sentence
 * of the terms stays the accessible name. `center`: the line stands centred under a figure (a tile); no part then starts a line with
 * a hairline, so the parts that open a line are marked (`data-line-start`) as the line wraps and index.css hides their hairline. `tips`: a tooltip
 * for the part of that label (where a part's source is said, not shown).
 */
export default function TermParts({ terms, before, after, className, center, tips }: { terms: readonly BreakdownTerm[]; before?: ReactNode; after?: readonly ReactNode[]; className?: string; center?: boolean; tips?: Readonly<Record<string, string>> }) {
  const line = useLineStarts(center);
  return (
    <p className={cn('parts-line parts-ink text-sm', center && 'parts-center', className)}>
      <span className="sr-only">{termsText(terms)}</span>
      <span ref={line} className="library-row-parts" aria-hidden="true">
        {/* A list of the caller's own stands as parts of its own, a hairline between two. */}
        {[before].flat().map((part, i) => part != null && <span key={`before-${i}`}>{part}</span>)}
        {terms.map((term, i) => <span key={`${term.label}-${i}`}>{tips?.[term.label] ? <Tooltip content={tips[term.label]} tap><TermPart term={term} /></Tooltip> : <TermPart term={term} />}</span>)}
        {after?.map((part, i) => <span key={`after-${i}`}>{part}</span>)}
      </span>
    </p>
  );
}

/** Parts of the caller's own as one line, a short hairline between two (a note: "[symbol] Reliable Talent | [d20] at least 10"). */
export function PartsLine({ parts, className, spoken, center, plain }: { parts: readonly ReactNode[]; className?: string; /** The parts are the only words there are: screen readers read them. */ spoken?: boolean; center?: boolean; /** Names of states or phrases, no values: the words keep the line's look beside a symbol. */ plain?: boolean }) {
  const line = useLineStarts(center);
  // Centred it stands in a menu row's button, where no <p> may.
  const Box = center ? 'span' : 'p';
  return (
    <Box className={cn('parts-line block text-sm', center && 'parts-center', className)}>
      <span ref={line} data-plain={plain ? '' : undefined} className="library-row-parts" aria-hidden={spoken ? undefined : true}>{parts.map((part, i) => <span key={i}>{part}</span>)}</span>
    </Box>
  );
}
