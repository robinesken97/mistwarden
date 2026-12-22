// Added for Mistwarden on 2026-12-22.
import type { ButtonHTMLAttributes } from 'react';

/** What a value's button takes from its owner, spread onto it: `rollTarget()`'s data attributes, a long press, a context menu, onClick. */
export type HeadButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { [data: `data-${string}`]: string | undefined };

/** Ink-high text: the box is the capitals, so a margin or gap beside it is the ink between. */
/**
 * The sketches' glyph and figure on a lilac fill, 22 18 40; on a light theme, where the lilac is dark, the button label.
 * shortcut: index.css has no token for it yet, add --rgb-on-brand-ink there and in themes.ts and drop the fallback.
 */
export const ON_BRAND = 'text-[rgb(var(--rgb-on-brand-ink,22_18_40))] [html[data-scheme=light]_&]:text-brand-text';

export const INK = '[text-box:trim-both_cap_alphabetic]';
/** A row as high as its capitals, its symbol overhanging: for a symbol beside a word. */
export const INK_ROW = 'flex h-[1cap] items-center';
/** The hover fill and focus ring of a value that can be pressed; the 44 px tap area comes from `hit-44`. */
export const PRESS = 'hit-44 rounded-lg outline-hidden transition-colors hover:bg-fill focus-visible:outline-2 focus-visible:outline-brand';
