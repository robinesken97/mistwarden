/**
 * The screens that get the campaign page's narrow layout: narrower than
 * Tailwind's `lg`, 64rem, which is 1,024 CSS pixels at the browser's usual
 * 16 px text. It is written in rem, as `lg` is, so the page and its `lg:`
 * classes agree whatever text size the browser is set to. Ask it through
 * `useMediaQuery(COMPACT_LAYOUT_QUERY)`; never write the width again, since a
 * second copy drifts (`constants/__tests__/layout.test.ts` fails on one, and
 * when this is not the exact complement of `lg`).
 */
export const COMPACT_LAYOUT_QUERY = '(width < 64rem)';

/**
 * Up to and including 1,024 CSS pixels: an iPad turned sideways, which is
 * wide enough for the full table layout but short of room for three columns.
 * The campaign table starts its left column folded here.
 */
export const TABLET_WIDTH_QUERY = '(width <= 64rem)';

/**
 * A screen under 500 px tall, such as a phone turned sideways: the query
 * Tailwind's `short:` variant asks (`@custom-variant short` in index.css).
 * Code that must change with it asks `useMediaQuery(SHORT_SCREEN_QUERY)`, so
 * a component's code and its `short:` classes change together;
 * `constants/__tests__/layout.test.ts` holds the two to one another.
 */
export const SHORT_SCREEN_QUERY = '(max-height: 499.98px)';

/**
 * A short screen wider than it is tall, as a phone turned on its side is: the
 * table then puts its panel tabs in the top bar and opens a panel on the left,
 * and the sheets come from the side. A short window narrower than it is tall
 * has no room for the tabs beside the campaign's name, so it keeps the dock.
 */
export const SIDEWAYS_QUERY = `${SHORT_SCREEN_QUERY} and (orientation: landscape)`;

/**
 * From 1,280 CSS pixels wide (Tailwind's `xl`, 80rem) the wide layout's
 * panel beside the tab column opens by default; below it the panel starts
 * folded (DesktopTable.tsx).
 */
export const WIDE_PANEL_OPEN_QUERY = '(width >= 80rem)';

/**
 * A phone held upright: under 640 CSS pixels wide (Tailwind's `sm`, 40rem).
 * Below 1,024 px and wider than this the table has the tablet layout, an iPad
 * held upright: the wide top bar and rail over a dock of tabs. On a phone the
 * top bar is slimmer, the rail has eight cells and menus are sheets.
 */
export const PHONE_QUERY = '(width < 40rem)';

/**
 * The campaign table's four arrangements (DesktopTable.tsx): the wide one
 * from 1,024 px, and below it a tablet, a phone upright, or a phone on its
 * side (SIDEWAYS_QUERY).
 */
export type TableLayout = 'wide' | 'tablet' | 'phone' | 'phone-landscape';

/**
 * A table panel that is not shown but stays laid out (its lists keep their place, what measures them goes on). Of the two
 * classes `invisible` is what an older browser goes by; where content-visibility is known, `panel-away` (index.css) puts
 * the panel aside whole, and the browser need not work out the styles of everything in it each time it comes or goes.
 * Give the panel `aria-hidden` with it. In one put aside `scrollIntoView` does nothing: utils/scrollToRow.ts.
 */
export const PANEL_AWAY = 'invisible panel-away';

/**
 * The floating cards of the table's frame on the wide layout and a tablet (the
 * top cards, the rail, the panel, the sheet, the map's tools): one family,
 * opaque, 8 px from the screen's edge and from each other.
 */
export const TABLE_CARD = 'rounded-2xl border border-float-edge bg-surface shadow-[0_8px_24px_rgb(0_0_0/0.5)]';

/**
 * What stands clear of the frame's cards on a phone and a tablet, written
 * once: the tab card floats 8 px above the home indicator, 58 tall, and the
 * top cards end 60 below the table's top, which the shell has put under the
 * notch; what stands by either keeps 8 px more.
 * Tailwind reads class names whole from the source, so the class form stands
 * beside the length; `constants/__tests__/layout.test.ts` holds the two to
 * one another.
 */
export const DOCK_FOOT = 'calc(max(0.5rem, env(safe-area-inset-bottom)) + 4.125rem)';
// For what is fixed to the screen only: inside the table the shell has already cleared the notch.
export const UNDER_TOP_CARDS = 'calc(env(safe-area-inset-top) + 4.25rem)';
/** A phone's menu sheet that stands on the tab card. */
export const ABOVE_PHONE_TABS_CLASS = 'bottom-[calc(max(0.5rem,env(safe-area-inset-bottom))+4.125rem)]';
/** A phone's bottom sheet: under the top cards, on the tab card. */
export const PHONE_SHEET_EDGES = { top: UNDER_TOP_CARDS, bottom: DOCK_FOOT };
/** The same sheet from the side on a phone turned on its side, which has no tab card. */
export const SIDEWAYS_SHEET_EDGES = { top: UNDER_TOP_CARDS, bottom: 'max(0.5rem, env(safe-area-inset-bottom))' };
/** A sheet that leaves the header and the tab row in sight. */
export const SHEET_MAX_HEIGHT_CLASS = 'max-h-[calc(100dvh-8.5rem-var(--foot-cut,0px))]';
/** A floating player just under the header. */
export const UNDER_HEADER_CLASS = 'top-[calc(66px+env(safe-area-inset-top))]';
/** The atmosphere's video card: beside the rail, on a phone above the dock and the dice. */
export const VIDEO_CARD_CLASS = `${UNDER_HEADER_CLASS} right-[74px] max-sm:top-auto max-sm:right-auto max-sm:left-2 max-sm:bottom-[calc(118px+env(safe-area-inset-bottom))]`;
/**
 * The column beside the rail from the tablet on: stat blocks, the waiting
 * prompt cards and a notice with no room in the top cards' row (sketch
 * karte/zeigen-gedraenge).
 */
export const CARD_COLUMN = { rem: 24, width: 'w-[24rem]', max: 'sm:max-w-[24rem]' } as const;
/** The table's notices (death save, concentration, prompts): between the header and the tab row. */
export const NOTICE_EDGES_CLASS =
  'top-[calc(3.5rem+env(safe-area-inset-top))] bottom-[calc(4.5rem+env(safe-area-inset-bottom))] min-[1024px]:top-[calc(4.5rem+env(safe-area-inset-top))] min-[1024px]:bottom-[max(1rem,env(safe-area-inset-bottom))]';
