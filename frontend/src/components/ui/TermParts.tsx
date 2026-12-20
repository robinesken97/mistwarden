// Added for Mistwarden on 2026-12-20.
// ============================================
// TermParts: the terms of a worked-out value as inline parts (rules §5, "inline part"): each term its symbol and name, then
// its amount, a short hairline between two (the rows' line of parts, index.css .parts-line). "Dexterity +2 + Proficiency +3"
// becomes "[symbol] DEX +2 | [symbol] Proficiency +3". The symbol comes from the term's `kind` (rules/fifthEdition.ts
// BreakdownTerm): an ability is AbilityWord (short name, full name in the title), a skill, save and proficiency their sheet
// symbols, a die, a damage type, a condition or effect the symbol the table gives it, AC, HP, speed and distance the
// symbols the app uses for them. A term without a kind, or a spell or item without a symbol of its own, is its name alone.
// The sentence of today ("Dexterity +2 + Proficiency +3", breakdownText.ts) stays the accessible name; the parts are
// hidden from screen readers.
// ============================================

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Footprints, Heart, Ruler, Shield, type LucideIcon } from 'lucide-react';
import type { Ability } from '@/utils/levelUp';
import { cn } from '@/utils/cn';
import { termsText } from '@/utils/breakdownText';
import { formatModifier, type BreakdownTerm } from '@/utils/rules/fifthEdition';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import { knownStateIcon } from '@/utils/tokenStates';
import { EXPERTISE_ICON, PROFICIENCY_ICON, SAVE_ICON, SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import AbilityWord, { ICON_ON_CAPS_14 } from './AbilityWord';
import DamageTypeIcon from './DamageTypeIcon';
import { DIE_GLYPHS, DieIcon } from './DieButton';
import StateIcon from './StateIcon';

const SYMBOL = cn('mr-1 inline-block', ICON_ON_CAPS_14);
const ABILITIES: readonly string[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const SOLO: Partial<Record<NonNullable<BreakdownTerm['kind']>, LucideIcon>> = {
  proficiency: PROFICIENCY_ICON, expertise: EXPERTISE_ICON, save: SAVE_ICON, ac: Shield, hp: Heart, speed: Footprints, distance: Ruler,
};

const lucide = (Icon: LucideIcon) => <Icon aria-hidden="true" strokeWidth={1.6} className={cn('size-3.5', SYMBOL)} />;

/** A term's symbol, or null where it has none (its name stands alone). */
function symbolOf(term: BreakdownTerm): ReactNode {
  const { kind, key, label } = term;
  if (!kind) return null;
  if (kind === 'skill') {
    const Icon = key ? SKILL_ICONS[key] : undefined;
    return Icon ? lucide(Icon) : null;
  }
  if (kind === 'die') {
    const face = Number(key ?? /d(\d+)/i.exec(label)?.[1]);
    return face in DIE_GLYPHS ? <DieIcon face={face as keyof typeof DIE_GLYPHS} size={14} className={SYMBOL} /> : null;
  }
  if (kind === 'damage') return key && (DAMAGE_TYPES as readonly string[]).includes(key) ? <DamageTypeIcon type={key as DamageType} size={14} className={SYMBOL} /> : null;
  if (kind === 'spell' || kind === 'item' || kind === 'effect' || kind === 'condition') {
    const icon = knownStateIcon(label);
    return icon ? <StateIcon name={icon} size={14} className={SYMBOL} /> : null;
  }
  const Icon = SOLO[kind];
  return Icon ? lucide(Icon) : null;
}

/** A term's symbol and name, no amount ("[symbol] Proficiency", "[symbol] STR"). */
export function TermName({ term }: { term: BreakdownTerm }) {
  if (term.kind === 'ability' && term.key && ABILITIES.includes(term.key)) {
    // A label with more than the ability's name ("Dexterity (max 2)") keeps what follows it.
    const rest = term.label.toLowerCase().startsWith(term.key) ? term.label.slice(term.key.length) : '';
    return <span data-term="ability" className="whitespace-nowrap"><AbilityWord ability={term.key as Ability} inherit />{rest}</span>;
  }
  // A die's dice are a figure like an amount: bold, in ink.
  return <span data-term={term.kind ?? 'plain'} className={cn('whitespace-nowrap', term.kind === 'die' && /^\d*d\d+$/i.test(term.label) ? 'font-semibold text-ink lining-nums tabular-nums' : 'text-ink-secondary')}>{symbolOf(term)}{term.label}</span>;
}

/** A term's amount as the sentence writes it: signed, a "Base" and a die without a sign. */
export function TermAmount({ term }: { term: BreakdownTerm }) {
  if (term.kind === 'die') return null;
  return <span data-term-amount="" className="font-semibold text-ink lining-nums tabular-nums">{term.label === 'Base' ? term.amount : formatModifier(term.amount)}</span>;
}

/** One term as an inline part: its symbol and name, a thin space, its amount. */
export function TermPart({ term }: { term: BreakdownTerm }) {
  return <span className="whitespace-nowrap"><TermName term={term} />{term.kind === 'die' ? null : ' '}<TermAmount term={term} /></span>;
}

/**
 * The terms as a line of parts, a short hairline between two; whole parts wrap on a narrow line. `before` is a first part of the
 * caller's (the value the terms add up to), `after` more parts at the end (dice an effect adds, which are no number). The sentence
 * of the terms stays the accessible name. `center`: the line stands centred under a figure (a tile); no part then starts a line with
 * a hairline, so the parts that open a line are marked (`data-line-start`) as the line wraps and index.css hides their hairline.
 */
export default function TermParts({ terms, before, after, className, center }: { terms: readonly BreakdownTerm[]; before?: ReactNode; after?: readonly ReactNode[]; className?: string; center?: boolean }) {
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
  return (
    <p className={cn('parts-line text-sm', center && 'parts-center', className)}>
      <span className="sr-only">{termsText(terms)}</span>
      <span ref={line} className="library-row-parts" aria-hidden="true">
        {before != null && <span>{before}</span>}
        {terms.map((term, i) => <span key={`${term.label}-${i}`}><TermPart term={term} /></span>)}
        {after?.map((part, i) => <span key={`after-${i}`}>{part}</span>)}
      </span>
    </p>
  );
}
