/**
 * The pixels of a canvas that is dropped, or given a size again, stay in
 * memory in Safari until it collects them. What is drawn over and over keeps
 * its canvas, and one that is replaced gives its pixels back.
 */

import { afterEach, describe, it, expect, vi } from 'vitest';
import type { LightSource } from '@/types/walls';
import type { Token } from '@/types';
import { recordDrawing } from '@/test/recordingCanvas';
import { createVisionCache } from '../../vision';
import { drawDynamicLighting } from '../drawLights';
import { burnAt, moveFlames, placeFlames } from '../fireGlow';
import type { Viewport } from '../types';

const drawn = recordDrawing();
const lamp: LightSource = { id: 'l1', x: 200, y: 200, brightRadius: 1, dimRadius: 2, color: '#ffaa00', enabled: true };

/** Every canvas made from here on. */
function watchMade(): HTMLCanvasElement[] {
  const made: HTMLCanvasElement[] = [];
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((name: string) => { const el = create(name); if (name === 'canvas') made.push(el as HTMLCanvasElement); return el; }) as never);
  return made;
}
const view = (zoom: number, x = 0, y = 0) => ({ current: { zoom, pan: { x, y } } });
const torches = (n: number) => Array.from({ length: n }, (_, i) => ({ light: { ...lamp, id: `l${i}`, x: 100 + i * 300 } }));
const layerIn = () => document.body.appendChild(document.createElement('div'));
const shown = (canvas: HTMLCanvasElement) => drawn.take(canvas).filter((c) => c.method === 'drawImage').map((c) => (c.args as number[]).slice(1).map((v) => Math.round(v)));
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('the flames of a scene', () => {
  // Each was a canvas in the page, and so a layer of its own on the graphics card: some 870 MB for 76 of them in Safari.
  it('share one canvas in the page, over the whole view, however many they are', () => {
    const layer = layerIn();
    const made = watchMade();
    moveFlames(layer, view(1), { width: 800, height: 600 });
    placeFlames(layer, torches(76), 50);

    expect(layer.querySelectorAll('canvas')).toHaveLength(1);
    const one = layer.firstElementChild as HTMLCanvasElement;
    expect([one.width, one.height]).toEqual([400, 300]);
    expect([one.style.width, one.style.height]).toEqual(['800px', '600px']);
    // Their own pictures stay off the page, each at most 256 a side.
    const pictures = made.filter((c) => c !== one);
    expect(pictures).toHaveLength(76);
    expect(pictures.every((c) => !c.isConnected && c.width <= 256 && c.height <= 256)).toBe(true);

    placeFlames(layer, []);
    expect(layer.children).toHaveLength(0);
    expect(made.every((c) => c.width === 0)).toBe(true);
  });

  it('are drawn where the view shows them, and no others, in the frame the view moves', () => {
    const layer = layerIn();
    const at = view(1);
    moveFlames(layer, at, { width: 800, height: 600 });
    placeFlames(layer, torches(10), 50);
    const one = layer.firstElementChild as HTMLCanvasElement;
    // At 100, 400 and 700, and the one at 1000 is 100 wide: out of sight.
    expect(shown(one)).toHaveLength(3);

    at.current = { zoom: 1, pan: { x: -1890, y: 0 } };
    moveFlames(layer, at, { width: 800, height: 600 });
    const now = shown(one);
    expect(now).toHaveLength(3);
    now.forEach(([x, , w], i) => expect(Math.abs(x + w / 2 - (10 + i * 300))).toBeLessThanOrEqual(1));

    // The same view again draws nothing anew: the next frame does.
    moveFlames(layer, at, { width: 800, height: 600 });
    expect(shown(one)).toHaveLength(0);
  });

  // Measured in Safari: eight new canvases at a step of a token, 446 MB a minute it had not collected.
  it('take the canvases of those that go: a walk past lights makes none', () => {
    const layer = layerIn();
    const made = watchMade();
    moveFlames(layer, view(1), { width: 800, height: 600 });
    const lights = torches(12).map((f, i) => ({ light: { ...f.light, x: 100 + i * 50, dimRadius: 2 + (i % 3) } }));
    placeFlames(layer, lights.slice(0, 4), 50);
    expect(made).toHaveLength(5);
    const sized = made.map((c) => [c.width, c.height]);
    for (let step = 1; step <= 8; step++) placeFlames(layer, lights.slice(step, step + 4), 50, () => {}, [step]);
    expect(made).toHaveLength(5);
    expect(sized.every(([w, h]) => w > 0 && h > 0)).toBe(true);
    // One goes and stays away: kept for the next, and given back with the rest.
    placeFlames(layer, lights.slice(8, 11), 50);
    placeFlames(layer, lights.slice(8, 12), 50);
    expect(made).toHaveLength(5);
    placeFlames(layer, []);
    expect(made.every((c) => c.width === 0)).toBe(true);
  });

  it('give a canvas its size in one go', () => {
    const layer = layerIn();
    const made = watchMade();
    moveFlames(layer, view(1), { width: 800, height: 600 });
    const held: number[] = [];
    const width = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width')!;
    const height = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'height')!;
    for (const [name, was] of [['width', width], ['height', height]] as const) {
      vi.spyOn(HTMLCanvasElement.prototype, name, 'set').mockImplementation(function (this: HTMLCanvasElement, v: number) {
        was.set!.call(this, v);
        if (made.indexOf(this) === 0) held.push(this.width * this.height);
      });
    }
    placeFlames(layer, torches(1), 50);
    // Every size that holds pixels is the one it is meant to have.
    expect(new Set(held.filter((n) => n > 0))).toEqual(new Set([200 * 200]));
  });

  it('burn from frame to frame, and stop with the layer', () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => frames.push(run));
    const layer = layerIn();
    moveFlames(layer, view(1), { width: 800, height: 600 });
    placeFlames(layer, torches(1), 50);
    placeFlames(layer, torches(1), 50);
    expect(frames).toHaveLength(1);
    const one = layer.firstElementChild as HTMLCanvasElement;
    drawn.take(one);
    frames[0](500);
    expect(shown(one)).toHaveLength(1);
    expect(frames).toHaveLength(2);

    // Every second frame while the view rests.
    frames[1](516);
    expect(shown(one)).toHaveLength(0);
    frames[2](533);
    expect(shown(one)).toHaveLength(1);

    layer.remove();
    frames[3](550);
    expect(frames).toHaveLength(4);
    expect(one.width).toBe(0);
  });

  it('are as bright and as large through a turn as they were', () => {
    const at = (turn: number) => { const into = { opacity: 0, scale: 0 }; burnAt(turn, into); return into; };
    expect(at(0)).toEqual({ opacity: 0.72, scale: 1 });
    expect(at(0.47).opacity).toBeCloseTo(0.55);
    expect(at(0.58)).toEqual({ opacity: 1, scale: 1.025 });
    expect(at(0.525).opacity).toBeCloseTo(0.775);
    expect(at(1).opacity).toBeCloseTo(0.72);
  });

  it('are drawn from a still copy once the browser has made it, which is let go when they are painted again', async () => {
    const copies: Array<{ close: ReturnType<typeof vi.fn> }> = [];
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { const copy = { close: vi.fn() }; copies.push(copy); return copy; }));
    const layer = layerIn();
    const at = view(1);
    moveFlames(layer, at, { width: 800, height: 600 });
    placeFlames(layer, torches(1), 50, () => {}, [1]);
    const one = layer.firstElementChild as HTMLCanvasElement;
    const sources = () => drawn.take(one).filter((c) => c.method === 'drawImage').map((c) => c.args[0]);
    expect(sources()[0]).toBeInstanceOf(HTMLCanvasElement);
    await Promise.resolve();
    at.current = { zoom: 1, pan: { x: 5, y: 0 } };
    moveFlames(layer, at, { width: 800, height: 600 });
    expect(sources()).toEqual([copies[0]]);

    // Painted again twice before the browser answers: the first answer is out of date.
    placeFlames(layer, torches(1), 50, () => {}, [2]);
    expect(copies[0].close).toHaveBeenCalledTimes(1);
    placeFlames(layer, torches(1), 50, () => {}, [3]);
    await Promise.resolve();
    await Promise.resolve();
    expect(copies[1].close).toHaveBeenCalledTimes(1);
    expect(copies[2].close).not.toHaveBeenCalled();

    placeFlames(layer, []);
    expect(copies[2].close).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('keep their picture when painted again, cleared first, and the clip does not stay', () => {
    const layer = layerIn();
    const made = watchMade();
    moveFlames(layer, view(1), { width: 800, height: 600 });
    placeFlames(layer, [{ light: lamp }], 50, (ctx) => ctx.clip(), [1]);
    const [flame] = made;
    drawn.take(flame);
    let sized = 0;
    const width = flame.width;
    Object.defineProperty(flame, 'width', { configurable: true, get: () => width, set: () => { sized += 1; } });

    placeFlames(layer, [{ light: lamp }], 50, (ctx) => ctx.clip(), [2]);

    expect(sized).toBe(0);
    const methods = drawn.take(flame).map((c) => c.method);
    expect(methods.slice(0, 2)).toEqual(['save', 'clearRect']);
    expect(methods).toContain('fill');
    expect(methods[methods.length - 1]).toBe('restore');

    // Out of sight it is not painted, until it comes into sight: then once, as it is by then.
    moveFlames(layer, view(1, -5000), { width: 800, height: 600 });
    placeFlames(layer, [{ light: lamp }], 50, () => {}, [3]);
    placeFlames(layer, [{ light: lamp }], 50, () => {}, [4]);
    expect(drawn.take(flame)).toEqual([]);
    moveFlames(layer, view(1), { width: 800, height: 600 });
    expect(drawn.take(flame).filter((c) => c.method === 'clearRect')).toHaveLength(1);

    // A light of another reach takes another size.
    placeFlames(layer, [{ light: { ...lamp, dimRadius: 1 } }], 50, () => {}, [2]);
    expect(sized).toBeGreaterThan(0);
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
