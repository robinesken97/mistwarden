// Added for Mistwarden on 2026-12-20.
// ============================================
// inkInset: a line icon's ink starts inside its box (a 20 px Backpack's 2.5 px in, a Pencil's 0.8, up to 3.3 over
// the lucide set). A head or row whose icon stands first would start right of the content line, by a different
// amount per icon. The icon's ink box is read from its own geometry (the paths' bounding box less half the stroke),
// as a fraction of its width, so it is the same at any size or zoom (rules §3: the icon's ink box, never a px nudge).
// Used on the 20 px (1.25 rem) icon of BlockHeader: the box is pulled left by the inset, so the whole head (icon, 8 px gap,
// words) moves left with it. An action sheet's rows would need the words kept in their column, which grows the gap from
// the icon's box to them by the inset (12 px to 12.8 to 15.3): left to the owner (PR #481).
// OriginGlyph (a symbol inline before its word) takes off both sides, so the gap to the word is one ink gap; a Library
// symbol is a mask with no geometry, its ink is read off a canvas.
// ============================================

export const INK_LEAD_HEAD = 'ml-[calc(var(--ink-lead,0)*-1.25rem)]';

function setInsets(element: Element & ElementCSSInlineStyle, lead: number, tail: number): void {
  element.style.setProperty('--ink-lead', String(Math.max(0, lead)));
  element.style.setProperty('--ink-tail', String(Math.max(0, tail)));
}

/** Sets `--ink-lead` and `--ink-tail` (the ink's left and right inset, fractions of the width) on the svg; false where it has no drawn size to read (not rendered yet). */
function measure(svg: SVGSVGElement): boolean {
  const view = svg.viewBox.baseVal;
  if (!view || !view.width) return false;
  let left = Infinity, right = -Infinity;
  for (const part of svg.querySelectorAll<SVGGraphicsElement>('path,circle,rect,line,polyline,polygon,ellipse')) {
    try {
      const box = part.getBBox();
      if (box.width || box.height) { left = Math.min(left, box.x); right = Math.max(right, box.x + box.width); }
    } catch { /* not drawn */ }
  }
  if (!Number.isFinite(left)) return false;
  const stroke = parseFloat(getComputedStyle(svg).strokeWidth) || 0;
  setInsets(svg, (left - view.x - stroke / 2) / view.width, (view.x + view.width - right - stroke / 2) / view.width);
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

/** The left and right inset of a square picture's ink, as fractions of its side, from its RGBA pixels. */
export function inkSides(rgba: ArrayLike<number>, side: number): [number, number] {
  let left = side, right = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] <= 64) continue;
    const x = ((i - 3) / 4) % side;
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
  }
  return right ? [left / side, (side - right) / side] : [0, 0];
}

/** Samples across the picture: a quarter px of an 18 px symbol. */
const SIDE = 72;
const pictures = new Map<string, Promise<[number, number]>>();

function readPicture(src: string): Promise<[number, number]> {
  return new Promise((resolve) => {
    const picture = new Image();
    picture.onerror = () => resolve([0, 0]);
    picture.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = SIDE;
      const context = canvas.getContext('2d');
      if (!context || !picture.width || !picture.height) return resolve([0, 0]);
      // Laid out as `mask: center / contain` does it.
      const scale = SIDE / Math.max(picture.width, picture.height), width = picture.width * scale, height = picture.height * scale;
      context.drawImage(picture, (SIDE - width) / 2, (SIDE - height) / 2, width, height);
      resolve(inkSides(context.getImageData(0, 0, SIDE, SIDE).data, SIDE));
    };
    picture.src = src;
  });
}

/** The same two insets for a picture drawn as a mask (a Library symbol), which has no geometry to ask: read off a canvas, once per picture. */
export function pictureInkRef(src: string) {
  return (element: HTMLElement | null): void => {
    if (!element) return;
    let read = pictures.get(src);
    if (!read) pictures.set(src, read = readPicture(src));
    void read.then(([lead, tail]) => setInsets(element, lead, tail));
  };
}
