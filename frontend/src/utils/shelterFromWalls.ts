// Added for Mistwarden on 2027-01-01.
/**
 * Sheltered areas from a map's walls: every room that walls close in, as boxes no weather falls inside.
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
 * outside the map's edge, without touching a wall, is open sky; each other stretch it can move in is a closed region. The strip
 * beside the walls, where the disc does not fit, then goes to the ground it borders on. sortRegions says which regions are rooms.
 *
 * Players are sent the dry ground they see, told apart by half squares (backend services/sceneWeather.ts), and all of it on a scene
 * without fog and light. So a box covers only half squares that lie within the walls, and a room nobody knows of is either left out,
 * or belongs to the room around it, where leaving it out would rain a hole into a house.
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
export interface RoomWall { x1: number; y1: number; x2: number; y2: number; type: string; secret?: boolean }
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
  /** One closed region without rooms, a cave, spans the map. */
  wholeMap: boolean;
  /** Rooms with no way in but a secret door, left out. */
  secret: number;
  /** Walled yards with buildings in them, left out as open sky; a closed region that spans the map and has rooms is one too. */
  yards: number;
}
/** What is left out unless it is asked for. */
export interface ShelterToo { secret?: boolean; yards?: boolean }

const PARTS = 8;
/** Gaps up to this, in squares, do not open a room. */
const GAP = 1 / 3;
/** Squares of free ground kept around the map, so that walls on its very edge, or just past it, can be walked around. */
const AROUND = 2;
/** A region that comes this near to all four edges, as a share of each side, spans the map. */
const NEAR_EDGE = 0.05;
/** Ground of this many squares, or with a door, is a building where it stands in a walled yard. */
const BUILDING = 4 * PARTS * PARTS;
/** Ground below this that stands free in a room, and has no door, is a pillar. */
const PILLAR = 2 * PARTS * PARTS;
/** A room takes half squares; one that needs more boxes than this (a cave, a slanted wall) whole ones, where they cover it well. */
const HALVES = 12;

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
        if (d2 >= reach2) continue;
        const at = row * cols + col;
        kind[at] = Math.max(kind[at], d2 <= on2 ? WALL : BESIDE_WALL);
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

/** What the closed regions are like, each by its number. */
interface Survey {
  /** How many parts. */
  ground: Int32Array;
  /** Left, top, right and bottom part of each. */
  reach: Int32Array;
  /** The regions behind its walls, with how many parts long the wall between them is. */
  near: Array<Map<number, number>>;
}

function* survey({ cols, rows }: Raster, { of, count }: Ground): Steps<Survey> {
  const ground = new Int32Array(count + 1);
  const reach = new Int32Array(4 * (count + 1));
  for (let r = 0; r <= count; r++) reach.set([cols, rows, -1, -1], 4 * r);
  const near = Array.from({ length: count + 1 }, () => new Map<number, number>());
  const meet = (a: number, b: number) => {
    near[a].set(b, (near[a].get(b) ?? 0) + 1);
    near[b].set(a, (near[b].get(a) ?? 0) + 1);
  };
  // The ground last met above each column, and in which row. Walls up to a square thick still have two sides.
  const above = new Int32Array(cols);
  const aboveAt = new Int32Array(cols);
  for (let row = 0; row < rows; row++) {
    yield;
    let left = 0;
    let leftAt = 0;
    for (let col = 0; col < cols; col++) {
      const region = of[row * cols + col];
      if (region === 0) continue;
      if (left !== region && left !== 0 && col - leftAt <= PARTS) meet(left, region);
      if (above[col] !== region && above[col] !== 0 && row - aboveAt[col] <= PARTS) meet(above[col], region);
      left = above[col] = region;
      leftAt = col;
      aboveAt[col] = row;
      ground[region]++;
      const i = 4 * region;
      if (col < reach[i]) reach[i] = col;
      if (row < reach[i + 1]) reach[i + 1] = row;
      if (col > reach[i + 2]) reach[i + 2] = col;
      if (row > reach[i + 3]) reach[i + 3] = row;
    }
  }
  return { ground, reach, near };
}

