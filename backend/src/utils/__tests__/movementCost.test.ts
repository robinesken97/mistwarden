// Added for Mistwarden on 2026-12-14 (C-p08).
import { difficultCellSet, gridFeet, movementBudgetFt, movementLeftFt, movementRule, pathCostFt, stepCosts, straightPath } from '../movementCost';
import { sightLineBlocked } from '../raycasting';
import { areaDifficultCells } from '../areaGeometry';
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
  it('is the speed, doubled by Dash, and goes below 0 where the speed dropped after the move', () => {
    expect(movementBudgetFt(30, {})).toBe(30);
    expect(movementBudgetFt(30, { dashed: true })).toBe(60);
    expect(movementLeftFt(30, { movementFt: 20 })).toBe(10);
    expect(movementLeftFt(30, { movementFt: 45 })).toBe(-15);
    expect(movementLeftFt(30, { movementFt: 45, dashed: true })).toBe(15);
  });
});

describe('the movement rule', () => {
  it('is on or off, a stored suggest on', () => {
    expect([movementRule({ movement: 'auto' }), movementRule({ movement: 'suggest' }), movementRule({ movement: 'manual' })]).toEqual(['auto', 'auto', 'manual']);
  });

  it('is off for a campaign from before it only where every rule it stored is by hand', () => {
    expect([movementRule(undefined), movementRule(null), movementRule({}), movementRule({ dice: 'table' })]).toEqual(['auto', 'auto', 'auto', 'auto']);
    expect(movementRule({ deathSaves: 'manual', effects: 'manual', dice: 'table', reactionTimeout: '30s', playerResults: 'wait' })).toBe('manual');
    expect(movementRule({ deathSaves: 'manual', effects: 'suggest', dice: 'table' })).toBe('auto');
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

// Mistwarden, 2026-12-14 (terrain): an area with difficult terrain makes the squares whose centre it covers cost double.
describe('difficult terrain from an area', () => {
  // 10 by 6 squares of 50 px; a square's centre is ((x + 0.5) * 50, (6 - y - 0.5) * 50).
  const frame = { width: 10, height: 6, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' as const };
  const square = (x: number, y: number, extra: Record<string, unknown> = {}) => ({
    shape: 'cube', anchorX: (x + 0.5) * 50, anchorY: (6 - y - 0.5) * 50, angle: 0, sizeFt: 5, widthFt: null, exact: false, audience: 'ALL', difficultTerrain: true, ...extra,
  });

  it('covers each square whose centre is inside, on the map only', () => {
    expect([...areaDifficultCells([square(3, 0)], frame)]).toEqual(['3,0']);
    // A 5 ft radius on a grid corner: the four squares round it; the next ones' centres are 79 px off.
    const circle = { ...square(0, 0), shape: 'sphere', anchorX: 100, anchorY: 200, exact: true, sizeFt: 5 };
    expect([...areaDifficultCells([circle], frame)].sort()).toEqual(['1,1', '1,2', '2,1', '2,2']);
    expect([...areaDifficultCells([{ ...square(0, 0), sizeFt: 15 }], frame)].sort()).toEqual(['0,0', '0,1', '1,0', '1,1']);
  });

  it('counts the older difficult effect, and leaves out a switch that is off, a trigger and an area for the DM alone', () => {
    expect(areaDifficultCells([square(3, 0, { difficultTerrain: false, effect: 'difficult' })], frame).size).toBe(1);
    expect(areaDifficultCells([square(3, 0, { difficultTerrain: false })], frame).size).toBe(0);
    expect(areaDifficultCells([square(3, 0, { kind: 'trigger' })], frame).size).toBe(0);
    expect(areaDifficultCells([square(3, 0, { audience: 'GM' })], frame).size).toBe(0);
    // A hex map counts the hexes too (utils/areaGeometry.ts hitCells): the 5 ft square's centre lies in one.
    expect(areaDifficultCells([square(3, 0)], { ...frame, gridType: 'hexPointy' }).size).toBe(1);
  });

  it('costs double, the same as a painted square', () => {
    const difficult = new Set([...difficultCellSet([{ x: 5, y: 0 }]), ...areaDifficultCells([square(3, 0)], frame)]);
    expect(stepCosts({ x: 1, y: 0 }, straightPath({ x: 1, y: 0 }, { x: 6, y: 0 }), { feetPerSquare: 5, difficult })).toEqual([5, 10, 5, 10, 5]);
  });
});
