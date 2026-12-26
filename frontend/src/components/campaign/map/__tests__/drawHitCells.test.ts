// Added for Mistwarden on 2026-12-20.
/** "Squares that are hit": the loops round the lit squares, their memo, and the layers that draw them (switch on) or leave them out (off). */
import { describe, it, expect, vi } from 'vitest';
import { areaPath, hitCells, type AreaFrame } from '../aoeGeometry';
import { cellCentre } from '@/utils/tokenCentre';
import { AREA_ELEMENT_STYLES, drawAreas } from '../layers/drawAreas';
import { drawAoEOverlay } from '../layers/drawOverlays';
import { areaHitLoops, boundaryLoops, darkLine, drawHitLoops, hitLoops, relLuminance, type Loop } from '../layers/drawHitCells';
import { createAreaFxCache } from '../layers/drawAreaFx';
import { areaShow, setAreaShow } from '../areaDisplay';
import { recordingContext, recordPaint } from '@/test/recordingCanvas';
import type { MapArea } from '@/types/areas';
import type { Viewport } from '../layers/types';

const frame = (over: Partial<AreaFrame> = {}): AreaFrame => ({
  width: 12, height: 12, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0,
  feetPerSquare: 5, coneRule: 'width-equals-distance', areaHit: 'touch', ...over,
});
const viewport: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: 12, mapHeight: 12 };
const area = (over: Partial<MapArea> = {}): MapArea => ({
  id: 'a', authorId: null, audience: 'ALL', shape: 'sphere', anchorX: 300, anchorY: 300, angle: 0, sizeFt: 20, widthFt: null,
  exact: true, element: 'fire', animated: false, label: 'Fireball', spellId: null,
  followTokenId: null, remainingRounds: null, effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null, blocksSight: false, blocksMovement: false, difficultTerrain: false,
  movementCost: null, damageWhen: 'enter', concentrationOf: null,
  kind: 'area', triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  createdAt: '2026-11-28T00:00:00.000Z', ...over,
}) as MapArea;
const signedArea = (l: Loop) => l.reduce((sum, [x, y], i) => { const [bx, by] = l[(i + 1) % l.length]; return sum + (x * by - bx * y) / 2; }, 0);
const SHOWN = { auras: true, zones: true, names: true, dots: true };
const base = { frame: frame(), showGmOnly: true, now: null, selectedId: null, highlighted: [], visible: null };

describe('boundaryLoops', () => {
  const sq = frame();
  it('is one loop of four corners round a block, a straight run counting once', () => {
    const loops = boundaryLoops([{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }], sq);
    expect(loops).toHaveLength(1);
    expect(loops[0]).toHaveLength(4);
    expect(Math.abs(signedArea(loops[0]))).toBe(4 * 2500);
  });

  it('turns a hole the other way, so a non-zero fill leaves it out', () => {
    const ring = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 1, y: 2 }, { x: 3, y: 2 }, { x: 1, y: 3 }, { x: 2, y: 3 }, { x: 3, y: 3 }];
    const loops = boundaryLoops(ring, sq);
    expect(loops).toHaveLength(2);
    expect(loops.map(signedArea).sort((a, b) => a - b).map(Math.sign)).toEqual([-1, 1]);
    expect(loops.reduce((sum, l) => sum + signedArea(l), 0)).toBe(8 * 2500);
  });

  it('is one loop of ten corners round two touching hexes', () => {
    const hex = frame({ gridType: 'hexPointy' });
    const loops = boundaryLoops([{ x: 3, y: 3 }, { x: 4, y: 3 }], hex);
    expect(loops).toHaveLength(1);
    expect(loops[0]).toHaveLength(10);
  });
});