/** The ground on both sides of a wall, looked up at its middle and nearer to its ends; 0 for a side that has none. */
function* sidesOf(w: Omit<RoomWall, 'type'>, map: RoomMap, { cols, rows }: Raster, { of }: Ground, ox: number, oy: number): Generator<[number, number]> {
  const part = map.gridSize / PARTS;
  const [dx, dy] = [w.x2 - w.x1, w.y2 - w.y1];
  const length = Math.hypot(dx, dy);
  if (length === 0) return;
  for (const t of [0.5, 0.25, 0.75]) {
    const x = (w.x1 + t * dx - ox) / part + AROUND * PARTS;
    const y = (w.y1 + t * dy - oy) / part + AROUND * PARTS;
    const side = (way: number) => {
      for (let d = 0.5; d <= PARTS; d += 0.5) {
        const [col, row] = [Math.floor(x - (way * d * dy) / length), Math.floor(y + (way * d * dx) / length)];
        if (col < 0 || row < 0 || col >= cols || row >= rows) return SKY;
        if (of[row * cols + col] !== 0) return of[row * cols + col];
      }
      return 0;
    };
    yield [side(1), side(-1)];
  }
}

/** For each region, what no way out of leads past it: as stretches of `order`, in which the regions behind others follow them. */
function* enclosed(near: Survey['near'], pillar: Uint8Array): Steps<{ order: number[]; inside: Map<number, Array<[number, number]>> }> {
  // Depth first from the open sky: a region encloses those found from it that reach nothing found before it (articulation points).
  const order: number[] = [];
  const found = new Int32Array(near.length).fill(-1);
  const lowest = new Int32Array(near.length);
  const inside = new Map<number, Array<[number, number]>>();
  const path: Array<{ region: number; next: Iterator<number> }> = [];
  const enter = (region: number) => {
    found[region] = lowest[region] = order.length;
    order.push(region);
    path.push({ region, next: near[region].keys() });
  };
  enter(SKY);
  for (let steps = 1; path.length > 0; steps++) {
    if (steps % STEP === 0) yield;
    const { region, next } = path[path.length - 1];
    const { value: other, done } = next.next();
    if (!done) {
      if (pillar[other]) continue;
      if (found[other] === -1) enter(other);
      else lowest[region] = Math.min(lowest[region], found[other]);
      continue;
    }
    path.pop();
    if (path.length === 0) break;
    const from = path[path.length - 1].region;
    lowest[from] = Math.min(lowest[from], lowest[region]);
    if (from === SKY || lowest[region] < found[from]) continue;
    const stretches = inside.get(from);
    if (stretches) stretches.push([found[region], order.length]);
    else inside.set(from, [[found[region], order.length]]);
  }
  return { order, inside };
}

interface Sorted {
  /** For each region the room it belongs to, by the number of one of its regions; 0 for what is open to the sky. */
  room: Int32Array;
  /** Yards that were asked for, each one piece with what stands in it. */
  asked: ReadonlySet<number>;
  /** Secret rooms that were asked for. */
  hidden: ReadonlySet<number>;
  leftOut: Map<number, 'secret' | 'yard'>;
  wholeMap: ShelterPlan['wholeMap'];
}

