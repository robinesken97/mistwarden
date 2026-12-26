/** A player's explored memory as stored and sent (utils/exploredMemory.ts, utils/exploredParts.ts). */
import { readMemory, remapMemory, sentMemory, storedMemory, type MemoryMap } from '../exploredMemory';
import { addRuns, emptyParts, newParts, partRaster, partsPerSquare, runsOf } from '../exploredParts';
import { partsHeld, partsIn } from '../../__tests__/helpers/exploredParts';

const map = (side: number, gridSize = 100, offset = 0): MemoryMap => ({ width: side, height: side, gridSize, gridOffsetX: offset, gridOffsetY: 0 });
const holding = (on: MemoryMap, parts: number[]) => {
  const all = emptyParts(partRaster(on));
  for (const i of parts) all[i >> 3] |= 1 << (i & 7);
  return all;
};
/** The parts of a box of columns and rows of parts. */
const box = (on: MemoryMap, x0: number, y0: number, x1: number, y1: number) => {
  const { cols } = partRaster(on);
  const parts: number[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) parts.push(y * cols + x);
  return parts;
};

describe('the raster', () => {
  it('cuts a square into 8 by 8 parts, and 4 by 4 on a map 8 would make too many of', () => {
    expect([100, 250, 251, 500].map((side) => partsPerSquare(map(side)))).toEqual([8, 8, 4, 4]);
    expect(emptyParts(partRaster(map(500))).length).toBe(500_000);
  });

  it('says parts as runs and reads them back, across bytes and to the last part', () => {
    const on = map(2);
    for (const parts of [[], [0], [7, 8], [3, 4, 5, 20, 21, 255], box(on, 0, 0, 16, 16), box(on, 5, 1, 12, 9)]) {
      const runs = runsOf(holding(on, parts));
      const back = emptyParts(partRaster(on));
      addRuns(back, runs, 256);
      expect(partsHeld(back)).toEqual(parts);
    }
    expect(runsOf(holding(on, [3, 4, 5, 20, 21]))).toEqual([3, 3, 14, 2]);
  });

  it('passes over what runs name past the last part', () => {
    const back = emptyParts(partRaster(map(1)));
    addRuns(back, [60, 4_000_000, 5, 1], 64);
    expect(partsHeld(back)).toEqual([60, 61, 62, 63]);
  });

  it('knows what is new, and that nothing is', () => {
    const on = map(1);
    expect(partsHeld(newParts(holding(on, [1, 2, 9]), holding(on, [2]))!)).toEqual([1, 9]);
    expect(newParts(holding(on, [2]), holding(on, [1, 2]))).toBeNull();
  });
});

describe('a stored row', () => {
  it('is read back as it was written, and holds nothing on a map of another size', () => {
    const row = storedMemory(map(3), holding(map(3), [5, 100, 575]));
    expect(partsHeld(readMemory(map(3), row))).toEqual([5, 100, 575]);
    expect(partsHeld(readMemory(map(4), row))).toEqual([]);
  });

  it('that cannot be read holds nothing', () => {
    for (const row of [null, {}, { cols: 8, rows: 8, bits: 'AAAA' }, { cols: 8, rows: 8, bits: storedMemory(map(3), emptyParts(partRaster(map(3)))).bits }]) {
      expect(partsHeld(readMemory(map(1), row))).toEqual([]);
    }
  });

  it('from before the raster counts each square as seen whole, where the grid lies', () => {
    const old = (revealed: boolean[]) => ({ fogCols: 2, fogRows: 2, cellPx: 100, revealed });
    expect(partsHeld(readMemory(map(2), old([false, true, false, false])))).toEqual(box(map(2), 8, 0, 16, 8));
    // The grid a quarter of a square in: the first column reaches from the edge to 125 px, ten parts.
    expect(partsHeld(readMemory(map(2, 100, 25), old([true, false, false, false])))).toEqual(box(map(2), 0, 0, 10, 8));
    expect(partsHeld(readMemory(map(3), old([true, true, true, true])))).toEqual([]);
  });
});

describe('what is sent', () => {
  it('is runs, or the plain bits where those are shorter, and never more than them', () => {
    const on = map(20);
    const few = holding(on, [1, 2, 3]);
    const speckled = emptyParts(partRaster(on)).fill(0b01010101);
    expect(sentMemory(partRaster(on), few, false)).toEqual({ cols: 160, rows: 160, whole: false, runs: [1, 3] });
    const sent = sentMemory(partRaster(on), speckled, true);
    expect(sent).toHaveProperty('bits');
    expect(partsIn(sent)).toEqual(partsHeld(speckled));
  });
});

describe('a change of the grid', () => {
  it('leaves the ground on the picture: another grid size, offset, or a larger picture', () => {
    const from = map(4, 50);
    const seen = box(from, 8, 8, 16, 16); // 50 to 100 px both ways
    const row = storedMemory(from, holding(from, seen));
    // Two squares of 100 px over the same 200 px: 8 parts of 12.5 px from 50 to 100 px are 4.
    expect(partsHeld(remapMemory(row, from, map(2, 100), 1, 1))).toEqual(box(map(2), 4, 4, 8, 8));
    expect(partsHeld(remapMemory(row, from, { ...from, gridOffsetX: 20 }, 1, 1))).toEqual(seen);
    // The picture twice the size: 100 to 200 px.
    expect(partsHeld(remapMemory(row, from, map(4, 100), 2, 2))).toEqual(seen);
  });

  it('keeps ground past the old frame unseen', () => {
    const all = storedMemory(map(1), emptyParts(partRaster(map(1))).fill(255));
    expect(partsHeld(remapMemory(all, map(1), map(2), 1, 1))).toEqual(box(map(2), 0, 0, 8, 8));
  });
});
