/**
 * What the lighting works out from an outline is kept with that outline. After
 * any change the map is drawn as it is where nothing was kept: never by the
 * outline of before.
 */

import { afterEach, describe, it, expect, vi } from 'vitest';
import type { LightSource, WallSegment } from '@/types/walls';
import type { Token } from '@/types';
import { recordDrawing, type Call } from '@/test/recordingCanvas';
import { createVisionCache, type VisionState } from '../../vision';
import { drawDynamicLighting, sightBox } from '../drawLights';
import type { Viewport } from '../types';

const drawn = recordDrawing();
const SQUARE = 50;
const view = (squares = 20): Viewport => ({ zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: SQUARE, mapWidth: squares, mapHeight: squares });
const wall = (id: string, x1: number, y1: number, x2: number, y2: number, type: WallSegment['type'] = 'wall'): WallSegment => ({ id, x1, y1, x2, y2, type });
const light = (id: string, x: number, y: number, over: Partial<LightSource> = {}): LightSource => ({ id, x, y, brightRadius: 2, dimRadius: 5, color: '#aabbdd', enabled: true, ...over });
const viewer = (x: number, y: number, over: object = {}): Token => ({ id: 'a', position: { x, y }, size: { width: 1, height: 1 }, metadata: {}, conditions: [], ...over }) as unknown as Token;

interface Scene { tokens: Token[]; lights: LightSource[]; walls: WallSegment[]; squares?: number; darkness?: NonNullable<Parameters<typeof drawDynamicLighting>[1]['darkness']>; globalIllumination?: boolean }
const start: Scene = {
  tokens: [viewer(4, 4, { sightRadius: 3 })],
  lights: [light('l1', 300, 300), light('l2', 700, 600, { dimRadius: 7 })],
  walls: [wall('w1', 400, 100, 400, 450), wall('door', 400, 450, 400, 550, 'door-closed'), wall('w2', 400, 550, 400, 900)],
};
const lit = (scene: Scene) => scene.lights.filter((l) => l.enabled);
const look = (scene: Scene, cache: ReturnType<typeof createVisionCache>) =>
  cache.compute(scene.tokens, lit(scene), scene.walls, view(scene.squares), { globalIllumination: scene.globalIllumination ?? false });
/** The same outlines as other objects: nothing can have been kept with them. */
const anew = (vision: VisionState): VisionState => {
  const copy = (sources: VisionState['tokenSight']) => sources.map((s) => ({ ...s, poly: { points: s.poly.points.map((p) => ({ ...p })) } }));
  return { tokenSight: copy(vision.tokenSight), tokenVision: copy(vision.tokenVision), lightVision: copy(vision.lightVision) };
};

/** Every call on every canvas as the scene is drawn whole. */
function calls(scene: Scene, vision: VisionState): Call[][] {
  const holder = () => ({ current: null as HTMLCanvasElement | null });
  const holders = { lightingCanvas: holder(), coverageCanvas: holder(), lightCanvas: holder(), edgeCanvas: holder(), blurCanvas: holder(), wideCanvas: holder(), greyCanvas: holder(), compositeCache: { current: null } };
  const main = document.createElement('canvas');
  main.width = 400; main.height = 400;
  drawDynamicLighting(main.getContext('2d')!, {
    ...holders, ...vision, myTokens: scene.tokens, enabledLights: lit(scene), globalIllumination: scene.globalIllumination ?? false, darkness: scene.darkness, explored: null, ground: () => undefined,
  }, view(scene.squares));
  return [main, holders.lightingCanvas, holders.coverageCanvas, holders.lightCanvas, holders.edgeCanvas, holders.blurCanvas, holders.wideCanvas]
    .map((c) => ('current' in c ? c.current : c)).map((c) => (c ? drawn.take(c).map(({ method, args }) => ({ method, args: args.map((v) => (typeof v === 'number' || typeof v === 'string' ? v : typeof v)) })) : []));
}

const CHANGES: Record<string, (scene: Scene) => Scene> = {
  'the viewer takes a step': (s) => ({ ...s, tokens: [viewer(5, 4, { sightRadius: 3 })] }),
  'a door opens': (s) => ({ ...s, walls: s.walls.map((w) => (w.id === 'door' ? { ...w, type: 'door-open' } : w)) }),
  'a wall is moved': (s) => ({ ...s, walls: s.walls.map((w) => (w.id === 'w1' ? { ...w, x1: 350, x2: 350 } : w)) }),
  'a carried light moves with its token': (s) => ({ ...s, lights: s.lights.map((l) => (l.id === 'l1' ? { ...l, x: 350, y: 250 } : l)) }),
  'a light is switched off': (s) => ({ ...s, lights: s.lights.map((l) => (l.id === 'l1' ? { ...l, enabled: false } : l)) }),
  'a light reaches further': (s) => ({ ...s, lights: s.lights.map((l) => (l.id === 'l1' ? { ...l, dimRadius: 9 } : l)) }),
  'a light is bright further': (s) => ({ ...s, lights: s.lights.map((l) => (l.id === 'l1' ? { ...l, brightRadius: 4 } : l)) }),
  'a light takes another colour': (s) => ({ ...s, lights: s.lights.map((l) => (l.id === 'l1' ? { ...l, color: '#ff0000' } : l)) }),
  'magical darkness appears': (s) => ({ ...s, darkness: [{ kind: 'circle', centre: { x: 320, y: 320 }, radius: 100 }] }),
  'the whole map is lit': (s) => ({ ...s, globalIllumination: true }),
  'the viewer sees further in the dark': (s) => ({ ...s, tokens: [viewer(4, 4, { sightRadius: 6 })] }),
  'another map of another size': (s) => ({ ...s, squares: 30, walls: [wall('x', 200, 200, 600, 200)], lights: [light('l1', 300, 300)] }),
};