/** Which closed regions are rooms, which belong to another, and which are left out. */
function* sortRegions(map: RoomMap, walls: readonly RoomWall[], raster: Raster, grounds: Ground, too: ShelterToo, ox: number, oy: number): Steps<Sorted> {
  const { ground, reach, near } = yield* survey(raster, grounds);
  const all = Array.from({ length: Math.max(0, grounds.count - 1) }, (_, i) => i + 2);

  // The ways a player knows of: doors and windows join what lies on their sides, a shut secret door does not (it is sent as a wall).
  const joined = Int32Array.from(ground, (_, r) => r);
  const groupOf = (r: number) => {
    while (joined[r] !== r) r = joined[r] = joined[joined[r]];
    return r;
  };
  const hasDoor = new Uint8Array(ground.length);
  const bySecret: Array<[number, number]> = [];
  let steps = 0;
  for (const w of walls) {
    if (++steps % 1000 === 0) yield;
    const secret = w.secret && w.type !== 'door-open';
    if (w.type === 'wall' && !secret) continue;
    for (const [a, b] of sidesOf(w, map, raster, grounds, ox, oy)) {
      if (a === 0 || b === 0 || a === b) continue;
      hasDoor[a] = hasDoor[b] = 1;
      if (secret) bySecret.push([a, b]);
      else joined[groupOf(a)] = groupOf(b);
    }
  }

  const pillar = new Uint8Array(ground.length);
  const room = Int32Array.from(ground, (_, r) => (r > SKY ? r : 0));
  const pillars: Array<[number, number]> = [];
  for (const r of all) {
    const [around] = near[r].keys();
    if (near[r].size !== 1 || around === SKY || ground[r] >= PILLAR || hasDoor[r]) continue;
    pillar[r] = 1;
    pillars.push([r, around]);
  }
  const regionsLeft = all.filter((r) => !pillar[r]);

  // Regions that come near all four edges of the map.
  const wide = new Set(regionsLeft.filter((r) => {
    const near4 = (side: number) => (Math.floor(side * NEAR_EDGE) + 0.5) * PARTS;
    const part = map.gridSize / PARTS;
    const [left, top] = [AROUND * PARTS - ox / part, AROUND * PARTS - oy / part];
    const i = 4 * r;
    return reach[i] - left < near4(map.width) && reach[i + 1] - top < near4(map.height)
      && left + map.width * PARTS - reach[i + 2] - 1 < near4(map.width) && top + map.height * PARTS - reach[i + 3] - 1 < near4(map.height);
  }));

  const { order, inside } = yield* enclosed(near, pillar);
  /** The ground of the buildings up to each place in `order`. */
  const buildings = (without: ReadonlySet<number>) => {
    const upTo = new Float64Array(order.length + 1);
    order.forEach((r, i) => { upTo[i + 1] = upTo[i] + (!without.has(groupOf(r)) && (ground[r] >= BUILDING || hasDoor[r]) ? ground[r] : 0); });
    return upTo;
  };
  /** A yard has buildings in it, and more ground than they have, twice that of a single one: a passage around rooms has less. */
  const isYard = (r: number, upTo: Float64Array) => {
    const held = (inside.get(r) ?? []).map(([from, to]) => upTo[to] - upTo[from]).filter((n) => n > 0);
    return held.length > 0 && ground[r] > held.reduce((a, b) => a + b) * (held.length > 1 ? 1 : 2);
  };
  const secretGroups = (yards: readonly number[]) => {
    const known = new Set([SKY, ...wide, ...yards].map(groupOf));
    // What secret doors link, by one of its groups. An upper storey has no way outside: its largest part is the known one.
    const linked = Int32Array.from(ground, (_, r) => r);
    const linkOf = (g: number) => {
      while (linked[g] !== g) g = linked[g] = linked[linked[g]];
      return g;
    };
    for (const [a, b] of bySecret) linked[linkOf(groupOf(a))] = linkOf(groupOf(b));
    const size = new Map<number, number>();
    for (const r of regionsLeft) size.set(groupOf(r), (size.get(groupOf(r)) ?? 0) + ground[r]);
    const groups = new Set(bySecret.flat().map(groupOf));
    const reached = new Set([...known].map(linkOf));
    const largest = new Map<number, number>();
    for (const g of groups) {
      const best = largest.get(linkOf(g));
      if (!reached.has(linkOf(g)) && (best === undefined || (size.get(g) ?? 0) > (size.get(best) ?? 0))) largest.set(linkOf(g), g);
    }
    for (const g of largest.values()) known.add(g);
    return new Set([...groups].filter((g) => !known.has(g)));
  };
  // What only secret rooms stand in is no yard; until they are known, it may be one.
  const perhaps = [...inside.keys()].filter((r) => !wide.has(r));
  const everything = buildings(new Set());
  const secret = secretGroups(perhaps.filter((r) => isYard(r, everything)));
  const known = buildings(secret);
  const yards = perhaps.filter((r) => !secret.has(groupOf(r)) && isYard(r, known));

  const leftOut: Sorted['leftOut'] = new Map();
  const wholeMap = wide.size > 0 && !regionsLeft.some((r) => !wide.has(r) && !secret.has(groupOf(r)) && (ground[r] >= BUILDING || hasDoor[r]));
  if (!wholeMap) yards.push(...wide);
  for (const yard of yards) {
    if (too.yards) for (const [from, to] of inside.get(yard) ?? []) for (let i = from; i < to; i++) room[order[i]] = room[yard];
    else {
      room[yard] = 0;
      leftOut.set(yard, 'yard');
    }
  }

  const hidden = new Set<number>();
  const groups = new Map<number, number[]>();
  for (const r of regionsLeft) {
    const group = groupOf(r);
    if (!secret.has(group) || room[r] !== r) continue;
    const regions = groups.get(group);
    if (regions) regions.push(r);
    else groups.set(group, [r]);
  }
  const closed = [...groups.values()];
  for (const regions of closed) for (const r of regions) room[r] = 0;
  for (const regions of closed) {
    const walled = new Map<number, number>();
    let open = 0;
    for (const r of regions) {
      for (const [other, length] of near[r]) {
        if (pillar[other] || regions.includes(other)) continue;
        if (room[other] === 0) open += length;
        else walled.set(room[other], (walled.get(room[other]) ?? 0) + length);
      }
    }
    const [beside, length] = [...walled].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
    // In a house it belongs to the room it takes a corner of, or that lies all around: a dry house tells nothing, a hole in it would.
    const within = (r: number) => [0, 1].every((i) => reach[4 * r + i] >= reach[4 * beside + i] - 1 && reach[4 * r + i + 2] <= reach[4 * beside + i + 2] + 1);
    const ofHouse = beside !== 0 && (open === 0 || (length >= 0.4 * (length + open) && regions.every(within)));
    for (const r of regions) {
      if (ofHouse) room[r] = beside;
      else if (too.secret) hidden.add(r);
      else leftOut.set(r, 'secret');
    }
  }
  for (const r of hidden) room[r] = r;
  for (const [r, around] of pillars) {
    room[r] = room[around];
    if (hidden.has(around)) hidden.add(r);
  }
  return { room, hidden, asked: new Set(too.yards ? yards : []), leftOut, wholeMap };
}

