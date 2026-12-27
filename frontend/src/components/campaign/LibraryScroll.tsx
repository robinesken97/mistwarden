// Added for Mistwarden on 2026-12-06.
// ============================================
// LibraryScroll and LibraryActions: what every Library tab shares under its
// header
//
// LibraryScroll is the one area that scrolls under the panel's header: the
// search and filter rows (`head`), any open import and the list, so scrolling
// down gives the list the panel's whole height. Once the head has gone (a list
// without one: one screen down), a round Back to top button shows at the bottom
// right; the area keeps room under its last row so the button never covers it.
// Only the area scrolls: a sheet moves by its handle alone
// (compact/BottomSheet.tsx, DesktopTable's grip).
//
// On a compact layout (a phone's or a tablet's sheet, where height is short)
// scrolling the list down also slides the panel's header (title line and tab
// tiles, SlideOver's PanelCollapseContext) up out of sight, so the list takes
// the whole sheet; the first scroll up brings it back. The list reaches up to
// the header's top all the time (its first row starts below it) and is cut off
// where the header shows, so the rows stand still while it comes and goes. On the wide layout the
// header stays: the side panel has the height, and 384 or 448 px wide is not
// narrow enough to call for it. The scroll handler is passive and runs once
// per frame.
//
// LibraryActions are the search row's "+" and import buttons (LibrarySearchRow,
// LibraryControls.tsx, lays the row out), on every Library tab and on Scenes:
// "+" makes one directly; the import starts a tab's one import, or opens a
// menu of several (ScenesMenu, the house popover). Each is left out where the
// reader may do none of it.
// ============================================

import { forwardRef, useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { ArrowUp, Plus, Upload } from 'lucide-react';
import IconButton from '@/components/ui/IconButton';
import ScenesMenu from './ScenesMenu';
import type { MenuAction } from '@/components/ui/menu';
import { PanelCollapseContext } from '@/components/ui/SlideOver';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { cn } from '@/utils/cn';

/** The round button's drawn size and the room kept under the last row for it. */
const BACK_TO_TOP =
  'touch-target pointer-events-auto absolute right-4 bottom-4 z-10 inline-flex size-11 items-center justify-center rounded-full border border-float-edge ' +
  'bg-fill text-ink shadow-md hover:bg-fill-on focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

/** How far the list moves, in one direction, before the header follows (px); a finger's wobble stays under it. */
export const HEADER_SLACK = 8;
/** The header stays while the list is this close to its top (px). */
const HEADER_TOP = 48;
/** A list hardly longer than the screen keeps the header. */
const HEADER_ROOM = 240;

/**
 * Folds the panel's header while `area` is scrolled down and opens it on the
 * first scroll up, on a compact layout. Once per frame; passive.
 */
function useHeaderCollapse(area: { current: HTMLDivElement | null }, under: boolean) {
  const panel = useContext(PanelCollapseContext);
  const compact = useCompactLayout();
  const setCollapsed = panel?.setCollapsed;
  const collapsed = panel?.collapsed ?? false;
  useEffect(() => {
    const el = area.current;
    if (!el || !setCollapsed || !compact || !under) return undefined;
    let last = el.scrollTop;
    let run = 0;
    let frame = 0;
    const step = () => {
      frame = 0;
      const top = el.scrollTop;
      const moved = top - last;
      last = top;
      if (moved === 0) return;
      run = moved * run > 0 ? run + moved : moved;
      const room = el.scrollHeight - el.clientHeight;
      if (top <= 4) setCollapsed(false);
      else if (run > HEADER_SLACK && top > HEADER_TOP && room > HEADER_ROOM) setCollapsed(true);
      // Not at the end, where the list springs back by itself.
      else if (run < -HEADER_SLACK && room - top > 2) setCollapsed(false);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(step); };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
      // A list that goes (a form takes its place) leaves the header as it was.
      setCollapsed(false);
    };
  }, [area, compact, under, setCollapsed]);
  // A search that leaves too few rows to scroll must not leave the header folded.
  useEffect(() => {
    const el = area.current;
    if (collapsed && el && el.scrollHeight <= el.clientHeight + 2) setCollapsed?.(false);
  });
}

/** Whether the panel's header is the last thing drawn above `list`, itself or a box it stands in. */
function rightUnderHeader(list: HTMLElement): boolean {
  for (let at: Element | null = list; at && at.tagName !== 'SECTION'; at = at.parentElement) {
    for (let above = at.previousElementSibling; above; above = above.previousElementSibling) {
      if (above.hasAttribute('data-panel-header')) return true;
      if ((above as HTMLElement).offsetHeight > 0) return false;
    }
  }
  return false;
}

interface LibraryScrollProps {
  children: ReactNode;
  className?: string;
  /** The search and filter rows, over the rows of the list and in what scrolls, so they leave with it. */
  head?: ReactNode;
  /** What the list is of (a category): another one starts at its top. */
  of?: string;
}

