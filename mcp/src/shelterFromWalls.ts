// Added for Mistwarden on 2027-01-01.
/**
 * Sheltered areas from a map's walls: every room that walls close in, as boxes of whole squares no weather falls inside.
 *
 * The same file byte for byte in frontend/src/utils and mcp/src (mcp/test/shelterFromWalls.test.ts holds them together), so it
 * imports nothing. Pure: no page, no server. The work is a generator that stops every few thousand steps, so that a page can draw in
 * between (sheltersInTurns); sheltersFromWalls runs it in one go.
 *
 * What closes a room: every kind of wall there is, `wall`, `window`, `door-closed`, `door-open` and `door-locked`, secret ones too.
 * The kinds differ in what they let pass (an open door lets everything through, a window sight), but all stand in a building's
 * outline, and weather stops at a roof, not at a door. There is no curtain or other kind that stands free of a building; a kind
 * added later closes a room too until this says otherwise.
 *
 * How: each square is split into PARTS x PARTS parts. Ground that a disc as wide as the largest gap to ignore can reach from
 * outside the map's edge, without touching a wall, is open sky; each other stretch it can move in is a room. The strip beside the
 * walls, where the disc does not fit, then goes to the ground it borders on.
 */

export interface RoomMap {
  /** In squares. */
  width: number;
  height: number;
  /** Map pixels per square. */
  gridSize: number;
  gridOffsetX?: number | null;
  gridOffsetY?: number | null;
}
/** A wall in map pixels from the top left. */
export interface RoomWall { x1: number; y1: number; x2: number; y2: number; type: string }
export interface RoomBox { x: number; y: number; width: number; height: number }

export interface ShelterPlan {
  /** The boxes to add to those there are. */
  added: RoomBox[];
  /** The closed rooms found, those sheltered already included. */
  rooms: number;
  /** Rooms there was no place for. */
  leftOut: number;
  /** Rooms too ragged for the whole limit, covered by their largest boxes as far as there was place. */
  inPart: number;
  /** One closed region spans the map: `marked` where it holds no rooms (a cave), `open` where it does and counts as open sky. */
  wholeMap: 'marked' | 'open' | null;
}

const PARTS = 8;
/** Gaps up to this, in squares, do not open a room. */
const GAP = 1 / 3;
/** Squares of free ground kept around the map, so that walls on its very edge, or just past it, can be walked around. */
const AROUND = 2;
/** A region that comes this near to all four edges, as a share of each side, spans the map. */
const NEAR_EDGE = 0.05;
/** Inside a region that spans the map only closed regions of this many squares are rooms: smaller ones are pillars. */
const ROOM_SQUARES = 4;

const FREE = 0;
const BESIDE_WALL = 1;
const WALL = 2;
const SKY = 1;

interface Raster { cols: number; rows: number; kind: Uint8Array }
interface Ground { of: Int32Array; count: number }

/** Work that may be put down at each yield. */
type Steps<T> = Generator<undefined, T, undefined>;
/** About how many parts are looked at between two yields. */
const STEP = 20_000;

/** The parts each wall lies on, and those the disc's middle cannot enter beside it. */
function* wallRaster(map: RoomMap, walls: readonly RoomWall[], ox: number, oy: number): Steps<Raster> {
  const cols = (map.width + 2 * AROUND) * PARTS;
  const rows = (map.height + 2 * AROUND) * PARTS;
  const kind = new Uint8Array(cols * rows);
  const part = map.gridSize / PARTS;
  const reach = (GAP * PARTS) / 2;
  const reach2 = reach * reach;
  // Half a part on either side: no step from part to part crosses a wall without landing on it.
  const on2 = 0.5001 * 0.5001;
  let steps = 0;
  for (const w of walls) {
    const ax = (w.x1 - ox) / part + AROUND * PARTS;
    const ay = (w.y1 - oy) / part + AROUND * PARTS;
    const dx = (w.x2 - w.x1) / part;
    const dy = (w.y2 - w.y1) / part;
    const length2 = dx * dx + dy * dy;
    const first = Math.max(0, Math.floor(Math.min(ay, ay + dy) - reach));
    const last = Math.min(rows - 1, Math.ceil(Math.max(ay, ay + dy) + reach));
    for (let row = first; row <= last; row++) {
      const y = row + 0.5;
      // The stretch of the wall near this row, so that a long slanted wall costs its length and not its box.
      let from = 0;
      let to = 1;
      if (dy !== 0) {
        const a = (y - reach - ay) / dy;
        const b = (y + reach - ay) / dy;
        from = Math.max(0, Math.min(a, b));
        to = Math.min(1, Math.max(a, b));
        if (from > to) continue;
      }
      const left = ax + dx * (dx < 0 ? to : from);
      const right = ax + dx * (dx < 0 ? from : to);
      const start = Math.max(0, Math.floor(left - reach));
      const end = Math.min(cols - 1, Math.ceil(right + reach));
      steps += 8 + Math.max(0, end - start);
      if (steps > STEP) { steps = 0; yield; }
      for (let col = start; col <= end; col++) {
        const px = col + 0.5 - ax;
        const py = y - ay;
        const t = length2 === 0 ? 0 : Math.min(1, Math.max(0, (px * dx + py * dy) / length2));
        const gx = px - t * dx;
        const gy = py - t * dy;
        const d2 = gx * gx + gy * gy;
        if (d2 <= on2) kind[row * cols + col] = WALL;
        else if (d2 < reach2 && kind[row * cols + col] === FREE) kind[row * cols + col] = BESIDE_WALL;
      }
    }
  }
  return { cols, rows, kind };
}

