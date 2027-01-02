// Where a panel that hangs on a control stands (MenuPanel, the cast popover): under it, flipped above where there is no room.

const GAP = 8;
const EDGE = 16;
/** The widest a menu grows for its words, in rem, unless its trigger is wider. */
export const MAX_REM = 26;
/** The tallest a menu that does not fit whole grows before it scrolls inside, as a share of the screen's height. */
const MAX_VH = 0.6;

/** The height at which a menu of at most `max` px ends under a whole row (its bottom padding added), so it is never cut inside one. */
export function wholeRows(rowBottoms: readonly number[], max: number, padding: number): number {
  const fits = rowBottoms.filter((bottom) => bottom + padding <= max);
  return fits.length ? Math.max(...fits) + padding : max;
}

/**
 * Places `panel` (position fixed) by `a`: at least as wide as it, never past the panel it sits in or the screen less 16 px a side,
 * from the control's left edge, or with `end` and where it does not fit from there, from its right edge (where it fits from that one). `fit`: exactly as wide as it. Sets `data-side` to the side it took.
 * `tall`: the share of the screen's height it may take where it does not fit whole. `max`: the widest it grows for its words, in rem.
 * `cover`: where neither side holds it whole, it lies over its trigger rather than scroll
 * (a window keeps its buttons at its foot).
 */
export function placeByAnchor(a: HTMLElement, panel: HTMLElement, { fit, end, tall = MAX_VH, cover, max = MAX_REM }: { fit?: boolean; end?: boolean; tall?: number; cover?: boolean; max?: number } = {}) {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const r = a.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  // Kept inside the panel the trigger sits in (its nearest clipping box) and the screen less EDGE a side, or to where the trigger itself ends.
  let left = EDGE;
  let right = Math.max(vw - EDGE, Math.min(r.right, vw));
  for (let e = a.parentElement; e && e !== document.body; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (/auto|scroll|hidden|clip/.test(cs.overflowX + cs.overflowY)) {
      const b = e.getBoundingClientRect();
      left = Math.max(left, b.left);
      right = Math.min(right, b.right);
      break;
    }
  }
  const room = Math.max(right - left, Math.min(r.width, vw - 2 * EDGE));
  // As wide as the trigger at least, as wide as its words up to `max` rem (or the trigger); longer names wrap.
  panel.style.minWidth = `${Math.min(r.width, room)}px`;
  panel.style.maxWidth = `${Math.min(room, Math.max(r.width, max * rem))}px`;
  if (fit) panel.style.minWidth = panel.style.maxWidth = `${r.width}px`;
  // scrollHeight is the whole list whatever the max-height; clearing it would reset the panel's scroll.
  const below = vh - r.bottom - GAP - EDGE;
  const above = r.top - GAP - EDGE;
  const full = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
  const want = Math.min(full, tall * vh);
  const up = full > below && (full <= above || (want > below && above > below));
  const over = cover && full > Math.max(below, above);
  const space = Math.max(0, over ? vh - 2 * EDGE : up ? above : below);
  // Whole where there is room, else cut under a row.
  const rows = Array.from(panel.querySelectorAll<HTMLElement>('[role="option"]'), (row) => row.offsetTop + row.offsetHeight);
  const edge = (panel.offsetHeight - panel.clientHeight) + (parseFloat(getComputedStyle(panel).paddingBottom) || 0);
  panel.style.maxHeight = `${full <= space ? space : wholeRows(rows, Math.min(tall * vh, space), edge)}px`;
  // Its drawn height (border and fractions included), else a menu above its trigger stood 6 px from it, not GAP.
  const drawn = panel.getBoundingClientRect().height;
  const top = up ? r.top - GAP - drawn : r.bottom + GAP;
  const width = panel.offsetWidth;
  panel.style.top = `${Math.max(EDGE, Math.min(top, vh - EDGE - drawn))}px`;
  panel.style.left = fit ? `${r.left}px` : `${Math.max(Math.min(left, r.left), Math.min(r.left, right - width))}px`;
  panel.dataset.side = up ? 'top' : 'bottom';
  const rightEdge = Math.min(r.right, right);
  if (!fit && (end || r.left + width > right) && rightEdge - width >= Math.min(left, r.left)) panel.style.left = `${rightEdge - width}px`;
}
