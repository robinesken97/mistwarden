// Added for Mistwarden on 2026-12-25.
/** What the token editor's parts share: the boxed field of the sketch (zeigen-npc-2) and the second line's parts. */

/** 44 px, radius 12, the darker well, a faint line of the ink. Not a fixed height: Safari then cuts the lowest line of a g or y at some places on the page. */
export const FIELD_BOX =
  'min-h-11 min-w-0 rounded-xl border border-ink/20 bg-surface-dark px-3 text-base text-ink outline-none placeholder:text-ink-muted focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-brand disabled:opacity-50';

/** A number typed into a box: centred and bold, no spinner. */
/** A select on the same box: the shared select is transparent, and its chevron is 20 px where the sketch draws 18. */
export const SELECT_BOX = `${FIELD_BOX} w-full bg-surface-dark! pr-3! hover:bg-fill! aria-expanded:bg-fill! [&>svg]:size-4.5!`;

/** Several lines of text in the same box. */
export const AREA_BOX = 'block min-h-22 w-full resize-y rounded-xl border border-ink/20 bg-surface-dark p-3 text-sm leading-5 text-ink outline-none placeholder:text-ink-muted focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-brand';

export const NUMBER_BOX = `${FIELD_BOX} input-field-number text-center font-bold tabular-nums placeholder:font-normal`;

/** The "..." button of a row. */
export const MORE_DOTS =
  'grid size-11 shrink-0 place-items-center rounded-[10px] text-ink-secondary hover:bg-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:bg-fill';

/** The "..." at the end of a row, the sketch's 40 px (44 px to the finger), 8 px past the text line. */
export const ROW_DOTS = `${MORE_DOTS} hit-44 size-10! -mr-2`;