/**
 * The half squares that a wall with open ground on one side runs through, or one between a secret room and a known one: a player out
 * there would see them dry, along the secret room alone. The server looks at
 * places in a half square from up to this far inside its edge (backend services/sceneWeather.ts SPOT_INSET, less the 2 px a place is
 * looked at nearer to who looks, and a little), so a wall nearer to the edge is none.
 */
const insideEdge = (half: number) => Math.max(2.5, half * 0.1) - 2.1;
function* cutHalves(map: RoomMap, walls: readonly RoomWall[], raster: Raster, grounds: Ground, room: Int32Array, hidden: ReadonlySet<number>, ox: number, oy: number): Steps<Uint8Array> {
  const [cols, rows] = [2 * map.width, 2 * map.height];
  const half = map.gridSize / 2;
  const edge = insideEdge(half);
  const cut = new Uint8Array(cols * rows);
  let steps = 0;
  for (const w of walls) {
    const first = (v: number, offset: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor((v - offset) / half)));
    for (let row = first(Math.min(w.y1, w.y2), oy, rows), bottom = first(Math.max(w.y1, w.y2), oy, rows); row <= bottom; row++) {
      for (let col = first(Math.min(w.x1, w.x2), ox, cols), right = first(Math.max(w.x1, w.x2), ox, cols); col <= right; col++) {
        if (++steps % STEP === 0) yield;
        // The stretch of the wall in this half square; those at the edges reach to the map's edge.
        let [from, to] = [0, 1];
        const clip = (start: number, by: number, low: number, high: number) => {
          if (by === 0) { if (start <= low || start >= high) to = -1; return; }
          const [a, b] = [(low - start) / by, (high - start) / by];
          from = Math.max(from, Math.min(a, b));
          to = Math.min(to, Math.max(a, b));
        };
        clip(w.x1, w.x2 - w.x1, col === 0 ? 0 : ox + col * half + edge, col === cols - 1 ? map.width * map.gridSize : ox + (col + 1) * half - edge);
        clip(w.y1, w.y2 - w.y1, row === 0 ? 0 : oy + row * half + edge, row === rows - 1 ? map.height * map.gridSize : oy + (row + 1) * half - edge);
        if (to <= from || cut[row * cols + col]) continue;
        const at = (t: number) => ({ x: w.x1 + t * (w.x2 - w.x1), y: w.y1 + t * (w.y2 - w.y1) });
        const [a, b] = [at(from), at(to)];
        for (const sides of sidesOf({ x1: a.x, y1: a.y, x2: b.x, y2: b.y }, map, raster, grounds, ox, oy)) {
          if (sides.some((r) => r !== 0 && room[r] === 0) || (!sides.includes(0) && hidden.has(sides[0]) !== hidden.has(sides[1]))) cut[row * cols + col] = 1;
        }
      }
    }
  }
  return cut;
}

