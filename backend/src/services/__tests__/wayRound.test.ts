// Added for Mistwarden on 2027-01-01.
/** The way a player's drop takes past walls (services/wayRound.ts), and what a refusal says (doorLocks.ts playerMoveRefused). */

import { waysRound } from '../wayRound';
import { playerMoveRefused, WAY_BLOCKED, wallsStopPlayersOn } from '../doorLocks';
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
const STOPPED = { refused: WAY_BLOCKED, doors: [] };

describe('a token of an even size', () => {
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
    expect(move(split(seg(5, 5, 5, 6)), [tok('bear', 2, 14, 2)], 'bear', { x: 7, y: 14 })).toEqual(STOPPED);
  });

  it('that grew beside a wall goes back into its own room', () => {
    // It stood at (4, 10), west of the wall on x = 5, and covers the squares on both sides of it now.
    const wall = [seg(5, 0, 5, 20)];
    expect(move(wall, [tok('bear', 4, 10, 2)], 'bear', { x: 1, y: 10 })).toBeNull();
    // The known limit: straddling it, it may leave on the other side as well.
    expect(move(wall, [tok('bear', 4, 10, 2)], 'bear', { x: 7, y: 10 })).toBeNull();
    expect(move(wall, [tok('bear', 2, 10, 2)], 'bear', { x: 7, y: 10 })).toEqual(STOPPED);
  });

  it('has one answer whether its rider or the mount is put down', () => {
    const pair = (x: number) => [tok('horse', x, 5, 2), tok('hero', x, 5, 1, { mountedOn: 'horse' })];
    for (const id of ['horse', 'hero']) {
      // Row 6 alone is open: the horse's upper squares, not the rider's own.
      const upper = [seg(5, 0, 5, 13), seg(5, 14, 5, 20)];
      expect(move(upper, pair(2), id, { x: 7, y: 5 })).toBeNull();
      expect(move([seg(5, 0, 5, 20)], pair(2), id, { x: 7, y: 5 })).toEqual(STOPPED);
      // Carried round the wall's far end.
      const long = [seg(5, 8, 5, 20)];
      expect(move(long, pair(2), id, { x: 7, y: 5 })).toEqual(STOPPED);
      expect(move(long, pair(2), id, { x: 7, y: 5 }, { carried: [{ x: 2, y: 14 }, { x: 7, y: 14 }] })).toBeNull();
    }
  });

  it('is judged by its hex on a hex map', () => {
    expect(move([seg(5, 0, 5, 20)], [tok('bear', 2, 5, 2)], 'bear', { x: 8, y: 5 }, { on: { gridType: 'hexPointy' } })).toEqual(STOPPED);
  });
});

describe('the refusal', () => {
  const secret = (type: WallType = 'door-closed') => seg(5, 5, 5, 6, type, { secret: true });
  const ask = (wall: WallSegment, rules: unknown = {}, extra: Partial<Token> = {}) => move(split(wall), [tok('hero', 4, 14, 1, extra)], 'hero', { x: 6, y: 14 }, { rules });
  const OFF = { wallsStopPlayers: false };

  it('is the same at a wall, a window and a secret door, locked or not, and names each shut door a player is sent as one', () => {
    for (const wall of [seg(5, 5, 5, 6), seg(5, 5, 5, 6, 'window'), secret(), secret('door-locked')]) expect(ask(wall)).toEqual(STOPPED);
    for (const type of ['door-closed', 'door-locked'] as const) {
      const door = seg(5, 5, 5, 6, type);
      expect(ask(door)).toEqual({ refused: WAY_BLOCKED, doors: [door] });
    }
    expect(ask(seg(5, 5, 5, 6, 'door-open'))).toBeNull();
  });

  it('is a locked door\'s alone while walls stop nobody, and always on the spirit layer', () => {
    const locked = seg(5, 5, 5, 6, 'door-locked');
    const atDoor = { refused: WAY_BLOCKED, doors: [locked] };
    expect(ask(locked, OFF)).toEqual(atDoor);
    expect(ask(seg(5, 5, 5, 6), OFF)).toBeNull();
    for (const rules of [{}, OFF]) {
      expect(ask(locked, rules, { layer: 'spirit' })).toEqual(atDoor);
      expect(ask(seg(5, 5, 5, 6), rules, { layer: 'spirit' })).toBeNull();
    }
  });

  it('is read only on a map with dynamic lighting, on unless the campaign turned it off', () => {
    expect(wallsStopPlayersOn({ lightingEnabled: true }, {})).toBe(true);
    expect(wallsStopPlayersOn({ lightingEnabled: false }, {})).toBe(false);
    expect(wallsStopPlayersOn({ lightingEnabled: true }, { wallsStopPlayers: false })).toBe(false);
  });
});
