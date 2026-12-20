// Added for Mistwarden on 2026-12-20.
// ============================================
// inkInset: a line icon's ink starts inside its box (a 20 px Backpack's 2.5 px in, a Pencil's 0.8, up to 3.3 over
// the lucide set). A head or row whose icon stands first would start right of the content line, by a different
// amount per icon. The icon's ink box is read from its own geometry (the paths' bounding box less half the stroke),
// as a fraction of its width, so it is the same at any size or zoom (rules §3: the icon's ink box, never a px nudge).
// Used on the 20 px (1.25 rem) icons of BlockHeader and the action sheet's rows; two ways to give the inset back:
//   INK_LEAD_HEAD  the box is pulled left only: the whole head (icon, gap, words) moves left by the inset.
//   INK_LEAD_ROW   the box is pulled left and the same amount is given back on its right: the row's words stay in
//                  their column, so the gap from the icon box to them grows by the inset.
// ============================================

export const INK_LEAD_HEAD = 'ml-[calc(var(--ink-lead,0)*-1.25rem)]';
export const INK_LEAD_ROW = `${INK_LEAD_HEAD} mr-[calc(var(--ink-lead,0)*1.25rem)]`;

/** Sets `--ink-lead` (the ink's left inset, a fraction of the width) on the svg; false where it has no drawn size to read (not rendered yet). */
function measure(svg: SVGSVGElement): boolean {
  const view = svg.viewBox.baseVal;
  if (!view || !view.width) return false;
  let left = Infinity;
  for (const part of svg.querySelectorAll<SVGGraphicsElement>('path,circle,rect,line,polyline,polygon,ellipse')) {
    try {
      const box = part.getBBox();
      if (box.width || box.height) left = Math.min(left, box.x);
    } catch { /* not drawn */ }
  }
  if (!Number.isFinite(left)) return false;
  const stroke = parseFloat(getComputedStyle(svg).strokeWidth) || 0;
  svg.style.setProperty('--ink-lead', String(Math.max(0, (left - view.x - stroke / 2) / view.width)));
  return true;
}

/**
 * A ref for a lucide icon. Stable: an icon's component never changes under its element. An icon inside a closed tab or details has
 * no box to measure (getBBox reads zeros), so it is read once it gets a size.
 */
export function inkRef(svg: SVGSVGElement | null): void {
  // jsdom has no getBBox: a test render keeps the box as it is.
  if (!svg || typeof svg.getBBox !== 'function' || measure(svg) || typeof ResizeObserver === 'undefined') return;
  const watch = new ResizeObserver(() => { if (measure(svg)) watch.disconnect(); });
  watch.observe(svg);
}
