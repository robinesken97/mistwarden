import { afterEach, describe, it, expect, vi } from 'vitest';
import { createMemoryPainter, exploredPartsFromCoverage, EXPLORED_ALPHA, type MemoryPicture, type ScratchHolder } from '../exploration';
import { addRuns, emptyParts, newParts, runsOf } from '@/utils/exploredParts';

/** A scratch canvas whose 2D context hands back the alphas we choose. */
function fakeScratch(alphas: number[] | null) {
  const holder: ScratchHolder = { current: null };
  const calls: string[] = [];
  const reads: number[][] = [];
  const ctx = alphas === null ? null : {
    imageSmoothingEnabled: true,
    clearRect: () => { calls.push('clearRect'); },
    drawImage: () => { calls.push('drawImage'); },
    getImageData: (x: number, y: number, w: number, h: number) => {
      reads.push([x, y, w, h]);
      const data = new Uint8ClampedArray(w * h * 4);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[(j * w + i) * 4 + 3] = alphas[(y + j) * holder.current!.width + x + i];
      return { data };
    },
  };
  const createCanvas = () => ({ width: 0, height: 0, getContext: () => ctx }) as unknown as HTMLCanvasElement;
  return { holder, calls, reads, createCanvas };
}
const coverage = {} as HTMLCanvasElement;

describe('exploredPartsFromCoverage', () => {
  it('counts a part explored where its own middle is lit to a quarter, and not below', () => {
    const { holder, createCanvas } = fakeScratch([255, EXPLORED_ALPHA, EXPLORED_ALPHA - 1, 0, 128, 0]);
    const parts = exploredPartsFromCoverage(coverage, { cols: 3, rows: 2 }, holder, createCanvas)!;
    expect(runsOf(parts)).toEqual([0, 2, 2, 1]);
    // One sample a part, no average over it.
    expect(holder.current!.getContext('2d')!.imageSmoothingEnabled).toBe(false);
  });

  it('returns nothing for an empty mask, and null with no 2D context', () => {
    const empty = fakeScratch([0, 0, 0, 0]);
    expect(exploredPartsFromCoverage(coverage, { cols: 2, rows: 2 }, empty.holder, empty.createCanvas)).toEqual(new Uint8Array(1));
    const none = fakeScratch(null);
    expect(exploredPartsFromCoverage(coverage, { cols: 2, rows: 2 }, none.holder, none.createCanvas)).toBeNull();
  });

  it('reuses the scratch canvas while the raster holds, and draws the mask scaled to it', () => {
    const { holder, calls, createCanvas } = fakeScratch([0, 0, 0, 0]);
    exploredPartsFromCoverage(coverage, { cols: 2, rows: 2 }, holder, createCanvas);
    const first = holder.current;
    exploredPartsFromCoverage(coverage, { cols: 2, rows: 2 }, holder, createCanvas);
    expect(holder.current).toBe(first);
    expect(holder.current?.width).toBe(2);
    expect(calls.filter((c) => c === 'drawImage')).toHaveLength(2);
    exploredPartsFromCoverage(coverage, { cols: 3, rows: 2 }, holder, createCanvas);
    expect(holder.current).not.toBe(first);
  });

  // Each read is a new buffer: a megabyte on a large map, at every step.
  it('reads the box that can hold something new, and finds all that is new in it', () => {
    const [cols, rows] = [40, 30];
    const any = (seed: number) => { let v = seed; return () => (v = (v * 48271) % 2147483647) / 2147483647; };
    for (let round = 1; round <= 40; round++) {
      const random = any(round * 7919);
      const known = emptyParts({ cols, rows });
      // Ground remembered from the left and the top, with holes.
      const [wide, high] = [Math.floor(random() * cols), Math.floor(random() * rows)];
      for (let i = 0; i < cols * rows; i++) if ((i % cols < wide || Math.floor(i / cols) < high) && random() > 0.01 * (round % 3)) known[i >> 3] |= 1 << (i & 7);
      // What is lit lies in a box of the map, 10 map pixels to a part.
      const [l, t] = [Math.floor(random() * 30), Math.floor(random() * 20)];
      const [r, b] = [l + 1 + Math.floor(random() * 9), t + 1 + Math.floor(random() * 9)];
      const alphas = Array.from({ length: cols * rows }, (_, i) => (i % cols >= l && i % cols < r && Math.floor(i / cols) >= t && Math.floor(i / cols) < b && random() > 0.3 ? 255 : 0));
      const whole = fakeScratch(alphas);
      const all = exploredPartsFromCoverage(coverage, { cols, rows }, whole.holder, whole.createCanvas)!;
      const narrow = fakeScratch(alphas);
      const seen = exploredPartsFromCoverage(coverage, { cols, rows, parts: known }, narrow.holder, narrow.createCanvas, { left: l * 10, top: t * 10, right: r * 10, bottom: b * 10, width: cols * 10, height: rows * 10 })!;
      expect(newParts(seen, known)).toEqual(newParts(all, known));
      expect(narrow.reads.length).toBeLessThanOrEqual(1);
      for (const [, , w, h] of narrow.reads) expect(w * h).toBeLessThanOrEqual(13 * 13);
    }
  });

  it('reads nothing where all in sight is known', () => {
    const { holder, reads, createCanvas } = fakeScratch([255, 255, 255, 255]);
    expect(exploredPartsFromCoverage(coverage, { cols: 2, rows: 2, parts: new Uint8Array([15]) }, holder, createCanvas)).toEqual(new Uint8Array(1));
    expect(reads).toEqual([]);
  });
});

