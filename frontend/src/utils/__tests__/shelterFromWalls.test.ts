// Added for Mistwarden on 2027-01-01.
/** Which rooms walls close in, and the boxes that shelter them. Walls are given in squares; a square is 50 map pixels. */

import { describe, expect, it } from 'vitest';
import { shelterPlanText, sheltersFromWalls, sheltersInTurns, type RoomBox, type RoomMap, type RoomWall } from '../shelterFromWalls';

const G = 50;
const LIMIT = 100;
const map = (width = 20, height = width, more: Partial<RoomMap> = {}): RoomMap => ({ width, height, gridSize: G, ...more });
type Line = [number, number, number, number, string?];
const walls = (lines: Line[], ox = 0, oy = 0): RoomWall[] => lines.map(([x1, y1, x2, y2, type = 'wall']) => ({ x1: x1 * G + ox, y1: y1 * G + oy, x2: x2 * G + ox, y2: y2 * G + oy, type }));
const path = (...points: Array<[number, number]>): Line[] => points.slice(1).map((p, i) => [...points[i], ...p] as Line);
const room = (x: number, y: number, w: number, h: number): Line[] => path([x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]);
const inSquares = (boxes: readonly RoomBox[], ox = 0, oy = 0) => boxes.map((b) => [(b.x - ox) / G, (b.y - oy) / G, b.width / G, b.height / G]);
const found = (lines: Line[], on = map()) => inSquares(sheltersFromWalls(on, walls(lines), [], LIMIT).added);
/** The squares the boxes cover, each of them once. */
function covered(boxes: readonly RoomBox[]): Set<string> {
  const squares = inSquares(boxes).flatMap(([x, y, w, h]) => Array.from({ length: w * h }, (_, i) => `${x + (i % w)},${y + Math.floor(i / w)}`));
  expect(new Set(squares).size).toBe(squares.length);
  return new Set(squares);
}

describe('a closed room', () => {
  it.each(['door-closed', 'door-open', 'door-locked', 'window', 'wall'])('is closed by a %s in its wall', (kind) => {
    const house: Line[] = [[3, 3, 5, 3], [5, 3, 6, 3, kind], [6, 3, 8, 3], ...path([8, 3], [8, 7], [3, 7], [3, 3])];
    expect(found(house)).toEqual([[3, 3, 5, 4]]);
  });

  it('is open through a real opening without a door', () => {
    expect(found([[3, 3, 5, 3], [6, 3, 8, 3], ...path([8, 3], [8, 7], [3, 7], [3, 3])])).toEqual([]);
    // Half a square is an opening too, straight and slanted.
    expect(found([[3, 3, 5, 3], [5.5, 3, 8, 3], ...path([8, 3], [8, 7], [3, 7], [3, 3])])).toEqual([]);
    expect(found([[10, 4, 12.8, 6.8], [13.2, 7.2, 16, 10], ...path([16, 10], [10, 16], [4, 10], [10, 4])])).toEqual([]);
  });

  it('is not opened by gaps of a hand-drawn wall', () => {
    expect(found([[3, 3, 5, 3], [5.3, 3, 8, 3.1], ...path([8.1, 3.2], [8, 6.9]), ...path([7.8, 7], [3.2, 7.1]), ...path([3, 6.9], [3, 3.2])])).toEqual([[3, 3, 5, 4]]);
  });

  it('keeps two rooms side by side, and a courtyard, areas of their own', () => {
    expect(found([...room(2, 2, 4, 5), ...path([6, 2], [9, 2], [9, 7], [6, 7])])).toEqual([[2, 2, 4, 5], [6, 2, 3, 5]]);
    const yard = sheltersFromWalls(map(), walls([...room(2, 2, 12, 12), ...room(6, 6, 4, 4)]), [], LIMIT);
    expect(yard.rooms).toBe(2);
    expect(inSquares(yard.added)).toContainEqual([6, 6, 4, 4]);
    expect(covered(yard.added).size).toBe(144);
    expect(yard.added).toHaveLength(5);
  });

  it('covers an L with two boxes', () => {
    const added = found(path([2, 2], [10, 2], [10, 6], [6, 6], [6, 12], [2, 12], [2, 2]));
    expect(added).toHaveLength(2);
    expect(added.reduce((n, [, , w, h]) => n + w * h, 0)).toBe(8 * 4 + 4 * 6);
  });

  it('takes the squares of a slanted wall that lie more than half inside', () => {
    const { added } = sheltersFromWalls(map(), walls(path([10, 4], [16, 10], [10, 16], [4, 10], [10, 4])), [], LIMIT);
    const squares = covered(added);
    for (let row = 0; row < 20; row++) {
      for (let col = 0; col < 20; col++) {
        // A wall that halves a square leaves it out.
        const inside = Math.abs(col + 0.5 - 10) + Math.abs(row + 0.5 - 10) < 5.5;
        expect([col, row, squares.has(`${col},${row}`)]).toEqual([col, row, inside]);
      }
    }
  });

  it('takes a square a straight wall runs through by its larger part', () => {
    expect(found(room(3.2, 3.8, 5, 4))).toEqual([[3, 4, 5, 4]]);
  });

  it('needs walls on every side: the map\'s edge closes nothing', () => {
    expect(found(path([0, 5], [6, 5], [6, 10], [0, 10]))).toEqual([]);
    expect(found(room(0, 5, 6, 5))).toEqual([[0, 5, 6, 5]]);
  });
});

