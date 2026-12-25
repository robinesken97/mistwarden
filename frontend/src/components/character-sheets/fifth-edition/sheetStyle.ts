/**
 * The look the 5E sheet and its editor share: accent-bordered boxes with a
 * serif heading, in the sheet's own colour.
 *
 * The colour is set once, as CSS variables on the sheet's root
 * (`sheetAccentVariables`), and every class here reads them, so a box never
 * needs to know which colour the sheet has.
 */
import type { CSSProperties } from 'react';
import { SHEET_BOX_TINT, sheetAccent } from '@/utils/themeColor';
import { isHexColor } from '@/utils/styleAllowlists';
import { PRESET_THEMES } from '@/themes';
import { COLOR_PRESETS } from './colorPresets';

/** A box: 4 px accent border, 15 px corners, the accent's tint behind it; 12 px in on a phone, 20 from sm up. */
export const SHEET_BOX = 'rounded-[14px] border-4 border-(--sheet-accent) bg-(--sheet-accent-bg) px-3 pt-3 pb-3 sm:px-5 sm:pt-4 sm:pb-4';
/** A box's heading, in the heading font and the accent, underlined. */
export const SHEET_BOX_HEADING =
  'mb-2.5 flex items-baseline justify-between gap-2 border-b-2 border-(--sheet-accent) pb-1 font-heading text-lg leading-tight font-semibold text-(--sheet-accent)';
/** A heading sharing its row with a button; the row carries SHEET_BOX_HEADING's underline. */
export const SHEET_BOX_TITLE = 'font-heading text-lg leading-tight font-semibold text-(--sheet-accent)';
/** A bold label before its value. */
export const SHEET_LABEL = 'font-bold text-(--sheet-accent)';
/** The rounded bar between parts of a box. */
export const SHEET_BAR = 'my-2.5 h-[3px] rounded-md border-0 bg-(--sheet-accent)';
/** The one space between boxes. */
export const SHEET_GAP = 'gap-4';

/**
 * A theme colour as applied to the document, as "R G B", or the default
 * theme's where none is applied (a test).
 *
 * shortcut: read once per render, so a theme switched while a sheet is open
 * is picked up at its next render; follow the theme in a context if that lags.
 */
function themeChannels(variable: '--rgb-bg-base' | '--rgb-accent', fallback: string): string {
  const applied = typeof document === 'undefined'
    ? ''
    : getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return applied || fallback;
}

/** A stored `themeColor` (a preset's name or `#rrggbb`) as a hex colour, or null for none. */
export function sheetThemeHex(themeColor: string | undefined): string | null {
  if (!themeColor) return null;
  const preset = COLOR_PRESETS.find((c) => c.name === themeColor);
  if (preset) return preset.hex;
  return isHexColor(themeColor) ? themeColor : null;
}

/** The CSS variables a sheet's root carries for its colour (`themeColor` as stored). */
export function sheetAccentVariables(themeColor: string | undefined): CSSProperties {
  const theme = PRESET_THEMES[0].colors;
  const { accent, fill, onFill } = sheetAccent(
    sheetThemeHex(themeColor),
    themeChannels('--rgb-bg-base', theme.bgBase),
    themeChannels('--rgb-accent', theme.accent)
  );
  return {
    '--sheet-accent': accent,
    '--sheet-accent-bg': `color-mix(in srgb, var(--sheet-accent) ${SHEET_BOX_TINT * 100}%, transparent)`,
    '--sheet-fill': fill,
    '--sheet-on-fill': onFill,
  } as CSSProperties;
}

// ── The sheet as it is read (the parts in components/) ──
// Flat sections under a small uppercase heading, tiles for the numbers, and
// lists drawn as the Library draws its rows. Sizes in rem, so the wide-screen
// scale (index.css) grows them with the rest.

