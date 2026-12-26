import { describe, it, expect } from 'vitest';
import { exploredPartsFromCoverage, EXPLORED_ALPHA, type ScratchHolder } from '../exploration';
import { runsOf } from '@/utils/exploredParts';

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
