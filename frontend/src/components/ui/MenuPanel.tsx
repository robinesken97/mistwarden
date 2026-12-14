// Added for Mistwarden on 2026-12-13.
// ============================================
// MenuPanel: the app's one open menu (Robin 13.12., mock B in
// .claude/mock-selectcmp, `.xmenu`/`.xmi`), used by Select and by the
// Library's FilterBar. A rounded panel (radius 12, card surface, 1 px line,
// shadow, 6 px inside) 8 px under its trigger, at least as wide as it, at
// most 20 rem (or the trigger), never past the panel it sits in or the screen
// less 16 px a side, long names wrapping (balanced); rows of 40 px (44 on a touch screen),
// 12 px in from the sides, radius 8, the row under the pointer or the keys and
// the chosen one filled, a check in the brand colour at the right of the
// chosen one, a long name wrapping inside its row. No heading and no lines;
// group names are muted labels. It scrolls inside past 20 rem, flips above
// the trigger where there is no room below, and is drawn on <body>
// (FloatingLayer), so a dialog or a scroll box never clips it.
//
// A press inside it reaches nothing below it (not a dialog's or a menu's
// "press outside"), and keeps the focus where it was.
// ============================================

import { forwardRef, Fragment, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { cn } from '@/utils/cn';
import { BlockHeader } from '@/components/ui/Block';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';
/** A lone mixed-case word beside a dot sits on its x-height band (ui rules), its centre on the dot's. */
const EX = '[text-box:trim-both_ex_alphabetic]';

export interface MenuItem {
  label: string;
  selected: boolean;
  disabled?: boolean;
  /** A group label shown above this row (an optgroup's). */
  group?: string;
  /** A colour for the row's dot (a rarity's); a menu with any dot gives every row the dot column. */
  color?: string;
  /** Drawn in the muted ink when not chosen (a filter's "All rarities"). */
  muted?: boolean;
  /** A short muted word at the row's right, before the check (a book's tag). */
  hint?: string;
  /** A symbol before the words (a damage type's). */
  icon?: React.ReactNode;
}

export interface MenuPanelProps {
  id: string;
  anchor: React.RefObject<HTMLElement | null>;
  items: MenuItem[];
  /** The row the pointer or the keys are on. */
  active: number;
  onActive: (index: number) => void;
  onChoose: (index: number) => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Rows take the focus themselves (tabIndex -1); else the trigger keeps it (aria-activedescendant). */
  focusRows?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  /**
   * Two columns (mock ride 10, the damage types): 44 px rows side by side, 4 px inside the panel and 2 px between rows,
   * each its symbol, its words and, on the chosen one, the check at its right. No groups, dots or tags.
   */
  columns?: 2;
  /** A muted line under the rows (no hairline: ROWS allows none besides the row lines and group breaks): what the menu cannot say in its rows (the inventory sort's "Equipped always stays first"). One column only. */
  note?: string;
}

const GAP = 8;
const EDGE = 16;
/** The widest a menu grows for its words, in rem, unless its trigger is wider. */
const MAX_REM = 26;
/** The tallest a menu grows before it scrolls inside, as a share of the screen's height. */
const MAX_VH = 0.6;

export const MenuPanel = forwardRef<HTMLDivElement, MenuPanelProps>(function MenuPanel(
  { id, anchor, items, active, onActive, onChoose, focusRows, onKeyDown, columns, note, ...label },
  ref
) {
  const panelRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => panelRef.current as HTMLDivElement);

  // Under the trigger, at least as wide, flipped above where there is no room, on the screen.
  useLayoutEffect(() => {
    const place = () => {
      const a = anchor.current;
      const panel = panelRef.current;
      if (!a || !panel) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const r = a.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Kept inside the panel the trigger sits in (its nearest clipping box) and the screen less EDGE a side.
      let left = EDGE;
      let right = vw - EDGE;
      for (let e = a.parentElement; e && e !== document.body; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (/auto|scroll|hidden|clip/.test(cs.overflowX + cs.overflowY)) {
          const b = e.getBoundingClientRect();
          left = Math.max(left, b.left);
          right = Math.min(right, b.right);
          break;
        }
      }
      const room = Math.max(right - left, Math.min(r.width, vw - 2 * EDGE));
      // As wide as the trigger at least, as wide as its words up to MAX_REM (or the trigger); longer names wrap.
      panel.style.minWidth = `${Math.min(r.width, room)}px`;
      panel.style.maxWidth = `${Math.min(room, Math.max(r.width, MAX_REM * rem))}px`;
      // scrollHeight is the whole list whatever the max-height; clearing it would reset the panel's scroll.
      const below = vh - r.bottom - GAP - EDGE;
      const above = r.top - GAP - EDGE;
      const want = Math.min(panel.scrollHeight, MAX_VH * vh);
      const up = want > below && above > below;
      const space = Math.max(0, up ? above : below);
      const height = Math.min(want, space);
      panel.style.maxHeight = `${Math.min(MAX_VH * vh, space)}px`;
      const top = up ? r.top - GAP - height : r.bottom + GAP;
      const width = panel.offsetWidth;
      panel.style.top = `${Math.max(EDGE, Math.min(top, vh - EDGE - height))}px`;
      panel.style.left = `${Math.max(Math.min(left, r.left), Math.min(r.left, right - width))}px`;
      panel.dataset.side = up ? 'top' : 'bottom';
    };
    place();
    // The page scrolling moves the trigger; the panel's own scrolling does not.
    const onScroll = (e: Event) => { if (e.target !== panelRef.current) place(); };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [anchor, items]);

  // The row the keys are on stays in view.
  useLayoutEffect(() => {
    if (active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, id]);

  if (columns === 2) {
    return (
      <FloatingLayer>
        <div
          ref={panelRef}
          id={id}
          role="listbox"
          data-select-menu=""
          {...label}
          onKeyDown={onKeyDown}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed left-0 top-0 z-100 grid grid-cols-2 content-start gap-0.5 overflow-y-auto overscroll-contain rounded-xl border border-ink/10 bg-surface p-1 text-base text-ink shadow-[0_12px_32px_rgba(0,0,0,.45)]"
        >
          {items.map((it, i) => (
            <div
              key={i}
              id={`${id}-${i}`}
              role="option"
              aria-selected={it.selected}
              aria-disabled={it.disabled || undefined}
              tabIndex={focusRows ? -1 : undefined}
              onPointerMove={() => !it.disabled && i !== active && onActive(i)}
              onClick={() => !it.disabled && onChoose(i)}
              className={cn(
                'flex h-11 min-w-0 cursor-pointer select-none items-center gap-2 whitespace-nowrap rounded-md px-3 outline-none',
                (i === active || it.selected) && 'bg-fill',
                it.disabled && 'cursor-not-allowed opacity-50'
              )}
            >
              {it.icon}
              <span className={CAP}>{it.label}</span>
              {it.selected && <Check aria-hidden="true" className="ml-auto size-4 shrink-0 text-brand-ink" />}
            </div>
          ))}
        </div>
      </FloatingLayer>
    );
  }

  const dots = items.some((it) => it.color);
  const hints = items.some((it) => it.hint);
  let lastGroup: string | undefined;
  return (
    <FloatingLayer>
      <div
        ref={panelRef}
        id={id}
        role="listbox"
        data-select-menu=""
        {...label}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => {
          e.preventDefault(); // the focus stays on the trigger or the row
          e.stopPropagation();
        }}
        onClick={(e) => e.stopPropagation()}
        // One set of columns for every row (subgrid): dot, words, tag, check line up down the menu.
        className={cn(
          'fixed left-0 top-0 z-100 grid content-start gap-x-3 overflow-y-auto overscroll-contain scroll-py-1.5 rounded-xl border border-ink/10 bg-surface p-1.5 text-base text-ink shadow-[0_12px_32px_rgba(0,0,0,.45)]',
          // Empty first and last tracks plus the 12 px gaps are the rows' side padding (a subgrid row's own padding is not kept).
          dots ? (hints ? 'grid-cols-[0_8px_minmax(0,1fr)_auto_1rem_0]' : 'grid-cols-[0_8px_minmax(0,1fr)_1rem_0]') : hints ? 'grid-cols-[0_minmax(0,1fr)_auto_1rem_0]' : 'grid-cols-[0_minmax(0,1fr)_1rem_0]'
        )}
      >
        {items.map((it, i) => {
          const heading = it.group !== undefined && it.group !== lastGroup ? it.group : undefined;
          lastGroup = it.group;
          return (
            <Fragment key={i}>
              {heading !== undefined && (
                // A group's name, the sub-header (ui/Block); its 32 px height is the gap above the group.
                <div aria-hidden="true" className="col-span-full flex h-8 items-end px-3 pb-2">
                  <BlockHeader as="div" tone="sub">{heading}</BlockHeader>
                </div>
              )}
              <div
                id={`${id}-${i}`}
                role="option"
                aria-selected={it.selected}
                aria-disabled={it.disabled || undefined}
                tabIndex={focusRows ? -1 : undefined}
                onPointerMove={() => !it.disabled && i !== active && onActive(i)}
                onClick={() => !it.disabled && onChoose(i)}
                className={cn(
                  'col-span-full grid min-h-10 cursor-pointer select-none grid-cols-subgrid content-center items-center rounded-lg py-2 outline-none pointer-coarse:min-h-11 *:first:col-start-2',
                  (i === active || it.selected) && 'bg-ink/[.08]',
                  it.muted && !it.selected && 'text-ink-secondary',
                  it.disabled && 'cursor-not-allowed opacity-50'
                )}
              >
                {dots && <i aria-hidden="true" className="size-2 rounded-full" style={{ background: it.color ?? 'transparent' }} />}
                {/* The row's words on their cap band (x-height beside a dot); a long name wraps inside the row. */}
                {it.icon ? (
                  // A symbol before the words (a Select's optionIcon): the words on their cap band, centred on it.
                  <span className="flex min-w-0 items-center gap-2">
                    {it.icon}
                    <span className={cn('min-w-0 [overflow-wrap:anywhere] [text-wrap:balance]', CAP)}>{it.label}</span>
                  </span>
                ) : (
                  // Beside a tag the words are one of two text parts: the cap band, as the tag's (x-height only for a lone word by a dot).
                  <span className={cn('min-w-0 [overflow-wrap:anywhere] [text-wrap:balance]', dots && !it.hint ? EX : CAP)}>{it.label}</span>
                )}
                {/*
                  The tag in the words' size, muted: two text parts share baseline and cap top (Robin 14.12.; a 13 px tag sat 2.5 px low at
                  the top). At the top of the row's track, which is the words' box (content-center, the check no taller than a capital), so it
                  stays on the first line of a title that wraps.
                */}
                {hints && (
                  <span className={cn('justify-self-end whitespace-nowrap', !it.icon && 'self-start', CAP)}>
                    {it.hint && <span aria-hidden="true" className="text-ink-muted [font-variant-numeric:lining-nums]">{it.hint}</span>}
                  </span>
                )}
                {/* As tall as a capital, the 16 px check centred on it, so a one-line row's track is the words' box. */}
                <span className="flex h-[1cap] w-4 items-center">{it.selected && <Check aria-hidden="true" className="size-4 shrink-0 text-brand-ink" />}</span>
              </div>
            </Fragment>
          );
        })}
        {note && <div aria-hidden="true" className="col-span-full px-3 pt-4 pb-2.5 text-[13px] leading-[18px] text-ink-muted"><span className={CAP}>{note}</span></div>}
      </div>
    </FloatingLayer>
  );
});
