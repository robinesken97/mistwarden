/**
 * Spell areas: one path (areaPath) for the preview, a placed area and what it
 * covers, every shape on squares, an offset grid and hexes; the centre rule
 * for tokens, between squares too; the affected list from the drawn tokens
 * alone; and the area layer drawing every element.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { aimAngle, areaPath, pointInArea, tokensInArea, type AreaFrame, type AreaSpec } from '../aoeGeometry';
import { areasAnimate, drawAreas, outlinesLeft, overlayTickMs } from '../layers/drawAreas';
import { FX_FULL, FX_STILL } from '../layers/areaFx';
import { areasChanged, createAreaFxCache } from '../layers/drawAreaFx';
import { isTokenVisibleTo } from '../tokenHitTest';
import { tokenFogCell } from '@/utils/tokenFog';
import { recordingContext } from '@/test/recordingCanvas';
import { AREA_ELEMENTS } from '@/constants/areaLimits';
import { cellCentre } from '@/utils/tokenCentre';
import type { MapArea } from '@/types/areas';
import type { Token } from '@/types';
import type { Viewport } from '../layers/types';

const frame = (over: Partial<AreaFrame> = {}): AreaFrame => ({
  width: 10, height: 10, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0,
  feetPerSquare: 5, coneRule: 'width-equals-distance', ...over,
});
const spec = (over: Partial<AreaSpec>): AreaSpec => ({
  shape: 'sphere', anchorX: 130, anchorY: 120, angle: 0, sizeFt: 10, widthFt: null, exact: false, ...over,
});
/** A token whose position is in grid squares, y counted from the bottom, as the store holds it. */
const token = (id: string, x: number, y: number, size = 1) =>
  ({ id, name: id, position: { x, y }, size: { width: size, height: size }, visible: true }) as unknown as Token;
const ids = (tokens: Token[]) => tokens.map((t) => t.id);

/** The faint filling under the edge of a plain template (drawAreaLooks.ts drawRim). */
const PLAIN_RIM = 'rgba(168, 162, 158, 0.05)';
const FIRE_RIM = 'rgba(249, 115, 22, 0.05)';

describe('areaPath', () => {
  it('puts a snapped circle on the centre of the square it was placed in', () => {
    const { outline, origin } = areaPath(spec({}), frame());
    expect(outline).toEqual({ kind: 'circle', centre: { x: 125, y: 125 }, radius: 100 });
    expect(origin).toEqual({ x: 125, y: 125 });
    expect(areaPath(spec({ shape: 'cylinder' }), frame()).outline).toEqual(outline);
  });

  it('puts a free circle on the point itself, and every area on a hex map', () => {
    expect(areaPath(spec({ exact: true }), frame()).outline).toMatchObject({ centre: { x: 130, y: 120 } });
    expect(areaPath(spec({}), frame({ gridType: 'hexPointy' })).outline).toMatchObject({ centre: { x: 130, y: 120 } });
  });

  it('covers the one square a trigger is clicked in, never a neighbour (p10)', () => {
    // A 5 ft cube clicked anywhere in the square from (100, 100) to (150, 150).
    const { outline } = areaPath(spec({ shape: 'cube', sizeFt: 5, anchorX: 112, anchorY: 141 }), frame());
    expect(pointInArea(outline, { x: 125, y: 125 })).toBe(true);
    for (const [x, y] of [[75, 125], [175, 125], [125, 75], [125, 175]]) expect(pointInArea(outline, { x, y })).toBe(false);
  });

  it('covers whole squares with a snapped cube', () => {
    const { outline } = areaPath(spec({ shape: 'cube' }), frame());
    expect(outline).toEqual({ kind: 'polygon', points: [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }, { x: 100, y: 200 }] });
  });

  it('starts a cone where its aim leaves the anchor square, as wide as it is long', () => {
    const { outline, origin } = areaPath(spec({ shape: 'cone', sizeFt: 15 }), frame());
    expect(origin).toEqual({ x: 150, y: 125 });
    expect(outline).toEqual({ kind: 'polygon', points: [{ x: 150, y: 125 }, { x: 300, y: 50 }, { x: 300, y: 200 }] });
    expect(areaPath(spec({ shape: 'cone', sizeFt: 15 }), frame({ coneRule: 'quarter-circle' })).outline)
      .toEqual({ kind: 'sector', centre: { x: 150, y: 125 }, radius: 150, from: -Math.PI / 4, to: Math.PI / 4 });
  });

  it('runs a line from the square edge it is aimed through, its width either side', () => {
    const { outline } = areaPath(spec({ shape: 'line', sizeFt: 30, widthFt: 5, angle: Math.PI / 2 }), frame());
    if (outline.kind !== 'polygon') throw new Error('a line is a polygon');
    const xs = outline.points.map((p) => Math.round(p.x));
    const ys = outline.points.map((p) => Math.round(p.y));
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([100, 150, 150, 450]);
  });

  it('lines up with the squares of a grid drawn with an offset', () => {
    expect(areaPath(spec({}), frame({ gridOffsetX: 20 })).outline).toMatchObject({ centre: { x: 145, y: 125 } });
  });

  it('aims from the pivot, so the preview and the placed area agree', () => {
    expect(aimAngle({ x: 130, y: 120 }, false, { x: 225, y: 125 }, frame())).toBe(0);
    expect(aimAngle({ x: 130, y: 120 }, true, { x: 130, y: 220 }, frame())).toBeCloseTo(Math.PI / 2);
  });
});

