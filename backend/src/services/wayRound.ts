// Added for Mistwarden on 2027-01-01.
/**
 * Whether a body gets from one point of a map to another past the segments that stop it: the walls a player's drop is
 * judged by (services/doorLocks.ts playerMoveRefused, the table rule wallsStopPlayers).
 *
 * A player drags roughly, so a drop stands where the straight line is clear, or the way the token was carried is, or a way
 * from square to square (hex to hex) exists that is no longer than the carried way and WAY_SLACK squares more. Lengths are
 * in squares, a diagonal counting one; on a hex map in hexes. Points are centres in map pixels, touching a segment counts
 * as meeting it, as for a locked door. The way from square to square is a single square's, whatever the token's size:
 * a large creature squeezes through a door (SRD 5.1, Squeezing into a Smaller Space). Which points of a token are asked
 * for is the caller's (doorLocks.ts waysOf): one of them getting there is enough.
 */

import type { WallSegment } from '../types/walls';
import { WallGrid } from '../utils/spatialIndex';
import { cellAt, cellCentre, cellOnMap, isHexGrid, type GridFrame } from '../utils/tokenCentre';
import { segmentCrosses } from './forcedMove';

interface Pt { x: number; y: number }

/** How many squares longer than the carried way a way round may be. */
const WAY_SLACK = 3;
/** The most squares the searches of one drop look at, all its tokens together, so that none holds the map's lock for long. */
// shortcut: a drop whose way round is not found among these is refused; search from both ends if a rough drag through a large maze comes to it.
const WAY_SQUARES_MAX = 10_000;

const SQRT3 = Math.sqrt(3);
const EPS = 1e-6;

/** The squares (hexes) between two points, whole for two centres. */
function squaresBetween(a: Pt, b: Pt, frame: GridFrame): number {
  const dx = (b.x - a.x) / frame.gridSize;
  const dy = (b.y - a.y) / frame.gridSize;
  if (!isHexGrid(frame)) return Math.max(Math.abs(dx), Math.abs(dy));
  const [along, across] = frame.gridType === 'hexFlat' ? [dy, dx] : [dx, dy];
  const r = across / (SQRT3 / 2);
  const q = along - r / 2;
  return (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
}

/** The steps from a cell's centre to its neighbours' centres, in map pixels. */
function stepsOf(frame: GridFrame): Pt[] {
  const g = frame.gridSize;
  if (!isHexGrid(frame)) return [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y]) => ({ x: x * g, y: y * g }));
  const turn = frame.gridType === 'hexFlat' ? Math.PI / 6 : 0;
  return [0, 1, 2, 3, 4, 5].map((i) => ({ x: g * Math.cos(turn + (i * Math.PI) / 3), y: g * Math.sin(turn + (i * Math.PI) / 3) }));
}

/** A point of a token, where it stood and where it is to stand. `carried`: the points it was carried over between the two, null where nobody knows them (an arrow key, a request): the straight line is its way then. */
export interface Way { from: Pt; to: Pt; carried: readonly Pt[] | null }

/** The judge of one drop, for each of its tokens in turn: whether any of a token's ways gets there. `blocking`: the segments that stop a body. */
export function waysRound(blocking: WallSegment[], frame: GridFrame): (ways: readonly Way[]) => boolean {
  let grid: WallGrid | undefined;
  /** The segments within `radius` of a point, and some more. */
  const near = (p: Pt, radius: number) => (grid ??= new WallGrid(blocking, frame.gridSize, frame.width * frame.gridSize, frame.height * frame.gridSize)).query(p.x, p.y, radius + 1);
  const clear = (a: Pt, b: Pt, walls = near({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / 2)) =>
    !walls.some((w) => segmentCrosses(a, b, w));
  const steps = stepsOf(frame);
  let squaresLeft = WAY_SQUARES_MAX;

  /** The straight line is clear, or the way it was carried. */
  const open = ({ from, to, carried }: Way): boolean => (from.x === to.x && from.y === to.y) || !blocking.some((w) => segmentCrosses(from, to, w))
    || (!!carried?.length && [...carried, to].every((p, i) => clear(i === 0 ? from : carried[i - 1], p)));

  /** A way from square to square is, and is short enough. */
  const round = ({ from, to, carried }: Way): boolean => {
    // Nobody stops on a wall, or the next move could leave it on the other side.
    if (!clear(to, to)) return false;
    const way = [from, ...(carried ?? []), to];
    const most = way.reduce((sum, p, i) => (i === 0 ? 0 : sum + squaresBetween(way[i - 1], p, frame)), 0) + WAY_SLACK + EPS;

    const length = new Map<number, number>();
    // The cells to go on from, by half squares of the shortest way through each, the last found first: straight for the end while that is open.
    const next: Array<Array<{ key: number; at: Pt; spent: number }>> = [];
    /** Go on to the cell at `p` from `a`, where that is on the map, no longer than a way there already, not too long and clear. */
    const go = (a: Pt, p: Pt, spent: number, walls: () => WallSegment[]) => {
      const cell = cellAt(p, frame);
      if (!cellOnMap(cell, frame)) return;
      const at = cellCentre(cell, frame);
      const total = spent + squaresBetween(a, at, frame);
      const through = total + squaresBetween(at, to, frame);
      const key = cell.x * 100_000 + cell.y;
      if (through > most || total >= (length.get(key) ?? Infinity) - EPS || !clear(a, at, walls())) return;
      length.set(key, total);
      (next[Math.floor(through * 2 + EPS)] ??= []).push({ key, at, spent: total });
    };
    // One that stands on a wall already (the DM put it there, or drew the wall) may leave it.
    const around = near(from, frame.gridSize * 1.5).filter((w) => !segmentCrosses(from, from, w));
    const own = cellCentre(cellAt(from, frame), frame);
    for (const s of [{ x: 0, y: 0 }, ...steps]) go(from, { x: own.x + s.x, y: own.y + s.y }, 0, () => around);
    for (let i = 0; i < next.length; i++) {
      for (let cell = next[i]?.pop(); cell; cell = next[i].pop()) {
        const { key, at, spent } = cell;
        // Reached by a shorter way since it was put here.
        if (length.get(key)! < spent) continue;
        if (squaresLeft-- <= 0) return false;
        const left = squaresBetween(at, to, frame);
        if (left <= 1.5 && spent + left <= most && clear(at, to)) return true;
        let walls: WallSegment[] | undefined;
        for (const s of steps) go(at, { x: at.x + s.x, y: at.y + s.y }, spent, () => (walls ??= near(at, frame.gridSize)));
      }
    }
    return false;
  };

  return (ways) => ways.some(open) || ways.some(round);
}
