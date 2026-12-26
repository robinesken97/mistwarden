import { type CSSProperties, type ReactNode } from 'react';
import { ArrowBigDown, ArrowBigUp, Dices } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import OnLine from '@/components/ui/OnLine';
import type { DamageType } from '@/utils/rules/effects/model';
import { cn } from '@/utils/cn';
import { type RollKind } from '@/utils/rollKinds';

// Whole class names, so Tailwind finds them. Initiative, hit die and custom keep the neutral edge.
export const KIND_INK: Partial<Record<RollKind, { edge: string; text: string }>> = {
  attack: { edge: 'border-l-warning-ink', text: 'text-warning-ink' },
  save: { edge: 'border-l-info-ink', text: 'text-info-ink' },
  damage: { edge: 'border-l-damage-ink', text: 'text-damage-ink' },
  check: { edge: 'border-l-check-ink', text: 'text-check-ink' },
  heal: { edge: 'border-l-success-ink', text: 'text-success-ink' },
};

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';
/**
 * The list of a dice log (rules §6, the dice panel and the sheet's roll log alike): 16 px of ink from the hairline to an entry's first words,
 * between all its lines and from its last words to the next hairline. A text that wraps keeps the same 16 px between its own lines (Robin
 * 19.12., "Meteor / Swarm" stood 8.5 apart): every line of an entry is one pitch, its capitals and --row-l2 (--row-l2-lh, which the rows'
 * second lines use; the titles take it here). Only where text-box trims the capitals: without it a line box keeps its 20 px.
 */
export const LOG_AIR = '[--row-air:1rem] [--row-l2:1rem] supports-[text-box:trim-both_cap_alphabetic]:[--row-l2-lh:calc(1cap+var(--row-l2))] [&_.row-title]:leading-(--row-l2-lh) [&_.row-title]:font-bold!';
/** A total: 24 px extrabold, on its capitals. Its box is as wide as the list's widest total (WIDEST, laid in it unseen by OnLine). */
const TOTAL = cn('text-center text-2xl leading-8 font-extrabold lining-nums text-ink', CAP);
/** The list's totals (--roll-widest, set by widestTotal), a line each in an empty TOTAL span's ::after: OnLine lays it unseen in every figure box of the list, so every box is as wide as the widest of them by its own advance. */
const WIDEST = <span className={cn(TOTAL, 'after:whitespace-pre after:content-(--roll-widest)')} />;

/** --roll-widest for a list's totals as text: every distinct one, a line each (CSS "\A"), as one CSS string. */
export function widestTotal(totals: readonly string[]): CSSProperties {
  const lines = [...new Set(totals.filter(Boolean))];
  return (lines.length ? { '--roll-widest': `"${lines.join('\\A ')}"` } : {}) as CSSProperties;
}

/**
 * The box gap between a symbol and its number, one token for the result column and the damage column (Robin 18.12., 06b: the same gap
 * on both sides). Measured in ink, not in boxes: a damage symbol's drawing carries 2.5 px of air in its 16 px box and the plain dice
 * symbol's 1 px, so 4 px beside the damage symbol and 6 px beside the dice are both about 7.3 px between the drawn symbol and the digits.
 */
export const SYMBOL_GAP = { typed: { gap: 'gap-1', mr: 'mr-1' }, plain: { gap: 'gap-1.5', mr: 'mr-1.5' } } as const;

/**
 * The slot of a figure's symbol in a value column (OnLine): the 16 px symbol and ONE box gap for every symbol (6 px, the plain dice's
 * SYMBOL_GAP), so the symbols of a column share one middle whatever their type (round 13b; SYMBOL_GAP's 4 px beside a damage symbol moved it
 * 2 px off the dice).
 */
export const SLOT_FIGURE = '1.375rem';

/** A figure's symbol in the slot: the damage type's, else the plain dice (a roll without a solid, as the ring's). Decorative (OnLine hides its slot). */
function FigureSymbol({ type }: { type?: DamageType | null }) {
  return <span className="mr-1.5 flex">{type ? <DamageTypeIcon type={type} size={16} /> : <Dices className="size-4 text-ink-secondary" />}</span>;
}

/**
 * A total of the right column on the column's own line (Robin 18.12., 05ck, round 13b): the figure centred in the list's one box
 * (WIDEST: proportional figures keep their ink on the middle, tabular ones shift a "1" 1.5 px), the symbol in the slot left of it.
 */
export function TotalOnLine({ type, centre = false, bare = false, className, children }: { type?: DamageType | null; /** Centred on a column shared with words (the target-pick log's result column): the slot mirrored on the right. */ centre?: boolean; /** No symbol: the row's ring already says it is a roll (the GM's cards). The slot stays, so the figure keeps its place. */ bare?: boolean; className?: string; children: ReactNode }) {
  return <OnLine slot={SLOT_FIGURE} end={!centre} symbol={bare ? undefined : <FigureSymbol type={type} />} className={className} widest={[WIDEST]}><span className={TOTAL}>{children}</span></OnLine>;
}

/**
 * The outcome column of a roll against a number (Robin 18.12., 03/03b/06b/06g): one fixed width for every entry of a list
 * (--roll-result), the outcome word, the total above it or a status pill centred on its one middle line, with or without a number.
 */
export const RESULT_COLUMN = 'flex w-[var(--roll-result,6rem)] shrink-0 flex-col items-center justify-center gap-y-(--row-l2)';

/**
 * The outcome of a roll against a number, as the log words it (rules: Hit / Miss, Critical written out, Success / Fail): 16 px bold in its
 * colour, on its capitals. `critical`: "Critical" over its word, in the word's colour, the two centred on each other.
 */
export function OutcomeWord({ outcome, critical = false }: { outcome: 'success' | 'fail' | 'hit' | 'miss' | 'critical' | null | undefined; critical?: boolean }) {
  if (!outcome) return null;
  const good = outcome === 'success' || outcome === 'hit' || outcome === 'critical';
  const word = cn('text-base leading-5 font-bold whitespace-nowrap capitalize', good ? 'text-success-ink' : 'text-danger-ink', CAP);
  if (!critical) return <span data-outcome={outcome} className={word}>{outcome}</span>;
  return <span data-outcome={outcome} data-critical="" className="flex flex-col items-center gap-y-(--row-l2)"><span className={word}>Critical</span><span className={word}>{outcome}</span></span>;
}

/**
 * Advantage and disadvantage in an entry's label line (Robin 19.12., B21 decided "B": the arrow alone, no word, at every width; rules 5: the
 * big arrows, rules 6: a state in its colour, never a pill): the arrow in the state's colour, its name in a tooltip (a tap on touch) and
 * for a screen reader. Placed straight in the label's 16 px line, so its middle is the label's capitals' middle: the wrapper (an inline
 * flex box, whose baseline is its bottom edge) is raised by half the label's cap height less half the 14 px arrow.
 */
const ON_LABEL_CAPS = '[vertical-align:calc(.35em-.4375rem)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]';
export function ModeMark({ mode }: { mode: 'advantage' | 'disadvantage' }) {
  const adv = mode === 'advantage';
  const Arrow = adv ? ArrowBigUp : ArrowBigDown;
  const word = adv ? 'Advantage' : 'Disadvantage';
  return (
    <span data-dice-mode={mode} className={cn('inline-flex', ON_LABEL_CAPS, adv ? 'text-success-ink' : 'text-danger-ink')}>
      <Tooltip content={`${word}.`} tap><Arrow aria-label={word} role="img" strokeWidth={2} className="block size-3.5" /></Tooltip>
    </span>
  );
}
