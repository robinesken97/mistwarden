import type { ButtonHTMLAttributes, ReactNode } from 'react';
import d4 from '@/assets/dice/d4-klein.svg?raw';
import d6 from '@/assets/dice/d6-klein.svg?raw';
import d8 from '@/assets/dice/d8-klein.svg?raw';
import d10 from '@/assets/dice/d10-klein.svg?raw';
import d12 from '@/assets/dice/d12-klein.svg?raw';
import d20 from '@/assets/dice/d20-klein.svg?raw';
import { cn } from '@/utils/cn';
import { dieForExpression, formatFormula, type DieFace } from '@/utils/rollFormula';
import { ICON_ON_CAPS_14, VALUE_CODE, VALUE_WORD } from './AbilityWord';
import Tooltip from './Tooltip';

/** The small dice, without a number (dicefont, Robin 22.12.; THIRD_PARTY_CREDITS.md): each file's box and drawing. */
const DRAWINGS = Object.fromEntries(Object.entries({ 4: d4, 6: d6, 8: d8, 10: d10, 12: d12, 20: d20 }).map(([face, file]) => {
  const [, viewBox, body] = /viewBox="([^"]+)"[^>]*>([\s\S]*)<\/svg>/.exec(file)!;
  return [face, { viewBox, body: body! }];
})) as Record<DieFace, { viewBox: string; body: string }>;

/** One small die in the text colour of where it stands. With a `label` it says its name, as a symbol does (GlyphIcon). */
function SmallDie({ face, size, label, className, viewBox = DRAWINGS[face].viewBox }: { face: DieFace; size: number; label?: string; className?: string; viewBox?: string }) {
  const svg = (
    <svg
      // Another die is another drawing: its gap to the word is fitted anew (inkGap).
      key={face}
      viewBox={viewBox}
      fill="currentColor"
      stroke="currentColor"
      // Beside a line of text the drawing's own lines are too thin next to the symbols there: they get more.
      strokeWidth={size <= 18 ? 1.5 : 0.7}
      data-die={face}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      className={cn('block shrink-0', className)}
      style={{ width: `${size / 16}rem`, height: `${size / 16}rem` }}
      dangerouslySetInnerHTML={{ __html: DRAWINGS[face].body }}
    />
  );
  return label ? <Tooltip content={label} tap>{svg}</Tooltip> : svg;
}

export interface DieIconProps {
  face: DieFace;
  /** Width and height in px; 20 beside a log chip's or a rider row's symbol. */
  size?: number;
  /** The die's term when it stands for one ("+1d6"): a tooltip and its accessible name. */
  label?: string;
  className?: string;
}

/** A die on its own, in the accent ink: a rolled extra beside its spell or feature symbol, in a log chip or a rider row (instead of "+1d6"). */
export function DieIcon({ face, size = 20, label, className }: DieIconProps) {
  return <SmallDie face={face} size={size} label={label} className={cn('text-accent-ink', className)} />;
}

/** As a value every die is as large to the eye (rules 5), 13 px of its 14: the d6's drawing leaves more air in its box than the others, whose tips touch it. */
function valueBox(face: DieFace): string {
  const [x, y, side] = DRAWINGS[face].viewBox.split(' ').map(Number);
  const off = face === 6 ? 4.2 : -1.1;
  return [x + off, y + off, side - 2 * off, side - 2 * off].join(' ');
}

/** The die before dice in a reading text (RuleText), as large as the symbols there, in their own quieter ink; nothing for what has no die ("+ 3"). */
export function TextDie({ expression, className }: { expression: string; className?: string }) {
  const face = dieForExpression(expression);
  return face && <SmallDie face={face} size={18} viewBox={valueBox(face)} className={cn('text-ink-secondary', className)} />;
}

/** A hit die as a value: that die, then "d6" in an ability code's look. */
export function DieWord({ die }: { die: number }) {
  const drawn = Object.prototype.hasOwnProperty.call(DRAWINGS, die);
  return (
    <span data-die-word="" className={cn('whitespace-nowrap', VALUE_WORD)}>
      {drawn && <SmallDie face={die as DieFace} size={14} viewBox={valueBox(die as DieFace)} className={cn('mr-1.5 inline-block', ICON_ON_CAPS_14)} />}
      <span className={VALUE_CODE}>d{die}</span>
    </span>
  );
}

/** A die's symbol before "d6" in a select; none for "None". */
export const dieOption = (value: string, closed?: boolean) => (value ? <DieIcon face={Number(value.slice(1)) as DieFace} size={closed ? 14 : 16} /> : null);

interface DieButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /** The roll's formula as `1d20+7`; it picks the die and names the button. */
  expression: string;
  /** With advantage or disadvantage: two d20 side by side, as the approved roll popup draws it (mock ctx 8). */
  mode?: 'adv' | 'dis';
  /** A die with no solid (d100): its words in the same square, centred on their capitals, instead of the glyph. */
  text?: string;
  /** A fixed damage rolls no die: this symbol (its damage type's) in the same square, instead of a die. */
  symbol?: ReactNode;
}

const MODE_WORDS = { adv: 'with advantage', dis: 'with disadvantage' } as const;

/**
 * The square die button of a roll entry (Mistwarden, 2026-12-13, from the approved roll block): the die the formula rolls,
 * 44 px, left of the formula. Pressing it rolls, as the entry's own roll control does. Draws nothing for a
 * formula without dice. Anything else a roll control carries (role, the sheet's roll attributes) is passed on.
 */
export function DieButton({ expression, mode, text, symbol, className, ...props }: DieButtonProps) {
  const face = dieForExpression(expression);
  if (face === null && text === undefined && symbol === undefined) return null;
  const two = text === undefined && mode !== undefined && face === 20;
  return (
    <button
      type="button"
      aria-label={`Roll ${formatFormula(expression)}${two ? ` ${MODE_WORDS[mode]}` : ''}`}
      {...props}
      className={cn(
        'inline-grid size-11 shrink-0 select-none place-items-center [-webkit-touch-callout:none] rounded-xl bg-accent/15 text-accent-ink ring-1 ring-inset ring-accent/45 transition-colors hover:bg-accent/25 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
        text !== undefined && 'text-sm font-semibold',
        two && 'grid-flow-col',
        className,
      )}
    >
      {text !== undefined
        ? <span className="[text-box:trim-both_cap_alphabetic]">{text}</span>
        : face === null
        ? symbol
        : two
        ? <><SmallDie face={20} size={20} /><SmallDie face={20} size={20} /></>
        : <SmallDie face={face as DieFace} size={28} />}
    </button>
  );
}
