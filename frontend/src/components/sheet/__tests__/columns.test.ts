// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { columnsOf, splitRuns } from '../tab-sheet/columns';

describe('splitRuns', () => {
  it('cuts in order so that the tallest run is as low as it can be', () => {
    expect(splitRuns([5, 5, 5, 5], 2)).toEqual([2]);
    expect(splitRuns([9, 1, 1, 1, 9], 3)).toEqual([1, 4]);
  });
  it('takes the more even cut where the tallest is the same', () => {
    expect(splitRuns([10, 4, 1, 1], 3)).toEqual([1, 2]);
  });
  it('gives each group its own column where there are fewer than columns', () => {
    expect(splitRuns([3, 7], 3)).toEqual([1]);
    expect(splitRuns([3], 3)).toEqual([]);
  });
});

describe('columnsOf', () => {
  it('keeps the order without a filler, and where the filler gains nothing', () => {
    expect(columnsOf([5, 5, 5, 5], 2)).toEqual([0, 0, 1, 1]);
    expect(columnsOf([5, 5, 5, 5], 2, [2])).toEqual([0, 0, 1, 1]);
  });
  it('puts the filler where the longest column is the shortest', () => {
    // In order 3 | 5 + 2 is 7 high, with the last one under the first 5.
    expect(columnsOf([3, 5, 2], 2)).toEqual([0, 1, 1]);
    expect(columnsOf([3, 5, 2], 2, [2])).toEqual([0, 1, 0]);
  });
});