describe('the lit squares of an area', () => {
  it('cover exactly the squares the rule counts: a Fireball on a crossing, 60 squares', () => {
    const f = frame();
    const a = area();
    const cells = hitCells(areaPath(a, f).outline, f, 'sphere', 'touch');
    expect(cells).toHaveLength(60);
    const loops = areaHitLoops(a, areaPath(a, f).outline, f);
    expect(loops.reduce((sum, l) => sum + signedArea(l), 0)).toBe(60 * 2500);
    expect(loops).toHaveLength(1);
  });

  it('follow the campaign: a slanted line lights more squares by `touch` than by its middle', () => {
    const line = area({ shape: 'line', sizeFt: 40, widthFt: 5, angle: (12 * Math.PI) / 180, anchorX: 100, anchorY: 300, label: null });
    const lit = (lineHit: AreaFrame['lineHit']) => {
      const f = frame({ lineHit });
      return areaHitLoops(line, areaPath(line, f).outline, f).reduce((sum, l) => sum + signedArea(l), 0) / 2500;
    };
    expect(lit('centre')).toBe(8);
    expect(lit('touch')).toBe(19);
    expect(lit('third')).toBeLessThan(19);
  });

  it('light an aura by the centre rule (13 squares for 10 ft), whatever the campaign says', () => {
    const f = frame();
    const aura = area({ followTokenId: 'tok', sizeFt: 10, anchorX: 275, anchorY: 275, exact: false, label: null });
    const own = areaHitLoops(aura, areaPath(aura, f).outline, f).reduce((sum, l) => sum + signedArea(l), 0) / 2500;
    expect(own).toBe(hitCells(areaPath(aura, f).outline, f, 'sphere', 'centre').length);
    const same = { ...aura, followTokenId: null };
    expect(areaHitLoops(same, areaPath(same, f).outline, f).reduce((sum, l) => sum + signedArea(l), 0) / 2500).toBeGreaterThan(own);
  });

  it('are worked out once per area and change, not per repaint', () => {
    const f = frame();
    const a = area();
    const first = areaHitLoops(a, areaPath(a, f).outline, f);
    expect(areaHitLoops(a, areaPath(a, f).outline, f)).toBe(first);
    expect(areaHitLoops(a, areaPath(a, f).outline, { ...f })).toBe(first);
    expect(areaHitLoops(a, areaPath(a, f).outline, frame({ lineHit: 'touch' }))).not.toBe(first);
  });

  it('are kept for the same shape, so an aim or a move target repainted does not work them out again', () => {
    const f = frame();
    const outline = areaPath(area(), f).outline;
    const first = hitLoops(outline, f, 'sphere', 'touch');
    expect(hitLoops({ ...outline }, { ...f }, 'sphere', 'touch')).toBe(first);
    expect(hitLoops(outline, f, 'sphere', 'centre')).not.toBe(first);
  });

  it('light a hex the map\'s edge cuts as far as the map goes, without counting it', () => {
    const f = frame({ gridType: 'hexPointy' });
    // A circle that touches the left edge: every other row ends there in half a hex.
    const outline = { kind: 'circle' as const, centre: { x: 150, y: 300 }, radius: 150 };
    const loops = hitLoops(outline, f, 'sphere', 'touch');
    const lit = (x: number, y: number) => loops.reduce((n, l) => n + l.filter(([ax, ay], i) => {
      const [bx, by] = l[(i + 1) % l.length];
      return (ay > y) !== (by > y) && x < ax + ((y - ay) / (by - ay)) * (bx - ax);
    }).length, 0) % 2 === 1;
    for (let y = 271; y <= 331; y += 6) expect(lit(3, y)).toBe(true);
    expect(Math.min(...loops.flat().map(([x]) => x))).toBe(0);
    expect(hitCells(outline, f, 'sphere', 'touch').every((c) => cellCentre(c, f).x > 0)).toBe(true);
  });

  it('are none on a map with no grid, and one loop per hex group on a hex map', () => {
    const a = area();
    expect(hitLoops(areaPath(a, frame({ gridSize: 0 })).outline, frame({ gridSize: 0 }), 'sphere', 'touch')).toEqual([]);
    const hex = frame({ gridType: 'hexFlat', width: 20, height: 20 });
    const h = area({ anchorX: 300, anchorY: 300 });
    const loops = areaHitLoops(h, areaPath(h, hex).outline, hex);
    expect(loops.length).toBeGreaterThan(0);
    expect(loops.every((l) => l.length >= 6)).toBe(true);
  });

  it('tint a line on hexes without an outline, which would read as a second one beside its own', () => {
    const outline = { kind: 'polygon' as const, points: [{ x: 0, y: 75 }, { x: 250, y: 75 }, { x: 250, y: 125 }, { x: 0, y: 125 }] };
    const strokes = (grid: AreaFrame['gridType'], shape: string) => {
      const { ctx, calls } = recordingContext(document.createElement('canvas'));
      const loops = hitLoops(outline, frame({ gridType: grid }), shape, 'centre');
      drawHitLoops(ctx, loops, 'rgb(250, 204, 21)', 1);
      return [calls.filter((c) => c.method === 'fill').length, calls.filter((c) => c.method === 'stroke').length];
    };
    expect(strokes('hexPointy', 'line')).toEqual([1, 0]);
    // A square grid's line and a hex grid's other shapes keep the one outline.
    expect(strokes('square', 'line')).toEqual([1, 2]);
    expect(strokes('hexPointy', 'cube')).toEqual([1, 2]);
  });
});