describe('tokensInArea: a token is in when its centre is', () => {
  const tokens = [token('in', 2, 7), token('out', 5, 7), token('between', 3.5, 7), token('large', 1, 6, 2)];

  it('in a circle, a token between squares and a large one by their centres', () => {
    expect(ids(tokensInArea(tokens, areaPath(spec({}), frame()).outline, frame(), 'footprint'))).toEqual(['in', 'between', 'large']);
  });

  it('in a cone and in a quarter circle, not beside them', () => {
    const cone = [token('ahead', 4, 7), token('above', 4, 9)];
    expect(ids(tokensInArea(cone, areaPath(spec({ shape: 'cone', sizeFt: 15 }), frame()).outline, frame(), 'footprint'))).toEqual(['ahead']);
    const sector = areaPath(spec({ shape: 'cone', sizeFt: 15 }), frame({ coneRule: 'quarter-circle' })).outline;
    expect(ids(tokensInArea(cone, sector, frame(), 'footprint'))).toEqual(['ahead']);
    expect(pointInArea(sector, { x: 150, y: 25 })).toBe(false);
  });

  it('in a line, not beside it', () => {
    const line = areaPath(spec({ shape: 'line', sizeFt: 30, widthFt: 5, angle: Math.PI / 2 }), frame()).outline;
    expect(ids(tokensInArea([token('on', 2, 4), token('beside', 3, 4)], line, frame(), 'footprint'))).toEqual(['on']);
  });

  it('on an offset grid and on hexes', () => {
    expect(ids(tokensInArea([token('in', 2, 7)], areaPath(spec({}), frame({ gridOffsetX: 20 })).outline, frame({ gridOffsetX: 20 }), 'footprint'))).toEqual(['in']);
    const hex = frame({ gridType: 'hexPointy' });
    const c = cellCentre({ x: 4, y: 4 }, hex);
    const hexes = [token('here', 4, 4), token('far', 9, 0)];
    expect(ids(tokensInArea(hexes, areaPath(spec({ anchorX: c.x, anchorY: c.y }), hex).outline, hex, 'footprint'))).toEqual(['here']);
  });

  it('names none the screen does not draw: a token under manual fog is left out', () => {
    const map = frame();
    const hidden = token('fogged', 3, 7);
    const shown = token('seen', 2, 7);
    // The viewer's revealed cells hold the seen token's cell alone.
    const revealed = new Set([tokenFogCell(shown as never, map)!]);
    const view = { isGM: false, revealedCells: revealed, isOwnToken: () => false, gmShowSpiritTokens: false, mapWidth: 10, mapHeight: 10, grid: map };
    const drawn = [hidden, shown].filter((t) => isTokenVisibleTo(t, view));
    const outline = areaPath(spec({}), map).outline;
    expect(ids(tokensInArea([hidden, shown], outline, map, 'footprint'))).toEqual(['fogged', 'seen']);
    expect(ids(tokensInArea(drawn, outline, map, 'footprint'))).toEqual(['seen']);
  });
});

