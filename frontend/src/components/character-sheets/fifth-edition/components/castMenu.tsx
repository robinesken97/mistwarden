/**
 * The rows of the Cast button's menu (Robin 21.12.): one per level with a free slot, the spell's own level first, then the ritual: the level,
 * what the spell does at it, and what is left. One press casts. A higher slot that adds nothing says so and is offered like any other.
 */

import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { cn } from '@/utils/cn';
import { CAP } from '../sheetStyle';

export interface CastRow {
  /** The slot level, or the ritual. */
  choice: number | 'ritual';
  label: string;
  /** What the cast does at it; null where the app cannot tell. */
  /** `symbol` stands before the words (healing), `after` behind them (dice: their damage type). */
  what: { symbol?: React.ReactNode; after?: React.ReactNode; text: React.ReactNode } | null;
  left: string;
  /** Why the row cannot be pressed with what is picked over the menu (a Metamagic option that does not fit it). */
  off?: string;
}

export default function CastMenu({ name, verb = 'Cast', head, note, rows, foot, onChoose }: { name: string; /** Over the menu, outside it: a choice for all rows. */ head?: React.ReactNode; /** What a row does with it. */ verb?: string; /** A line over the rows: why a press on the row does not cast at once. */ note?: string; rows: CastRow[]; /** Under the rows, in their columns (a subgrid of them). */ foot?: React.ReactNode; onChoose: (choice: CastRow['choice']) => void }) {
  const noteId = useId();
  // Columns only for what some row has: a symbol keeps its own, beside the words, so every symbol stands on one line down the menu. The words
  // stay on the middle (a track as wide as the symbol's mirrors it), the two 1fr tracks take the room of the phone sheet.
  const symbols = rows.some((row) => row.what?.symbol || row.what?.after);
  const list = useRef<HTMLDivElement>(null);
  const columns = useRef<HTMLDivElement>(null);
  // WebKit keeps the width it measured while the cells were still empty (words arriving in a subgrid do not resize its parent):
  // have it measure again, before the popover is placed by that width.
  useLayoutEffect(() => {
    const grid = columns.current!;
    grid.style.columnGap = '0';
    void grid.offsetWidth;
    grid.style.columnGap = '';
  });
  // Also when a question's Back brings the menu again, not only when the window opens.
  useEffect(() => list.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus({ preventScroll: true }), []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const items = [...list.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    // Opened upwards the rows stand the other way round (the own level nearest the button), and the arrows follow what is seen.
    const flipped = !!list.current!.closest('[data-side=top]');
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const to = e.key === 'Home' ? (flipped ? items.length - 1 : 0) : e.key === 'End' ? (flipped ? 0 : items.length - 1) : step ? (at + (flipped ? -step : step) + items.length) % items.length : null;
    if (to === null) return;
    e.preventDefault();
    items[to]?.focus();
  };
  return (
    <>
      {head}
      {/* 24 px of ink to the first row's words. */}
      {note && <p id={noteId} className={cn('px-3 pt-3 pb-2 text-sm text-warning-ink max-sm:px-0', CAP)}>{note}</p>}
      {/* One set of columns for every row (subgrid), so levels, values and counts line up down the menu; the empty outer tracks are the rows' insets. */}
      <div ref={columns}
        // In the phone sheet the row text stands on the head's lines, and the fill reaches past them. Without a note the first row's words stand 24 px of ink under the head.
        className={cn('grid gap-x-1.5 max-sm:-mx-3', !note && !head && 'max-sm:-mt-u16', symbols ? 'grid-cols-[0_auto_1fr_1.25rem_auto_1.25rem_1fr_auto_0]' : 'grid-cols-[0_auto_1fr_auto_0]')}>
        <div ref={list} role="menu" aria-label={`${verb} ${name}`} aria-describedby={note ? noteId : undefined} data-cast-menu="" onKeyDown={onKeyDown} className="col-span-full grid grid-cols-subgrid">
        {rows.map((row, i) => {
          // "1st level": the ordinal stands in a slot of its own width; "Ritual" is one word.
          const [ordinal, word] = row.label.split(' ');
          return (
          <button key={row.choice} type="button" role="menuitem" data-autofocus={i === 0 || undefined} data-cast-row={row.choice} style={{ '--flipped': -i } as React.CSSProperties}
            // Not `disabled`: the arrows and a screen reader still reach it, and hear why.
            aria-disabled={row.off ? true : undefined} title={row.off} onClick={() => { if (!row.off) onChoose(row.choice); }}
            className="relative col-span-full grid min-h-11 cursor-pointer aria-disabled:cursor-default aria-disabled:opacity-[.42] aria-disabled:hover:bg-transparent before:absolute before:inset-x-3 before:top-0 before:h-px before:bg-hairline first:before:hidden [[data-side=top]_&]:first:before:block [[data-side=top]_&]:last:before:hidden select-none grid-cols-subgrid items-center rounded-lg py-1.5 text-base outline-none hover:bg-ink/[.08] focus-visible:bg-ink/[.08] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--sheet-accent) [[data-side=top]_&]:[order:var(--flipped)]">
            {/* The slot is as wide as "2nd", the widest ordinal in every theme font (the hidden line over it), so "level" starts on one x. */}
            <span className={cn('col-start-2 mx-1.5 text-start whitespace-nowrap lining-nums tabular-nums', CAP)}>{word ? <><span className="inline-block before:invisible before:block before:h-0 before:content-['2nd']">{ordinal}</span> {word}</> : row.label}</span>
            {symbols && <span className="col-start-4 flex justify-center text-ink-secondary">{row.what?.symbol}</span>}
            {/* A dice term takes tabular figures here: with proportional ones "1d8" and "2d8" do not stand under each other. */}
            {/* The words stand on their column's middle, on one line: only a sentence wraps (WebKit broke "same effect" in a menu sized too narrow). */}
            <span className={cn('text-center text-sm leading-5 text-ink-secondary [font-variant-numeric:lining-nums] has-[[data-dice-term]]:text-base [&_[data-dice-term]]:tabular-nums', symbols ? 'col-start-5' : 'col-start-3', typeof row.what?.text === 'string' && row.what.text.length > 24 ? 'max-w-56 justify-self-center text-balance' : 'whitespace-nowrap', CAP)}>{row.what?.text}</span>
            {symbols && <span className="col-start-6 flex justify-center text-ink-secondary">{row.what?.after}</span>}
            {/* At the end of its column, so "left" stands on one x and a longer count grows to the left. Where the sheet is too narrow
                for "1 pact + 2 left" it wraps: nowrap would push every row's count off the screen. */}
            <span className={cn('mx-1.5 justify-self-end text-end text-balance text-sm text-ink-muted lining-nums tabular-nums', symbols ? 'col-start-8' : 'col-start-4', CAP)}>{row.left}</span>
          </button>
          );
        })}
        </div>
        {foot}
      </div>
    </>
  );
}