/** The half squares within each room, by its number: those with its ground and at most one open part, as a small gap has, that no outer wall cuts. */
function* halvesOfRooms(map: RoomMap, walls: readonly RoomWall[], raster: Raster, grounds: Ground, room: Int32Array, hidden: ReadonlySet<number>, ox: number, oy: number): Steps<Map<number, number[]>> {
  const { cols } = raster;
  const { of } = grounds;
  const cut = yield* cutHalves(map, walls, raster, grounds, room, hidden, ox, oy);
  const part = map.gridSize / PARTS;
  // Where each column or row of half squares starts in parts. Those at the edges reach to the map's edge, as fog squares do.
  const starts = (side: number, offset: number) => Array.from({ length: 2 * side + 1 }, (_, i) => {
    const edge = i === 0 ? -offset / part : i === 2 * side ? side * PARTS - offset / part : (i * PARTS) / 2;
    return Math.round(edge) + AROUND * PARTS;
  });
  const lefts = starts(map.width, ox);
  const tops = starts(map.height, oy);
  const parts = new Int32Array(room.length);
  const rooms = new Map<number, number[]>();
  for (let row = 0; row < 2 * map.height; row++) {
    yield;
    for (let col = 0; col < 2 * map.width; col++) {
      if (cut[row * 2 * map.width + col]) continue;
      const met: number[] = [];
      let open = 0;
      for (let y = tops[row]; y < tops[row + 1]; y++) {
        for (let at = y * cols + lefts[col], end = y * cols + lefts[col + 1]; at < end; at++) {
          if (of[at] === 0) continue;
          const r = room[of[at]];
          if (r === 0) open++;
          else if (parts[r]++ === 0) met.push(r);
        }
      }
      let most = 0;
      for (const r of met) if (most === 0 || parts[r] > parts[most]) most = r;
      for (const r of met) parts[r] = 0;
      if (most === 0 || open > 1) continue;
      const halves = rooms.get(most);
      if (halves) halves.push(row * 2 * map.width + col);
      else rooms.set(most, [row * 2 * map.width + col]);
    }
  }
  return rooms;
}

