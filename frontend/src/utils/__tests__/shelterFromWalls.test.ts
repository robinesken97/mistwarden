// Added for Mistwarden on 2027-01-01.
/** Which rooms walls close in, and the boxes that shelter them. Walls are given in squares; a square is 50 map pixels. */

import { describe, expect, it } from 'vitest';
import { shelterPlanText, sheltersFromWalls, sheltersInTurns, type RoomBox, type RoomMap, type RoomWall, type ShelterToo } from '../shelterFromWalls';

const G = 50;
const LIMIT = 100;
const map = (width = 20, height = width, more: Partial<RoomMap> = {}): RoomMap => ({ width, height, gridSize: G, ...more });
type Line = [number, number, number, number, string?];
const walls = (lines: Line[], ox = 0, oy = 0): RoomWall[] => lines.map(([x1, y1, x2, y2, type = 'wall']) => ({ x1: x1 * G + ox, y1: y1 * G + oy, x2: x2 * G + ox, y2: y2 * G + oy, type: type.replace('secret ', ''), ...(type.startsWith('secret') && { secret: true }) }));
const path = (...points: Array<[number, number]>): Line[] => points.slice(1).map((p, i) => [...points[i], ...p] as Line);
const room = (x: number, y: number, w: number, h: number): Line[] => path([x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]);
/** A room with a door of this kind in the middle of its top wall. */
const house = (x: number, y: number, w: number, h: number, door = 'door-closed'): Line[] =>
  [[x, y, x + w / 2 - 0.5, y], [x + w / 2 - 0.5, y, x + w / 2 + 0.5, y, door], [x + w / 2 + 0.5, y, x + w, y], ...path([x + w, y], [x + w, y + h], [x, y + h], [x, y])];
const plan = (lines: Line[], on = map(), ...rest: [present?: readonly RoomBox[], limit?: number, too?: ShelterToo]) => sheltersFromWalls(on, walls(lines), rest[0] ?? [], rest[1] ?? LIMIT, rest[2]);
const inSquares = (boxes: readonly RoomBox[], ox = 0, oy = 0) => boxes.map((b) => [(b.x - ox) / G, (b.y - oy) / G, b.width / G, b.height / G]);
const found = (lines: Line[], on = map()) => inSquares(sheltersFromWalls(on, walls(lines), [], LIMIT).added);
/** The half squares the boxes cover, each of them once. */
function covered(boxes: readonly RoomBox[]): Set<string> {
  const squares = inSquares(boxes).map((b) => b.map((v) => 2 * v)).flatMap(([x, y, w, h]) => Array.from({ length: w * h }, (_, i) => `${x + (i % w)},${y + Math.floor(i / w)}`));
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
    const drawn = plan([[3, 3, 5, 3], [5.3, 3, 8, 3.1], ...path([8.1, 3.2], [8, 6.9]), ...path([7.8, 7], [3.2, 7.1]), ...path([3, 6.9], [3, 3.2])]);
    expect(drawn.rooms).toBe(1);
    // Half squares along a crooked wall may be missing.
    expect(inSquares(drawn.added)[0]).toEqual([3, 3.5, 5, 3.5]);
  });

  it('keeps two rooms side by side areas of their own', () => {
    expect(found([...room(2, 2, 4, 5), ...path([6, 2], [9, 2], [9, 7], [6, 7])])).toEqual([[2, 2, 4, 5], [6, 2, 3, 5]]);
  });

  it('covers an L with two boxes', () => {
    const added = found(path([2, 2], [10, 2], [10, 6], [6, 6], [6, 12], [2, 12], [2, 2]));
    expect(added).toHaveLength(2);
    expect(added.reduce((n, [, , w, h]) => n + w * h, 0)).toBe(8 * 4 + 4 * 6);
  });

  it('leaves out what lies past a slanted wall, and takes half squares up to it', () => {
    const { added } = plan(path([10, 4], [16, 10], [10, 16], [4, 10], [10, 4]));
    for (const [x, y, w, h] of inSquares(added)) {
      for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) expect(Math.abs(cx - 10) + Math.abs(cy - 10)).toBeLessThanOrEqual(6);
    }
    // 288 half squares of ground, 48 of them cut by the wall.
    expect(covered(added).size).toBe(240);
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
  // Its walls end 15 px left of a line, so its last half square does.
  const corner = sheltersFromWalls(on, [...walls(path([0, 0], [3, 0], [3, 2], [0, 2], [0, 0]))], [], LIMIT);
  expect(corner.added).toEqual([{ x: 0, y: 0, width: 2.5 * G + 15, height: 2 * G - 10 }]);
});

