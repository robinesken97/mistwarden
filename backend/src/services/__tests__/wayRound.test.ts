// Added for Mistwarden on 2027-01-01.
/** The way a player's drop takes past walls (services/wayRound.ts), and what a refusal says (doorLocks.ts playerMoveRefused). */

import { waysRound } from '../wayRound';
import { playerMoveRefused, WALL_IN_THE_WAY, wallsStopPlayersOn } from '../doorLocks';
import { cellCentre, type GridFrame } from '../../utils/tokenCentre';
import type { Token } from '../../websocket/shared';
import { moveCoupled } from '../../utils/mounts';
import type { WallSegment, WallType } from '../../types/walls';

type Pt = { x: number; y: number };
const bodyGetsThere = (walls: WallSegment[], on: GridFrame, from: Pt, to: Pt, carried: Pt[] | null) => waysRound(walls, on)([{ from, to, carried }]);
const G = 50;
const frame: GridFrame = { width: 20, height: 20, gridSize: G, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
let n = 0;
/** A segment between two grid corners, counted in squares from the top left. */
const seg = (x1: number, y1: number, x2: number, y2: number, type: WallType = 'wall', extra: Partial<WallSegment> = {}): WallSegment =>
  ({ id: `w${n++}`, x1: x1 * G, y1: y1 * G, x2: x2 * G, y2: y2 * G, type, ...extra });
/** The middle of the square in that column and row from the top left. */
const at = (x: number, y: number) => ({ x: (x + 0.5) * G, y: (y + 0.5) * G });
/** The line x = 5 from top to foot, with this in the square of row 5. */
const split = (...inRow5: WallSegment[]) => [seg(5, 0, 5, 5), ...inRow5, seg(5, 6, 5, 20)];

describe('a player\'s way past walls', () => {
  it.each(['wall', 'window', 'door-closed', 'door-locked'] as const)('is stopped by a %s', (type) => {
    expect(bodyGetsThere(split(seg(5, 5, 5, 6, type)), frame, at(4, 5), at(6, 5), null)).toBe(false);
  });

  it('goes through a gap or round a corner no more than three squares longer than it was carried', () => {
    expect(bodyGetsThere(split(), frame, at(4, 5), at(6, 5), null)).toBe(true);
    const wall = [seg(5, 0, 5, 9)];
    // Down to row 9, past the wall's end, and up again: 2 squares from row 8, 6 from row 6.
    expect(bodyGetsThere(wall, frame, at(4, 8), at(5, 8), null)).toBe(true);
    expect(bodyGetsThere(wall, frame, at(4, 6), at(5, 6), null)).toBe(false);
    // The same drop, carried through the wall on a longer way: 15 squares and 3 more.
    expect(bodyGetsThere(wall, frame, at(4, 6), at(5, 6), [at(1, 6), at(1, 2), at(5, 2)])).toBe(true);
  });

  it('takes the way it was carried, however long, and none through a wall', () => {
    const wall = [seg(5, 0, 5, 15)];
    expect(bodyGetsThere(wall, frame, at(4, 5), at(6, 5), [at(4, 16), at(6, 16)])).toBe(true);
    expect(bodyGetsThere([...wall, seg(5, 15, 5, 20)], frame, at(4, 5), at(6, 5), [at(4, 16), at(6, 16)])).toBe(false);
  });

  it('does not go round off the map', () => {
    expect(bodyGetsThere([seg(5, 0, 5, 20)], frame, at(4, 0), at(5, 0), null)).toBe(false);
  });

  it('lets one that stands on a wall already leave it', () => {
    const centre = { x: 5 * G, y: 10 * G };
    expect(bodyGetsThere([seg(5, 0, 5, 20)], frame, centre, at(7, 10), null)).toBe(true);
    expect(bodyGetsThere([seg(5, 0, 5, 20)], frame, centre, centre, null)).toBe(true);
  });

  it('judges a token between squares by where its centre stands', () => {
    const off = (x: number, y: number) => ({ x: x * G, y: y * G });
    expect(bodyGetsThere(split(), frame, off(4.3, 4.2), off(5.8, 5.1), null)).toBe(true);
    expect(bodyGetsThere([seg(5, 0, 5, 20)], frame, off(4.9, 4.2), off(5.1, 4.2), null)).toBe(false);
  });

  it.each(['hexPointy', 'hexFlat'])('goes from hex to hex (%s)', (gridType) => {
    const hex: GridFrame = { ...frame, gridType };
    const a = cellCentre({ x: 4, y: 10 }, hex);
    const b = cellCentre({ x: 8, y: 10 }, hex);
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const across = (from: number, to: number): WallSegment => ({ id: 'h', type: 'wall', x1: middle.x, x2: middle.x, y1: from, y2: to });
    expect(bodyGetsThere([across(0, 1000)], hex, a, b, null)).toBe(false);
    expect(bodyGetsThere([across(middle.y - 30, middle.y + 30)], hex, a, b, null)).toBe(true);
    expect(bodyGetsThere([across(middle.y - 400, middle.y + 400)], hex, a, b, null)).toBe(false);
  });
});

/** A token at `x`, `y` squares, rows counted up from the foot. */
const tok = (id: string, x: number, y: number, side = 1, extra: Partial<Token> = {}) => ({ id, position: { x, y }, size: { width: side, height: side }, layer: 'token', ...extra }) as Token;
/** A player's move of `id` among these tokens, as the routes ask it. */
const move = (walls: WallSegment[], tokens: Token[], id: string, to: Pt, { rules = {}, carried = null, on = {} }: { rules?: unknown; carried?: Pt[] | null; on?: Partial<GridFrame> } = {}) => {
  const map = { ...frame, ...on, lightingEnabled: true, wallSegments: walls };
  return playerMoveRefused(map, rules, { moved: moveCoupled(tokens, id, to, map).moved, before: tokens, put: new Set([id]), held: id, carried });
};
const STOPPED = WALL_IN_THE_WAY;

describe('a token larger than one square', () => {
  /** A corridor one square wide along row 5 from the foot, open at both ends, its walls `px` outward of the grid's lines. */
  const corridor = (px: number) => [14 - px / G, 15 + px / G].map((y) => seg(5, y, 15, y));

  it.each([0, 3, -3])('goes into a corridor one square wide, stops there and leaves it (walls %i px off the lines)', (px) => {
    for (const row of [5, 4]) {
      expect(move(corridor(px), [tok('bear', 2, row, 2)], 'bear', { x: 8, y: row })).toBeNull();
      expect(move(corridor(px), [tok('bear', 8, row, 2)], 'bear', { x: 10, y: row })).toBeNull();
      expect(move(corridor(px), [tok('bear', 8, row, 2)], 'bear', { x: 17, y: row })).toBeNull();
    }
  });

  it('goes through an open door of one square and not through a shut one', () => {
    expect(move(split(), [tok('bear', 2, 14, 2)], 'bear', { x: 7, y: 14 })).toBeNull();
    expect(move(split(seg(5, 5, 5, 6)), [tok('bear', 2, 14, 2)], 'bear', { x: 7, y: 14 })).toBe(STOPPED);
  });

  it('that grew beside a wall goes back into its own room', () => {
    // It stood at (4, 10), west of the wall on x = 5, and covers the squares on both sides of it now.
    const wall = [seg(5, 0, 5, 20)];
    expect(move(wall, [tok('bear', 4, 10, 2)], 'bear', { x: 1, y: 10 })).toBeNull();
    // The known limit: straddling it, it may leave on the other side as well.
    expect(move(wall, [tok('bear', 4, 10, 2)], 'bear', { x: 7, y: 10 })).toBeNull();
    expect(move(wall, [tok('bear', 2, 10, 2)], 'bear', { x: 7, y: 10 })).toBe(STOPPED);
  });

  it.each([2, 3, 4])('that grew to %i squares a side, or shrank from it, beside a wall moves in its own room', (side) => {
    // West of the wall on x = 5, in the last column; grown, it reaches over the wall, its middle on it or past it.
    const wall = [seg(5, 0, 5, 20)];
    expect(move(wall, [tok('bear', 4, 10, side)], 'bear', { x: 1, y: 10 })).toBeNull();
    expect(move(wall, [tok('bear', 4, 10, side)], 'bear', { x: 4, y: 7 })).toBeNull();
    expect(move(wall, [tok('bear', 4, 10)], 'bear', { x: 1, y: 10 })).toBeNull();
    expect(move(wall, [tok('bear', 4, 10)], 'bear', { x: 5, y: 10 })).toBe(STOPPED);
    // In its own room altogether, it does not reach into the other.
    expect(move(wall, [tok('bear', 5 - side, 10, side)], 'bear', { x: 6, y: 10 })).toBe(STOPPED);
  });

  it('passes no locked door in two drops, alone or under a rider', () => {
    const locked = split(seg(5, 5, 5, 6, 'door-locked'));
    for (const rider of [false, true]) {
      const at = (x: number) => [tok('bear', x, 14, 2), ...(rider ? [tok('hero', x, 14, 1, { mountedOn: 'bear' })] : [])];
      const id = rider ? 'hero' : 'bear';
      for (const rules of [{}, { wallsStopPlayers: false }]) {
        // Onto the door, and on from there.
        expect(move(locked, at(3), id, { x: 4, y: 14 }, { rules })).toBe(STOPPED);
        expect(move(locked, at(4), id, { x: 6, y: 14 }, { rules })).toBe(STOPPED);
      }
    }
  });

  // A locked door on x = 5 across row 5 from the foot. At (4, 4) the middle of a 2 by 2 token lies on its lower end, at (4, 5) on its upper one.
  const door5 = seg(5, 14, 5, 15, 'door-locked');
  const walled = [seg(5, 0, 5, 14), door5, seg(5, 15, 5, 20)];
  const OFF = { wallsStopPlayers: false };

  it.each([4, 5])('that grew with its middle on a locked door moves in its own room (row %i)', (y) => {
    for (const rules of [{}, OFF]) {
      for (const to of [{ x: 1, y }, { x: 3, y: 5 }, { x: 4, y: 9 - y }, { x: 4, y: 8 }]) expect(move(walled, [tok('bear', 4, y, 2)], 'bear', to, { rules })).toBeNull();
      const ridden = [tok('bear', 4, y, 2), tok('hero', 4, y, 1, { mountedOn: 'bear' })];
      expect(move(walled, ridden, 'hero', { x: 1, y }, { rules })).toBeNull();
    }
  });

  it.each([4, 5])('that grew with its middle on a locked door gets through it neither at once nor in two drops (row %i)', (y) => {
    expect(move(walled, [tok('bear', 4, y, 2)], 'bear', { x: 6, y })).toBe(STOPPED);
    expect(move(walled, [tok('bear', 4, y, 2)], 'bear', { x: 6, y: 5 }, { rules: OFF })).toBe(STOPPED);
    // Along the door first, then on.
    expect(move(walled, [tok('bear', 4, 9 - y, 2)], 'bear', { x: 6, y: 5 })).toBe(STOPPED);
    // Back in its room it is stopped at the door as before.
    expect(move(walled, [tok('bear', 3, y, 2)], 'bear', { x: 4, y })).toBe(STOPPED);
    expect(move(walled, [tok('bear', 3, y, 2)], 'bear', { x: 6, y })).toBe(STOPPED);
  });

  it.each([3, 4, 5])('that grew to %i squares a side across a locked door moves on its own side alone', (side) => {
    for (const rules of [{}, OFF]) for (const rider of [false, true]) {
      const grown = (x: number, y: number) => [tok('bear', x, y, side), ...(rider ? [tok('hero', x, y, 1, { mountedOn: 'bear' })] : [])];
      const id = rider ? 'hero' : 'bear';
      for (const y of [4, 5]) {
        expect(move(walled, grown(4, y), id, { x: 7, y: 5 }, { rules })).toBe(STOPPED);
        for (const to of [{ x: 0, y }, { x: 0, y: 5 }, { x: 5 - side, y: 4 }]) expect(move(walled, grown(4, y), id, to, { rules })).toBeNull();
      }
    }
  });

  // Every drop there is, one after another, on a small map that a locked door cuts in two from edge to edge.
  it.each([1, 2, 3, 4, 5])('of %i squares a side never gets to the other side of a locked door, in however many drops', (side) => {
    const small = { width: 12, height: 7 };
    const gate = [{ ...seg(6, 0, 6, 7, 'door-locked') }];
    for (const rules of [{}, OFF]) for (const west of [true, false]) {
      const inOwn = (x: number) => (west ? x < 6 : x >= 6);
      const fitting = (x: number) => (west ? x + side <= 6 : x >= 6 && x + side <= small.width);
      for (const start of west ? [0, 4, 5] : [6, 11]) {
        const seen = new Set([`${start},2`]);
        const open = [{ x: start, y: 2 }];
        for (let at = open.pop(); at; at = open.pop()) {
          for (let x = 0; x <= small.width - side; x++) for (let y = 0; y <= small.height - side; y++) {
            if (seen.has(`${x},${y}`) || move(gate, [tok('bear', at.x, at.y, side)], 'bear', { x, y }, { rules, on: small }) !== null) continue;
            seen.add(`${x},${y}`);
            open.push({ x, y });
          }
        }
        const reached = [...seen].map((key) => key.split(',').map(Number));
        // Where it stood as a small creature is where it shrinks back to: its lower left square.
        expect(reached.filter(([x]) => !inOwn(x))).toEqual([]);
        for (let x = 0; x < small.width; x++) for (let y = 0; y <= small.height - side; y++) if (fitting(x)) expect(seen.has(`${x},${y}`)).toBe(true);
      }
    }
  });

  // A corridor along the squares from 8 on, its walls on both sides, a locked door in the wall on its far side, above or right of it.
  describe.each([3, 4, 5])('of %i squares a side, in a corridor narrower than itself', (side) => {
    it.each([1, 2])('%i wide, moves along it and past a locked door in its wall', (wide) => {
      for (const upright of [true, false]) {
        const line = (at: number, from: number, to: number, type: WallType = 'wall') => (upright ? seg(at, 20 - from, at, 20 - to, type) : seg(from, 20 - at, to, 20 - at, type));
        const walls = [line(8, 0, 20), line(8 + wide, 0, 8), line(8 + wide, 8, 9, 'door-locked'), line(8 + wide, 9, 20)];
        const at = (along: number, over = 8) => (upright ? { x: over, y: along } : { x: along, y: over });
        for (const rules of [{}, OFF]) {
          const go = (from: number, to: number) => move(walls, [tok('bear', at(from).x, at(from).y, side)], 'bear', at(to), { rules });
          for (const from of [1, 4, 7, 8, 9, 12]) for (const to of [1, 4, 7, 8, 9, 12]) expect({ upright, from, to, refused: go(from, to) }).toEqual({ upright, from, to, refused: null });
        }
        // Beside the door it does not leave by it, nor by the squares it has behind it. (With walls stopping nobody the wall next to the door is open to all.)
        expect(move(walls, [tok('bear', at(8).x, at(8).y, side)], 'bear', at(8, 8 + wide))).toBe(STOPPED);
      }
    });

    it.each([1, 2])('%i wide, does not get through a locked door across it', (wide) => {
      for (const upright of [true, false]) {
        const line = (at: number) => (upright ? seg(at, 0, at, 20) : seg(0, 20 - at, 20, 20 - at));
        const door = upright ? seg(8, 10, 8 + wide, 10, 'door-locked') : seg(10, 12, 10, 12 - wide, 'door-locked');
        const at = (along: number) => (upright ? { x: 8, y: along } : { x: along, y: 8 });
        for (const rules of [{}, OFF]) {
          const go = (from: number, to: number) => move([line(8), line(8 + wide), door], [tok('bear', at(from).x, at(from).y, side)], 'bear', at(to), { rules });
          expect([go(0, 10), go(0, 14), go(14, 0)]).toEqual([STOPPED, STOPPED, STOPPED]);
          expect([go(0, 10 - side), go(14, 10)]).toEqual([null, null]);
        }
      }
    });
  });

  it('that grew at the map\'s edge is pulled back onto it in its own room', () => {
    // The last column but one, beside a wall with a locked door on x = 15, rows counted up.
    const edge = [seg(15, 0, 15, 14), seg(15, 14, 15, 15, 'door-locked'), seg(15, 15, 15, 20)];
    for (const rules of [{}, OFF]) {
      expect(move(edge, [tok('bear', 19, 5, 3)], 'bear', { x: 19, y: 9 }, { rules })).toBeNull();
      expect(move(edge, [tok('bear', 19, 5, 3)], 'bear', { x: 10, y: 5 }, { rules })).toBe(STOPPED);
      // No room for it between the door and the edge: it stays for the DM to move.
      const narrow = edge.map((w) => ({ ...w, x1: 19 * G, x2: 19 * G }));
      expect(move(narrow, [tok('bear', 19, 5, 3)], 'bear', { x: 19, y: 5 }, { rules })).toBe(STOPPED);
    }
  });

  it('is one hex on a hex map, and stays on its side of a locked door', () => {
    const gate = [seg(5, 0, 5, 20, 'door-locked')];
    for (const gridType of ['hexPointy', 'hexFlat']) for (const rules of [{}, OFF]) {
      expect(move(gate, [tok('bear', 2, 5, 3)], 'bear', { x: 8, y: 5 }, { rules, on: { gridType } })).toBe(STOPPED);
      expect(move(gate, [tok('bear', 2, 5, 3)], 'bear', { x: 1, y: 7 }, { rules, on: { gridType } })).toBeNull();
    }
  });

  it('has one answer whether its rider or the mount is put down', () => {
    const pair = (x: number) => [tok('horse', x, 5, 2), tok('hero', x, 5, 1, { mountedOn: 'horse' })];
    for (const id of ['horse', 'hero']) {
      // Row 6 alone is open: the horse's upper squares, not the rider's own.
      const upper = [seg(5, 0, 5, 13), seg(5, 14, 5, 20)];
      expect(move(upper, pair(2), id, { x: 7, y: 5 })).toBeNull();
      expect(move([seg(5, 0, 5, 20)], pair(2), id, { x: 7, y: 5 })).toBe(STOPPED);
      // Carried round the wall's far end.
      const long = [seg(5, 8, 5, 20)];
      expect(move(long, pair(2), id, { x: 7, y: 5 })).toBe(STOPPED);
      expect(move(long, pair(2), id, { x: 7, y: 5 }, { carried: [{ x: 2, y: 14 }, { x: 7, y: 14 }] })).toBeNull();
    }
  });

  it('is judged by its hex on a hex map', () => {
    expect(move([seg(5, 0, 5, 20)], [tok('bear', 2, 5, 2)], 'bear', { x: 8, y: 5 }, { on: { gridType: 'hexPointy' } })).toBe(STOPPED);
  });
});

describe('the refusal', () => {
  const secret = (type: WallType = 'door-closed') => seg(5, 5, 5, 6, type, { secret: true });
  const ask = (wall: WallSegment, rules: unknown = {}, extra: Partial<Token> = {}) => move(split(wall), [tok('hero', 4, 14, 1, extra)], 'hero', { x: 6, y: 14 }, { rules });
  const OFF = { wallsStopPlayers: false };

  it('is the same at a wall, a window and any shut door, secret or not, locked or not', () => {
    for (const wall of [seg(5, 5, 5, 6), seg(5, 5, 5, 6, 'window'), seg(5, 5, 5, 6, 'door-closed'), seg(5, 5, 5, 6, 'door-locked'), secret(), secret('door-locked')]) expect(ask(wall)).toBe(STOPPED);
    expect(ask(seg(5, 5, 5, 6, 'door-open'))).toBeNull();
  });

  it('comes at a locked door alone while walls stop nobody, and always on the spirit layer', () => {
    const locked = seg(5, 5, 5, 6, 'door-locked');
    expect(ask(locked, OFF)).toBe(STOPPED);
    for (const wall of [seg(5, 5, 5, 6), secret('door-locked')]) expect(ask(wall, OFF)).toBeNull();
    for (const rules of [{}, OFF]) {
      expect(ask(locked, rules, { layer: 'spirit' })).toBe(STOPPED);
      expect(ask(seg(5, 5, 5, 6), rules, { layer: 'spirit' })).toBeNull();
    }
  });

  it('names the token that is stopped where several are put down, by the one the player put down', () => {
    const tokens = [tok('a', 4, 14, 1, { name: 'Aldra' }), tok('b', 2, 9, 1, { name: 'Brom', mountedOn: 'h' }), tok('h', 2, 9, 2, { name: 'Horse' })];
    const map = { ...frame, lightingEnabled: true, wallSegments: split() };
    const moved = [{ ...tokens[0], position: { x: 6, y: 14 } }, ...[tokens[1], tokens[2]].map((t) => ({ ...t, position: { x: 7, y: 9 } }))];
    expect(playerMoveRefused(map, {}, { moved, before: tokens, put: new Set(['a', 'b']), held: 'a', carried: null })).toBe(`Brom: ${STOPPED}`);
  });

  it('is read only on a map with dynamic lighting, on unless the campaign turned it off', () => {
    expect(wallsStopPlayersOn({ lightingEnabled: true }, {})).toBe(true);
    expect(wallsStopPlayersOn({ lightingEnabled: false }, {})).toBe(false);
    expect(wallsStopPlayersOn({ lightingEnabled: true }, { wallsStopPlayers: false })).toBe(false);
  });
});
