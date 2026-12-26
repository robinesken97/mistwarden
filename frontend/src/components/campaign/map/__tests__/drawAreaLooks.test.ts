import { describe, it, expect, vi } from 'vitest';
import { createAreaFxCache } from '../layers/drawAreaFx';
import { areaLook, areasAnimate, areasInView, drawAreas, onGround, plateSides } from '../layers/drawAreas';
import { recordingContext } from '@/test/recordingCanvas';
import { hidesSight, inset, lookOf, LOOK_RGB } from '../layers/drawAreaLooks';
import { areaPlateY, drawAoEOverlay, plateOnEdge, sectorPlate } from '../layers/drawOverlays';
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

const viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: 20, mapHeight: 20 };

describe('what hides sight, over the tokens', () => {
  /** What is cut out of the ground buffer around each token, left edge first, and the tokens with a state dot. */
  const draw = (showGmOnly: boolean) => {
    const rects: number[] = [];
    const g = new Proxy({} as Record<string | symbol, unknown>, {
      get: (t, p) => (p === 'canvas' ? (t.canvas ??= { width: 0, height: 0 }) : p === 'rect' ? (x: number) => rects.push(x)
        : p === 'createRadialGradient' || p === 'createLinearGradient' ? () => ({ addColorStop() {} }) : (t[p] ?? (() => {}))),
      set: (t, p, v) => { t[p] = v; return true; },
    });
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(g as never);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 10;
    const { ctx, calls } = recordingContext(canvas);
    const token = (x: number, mine = false) => ({ x, y: 100, r: 25, mine });
    drawAreas(ctx, {
      areas: [area({ label: 'Darkness', element: 'none', exact: true })], frame, showGmOnly, now: null, selectedId: null, highlighted: [{ x: 60, y: 100, r: 25 }], visible: null,
      cache: createAreaFxCache(), show: { auras: true, zones: true, names: false, dots: true, hits: false },
      tokenLayer: { width: 10, height: 10 } as HTMLCanvasElement, dotTokens: [token(150, true), token(60), token(400)],
    }, viewport);
    spy.mockRestore();
    return { rects, arcs: calls.filter((c) => c.method === 'arc').map((c) => [c.args[0], c.args[2]]) };
  };

  it('covers the tokens of others for a player, with their dots and rings, and leaves their own on top', () => {
    const { rects, arcs } = draw(false);
    // The first pass cuts all of the token layer; the darkness itself only around the viewer's own, at its own width beside another.
    expect(rects).toEqual([125]);
    expect(arcs).toEqual([[172.5, 6.25]]);
  });

  it('covers nothing for the DM, who sees through it', () => {
    const { rects, arcs } = draw(true);
    expect(rects).toEqual([]);
    expect(arcs).toEqual([[172.5, 6.25], [82.5, 6.25], [60, 25]]);
  });
});

describe('name plates', () => {
  it('hands the template\'s plate to the caller, to be drawn over the placed areas', () => {
    const { ctx, calls } = recordingContext(document.createElement('canvas'));
    const plates: Array<() => void> = [];
    drawAoEOverlay(ctx, {
      config: { shape: 'sphere', sizeFt: 20 }, anchor: null, hoverMapPx: { x: 500, y: 500 }, aimMapPx: null, hoverExact: true, feetPerSquare: 5, coneRule: 'width-equals-distance', plates,
    }, viewport);
    const texts = () => calls.filter((c) => c.method === 'fillText').map((c) => c.args[0]);
    expect(texts()).toEqual([]);
    plates.forEach((plate) => plate());
    expect(texts()).toEqual(['20 ft']);
  });

  it('rings the creatures the aim would hit, names them and says which they are', () => {
    const { ctx, calls } = recordingContext(document.createElement('canvas'));
    const ringed = drawAoEOverlay(ctx, {
      config: { shape: 'sphere', sizeFt: 20 }, anchor: null, hoverMapPx: { x: 500, y: 500 }, aimMapPx: null, hoverExact: true, feetPerSquare: 5, coneRule: 'width-equals-distance',
      targets: [{ id: 'in', x: 500, y: 500, r: 25 }, { id: 'out', x: 1500, y: 500, r: 25 }],
    }, viewport);
    expect(ringed).toEqual(['in']);
    // The dark ring, then the white one inside it: 6 px of white, 116.5 px across on a token of 50 at 2 px a unit.
    expect(calls.filter((c) => c.method === 'arc' && (c.args[2] as number) > 25 && (c.args[2] as number) < 40).map((c) => c.args[2])).toEqual([29, 30.25]);
  });

  it('gives the aim\'s side to the area just placed, not to one that has its own', () => {
    const cache = createAreaFxCache();
    const { ctx } = recordingContext(document.createElement('canvas'));
    const draw = (...areas: MapArea[]) => drawAreas(ctx, {
      areas, frame, showGmOnly: true, now: null, selectedId: null, highlighted: [], visible: null, cache, holdPlates: true,
      dotTokens: [{ x: 900, y: 900, r: 25 }], show: { auras: true, zones: true, names: true, dots: false, hits: false },
    }, viewport);
    const old = area({ id: 'old', anchorX: 500, anchorY: 500 });
    draw(old);
    expect(plateSides(cache).get('old')).toBe('top');
    plateSides(cache).set('aim', 'bottom');
    draw(old);
    expect(plateSides(cache).get('aim')).toBe('bottom');
    draw(old, area({ id: 'new', anchorX: 700, anchorY: 500 }));
    expect([...plateSides(cache)]).toEqual([['old', 'top'], ['new', 'bottom']]);
  });
});