/** A number for the ground each part belongs to: SKY, or one from 2 on for each closed region; 0 on a wall. */
function* regions({ cols, rows, kind }: Raster): Steps<Ground> {
  const of = new Int32Array(cols * rows);
  // Parts beside a wall in the order they were reached, each ground's own first.
  const strip: number[] = [];
  const reachStrip = (at: number, region: number) => {
    if (of[at] !== 0 || kind[at] !== BESIDE_WALL) return;
    of[at] = region;
    strip.push(at);
  };
  const waiting: number[] = [];
  const isNew = (at: number) => of[at] === 0 && kind[at] === FREE;
  /** One row's stretch of new free ground around a waiting part; the stretches above and below it wait next. Answers its length. */
  const stretch = (region: number): number => {
    const at = waiting.pop()!;
    if (!isNew(at)) return 1;
    const row = at - (at % cols);
    let from = at;
    let to = at + 1;
    while (from > row && isNew(from - 1)) from--;
    while (to < row + cols && isNew(to)) to++;
    of.fill(region, from, to);
    if (from > row) reachStrip(from - 1, region);
    if (to < row + cols) reachStrip(to, region);
    for (const aside of [-cols, cols]) {
      if (from + aside < 0 || from + aside >= of.length) continue;
      let open = false;
      for (let next = from + aside; next < to + aside; next++) {
        const fresh = isNew(next);
        if (fresh && !open) waiting.push(next);
        else if (!fresh) reachStrip(next, region);
        open = fresh;
      }
    }
    return to - from;
  };
  let steps = 0;
  // The outermost ring is outside, whatever is drawn there.
  kind.fill(FREE, 0, cols);
  kind.fill(FREE, kind.length - cols);
  for (let row = 0; row < rows; row++) kind[row * cols] = kind[row * cols + cols - 1] = FREE;
  let count = 0;
  for (let at = 0; at < of.length; at++) {
    if (++steps > STEP) { steps = 0; yield; }
    if (!isNew(at)) continue;
    // The first is the map's outside: SKY.
    count++;
    waiting.push(at);
    while (waiting.length > 0) {
      steps += stretch(count);
      if (steps > STEP) { steps = 0; yield; }
    }
  }
  // The strips beside the walls, part by part from both sides, so that two grounds meet in the middle of a gap between them.
  // Nothing on the outermost ring is beside a wall, so no step leaves the raster.
  for (let i = 0; i < strip.length; i++) {
    if (++steps > STEP) { steps = 0; yield; }
    const at = strip[i];
    for (const next of [at - 1, at + 1, at - cols, at + cols]) reachStrip(next, of[at]);
  }
  return { of, count };
}

/** The squares of each closed region, by its number: those with more of it, and of other closed ground, than of open sky. */
function* squaresOfRooms(map: RoomMap, { cols }: Raster, { of, count }: Ground, open: ReadonlySet<number>, ox: number, oy: number): Steps<Map<number, number[]>> {
  const part = map.gridSize / PARTS;
  // Where each column or row of squares starts in parts. Those at the edges reach to the map's edge, as fog squares do.
  const starts = (side: number, offset: number) => Array.from({ length: side + 1 }, (_, i) => {
    const edge = i === 0 ? -offset / part : i === side ? side * PARTS - offset / part : i * PARTS;
    return Math.round(edge) + AROUND * PARTS;
  });
  const lefts = starts(map.width, ox);
  const tops = starts(map.height, oy);
  const parts = new Int32Array(count + 1);
  const rooms = new Map<number, number[]>();
  for (let row = 0; row < map.height; row++) {
    yield;
    for (let col = 0; col < map.width; col++) {
      const met: number[] = [];
      for (let y = tops[row]; y < tops[row + 1]; y++) {
        for (let at = y * cols + lefts[col], end = y * cols + lefts[col + 1]; at < end; at++) {
          const region = of[at];
          if (region !== 0 && parts[region]++ === 0) met.push(region);
        }
      }
      let sky = 0;
      let inside = 0;
      let most = 0;
      for (const region of met) {
        if (region === SKY || open.has(region)) sky += parts[region];
        else {
          inside += parts[region];
          if (most === 0 || parts[region] > parts[most]) most = region;
        }
      }
      for (const region of met) parts[region] = 0;
      if (inside <= sky) continue;
      const squares = rooms.get(most);
      if (squares) squares.push(row * map.width + col);
      else rooms.set(most, [row * map.width + col]);
    }
  }
  return rooms;
}

