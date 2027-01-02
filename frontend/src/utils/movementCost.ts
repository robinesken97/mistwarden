// Added for Mistwarden on 2026-12-14 (C-p08).
// ============================================
// Movement on a grid: what a move costs, and the turn's budget
// (SRD 5.1, Movement and Position: Difficult Terrain, Climbing and Swimming,
// Being Prone; Actions in Combat: Dash; Falling).
//
// The same file, byte for byte, in backend/src/utils and frontend/src/utils
// (visionParity.test.ts). The server counts the feet a combatant moved on its
// turn with it and refuses a move past the speed (services/movement.ts); the
// measure tool draws the same costs square by square, so the two never
// disagree. Both only while the campaign's `automation.movement` is on
// (movementRule).
//
// Cells are grid squares as token positions count them: x from the left, y
// from the bottom. A token's footprint is its size in squares from there.
// On a hex map (`MoveRules.hex`) they are hexes: a step goes to one of six
// neighbours, none is a diagonal, and a token of any size stands on one.
// ============================================

import { cellCentre, cellOnMap, hexDistance, hexLine, hexNeighbours, isHexGrid, type GridFrame } from './tokenCentre';

export interface Cell {
  x: number;
  y: number;
}

export interface MoveRules {
  feetPerSquare: number;
  /** flat: every diagonal one square (5E); alternating: every second diagonal two (Fantasy d20). */
  diagonalRule?: 'flat' | 'alternating';
  /** The map's difficult squares (difficultCellSet). */
  difficult: ReadonlySet<string>;
  /**
   * Squares where each foot costs more than difficult terrain's 2, by cellKey: the feet a foot costs there (Plant
   * Growth, Wall of Thorns: 4; utils/areaGeometry.ts areaMovementCosts). Not added to difficult terrain: the dearer counts.
   */
  costly?: ReadonlyMap<string, number>;
  /** The moving token's size in squares; 1 by 1 when missing. */
  size?: { width: number; height: number } | null;
  /**
   * Climbing or swimming without a climbing or swimming speed: each foot costs 1 extra foot, added to what difficult
   * terrain costs (moveMultiplier). The caller decides it (moveIsSlowed).
   */
  slowed?: boolean;
  /** Squares the move may not pass, by cellKey: the spaces of foes near the mover's own size (moveSpaces.ts). */
  blocked?: ReadonlySet<string>;
  /** The map's walls (wallSteps): a diagonal step past a wall corner counts two squares. */
  walls?: WallSteps;
  /** The map's frame where its grid is of hexes. */
  hex?: GridFrame;
}

/** A wall as it stands in the way: its two ends in map pixels. */
export interface Barrier { x1: number; y1: number; x2: number; y2: number }

/** What the walls do to one step of a token of this size (on a hex map: on its one hex). */
export interface WallSteps {
  /** The line from the middle of one square to that of the next meets a wall. */
  crosses(from: Cell, to: Cell, size: MoveRules['size']): boolean;
  /**
   * A diagonal step past a wall corner: one of the two ways round it, by either square beside it, meets a wall and the
   * other does not (SRD 5.1, Playing on a Grid: "Diagonal movement can't cross the corner of a wall"). Where both meet one
   * the wall runs between the squares, and this says nothing of it. Only a wall that has a corner (wallCorners) within half
   * a square of the grid point the step passes counts: one that merely runs by, slanted or curved, is none.
   */
  cuts(from: Cell, to: Cell, size: MoveRules['size']): boolean;
}

/** The walls looked up by tiles of this many squares. */
const WALL_TILE = 8;
/** Two wall segments that meet and bend less than this are one wall running on (a curve drawn in short pieces). */
const WALL_BEND_COS = Math.cos((40 * Math.PI) / 180);