afterEach(() => vi.restoreAllMocks());

describe('the lighting after a change', () => {
  it.each(Object.entries(CHANGES))('%s: drawn as where nothing was kept', (_, change) => {
    const cache = createVisionCache();
    calls(start, look(start, cache));
    const next = change(start);
    const vision = look(next, cache);

    const kept = calls(next, vision);
    expect(kept.flat().filter((c) => c.method === 'lineTo').length).toBeGreaterThan(10);
    expect(kept).toEqual(calls(next, anew(vision)));
    // And back again, by what was kept of the start.
    const back = look(start, cache);
    expect(calls(start, back)).toEqual(calls(start, anew(back)));
  });

  // The server leaves a hidden light out of what a player is sent: an outline is known by the object it came as, so none of it stays.
  it('a light taken from what a player is sent leaves nothing behind', () => {
    const cache = createVisionCache();
    calls(start, look(start, cache));
    const without = { ...start, lights: start.lights.slice(1) };
    const never = calls(without, look(without, createVisionCache()));
    expect(calls(without, look(without, cache))).toEqual(never);
  });

  it('works out at a step the one outline that is new, and not those of the lights again', () => {
    const cache = createVisionCache();
    const first = look(start, cache);
    calls(start, first);
    const next = look(CHANGES['the viewer takes a step'](start), cache);
    expect(next.lightVision.map((s, i) => s.poly === first.lightVision[i].poly)).toEqual([true, true]);
    // A point read is a point worked on again: the kept outline of a light is not gone through point by point.
    let read = 0;
    const counted = next.lightVision.map((s) => s.poly.points.length);
    for (const s of next.lightVision) s.poly.points = new Proxy(s.poly.points, { get: (t, k, r) => { if (k === 'map') read += 1; return Reflect.get(t, k, r); } });
    calls(CHANGES['the viewer takes a step'](start), next);
    expect(counted.every((n) => n > 4)).toBe(true);
    expect(read).toBe(0);
  });
});

describe('the clip of the flames', () => {
  it('is traced once for all of them', () => {
    const made: Array<{ lineTo: ReturnType<typeof vi.fn> }> = [];
    class FakePath { lineTo = vi.fn(); moveTo = vi.fn(); closePath = vi.fn(); rect = vi.fn(); constructor() { made.push(this); } }
    vi.stubGlobal('Path2D', FakePath);
    const scene = { ...start, lights: Array.from({ length: 8 }, (_, i) => light(`f${i}`, 150 + i * 20, 200, { color: '#ffaa00' })) };
    const vision = look(scene, createVisionCache());
    const flames = document.createElement('div');
    const main = document.createElement('canvas');
    main.width = 400; main.height = 400;
    const holder = () => ({ current: null as HTMLCanvasElement | null });
    drawDynamicLighting(main.getContext('2d')!, {
      lightingCanvas: holder(), coverageCanvas: holder(), lightCanvas: holder(), edgeCanvas: holder(), blurCanvas: holder(), wideCanvas: holder(), greyCanvas: holder(), compositeCache: { current: null },
      ...vision, myTokens: scene.tokens, enabledLights: scene.lights, globalIllumination: false, explored: null, ground: () => undefined, flames,
    }, view());
    expect(flames.children).toHaveLength(1);
    // Eight flames, and the sight is traced twice at most: as their clip, and where the lighting fills it.
    const points = vision.tokenSight[0].poly.points.length;
    expect(made.filter((p) => p.lineTo.mock.calls.length === points - 1).length).toBeLessThanOrEqual(2);
    vi.unstubAllGlobals();
  });
});

describe('the box of what can be seen', () => {
  it('holds the line of sight, the own square and blindsight, which goes through walls', () => {
    const room = [wall('n', 130, 150, 370, 150), wall('s', 130, 350, 370, 350), wall('e', 350, 130, 350, 370), wall('w', 150, 130, 150, 370)];
    const box = (token: Token) => { const { tokenSight } = createVisionCache().compute([token], [], room, view()); return sightBox([token], tokenSight, view()); };
    // Squares count from the foot of the map: its middle is at 225, 225.
    const plain = box(viewer(4, 15));
    expect(plain).toMatchObject({ width: 1000, height: 1000 });
    for (const [side, at] of [['left', 150], ['top', 150], ['right', 350], ['bottom', 350]] as const) expect(plain[side]).toBeCloseTo(at, -1);
    // Six squares round its middle at 225.
    expect(box(viewer(4, 15, { blindsightRadius: 6 }))).toMatchObject({ left: -75, top: -75, right: 525, bottom: 525 });
    expect(sightBox([viewer(4, 15, { visionEnabled: false })], [], view())).toMatchObject({ left: 200, right: 250, top: 200, bottom: 250 });
  });
});
