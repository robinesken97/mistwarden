// Added for Mistwarden on 2026-12-25.
// ============================================
// PageFrame: the frame of a page outside the table, as the table's own (Robin 22.12. "Alles schwebt"):
// a floating card top left (the way back, the page's name) and one top right (its buttons), under them
// the board with its head. On a tablet or desktop the board scrolls inside; a phone has no board, the
// content scrolls under the two cards. index.css gives the frame the whole screen ([data-page-frame]).
// `floating` is the board alone, over a page that stays in view (the campaign's settings over the table).
// ============================================

import { useCallback, type ReactNode } from 'react';
import { ChevronLeft, type LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';
import { TABLE_CARD } from '@/constants/layout';
import { useTableChrome } from '@/stores/tableChromeStore';
import { PanelHeader } from './PanelHeader';
import { scrollFade, useScrollMore } from './ScrollCue';

/** A button in one of the frame's two top cards: 44 px, its glyph 20. */
export const FRAME_BUTTON = 'flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-fill hover:text-ink aria-expanded:bg-fill aria-expanded:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';

const CARD = cn(TABLE_CARD, 'flex h-13 items-center px-0.75');

export interface PageFrameProps {
  /** The board's head: a symbol in a tile, the page's title and a line under it. */
  icon: LucideIcon;
  title: string;
  subtitle?: ReactNode;
  /** The top left card: the page's name, a mark before it and the way back. */
  name?: ReactNode;
  logo?: ReactNode;
  back?: { label: string; onClick: () => void };
  /** The top right card's buttons (FRAME_BUTTON). */
  actions?: ReactNode;
  /** A button at the right of the board's head (a page's Refresh). */
  headActions?: ReactNode;
  /** A tab bar under the head (sheet-head/HeadTabs); the head then has no line of its own. */
  tabs?: ReactNode;
  /** The page ends with a list's row: on the board its 12 px and 4 more, so the last ink stands 16 px from the edge. */
  rowsEnd?: boolean;
  /** Only the board, over a page that stays in view: no top cards, no canvas. The caller's box places it; its head is a panel's. */
  floating?: boolean;
  children: ReactNode;
}

/** The frame's two top cards: the way back and the page's name, and what stands at the right. `className` sets the row's width. */
export function FrameTop({ name, logo, back, end, className }: Pick<PageFrameProps, 'name' | 'logo' | 'back'> & { end?: ReactNode; className?: string }) {
  const slot = useCallback((el: HTMLDivElement) => {
    useTableChrome.setState({ toastSlot: el });
    return () => useTableChrome.setState((s) => (s.toastSlot === el ? { toastSlot: null } : s));
  }, []);
  return (
    <>
      <header className={cn('mx-auto flex w-[calc(100%_-_1rem)] shrink-0 items-start justify-between gap-2 pt-2 md:pb-2', className)}>
        {/* Without a name (the play page on a phone) the card is its back button alone. */}
        <div className={cn(CARD, name ? 'min-w-0 gap-2 pr-4 max-md:pr-2.75' : 'shrink-0', !!back && !!name && !logo && 'pl-0')}>
          {back && (
            <button type="button" onClick={back.onClick} aria-label={`Back to ${back.label}`} title={`Back to ${back.label}.`} className={cn(FRAME_BUTTON, !!name && !logo && 'bare-back -mr-2 md:-mr-3')}>
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
          )}
          {logo && <span className="ml-2.25 flex shrink-0">{logo}</span>}
          {name && <span className={cn('mr-1 min-w-0 truncate text-base font-bold leading-5 text-ink md:ml-1', !logo && !back && 'ml-3')}>{name}</span>}
        </div>
        {end}
      </header>
      <div ref={slot} data-toast-slot="" className="shrink-0 px-2" />
    </>
  );
}

export default function PageFrame({ icon, title, subtitle, name, logo, back, actions, headActions, tabs, floating, rowsEnd, children }: PageFrameProps) {
  // A phone scrolls the whole board, a wider screen only what stands under its head.
  const board = useScrollMore<HTMLElement>(undefined, 'y');
  const body = useScrollMore<HTMLDivElement>(undefined, 'y');
  if (floating) {
    return (
      <section data-board="" aria-label={title} className={cn(TABLE_CARD, 'flex max-h-full min-h-0 flex-1 flex-col overflow-hidden text-ink')}>
        {/* A phone's sheet shows the grip a dialog's does. */}
        <span className="mx-auto mt-u8 block h-[0.3125rem] w-10 shrink-0 rounded-full bg-ink/25 sm:hidden" aria-hidden="true" />
        <PanelHeader icon={icon} title={title} subtitle={subtitle} actions={headActions} rule={!tabs} className="max-sm:pt-u8" />
        {tabs}
        <div ref={body.ref} data-board-body="" className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-4', scrollFade(body.more, { axis: 'y' }))}>
          {children}
        </div>
      </section>
    );
  }
  return (
    // No canvas of its own: the night scene behind the page (App.tsx) shows round a board and under a short page.
    <div data-page-frame="" className="flex min-h-0 flex-1 flex-col [&:has([data-page-loading])_.page-foot]:hidden">
      <div className="md:contents max-md:bg-canvas">
        <FrameTop name={name} logo={logo} back={back} className="max-w-[65rem]" end={actions && <div className={cn(CARD, 'gap-1')}>{actions}</div>} />
      </div>
      <main
        id="main-content"
        ref={board.ref}
        data-page-scroll=""
        className={cn(
          TABLE_CARD,
          'mx-auto mb-2 flex min-h-0 w-[calc(100%_-_1rem)] max-w-[65rem] flex-1 flex-col md:overflow-hidden',
          // The board ends with its content; with tabs it keeps the height, so it never jumps.
          !tabs && 'md:flex-[0_1_auto]',
          // A loading page's board waits about 400 ms with only its head (index.css, page-wait): a quick
          // load shows it once, at its own height; a slow one then shows it full height with what it has.
          !tabs && 'md:has-[[data-page-loading]]:flex-1 md:has-[[data-page-loading]]:animate-[page-wait-card_1ms_400ms_backwards] md:[&:has([data-page-loading])_div[data-page-scroll]]:animate-[page-wait-body_1ms_400ms_backwards]',
          // Read out while the rest waits.
          '[&_[data-page-loading]]:visible',
          'max-md:mb-0 max-md:w-full max-md:overflow-y-auto max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:shadow-none',
          scrollFade(board.more, { axis: 'y' }),
        )}
      >
        {/* A phone has no board: the words scroll on the canvas, which fades into the scene where they end. */}
        <div className="md:contents max-md:shrink-0 max-md:bg-linear-to-b max-md:from-canvas max-md:from-[calc(100%_-_1.5rem)] max-md:to-transparent max-md:pt-7 max-md:pb-6">
        <PanelHeader page icon={icon} title={title} subtitle={subtitle} actions={headActions} rule={!tabs} className="max-md:mx-4 max-md:px-0 max-md:pt-2" />
        {tabs}
        <div ref={body.ref} data-page-scroll=""
          className={cn('px-4 md:min-h-0 md:flex-1 md:overflow-y-auto', rowsEnd && 'md:pb-1', scrollFade(body.more, { axis: 'y' }))}>
          {children}
        </div>
        </div>
      </main>
      {!tabs && (
        <div aria-hidden="true" className="page-foot hidden min-h-0 flex-1 md:block">
          <div className="scene-tower" />
          <div className="scene-window" />
        </div>
      )}
    </div>
  );
}