/** Each wall's ends where it stops or turns: an end that nothing goes on from, a bend of 40 degrees or more, a junction of three. */
function wallCorners(walls: readonly Barrier[]): Map<Barrier, Array<{ x: number; y: number }>> {
  const joints = new Map<string, Array<{ wall: Barrier; x: number; y: number; dx: number; dy: number }>>();
  for (const w of walls) {
    for (const [x, y, ox, oy] of [[w.x1, w.y1, w.x2, w.y2], [w.x2, w.y2, w.x1, w.y1]]) {
      const length = Math.hypot(ox - x, oy - y) || 1;
      const key = `${Math.round(x)},${Math.round(y)}`;
      const end = { wall: w, x, y, dx: (ox - x) / length, dy: (oy - y) / length };
      const there = joints.get(key);
      if (there) there.push(end);
      else joints.set(key, [end]);
    }
  }
  const corners = new Map<Barrier, Array<{ x: number; y: number }>>();
  for (const ends of joints.values()) {
    // Running on, the other segment leaves the way this one did not come: their directions point apart.
    if (ends.length === 2 && ends[0].dx * ends[1].dx + ends[0].dy * ends[1].dy < -WALL_BEND_COS) continue;
    for (const { wall, x, y } of ends) corners.set(wall, [...(corners.get(wall) ?? []), { x, y }]);
  }
  return corners;
}

export function wallSteps(walls: readonly Barrier[], frame: GridFrame): WallSteps {
  const tile = frame.gridSize * WALL_TILE;
  const tiles = new Map<string, Barrier[]>();
  const over = (x1: number, y1: number, x2: number, y2: number, see: (key: string) => boolean): boolean => {
    for (let x = Math.floor(Math.min(x1, x2) / tile); x <= Math.floor(Math.max(x1, x2) / tile); x++) {
      for (let y = Math.floor(Math.min(y1, y2) / tile); y <= Math.floor(Math.max(y1, y2) / tile); y++) if (see(`${x},${y}`)) return true;
    }
    return false;
  };
  for (const w of walls) {
    over(w.x1, w.y1, w.x2, w.y2, (key) => {
      const there = tiles.get(key);
      if (there) there.push(w);
      else tiles.set(key, [w]);
      return false;
    });
  }
  const corners = wallCorners(walls);
  const meets = (a: Cell, b: Cell, only?: (w: Barrier) => boolean): boolean => {
    const p = cellCentre(a, frame);
    const q = cellCentre(b, frame);
    const [rx, ry] = [q.x - p.x, q.y - p.y];
    return over(p.x, p.y, q.x, q.y, (key) => tiles.get(key)?.some((w) => {
      if (only && !only(w)) return false;
      const [sx, sy] = [w.x2 - w.x1, w.y2 - w.y1];
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-9) return false;
      const t = ((w.x1 - p.x) * sy - (w.y1 - p.y) * sx) / den;
      const u = ((w.x1 - p.x) * ry - (w.y1 - p.y) * rx) / den;
      return t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9;
    }) === true);
  };
  /** Whether `test` holds for any square of the token's footprint, taken from its first one. */
  const hex = isHexGrid(frame);
  const any = (size: MoveRules['size'], test: (dx: number, dy: number) => boolean): boolean => {
    if (hex) return test(0, 0);
    for (let dx = 0; dx < Math.max(1, Math.ceil(size?.width ?? 1)); dx++) {
      for (let dy = 0; dy < Math.max(1, Math.ceil(size?.height ?? 1)); dy++) if (test(dx, dy)) return true;
    }
    return false;
  };
  const moved = (c: Cell, dx: number, dy: number): Cell => ({ x: c.x + dx, y: c.y + dy });
  return {
    crosses: (from, to, size) => tiles.size > 0 && any(size, (dx, dy) => meets(moved(from, dx, dy), moved(to, dx, dy))),
    cuts: (from, to, size) => !hex && tiles.size > 0 && from.x !== to.x && from.y !== to.y && any(size, (dx, dy) => {
      const [a, b] = [moved(from, dx, dy), moved(to, dx, dy)];
      const [p, q] = [cellCentre(a, frame), cellCentre(b, frame)];
      // The grid point passed lies half way between the two squares' middles.
      const near = (w: Barrier) => corners.get(w)?.some((c) => Math.hypot(c.x - (p.x + q.x) / 2, c.y - (p.y + q.y) / 2) <= frame.gridSize / 2 + 1e-6) === true;
      const by = (side: Cell) => meets(a, side, near) || meets(side, b, near);
      return by({ x: b.x, y: a.y }) !== by({ x: a.x, y: b.y });
    }),
  };
}

