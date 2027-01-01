// Added for Mistwarden on 2027-01-01.
/** The way a player's drop takes past walls (services/wayRound.ts), and what a refusal says (doorLocks.ts moveJudge). */

import { waysRound } from '../wayRound';
import { DOOR_LOCKED, moveJudge, WAY_BLOCKED, wallsStopPlayersOn } from '../doorLocks';
import { cellCentre, tokenCentre, type GridFrame } from '../../utils/tokenCentre';
import type { WallSegment, WallType } from '../../types/walls';

type Pt = { x: number; y: number };
const bodyGetsThere = (walls: WallSegment[], on: GridFrame, from: Pt, to: Pt, carried: Pt[] | null) => waysRound(walls, on)(from, to, carried);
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

  it('takes a large token through an open door of one square, judged by its centre', () => {
    const large = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 2, height: 2 } }, frame);
    // Rows count up from the foot: row 14 is the door's.
    expect(bodyGetsThere(split(), frame, large(2, 14), large(6, 14), null)).toBe(true);
    expect(bodyGetsThere(split(seg(5, 5, 5, 6)), frame, large(2, 14), large(6, 14), null)).toBe(false);
    // Its centre may not end on the wall, or it would leave on the other side.
    expect(bodyGetsThere(split(), frame, large(2, 10), large(4, 10), null)).toBe(false);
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

describe('the refusal', () => {
  const secret = (type: WallType = 'door-closed') => seg(5, 5, 5, 6, type, { secret: true });
  const ask = (wall: WallSegment, wallsStop = true) => moveJudge(split(wall), frame, wallsStop)(at(4, 5), at(6, 5), null);

  it('is the same at a wall, a window, a shut door and a secret door, locked or not', () => {
    for (const wall of [seg(5, 5, 5, 6), seg(5, 5, 5, 6, 'window'), seg(5, 5, 5, 6, 'door-closed'), secret(), secret('door-locked')]) {
      expect(ask(wall)).toEqual({ refused: WAY_BLOCKED });
    }
    expect(ask(seg(5, 5, 5, 6, 'door-open'))).toBeNull();
  });

  it('is the locked door\'s own at one, and the only one while walls stop nobody', () => {
    const locked = seg(5, 5, 5, 6, 'door-locked');
    expect(ask(locked)).toEqual({ refused: DOOR_LOCKED, door: locked });
    expect(ask(locked, false)).toEqual({ refused: DOOR_LOCKED, door: locked });
    expect(ask(seg(5, 5, 5, 6), false)).toBeNull();
  });

  it('is read only on a map with dynamic lighting, on unless the campaign turned it off', () => {
    expect(wallsStopPlayersOn({ lightingEnabled: true }, {})).toBe(true);
    expect(wallsStopPlayersOn({ lightingEnabled: false }, {})).toBe(false);
    expect(wallsStopPlayersOn({ lightingEnabled: true }, { wallsStopPlayers: false })).toBe(false);
  });
});
