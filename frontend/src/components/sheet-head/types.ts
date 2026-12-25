// Added for Mistwarden on 2026-12-22.
import type { ButtonHTMLAttributes } from 'react';

/** What a value's button takes from its owner, spread onto it: `rollTarget()`'s data attributes, a long press, a context menu, onClick. */
export type HeadButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { [data: `data-${string}`]: string | undefined };

/** A glyph or figure on a lilac fill (`bg-brand-ink`). */
export const ON_BRAND = 'text-on-brand';

/** Ink-high text: the box is the capitals, so a margin or gap beside it is the ink between. */
export const INK = '[text-box:trim-both_cap_alphabetic]';
/** A row as high as its capitals, its symbol overhanging: for a symbol beside a word. */
export const INK_ROW = 'flex h-[1cap] items-center';
/** The big head's ink for the word at 0 hit points. */
export const WORD_TONE = { Dying: 'text-ring-harm', Stable: 'text-info-ink', Dead: 'text-ink-muted' } as const;
/** A value that can be pressed: hover fill, focus ring, a 44 px tap area (`hit-44`); held, it selects no text (rollTarget). */
export const PRESS = 'hit-44 rounded-lg outline-hidden select-none [-webkit-touch-callout:none] transition-colors hover:bg-fill focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand';