/** The kind of a move, by the speed it uses (TurnEconomy.moving; SRD 5.1, Using Different Speeds). No value: not chosen, which is not the same as walking. */
export const MOVE_MODES = ['walk', 'climb', 'swim', 'fly', 'burrow'] as const;
export type MoveMode = (typeof MOVE_MODES)[number];

/**
 * Whether each foot costs 1 extra: crawling, which is all a prone creature can do, squeezing through a space one size
 * smaller, or climbing or swimming without the speed for it (SRD 5.1, Climbing, Swimming, Crawling; Being Prone; Squeezing
 * into a Smaller Space). `conditions`: the mover's token's. Two of them at once still cost 1 extra.
 */
export function moveIsSlowed(mode: MoveMode | null | undefined, speeds: { climb?: number | null; swim?: number | null }, conditions?: readonly string[] | null): boolean {
  if (conditions?.some((c) => typeof c === 'string' && ['prone', 'squeezing'].includes(c.trim().toLowerCase()))) return true;
  if (mode !== 'climb' && mode !== 'swim') return false;
  const speed = speeds[mode];
  return !(typeof speed === 'number' && speed > 0);
}

/**
 * What one foot costs: 1, plus 1 into difficult terrain, plus 1 while climbing or swimming without the speed (3 for
 * both). `ground`: what a foot of the ground costs where it costs more than that (Plant Growth's 4), in place of the 1
 * and the difficult terrain's 1; climbing or swimming adds its foot on top.
 */
export function moveMultiplier(difficult: boolean, slowed: boolean, ground = 1): number {
  return Math.max(1 + (difficult ? 1 : 0), ground) + (slowed ? 1 : 0);
}

export const cellKey = (cell: Cell): string => `${cell.x},${cell.y}`;

/** The kinds of difficult terrain that cost a creature nothing more: what a spell's area makes, other creatures' spaces, areas whose name has one of these words. */
export interface FreeGround { magical?: true; creatures?: true; named?: string[] }

/** What `terrain` modifiers free a creature of, kind by kind; null for none. Land's Stride and a dash are no kind (`strides`, services/creatureSpeeds.ts). */
export function freeGround(terrain: ReadonlyArray<{ ignores: string; named?: readonly string[] }>): FreeGround | null {
  const has = (kind: string) => terrain.some((t) => t.ignores === kind);
  const named = [...new Set(terrain.flatMap((t) => (t.ignores === 'named' ? t.named ?? [] : [])).map((word) => word.trim().toLowerCase()).filter(Boolean))];
  return has('magical') || has('creatures') || named.length > 0
    ? { ...(has('magical') && { magical: true as const }), ...(has('creatures') && { creatures: true as const }), ...(named.length > 0 && { named }) } : null;
}

