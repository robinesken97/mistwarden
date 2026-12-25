// Added for Mistwarden on 2026-12-25.
/**
 * The sheet on its own page from 1100 px: the panel's blocks side by side. The head's block stands at the left in the
 * panel's width, with the effects (what is on the creature) under it; the other tabs' bodies stand beside them, each a
 * card of its own under the head a table panel has. A column of one card is that panel (its head stays, its body
 * scrolls); a column of several scrolls as a whole.
 */

import type { ComponentProps, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { TABLE_CARD } from '@/constants/layout';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/utils/cn';
import type { SheetTabId } from './types';

/** A column each for the sheet, the inventory and the spells from here; under it each would be narrower than the sheet on a phone. */
const THREE = '(min-width: 1400px)';
const CARD = cn(TABLE_CARD, 'flex flex-col overflow-clip');

export default function SheetWide({ head, foot, tabs, body }: {
  head: ReactNode;
  /** What the sheet asks at its foot: under the head's block, which stays in view. */
  foot: ReactNode;
  tabs: ReadonlyArray<{ id: SheetTabId; label: string; icon: LucideIcon; badge?: number }>;
  body: (tab: SheetTabId) => ReactNode;
}) {
  const three = useMediaQuery(THREE);
  const card = ({ id, label, icon, badge }: (typeof tabs)[number], alone: boolean, className: string) => (
    <section key={id} data-sheet-column={id} aria-label={label} className={cn(CARD, className)}>
      <PanelHeader icon={icon} title={label} {...(badge && { count: badge })} />
      {/* A tab panel: the tabs' own bars are put after it (tab-spells, tab-inventory). */}
      {alone
        ? <Scroll role="tabpanel" aria-label={label} className="px-4 pb-6">{body(id)}</Scroll>
        : <div role="tabpanel" aria-label={label} className="px-4 pb-6">{body(id)}</div>}
    </section>
  );
  const effects = tabs.find((t) => t.id === 'effects');
  // In the tabs' order: the sheet, then the inventory with the spells under it or in a column of their own.
  const [first, second, ...rest] = tabs.filter((t) => t.id !== 'effects');
  const columns = [[first], ...(three ? [[second], rest] : [[second, ...rest]])].filter((column) => column.length);
  const width = 'flex max-h-full min-w-0 max-w-[26rem] flex-1 basis-0 flex-col gap-2';
  return (
    <>
      <div className="flex h-full min-h-0 w-96 shrink-0 flex-col gap-2">
        <section data-sheet-column="head" aria-label="Character" className={cn(CARD, 'max-h-full shrink-0')}>
          <Scroll className="flex-1">{head}</Scroll>
          {foot}
        </section>
        {/* As tall as it needs, and never so short that its list cannot be read. */}
        {effects && card(effects, true, 'min-h-48 shrink')}
      </div>
      {columns.map((column) => column.length === 1
        ? <div key={column[0].id} className={cn(width, 'h-full')}>{card(column[0], true, 'max-h-full min-h-0')}</div>
        // Where a tab brings its own buttons under the list, they stay in sight in a column that scrolls as a whole.
        : <Scroll key={column[0].id} className={width}>{column.map((tab) => card(tab, false, 'shrink-0 [&>[role=tabpanel]~*]:sticky [&>[role=tabpanel]~*]:bottom-0 [&>[role=tabpanel]~*]:bg-surface'))}</Scroll>)}
    </>
  );
}

function Scroll({ className, ...props }: ComponentProps<'div'>) {
  const { ref, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  return <div ref={ref} {...props} className={cn('min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', scrollFade(more, { axis: 'y' }), className)} />;
}