it('lies on the squares of a moved grid, and reaches the map\'s edge with the squares there', () => {
  const on = map(20, 20, { gridOffsetX: 15, gridOffsetY: G - 10 });
  const plan = sheltersFromWalls(on, walls(room(3, 3, 5, 4), 15, -10), [], LIMIT);
  expect(inSquares(plan.added, 15, -10)).toEqual([[3, 3, 5, 4]]);
  const corner = sheltersFromWalls(on, [...walls(path([0, 0], [3, 0], [3, 2], [0, 2], [0, 0]))], [], LIMIT);
  expect(corner.added).toEqual([{ x: 0, y: 0, width: 3 * G + 15, height: 2 * G - 10 }]);
});

describe('a map walled all round', () => {
  it('is looked into for its rooms, and its ground stays open', () => {
    const plan = sheltersFromWalls(map(), walls([...room(0, 0, 20, 20), ...room(3, 3, 5, 4), ...room(12, 10, 4, 4)]), [], LIMIT);
    expect(inSquares(plan.added)).toEqual([[3, 3, 5, 4], [12, 10, 4, 4]]);
    expect(shelterPlanText(plan, LIMIT)).toBe('2 areas added. The ground inside the outer wall stays open.');
  });

  it('is one sheltered area where there are none, as in a cave with its pillars', () => {
    const plan = sheltersFromWalls(map(), walls([...room(0.2, 0.3, 19.6, 19.4), ...room(8, 8, 1, 1)]), [], LIMIT);
    expect(plan.wholeMap).toBe('marked');
    expect(covered(plan.added).size).toBe(400);
    expect(shelterPlanText(plan, LIMIT)).toMatch(/^\d areas added\. The whole map is one closed room\.$/);
  });

  it('takes a ragged cave too', () => {
    const around = Array.from({ length: 60 }, (_, i): [number, number] => {
      const a = (i / 60) * 2 * Math.PI;
      const r = 19.8 - (i % 3) * 0.6;
      return [20 + r * Math.cos(a), 20 + r * Math.sin(a)];
    });
    const plan = sheltersFromWalls(map(40), walls(path(...around, around[0])), [], LIMIT);
    expect([plan.wholeMap, plan.leftOut, plan.inPart]).toEqual(['marked', 0, 0]);
    expect(plan.added.length).toBeLessThan(50);
  });
});

describe('the areas there are', () => {
  const street = walls([...room(1, 1, 3, 3), ...room(6, 1, 5, 3), ...room(13, 1, 4, 3)]);
  it('gets nothing twice from a second press, and only what is bare of a room in part sheltered', () => {
    const first = sheltersFromWalls(map(), street, [], LIMIT).added;
    const again = sheltersFromWalls(map(), street, first, LIMIT);
    expect(again.added).toEqual([]);
    expect(shelterPlanText(again, LIMIT)).toBe('Every closed room is sheltered already.');
    expect(inSquares(sheltersFromWalls(map(), street, [{ x: 0, y: 0, width: 8 * G, height: 20 * G }], LIMIT).added)).toEqual([[8, 1, 3, 3], [13, 1, 4, 3]]);
  });

  it('never pass the limit: the largest rooms come first, and the rest is counted', () => {
    const present = [{ x: 900, y: 900, width: 50, height: 50 }];
    const plan = sheltersFromWalls(map(), street, present, 3);
    expect(inSquares(plan.added)).toEqual([[6, 1, 5, 3], [13, 1, 4, 3]]);
    expect(shelterPlanText(plan, 3)).toBe('2 areas added. 1 room left out: a scene holds at most 3 sheltered areas.');
    const full = sheltersFromWalls(map(), street, present, 1);
    expect(full.added).toEqual([]);
    expect(shelterPlanText(full, 1)).toBe('No areas added. 3 rooms left out: a scene holds at most 1 sheltered areas.');
  });

  it('covers a room that needs more than the limit in part, after the others', () => {
    const diamond = path([10, 4], [16, 10], [10, 16], [4, 10], [10, 4]);
    const plan = sheltersFromWalls(map(), walls([...diamond, ...room(1, 1, 2, 2)]), [], 4);
    expect(inSquares(plan.added)[0]).toEqual([1, 1, 2, 2]);
    expect([plan.added.length, plan.inPart, plan.leftOut]).toEqual([4, 1, 0]);
  });
});

it('finds nothing without walls or without a closed room, and says so', () => {
  for (const lines of [[], [[2, 2, 9, 2]]] as Line[][]) {
    expect(shelterPlanText(sheltersFromWalls(map(), walls(lines), [], LIMIT), LIMIT)).toBe('No closed rooms found.');
  }
});

it('works 200 x 200 squares with 5,000 walls off in short turns, with the same answer as in one go', async () => {
  const lines = Array.from({ length: 1250 }, (_, i) => room((i % 36) * 5.5 + 1, Math.floor(i / 36) * 5.5 + 1, 4, 4)).flat();
  const on = map(200);
  const all = walls(lines);
  expect(all).toHaveLength(5000);
  let turns = 0;
  const plan = await sheltersInTurns(async () => { turns++; }, on, all, [], LIMIT);
  // Each turn ends after about 8 ms; the times themselves are measured outside the tests.
  expect(turns).toBeGreaterThan(1);
  expect(plan).toEqual(sheltersFromWalls(on, all, [], LIMIT));
  expect([plan.added.length, plan.leftOut]).toEqual([100, 1150]);
});