describe('a map walled all round', () => {
  it('is looked into for its rooms, and its ground stays open', () => {
    const plan = sheltersFromWalls(map(), walls([...room(0, 0, 20, 20), ...room(3, 3, 5, 4), ...room(12, 10, 4, 4)]), [], LIMIT);
    expect(inSquares(plan.added)).toEqual([[3, 3, 5, 4], [12, 10, 4, 4]]);
    expect(shelterPlanText(plan, LIMIT)).toBe('2 areas added. 1 yard with buildings left out, open to the sky.');
  });

  it('is one sheltered area where there are none, as in a cave with its pillars', () => {
    const plan = sheltersFromWalls(map(), walls([...room(0.2, 0.3, 19.6, 19.4), ...room(8, 8, 1, 1)]), [], LIMIT);
    expect(plan.wholeMap).toBe(true);
    expect(inSquares(plan.added)).toEqual([[0.5, 0.5, 19, 19]]);
    expect(shelterPlanText(plan, LIMIT)).toMatch(/^1 area added\. The whole map is one closed room\.$/);
  });

  it('takes a ragged cave too', () => {
    const around = Array.from({ length: 60 }, (_, i): [number, number] => {
      const a = (i / 60) * 2 * Math.PI;
      const r = 19.8 - (i % 3) * 0.6;
      return [20 + r * Math.cos(a), 20 + r * Math.sin(a)];
    });
    const plan = sheltersFromWalls(map(40), walls(path(...around, around[0])), [], LIMIT);
    expect([plan.wholeMap, plan.leftOut, plan.inPart]).toEqual([true, 0, 0]);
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

/** Where the server asks whether a player sees a half square (backend services/sceneWeather.ts seesCell): its middle and near its corners, each from up to 2 px further out. */
const spots = (boxes: readonly RoomBox[], on: RoomMap): Array<[number, number]> => {
  const half = on.gridSize / 2;
  const near = (Math.max(2.5, half * 0.1) - 2) / half;
  return boxes.flatMap((b) => Array.from({ length: Math.round((b.width * b.height) / half ** 2) }, (_, i) => {
    const across = Math.round(b.width / half);
    const [x, y] = [b.x + (i % across) * half, b.y + Math.floor(i / across) * half];
    return [[0.5, 0.5], [near, near], [1 - near, near], [near, 1 - near], [1 - near, 1 - near]].map(([dx, dy]): [number, number] => [x + dx * half, y + dy * half]);
  }).flat());
};

describe('walls off the grid', () => {
  it.each([
    [5.4, [5.5, 5.5, 5.5, 4.5]], [5.04, [5.5, 5.5, 5.5, 4.5]], [5.008, [5, 5, 6, 5]], [5.2, [5.5, 5.5, 5.5, 4.5]], [5.6, [6, 6, 5.5, 4.5]], [4.96, [5, 5, 6, 4.9]],
  ] as Array<[number, number[]]>)('at %f give an area that ends within them', (at, box) => {
    expect(plan(room(at, at, 6, 5)).added).toHaveLength(1);
    const [[x, y, w, h]] = found(room(at, at, 6, 5));
    expect([x, y]).toEqual(box.slice(0, 2));
    // Never past the wall's own line by more than the server can tell, and less than half a square short of it.
    for (const [end, wall] of [[x + w, at + 6], [y + h, at + 5]]) {
      expect(end).toBeLessThanOrEqual(wall + 0.01);
      expect(end).toBeGreaterThan(wall - 0.55);
    }
  });

  it('give nobody outside a dry place to see, slanted ones neither', () => {
    const corners: Array<[number, number]> = [[3.3, 4.7], [12.6, 2.2], [16.4, 9.1], [11.3, 15.8], [5.2, 13.4]];
    const { added } = plan(path(...corners, corners[0]));
    expect(added.length).toBeGreaterThan(1);
    const seen = spots(added, map());
    expect(seen.length).toBeGreaterThan(1000);
    for (const [x, y] of seen) {
      // On the inner side of every wall of this convex room.
      const past = corners.map(([ax, ay], i) => {
        const [bx, by] = corners[(i + 1) % corners.length];
        return ((y / G - ay) * (bx - ax) - (x / G - ax) * (by - ay)) / Math.hypot(bx - ax, by - ay);
      });
      expect(Math.min(...past)).toBeGreaterThan(0);
    }
  });
});

describe('a room behind a secret door', () => {
  const cellar = house(13, 13, 4, 4, 'secret door-closed');
  it.each(['secret door-closed', 'secret door-locked'])('is left out and named where it stands by itself (%s), and added when asked for', (door) => {
    const lines = [...house(2, 2, 5, 4), ...house(13, 13, 4, 4, door)];
    const first = plan(lines);
    expect(inSquares(first.added)).toEqual([[2, 2, 5, 4]]);
    expect(shelterPlanText(first, LIMIT)).toBe('1 area added. 1 room behind secret doors left out.');
    expect(inSquares(plan(lines, map(), first.added, LIMIT, { secret: true }).added)).toEqual([[13, 13, 4, 4]]);
  });

  it('is a room like others once its door is open or known, or has another way in', () => {
    expect(found(house(13, 13, 4, 4, 'secret door-open'))).toEqual([[13, 13, 4, 4]]);
    expect(found(house(13, 13, 4, 4))).toEqual([[13, 13, 4, 4]]);
    expect(found([...house(13, 13, 4, 4, 'secret door-closed').slice(0, 4), [13, 17, 14, 17, 'window'], [14, 17, 17, 17], [13, 17, 13, 13]])).toEqual([[13, 13, 4, 4]]);
  });

  it('hides the rooms behind it too', () => {
    // The second one is reached through the first alone.
    const second: Line[] = [[13, 17, 14, 17], [14, 17, 15, 17, 'door-closed'], [15, 17, 17, 17], ...path([17, 17], [17, 19], [13, 19], [13, 17])];
    const both = plan([...cellar.filter(([, y1, , y2]) => y1 !== 17 || y2 !== 17), ...second]);
    expect([both.added.length, both.secret]).toEqual([0, 2]);
  });

  it('leaves no hole in a house: its ground goes with the room around it, or whose corner it takes', () => {
    // In the middle of a hall, and in the corner of one.
    expect(found([...house(2, 2, 12, 9), ...house(6, 5, 4, 3, 'secret door-closed')])).toEqual([[2, 2, 12, 9]]);
    expect(found([...house(2, 2, 12, 9), [11, 11, 11, 9], [11, 9, 11, 8, 'secret door-closed'], [11, 8, 14, 8]])).toEqual([[2, 2, 12, 9]]);
    // Between two rooms of a house, with a side of its own to the outside.
    const wing: Line[] = [...house(2, 2, 5, 5), ...house(10, 2, 5, 5), [7, 2, 10, 2], [7, 7, 10, 7]];
    expect(plan(wing.map((l): Line => (l[0] === 7 && l[2] === 7 ? [l[0], l[1], l[2], l[3], 'secret door-closed'] : l))).secret).toBe(1);
  });

  it('is left out where it reaches out of the house, and its wall is then as the outer walls are', () => {
    const closet: Line[] = [[8.4, 4, 11.4, 4], [11.4, 4, 11.4, 6], [11.4, 6, 8.4, 6]];
    const cut = [...house(2.4, 2, 6, 6).filter(([x1, , x2]) => x1 !== 8.4 || x2 !== 8.4), [8.4, 2, 8.4, 4.5], [8.4, 4.5, 8.4, 5.5, 'secret door-closed'], [8.4, 5.5, 8.4, 8], ...closet] as Line[];
    const first = plan(cut);
    expect(first.secret).toBe(1);
    expect(inSquares(first.added)).toEqual([[2.5, 2, 5.5, 6]]);
    // Added later, no dry strip along it shows in the hall.
    expect(inSquares(plan(cut, map(), first.added, LIMIT, { secret: true }).added)).toEqual([[8.5, 4, 2.5, 2]]);
  });

  it('is one area when added, with a pillar in it too', () => {
    const hall = [...house(10, 2, 8, 8, 'secret door-closed'), ...room(13.25, 5.25, 1.5, 1.5)];
    expect(inSquares(plan(hall, map(), [], LIMIT, { secret: true }).added)).toEqual([[10, 2, 8, 8]]);
  });

  it('is the only one left out on a storey without a way outside', () => {
    // Three rooms in a row: a door between the first two, a secret one to the third.
    const row: Line[] = [...path([2, 2], [14, 2], [14, 6], [2, 6], [2, 2]), [6, 2, 6, 3], [6, 3, 6, 4, 'door-closed'], [6, 4, 6, 6], [10, 2, 10, 3], [10, 3, 10, 4, 'secret door-closed'], [10, 4, 10, 6]];
    const first = plan(row);
    expect([inSquares(first.added), first.secret]).toEqual([[[2, 2, 4, 4], [6, 2, 4, 4]], 1]);
    expect(inSquares(plan(row, map(), first.added, LIMIT, { secret: true }).added)).toEqual([[10, 2, 4, 4]]);
  });
});

describe('pillars in a hall', () => {
  const pillars = (n: number): Line[] => Array.from({ length: n }, (_, i) => room(3.3 + (i % 10) * 2.7, 3.2 + Math.floor(i / 10) * 4.1, 1, 1)).flat();
  it.each([0, 6, 40])('%i of them leave it one area', (n) => {
    const hall = plan([...house(1, 1, 30, 20), ...pillars(n)], map(34, 24));
    expect(inSquares(hall.added)).toEqual([[1, 1, 30, 20]]);
    expect(hall.rooms).toBe(1);
  });

  it('a larger room, or a small one with a door, is none of them', () => {
    expect(plan([...house(1, 1, 30, 20), ...room(8, 8, 3, 3)], map(34, 24)).yards).toBe(1);
    expect(plan([...house(1, 1, 30, 20), ...house(8, 8, 1, 1)], map(34, 24)).yards).toBe(1);
  });
});

describe('a walled yard', () => {
  const houses: Line[] = Array.from({ length: 9 }, (_, i) => house(4 + (i % 3) * 8, 4 + Math.floor(i / 3) * 8, 5, 4)).flat();
  const yard = [...house(1, 1, 28, 27), ...houses];
  const on = map(30);
  it('with houses in it is open sky: they are added and the yard is named', () => {
    const first = plan(yard, on);
    expect(first.added).toHaveLength(9);
    expect(inSquares(first.added)).toContainEqual([4, 4, 5, 4]);
    expect(shelterPlanText(first, LIMIT)).toBe('9 areas added. 1 yard with buildings left out, open to the sky.');
    // Asked for, it is one area over all of them.
    const all = plan(yard, on, first.added, LIMIT, { yards: true });
    expect(inSquares(all.added)).toEqual([[1, 1, 28, 27]]);
    const again = plan(yard, on, first.added);
    expect(shelterPlanText(again, LIMIT)).toBe('Every other closed room is sheltered already. 1 yard with buildings left out, open to the sky.');
  });

  it('without a gate too, and a secret room in one of its houses is no hole there', () => {
    const closed = plan([...room(1, 1, 28, 27), ...houses, [7, 6, 9, 6], [7, 6, 7, 7, 'secret door-closed'], [7, 7, 7, 8]], on);
    expect([closed.added.length, closed.yards, closed.secret]).toEqual([9, 1, 0]);
  });

  it('is none where a passage leads around rooms', () => {
    const inn = plan([...house(2, 2, 14, 10), ...house(4, 4, 10, 6)]);
    expect([inn.yards, inn.rooms]).toEqual([0, 2]);
  });
});