interface CellBox { col: number; row: number; cols: number; rows: number }

/** These cells of a raster as boxes that do not overlap, the largest first; at most `most` of them. */
function* boxesOver(cells: readonly number[], width: number, most: number): Steps<CellBox[]> {
  const colOf = (s: number) => s % width;
  const rowOf = (s: number) => Math.floor(s / width);
  const [left, right] = [cells.reduce((m, s) => Math.min(m, colOf(s)), Infinity), cells.reduce((m, s) => Math.max(m, colOf(s)), 0)];
  const [top, bottom] = [cells.reduce((m, s) => Math.min(m, rowOf(s)), Infinity), cells.reduce((m, s) => Math.max(m, rowOf(s)), 0)];
  const cols = right - left + 1;
  const rows = bottom - top + 1;
  const open = new Uint8Array(cols * rows);
  for (const s of cells) open[(rowOf(s) - top) * cols + colOf(s) - left] = 1;
  const boxes: CellBox[] = [];
  for (let remaining = cells.length; remaining > 0 && boxes.length < most;) {
    yield;
    const box = largestBox(open, cols, rows);
    for (let row = box.row; row < box.row + box.rows; row++) open.fill(0, row * cols + box.col, row * cols + box.col + box.cols);
    remaining -= box.cols * box.rows;
    boxes.push({ ...box, col: box.col + left, row: box.row + top });
  }
  return boxes;
}

