// Added for Mistwarden on 2026-12-20.
// ============================================
// inkInset: a line icon's ink starts inside its box (a 20 px Backpack's 2.5 px in, a Pencil's 0.8). A head or row
// whose icon stands first would start right of the content line, by a different amount per icon. The icon's ink box
// is read from its own geometry (the paths' bounding box less half the stroke), as a fraction of its width, so it is
// the same at any size or zoom; the box is pulled left by that much and the same amount is given back on its right,
// so the words after it, the gap to them and the row's centring stay where they were (rules §3: the icon's ink box,
// never a px nudge). Used on the 20 px (1.25 rem) icons of BlockHeader and the action sheet's rows.
// ============================================

/** The two margins of a 20 px (1.25 rem) icon whose ink starts `--ink-lead` of its width inside its box. */
export const INK_LEAD_20 = 'ml-[calc(var(--ink-lead,0)*-1.25rem)] mr-[calc(var(--ink-lead,0)*1.25rem)]';

/** A ref for a lucide icon: sets `--ink-lead` (the ink's left inset, a fraction of the icon's width) on it. Stable, an icon's component never changes under its element. */
export function inkRef(svg: SVGSVGElement | null): void {
  // jsdom has no getBBox: a test render keeps the box as it is.
  if (!svg || typeof svg.getBBox !== 'function') return;
  const view = svg.viewBox.baseVal;
  if (!view || !view.width) return;
  let left = Infinity;
  for (const part of svg.querySelectorAll<SVGGraphicsElement>('path,circle,rect,line,polyline,polygon,ellipse')) {
    try { left = Math.min(left, part.getBBox().x); } catch { /* not drawn */ }
  }
  if (!Number.isFinite(left)) return;
  const stroke = parseFloat(getComputedStyle(svg).strokeWidth) || 0;
  svg.style.setProperty('--ink-lead', String(Math.max(0, (left - view.x - stroke / 2) / view.width)));
}
