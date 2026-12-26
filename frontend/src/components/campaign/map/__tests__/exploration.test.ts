import { afterEach, describe, it, expect, vi } from 'vitest';
import { createMemoryPainter, exploredPartsFromCoverage, EXPLORED_ALPHA, type MemoryPicture, type ScratchHolder } from '../exploration';
import { addRuns, emptyParts, runsOf } from '@/utils/exploredParts';

/** A scratch canvas whose 2D context hands back the alphas we choose. */
function fakeScratch(alphas: number[] | null) {
  const holder: ScratchHolder = { current: null };
  const calls: string[] = [];
  const ctx = alphas === null ? null : {
    imageSmoothingEnabled: true,
    clearRect: () => { calls.push('clearRect'); },
    drawImage: () => { calls.push('drawImage'); },
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4);
      alphas.forEach((a, i) => { data[i * 4 + 3] = a; });
      return { data };
    },
  };
  const createCanvas = () => ({ width: 0, height: 0, getContext: () => ctx }) as unknown as HTMLCanvasElement;
  return { holder, calls, createCanvas };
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
});

describe('createMemoryPainter', () => {
  type Walls = Parameters<ReturnType<typeof createMemoryPainter>>[1];
  /** Canvases that keep what is put on them. */
  function fakeCanvases() {
    vi.spyOn(document, 'createElement').mockImplementation((() => {
      const canvas = {
        width: 0, height: 0, alpha: [] as number[],
        getContext: () => ({
          fillRect: (_x: number, _y: number, w: number, h: number) => { canvas.alpha = Array(w * h).fill(255); },
          createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
          putImageData: ({ width, height, data }: ImageData, left: number, top: number) => {
            for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) canvas.alpha[(top + y) * canvas.width + left + x] = data[(y * width + x) * 4 + 3];
          },
        }),
      };
      return canvas;
    }) as unknown as typeof document.createElement);
  }
  /** How much shows at each corner: what twice the picture's alpha leaves, as drawComposite lays it on. */
  const shownBy = (picture: MemoryPicture | null) =>
    (picture!.corners as unknown as { alpha: number[] }).alpha.map((hides) => Math.max(0, 255 - 2 * hides));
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