interface SquareBox { col: number; row: number; cols: number; rows: number }

/** These squares as boxes that do not overlap, the largest first; at most `most` of them. */
function* boxesOver(squares: readonly number[], width: number, most: number): Steps<SquareBox[]> {
  const colOf = (s: number) => s % width;
  const rowOf = (s: number) => Math.floor(s / width);
  const [left, right] = [squares.reduce((m, s) => Math.min(m, colOf(s)), Infinity), squares.reduce((m, s) => Math.max(m, colOf(s)), 0)];
  const [top, bottom] = [squares.reduce((m, s) => Math.min(m, rowOf(s)), Infinity), squares.reduce((m, s) => Math.max(m, rowOf(s)), 0)];
  const cols = right - left + 1;
  const rows = bottom - top + 1;
  const open = new Uint8Array(cols * rows);
  for (const s of squares) open[(rowOf(s) - top) * cols + colOf(s) - left] = 1;
  const boxes: SquareBox[] = [];
  for (let remaining = squares.length; remaining > 0 && boxes.length < most;) {
    yield;
    const box = largestBox(open, cols, rows);
    for (let row = box.row; row < box.row + box.rows; row++) open.fill(0, row * cols + box.col, row * cols + box.col + box.cols);
    remaining -= box.cols * box.rows;
    boxes.push({ ...box, col: box.col + left, row: box.row + top });
  }
  return boxes;
}

/** The largest box of set squares: for each row, the columns of set squares that end on it, and the widest box under each height. */
function largestBox(open: Uint8Array, cols: number, rows: number): SquareBox {
  const heights = new Int32Array(cols + 1);
  const starts = new Int32Array(cols + 1);
  let best: SquareBox = { col: 0, row: 0, cols: 0, rows: 0 };
  for (let row = 0; row < rows; row++) {
    let depth = 0;
    for (let col = 0; col <= cols; col++) {
      // The last column is past the edge and always 0, which closes every box.
      if (col < cols) heights[col] = open[row * cols + col] ? heights[col] + 1 : 0;
      while (depth > 0 && heights[starts[depth - 1]] >= heights[col]) {
        const tall = heights[starts[--depth]];
        const from = depth > 0 ? starts[depth - 1] + 1 : 0;
        if (tall * (col - from) > best.cols * best.rows) best = { col: from, row: row - tall + 1, cols: col - from, rows: tall };
      }
      starts[depth++] = col;
    }
  }
  return best;
}

/** The squares whose middle lies in one of the boxes. */
function squaresUnder(boxes: readonly RoomBox[], map: RoomMap, ox: number, oy: number): Uint8Array {
  const under = new Uint8Array(map.width * map.height);
  const first = (from: number, offset: number) => Math.max(0, Math.ceil((from - offset) / map.gridSize - 0.5));
  for (const b of boxes) {
    for (let row = first(b.y, oy), bottom = first(b.y + b.height, oy); row < Math.min(map.height, bottom); row++) {
      const left = first(b.x, ox);
      const right = Math.min(map.width, first(b.x + b.width, ox));
      if (right > left) under.fill(1, row * map.width + left, row * map.width + right);
    }
  }
  return under;
}

/** The closed regions that come near all four edges of the map. */
function spanning(rooms: ReadonlyMap<number, readonly number[]>, { width, height }: RoomMap): Set<number> {
  const nearX = Math.floor(width * NEAR_EDGE);
  const nearY = Math.floor(height * NEAR_EDGE);
  const found = new Set<number>();
  for (const [region, squares] of rooms) {
    let [left, right, top, bottom] = [width, 0, height, 0];
    for (const s of squares) {
      left = Math.min(left, s % width);
      right = Math.max(right, s % width);
      top = Math.min(top, Math.floor(s / width));
      bottom = Math.max(bottom, Math.floor(s / width));
    }
    if (left <= nearX && top <= nearY && right >= width - 1 - nearX && bottom >= height - 1 - nearY) found.add(region);
  }
  return found;
}

