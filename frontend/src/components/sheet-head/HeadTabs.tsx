// Added for Mistwarden on 2026-12-22.
/**
 * The tabs under the head, on the card's own surface: symbol over word, the active one with a line on the bar's hairline.
 * Keys as in the app's other tab bars (utils/tabKeys), and the same ids as SheetTabs, so the owner spreads
 * `sheetTabPanel(id, active)` on the body.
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
  /** Under the shrunk head the bar follows at once. */
  flush?: boolean;
  /** The wide page: the symbol beside the word, to spare height. */
  flat?: boolean;
  /** What the tabs control; `${id}-panel` unless the owner has no body of that id. */
  controls?: string | null;
  /** For a page with many tabs: a phone shows them four to a line, in two lines. */
  wrap?: boolean;
  /** The bar's place in its card, where the card pads its head (cardParts CardTabs). */
  className?: string;
  /** A map card's bar (sketch karte 7): the icon drawn as it is at 22 px, the badge on its corner. */
  card?: boolean;
}

/** The active tab's line, as wide as the tab, its foot on the bar's hairline. The focus ring takes its place. */
const LINE = 'after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand-ink focus-visible:after:hidden';
/** A phone's two rows: the first has its hairline too, in the 1 px gap under it. */
const TWO_ROWS = 'max-sm:relative max-sm:grid-cols-4! max-sm:gap-y-px max-sm:before:absolute max-sm:before:inset-x-0 max-sm:before:top-15.5 max-sm:before:h-px max-sm:before:bg-hairline';

export default function HeadTabs<Id extends string>({ id, tabs, active, onSelect, label = 'Sheet', flush, flat, wrap, controls, className, card }: HeadTabsProps<Id>) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  // Six tabs in one panel: on its text lines their words would stand 6 px apart at 360.
  const inset = flat ? 'px-6' : tabs.length > 5 && !wrap ? 'px-2' : 'px-4';
  return (
    <div role="tablist" aria-label={label} className={cn(!flush && 'mt-3', 'grid shrink-0 border-b border-hairline', flat && 'bg-surface', inset, wrap && TWO_ROWS, className)} style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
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
              'relative flex min-w-0 items-center justify-center rounded-ui text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
              flat ? 'h-11 gap-1.5' : 'h-15.5 flex-col gap-2',
              on ? cn('text-ink', LINE) : 'text-ink-secondary transition-colors hover:text-ink',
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
