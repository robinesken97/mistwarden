// Added for Mistwarden on 2026-12-20.
// ============================================
// inkInset: a line icon's ink starts inside its box (a 20 px Backpack's 2.5 px in, a Pencil's 0.8, up to 3.3 over
// the lucide set). A head or row whose icon stands first would start right of the content line, by a different
// amount per icon. The icon's ink box is read from its own geometry (the paths' bounding box less half the stroke),
// as a fraction of its width, so it is the same at any size or zoom (rules §3: the icon's ink box, never a px nudge).
// Used on the 20 px (1.25 rem) icon of BlockHeader: the box is pulled left by the inset, so the whole head (icon, 8 px gap,
// words) moves left with it. An action sheet's rows would need the words kept in their column, which grows the gap from
// the icon's box to them by the inset (12 px to 12.8 to 15.3): left to the owner (PR #481).
// OriginGlyph (a symbol inline before its word) takes off both sides, so the gap to the word is one ink gap.
// ============================================

export const INK_LEAD_HEAD = 'ml-[calc(var(--ink-lead,0)*-1.25rem)]';

/** The ink's left and right inset as fractions of the svg's width; null where it has no drawn size to read (not rendered yet). Reads only. */
export function inkOf(svg: SVGSVGElement): { lead: number; tail: number } | null {
  const view = svg.viewBox.baseVal;
  if (!view || !view.width) return null;
  let left = Infinity, right = -Infinity;
  for (const part of svg.querySelectorAll<SVGGraphicsElement>('path,circle,rect,line,polyline,polygon,ellipse')) {
    try {
      const box = part.getBBox();
      if (box.width || box.height) { left = Math.min(left, box.x); right = Math.max(right, box.x + box.width); }
    } catch { /* not drawn */ }
  }
  if (!Number.isFinite(left)) return null;
  const style = getComputedStyle(svg);
  // A non-scaling stroke is set in screen px, not in view box units.
  const scale = svg.querySelector('[vector-effect="non-scaling-stroke"]') ? view.width / (parseFloat(style.width) || view.width) : 1;
  const stroke = (parseFloat(style.strokeWidth) || 0) * scale;
  return { lead: Math.max(0, (left - view.x - stroke / 2) / view.width), tail: Math.max(0, (view.x + view.width - right - stroke / 2) / view.width) };
}

/** Sets them as `--ink-lead` and `--ink-tail` on the svg; false where there is nothing to read yet. */
export function measure(svg: SVGSVGElement): boolean {
  const ink = inkOf(svg);
  if (!ink) return false;
  svg.style.setProperty('--ink-lead', String(ink.lead));
  svg.style.setProperty('--ink-tail', String(ink.tail));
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
