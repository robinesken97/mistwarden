// Added for Mistwarden on 2026-12-14 (C-p08).
import { cheapestWay, difficultCellSet, gridFeet, movementBudgetFt, movementLeftFt, movementRule, pathCostFt, stepCosts, straightPath, wallSteps } from '../movementCost';
import { remapCells } from '../remapFog';
import { cellAt, cellCentre, hexDistance } from '../tokenCentre';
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
    expect([movementRule({ deathSaves: 'manual', encounters: 'suggest' }), movementRule({ deathSaves: 'manual', encounters: 'off', encountersNear: 'off' })]).toEqual(['manual', 'manual']);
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

describe('a diagonal past a wall corner', () => {
  // Squares of 50 px on a map 10 high: cell (x, 0) spans x*50..x*50+50 across and 450..500 down.
  const frame = { width: 10, height: 10, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
  /** A wall that ends at the point the squares (0,0), (1,0), (0,1) and (1,1) share, coming from below. */
  const stub = { x1: 50, y1: 450, x2: 50, y2: 500 };
  const rules = (walls: Parameters<typeof wallSteps>[0]) => ({ feetPerSquare: 5, difficult: new Set<string>(), walls: wallSteps(walls, frame) });
  const at = (x: number, y: number) => ({ x, y });

  it('counts two squares, and one where no wall reaches the corner', () => {
    expect(pathCostFt(at(0, 0), [at(1, 1)], rules([stub]))).toBe(10);
    expect(pathCostFt(at(0, 0), [at(1, 1)], rules([]))).toBe(5);
    expect(pathCostFt(at(2, 2), [at(3, 3)], rules([stub]))).toBe(5);
  });

  it('says nothing of a wall that runs on between the two squares', () => {
    expect(rules([{ x1: 50, y1: 0, x2: 50, y2: 500 }]).walls.cuts(at(0, 0), at(1, 1), null)).toBe(false);
  });

  it('says nothing of a long slanted wall beside the diagonal', () => {
    // Parallel to the step from (2,2) to (3,3), a third of a square off it, its ends far away.
    const slanted = { x1: 25, y1: 450, x2: 425, y2: 50 };
    expect(rules([slanted]).walls.cuts(at(2, 2), at(3, 3), null)).toBe(false);
  });

  it('says nothing of a curve drawn in short pieces, but of where it ends', () => {
    // A quarter circle of radius 5 squares round the map's bottom left, in 18 pieces.
    const point = (i: number) => ({ x: 250 * Math.sin((i * Math.PI) / 36), y: 500 - 250 * Math.cos((i * Math.PI) / 36) });
    const curve = Array.from({ length: 18 }, (_, i) => ({ x1: point(i).x, y1: point(i).y, x2: point(i + 1).x, y2: point(i + 1).y }));
    const { walls } = rules(curve);
    for (let x = 1; x < 5; x++) for (let y = 1; y < 5; y++) expect([x, y, walls.cuts(at(x, y), at(x + 1, y - 1), null), walls.cuts(at(x, y), at(x + 1, y + 1), null)]).toEqual([x, y, false, false]);
  });

  it('holds for any square of a large creature', () => {
    expect(rules([{ x1: 100, y1: 400, x2: 100, y2: 450 }]).walls.cuts(at(0, 0), at(1, 1), { width: 2, height: 2 })).toBe(true);
  });

  it('is not saved by a way that steps through a wall', () => {
    const way = cheapestWay(at(0, 0), at(1, 1), rules([stub]), frame, 30)!;
    expect(way.costFt).toBe(10);
  });
});

describe('on a hex map', () => {
  const HEX = { width: 20, height: 20, gridSize: 50, gridType: 'hexPointy', gridOffsetX: 0, gridOffsetY: 0 };
  const from = { x: 2, y: 5 };
  const to = { x: 6, y: 5 };
  const rules = { feetPerSquare: 5, difficult: none, hex: HEX };
  const row = (...xs: number[]) => xs.map((x) => ({ x, y: 5 }));

  it.each(['hexPointy', 'hexFlat'])('goes from hex to neighbouring hex, as many as the two are apart (%s)', (gridType) => {
    const frame = { ...HEX, gridType };
    for (const end of [{ x: 9, y: 12 }, { x: 2, y: 11 }, { x: 11, y: 4 }, { x: 0, y: 0 }]) {
      const path = straightPath(from, end, frame);
      expect(path).toHaveLength(hexDistance(from, end, frame));
      expect(path.at(-1)).toEqual(end);
      path.forEach((cell, i) => expect(hexDistance(i ? path[i - 1] : from, cell, frame)).toBe(1));
    }
  });

  it('costs 10 ft into difficult terrain for a token of any size on its one hex, and no step is a diagonal', () => {
    const difficult = difficultCellSet([{ x: 4, y: 5 }]);
    expect(stepCosts(from, straightPath(from, to, HEX), { ...rules, difficult, diagonalRule: 'alternating' })).toEqual([5, 10, 5, 5]);
    expect(stepCosts(from, row(3), { ...rules, difficult, size: { width: 2, height: 2 } })).toEqual([5]);
    expect(gridFeet(from, { x: 2, y: 11 }, 5, 'alternating', HEX)).toBe(30);
  });

  it('takes the straight line where nothing is cheaper, and goes round a bog and a foe', () => {
    expect(cheapestWay(from, to, rules, HEX, 30)).toEqual({ path: row(3, 4, 5, 6), costFt: 20 });
    expect(cheapestWay(from, to, { ...rules, difficult: difficultCellSet(row(4)) }, HEX, 30)).toEqual({ path: row(3, 4, 5, 6), costFt: 25 });
    expect(cheapestWay(from, to, { ...rules, difficult: difficultCellSet(row(3, 4, 5)) }, HEX, 30)?.costFt).toBe(25);
    const round = cheapestWay(from, to, { ...rules, blocked: new Set(['4,5']), size: { width: 2, height: 2 } }, HEX, 30)!;
    expect(round.costFt).toBe(25);
    expect(round.path).not.toContainEqual({ x: 4, y: 5 });
    expect(cheapestWay(from, to, { ...rules, blocked: new Set(['4,5']) }, HEX, 20)).toBeNull();
  });

  it('goes round no way that leads through a wall', () => {
    const at = cellCentre({ x: 4, y: 5 }, HEX);
    // A wall across the map in the middle of the row's fourth hex, open in the row alone.
    const walls = wallSteps([{ x1: at.x + 1, y1: 0, x2: at.x + 1, y2: at.y - 20 }, { x1: at.x + 1, y1: at.y + 20, x2: at.x + 1, y2: 1000 }], HEX);
    expect(cheapestWay(from, to, { ...rules, blocked: new Set(['4,5']) }, HEX, 200)).not.toBeNull();
    expect(cheapestWay(from, to, { ...rules, blocked: new Set(['4,5']), walls }, HEX, 200)).toBeNull();
  });
});

describe('painted ground over a change of the grid', () => {
  const SQUARES = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
  const HEXES = { ...SQUARES, gridType: 'hexFlat' };

  it('stays on the picture from squares to hexes and back', () => {
    const block = [3, 4, 5, 6].flatMap((x) => [8, 9, 10, 11].map((y) => ({ x, y })));
    const hexes = remapCells(block, SQUARES, HEXES, 1, 1);
    expect(hexes.length).toBeGreaterThan(12);
    for (const h of hexes) expect(block).toContainEqual(cellAt(cellCentre(h, HEXES), SQUARES));
    expect(remapCells(hexes, HEXES, HEXES, 1, 1)).toHaveLength(hexes.length);
    expect(remapCells(hexes, HEXES, SQUARES, 1, 1)).toEqual(expect.arrayContaining([{ x: 4, y: 9 }, { x: 5, y: 10 }]));
  });
});