describe('the switch', () => {
  const lit = (calls: Array<{ method: string; args: unknown[] }>) => calls.filter((c) => c.method === 'fill' && c.args[0] === 'nonzero').length;
  const labels = (calls: Array<{ method: string; args: unknown[] }>) => calls.filter((c) => c.method === 'fillText').map((c) => c.args);
  const draw = (areas: MapArea[], show: typeof SHOWN & { hits: boolean }, showGmOnly = true, f = frame()) => {
    const { ctx, calls } = recordingContext(document.createElement('canvas'));
    drawAreas(ctx, { ...base, areas, frame: f, showGmOnly, cache: createAreaFxCache(), show }, viewport);
    return calls;
  };

  it('is off at first, kept per device', () => {
    localStorage.clear();
    expect(areaShow().hits).toBe(false);
    setAreaShow({ hits: true });
    expect(areaShow()).toEqual({ ...SHOWN, hits: true });
    localStorage.clear();
  });

  it('draws the squares only when on, and leaves the label where it was', () => {
    const off = draw([area()], { ...SHOWN, hits: false });
    const on = draw([area()], { ...SHOWN, hits: true });
    expect(lit(off)).toBe(0);
    expect(lit(on)).toBe(1);
    expect(labels(on)).toEqual(labels(off));
    expect(labels(on)).toHaveLength(1);
  });

  it('lights an aura, a zone and a monster\'s breath alike, and a trigger never', () => {
    const areas = [area({ id: 'z' }), area({ id: 'a', followTokenId: 'tok', sizeFt: 10 }), area({ id: 'b', shape: 'cone', sizeFt: 30, angle: 0.3 }), area({ id: 't', kind: 'trigger', shape: 'cube', sizeFt: 5 })];
    expect(lit(draw(areas, { ...SHOWN, hits: true }))).toBe(3);
  });

  it('lights nothing for an area this viewer is not shown', () => {
    const gmOnly = area({ audience: 'GM' });
    expect(lit(draw([gmOnly], { ...SHOWN, hits: true }, false))).toBe(0);
    expect(lit(draw([gmOnly], { ...SHOWN, hits: true }, true))).toBe(1);
    expect(lit(draw([area()], { ...SHOWN, zones: false, hits: true }))).toBe(0);
  });

  it('draws dark on a light map picture and light on a dark one', () => {
    const paint = (lightMap: boolean) => {
      const { ctx } = recordingContext(document.createElement('canvas'));
      const { fills, strokes } = recordPaint(ctx);
      drawAreas(ctx, { ...base, areas: [area()], cache: createAreaFxCache(), show: { ...SHOWN, hits: true }, lightMap }, viewport);
      return { fills: fills.map(String), strokes: strokes.map(String) };
    };
    const dark = paint(false);
    const light = paint(true);
    // Tint, casing and line: the palette's dark casing under a lightened line, or a white casing under a darkened one.
    expect(dark.strokes).toContain('rgba(20, 20, 19, 0.6)');
    expect(dark.fills.some((f) => f.endsWith(', 0.26)'))).toBe(true);
    expect(light.strokes).toContain('rgba(255, 255, 255, 0.55)');
    expect(light.strokes).not.toContain('rgba(20, 20, 19, 0.6)');
    expect(light.fills.some((f) => f.endsWith(', 0.3)'))).toBe(true);
  });

  it('still draws an area whose outline is just off the screen while its lit squares are on it', () => {
    const { ctx, calls } = recordingContext(document.createElement('canvas'));
    const edge = { minX: 420, minY: 0, maxX: 700, maxY: 700 };
    const drawn = (hits: boolean) => {
      calls.length = 0;
      drawAreas(ctx, { ...base, areas: [area()], cache: createAreaFxCache(), show: { ...SHOWN, hits }, visible: edge }, viewport);
      return lit(calls);
    };
    expect(drawn(false)).toBe(0);
    expect(drawn(true)).toBe(1);
  });

  it('a Flaming Sphere draws its sphere alone with the switch off, and its 3 x 3 squares lit with it on', () => {
    const sphere = area({ damageWhen: 'turnEnd', sizeFt: 5, anchorX: 325, anchorY: 325, exact: true, shape: 'sphere' });
    const corners = (calls: Array<{ method: string; args: unknown[] }>) => calls.filter((c) => c.method === 'lineTo').map((c) => String(c.args.slice(0, 2)));
    const off = draw([sphere], { ...SHOWN, hits: false });
    expect(lit(off)).toBe(0);
    // No 3 x 3 outline of its own: the far corner of squares 250 to 400 is not traced.
    expect(corners(off)).not.toContain('400,400');
    const on = draw([sphere], { ...SHOWN, hits: true });
    expect(lit(on)).toBe(1);
    expect(corners(on)).toContain('400,400');
  });

  it('lights the hexes of a hex map', () => {
    expect(lit(draw([area()], { ...SHOWN, hits: true }, true, frame({ gridType: 'hexPointy', width: 20, height: 20 })))).toBe(1);
  });

  it('lights the shape being aimed, by the campaign\'s rule', () => {
    const state = { config: { shape: 'sphere', sizeFt: 20 }, anchor: { point: { x: 300, y: 300 }, exact: true }, hoverMapPx: null, aimMapPx: null, hoverExact: true, feetPerSquare: 5, coneRule: 'width-equals-distance' } as unknown as Parameters<typeof drawAoEOverlay>[1];
    const aim = (hits: boolean) => {
      const { ctx, calls } = recordingContext(document.createElement('canvas'));
      drawAoEOverlay(ctx, { ...state, hits: hits ? { areaHit: 'touch' } : undefined }, { ...viewport, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 } as Viewport);
      return calls;
    };
    expect(lit(aim(false))).toBe(0);
    expect(lit(aim(true))).toBe(1);
  });
});

