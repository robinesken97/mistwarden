import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { StateIconGlyph } from '@/components/campaign/map/stateIconData';
import { cn } from '@/utils/cn';
import { dieForExpression, formatFormula, type DieFace } from '@/utils/rollFormula';
import GlyphIcon from './GlyphIcon';

/** The approved dice (Robin 13.12., mock-src icons.svg d4 to d20): solids seen slightly from the side, 24 x 24, ink-centred. */
export const DIE_GLYPHS: Record<DieFace, StateIconGlyph> = {
  // d4: the earlier outline kept (Robin 18.12.); d8: an octahedron, both apexes and the equator ring, the new one (Robin 18.12.). Outline only, like the others (ui rules §5).
  4: { x: 0, y: 0, parts: [{ d: 'M12 2.5 21 17.5 12 21.5 3 17.5Z' }, { d: 'M12 2.5v19' }] },
  6: { x: 0, y: 0, parts: [{ d: 'M12 2.5 20.5 7v10L12 21.5 3.5 17V7Z' }, { d: 'M3.5 7 12 11.5 20.5 7M12 11.5v10' }, { d: 'M11.1 6.9A0.9 0.9 0 1 0 12.9 6.9A0.9 0.9 0 1 0 11.1 6.9Z', fill: true }] },
  8: { x: 0, y: 0, parts: [{ d: 'M12 2 21 12 12 22 3 12Z' }, { d: 'M3 12 12 16 21 12 12 8Z' }, { d: 'M12 2v20' }] },
  10: { x: 0, y: 0, parts: [{ d: 'M12 2 21 10v4.5L12 22l-9-7.5V10Z' }, { d: 'M12 2 6.75 12.25 12 15.25l5.25-3Z' }, { d: 'M12 15.25V22M6.75 12.25 3 14.5M17.25 12.25 21 14.5' }] },
  12: { x: 0, y: 0, parts: [{ d: 'M12 2 17.88 3.91 21.51 8.91 21.51 15.09 17.88 20.09 12 22 6.12 20.09 2.49 15.09 2.49 8.91 6.12 3.91Z' }, { d: 'M12 6.8 16.95 10.39 15.06 16.21 8.94 16.21 7.05 10.39Z' }, { d: 'M12 6.8 12 2 M16.95 10.39 21.51 8.91 M15.06 16.21 17.88 20.09 M8.94 16.21 6.12 20.09 M7.05 10.39 2.49 8.91' }] },
  20: { x: 0, y: 0, parts: [{ d: 'M12 2.5 20.5 7.3v9.4L12 21.5l-8.5-4.8V7.3Z' }, { d: 'M12 7.6 7.4 15.4h9.2Z' }, { d: 'M12 2.5v5.1M3.5 7.3l3.9 8.1M20.5 7.3l-3.9 8.1M3.5 16.7l3.9-1.3M20.5 16.7l-3.9-1.3M12 21.5l-4.6-6.1M12 21.5l4.6-6.1' }] },
};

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
  return <GlyphIcon glyph={DIE_GLYPHS[face]} size={size} label={label} className={cn('text-accent-ink', className)} />;
}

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
 * in outline, 44 px, left of the formula. Pressing it rolls, as the entry's own roll control does. Draws nothing for a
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
        'inline-grid size-11 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent-ink ring-1 ring-inset ring-accent/45 transition-colors hover:bg-accent/25 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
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
        ? <><GlyphIcon glyph={DIE_GLYPHS[20]} size={20} /><GlyphIcon glyph={DIE_GLYPHS[20]} size={20} /></>
        : <GlyphIcon glyph={DIE_GLYPHS[face as DieFace]} size={28} strokeWidth={1.5} />}
    </button>
  );
}
