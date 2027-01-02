// Added for Mistwarden on 2026-12-25.
/**
 * The sheet's one structure for both forms: head, tab bar, tab bodies and foot are mounted once and CSS alone arranges
 * them, so that a turned iPad keeps what is typed, the focus and each body's state. Below 1000 px it is the panel's form:
 * head, tab bar, one scrolling body. `wide` (the sheet's own page): one scroll over the full width, the head a band that
 * leaves its one line behind, each tab's groups side by side (Sheet.tsx arranges the head, SheetTab its own columns).
 */

import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { RowGroup } from '@/components/ui/Row';
import { cn } from '@/utils/cn';
import type { LucideIcon } from 'lucide-react';
import type { SheetTabId } from './types';

type Tab = { id: SheetTabId; label: string; icon: LucideIcon };

/** One column: the tabs' bodies under each other, in this order. */
const COLUMN: readonly SheetTabId[] = ['sheet', 'spells', 'effects', 'inventory'];

/** A tab put aside keeps its sizes: what it lays out by measuring (tab-sheet/columns.ts) is right when it is shown again. */
export const KEEPS_LAYOUT = typeof CSS !== 'undefined' && CSS.supports?.('content-visibility', 'hidden') === true;
/**
 * A tab not shown: put aside with its layout where the browser can (index.css), so it need not be laid out anew each time
 * it is shown; `hidden` elsewhere.
 */
const TAB_AWAY = KEEPS_LAYOUT ? { 'data-tab-away': '' } : { hidden: true };
/** A tab put aside, either way. */
export const TAB_AWAY_SELECTOR = '[hidden], [data-tab-away]';

export default function SheetFrame({ wide, column, tail, head, shrunk, foot, headTabs, tabs, seen, active, body, scroller }: {
  wide: boolean;
  /** The panel's form with every body in one scroll, `tail` under them; the tab bar jumps there (Sheet.tsx). */
  column?: boolean;
  tail?: ReactNode;
  head: ReactNode;
  /** The head's one line, for the wide page once its head is scrolled away; a press goes back up. */
  shrunk: (onOpen: () => void) => ReactNode;
  /** What the sheet asks at its foot. */
  foot: ReactNode;
  headTabs: ReactNode;
  tabs: ReadonlyArray<Tab>;
  /** The tabs that have a body by now. */
  seen: ReadonlySet<SheetTabId>;
  active: SheetTabId;
  body: (tab: SheetTabId) => ReactNode;
  /** The panel form's scrolling body. */
  scroller: ComponentProps<'div'>;
}) {
  const frame = useRef<HTMLDivElement | null>(null);
  const headBox = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  // The panel's form has no thin line: a page turned back to wide starts at its full head.
  if (!wide && gone) setGone(false);
  const { ref: fadeRef, more } = useScrollMore<HTMLDivElement>(frame, 'y');
  // A turn keeps the focus: what holds it comes into sight in its new place.
  useEffect(() => {
    const held = document.activeElement;
    if (frame.current?.contains(held)) held?.scrollIntoView?.({ block: 'nearest' });
  }, [wide]);
  // How far each tab is scrolled past the head: its own place again when it is picked.
  const places = useRef<Partial<Record<SheetTabId, number>>>({});
  const line = () => headBox.current!.firstElementChild!.clientHeight - 60;
  const onScroll = () => {
    const top = frame.current!.scrollTop;
    places.current[active] = Math.max(0, top - line());
    setGone(top >= line());
  };
  useLayoutEffect(() => {
    if (!wide) return;
    const past = places.current[active] ?? 0;
    frame.current!.scrollTop = past ? line() + past : Math.min(frame.current!.scrollTop, line());
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps -- only a picked tab moves the page
  return (
    <div ref={fadeRef} {...(wide && { onScroll, 'data-sheet-wide': '' })}
      className={wide ? cn('h-full min-h-0 scroll-pt-32 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', !gone && scrollFade(more, { axis: 'y' })) : 'contents'}>
      {wide && <div className="sticky top-0 z-30 h-0">{gone && <div className="border-b border-hairline bg-surface">{shrunk(() => frame.current!.scrollTo({ top: 0, behavior: 'smooth' }))}</div>}</div>}
      <div ref={headBox} className="contents">{head}</div>
      <div className={wide ? 'sticky top-15 z-20' : 'contents'}>{headTabs}</div>
      <div {...scroller} className={wide ? 'px-6 pb-4' : scroller.className}>
        {column ? (
          <>
            {COLUMN.flatMap((id) => tabs.filter((t) => t.id === id)).map(({ id, label, icon }) => (
              <section key={id} data-sheet-block={id} aria-label={label}>
                {/* The spells begin with their numbers, under no head of their own: it would read on from the block above. */}
                {id === 'spells' ? <RowGroup as="div" title={label} icon={icon}>{body(id)}</RowGroup> : body(id)}
              </section>
            ))}
            {tail}
          </>
        ) : tabs.map(({ id }) => seen.has(id) && <div key={id} data-sheet-tab={id} {...(id !== active && TAB_AWAY)}>{body(id)}</div>)}
      </div>
      {foot}
    </div>
  );
}

/**
 * Where a tab puts its own buttons: under the scrolling list it stands in, not in it (and not under its fade). Found
 * after each draw, since the list's scroller is another element once the screen is turned.
 */
export function useTabFoot(root: HTMLElement | null): HTMLElement | null {
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  // In one column the buttons stay under their own block, on the wide page in the sheet's one foot, under its questions.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- every draw on purpose; the same element again changes nothing
  useLayoutEffect(() => setFoot(root?.closest<HTMLElement>('[data-sheet-block]')
    ?? root?.closest('[data-sheet-wide]')?.querySelector<HTMLElement>(':scope > * > [data-tab-foot]')
    ?? root?.closest('[role=tabpanel]')?.parentElement ?? null));
  return foot;
}
