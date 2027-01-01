// Added for Mistwarden on 2026-12-22.
/**
 * The tabs under the head: a darker band, the active tab in the card's colour, flared into the content below. Keys as in
 * the app's other tab bars (utils/tabKeys), and the same ids as SheetTabs, so the owner spreads `sheetTabPanel(id, active)`
 * on the body.
 */

import { useRef, type ElementType } from 'react';
import { cn } from '@/utils/cn';
import InkIcon from './InkIcon';
import { tabKeyTarget } from '@/utils/tabKeys';
import { TAB_LOOK, type TabLook } from './tabLook';
import { INK, INK_ROW, ON_BRAND } from './types';

export interface HeadTab<Id extends string> {
  id: Id;
  label: string;
  icon: ElementType;
  badge?: number;
  /** A quiet number after the word. */
  count?: number;
  /** The tour's anchor. */
  tour?: string;
}

interface HeadTabsProps<Id extends string> {
  id: string;
  tabs: HeadTab<Id>[];
  active: Id;
  onSelect: (tab: Id) => void;
  label?: string;
  /** Under the shrunk head the band follows at once. */
  flush?: boolean;
  /** The wide page: the symbol beside the word, to spare height. */
  flat?: boolean;
  /** What the tabs control; `${id}-panel` unless the owner has no body of that id. */
  controls?: string | null;
  /** For a page with many tabs: a phone shows them four to a line in a rounded well, the active one a card. */
  wrap?: boolean;
  /** The band's place in its card, where the card pads its head (cardParts CardTabs). */
  className?: string;
  /** A map card's band (sketch karte 7): the icon drawn as it is at 22 px, the badge on its corner. */
  card?: boolean;
}

/** The 12 px round flare on each side of the active tab's foot. */
const FLARE = 'before:absolute before:right-full before:bottom-0 before:size-3 before:bg-[radial-gradient(circle_at_0_0,transparent_calc(0.75rem-0.5px),rgb(var(--rgb-bg-surface))_0.75rem)] after:absolute after:bottom-0 after:left-full after:size-3 after:-scale-x-100 after:bg-[radial-gradient(circle_at_0_0,transparent_calc(0.75rem-0.5px),rgb(var(--rgb-bg-surface))_0.75rem)]';

/** The looks on trial (tabLook.ts), on the card's own surface over one hairline: the row, a tab's height (C: 12 px from the words to the line) and the active tab. */
const LOOK: Record<Exclude<TabLook, 'band'>, { row: string; height: string; on: string }> = {
  b: { row: 'pb-2', height: 'h-14', on: 'bg-fill' },
  c: { row: '', height: 'h-15.5', on: 'after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand-ink focus-visible:after:hidden' },
};

export default function HeadTabs<Id extends string>({ id, tabs, active, onSelect, label = 'Sheet', flush, flat, wrap, controls, className, card }: HeadTabsProps<Id>) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const look = TAB_LOOK === 'band' ? null : LOOK[TAB_LOOK];
  // Six tabs in one panel: on its text lines their words would stand 6 px apart at 360.
  const inset = flat ? 'px-6' : tabs.length > 5 && !wrap ? 'px-2' : 'px-4';
  return (
    <div role="tablist" aria-label={label} className={cn(!flush && 'mt-3', 'grid shrink-0', look ? cn('border-b border-hairline', flat && 'bg-surface', inset, look.row) : 'bg-tabband px-3 pt-1.5', wrap && look && 'max-sm:grid-cols-4! max-sm:gap-y-1', wrap && !look && 'max-sm:mx-4 max-sm:grid-cols-4! max-sm:gap-y-1 max-sm:rounded-2xl max-sm:px-1 max-sm:py-1.5', className)} style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
      {tabs.map(({ id: tab, label: word, icon: Icon, badge, tour, count }, index) => {
        const on = tab === active;
        // On the symbol's corner; beside a word on its line the count follows the word, or it would cover it.
        const mark = !!badge && (
          <span className={cn('inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-brand-ink px-1 text-xs font-bold', !flat && (card ? 'absolute -top-1.5 left-3.5' : 'absolute -top-1 left-[1.5625rem]'), ON_BRAND)}>
            <span className={INK}>{badge}</span>
          </span>
        );
        return (
          <button
            key={tab}
            ref={(el) => { buttons.current[index] = el; }}
            type="button"
            role="tab"
            id={`${id}-tab-${tab}`}
            aria-selected={on}
            aria-controls={controls === null ? undefined : controls ?? `${id}-panel`}
            data-tour={tour}
            aria-label={badge || count !== undefined ? `${word}, ${badge || count}` : undefined}
            tabIndex={on ? 0 : -1}
            onClick={() => onSelect(tab)}
            onKeyDown={(e) => {
              const to = tabKeyTarget(e.key, index, tabs.length);
              if (to === null) return;
              e.preventDefault();
              onSelect(tabs[to].id);
              buttons.current[to]?.focus();
            }}
            className={cn(
              'relative flex min-w-0 items-center justify-center text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
              look ? cn('rounded-ui', flat ? 'h-11' : look.height, on ? cn('text-ink', look.on) : 'text-ink-secondary transition-colors hover:text-ink')
                : cn('h-14 rounded-t-[14px]', on ? cn('bg-surface text-ink', FLARE) : 'text-ink-secondary transition-colors hover:bg-fill-on'),
              wrap && !look && 'max-sm:rounded-[14px] max-sm:before:hidden max-sm:after:hidden',
              flat ? 'gap-1.5' : 'flex-col gap-2',
            )}
          >
            <span className={cn('relative flex h-5 items-center', !flat && 'w-5.5')}>
              {card ? <Icon className={cn('size-5.5 shrink-0', on && 'text-brand-ink')} aria-hidden="true" />
                : <InkIcon size={22} cut={flat ? 'sides' : 'ends'}><Icon className={cn('size-5.5', on && 'text-brand-ink')} aria-hidden="true" /></InkIcon>}
              {!flat && mark}
            </span>
            <span className={cn(INK_ROW, 'whitespace-nowrap')}><span className={INK}>{word}{count !== undefined && <span className="ml-1.5 font-normal text-ink-muted">{count}</span>}</span></span>
            {flat && mark}
          </button>
        );
      })}
    </div>
  );
}
