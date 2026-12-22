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