describe('the lit line holds on both grounds, for every damage colour', () => {
  const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const parchment = relLuminance([226, 220, 203]);
  const dark = relLuminance([38, 42, 34]);
  const strokeOf = (e: string) => (AREA_ELEMENT_STYLES as Record<string, { stroke: string }>)[e].stroke;
  for (const element of Object.keys(AREA_ELEMENT_STYLES)) {
    it(`${element}: at least 3 : 1 on parchment and on white`, () => {
      const l = relLuminance(darkLine(strokeOf(element)));
      expect(contrast(l, parchment)).toBeGreaterThanOrEqual(3);
      expect(contrast(l, 1)).toBeGreaterThanOrEqual(3);
    });
  }
  it('the dark map keeps the light line well above 3 : 1', () => {
    for (const element of Object.keys(AREA_ELEMENT_STYLES)) {
      const [r, g, b] = (strokeOf(element).match(/[\d.]+/g) ?? []).map(Number);
      expect(contrast(relLuminance([r, g, b].map((v) => v + (255 - v) * 0.7)), dark)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('the element\'s colour beside the lit outline', () => {
  const loops: Loop[] = [[[0, 0], [50, 0], [50, 50], [0, 50]]];
  const edge = { kind: 'polygon' as const, points: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }] };
  const clips = (light: boolean) => {
    const clip = vi.fn();
    const ctx = new Proxy({ clip } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : vi.fn()), set: (t, k, v) => ((t[k as string] = v), true) });
    drawHitLoops(ctx as unknown as CanvasRenderingContext2D, loops, 'rgba(250, 204, 21, 0.95)', 1, light, edge);
    return { clip, ctx };
  };

  it('is stroked again inside the shape on a light map, in its own colour and not on a dark one', () => {
    const { clip, ctx } = clips(true);
    expect(clip).toHaveBeenCalledOnce();
    expect(ctx.strokeStyle).toBe('rgb(250, 204, 21)');
    expect(clips(false).clip).not.toHaveBeenCalled();
  });
});
