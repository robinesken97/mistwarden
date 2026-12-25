// Added for Mistwarden on 2026-12-25.
/** What the token editor's parts share: the boxed field of the sketch (zeigen-npc-2) and the second line's parts. */

/** 44 px, radius 12, the darker well, a faint line of the ink. */
export const FIELD_BOX =
  'h-11 min-w-0 rounded-xl border border-ink/20 bg-well px-3 text-base text-ink outline-none placeholder:text-ink-muted focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-brand disabled:opacity-50';

/** A number typed into a box: centred and bold, no spinner. */
export const NUMBER_BOX = `${FIELD_BOX} input-field-number text-center font-bold tabular-nums placeholder:font-normal`;

/** The "..." button of a row. */
export const MORE_DOTS =
  'grid size-11 shrink-0 place-items-center rounded-[10px] text-ink-secondary hover:bg-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:bg-fill';
