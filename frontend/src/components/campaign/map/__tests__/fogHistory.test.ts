// Added for Mistwarden on 2026-12-06.
import { describe, it, expect } from 'vitest';
import { createFogHistory, fogChanges } from '../fogHistory';

describe('fogChanges', () => {
  it('keeps the squares that are not yet the way the gesture turns them, inside the grid', () => {
    expect(fogChanges([true, false, false, true], [0, 1, 2, 3, 9, -1], true)).toEqual([1, 2]);
    expect(fogChanges([true, false, false, true], [0, 1, 2, 3], false)).toEqual([0, 3]);
  });
});

describe('createFogHistory', () => {
  it('undoes and redoes in order, and a new step drops what could be redone', () => {
    const h = createFogHistory();
    h.record([1, 2], true);
    h.record([3], false);
    expect(Array.from(h.undo()!.cells)).toEqual([3]);
    expect(Array.from(h.undo()!.cells)).toEqual([1, 2]);
    expect(h.undo()).toBeNull();
    expect(Array.from(h.redo()!.cells)).toEqual([1, 2]);
    h.record([7], true);
    expect(h.canRedo()).toBe(false);
    expect(Array.from(h.undo()!.cells)).toEqual([7]);
  });

  it('records no step for no squares, and forgets all on clear', () => {
    const h = createFogHistory();
    h.record([], true);
    expect(h.canUndo()).toBe(false);
    h.record([1], true);
    h.clear();
    expect(h.canUndo()).toBe(false);
  });

  it('drops the oldest steps past the step and square limits, keeping the latest', () => {
    const h = createFogHistory(3, 10);
    for (let i = 0; i < 5; i++) h.record([i], true);
    let n = 0;
    while (h.undo()) n++;
    expect(n).toBe(3);
    const big = createFogHistory(50, 10);
    big.record([1, 2, 3, 4, 5, 6], true);
    big.record(Array.from({ length: 12 }, (_, i) => i), false);
    expect(big.undo()!.cells.length).toBe(12);
    expect(big.undo()).toBeNull();
  });
});