/**
 * What to add to the sheltered areas there are (`present`) so that every room the walls close in is sheltered, `limit` areas on the
 * map at most. Ground that is sheltered already is not covered again. The largest rooms come first, each whole or not at all; only
 * a room that needs more boxes than the limit is covered in part, after the others.
 */
function* planning(map: RoomMap, walls: readonly RoomWall[], present: readonly RoomBox[], limit: number): Steps<ShelterPlan> {
  const plan: ShelterPlan = { added: [], rooms: 0, leftOut: 0, inPart: 0, wholeMap: null };
  if (walls.length === 0) return plan;
  const g = map.gridSize;
  // Where the squares start: the offset within half a square of the corner (utils/tokenCentre.ts squareOrigin).
  const withinHalf = (v: number) => v - g * Math.round(v / g);
  const ox = withinHalf(map.gridOffsetX ?? 0);
  const oy = withinHalf(map.gridOffsetY ?? 0);

  const raster = yield* wallRaster(map, walls, ox, oy);
  const ground = yield* regions(raster);
  let rooms = yield* squaresOfRooms(map, raster, ground, new Set(), ox, oy);
  const wide = spanning(rooms, map);
  if (wide.size > 0) {
    const within = [...rooms].some(([region, squares]) => !wide.has(region) && squares.length >= ROOM_SQUARES);
    plan.wholeMap = within ? 'open' : 'marked';
    if (within) rooms = yield* squaresOfRooms(map, raster, ground, wide, ox, oy);
  }
  plan.rooms = rooms.size;

  const toPx = (b: SquareBox): RoomBox => {
    const x = b.col === 0 ? 0 : ox + b.col * g;
    const y = b.row === 0 ? 0 : oy + b.row * g;
    const right = b.col + b.cols === map.width ? map.width * g : ox + (b.col + b.cols) * g;
    const bottom = b.row + b.rows === map.height ? map.height * g : oy + (b.row + b.rows) * g;
    return { x, y, width: right - x, height: bottom - y };
  };
  const under = squaresUnder(present, map, ox, oy);
  const ragged: SquareBox[][] = [];
  let places = Math.max(0, limit - present.length);
  const take = (boxes: readonly SquareBox[]) => {
    plan.added.push(...boxes.map(toPx));
    places -= boxes.length;
  };
  for (const squares of [...rooms.values()].sort((a, b) => b.length - a.length || a[0] - b[0])) {
    const bare = squares.filter((s) => !under[s]);
    if (bare.length === 0) continue;
    if (places === 0) { plan.leftOut++; continue; }
    const boxes = yield* boxesOver(bare, map.width, limit + 1);
    if (boxes.length > limit) ragged.push(boxes);
    else if (boxes.length > places) plan.leftOut++;
    else take(boxes);
  }
  for (const boxes of ragged) {
    if (places === 0) { plan.leftOut++; continue; }
    plan.inPart++;
    take(boxes.slice(0, places));
  }
  return plan;
}

export function sheltersFromWalls(...of: Parameters<typeof planning>): ShelterPlan {
  const work = planning(...of);
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** The same without holding the page up: after every few milliseconds `pause` is waited for. */
export async function sheltersInTurns(pause: () => Promise<unknown>, ...of: Parameters<typeof planning>): Promise<ShelterPlan> {
  const work = planning(...of);
  for (;;) {
    for (const until = performance.now() + 8; performance.now() < until;) {
      const step = work.next();
      if (step.done) return step.value;
    }
    await pause();
  }
}

const counted = (n: number, one: string, more: string) => (n === 1 ? `1 ${one}` : `${n} ${more}`);

/** What happened, for the DM. */
export function shelterPlanText(plan: ShelterPlan, limit: number): string {
  const { added, rooms, leftOut, inPart, wholeMap } = plan;
  if (rooms === 0) return 'No closed rooms found.';
  const full = `a scene holds at most ${limit} sheltered areas.`;
  const said: string[] = [];
  if (added.length > 0) said.push(`${counted(added.length, 'area', 'areas')} added.`);
  else if (leftOut === 0) return 'Every closed room is sheltered already.';
  else said.push('No areas added.');
  if (wholeMap === 'marked') said.push('The whole map is one closed room.');
  if (wholeMap === 'open') said.push('The ground inside the outer wall stays open.');
  if (leftOut > 0) said.push(`${counted(leftOut, 'room', 'rooms')} left out: ${full}`);
  if (inPart > 0) said.push(`${counted(inPart, 'room', 'rooms')} covered only in part: ${full}`);
  return said.join(' ');
}