describe('areasInView', () => {
  it('is true only for an area this viewer is shown, on the screen', () => {
    const box = { minX: 0, minY: 0, maxX: 300, maxY: 300 };
    expect(areasInView([area()], frame, false, box)).toBe(true);
    expect(areasInView([area({ audience: 'GM' })], frame, false, box)).toBe(false);
    expect(areasInView([area({ anchorX: 900 })], frame, false, box)).toBe(false);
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
    // While it glides, a token is cut out where it is drawn, not where it goes.
    rects.length = 0;
    onGround(main as never, createAreaFxCache(), {
      tokenLayer: { width: 10, height: 10 } as HTMLCanvasElement, dotTokens: [{ ...token(100, true), drawn: { x: 160, y: 0 } }], sees: () => false,
    }, 1, () => {});
    expect(rects).toEqual([110]);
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

describe('a player\'s fog over one area and not the next', () => {
  const areas = [area({ id: 'theirs', label: 'Moonbeam' }), area({ id: 'mine', label: 'Web' })];
  const draw = () => {
    const { ctx, calls } = recordingContext(document.createElement('canvas'));
    const order: string[] = [];
    drawAreas(ctx, {
      areas, frame, showGmOnly: false, now: null, selectedId: null, highlighted: [], visible: null, cache: createAreaFxCache(),
      fog: { lies: (a) => a.id === 'theirs', punch: (g) => { order.push(g === ctx ? 'punch map' : 'punch buffer'); }, clip: (g) => { order.push(g === ctx ? 'clip map' : 'clip buffer'); g.clip(); } },
      tokenLayer: document.createElement('canvas'),
    }, viewport);
    return { order, calls };
  };

  /** One order over both contexts: what is drawn into the buffer, punched out of it, and laid from it onto the map. */
  const layers = (list: ReturnType<typeof area>[], lies: (a: MapArea) => boolean) => {
    const { ctx } = recordingContext(document.createElement('canvas'));
    const buffer = recordingContext(document.createElement('canvas'));
    const made = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(buffer.ctx as never);
    const order: string[] = [];
    const note = (what: string) => { if (order[order.length - 1] !== what) order.push(what); };
    Object.assign(buffer.ctx, { fill: () => note('draw'), clearRect: () => note('clear') });
    Object.assign(ctx, { drawImage: () => note('lay') });
    drawAreas(ctx, {
      areas: list, frame, showGmOnly: false, now: null, selectedId: null, highlighted: [], visible: null, cache: createAreaFxCache(),
      fog: { lies, punch: (g) => note(g === ctx ? 'punch map' : 'punch buffer'), clip: (g) => g.clip() },
      tokenLayer: document.createElement('canvas'),
    }, viewport);
    made.mockRestore();
    return order;
  };

  it('punches the fog out of the ground of its areas alone, before that is laid on the map', () => {
    // The buffer is cleared when it is made, and again after each run.
    expect(layers(areas, (a) => a.id === 'theirs')).toEqual(['clear', 'draw', 'punch buffer', 'lay', 'clear', 'draw', 'lay']);
  });

  it('keeps the oldest first where their areas and others lie between each other', () => {
    const mixed = [area({ id: 'a' }), area({ id: 'mine' }), area({ id: 'b' })];
    expect(layers(mixed, (a) => a.id !== 'mine')).toEqual(
      ['clear', 'draw', 'punch buffer', 'lay', 'clear', 'draw', 'lay', 'clear', 'draw', 'punch buffer', 'lay'],
    );
    // Apart from each other their order shows nowhere: one run of each kind, however they take turns.
    const apart = [area({ id: 'a' }), area({ id: 'mine', anchorX: 500 }), area({ id: 'b', anchorX: 900 })];
    expect(layers(apart, (a) => a.id !== 'mine')).toEqual(['clear', 'draw', 'punch buffer', 'lay', 'clear', 'draw', 'lay']);
    // One over an own area between stays above it, though an older run of its kind lies elsewhere.
    const over = [area({ id: 'a', anchorX: 900 }), area({ id: 'mine' }), area({ id: 'b' })];
    expect(layers(over, (a) => a.id !== 'mine')).toEqual(
      ['clear', 'draw', 'punch buffer', 'lay', 'clear', 'draw', 'lay', 'clear', 'draw', 'punch buffer', 'lay'],
    );
    // Neighbours of one kind share a run.
    expect(layers([area({ id: 'a' }), area({ id: 'b' })], () => true)).toEqual(['clear', 'draw', 'punch buffer', 'lay']);
  });

  it('takes areas a square apart or less for near ones, though their boxes do not meet', () => {
    // Circles of radius 100 px: `mine` ends at 430, `b` starts at 460, 30 px apart on a 50 px grid.
    const near = [area({ id: 'a', anchorX: 900, exact: true }), area({ id: 'mine', anchorX: 330, exact: true }), area({ id: 'b', anchorX: 560, exact: true })];
    expect(layers(near, (a) => a.id !== 'mine')).toEqual(
      ['clear', 'draw', 'punch buffer', 'lay', 'clear', 'draw', 'lay', 'clear', 'draw', 'punch buffer', 'lay'],
    );
  });

  it('looks at every area of a run, not only its first', () => {
    // `y` joins the run of `x` far away; `over` lies on `y` alone and must not slip under it into the run of `a`.
    const run = [area({ id: 'a', anchorX: 900 }), area({ id: 'x', anchorX: 1500 }), area({ id: 'y' }), area({ id: 'over', anchorX: 200 })];
    expect(layers(run, (a) => a.id === 'a' || a.id === 'over')).toEqual(
      ['clear', 'draw', 'punch buffer', 'lay', 'clear', 'draw', 'lay', 'clear', 'draw', 'punch buffer', 'lay'],
    );
  });

  it('counts the punch in what a moving frame costs, so the budget sees it', () => {
    const buffer = recordingContext(document.createElement('canvas'));
    const made = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(buffer.ctx as never);
    let clock = 0;
    const time = vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const cache = createAreaFxCache();
    const spent = vi.spyOn(cache.budget, 'record');
    const { ctx } = recordingContext(document.createElement('canvas'));
    const state = {
      areas, frame, showGmOnly: false, now: 1000, selectedId: null, highlighted: [], visible: null, cache,
      fog: { lies: () => true, punch: () => { clock += 5; }, clip: (g: CanvasRenderingContext2D) => g.clip() },
      tokenLayer: document.createElement('canvas'),
    };
    // The first frame builds the effects and is not counted.
    drawAreas(ctx, state, viewport);
    drawAreas(ctx, state, viewport);
    made.mockRestore();
    time.mockRestore();
    expect(spent).toHaveBeenLastCalledWith(5);
  });

  it('clips a trigger of theirs near its square and name only', () => {
    const near: unknown[] = [];
    drawAreas(recordingContext(document.createElement('canvas')).ctx, {
      areas: [area({ kind: 'trigger', shape: 'cube', anchorX: 500, anchorY: 500, sizeFt: 5, label: 'Glyph' })],
      frame, showGmOnly: true, now: null, selectedId: null, highlighted: [], visible: null, cache: createAreaFxCache(),
      fog: { lies: () => true, punch: () => undefined, clip: (_g, box) => { near.push(box); } },
    }, viewport);
    expect(near).toHaveLength(1);
    const box = near[0] as { minX: number; minY: number; maxX: number; maxY: number };
    expect(box.minX).toBeLessThan(500);
    expect(box.maxX).toBeGreaterThan(500);
    expect(box.maxX - box.minX).toBeLessThan(300);
    expect(box.maxY - box.minY).toBeLessThan(200);
  });

  it('clips each of their draws where there is no buffer, and no clip outlives its draw', () => {
    const { order, calls } = draw();
    // The ground with its wisps, and the name plate.
    expect(order).toEqual(['clip map', 'clip map']);
    let depth = 0;
    const depths: number[] = [];
    for (const c of calls) {
      if (c.method === 'save') depth++;
      if (c.method === 'restore') depth--;
      if (c.method === 'clip') depths.push(depth);
    }
    expect(depth).toBe(0);
    expect(Math.min(...depths)).toBeGreaterThan(0);
  });
});

describe('the calm middle of a shape with corners', () => {
  it('moves every side the same distance inwards, whichever way the corners run', () => {
    const line = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 50 }, { x: 0, y: 50 }];
    const moved = [{ x: 10, y: 10 }, { x: 290, y: 10 }, { x: 290, y: 40 }, { x: 10, y: 40 }];
    expect(inset(line, 10)).toEqual(moved);
    expect(inset([...line].reverse(), 10)).toEqual([...moved].reverse());
  });
});

describe('a 90-degree cone\'s plate', () => {
  it('stands on the higher of its two straight sides, halfway out from the caster', () => {
    const at = sectorPlate({ kind: 'sector', centre: { x: 100, y: 100 }, radius: 200, from: 0, to: Math.PI / 2 });
    expect(at.x).toBeCloseTo(200);
    expect(at.y).toBeCloseTo(100);
  });
});
