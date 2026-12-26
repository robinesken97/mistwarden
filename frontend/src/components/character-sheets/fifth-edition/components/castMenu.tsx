/**
 * The rows of the Cast button's menu (Robin 21.12.): one per level with a free slot, the spell's own level first, then the ritual: the level,
 * what the spell does at it, and what is left. One press casts. A higher slot that adds nothing says so and is offered like any other.
 */

import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { cn } from '@/utils/cn';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { classSymbol } from '@/utils/libraryRowContent';
import { castSlotName, type CastSlot } from '@/utils/sheetMechanics';
import { CAP } from '../sheetStyle';

export interface CastRow {
  /** The slot level, a pact slot where the sheet has other slots too, or the ritual. */
  choice: number | 'pact' | 'ritual';
  label: string;
  /** What the cast does at it; null where the app cannot tell. `symbol` stands before the words (the ritual's, a pact slot's class), `after` behind them (dice: their damage type). */
  what: { symbol?: React.ReactNode; after?: React.ReactNode; text: React.ReactNode } | null;
  left: string;
  /** Why the row cannot be pressed with what is picked over the menu (a Metamagic option that does not fit it). */
  off?: string;
}

/** A slot as a row of the menu. Only a pact slot beside ordinary ones wears its class's symbol; `spends`: a row whose slots are gone is off. */
export function slotRow(slot: CastSlot, what: CastRow['what'], spends: boolean): CastRow {
  const pact = slot.pool === 'pact';
  return {
    choice: pact ? 'pact' : slot.level, label: castSlotName(slot), left: `${slot.left}${slot.pactOnly ? ' pact' : ''} left`,
    what: pact ? { text: null, ...what, symbol: <SymbolGlyph src={classSymbol({ name: 'Warlock' }).src} className="size-4.5" /> } : what,
    ...(spends && slot.left === 0 && { off: pact ? 'No pact slot left.' : 'No spell slot of this level left.' }),
  };
}

export default function CastMenu({ name, verb = 'Cast', head, note, rows, foot, onChoose }: { name: string; /** Over the menu, outside it: a choice for all rows. */ head?: React.ReactNode; /** What a row does with it. */ verb?: string; /** A line over the rows: why a press on the row does not cast at once. */ note?: string; rows: CastRow[]; /** Under the rows, in their columns (a subgrid of them). */ foot?: React.ReactNode; onChoose: (choice: CastRow['choice']) => void }) {
  const noteId = useId();
  // A symbol before the words (the ritual's) has its slot in every row, so the words stand on one line down the menu.
  const symbols = rows.some((row) => row.what?.symbol);
  const pact = rows.some((row) => row.choice === 'pact');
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
      {note && <p id={noteId} className={cn('px-3 pt-3 pb-2 text-sm text-warning-ink', CAP)}>{note}</p>}
      {/* One set of columns for every row (subgrid), sketch bogen-offen 4-zauber: the level in 72 px, what it does 8 px behind it, the count
          at the end; the empty outer tracks and their gaps are the rows' 12 px insets. */}
      {/* At least 240 px of menu with its padding and border; set here, since placeByAnchor gives the panel its own min-width. */}
      <div ref={columns} className={cn('grid min-w-[14.375rem] gap-x-2', pact ? 'grid-cols-[0.25rem_max-content_1fr_auto_0.25rem]' : 'grid-cols-[0.25rem_4.5rem_1fr_auto_0.25rem]')}>
        <div ref={list} role="menu" aria-label={`${verb} ${name}`} aria-describedby={note ? noteId : undefined} data-cast-menu="" onKeyDown={onKeyDown} className="col-span-full grid grid-cols-subgrid">
        {rows.map((row, i) => {
          // "1st level": the ordinal stands in a slot of its own width; "Ritual" is one word.
          const [ordinal, word] = row.choice === 'pact' ? [] : row.label.split(' ');
          return (
          <button key={row.choice} type="button" role="menuitem" data-autofocus={i === 0 || undefined} data-cast-row={row.choice} style={{ '--flipped': -i } as React.CSSProperties}
            // Not `disabled`: the arrows and a screen reader still reach it, and hear why.
            aria-disabled={row.off ? true : undefined} title={row.off} onClick={() => { if (!row.off) onChoose(row.choice); }}
            className="col-span-full grid min-h-8 pointer-coarse:min-h-11 cursor-pointer aria-disabled:cursor-default aria-disabled:opacity-[.42] aria-disabled:hover:bg-transparent select-none grid-cols-subgrid items-center rounded-lg py-1.5 text-base outline-none hover:bg-fill focus-visible:bg-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--sheet-accent) [[data-side=top]_&]:[order:var(--flipped)]">
            {/* The slot is as wide as "2nd", the widest ordinal in every theme font (the hidden line over it), so "level" starts on one x. */}
            <span className={cn('col-start-2 text-start whitespace-nowrap lining-nums tabular-nums', CAP)}>{word ? <><span className="inline-block before:invisible before:block before:h-0 before:content-['2nd']">{ordinal}</span> {word}</> : row.label}</span>
            {/* A dice term takes tabular figures here: with proportional ones "1d8" and "2d8" do not stand under each other. */}
            <span className="col-start-3 flex items-center gap-1 text-start text-sm leading-5 text-ink-secondary [font-variant-numeric:lining-nums] [&_[data-dice-term]]:tabular-nums">
              {symbols && <span className="mr-1 flex w-4.5 shrink-0 justify-center">{row.what?.symbol}</span>}
              {/* One line: only a sentence wraps (WebKit broke "same effect" in a menu sized too narrow). */}
              <span className={cn(typeof row.what?.text === 'string' && row.what.text.length > 24 ? 'max-w-56 text-balance' : 'whitespace-nowrap', CAP)}>{row.what?.text}</span>
              {row.what?.after && <span className="flex">{row.what.after}</span>}
            </span>
            {/* At the end of the row, so "left" stands on one x and a longer count grows to the left. */}
            <span className={cn('col-start-4 justify-self-end text-end text-balance text-sm text-ink-muted lining-nums tabular-nums', CAP)}>{row.left}</span>
          </button>
          );
        })}
        </div>
        {foot}
      </div>
    </>
  );
}
