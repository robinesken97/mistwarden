// Added for Mistwarden on 2027-01-01.
// ============================================
// Where a token placed from a list goes (Creatures, Templates, New token,
// Add to map): the middle of what the screen shows of the map, on the nearest
// square no other token stands on. MapCanvas registers the point
// (tableChromeStore `mapCentre`); without one it is the map's own middle.
// ============================================

import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { CampaignMap, Position } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { cellCentre, cellOnMap, isHexGrid, nearestHexOnMap, tokenCentre } from '@/utils/tokenCentre';
import { mapPxToGridPoint } from './coords';
import { gridFrame, type MapGrid } from './layers/types';
import { AIM_RING_REACH, furnitureScale, hpBarHeight, NAME_PLATE_HEIGHT, OVER_TOKEN_GAP, UNDER_TOKEN_GAP } from './namePlates';

interface Box { position: Position; size?: { width: number; height: number } | null }
interface Size { width: number; height: number }

const overlaps = (at: Position, size: Size, t: Box): boolean => {
  const its = t.size ?? { width: 1, height: 1 };
  return at.x < t.position.x + its.width && t.position.x < at.x + size.width
    && at.y < t.position.y + its.height && t.position.y < at.y + size.height;
};

/**
 * The square nearest `centre` (map pixels; null: the map's middle) where a token of `size` lies on the map and over no
 * other. With no square free, the one at `centre`.
 */
export function freeSpot(map: MapGrid, tokens: readonly Box[], size: Size, centre: { x: number; y: number } | null): Position {
  const frame = gridFrame(map);
  const hex = isHexGrid(frame);
  const point = centre ? mapPxToGridPoint(centre, frame) : { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
  // The token's middle on the point, its corner on a whole square. Without a screen's point: the middle square itself.
  const corner = (at: number, side: number) => (centre && !hex ? Math.round(at - side / 2) : Math.round(at));
  const onMap = (p: Position) => (hex ? cellOnMap(p, frame) : p.x >= 0 && p.y >= 0 && p.x + size.width <= map.width && p.y + size.height <= map.height);
  const within = (at: number, room: number) => Math.max(0, Math.min(Math.floor(room), at));
  const wanted = { x: corner(point.x, size.width), y: corner(point.y, size.height) };
  const start = hex
    ? nearestHexOnMap(wanted, frame)
    : { x: within(wanted.x, map.width - size.width), y: within(wanted.y, map.height - size.height) };
  const from = cellCentre(start, frame);
  const away = (p: Position) => {
    const c = cellCentre(p, frame);
    return Math.hypot(c.x - from.x, c.y - from.y);
  };
  for (let r = 0; r <= Math.max(map.width, map.height); r++) {
    const ring: Position[] = [];
    for (let dx = -r; dx <= r; dx++) {
      // The ring's left and right columns whole, of the columns between only the ends.
      for (let dy = -r; dy <= r; dy += Math.abs(dx) === r ? 1 : Math.max(1, 2 * r)) ring.push({ x: start.x + dx, y: start.y + dy });
    }
    const free = ring.filter((p) => onMap(p) && !tokens.some((t) => overlaps(p, size, t)));
    if (free.length > 0) return free.reduce((best, p) => (away(p) < away(best) ? p : best));
  }
  return start;
}

/** `freeSpot` on `map` as this page shows it now. */
export function spotOnScreen(map: Pick<CampaignMap, 'id'> & MapGrid, size: Size): Position {
  const { tokens, tokensMapId } = useGameStore.getState();
  return freeSpot(map, tokensMapId === map.id ? Object.values(tokens) : [], size, useTableChrome.getState().mapCentre?.() ?? null);
}

/** MapCanvas: the middle of the uncovered part of the map, in map pixels, for `spotOnScreen`; and where tokens stand on screen, for the tour's card. */
export function useMapCentre(
  openArea: { x: number; y: number; width: number; height: number },
  view: RefObject<{ zoom: number; pan: { x: number; y: number } }>,
  map: MapGrid | null | undefined,
) {
  const area = useRef(openArea);
  area.current = openArea;
  const grid = useRef(map);
  grid.current = map;
  useLayoutEffect(() => {
    const mapCentre = () => {
      const { x, y, width, height } = area.current;
      if (width <= 0 || height <= 0) return null;
      const { zoom, pan } = view.current;
      return { x: (x + width / 2 - pan.x) / zoom, y: (y + height / 2 - pan.y) / zoom };
    };
    const tokenBoxes = (names: readonly string[]) => {
      const frame = grid.current && gridFrame(grid.current);
      const { zoom, pan } = view.current;
      return !frame ? [] : Object.values(useGameStore.getState().tokens).filter((t) => names.includes(t.name)).map((t) => {
        const c = tokenCentre(t, frame), width = (t.size?.width ?? 1) * frame.gridSize * zoom, height = (t.size?.height ?? 1) * frame.gridSize * zoom;
        // With the hit points over it and the name under it (drawTokens.ts).
        const scale = furnitureScale(frame.gridSize * zoom), over = AIM_RING_REACH + (OVER_TOKEN_GAP + hpBarHeight(true)) * scale, under = AIM_RING_REACH + (UNDER_TOKEN_GAP + NAME_PLATE_HEIGHT) * scale;
        return { x: c.x * zoom + pan.x - width / 2, y: c.y * zoom + pan.y - height / 2 - over, width, height: over + height + under };
      });
    };
    useTableChrome.setState({ mapCentre, tokenBoxes });
    return () => useTableChrome.setState({ mapCentre: null, tokenBoxes: null });
  }, [view]);
}
