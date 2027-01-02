/**
 * The pixels of a canvas that is dropped, or given a size again, stay in
 * memory in Safari until it collects them. What is drawn over and over keeps
 * its canvas, and one that is replaced gives its pixels back.
 */

import { describe, it, expect } from 'vitest';
import type { LightSource } from '@/types/walls';
import type { Token } from '@/types';
import { recordDrawing } from '@/test/recordingCanvas';
import { createVisionCache } from '../../vision';
import { drawDynamicLighting } from '../drawLights';
import { placeFlames } from '../fireGlow';
import type { Viewport } from '../types';

const drawn = recordDrawing();
const lamp: LightSource = { id: 'l1', x: 200, y: 200, brightRadius: 1, dimRadius: 2, color: '#ffaa00', enabled: true };

describe('a flame painted again', () => {
  it('keeps its canvas and size, cleared first, and its clip does not stay', () => {
    const layer = document.createElement('div');
    placeFlames(layer, [{ light: lamp }], 50, (ctx) => ctx.clip(), [1]);
    const flame = layer.firstElementChild as HTMLCanvasElement;
    drawn.take(flame);
    let sized = 0;
    const width = flame.width;
    Object.defineProperty(flame, 'width', { configurable: true, get: () => width, set: () => { sized += 1; } });

    placeFlames(layer, [{ light: lamp }], 50, (ctx) => ctx.clip(), [2]);

    expect(layer.firstElementChild).toBe(flame);
    expect(sized).toBe(0);
    const methods = drawn.take(flame).map((c) => c.method);
    expect(methods.slice(0, 2)).toEqual(['save', 'clearRect']);
    expect(methods).toContain('fill');
    expect(methods[methods.length - 1]).toBe('restore');

    // A light of another reach takes another size.
    placeFlames(layer, [{ light: { ...lamp, dimRadius: 1 } }], 50, () => {}, [2]);
    expect(sized).toBe(1);
  });
});

describe("the lighting's canvases", () => {
  it('give their pixels back where a map of another size takes new ones', () => {
    const holder = () => ({ current: null as HTMLCanvasElement | null });
    const holders = { lightingCanvas: holder(), coverageCanvas: holder(), lightCanvas: holder(), edgeCanvas: holder(), blurCanvas: holder(), wideCanvas: holder(), greyCanvas: holder(), compositeCache: { current: null } };
    const viewer = { id: 'a', position: { x: 2, y: 2 }, size: { width: 1, height: 1 }, metadata: {}, conditions: [] } as unknown as Token;
    const main = document.createElement('canvas');
    main.width = 400; main.height = 400;
    const draw = (squares: number) => {
      const view: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: squares, mapHeight: squares };
      drawDynamicLighting(main.getContext('2d')!, {
        ...holders, ...createVisionCache().compute([viewer], [lamp], [], view, { globalIllumination: false }), myTokens: [viewer], enabledLights: [lamp], globalIllumination: false, explored: null, ground: () => undefined,
      }, view);
    };
    draw(8);
    const before = [holders.lightingCanvas, holders.coverageCanvas, holders.lightCanvas].map((h) => h.current!);
    expect(before.every((c) => c.width > 0)).toBe(true);

    draw(12);

    const after = [holders.lightingCanvas, holders.coverageCanvas, holders.lightCanvas].map((h) => h.current!);
    after.forEach((c, i) => expect(c).not.toBe(before[i]));
    expect(before.every((c) => c.width === 0 && c.height === 0)).toBe(true);
    expect(after.every((c) => c.width > 0)).toBe(true);
  });
});