/** A section's heading: small capitals in the accent over a thin accent rule, 8 px of air above the rule and 8 below (the same for LEVEL_HEADING and the feature groups). */
/**
 * A sheet section's head line (components/SheetHead): the one block header (16/700 ink, a 20 px accent symbol) over a hairline in the
 * sheet's accent with 12 px of ink on each side (rules §2): over it the title's baseline, or the frame of a control beside the title
 * (centred on it); under it the section's first ink (index.css .sheet-title + *). Kept under this name for sheets that write the head by hand
 * (`<h3 className={SHEET_TITLE}><span className={SHEET_TITLE_TEXT}>Title</span></h3>`): these get the new face, without the symbol.
 */
export const SHEET_TITLE = 'sheet-title flex items-center justify-between gap-3 border-b border-(--sheet-accent)/45 pb-3 font-body text-base leading-5 font-bold text-ink lining-nums';

/** SHEET_TITLE's words: trimmed to their capitals and baseline, so the head is as tall as its ink and the hairline's air is ink. */
export const SHEET_TITLE_TEXT = '[text-box:trim-both_cap_alphabetic]';

/** A section's list of rows: it owns its air, 16 px of ink under a note and its last row's air given back where it ends the section (index.css .sheet-rows). */
export const SHEET_ROWS = 'sheet-rows';

/** A column of sheet sections, --sheet-gap of ink apart (index.css .sheet-col). */
export const SHEET_COLUMN = 'sheet-col flex min-w-0 flex-col gap-(--sheet-gap)';

/** A worded button in a sub-header's line ("4 / 7 prepared", "Class"): a ghost as HeadButton, as tall as its words, its 44 px hit area over the line. */
export const HEAD_GHOST = 'hit-44 inline-flex shrink-0 items-center gap-2 whitespace-nowrap hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--sheet-accent)';

export const SECTION_HEADING = 'mb-2 flex flex-wrap gap-y-1 font-body items-baseline justify-between gap-3 border-b border-(--sheet-accent)/45 pb-2 text-[13px] leading-[1.2] font-semibold tracking-[.08em] text-(--sheet-accent) uppercase';
/** What a heading says on its right, in plain text: "1 / 3 attuned · 38 / 120 lb". */
export const SECTION_NOTE = 'text-[13px] font-normal tracking-normal text-ink-secondary normal-case';
/** A sheet button: 34 px with a mouse, 44 px and 16 px text on a touch screen. */
export const SHEET_CHIP = 'inline-flex min-h-8.5 items-center justify-center gap-1.5 rounded-[10px] border border-ink/20 bg-ink/[.03] px-3 text-[0.875rem] font-medium text-ink transition-colors hover:bg-(--sheet-accent-bg) pointer-coarse:min-h-11 pointer-coarse:text-base disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)';
/**
 * A number tile: at least 96 px, as tall as the others in its row, its label,
 * value and note pinned to the top so the labels of a row share one line.
 */
