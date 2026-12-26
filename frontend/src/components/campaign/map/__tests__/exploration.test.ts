import { afterEach, describe, it, expect, vi } from 'vitest';
import { exploredPartsFromCoverage, memoryPicture, EXPLORED_ALPHA, type ScratchHolder } from '../exploration';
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

describe('memoryPicture', () => {
  /** The picture, and how much it shows at a corner of the parts. */
  function draw(cells: string[], walls: Parameters<typeof memoryPicture>[1] = []) {
    const [cols, rows] = [cells[0].length, cells.length];
    const parts = emptyParts({ cols, rows });
    [...cells.join('')].forEach((c, i) => { if (c === '#') addRuns(parts, [i, 1], cols * rows); });
    let corners: number[] = [];
    vi.spyOn(document, 'createElement').mockImplementation((() => ({
      getContext: () => ({
        createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: (image: ImageData) => { corners = [...image.data].filter((_, i) => i % 4 === 3); },
      }),
    })) as unknown as typeof document.createElement);
    // Parts of 10 by 10 map pixels.
    const picture = memoryPicture({ cols, rows, parts }, walls, { w: cols * 10, h: rows * 10 });
    return { picture, corner: (x: number, y: number) => corners[y * (cols + 1) + x] };
  }
  afterEach(() => { vi.restoreAllMocks(); });

  const half = Array.from({ length: 10 }, () => '#####.....');

  it('is nothing where nothing is remembered', () => {
    expect(draw(['...', '...']).picture).toBeNull();
  });

  it('shows nothing along the outline and all of it three parts in, up to the edge of the map', () => {
    const { corner } = draw(half);
    for (const y of [0, 5, 10]) {
      expect([5, 6, 10].map((x) => corner(x, y))).toEqual([0, 0, 0]);
      expect([0, 1, 2].map((x) => corner(x, y))).toEqual([255, 255, 255]);
      expect(corner(4, y)).toBeGreaterThan(0);
      expect(corner(3, y)).toBeGreaterThan(corner(4, y));
      expect(corner(3, y)).toBeLessThan(255);
    }
  });

  it('ends at full on a wall it was seen up to, and not behind it', () => {
    const { picture, corner } = draw(half, [{ x1: 50, y1: 0, x2: 50, y2: 100 }]);
    expect([2, 3, 4, 5].map((x) => corner(x, 5))).toEqual([255, 255, 255, 255]);
    const xs = (quads: readonly number[]) => [...new Set(quads.filter((_, i) => i % 2 === 0))].sort((a, b) => a - b);
    expect(xs(picture!.upToWalls)).toEqual([37.5, 50]);
    expect(xs(picture!.behindWalls)).toEqual([50, 67.5]);
  });

  it('fades as anywhere at a wall that was seen from both sides, or that only one part touches', () => {
    const across = [{ x1: 30, y1: 0, x2: 30, y2: 100 }, { x1: 50, y1: 40, x2: 50, y2: 50 }];
    const { picture, corner } = draw(half, across);
    expect(picture!.upToWalls).toEqual([]);
    expect(corner(5, 5)).toBe(0);
  });
});
