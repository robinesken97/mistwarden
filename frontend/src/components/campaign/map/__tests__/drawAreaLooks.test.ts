import { describe, it, expect, vi } from 'vitest';
import { createAreaFxCache } from '../layers/drawAreaFx';
import { areaLook, areasAnimate, drawAreas, onGround } from '../layers/drawAreas';
import { recordingContext } from '@/test/recordingCanvas';
import { hidesSight, lookOf, LOOK_RGB } from '../layers/drawAreaLooks';
import { areaPlateY, plateOnEdge } from '../layers/drawOverlays';
import type { MapArea } from '@/types/areas';
import type { AreaFrame } from '../aoeGeometry';

const area = (over: Partial<MapArea> = {}) => ({
  id: 'a', audience: 'ALL', shape: 'sphere', sizeFt: 10, anchorX: 100, anchorY: 100, angle: 0, widthFt: null, exact: false,
  spellId: null, label: null, element: 'fire', animated: true, ...over,
}) as unknown as MapArea;
const frame = { gridSize: 50, width: 20, height: 20, feetPerSquare: 5, coneRule: 'width-equals-distance' } as unknown as AreaFrame;

describe('spell area looks', () => {
  it('gives the ten spells their own look, by the spell or the label, and every other area its element\'s colour', () => {
    expect(lookOf(' Web ')).toBe('web');
    expect(lookOf('Fireball')).toBeNull();
    expect(areaLook(area({ label: 'Moonbeam' }))).toEqual({ look: 'moonbeam', rgb: LOOK_RGB.moonbeam });
    const spells = new Map([['s1', { name: 'Fog Cloud', instant: false }]]);
    expect(areaLook(area({ spellId: 's1', label: 'the mist' }), spells).look).toBe('fogCloud');
    expect(areaLook(area({ label: 'Fireball' })).rgb).toBe('249 115 22');
    expect(areaLook(area({ element: 'none' })).rgb).toBe('168 162 158');
  });

  it('hides sight under darkness, fog and whatever is heavily obscured, under nothing else', () => {
    expect(hidesSight(area(), 'darkness')).toBe(true);
    expect(hidesSight(area(), 'fogCloud')).toBe(true);
    expect(hidesSight(area({ effect: 'heavilyObscured' } as Partial<MapArea>), null)).toBe(true);
    expect(hidesSight(area(), 'web')).toBe(false);
  });

  it('keeps no timer for an instant spell\'s outline, which only bursts once', () => {
    const spells = new Map([['s1', { name: 'Fireball', instant: true }]]);
    expect(areasAnimate([area()], frame, false, null)).toBe(true);
    expect(areasAnimate([area({ spellId: 's1' })], frame, false, null, spells)).toBe(false);
  });

  it('keeps a name plate on the side it is on until that side is taken', () => {
    const plate = { x: 0, y: 0, w: 100, h: 20 };
    expect(areaPlateY(100, 300, plate, [], 1000, 'bottom')).toBe(300);
    expect(areaPlateY(100, 300, plate, [{ x: 0, y: 290, w: 50, h: 50 }], 1000, 'bottom')).toBe(100);
    expect(areaPlateY(100, 300, plate, [], 1000, 'top')).toBe(100);
    expect(areaPlateY(100, 300, plate, [{ x: 0, y: 90, w: 50, h: 50 }], 1000, 'top')).toBe(300);
  });

  it('puts a wall\'s plate on its edge when it lies across the map, where it starts when it stands or slants', () => {
    expect(plateOnEdge('line', { minX: 0, minY: 0, maxX: 200, maxY: 50 })).toBe(true);
    expect(plateOnEdge('line', { minX: 0, minY: 0, maxX: 50, maxY: 200 })).toBe(false);
    expect(plateOnEdge('cone', { minX: 0, minY: 0, maxX: 200, maxY: 50 })).toBe(false);
    expect(plateOnEdge('sphere', { minX: 0, minY: 0, maxX: 50, maxY: 50 })).toBe(true);
  });
});

describe('onGround', () => {
  it('cuts out of a player lit map only their own, the seen and the carried tokens', () => {
    const rects: number[] = [];
    const g = new Proxy({} as Record<string | symbol, unknown>, {
      get: (t, p) => (p === 'canvas' ? (t.canvas ??= { width: 0, height: 0 }) : p === 'rect' ? (x: number) => rects.push(x) : p === 'getTransform' ? () => ({}) : (t[p] ?? (() => {}))),
      set: (t, p, v) => { t[p] = v; return true; },
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(g as never);
    const token = (x: number, mine = false) => ({ x, y: 0, r: 25, mine });
    const main = { canvas: { width: 10, height: 10 }, getTransform: () => ({}), save() {}, restore() {}, setTransform() {}, drawImage() {} };
    onGround(main as never, createAreaFxCache(), {
      tokenLayer: { width: 10, height: 10 } as HTMLCanvasElement,
      dotTokens: [token(100, true), token(200), token(300)], carried: token(400, true), sees: (x) => x === 200,
    }, 1, () => {});
    // Each cut rect starts two radii left of its token: the unseen one at 300 is not among them.
    expect(rects).toEqual([50, 150, 350]);
    vi.restoreAllMocks();
  });
});

describe('the burst of an instant spell', () => {
  const burst = (motion: boolean) => {
    const again = vi.fn();
    const { ctx } = recordingContext(document.createElement('canvas'));
    drawAreas(ctx, {
      areas: [area({ spellId: 'fb', createdAt: new Date().toISOString() })], frame, showGmOnly: true, now: null, motion,
      selectedId: null, highlighted: [], visible: null, cache: createAreaFxCache(), spells: new Map([['fb', { name: 'Fireball', instant: true }]]), again,
    }, { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: 20, mapHeight: 20 });
    return again.mock.calls.length > 0;
  };

  it('plays though nothing else on the map moves, and not where motion is off', () => {
    expect(burst(true)).toBe(true);
    expect(burst(false)).toBe(false);
  });
});