export const SHEET_TILE = 'flex min-h-24 min-w-0 flex-col items-center justify-start gap-0.5 rounded-xl bg-ink/5 px-1.5 pt-3 pb-2.5 text-center';
/** One line, whatever the tile's width: tracked tighter where tiles are narrow. */
export const TILE_LABEL = 'text-[0.75rem] leading-[1.15] tracking-[.08em] whitespace-nowrap text-ink-secondary uppercase @max-[21rem]:tracking-[.01em] @min-[45rem]:tracking-[.04em] @min-[60rem]:tracking-[.08em]';
/** Lining figures, so every tile's number sits on one baseline (the heading face's old-style figures did not). */
export const TILE_VALUE = 'font-heading text-[26px] leading-[1.38] font-semibold text-ink lining-nums tabular-nums';
export const TILE_NOTE = 'text-xs text-ink-secondary';
/** One line of prose in a section. */
export const SHEET_LINE = 'text-[0.875rem] leading-[1.55] text-ink';
/** A label before its value in prose: "Languages Common, Elvish". */
export const LINE_LABEL = 'font-semibold text-(--sheet-accent)';
/** What of the character's own sheet is out of use (a form is on): its figures, words and accents in the muted ink, which still reads (rules §1: 6.3:1). */
export const OUT_OF_USE = '[--color-ink:var(--color-ink-muted)] [--color-ink-secondary:var(--color-ink-muted)] [--color-brand-ink:var(--color-ink-muted)] [--sheet-accent:var(--color-ink-muted)]';
/** A pip: 12 px ring in the accent, filled when `on`. */
export const PIP = 'inline-block size-3 shrink-0 rounded-full border-[1.5px] border-(--sheet-accent)';
export const PIP_ON = 'bg-(--sheet-accent)';
/** A display pill on a list row (Attuned, Equipped, Action). */
export const ROW_PILL = 'inline-flex min-h-7 items-center justify-center rounded-full border border-(--sheet-accent) bg-(--sheet-accent-bg) px-2.5 pointer-coarse:px-2 text-xs pointer-coarse:text-base font-semibold text-ink whitespace-nowrap';
/** The same pill when off: grey border, muted text, no fill. */
export const ROW_PILL_OFF = 'inline-flex min-h-7 items-center justify-center rounded-full border border-ink/20 px-2.5 text-xs pointer-coarse:text-base font-medium text-ink-secondary whitespace-nowrap';
/** A list row's short separator: 28 px, centred in its 1 px column. */
export const ROW_SEPARATOR = 'hidden h-7 w-px justify-self-center bg-hairline';
/** A list row's expand button: 32 px with a mouse, 44 px on a touch screen (the row's `--chev` column is as wide). */
export const ROW_EXPAND = 'grid size-8 pointer-coarse:size-11 place-items-center rounded-[10px] text-ink-secondary hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)';
/** A list row's name over its grey meta line, 6 px apart. */
export const ROW_NAME = 'text-[1rem] max-[374px]:text-[0.875rem] leading-[1.2] font-semibold text-ink wrap-break-word';
export const ROW_META = 'mt-1.5 text-[13px] leading-[1.3] text-ink-secondary wrap-break-word';

/**
 * Text set beside an icon, dot or pip, or a button's label: trimmed to its cap
 * height (text-box), so flex centring centres the capitals whatever the font's
 * ascent. Safari 17 has no text-box and centres the line box, a pixel off at most.
 */
export const CAP = '[text-box:trim-both_cap_alphabetic]';

/** Words or figures beside round pips or gems: trimmed to the x-height band, whose middle the pips share. */
export const EX = '[text-box:trim-both_ex_alphabetic]';

/** A number field on the sheet: 16 px text, so iOS does not zoom into it, 36 px high with a mouse and 44 px on a touch screen. */
export const SHEET_FIELD = 'h-9 w-24 rounded-[10px] border border-ink/20 bg-surface-light px-3 text-base text-ink tabular-nums pointer-coarse:h-11 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)';
/** A toggle pill: on has the accent border and tint, off a grey border and muted text. */
export const SHEET_PILL = 'inline-flex min-h-8.5 items-center justify-center rounded-full border px-3 text-[0.875rem] pointer-coarse:text-base pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)';
export const SHEET_PILL_ON = 'border-(--sheet-accent) bg-(--sheet-accent-bg) font-semibold text-ink';
export const SHEET_PILL_OFF = 'border-ink/20 font-medium text-ink-secondary hover:bg-ink/5';
/** A list row's action button (Attack, Drink): fills its 62 px slot, 28 px high with a mouse and 44 px on a touch screen. */
export const ROW_ACTION = 'inline-flex min-h-7 w-full items-center justify-center rounded-full border border-ink/25 px-1 text-xs pointer-coarse:text-base font-semibold text-ink whitespace-nowrap hover:bg-(--sheet-accent-bg) pointer-coarse:min-h-11 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)';

/** The small button in a tile's note line (End, Recover): 26 px with a mouse, 44 px on a touch screen. */
export const TILE_PILL = 'inline-flex h-6.5 items-center justify-center rounded-full border border-(--sheet-accent)/60 bg-(--sheet-accent-bg) px-2.5 text-xs pointer-coarse:text-base font-semibold text-ink whitespace-nowrap hover:bg-(--sheet-accent)/25 pointer-coarse:h-11 pointer-coarse:min-w-11 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)';

/** What a value carries after its figures ("/ 44", "/5"): the secondary ink at 16 px. */
export const VITAL_UNIT = 'text-base @max-[8.5rem]/vt:text-sm font-normal text-ink-secondary';