export const LibraryScroll = forwardRef<HTMLDivElement | null, LibraryScrollProps>(function LibraryScroll(
  { children, className, head, of },
  ref,
) {
  const area = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => area.current as HTMLDivElement);
  const [away, setAway] = useState(false);
  const headRow = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const panel = useContext(PanelCollapseContext);
  const compact = useCompactLayout();
  const frame = useRef<HTMLDivElement>(null);
  // Nothing drawn between the header and the list (a message there keeps both where they are).
  const [under, setUnder] = useState(true);
  useLayoutEffect(() => {
    setUnder(!!frame.current && rightUnderHeader(frame.current));
    // The panel that shows a message draws its list anew with it.
  }, [children]);
  const header = compact && under ? (panel?.height ?? 0) : 0;
  useHeaderCollapse(area, under);
  // Before it is painted, so the new list never shows from where the old one was left.
  useLayoutEffect(() => {
    if (area.current) area.current.scrollTop = 0;
  }, [of]);
  return (
    // Only what it draws takes a touch: the part cut off lies over the header.
    <div ref={frame} className={cn('relative min-h-0 flex-1', header > 0 && 'pointer-events-none')} style={header ? { marginTop: -header } : undefined}>
      <div
        ref={area}
        data-library-scroll
        // Offered once the head has gone; a list without one, once it is a screen down.
        onScroll={(e) => setAway(headRow.current ? e.currentTarget.scrollTop >= headRow.current.offsetHeight + (panel?.collapsed ? header : 0) : e.currentTarget.scrollTop > e.currentTarget.clientHeight - header)}
        // --under-head: how much of the header shows now, for the cut and the fade at its top (index.css). --list-top: its own air over the first row.
        style={header ? { pointerEvents: 'auto', clipPath: 'inset(var(--under-head) 0 0 0)', paddingTop: `calc(${header}px + var(--list-top, 0px))`, scrollPaddingTop: `calc(${header}px + 2rem)`, '--under-head': `${panel?.collapsed ? 0 : header}px` } as CSSProperties : undefined}
        className={cn('h-full overflow-y-auto overscroll-contain', !reduced && 'transition-[--under-head] duration-200 ease-out', className, 'pb-16')}
      >
        {/* -mx-4: the head's line runs the panel's full width, past the list's own inset (LIST_SCROLL). */}
        {head && (
          <div ref={headRow} tabIndex={-1} role="group" aria-label="Search and filters" className="-mx-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand">
            {head}
          </div>
        )}
        {children}
      </div>
      {away && (
        <button
          type="button"
          aria-label="Back to top"
          title="Back to top"
          onClick={() => {
            // The head's row, not its search field: a finger's press raises no keyboard.
            headRow.current?.focus({ preventScroll: true });
            area.current?.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
          }}
          className={BACK_TO_TOP}
        >
          <ArrowUp className="size-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
});

/** The import button when it opens a menu: drawn as IconButton is, as tall as the search field beside it. */
const IMPORT_MENU_BUTTON =
  'touch-hit inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-[10px] border ' +
  'border-ink/20 text-warm-gray hover:bg-warm-amber/10 hover:text-accent-ink aria-expanded:border-brand aria-expanded:bg-brand/15 aria-expanded:text-brand-ink';
/** The search row's square buttons: 40 px (44 on a touch screen), as the search field beside them is; IconButton's own size gives way. */
export const LIBRARY_SQUARE = 'size-10! pointer-coarse:size-11!';

/** What the "+" makes; `run` gets the button, for a form that hands focus back to it. */
export interface LibraryAdd {
  label: string;
  run: (button: HTMLButtonElement) => void;
  buttonRef?: Ref<HTMLButtonElement>;
}

/**
 * The search row's buttons: "+" makes one directly, and the import starts
 * the tab's one import directly or, with several, opens a menu of them.
 * Each is left out where the reader may do none of it.
 */
export function LibraryActions({ add, imports = [] }: { add?: LibraryAdd; imports?: MenuAction[] }) {
  const [one] = imports;
  return (
    <>
      {add && <IconButton ref={add.buttonRef} icon={Plus} label={add.label} title={add.label} onClick={(e) => add.run(e.currentTarget)} className={LIBRARY_SQUARE} />}
      {imports.length === 1 && (
        <IconButton
          icon={Upload}
          label={one.busy?.active ? one.busy.label : one.label}
          title={one.title ?? one.label}
          disabled={one.busy?.active}
          onClick={one.run}
          className={LIBRARY_SQUARE}
        />
      )}
      {imports.length > 1 && (
        <ScenesMenu label="Import" title="Import" items={imports} buttonClassName={IMPORT_MENU_BUTTON}>
          <Upload className="size-4 shrink-0 pointer-coarse:size-[18px]" aria-hidden="true" />
        </ScenesMenu>
      )}
    </>
  );
}
