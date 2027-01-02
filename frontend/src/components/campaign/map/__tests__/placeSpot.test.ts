/**
 * Where a token placed from a list goes: the middle of what the screen shows
 * of the map, on the nearest square nothing stands on. It went to the middle
 * of the whole map, out of sight while zoomed in, and several onto one square.
 */

import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import type { Token } from '@/types';
import { AIM_RING_REACH, hpBarHeight, NAME_PLATE_HEIGHT, OVER_TOKEN_GAP, UNDER_TOKEN_GAP } from '../namePlates';
import { freeSpot, spotOnScreen, useMapCentre } from '../placeSpot';

const map = { width: 20, height: 10, gridSize: 50 };
const one = { width: 1, height: 1 };
const at = (x: number, y: number, size = one) => ({ position: { x, y }, size });

describe('freeSpot', () => {
  it('is the square under the point, counted from the bottom row', () => {
    // Column 3, third row from the top.
    expect(freeSpot(map, [], one, { x: 175, y: 125 })).toEqual({ x: 3, y: 7 });
  });

  it('is the middle of the map without a screen', () => {
    expect(freeSpot(map, [], one, null)).toEqual({ x: 10, y: 5 });
  });

  it('is beside what stands there, and then beside both', () => {
    const first = freeSpot(map, [at(3, 7)], one, { x: 175, y: 125 });
    expect(Math.hypot(first.x - 3, first.y - 7)).toBe(1);
    const second = freeSpot(map, [at(3, 7), at(first.x, first.y)], one, { x: 175, y: 125 });
    expect(Math.hypot(second.x - 3, second.y - 7)).toBe(1);
    expect(second).not.toEqual(first);
  });

  it('keeps a large token whole on the map and off every other', () => {
    const size = { width: 3, height: 3 };
    expect(freeSpot(map, [], size, { x: 5, y: 5 })).toEqual({ x: 0, y: 7 });
    const spot = freeSpot(map, [at(5, 5)], size, { x: 275, y: 225 });
    expect(spot.x > 5 || spot.x + 3 <= 5 || spot.y > 5 || spot.y + 3 <= 5).toBe(true);
  });

  it('is on the map where the screen shows ground beyond it', () => {
    expect(freeSpot(map, [], one, { x: -400, y: 9000 })).toEqual({ x: 0, y: 0 });
  });

  it('is the wanted square on a full map', () => {
    expect(freeSpot({ width: 2, height: 1, gridSize: 50 }, [at(0, 0), at(1, 0)], one, { x: 75, y: 25 })).toEqual({ x: 1, y: 0 });
  });

  it('is a free hex on a hex map', () => {
    const hexes = { width: 10, height: 10, gridSize: 50, gridType: 'hexPointy' };
    const wanted = freeSpot(hexes, [], one, { x: 250, y: 250 });
    const next = freeSpot(hexes, [at(wanted.x, wanted.y)], one, { x: 250, y: 250 });
    expect(next).not.toEqual(wanted);
    expect(Math.max(Math.abs(next.x - wanted.x), Math.abs(next.y - wanted.y))).toBe(1);
  });
});

describe('spotOnScreen', () => {
  const token = (id: string, x: number, y: number) => ({ id, name: id, position: { x, y }, size: one }) as unknown as Token;
  beforeEach(() => {
    useTableChrome.setState({ mapCentre: null });
    useGameStore.getState().setTokens([], 'map-a');
  });

  it('follows the pan and the zoom, in the part of the map nothing covers', () => {
    const view = { current: { zoom: 2, pan: { x: -1000, y: 0 } } };
    const { unmount } = renderHook(() => useMapCentre({ x: 100, y: 0, width: 220, height: 60 }, view, map));
    // The middle, 210 and 30 on screen: 605 and 15 on the map.
    expect(spotOnScreen({ ...map, id: 'map-a' }, one)).toEqual({ x: 12, y: 9 });
    view.current = { zoom: 1, pan: { x: 0, y: 0 } };
    expect(spotOnScreen({ ...map, id: 'map-a' }, one)).toEqual({ x: 4, y: 9 });
    unmount();
    expect(spotOnScreen({ ...map, id: 'map-a' }, one)).toEqual({ x: 10, y: 5 });
  });

  it('says where named tokens stand on the screen, and nothing without a map', () => {
    useGameStore.getState().setTokens([token('a', 3, 7), token('b', 4, 7)], 'map-a');
    const view = { current: { zoom: 2, pan: { x: -100, y: 10 } } };
    const area = { x: 0, y: 0, width: 800, height: 600 };
    const { rerender, unmount } = renderHook(({ on }) => useMapCentre(area, view, on), { initialProps: { on: map as typeof map | null } });
    // Column 3, third row from the top, at twice the size and 100 to the left, with the hit points over it and the name under it.
    const over = AIM_RING_REACH + OVER_TOKEN_GAP + hpBarHeight(true), under = AIM_RING_REACH + UNDER_TOKEN_GAP + NAME_PLATE_HEIGHT;
    expect(useTableChrome.getState().tokenBoxes?.(['a'])).toEqual([{ x: 200, y: 210 - over, width: 100, height: over + 100 + under }]);
    rerender({ on: null });
    expect(useTableChrome.getState().tokenBoxes?.(['a'])).toEqual([]);
    unmount();
    expect(useTableChrome.getState().tokenBoxes).toBeNull();
  });

  it('keeps clear of this map’s tokens, not another’s', () => {
    useGameStore.getState().setTokens([token('a', 10, 5)], 'map-a');
    expect(spotOnScreen({ ...map, id: 'map-a' }, one)).not.toEqual({ x: 10, y: 5 });
    expect(spotOnScreen({ ...map, id: 'map-b' }, one)).toEqual({ x: 10, y: 5 });
  });
});