/** The largest box of set squares: for each row, the columns of set squares that end on it, and the widest box under each height. */
function largestBox(open: Uint8Array, cols: number, rows: number): CellBox {
  const heights = new Int32Array(cols + 1);
  const starts = new Int32Array(cols + 1);
  let best: CellBox = { col: 0, row: 0, cols: 0, rows: 0 };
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

/** A room's half squares as boxes, in half squares: `most` + 1 of them where it needs more than `most`. */
function* roomBoxes(halves: readonly number[], width: number, most: number): Steps<CellBox[]> {
  const fine = yield* boxesOver(halves, 2 * width, most + 1);
  if (fine.length <= HALVES) return fine;
  const has = new Set(halves);
  const squares: number[] = [];
  for (const h of halves) {
    const [col, row] = [h % (2 * width), Math.floor(h / (2 * width))];
    if (col % 2 === 0 && row % 2 === 0 && has.has(h + 1) && has.has(h + 2 * width) && has.has(h + 2 * width + 1)) squares.push((row / 2) * width + col / 2);
  }
  if (squares.length * 4 < halves.length * 0.75) return fine;
  const whole = yield* boxesOver(squares, width, most + 1);
  return whole.length < fine.length || fine.length > most ? whole.map((b) => ({ col: 2 * b.col, row: 2 * b.row, cols: 2 * b.cols, rows: 2 * b.rows })) : fine;
}

/** The half squares whose middle lies in one of the boxes. */
function halvesUnder(boxes: readonly RoomBox[], map: RoomMap, ox: number, oy: number): Uint8Array {
  const [cols, rows] = [2 * map.width, 2 * map.height];
  const under = new Uint8Array(cols * rows);
  const first = (from: number, offset: number) => Math.max(0, Math.ceil((2 * (from - offset)) / map.gridSize - 0.5));
  for (const b of boxes) {
    for (let row = first(b.y, oy), bottom = first(b.y + b.height, oy); row < Math.min(rows, bottom); row++) {
      const left = first(b.x, ox);
      const right = Math.min(cols, first(b.x + b.width, ox));
      if (right > left) under.fill(1, row * cols + left, row * cols + right);
    }
  }
  return under;
}

/**
 * What to add to the sheltered areas there are (`present`) so that every room the walls close in is sheltered, `limit` areas on the
 * map at most. A room that is sheltered already gets nothing. The largest rooms come first, each whole or not at all; only a room
 * that needs more boxes than the limit is covered in part, after the others. `too`: what is left out otherwise.
 */
function* planning(map: RoomMap, walls: readonly RoomWall[], present: readonly RoomBox[], limit: number, too: ShelterToo = {}): Steps<ShelterPlan> {
  const plan: ShelterPlan = { added: [], rooms: 0, leftOut: 0, inPart: 0, wholeMap: false, secret: 0, yards: 0 };
  if (walls.length === 0) return plan;
  const g = map.gridSize;
  // Where the squares start: the offset within half a square of the corner (utils/tokenCentre.ts squareOrigin).
  const withinHalf = (v: number) => v - g * Math.round(v / g);
  const ox = withinHalf(map.gridOffsetX ?? 0);
  const oy = withinHalf(map.gridOffsetY ?? 0);

  const raster = yield* wallRaster(map, walls, ox, oy);
  const ground = yield* regions(raster);
  const { room, asked, hidden, leftOut, wholeMap } = yield* sortRegions(map, walls, raster, ground, too, ox, oy);
  const rooms = yield* halvesOfRooms(map, walls, raster, ground, room, hidden, ox, oy);
  plan.rooms = rooms.size;
  plan.wholeMap = wholeMap;
  const under = halvesUnder(present, map, ox, oy);
  if (leftOut.size > 0) {
    const open = yield* halvesOfRooms(map, walls, raster, ground, room.map((_, r) => (leftOut.has(r) ? r : 0)), hidden, ox, oy);
    for (const [r, halves] of open) if (halves.some((h) => !under[h])) plan[leftOut.get(r) === 'yard' ? 'yards' : 'secret']++;
  }

  const toPx = (b: CellBox): RoomBox => {
    const at = (i: number, side: number, offset: number) => (i === 0 ? 0 : i === 2 * side ? side * g : offset + (i * g) / 2);
    const [x, y] = [at(b.col, map.width, ox), at(b.row, map.height, oy)];
    return { x, y, width: at(b.col + b.cols, map.width, ox) - x, height: at(b.row + b.rows, map.height, oy) - y };
  };
  const ragged: CellBox[][] = [];
  let places = Math.max(0, limit - present.length);
  const take = (boxes: readonly CellBox[]) => {
    plan.added.push(...boxes.map(toPx));
    places -= boxes.length;
  };
  for (const [r, halves] of [...rooms].sort(([, a], [, b]) => b.length - a.length || a[0] - b[0])) {
    const bare = halves.filter((h) => !under[h]);
    if (bare.length === 0) continue;
    if (places === 0) { plan.leftOut++; continue; }
    // A yard that was asked for lies over the houses in it, sheltered or not: one area, and not one for each strip between them.
    const boxes = yield* roomBoxes(asked.has(r) ? halves : bare, map.width, limit);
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
  const { added, rooms, leftOut, inPart, wholeMap, secret, yards } = plan;
  const open = secret + yards;
  if (rooms === 0 && open === 0) return 'No closed rooms found.';
  const full = `a scene holds at most ${limit} sheltered areas.`;
  const said: string[] = [];
  if (added.length > 0) said.push(`${counted(added.length, 'area', 'areas')} added.`);
  else if (leftOut === 0 && rooms > 0) said.push(open > 0 ? 'Every other closed room is sheltered already.' : 'Every closed room is sheltered already.');
  else said.push('No areas added.');
  if (wholeMap && (added.length > 0 || leftOut > 0)) said.push('The whole map is one closed room.');
  if (yards > 0) said.push(`${counted(yards, 'yard', 'yards')} with buildings left out, open to the sky.`);
  if (secret > 0) said.push(`${counted(secret, 'room', 'rooms')} behind secret doors left out.`);
  if (leftOut > 0) said.push(`${counted(leftOut, 'room', 'rooms')} left out: ${full}`);
  if (inPart > 0) said.push(`${counted(inPart, 'room', 'rooms')} covered only in part: ${full}`);
  return said.join(' ');
}
