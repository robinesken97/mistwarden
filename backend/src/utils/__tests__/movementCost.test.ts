// Added for Mistwarden on 2026-12-14 (C-p08).
import { difficultCellSet, gridFeet, movementBudgetFt, movementLeftFt, pathCostFt, stepCosts, straightPath } from '../movementCost';
import { sightLineBlocked } from '../raycasting';
import type { WallSegment } from '../../types/walls';

const none = new Set<string>();

describe('the straight path', () => {
  it('takes one square per step, a diagonal counting one, without the start', () => {
    expect(straightPath({ x: 0, y: 0 }, { x: 3, y: 0 })).toEqual([{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }]);
    expect(straightPath({ x: 0, y: 0 }, { x: 2, y: 2 })).toEqual([{ x: 1, y: 1 }, { x: 2, y: 2 }]);
    expect(straightPath({ x: 4, y: 4 }, { x: 4, y: 4 })).toEqual([]);
    expect(straightPath({ x: 0, y: 0 }, { x: 4, y: 1 })).toHaveLength(4);
  });
});

describe('path costs', () => {
  it('cost 5 ft a square, 10 ft into difficult terrain', () => {
    const difficult = difficultCellSet([{ x: 2, y: 0 }, { x: 3, y: 0 }]);
    const path = straightPath({ x: 0, y: 0 }, { x: 4, y: 0 });
    expect(stepCosts({ x: 0, y: 0 }, path, { feetPerSquare: 5, difficult })).toEqual([5, 10, 10, 5]);
    expect(pathCostFt({ x: 0, y: 0 }, path, { feetPerSquare: 5, difficult })).toBe(30);
  });

  it('count a large token as in difficult terrain when any square of it is', () => {
    const difficult = difficultCellSet([{ x: 3, y: 1 }]);
    const path = straightPath({ x: 0, y: 0 }, { x: 2, y: 0 });
    expect(stepCosts({ x: 0, y: 0 }, path, { feetPerSquare: 5, difficult, size: { width: 2, height: 2 } })).toEqual([5, 10]);
    expect(stepCosts({ x: 0, y: 0 }, path, { feetPerSquare: 5, difficult })).toEqual([5, 5]);
  });

  it('count every second diagonal twice on the alternating rule', () => {
    const path = straightPath({ x: 0, y: 0 }, { x: 3, y: 3 });
    expect(stepCosts({ x: 0, y: 0 }, path, { feetPerSquare: 5, diagonalRule: 'alternating', difficult: none })).toEqual([5, 10, 5]);
    expect(gridFeet({ x: 0, y: 0 }, { x: 3, y: 3 }, 5)).toBe(15);
  });

  it('read stored squares leniently', () => {
    expect([...difficultCellSet([{ x: 1, y: 2 }, { x: 1.5, y: 2 }, 'x', null, { x: 3 }])]).toEqual(['1,2']);
    expect(difficultCellSet(null).size).toBe(0);
  });
});

describe('the budget', () => {
  it('is the speed, doubled by Dash, and goes below 0 past it', () => {
    expect(movementBudgetFt(30, {})).toBe(30);
    expect(movementBudgetFt(30, { dashed: true })).toBe(60);
    expect(movementLeftFt(30, { movementFt: 20 })).toBe(10);
    expect(movementLeftFt(30, { movementFt: 45 })).toBe(-15);
    expect(movementLeftFt(30, { movementFt: 45, dashed: true })).toBe(15);
  });
});

describe('a line of sight', () => {
  const wall = (type: WallSegment['type']): WallSegment => ({ id: 'w', x1: 100, y1: 0, x2: 100, y2: 200, type });
  it('is blocked by a wall or a closed door between, not by an open door, a window or a wall beyond', () => {
    const a = { x: 50, y: 100 };
    const b = { x: 150, y: 100 };
    expect(sightLineBlocked(a, b, [wall('wall')])).toBe(true);
    expect(sightLineBlocked(a, b, [wall('door-closed')])).toBe(true);
    expect(sightLineBlocked(a, b, [wall('door-open')])).toBe(false);
    expect(sightLineBlocked(a, b, [wall('window')])).toBe(false);
    expect(sightLineBlocked(a, { x: 90, y: 100 }, [wall('wall')])).toBe(false);
  });
});
