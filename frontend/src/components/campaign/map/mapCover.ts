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

type Rect = ReturnType<typeof openRect>;

/** The box round some points. */
export function boundsOf(points: readonly { x: number; y: number }[]): Rect {
  const [x, y] = [Math.min(...points.map((p) => p.x)), Math.min(...points.map((p) => p.y))];
  return { x, y, width: Math.max(...points.map((p) => p.x)) - x, height: Math.max(...points.map((p) => p.y)) - y };
}

/**
 * The view that shows a part of the map (map pixels) in `free`, the map going on under what lies beside it: as large as
 * the part with the names round it allows, at most filling `open`, never smaller than the whole map in `free`.
 */
export function partFit(free: Rect, open: Rect, map: { width: number; height: number; gridSize: number }, part: Rect): { zoom: number; pan: { x: number; y: number } } {
  const size = { width: map.width * map.gridSize, height: map.height * map.gridSize };
  // Room for the marker at both ends: the names move aside at an edge (namePlates.ts).
  const [side, over] = [Math.min(40, free.width * 0.15), Math.min(48, free.height * 0.15)];
  const room = { x: free.x + side, y: free.y + over, width: free.width - 2 * side, height: free.height - 2 * over };
  const zoom = Math.max(wholeMapFit(free, map), Math.min(room.width / Math.max(1, part.width), room.height / Math.max(1, part.height), Math.max(open.width / size.width, open.height / size.height)));
  const along = (axis: 'x' | 'y', length: 'width' | 'height') => {
    const all = size[length] * zoom;
    if (all <= free[length]) return free[axis] + (free[length] - all) / 2;
    const covering = (area: Rect, pan: number) => Math.min(area[axis], Math.max(area[axis] + area[length] - all, pan));
    const centred = covering(free, room[axis] + (room[length] - part[length] * zoom) / 2 - part[axis] * zoom);
    const filling = all >= open[length] ? covering(open, centred) : centred;
    const from = filling + part[axis] * zoom;
    // Under the card too, as far as the part keeps its room.
    return from >= room[axis] - 1 && from + part[length] * zoom <= room[axis] + room[length] + 1 ? filling : centred;
  };
  return { zoom, pan: { x: along('x', 'width'), y: along('y', 'height') } };
}

/** The part of `open` a map is fitted in while a card lies at its upper right, `inset` from the right edge: beside the card, or under it where the map comes out clearly larger there (an upright tablet). */
export function openBeside(open: ReturnType<typeof openRect>, inset: number, card: { width: number; height: number }, air: number, map: { width: number; height: number; gridSize: number }): ReturnType<typeof openRect> {
  const beside = { ...open, width: open.width - inset - card.width - air };
  const under = { ...open, y: open.y + card.height + 2 * air, width: open.width - inset, height: open.height - card.height - 2 * air };
  const fit = (area: typeof open) => (area.width >= MIN_OPEN && area.height >= MIN_OPEN ? wholeMapFit(area, map) : 0);
  const [one, other] = [fit(beside), fit(under)];
  return one === 0 && other === 0 ? open : other > one * 1.3 ? under : beside;
}
