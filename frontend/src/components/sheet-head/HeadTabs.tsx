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

export default function HeadTabs<Id extends string>({ id, tabs, active, onSelect, label = 'Sheet', flush, flat, wrap, controls, className, card }: HeadTabsProps<Id>) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  return (
    <div role="tablist" aria-label={label} className={cn(!flush && 'mt-3', 'grid shrink-0 bg-tabband px-3 pt-1.5', wrap && 'max-sm:mx-4 max-sm:grid-cols-[repeat(4,auto)]! max-sm:gap-y-1 max-sm:rounded-2xl max-sm:px-1 max-sm:py-1.5', className)} style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
      {tabs.map(({ id: tab, label: word, icon: Icon, badge, tour, count }, index) => {
        const on = tab === active;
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
              'relative flex h-14 min-w-0 flex-col items-center justify-center gap-2 rounded-t-[14px] text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
              on ? cn('bg-surface text-ink', FLARE) : 'text-ink-secondary transition-colors hover:bg-fill-on',
              wrap && 'max-sm:rounded-[14px] max-sm:before:hidden max-sm:after:hidden',
              flat && 'h-11 flex-row gap-1.5',
            )}
          >
            <span className="relative flex h-5 w-5.5 items-center">
              {card ? <Icon className={cn('size-5.5 shrink-0', on && 'text-brand-ink')} aria-hidden="true" />
                : <InkIcon size={22} cut="ends"><Icon className={cn('size-5.5', on && 'text-brand-ink')} aria-hidden="true" /></InkIcon>}
              {!!badge && (
                <span className={cn('absolute inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-brand-ink px-1 text-xs font-bold', card ? '-top-1.5 left-3.5' : '-top-1 left-[1.5625rem]', ON_BRAND)}>
                  <span className={INK}>{badge}</span>
                </span>
              )}
            </span>
            <span className={cn(INK_ROW, 'whitespace-nowrap')}><span className={INK}>{word}{count !== undefined && <span className="ml-1.5 font-normal text-ink-muted">{count}</span>}</span></span>
          </button>
        );
      })}
    </div>
  );
}