describe('createMemoryPainter', () => {
  type Walls = Parameters<ReturnType<typeof createMemoryPainter>>[1];
  /** Canvases that keep what is put on them. */
  function fakeCanvases() {
    vi.spyOn(document, 'createElement').mockImplementation((() => {
      const canvas = {
        width: 0, height: 0, alpha: [] as number[], lost: () => { canvas.alpha = []; },
        getContext: () => ({
          save: () => {}, restore: () => {}, setTransform: () => {},
          // The mark and the look at it (canvasMark.ts), both of the first pixel.
          fillRect: () => { canvas.alpha[0] = 1; },
          clearRect: () => { canvas.alpha = [0]; },
          drawImage: (from: { alpha: number[] }) => { canvas.alpha = [from.alpha[0]]; },
          getImageData: () => ({ data: [0, 0, 0, canvas.alpha[0] ?? 0] }),
          createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
          putImageData: ({ width, height, data }: ImageData, left: number, top: number) => {
            for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) canvas.alpha[(top + y) * canvas.width + left + x] = data[(y * width + x) * 4 + 3];
          },
        }),
      };
      return canvas;
    }) as unknown as typeof document.createElement);
  }
  type FakeCanvas = { width: number; height: number; alpha: number[]; lost: () => void };
  /** How much shows at each corner: what is left with what the picture lacks taken twice, as drawComposite lays it on. */
  const shownBy = (picture: MemoryPicture | null) => {
    const { width, height, alpha } = picture!.corners as unknown as FakeCanvas;
    return Array.from({ length: width * height }, (_, i) => Math.max(0, 2 * (alpha[i] ?? 0) - 255));
  };
  const partsOf = (cells: string[]) => {
    const raster = { cols: cells[0].length, rows: cells.length };
    const parts = emptyParts(raster);
    [...cells.join('')].forEach((c, i) => { if (c === '#') addRuns(parts, [i, 1], raster.cols * raster.rows); });
    return { ...raster, parts };
  };
  /** The picture, and how much it shows at a corner of the parts. */
  function draw(cells: string[], walls: Walls = []) {
    fakeCanvases();
    const memory = partsOf(cells);
    // Parts of 10 by 10 map pixels.
    const picture = createMemoryPainter()(memory, walls, { w: memory.cols * 10, h: memory.rows * 10 });
    const shown = picture && shownBy(picture);
    return { picture, corner: (x: number, y: number) => shown![y * (memory.cols + 1) + x] };
  }
  afterEach(() => { vi.restoreAllMocks(); });

  const half = Array.from({ length: 10 }, () => '#####.....');

  it('is nothing where nothing is remembered', () => {
    expect(draw(['...', '...']).picture).toBeNull();
  });

  it('shows nothing along the outline and all of it two parts in, up to the edge of the map', () => {
    const { corner } = draw(half);
    for (const y of [0, 5, 10]) {
      expect([5, 6, 10].map((x) => corner(x, y))).toEqual([0, 0, 0]);
      expect([0, 1, 2, 3].map((x) => corner(x, y))).toEqual([255, 255, 255, 255]);
      expect(corner(4, y)).toBeGreaterThan(0);
    }
  });

  it('ends at full on a wall it was seen up to, and not behind it', () => {
    const { picture, corner } = draw(half, [{ x1: 50, y1: 0, x2: 50, y2: 100 }]);
    expect([2, 3, 4, 5].map((x) => corner(x, 5))).toEqual([255, 255, 255, 255]);
    const xs = (quads: MemoryPicture['upToWalls']) => [...new Set(quads.flat().filter((_, i) => i % 2 === 0))].sort((a, b) => a - b);
    expect(xs(picture!.upToWalls)).toEqual([37.5, 50]);
    expect(xs(picture!.behindWalls)).toEqual([50, 67.5]);
  });

  it('fades as anywhere at a wall that was seen from both sides, or that only one part touches', () => {
    const across = [{ x1: 30, y1: 0, x2: 30, y2: 100 }, { x1: 50, y1: 40, x2: 50, y2: 50 }];
    const { picture, corner } = draw(half, across);
    expect(picture!.upToWalls.flat()).toEqual([]);
    expect(corner(5, 5)).toBe(0);
  });

  it('comes out the same grown bit by bit as drawn at once', () => {
    fakeCanvases();
    const raster = { cols: 90, rows: 70 };
    const map = { w: 900, h: 700 };
    const walls: Walls = [{ x1: 330, y1: 100, x2: 330, y2: 500 }, { x1: 100, y1: 420, x2: 700, y2: 480 }, { x1: 640, y1: 700, x2: 640, y2: 0 }];
    const paint = createMemoryPainter();
    let parts = emptyParts(raster);
    let last: MemoryPicture | null = null;
    for (const [cx, cy, r] of [[20, 20, 12], [30, 22, 12], [40, 30, 12], [35, 50, 9], [70, 40, 14], [66, 8, 5], [89, 69, 6]]) {
      parts = parts.slice();
      for (let y = 0; y < raster.rows; y++) for (let x = 0; x < raster.cols; x++) if (Math.hypot(x - cx, y - cy) < r) addRuns(parts, [y * raster.cols + x, 1], raster.cols * raster.rows);
      const grown = paint({ ...raster, parts }, walls, map);
      const whole = createMemoryPainter()({ ...raster, parts }, walls, map);
      expect(shownBy(grown)).toEqual(shownBy(whole));
      expect([grown!.upToWalls, grown!.behindWalls]).toEqual([whole!.upToWalls, whole!.behindWalls]);
      // A new object, or the composite would keep the picture before it.
      expect(grown).not.toBe(last);
      expect(last === null || grown!.corners === last.corners).toBe(true);
      last = grown;
    }
    expect(last!.upToWalls.flat().length).toBeGreaterThan(0);
    expect(paint({ ...raster, parts: parts.slice() }, walls, map)).toBe(last);
  });

  // The browser takes canvases back when memory runs short, and gives them back blank.
  it('shows nothing from a canvas given back blank, and all of it again with the next ground', () => {
    fakeCanvases();
    const raster = { cols: 60, rows: 60 };
    const map = { w: 600, h: 600 };
    const walls: Walls = [];
    const paint = createMemoryPainter();
    const parts = emptyParts(raster);
    for (let y = 5; y < 25; y++) addRuns(parts, [y * 60 + 5, 20], 3600);
    const before = paint({ ...raster, parts }, walls, map);
    expect(Math.max(...shownBy(before))).toBe(255);
    (before!.corners as unknown as FakeCanvas).lost();
    expect(Math.max(...shownBy(before))).toBe(0);
    const more = parts.slice();
    for (let y = 45; y < 55; y++) addRuns(more, [y * 60 + 45, 10], 3600);
    expect(shownBy(paint({ ...raster, parts: more }, walls, map))).toEqual(shownBy(createMemoryPainter()({ ...raster, parts: more }, walls, map)));
  });

  it('starts afresh when parts are gone', () => {
    fakeCanvases();
    const paint = createMemoryPainter();
    const map = { w: 100, h: 100 };
    paint(partsOf(half), [], map);
    const fewer = partsOf(half.map(() => '..###.....'));
    const walls: Walls = [];
    expect(shownBy(paint(fewer, walls, map))).toEqual(shownBy(createMemoryPainter()(fewer, walls, map)));
    expect(paint(partsOf(half.map(() => '..........')), walls, map)).toBeNull();
  });
});
