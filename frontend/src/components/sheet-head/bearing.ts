// Added for Mistwarden on 2026-12-22.

/**
 * The empty space a word's first and last glyph carry before and after their ink, in px, read from the pixels (WebKit's
 * measureText answers the advance). The sketches space symbols and row ends by ink, to half a pixel.
 */

const SCALE = 4;
const SIDE = 256;
const seen = new Map<string, [number, number]>();
let canvas: CanvasRenderingContext2D | null | undefined;

function context(): CanvasRenderingContext2D | null {
  if (canvas !== undefined) return canvas;
  const el = typeof document === 'undefined' || typeof ImageData === 'undefined' ? null : document.createElement('canvas');
  if (el) el.width = el.height = SIDE;
  canvas = el?.getContext('2d', { willReadFrequently: true }) ?? null;
  return canvas;
}

/** Space left of the glyph's ink and right of it. */
function sides(font: string, ch: string): [number, number] {
  const key = `${font} ${ch}`;
  const known = seen.get(key);
  const g = known ? null : context();
  if (!g) return known ?? [0, 0];
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, SIDE, SIDE);
  g.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  g.font = font;
  g.fillText(ch, 8, 48);
  const { data } = g.getImageData(0, 0, SIDE, SIDE);
  let from = SIDE;
  let to = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] <= 64) continue;
    const x = (i >> 2) % SIDE;
    from = Math.min(from, x);
    to = Math.max(to, x + 1);
  }
  const found: [number, number] = to ? [from / SCALE - 8, 8 + g.measureText(ch).width - to / SCALE] : [0, 0];
  seen.set(key, found);
  return found;
}

/** The side bearings of the word shown by `el`: `left` of its first glyph, `right` of its last (letter spacing included). */
export function bearing(el: Element): { left: number; right: number } {
  const host = el.firstElementChild ?? el;
  const text = el.textContent?.trim() ?? '';
  if (!text) return { left: 0, right: 0 };
  const style = getComputedStyle(host);
  const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const upper = style.textTransform === 'uppercase';
  const glyph = (ch: string) => (upper ? ch.toUpperCase() : ch);
  return {
    left: sides(font, glyph(text[0]))[0],
    right: sides(font, glyph(text[text.length - 1]))[1] + (parseFloat(style.letterSpacing) || 0),
  };
}

/** A ref for the last word of a row: the row ends on its ink, not on the last letter's advance. */
export function endOnInk(el: HTMLElement | null): void {
  if (el) el.style.marginRight = `${-bearing(el).right}px`;
}

/** A ref for a centred figure: its ink stands on the middle, not its advance (a 1 carries more air on its right). In em, so it holds at another size. Give the element a key of its text: a ref is read once. */
export function centreOnInk(el: HTMLElement | null): void {
  if (!el) return;
  const { left, right } = bearing(el);
  const size = parseFloat(getComputedStyle(el).fontSize) || 16;
  el.style.marginInline = `${-left / size}em ${-right / size}em`;
}