/** Whether an area's difficult terrain is of such a kind. `magical`: a spell made it (utils/areaGeometry.ts areaIsMagical). */
export function isFreeArea(free: FreeGround | null | undefined, area: { label?: string | null; magical: boolean }): boolean {
  if (!free) return false;
  const label = ` ${(area.label ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return (free.magical === true && area.magical) || (free.named ?? []).some((word) => label.includes(` ${word.replace(/[^\p{L}\p{N}]+/gu, ' ')} `));
}

/** A map's stored difficult squares as a set of cellKey, the malformed ones left out. */
export function difficultCellSet(stored: unknown): Set<string> {
  const cells = Array.isArray(stored) ? stored : [];
  const keys = new Set<string>();
  for (const c of cells) {
    if (c && typeof c === 'object' && Number.isInteger((c as Cell).x) && Number.isInteger((c as Cell).y)) keys.add(cellKey(c as Cell));
  }
  return keys;
}

/**
 * The squares a token's origin passes on a straight line from `from` to `to`:
 * one per step, a diagonal step counting one, `to` included and `from` not.
 * Positions between squares are taken to the nearest square first. `hex`: the
 * frame of a hex map, whose hexes they then are; any other frame changes nothing.
 */
export function straightPath(from: Cell, to: Cell, hex?: GridFrame): Cell[] {
  const a = { x: Math.round(from.x), y: Math.round(from.y) };
  const b = { x: Math.round(to.x), y: Math.round(to.y) };
  if (hex && isHexGrid(hex)) return hexLine(a, b, hex);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  const path: Cell[] = [];
  for (let i = 1; i <= steps; i++) path.push({ x: a.x + Math.round((dx * i) / steps), y: a.y + Math.round((dy * i) / steps) });
  return path;
}

/** The squares (cellKey) under a token of this size whose first one is `cell`. */
function cellsUnder(cell: Cell, size: MoveRules['size']): string[] {
  const width = Math.max(1, Math.ceil(size?.width ?? 1));
  const height = Math.max(1, Math.ceil(size?.height ?? 1));
  const cells: string[] = [];
  for (let dx = 0; dx < width; dx++) for (let dy = 0; dy < height; dy++) cells.push(cellKey({ x: cell.x + dx, y: cell.y + dy }));
  return cells;
}

/** Whether a token of this size at `at` fills the squares it touches. */
export const onSquares = (at: Cell, size: MoveRules['size']): boolean => [at.x, at.y, size?.width ?? 1, size?.height ?? 1].every(Number.isInteger);

/** Whether any square of a token's footprint at `cell` is difficult terrain or blocked, and the dearest foot of ground under it (1 where none costs more). */
function groundUnder(cell: Cell, rules: MoveRules): { difficult: boolean; blocked: boolean; ground: number } {
  let difficult = false;
  let blocked = false;
  let ground = 1;
  for (const key of cellsUnder(cell, rules.hex ? null : rules.size)) {
    if (rules.difficult.has(key)) difficult = true;
    if (rules.blocked?.has(key)) blocked = true;
    ground = Math.max(ground, rules.costly?.get(key) ?? 1);
  }
  return { difficult, blocked, ground };
}

/**
 * What each step of `path` costs in feet, from `from`: a square is the map's
 * feet per square, twice that where the token's footprint enters difficult
 * terrain, four times where it enters Plant Growth's overgrowth (`costly`),
 * once more while climbing or swimming without the speed (`slowed`);
 * on the alternating rule every second diagonal counts two squares, and any
 * diagonal past a wall corner (`walls`), which has to be walked round.
 */
export function stepCosts(from: Cell, path: readonly Cell[], rules: MoveRules): number[] {
  let prev = { x: Math.round(from.x), y: Math.round(from.y) };
  let diagonals = 0;
  return path.map((cell) => {
    let squares = 1;
    if (!rules.hex && cell.x !== prev.x && cell.y !== prev.y) {
      diagonals += 1;
      if (rules.diagonalRule === 'alternating' && diagonals % 2 === 0) squares = 2;
      if (rules.walls?.cuts(prev, cell, rules.size)) squares = 2;
    }
    prev = cell;
    const under = groundUnder(cell, rules);
    return squares * rules.feetPerSquare * moveMultiplier(under.difficult, rules.slowed === true, under.ground);
  });
}

/** The feet a move along `path` from `from` costs (stepCosts added up). */
export function pathCostFt(from: Cell, path: readonly Cell[], rules: MoveRules): number {
  return stepCosts(from, path, rules).reduce((sum, ft) => sum + ft, 0);
}

/** The most squares cheapestWay looks at: a stretch of some 70 by 70. */
const WAY_CELLS_MAX = 5000;

/** The way of a move: its squares as straightPath gives them, and what they cost (stepCosts). */
export interface Way { path: Cell[]; costFt: number }

/** cheapestWay's search on a hex map: the same rules, a list of hexes for each cost in hexes, `most` at the most. Null where no such way is found among WAY_CELLS_MAX hexes. */
function hexWay(a: Cell, b: Cell, rules: MoveRules, frame: GridFrame, line: readonly Cell[], most: number): Way | null {
  interface Node { cell: Cell; cost: number; off: number; by: Node | null }
  const onLine = new Set(line.map(cellKey));
  const start: Node = { cell: a, cost: 0, off: 0, by: null };
  const best = new Map<string, Node>([[cellKey(a), start]]);
  const reached: Node[][] = [[start]];
  const end = cellKey(b);
  for (let spent = 0; spent < reached.length; spent++) {
    const there = best.get(end);
    if (there?.cost === spent) {
      const path: Cell[] = [];
      for (let node: Node = there; node.by; node = node.by) path.push(node.cell);
      path.reverse();
      return { path, costFt: pathCostFt(a, path, rules) };
    }
    for (const node of reached[spent] ?? []) {
      // Reached cheaper, or as cheap by more of the straight line, since it was put here.
      if (best.get(cellKey(node.cell)) !== node) continue;
      for (const cell of hexNeighbours(node.cell, frame)) {
        const key = cellKey(cell);
        if (!cellOnMap(cell, frame) && !onLine.has(key)) continue;
        if (rules.walls?.crosses(node.cell, cell, null)) continue;
        const under = groundUnder(cell, rules);
        if (under.blocked) continue;
        const cost = Math.ceil(spent + moveMultiplier(under.difficult, rules.slowed === true, under.ground));
        const off = node.off + (onLine.has(key) ? 0 : 1);
        const had = best.get(key);
        if (cost + hexDistance(cell, b, frame) > most || (had && (had.cost < cost || (had.cost === cost && had.off <= off)))) continue;
        if (!had && best.size >= WAY_CELLS_MAX) return null;
        const next = { cell, cost, off, by: node };
        best.set(key, next);
        (reached[cost] ??= []).push(next);
      }
    }
  }
  return null;
}

/**
 * The cheapest way from `from` to `to`, square by square with the costs of stepCosts, round what is dear and what is
 * `blocked`; of equal ones that with the fewest squares off the straight line, so an open field gives straightPath. Null
 * where every way within `atMostFt` is blocked. Where the straight line is open its cost is the limit instead, so the way
 * is never null and may cost more than `atMostFt`: the caller compares; so too, past the blocked squares, where the line is
 * too long for `atMostFt` even over open ground. A token between squares meets less than the squares it touches: those under
 * its start, and under an end that is not on whole squares, are not blocked, the caller judges the end. On a map of `width` by `height` squares. A way
 * round never steps through a wall (`walls`); the straight line is not judged by them, only its corners cost.
 * shortcut: beyond WAY_CELLS_MAX squares the search is cut to a narrower stretch, and past that the straight line stands in unless it is blocked; search from both ends once moves get that long.
 */
export function cheapestWay(from: Cell, to: Cell, asked: MoveRules, map: { width: number; height: number }, atMostFt: number): Way | null {
  const a = { x: Math.round(from.x), y: Math.round(from.y) };
  const b = { x: Math.round(to.x), y: Math.round(to.y) };
  // A token of any size stands on one hex.
  const given = asked.hex ? { ...asked, size: null } : asked;
  const line = straightPath(a, b, given.hex);
  let rules = given;
  if (given.blocked?.size) {
    const blocked = new Set(given.blocked);
    for (const cell of onSquares(to, given.size) ? [a] : [a, b]) for (const key of cellsUnder(cell, given.size)) blocked.delete(key);
    const shut = line.some((cell) => groundUnder(cell, { ...given, blocked }).blocked);
    rules = { ...given, blocked: shut && pathCostFt(a, line, { ...given, difficult: new Set(), costly: undefined, walls: undefined }) > atMostFt ? undefined : blocked };
  }
  const straight = { path: line, costFt: pathCostFt(a, line, rules) };
  const open = !rules.blocked?.size || !line.some((cell) => groundUnder(cell, rules).blocked);
  if (open && straight.costFt <= pathCostFt(a, line, { ...rules, difficult: new Set(), costly: undefined, walls: undefined })) return straight;
  const otherwise = open ? straight : null;
  const most = open ? Math.ceil(straight.costFt / rules.feetPerSquare) : Math.floor(atMostFt / rules.feetPerSquare);
  if (rules.hex) return hexWay(a, b, rules, rules.hex, line, most) ?? otherwise;

  // The stretch such a way can touch: what it goes aside it has to come back.
  const [w, h] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
  const edge = { x: map.width - Math.max(1, Math.ceil(rules.size?.width ?? 1)), y: map.height - Math.max(1, Math.ceil(rules.size?.height ?? 1)) };
  let steps = Math.min(Math.floor(most / (rules.slowed ? 2 : 1)), line.length + 2 * Math.ceil(map.width + map.height));
  let left = 0, low = 0, wide = 0, high: number;
  for (; ; steps = Math.max(line.length, Math.floor(steps * 0.8))) {
    if (steps < line.length) return otherwise;
    const [asideX, asideY] = [Math.floor((steps - w) / 2), Math.floor((steps - h) / 2)];
    left = Math.min(a.x, b.x, Math.max(Math.min(a.x, b.x) - asideX, 0));
    low = Math.min(a.y, b.y, Math.max(Math.min(a.y, b.y) - asideY, 0));
    wide = Math.max(a.x, b.x, Math.min(Math.max(a.x, b.x) + asideX, edge.x)) - left + 1;
    high = Math.max(a.y, b.y, Math.min(Math.max(a.y, b.y) + asideY, edge.y)) - low + 1;
    if (wide * high <= WAY_CELLS_MAX) break;
    if (steps === line.length) return otherwise;
  }

  // Dijkstra, a list of squares for each cost: every step costs a whole number of squares. On the alternating rule a square
  // is two, reached with an even or an odd number of diagonals: `at * 2 + odd`.
  const alternating = rules.diagonalRule === 'alternating';
  const indexOf = (cell: Cell) => (cell.y - low) * wide + cell.x - left;
  const size = wide * high;
  const cost = new Int32Array(size * 2).fill(0x7fffffff);
  const off = new Int32Array(size * 2);
  const parent = new Int32Array(size * 2).fill(-1);
  const foot = new Float64Array(size);
  const onLine = new Uint8Array(size);
  for (const cell of line) onLine[indexOf(cell)] = 1;
  const footAt = (x: number, y: number, index: number): number => {
    if (foot[index] === 0) {
      const under = groundUnder({ x: left + x, y: low + y }, rules);
      foot[index] = under.blocked ? Infinity : moveMultiplier(under.difficult, rules.slowed === true, under.ground);
    }
    return foot[index];
  };
  const start = indexOf(a) * 2;
  const end = indexOf(b) * 2;
  cost[start] = 0;
  const reached: number[][] = [[start]];
  for (let spent = 0; spent < reached.length; spent++) {
    const there = [end, end + 1].filter((node) => cost[node] === spent).sort((p, q) => off[p] - off[q])[0];
    if (there !== undefined) {
      const path: Cell[] = [];
      for (let node = there; node !== start; node = parent[node]) path.push({ x: left + ((node >> 1) % wide), y: low + Math.floor((node >> 1) / wide) });
      path.reverse();
      return { path, costFt: pathCostFt(a, path, rules) };
    }
    for (const node of reached[spent] ?? []) {
      // Reached cheaper since it was put here.
      if (cost[node] !== spent) continue;
      const odd = node & 1;
      const x = (node >> 1) % wide;
      const y = Math.floor((node >> 1) / wide);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if ((dx === 0 && dy === 0) || x + dx < 0 || x + dx >= wide || y + dy < 0 || y + dy >= high) continue;
          const at = (y + dy) * wide + x + dx;
          const diagonal = alternating && dx !== 0 && dy !== 0;
          const from = { x: left + x, y: low + y };
          const into = { x: from.x + dx, y: from.y + dy };
          if (rules.walls?.crosses(from, into, rules.size)) continue;
          const squares = (diagonal && odd) || rules.walls?.cuts(from, into, rules.size) ? 2 : 1;
          const total = Math.ceil(spent + squares * footAt(x + dx, y + dy, at));
          const next = at * 2 + (diagonal ? 1 - odd : odd);
          const aside = off[node] + 1 - onLine[at];
          if (total > most || total > cost[next] || (total === cost[next] && aside >= off[next])) continue;
          if (total < cost[next]) (reached[total] ??= []).push(next);
          cost[next] = total;
          off[next] = aside;
          parent[next] = node;
        }
      }
    }
  }
  return otherwise;
}

/** The feet of a straight line from `from` to `to`, terrain left out: how far a spell's range reaches. */
export function gridFeet(from: Cell, to: Cell, feetPerSquare: number, diagonalRule?: 'flat' | 'alternating', hex?: GridFrame): number {
  const on = hex && isHexGrid(hex) ? { hex } : {};
  return pathCostFt(from, straightPath(from, to, hex), { feetPerSquare, diagonalRule, difficult: new Set(), ...on });
}

/**
 * The campaign's movement rule (`automation.movement`): `auto` counts the feet moved on a turn and stops the creature at
 * its speed, `manual` counts nothing and says nothing. Two states: a stored `suggest` reads as `auto`. A campaign from
 * before the rule has no value: `manual` where every rule it stored is by hand (the Table preset), else `auto`.
 */
export function movementRule(automation: unknown): 'auto' | 'manual' {
  const stored = automation && typeof automation === 'object' ? (automation as Record<string, unknown>) : {};
  if (stored.movement !== undefined) return stored.movement === 'manual' ? 'manual' : 'auto';
  // `dice`, `reactionTimeout`, `playerResults`, `encounters` and `encountersNear` are no rules with a mode.
  const modes = Object.entries(stored).filter(([key, mode]) => !['dice', 'reactionTimeout', 'playerResults', 'encounters', 'encountersNear'].includes(key) && mode !== undefined).map(([, mode]) => mode);
  return modes.length > 0 && modes.every((mode) => mode === 'manual') ? 'manual' : 'auto';
}

/** What a turn's Dashes leave on the economy: `dashed`, and how many (`dashes`, one where only the flag says so). */
type Dashed = { dashed?: boolean; dashes?: number };

/** The feet a combatant may move this turn: its speed for how it moves, and the same again for each Dash it took. */
export function movementBudgetFt(speedFt: number, economy: Dashed): number {
  return speedFt * (economy.dashed ? 1 + (economy.dashes ?? 1) : 1);
}

/** The feet left this turn; below 0 where the speed dropped after the move. */
export function movementLeftFt(speedFt: number, economy: Dashed & { movementFt: number }): number {
  return movementBudgetFt(speedFt, economy) - economy.movementFt;
}

/**
 * The speed standing up is reckoned from: the walking speed, not a faster flying one. A creature with no walking speed
 * (a printed 0, or none known) stands by its best speed, else it could never get up. `bestFt`: its largest speed.
 */
export function standUpSpeedFt(walkFt: number | null | undefined, bestFt: number | null): number | null {
  return walkFt ? walkFt : bestFt;
}

/**
 * What standing up from prone costs: half the creature's speed (SRD 5.1, Being Prone), rounded down to whole feet.
 * The speed is standUpSpeedFt's, before Dash. `quick`: 5 feet, by a feature (`knack` quickStand).
 */
export function standUpCostFt(speedFt: number, quick = false): number {
  return quick ? 5 : Math.max(0, Math.floor(speedFt / 2));
}

/**
 * Why the creature cannot stand up now, or null: "You can't stand up if you don't have enough movement left, or if
 * your speed is 0" (SRD 5.1, Being Prone). A speed of 0 (grappled, restrained, exhaustion 5) leaves no movement.
 * `bestFt`: the largest speed the creature has, which its movement is measured by (a flyer stands and flies on).
 */
export function standUpRefusal(speedFt: number, economy: Dashed & { movementFt: number }, bestFt = speedFt, quick = false): string | null {
  if (!(speedFt > 0)) return 'Speed 0: the creature cannot stand up.';
  const cost = standUpCostFt(speedFt, quick);
  if (movementLeftFt(bestFt, economy) < cost) return `Standing up takes ${cost} ft of movement: not enough left this turn.`;
  return null;
}

/** The most falling damage: 20d6 (SRD 5.1, Falling). */
export const FALL_MAX_DICE = 20;

/**
 * The bludgeoning damage of a fall of `feet` (SRD 5.1, Falling): 1d6 for every 10 feet fallen, to a maximum of 20d6;
 * a fall shorter than 10 feet deals none. The creature lands prone unless it avoids taking damage from the fall.
 */
export function fallingDamage(feet: number): { dice: number; expression: string | null; prone: boolean } {
  const dice = Number.isFinite(feet) && feet > 0 ? Math.min(FALL_MAX_DICE, Math.floor(feet / 10)) : 0;
  return { dice, expression: dice > 0 ? `${dice}d6` : null, prone: dice > 0 };
}
