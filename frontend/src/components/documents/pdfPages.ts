// Added for Mistwarden on 2026-12-05.
/**
 * The arithmetic of the PDF reader (PdfViewer), kept apart so it is tested
 * without a browser.
 */

/**
 * The most pixels one page's canvas may hold. A canvas costs four bytes a
 * pixel, so this is about 16 MB a page and 48 MB for the three pages kept
 * drawn; the iPad 6 has 2 GB for everything. A page larger than this is
 * drawn at a lower resolution and stretched, a little soft, never refused.
 */
export const MAX_CANVAS_PIXELS = 4_000_000;

/** The zoom levels the − and + buttons step through; 1 fits the reader's width. */
export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;

/**
 * The scale to draw a page at, in canvas pixels per PDF point: sharp on the
 * screen (its CSS scale times devicePixelRatio), but never more than
 * `maxPixels` for the whole page.
 */
export function renderScale(
  pageWidth: number,
  pageHeight: number,
  cssScale: number,
  devicePixelRatio: number,
  maxPixels = MAX_CANVAS_PIXELS
): number {
  const cap = Math.sqrt(maxPixels / (pageWidth * pageHeight));
  return Math.min(cssScale * (devicePixelRatio || 1), cap);
}

/** The pages to keep drawn: the one in view and its neighbours, in the order to draw them. */
export function pagesToRender(current: number, pageCount: number): number[] {
  return [current, current + 1, current - 1].filter((n) => n >= 1 && n <= pageCount);
}

/**
 * The page in view: the last one whose top is above the middle of the
 * reader. `tops` are the pages' offsets from the top of the scrolled content.
 */
export function pageAt(tops: number[], scrollTop: number, viewHeight: number): number {
  const middle = scrollTop + viewHeight / 2;
  let page = 1;
  tops.forEach((top, i) => {
    if (top <= middle) page = i + 1;
  });
  return page;
}
