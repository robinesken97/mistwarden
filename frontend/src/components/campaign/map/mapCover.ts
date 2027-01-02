import { wholeMapFit } from '@/hooks/useMapControls';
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

/** The part of `open` a map is fitted in while a card lies at its upper right, `inset` from the right edge: beside the card, or under it where the map comes out clearly larger there (an upright tablet). */
export function openBeside(open: ReturnType<typeof openRect>, inset: number, card: { width: number; height: number }, air: number, map: { width: number; height: number; gridSize: number }): ReturnType<typeof openRect> {
  const beside = { ...open, width: open.width - inset - card.width - air };
  const under = { ...open, y: open.y + card.height + 2 * air, width: open.width - inset, height: open.height - card.height - 2 * air };
  const fit = (area: typeof open) => (area.width >= MIN_OPEN && area.height >= MIN_OPEN ? wholeMapFit(area, map) : 0);
  const [one, other] = [fit(beside), fit(under)];
  return one === 0 && other === 0 ? open : other > one * 1.3 ? under : beside;
}