describe('the area layer', () => {
  afterEach(() => vi.restoreAllMocks());
  const viewport: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: 10, mapHeight: 10 };
  const area = (element: string, over: Partial<MapArea> = {}): MapArea => ({
    id: element, authorId: null, audience: 'ALL', shape: 'cone', anchorX: 130, anchorY: 120, angle: 0.3, sizeFt: 15, widthFt: null,
    exact: false, element, animated: true, label: null, spellId: null,
    followTokenId: null, remainingRounds: null, effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null, blocksSight: false, blocksMovement: false, difficultTerrain: false,
  movementCost: null, damageWhen: 'enter', concentrationOf: null,
    kind: 'area', triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
    createdAt: '2026-11-28T00:00:00.000Z', ...over,
  });

  /**
   * Every canvas gets a recording context; the effect's own buffers read the
   * outline back as fully covered, so the effects are drawn. The overlay's
   * context records every call and each composite operation it was given.
   */
  function overlay() {
    // Fills of the overlay and of the buffers, the ground pass's among them.
    const fills: unknown[] = [];
    const blits: unknown[] = [];
    const buffers = new Map<unknown, string[]>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const { ctx } = recordingContext(this);
      const full = (w: number, h: number) => {
        // As a browser does: no pixels to read is an error.
        if (!(w > 0 && h > 0)) throw new RangeError('getImageData: empty or invalid size');
        return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) };
      };
      const read = (t: object, p: string | symbol) => {
        if (p === 'getImageData') return (_x: number, _y: number, w: number, h: number) => full(w, h);
        if (p === 'fill' || p === 'clearRect' || p === 'putImageData') buffers.set(this, [...(buffers.get(this) ?? []), p]);
        if (p === 'fill') return () => fills.push((t as { fillStyle: unknown }).fillStyle);
        if (p === 'drawImage') return (source: unknown) => blits.push(source);
        return Reflect.get(t, p);
      };
      return new Proxy(ctx, { get: read }) as never;
    });
    const { ctx, calls } = recordingContext(document.createElement('canvas'));
    const ops: unknown[] = [];
    const recorded = new Proxy(ctx, {
      get(target, prop) {
        if (prop === 'fill') return () => fills.push((target as unknown as { fillStyle: unknown }).fillStyle);
        const v = Reflect.get(target, prop);
        return typeof v === 'function' ? v.bind(target) : v;
      },
      set(target, prop, value) {
        if (prop === 'globalCompositeOperation') ops.push(value);
        return Reflect.set(target, prop, value);
      },
    }) as CanvasRenderingContext2D;
    return { ctx: recorded, calls, fills, ops, blits, buffers };
  }

  it('draws every element with its colour and label, moving or still, and only paints over the overlay', () => {
    const areas = AREA_ELEMENTS.map((e) => area(e));
    for (const now of [1234, null]) {
      const { ctx, calls, fills, ops, blits, buffers } = overlay();
      drawAreas(ctx, { areas, frame: frame(), showGmOnly: false, now, selectedId: 'fire', highlighted: [{ x: 1, y: 1, r: 5 }], visible: null, cache: createAreaFxCache() }, viewport);
      // `none` is the plain rim; every other element is drawn as its effect, its fill inside it.
      expect(fills).toContain(PLAIN_RIM);
      expect(calls.filter((c) => c.method === 'fillText')).toHaveLength(AREA_ELEMENTS.length);
      expect(blits.length).toBeGreaterThanOrEqual(AREA_ELEMENTS.length - 1);
      // Nothing that clears or replaces pixels: that would show what the fog hides.
      expect(calls.some((c) => c.method === 'clearRect' || c.method === 'putImageData')).toBe(false);
      // What lies on the overlay in the end is a buffer cleared once, before the first area is on it, and never again.
      const laid = calls.filter((c) => c.method === 'drawImage').map((c) => buffers.get(c.args[0]) ?? []);
      expect(laid.length).toBeGreaterThan(0);
      for (const drawn of laid) expect([drawn[0], drawn.lastIndexOf('clearRect'), drawn.includes('putImageData')]).toEqual(['clearRect', 0, false]);
      expect(ops.every((op) => op === 'source-over' || op === 'lighter')).toBe(true);
      vi.restoreAllMocks();
    }
  });

  it('draws the still picture each repaint from what it made once', () => {
    const { ctx, calls } = overlay();
    const cache = createAreaFxCache();
    const state = { areas: [area('fire', { animated: false })], frame: frame(), showGmOnly: false, now: 5000, selectedId: null, highlighted: [], visible: null, cache };
    drawAreas(ctx, state, viewport);
    const first = calls.filter((c) => c.method === 'drawImage').map((c) => c.args[0]);
    const { builds } = cache;
    drawAreas(ctx, state, viewport);
    expect(cache.builds).toBe(builds);
    const both = calls.filter((c) => c.method === 'drawImage').map((c) => c.args[0]);
    // One copied picture per repaint, the same picture both times.
    expect(first).toHaveLength(1);
    expect(both).toEqual([first[0], first[0]]);
  });

  it('keeps a bounded number of areas ready, and draws the rest plainly rather than remaking them each repaint', () => {
    const { ctx, fills } = overlay();
    const cache = createAreaFxCache();
    const many = Array.from({ length: 30 }, (_, i) => area('fire', { id: `a${i}`, shape: 'sphere', sizeFt: 5, anchorX: 25 + (i % 6) * 100, anchorY: 25 + Math.floor(i / 6) * 100 }));
    const state = { areas: many, frame: frame(), showGmOnly: false, now: 1234, selectedId: null, highlighted: [], visible: null, cache };
    drawAreas(ctx, state, viewport);
    const built = cache.builds;
    fills.length = 0;
    drawAreas(ctx, { ...state, now: 1300 }, viewport);
    expect(cache.builds).toBe(built);
    expect(cache.entries.size).toBeLessThanOrEqual(24);
    expect(fills.filter((f) => f === FIRE_RIM)).toHaveLength(30 - cache.entries.size);
  });

  it('lets go of the effects and their canvases when the list empties', () => {
    const { ctx } = overlay();
    const cache = createAreaFxCache();
    drawAreas(ctx, { areas: [area('fire')], frame: frame(), showGmOnly: false, now: 1234, selectedId: null, highlighted: [], visible: null, cache }, viewport);
    const [made] = [...cache.entries.values()];
    expect(made?.buf.width).toBeGreaterThan(0);
    areasChanged(cache, []);
    expect(cache.entries.size).toBe(0);
    expect(cache.seen.size).toBe(0);
    expect(made?.buf.width).toBe(0);
  });

  it('fades an instant cast\'s outline over 0.3 s once it is gone, and drops it at once without motion', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const { ctx } = overlay();
    const again = vi.fn();
    const state = { areas: [area('fire', { id: 'cast:e1', spellId: 'f' })], frame: frame(), showGmOnly: false, now: null, motion: true, selectedId: null, highlighted: [], visible: null, again, cache: createAreaFxCache(), spells: new Map([['f', { name: 'Fireball', instant: true }]]) };
    drawAreas(ctx, state, viewport);
    again.mockClear();
    drawAreas(ctx, { ...state, areas: [] }, viewport);
    expect(again).toHaveBeenCalled();
    clock.mockReturnValue(1290);
    drawAreas(ctx, { ...state, areas: [] }, viewport);
    expect(outlinesLeft(state.cache)).toBe(true);
    clock.mockReturnValue(1310);
    drawAreas(ctx, { ...state, areas: [] }, viewport);
    expect(outlinesLeft(state.cache)).toBe(false);
    drawAreas(ctx, { ...state, motion: false }, viewport);
    drawAreas(ctx, { ...state, areas: [], motion: false }, viewport);
    expect(outlinesLeft(state.cache)).toBe(false);
    vi.restoreAllMocks();
  });

  it('fades its name, its dots and its lit squares together with the outline', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const { ctx } = overlay();
    // What each stroke, dot and word was drawn at; the recording context keeps no stack of its own.
    const drawn: Array<[string, number]> = [];
    const stack: number[] = [];
    const real = Object.fromEntries((['save', 'restore', 'fillText', 'arc', 'stroke'] as const).map((n) => [n, ctx[n] as (...args: unknown[]) => void]));
    Object.assign(ctx, {
      globalAlpha: 1,
      save: () => { stack.push(ctx.globalAlpha); real.save(); },
      restore: () => { real.restore(); ctx.globalAlpha = stack.pop() ?? 1; },
      ...Object.fromEntries(['fillText', 'arc', 'stroke'].map((n) => [n, (...args: unknown[]) => { drawn.push([n, ctx.globalAlpha]); real[n](...args); }])),
    });
    const state = { areas: [area('fire', { id: 'cast:e1', spellId: 'f' })], frame: frame(), showGmOnly: false, now: null, motion: true, selectedId: null, highlighted: [], visible: null, show: { auras: true, zones: true, names: true, dots: true, hits: true }, dotTokens: [{ x: 200, y: 140, r: 20 }], cache: createAreaFxCache(), spells: new Map([['f', { name: 'Fireball', instant: true }]]) };
    drawAreas(ctx, state, viewport);
    drawAreas(ctx, { ...state, areas: [] }, viewport);
    drawn.length = 0;
    clock.mockReturnValue(1150);
    drawAreas(ctx, { ...state, areas: [] }, viewport);
    expect([...new Set(drawn.map(([n]) => n))].sort()).toEqual(['arc', 'fillText', 'stroke']);
    expect(drawn.filter(([, alpha]) => alpha !== 0.5)).toEqual([]);
    drawn.length = 0;
    clock.mockReturnValue(1300);
    drawAreas(ctx, { ...state, areas: [] }, viewport);
    expect(drawn).toEqual([]);
    vi.restoreAllMocks();
  });

  it('cuts a fading outline out of the fog by a clip, and clears the buffer before what is drawn after it', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const { ctx, buffers } = overlay();
    const punch = vi.fn(), clip = vi.fn();
    const dark = area('none', { id: 'dark', label: 'Darkness', exact: true });
    const state = {
      areas: [area('fire', { id: 'cast:e1', spellId: 'f' }), dark], frame: frame(), showGmOnly: false, now: null, motion: true, selectedId: null, highlighted: [], visible: null,
      tokenLayer: { width: 10, height: 10 } as HTMLCanvasElement, fog: { lies: (a: MapArea) => a.id === 'cast:e1', punch, clip },
      cache: createAreaFxCache(), spells: new Map([['f', { name: 'Fireball', instant: true }]]),
    };
    ctx.canvas.width = ctx.canvas.height = 100;
    drawAreas(ctx, state, viewport);
    drawAreas(ctx, { ...state, areas: [dark] }, viewport);
    const clears = () => [...buffers.values()].flat().filter((op) => op === 'clearRect').length;
    const before = clears();
    punch.mockClear();
    clip.mockClear();
    clock.mockReturnValue(1150);
    drawAreas(ctx, { ...state, areas: [dark] }, viewport);
    expect(clip).toHaveBeenCalled();
    expect(punch).not.toHaveBeenCalled();
    // At the start of the frame, for the fading outline, and again for the darkness.
    expect(clears() - before).toBe(3);
    vi.restoreAllMocks();
  });

  it('draws a plain template on a map without a grid size', () => {
    const { ctx, fills } = overlay();
    const state = { areas: [area('fire')], frame: frame({ gridSize: 0 }), showGmOnly: false, now: 1234, selectedId: null, highlighted: [], visible: null, cache: createAreaFxCache() };
    expect(() => drawAreas(ctx, state, viewport)).not.toThrow();
    expect(fills).toContain(FIRE_RIM);
  });

  it('draws `none` and an element it does not know as a plain template', () => {
    const { ctx, fills } = overlay();
    const cache = createAreaFxCache();
    drawAreas(ctx, { areas: [area('none'), area('banana')], frame: frame(), showGmOnly: false, now: 1234, selectedId: null, highlighted: [], visible: null, cache }, viewport);
    // The two templates, then their label plates (drop, surface; a plain template's has no dot).
    const plate = [expect.any(String), expect.any(String)];
    expect(fills).toEqual([PLAIN_RIM, PLAIN_RIM, ...plate, ...plate]);
    expect(cache.entries.size).toBe(0);
    expect(areasAnimate([area('banana')], frame(), false, null)).toBe(false);
  });

  it('draws an area for the DM alone for the DM only', () => {
    const { ctx, calls } = recordingContext(document.createElement('canvas'));
    const state = { areas: [area('fire', { audience: 'GM', label: 'Trap' })], frame: frame(), now: null, selectedId: null, highlighted: [], visible: null, cache: createAreaFxCache() };
    drawAreas(ctx, { ...state, showGmOnly: false }, viewport);
    expect(calls.some((c) => c.method === 'fillText')).toBe(false);
    drawAreas(ctx, { ...state, showGmOnly: true }, viewport);
    expect(calls.find((c) => c.method === 'fillText')?.args[0]).toBe('Trap');
  });

  it('draws a trigger as a dashed square with its name, "DM only" for the DM while hidden, and no token dots (p10)', () => {
    const glyph = area('none', { id: 't', kind: 'trigger', shape: 'cube', anchorX: 125, anchorY: 125, sizeFt: 5, label: 'Glyph of Warding', hiddenFromPlayers: true });
    const base = { areas: [glyph], frame: frame(), now: null, selectedId: null, highlighted: [], visible: null, cache: createAreaFxCache(), dotTokens: [{ x: 125, y: 125, r: 25 }] };
    const draw = (showGmOnly: boolean, over: Partial<MapArea> = {}) => {
      const { ctx, calls } = recordingContext(document.createElement('canvas'));
      drawAreas(ctx, { ...base, areas: [{ ...glyph, ...over }], showGmOnly }, viewport);
      return { labels: calls.filter((c) => c.method === 'fillText').map((c) => c.args[0]), dashed: calls.some((c) => c.method === 'setLineDash' && (c.args[0] as number[]).length > 0), dots: calls.filter((c) => c.method === 'arc').length };
    };
    expect(draw(true)).toEqual({ labels: ['Glyph of Warding, DM only'], dashed: true, dots: 0 });
    // Shown to the players once it fired and stayed: the name alone.
    expect(draw(false, { hiddenFromPlayers: false }).labels).toEqual(['Glyph of Warding']);
    // The DM's preview as a player: a hidden one is not there.
    expect(draw(false)).toEqual({ labels: [], dashed: false, dots: 0 });
  });

  it('draws only what this device shows: auras, zones, names, and a dot per area on each token in it (p04)', () => {
    const shown = { auras: true, zones: true, names: true, dots: true, hits: false };
    const zone = area('none', { id: 'z', shape: 'sphere', anchorX: 100, anchorY: 100, sizeFt: 10, label: 'Fog Cloud' });
    const aura = area('none', { id: 'a', shape: 'sphere', anchorX: 100, anchorY: 100, sizeFt: 10, label: 'Aura', followTokenId: 'tok' });
    const base = { areas: [zone, aura], frame: frame(), showGmOnly: false, now: null, selectedId: null, highlighted: [], visible: null, cache: createAreaFxCache() };
    // Their own: the cloud hides the others from a player, dots and all.
    const inside = { x: 100, y: 100, r: 25, mine: true };
    const outside = { x: 400, y: 400, r: 25 };
    const draw = (show: typeof shown) => {
      const { ctx, calls } = recordingContext(document.createElement('canvas'));
      drawAreas(ctx, { ...base, show, dotTokens: [inside, outside] }, viewport);
      return { labels: calls.filter((c) => c.method === 'fillText').map((c) => c.args[0]), dots: calls.filter((c) => c.method === 'arc' && c.args[2] === 6.25).length };
    };
    // Two labels; the token inside gets a dot for each area (half its radius across, 6.25), the one outside none.
    expect(draw(shown)).toEqual({ labels: ['Fog Cloud', 'Aura'], dots: 2 });
    expect(draw({ ...shown, auras: false })).toEqual({ labels: ['Fog Cloud'], dots: 1 });
    expect(draw({ ...shown, zones: false, names: false })).toEqual({ labels: [], dots: 1 });
    expect(draw({ ...shown, dots: false }).dots).toBe(0);
    // With the plates the dots wait, to stand over the template being aimed.
    const { ctx, calls } = recordingContext(document.createElement('canvas'));
    const plates: Array<() => void> = [];
    drawAreas(ctx, { ...base, show: shown, dotTokens: [inside], plates }, viewport);
    const dots = () => calls.filter((c) => c.method === 'arc' && c.args[2] === 6.25).length;
    expect(dots()).toBe(0);
    plates.forEach((plate) => plate());
    expect(dots()).toBe(2);
  });

  it('ticks slowly for areas only when the budget made them still, and not at all for areas that do not move', () => {
    // Device switch off, reduced motion, not animated or off screen: areasMoving is false.
    for (const level of [FX_FULL, FX_STILL]) expect(overlayTickMs(false, level, false, 2)).toBeNull();
    expect(overlayTickMs(false, FX_STILL, true, 2)).toBe(100);
    expect(overlayTickMs(true, FX_FULL, false, 2)).toBe(33);
    expect(overlayTickMs(true, FX_FULL, false, 9)).toBe(100);
    expect(overlayTickMs(true, FX_STILL, false, 2)).toBe(500);
    expect(overlayTickMs(true, FX_STILL, true, 2)).toBe(100);
  });

  it('asks for the timer only while a moving area is on the screen', () => {
    const screen = { minX: 0, minY: 0, maxX: 500, maxY: 500 };
    expect(areasAnimate([area('fire')], frame(), false, screen)).toBe(true);
    expect(areasAnimate([area('none')], frame(), false, screen)).toBe(false);
    expect(areasAnimate([area('fire', { animated: false })], frame(), false, screen)).toBe(false);
    expect(areasAnimate([area('fire')], frame(), false, { minX: 2000, minY: 2000, maxX: 2500, maxY: 2500 })).toBe(false);
    expect(areasAnimate([area('fire', { audience: 'GM' })], frame(), false, screen)).toBe(false);
  });
});
