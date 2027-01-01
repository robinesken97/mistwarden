import type { MapCover } from '@/stores/tableChromeStore';

/** Less than two touch targets left between two opposite sides is no room to fit or follow in. */
const MIN_OPEN = 88;

/** The part of the canvas nothing lies over. A direction the cover leaves next to nothing of (a phone's full-height dock panel) keeps the whole canvas. */
export function openRect(canvas: { width: number; height: number }, cover: MapCover): { x: number; y: number; width: number; height: number } {
  const along = (size: number, before: number, after: number): [number, number] =>
    size - before - after >= MIN_OPEN ? [before, size - before - after] : [0, size];
  const [x, width] = along(canvas.width, cover.left, cover.right);
  const [y, height] = along(canvas.height, cover.top, cover.bottom);
  return { x, y, width, height };
}

interface Area { x: number; y: number; width: number; height: number }

/** A card nearer than this to an edge lies on it; farther in, a ring at the edge runs round it. */
const ON_EDGE = 24;
/** Left between the ring and a card. */
const CARD_GAP = 8;

/** An open part without the cards that lie on its edges: for each, the strip that leaves the most is cut away. */
export function clearOf(open: Area, cards: readonly Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>[]): Area {
  let [left, top, right, bottom] = [open.x, open.y, open.x + open.width, open.y + open.height];
  for (const card of cards) {
    const apart = card.right <= card.left || card.bottom <= card.top || card.right <= left || card.left >= right || card.bottom <= top || card.top >= bottom;
    const inside = Math.min(card.left - left, card.top - top, right - card.right, bottom - card.bottom) > ON_EDGE;
    if (apart || inside) continue;
    const kept = ([
      [left, top, card.left - CARD_GAP, bottom], [card.right + CARD_GAP, top, right, bottom],
      [left, top, right, card.top - CARD_GAP], [left, card.bottom + CARD_GAP, right, bottom],
    ] as const).filter(([l, t, r, b]) => r - l >= MIN_OPEN && b - t >= MIN_OPEN).sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]));
    // A card over nearly all of it leaves nothing to go round.
    if (kept.length > 0) [left, top, right, bottom] = kept[0];
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
