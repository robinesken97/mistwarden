// Added for Mistwarden on 2026-12-25.
/**
 * The sheet's one structure for both forms: head, tab bodies and foot are mounted once and CSS alone arranges them, so
 * that a turned iPad keeps what is typed, the focus and each body's state. Below 1100 px it is the panel's form: head,
 * tab bar, one scrolling body. `wide` (the sheet's own page): the same blocks side by side. The head's block stands at
 * the left in the panel's width, with the effects (what is on the creature) under it; the other tabs' bodies stand
 * beside them, each a card of its own under the head a table panel has. A column of one card is that panel (its head
 * stays, its body scrolls); a column of several scrolls as a whole. In the keyboard's order the effects come last.
 */

import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { TABLE_CARD } from '@/constants/layout';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { RowGroup } from '@/components/ui/Row';
import { cn } from '@/utils/cn';
import type { SheetTabId } from './types';

/** A column each for the sheet, the inventory and the spells from here; under it each would be narrower than the sheet on a phone. */
const THREE = '(min-width: 1400px)';
const CARD = cn(TABLE_CARD, 'flex flex-col overflow-clip');
/** Where a tab brings its own buttons under the list, they stay in sight in a column that scrolls as a whole. */
const STACKED = 'shrink-0 [&>[role=tabpanel]~*]:sticky [&>[role=tabpanel]~*]:bottom-0 [&>[role=tabpanel]~*]:bg-surface';

type Tab = { id: SheetTabId; label: string; icon: LucideIcon; badge?: number };

/** One column: the tabs' bodies under each other, in this order. */
const COLUMN: readonly SheetTabId[] = ['sheet', 'spells', 'effects', 'inventory'];

export default function SheetFrame({ wide, column, tail, head, foot, headTabs, tabs, seen, active, body, onUse, scroller }: {
  wide: boolean;
  /** The panel's form with every body in one scroll, `tail` under them; the tab bar jumps there (Sheet.tsx). */
  column?: boolean;
  tail?: ReactNode;
  head: ReactNode;
  /** What the sheet asks at its foot: under the head's block, which stays in view, or at the panel's foot. */
  foot: ReactNode;
  /** The tab bar of the panel's form. */
  headTabs: ReactNode;
  tabs: ReadonlyArray<Tab>;
  /** The tabs that have a body by now: all of them side by side. */
  seen: ReadonlySet<SheetTabId>;
  active: SheetTabId;
  body: (tab: SheetTabId) => ReactNode;
  /** A card was pressed or focused: the tab to show if the screen turns. */
  onUse: (tab: SheetTabId) => void;
  /** The panel form's scrolling body. */
  scroller: ComponentProps<'div'>;
}) {
  const three = useMediaQuery(THREE);
  const sheet = tabs.filter((t) => t.id === 'sheet');
  const rest = tabs.filter((t) => t.id !== 'sheet' && t.id !== 'effects');
  const effects = tabs.filter((t) => t.id === 'effects');
  // The inventory with the spells under it, or in a column of its own.
  const stacked = wide && !three && rest.length > 1;
  // A turn keeps the focus: what holds it comes into sight in its new place.
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const held = document.activeElement;
    if (frame.current?.contains(held)) held?.scrollIntoView?.({ block: 'nearest' });
  }, [wide, three]);
  const card = ({ id, label, icon, badge }: Tab, place: string) => (
    <section key={id} className={wide ? cn(CARD, place) : 'contents'}
      {...(wide && { 'data-sheet-column': id, 'aria-label': label, onFocusCapture: () => onUse(id), onPointerDownCapture: () => onUse(id) })}>
      {wide && <PanelHeader icon={icon} title={label} {...(badge && { count: badge })} />}
      {/* A tab panel side by side: the tabs' own bars are put after it (useTabFoot). A tab once shown stays. */}
      {seen.has(id) && (
        <Pane scrolls={wide && !(stacked && place === STACKED)} hidden={!wide && id !== active} className={wide ? 'px-4 pb-6' : undefined}
          {...(wide && { role: 'tabpanel', 'aria-label': label })}>
          {body(id)}
        </Pane>
      )}
    </section>
  );
  return (
    <div ref={frame} className={wide ? cn('grid h-full min-h-0 justify-center gap-2 grid-rows-[minmax(0,max-content)_minmax(12rem,1fr)]', three && rest.length > 1 ? 'grid-cols-[24rem_repeat(3,minmax(0,26rem))]' : 'grid-cols-[24rem_repeat(2,minmax(0,26rem))]') : 'contents'}>
      <section className={wide ? cn(CARD, 'col-start-1 row-start-1 min-h-0') : 'contents'} {...(wide && { 'data-sheet-column': 'head', 'aria-label': 'Character' })}>
        <Pane scrolls={wide} className={wide ? 'flex-1' : 'contents'}>{head}</Pane>
        {wide && foot}
      </section>
      {!wide && headTabs}
      <div {...(!wide && scroller)} className={wide ? 'contents' : scroller.className}>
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
        ) : (<>
        {sheet.map((t) => card(t, 'col-start-2 row-span-2 row-start-1 max-h-full min-h-0 self-start'))}
        <Pane scrolls={stacked} className={stacked ? 'col-start-3 row-span-2 row-start-1 flex max-h-full flex-col gap-2 self-start' : 'contents'}>
          {rest.map((t, i) => card(t, stacked ? STACKED : cn('row-span-2 row-start-1 max-h-full min-h-0 self-start', i ? 'col-start-4' : 'col-start-3')))}
        </Pane>
        {/* As tall as it needs, and never so short that its list cannot be read. */}
        {effects.map((t) => card(t, 'col-start-1 row-start-2 max-h-full min-h-48 self-start'))}
        </>)}
      </div>
      {!wide && foot}
    </div>
  );
}

/**
 * Where a tab puts its own buttons: under the scrolling list it stands in, not in it (and not under its fade). Found
 * after each draw, since the list's scroller is another element once the screen is turned.
 */
export function useTabFoot(root: HTMLElement | null): HTMLElement | null {
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  // In one column the buttons stay under their own block.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- every draw on purpose; the same element again changes nothing
  useLayoutEffect(() => setFoot(root?.closest<HTMLElement>('[data-sheet-block]') ?? root?.closest('[role=tabpanel]')?.parentElement ?? null));
  return foot;
}

function Pane({ scrolls, className, ...props }: ComponentProps<'div'> & { scrolls: boolean }) {
  const { ref, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  return <div ref={ref} {...props} className={cn(scrolls && 'min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', scrolls && scrollFade(more, { axis: 'y' }), className) || undefined} />;
}
