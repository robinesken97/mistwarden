/**
 * Raycasting Visibility Polygon Algorithm
 *
 * Computes a 2D visibility polygon from a viewer position, given a set of
 * blocking wall segments. Based on the classical "2D Visibility / Ray Endpoint"
 * approach by Amit Patel (redblobgames.com).
 *
 * Wall types that BLOCK vision: 'wall', 'door-closed'
 * Wall types that DO NOT block: 'door-open', 'window'
 */

import type { WallSegment } from '../types/walls';
import { WallGrid } from './spatialIndex';

export interface Point { x: number; y: number; }

export interface VisibilityPolygon {
  points: Point[];
}

/** Whether a wall segment blocks sight: a wall, or a closed or locked door. Open doors and windows do not. */
export function blocksSight(w: Pick<WallSegment, 'type'>): boolean {
  return w.type === 'wall' || w.type === 'door-closed' || w.type === 'door-locked';
}

/** Internal representation of a blocking segment. */
interface Seg {
  ax: number; ay: number;
  bx: number; by: number;
}

/**
 * Parametric ray-segment intersection.
 * Ray: P(t) = (ox + dx*t, oy + dy*t)
 * Segment: Q(u) = (ax + (bx-ax)*u, ay + (by-ay)*u), u in [0,1]
 *
 * Returns t, how far along the ray the segment is met, or Infinity when the
 * ray misses it.
 */
function raySegmentHit(ox: number, oy: number, dx: number, dy: number, seg: Seg): number {
  const { ax, ay, bx, by } = seg;
  const denom = dx * (by - ay) - dy * (bx - ax);
  if (Math.abs(denom) < 1e-10) return Infinity; // parallel

  const t = ((ax - ox) * (by - ay) - (ay - oy) * (bx - ax)) / denom;
  const u = ((ax - ox) * dy - (ay - oy) * dx) / denom;

  if (t < 0 || u < 0 || u > 1) return Infinity;
  return t;
}

/**
 * Find the nearest blocking intersection along a ray, testing every segment.
 * Returns the intersection point (or point at maxDist if none found).
 */
function castRay(
  ox: number, oy: number,
  angle: number,
  segments: Seg[],
  maxDist: number
): Point {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let minT = maxDist;

  for (const seg of segments) {
    const t = raySegmentHit(ox, oy, dx, dy, seg);
    if (t < minT) minT = t;
  }

  return { x: ox + dx * minT, y: oy + dy * minT };
}

/**
 * Up to this many blocking segments, every ray tests every one. Past it, each
 * ray tests only the cells of a RayGrid it crosses: on a map of thousands of
 * walls, testing every wall from each of thousands of rays took seconds.
 */
const RAY_GRID_FROM = 32;

/** The ray grid's smallest cell, in pixels, and the most cells along either side. */
const RAY_GRID_MIN_CELL = 64;
const RAY_GRID_MAX_CELLS_PER_SIDE = 128;

/** The map cut into square cells, each holding the segments that pass through it. */
interface RayGrid {
  cellSize: number;
  cols: number;
  rows: number;
  /** By column * rows + row; a cell no segment crosses holds nothing. */
  cells: Array<Seg[] | undefined>;
}

/**
 * File each segment under every cell it passes through, and under the cells
 * either side of a boundary it lies within a hair of, so rounding never hides
 * a segment from a ray that meets it. Whatever lies past the map's edges is
 * filed under the edge cells nearest it, as WallGrid does, so the cost
 * depends on the map and never on how far a wall's coordinates reach.
 */
function buildRayGrid(segments: Seg[], mapWidth: number, mapHeight: number): RayGrid {
  const cellSize = Math.max(RAY_GRID_MIN_CELL, Math.max(mapWidth, mapHeight) / RAY_GRID_MAX_CELLS_PER_SIDE);
  const cols = Math.max(1, Math.ceil(mapWidth / cellSize));
  const rows = Math.max(1, Math.ceil(mapHeight / cellSize));
  const cells: Array<Seg[] | undefined> = new Array(cols * rows);
  const pad = cellSize * 1e-6;
  const col = (x: number) => Math.min(cols - 1, Math.max(0, Math.floor(x / cellSize)));
  const row = (y: number) => Math.min(rows - 1, Math.max(0, Math.floor(y / cellSize)));

  for (const seg of segments) {
    // Left to right, so each column is visited once.
    const leftFirst = seg.ax <= seg.bx;
    const ax = leftFirst ? seg.ax : seg.bx;
    const ay = leftFirst ? seg.ay : seg.by;
    const bx = leftFirst ? seg.bx : seg.ax;
    const by = leftFirst ? seg.by : seg.ay;
    const firstCol = col(ax - pad);
    const lastCol = col(bx + pad);
    const slope = bx > ax ? (by - ay) / (bx - ax) : 0;
    for (let c = firstCol; c <= lastCol; c++) {
      // The stretch of the segment inside this column (the end columns take
      // whatever lies past the map's edge as well), and the rows it covers.
      const left = c === firstCol ? ax : Math.max(ax, c * cellSize - pad);
      const right = c === lastCol ? bx : Math.min(bx, (c + 1) * cellSize + pad);
      const yLeft = bx > ax ? ay + (left - ax) * slope : ay;
      const yRight = bx > ax ? ay + (right - ax) * slope : by;
      const lastRow = row(Math.max(yLeft, yRight) + pad);
      for (let r = row(Math.min(yLeft, yRight) - pad); r <= lastRow; r++) {
        const key = c * rows + r;
        const bucket = cells[key];
        if (bucket) bucket.push(seg);
        else cells[key] = [seg];
      }
    }
  }
  return { cellSize, cols, rows, cells };
}

/**
 * castRay through the grid: walk the cells the ray crosses, nearest first,
 * and stop at the first cell that holds a hit no farther than where the ray
 * leaves it. Every segment met before that point lies in a cell already
 * walked, so the nearest hit, and the point, are exactly castRay's. The
 * viewer must be on the map. A ray that leaves the grid unstopped (one from
 * the map's edge, grazing it) tests `segments`, every one there is within its
 * reach, as castRay does, because what it meets lies off the map.
 */
function castRayThroughGrid(
  ox: number, oy: number,
  angle: number,
  grid: RayGrid,
  maxDist: number,
  segments: Seg[]
): Point {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const { cellSize, cols, rows, cells } = grid;
  let cx = Math.min(cols - 1, Math.max(0, Math.floor(ox / cellSize)));
  let cy = Math.min(rows - 1, Math.max(0, Math.floor(oy / cellSize)));
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  // How far along the ray a whole cell is, across and down, and how far it
  // is to the next column and row boundary.
  const tDeltaX = dx !== 0 ? Math.abs(cellSize / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(cellSize / dy) : Infinity;
  let tMaxX = dx > 0 ? ((cx + 1) * cellSize - ox) / dx : dx < 0 ? (cx * cellSize - ox) / dx : Infinity;
  let tMaxY = dy > 0 ? ((cy + 1) * cellSize - oy) / dy : dy < 0 ? (cy * cellSize - oy) / dy : Infinity;
  let minT = maxDist;

  for (;;) {
    const bucket = cells[cx * rows + cy];
    if (bucket) {
      for (const seg of bucket) {
        const t = raySegmentHit(ox, oy, dx, dy, seg);
        if (t < minT) minT = t;
      }
    }
    if (tMaxX < tMaxY) {
      if (minT <= tMaxX) break;
      cx += stepX;
      if (cx < 0 || cx >= cols) return castRay(ox, oy, angle, segments, maxDist);
      tMaxX += tDeltaX;
    } else {
      if (minT <= tMaxY) break;
      cy += stepY;
      if (cy < 0 || cy >= rows) return castRay(ox, oy, angle, segments, maxDist);
      tMaxY += tDeltaY;
    }
  }

  return { x: ox + dx * minT, y: oy + dy * minT };
}

/** From more walls than this on, only those near enough to matter are looked at. */
const NEAR_FROM = 200;

/** What sight needs of one list of walls on a map of one size, worked out once for all who look. */
interface SightWalls {
  walls: number;
  width: number;
  height: number;
  /** Every wall by its place, where there are more than NEAR_FROM. */
  near: WallGrid | null;
  /** The map's four edges, then every wall that blocks sight. */
  blocking: Seg[];
  /** All of `blocking` by its place; null where there is little of it, or coordinates that are no numbers. */
  rays: RayGrid | null;
}

/**
 * Kept with the list itself, so it goes when the list does. A list of walls is
 * replaced, never changed in place, by everyone who asks for sight.
 */
const sightWalls = new WeakMap<readonly WallSegment[], SightWalls>();

const segOf = (w: WallSegment): Seg => ({ ax: w.x1, ay: w.y1, bx: w.x2, by: w.y2 });

function sightWallsOf(walls: readonly WallSegment[], width: number, height: number): SightWalls {
  const kept = sightWalls.get(walls);
  if (kept && kept.width === width && kept.height === height && kept.walls === walls.length) return kept;
  const blocking: Seg[] = [
    { ax: 0, ay: 0, bx: width, by: 0 },          // top
    { ax: width, ay: 0, bx: width, by: height }, // right
    { ax: width, ay: height, bx: 0, by: height }, // bottom
    { ax: 0, ay: height, bx: 0, by: 0 },          // left
  ];
  for (const w of walls) if (blocksSight(w)) blocking.push(segOf(w));
  const gridded = blocking.length - 4 > RAY_GRID_FROM
    && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
    && blocking.every((s) => Number.isFinite(s.ax) && Number.isFinite(s.ay) && Number.isFinite(s.bx) && Number.isFinite(s.by));
  const made: SightWalls = {
    walls: walls.length, width, height, blocking,
    near: walls.length > NEAR_FROM ? new WallGrid(walls, 256, width, height) : null,
    rays: gridded ? buildRayGrid(blocking, width, height) : null,
  };
  sightWalls.set(walls, made);
  return made;
}

/** The map's edges and the walls that block sight and may lie within `radius` of a place: all that a look from there depends on. */
function blockingNear({ near, blocking }: SightWalls, { x, y }: Point, radius: number): Seg[] {
  if (!near) return blocking;
  return [...blocking.slice(0, 4), ...near.query(x, y, radius).filter(blocksSight).map(segOf)];
}

/**
 * The ends of every wall a look of this radius (in px, above 0) from a place
 * depends on, in order. While they, the place, the radius and the map's size
 * stay the same, so does its polygon, whatever else changed on the map: a
 * light's reach is kept when a door opens at the other end of a castle.
 */
export function wallsInReach(from: Point, walls: readonly WallSegment[], mapWidth: number, mapHeight: number, radius: number): Float64Array {
  const near = blockingNear(sightWallsOf(walls, mapWidth, mapHeight), from, radius);
  const ends = new Float64Array((near.length - 4) * 4);
  for (let i = 4; i < near.length; i++) {
    const at = (i - 4) * 4;
    ends[at] = near[i].ax; ends[at + 1] = near[i].ay; ends[at + 2] = near[i].bx; ends[at + 3] = near[i].by;
  }
  return ends;
}

/** Whether two lists of numbers hold the same ones in the same order. */
export function sameNumbers(a: Float64Array, b: Float64Array): boolean {
  return a.length === b.length && a.every((n, i) => n === b[i]);
}

/**
 * Compute the visibility polygon from `viewerPos` given `walls`.
 *
 * @param viewerPos   Token center in map-space pixels
 * @param walls       All wall segments on the map; the same list asked again costs no more preparing
 * @param mapWidth    Map image width in pixels (bounding box)
 * @param mapHeight   Map image height in pixels
 * @param sightRadius How far the viewer can see in pixels (0 = full map)
 * @returns VisibilityPolygon with sorted points, or polygon of whole map if no blockers
 */
export function computeVisibility(
  viewerPos: Point,
  walls: WallSegment[],
  mapWidth: number,
  mapHeight: number,
  sightRadius = 0
): VisibilityPolygon {
  const { x: ox, y: oy } = viewerPos;
  const maxDist = sightRadius > 0 ? sightRadius : Math.hypot(mapWidth, mapHeight) * 1.1;
  const prepared = sightWallsOf(walls, mapWidth, mapHeight);
  // The map's edges, and the walls within range that block sight.
  const segments = sightRadius > 0 ? blockingNear(prepared, viewerPos, maxDist) : prepared.blocking;

  // When the view is range-limited (e.g. a light source or a token's sight
  // radius), wall endpoints alone aren't enough to approximate a circular
  // boundary in open areas — with no nearby walls only the 4 map corners
  // contribute angles, producing a quadrilateral fan instead of a disc.
  // Add evenly-spaced perimeter samples so the capped polygon is round.
  const PERIMETER_SAMPLES = sightRadius > 0 ? 64 : 0;

  // An angle at each segment's ends, and a hair to either side.
  const angles = new Float64Array(segments.length * 6 + PERIMETER_SAMPLES);
  let n = 0;
  for (const { ax, ay, bx, by } of segments) {
    const a = Math.atan2(ay - oy, ax - ox);
    const b = Math.atan2(by - oy, bx - ox);
    angles[n++] = a - 0.0001; angles[n++] = a; angles[n++] = a + 0.0001;
    angles[n++] = b - 0.0001; angles[n++] = b; angles[n++] = b + 0.0001;
  }
  const step = (Math.PI * 2) / PERIMETER_SAMPLES;
  for (let i = 0; i < PERIMETER_SAMPLES; i++) angles[n++] = -Math.PI + i * step;
  // Sorted before they are cast, so one that several walls share (pieces that
  // meet, which is most of a castle) is cast once: its point is the same.
  angles.sort();

  // Through the grid where there is one, and only from a viewer on the map,
  // inside it; otherwise every ray tests every segment.
  const grid = ox >= 0 && oy >= 0 && ox <= mapWidth && oy <= mapHeight && segments.length - 4 > RAY_GRID_FROM ? prepared.rays : null;
  const points: Point[] = [];
  let last: Point | undefined;
  for (let i = 0; i < n; i++) {
    const angle = angles[i];
    if (i > 0 && angle === angles[i - 1]) continue;
    const point = grid
      ? castRayThroughGrid(ox, oy, angle, grid, maxDist, segments)
      : castRay(ox, oy, angle, segments, maxDist);
    // Deduplicate nearly identical points (within 0.5px)
    if (last && Math.abs(point.x - last.x) < 0.5 && Math.abs(point.y - last.y) < 0.5) continue;
    points.push(point);
    last = point;
  }
  return { points };
}

/**
 * Point-in-polygon test using the ray casting method.
 * Returns true if `point` is inside `visibilityPolygon`.
 */
export function isPointVisible(point: Point, visibilityPolygon: VisibilityPolygon): boolean {
  const { x, y } = point;
  const poly = visibilityPolygon.points;
  const n = poly.length;
  if (n < 3) return false;

  let inside = false;
  let j = n - 1;
  for (let i = 0; i < n; i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) {
      inside = !inside;
    }
    j = i;
  }
  return inside;
}

/** From this many questions on, a polygon's edges are filed by height: what a player sees of every sheltered square asks tens of thousands. */
const FILE_EDGES_FROM = 64;
const MOST_BANDS = 256;
interface Asked { times: number; left: number; right: number; top: number; bottom: number; test?: (p: Point) => boolean }
const asked = new WeakMap<VisibilityPolygon, Asked>();

/** isPointVisible, the same answer, quicker for a polygon asked about often: outside its box at once, and by its edges at that height. */
export function insidePolygon(p: Point, poly: VisibilityPolygon): boolean {
  let known = asked.get(poly);
  if (!known) {
    known = { times: 0, left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const { x, y } of poly.points) {
      if (x < known.left) known.left = x;
      if (x > known.right) known.right = x;
      if (y < known.top) known.top = y;
      if (y > known.bottom) known.bottom = y;
    }
    asked.set(poly, known);
  }
  // A hair of room, for an edge whose crossing rounds past its end.
  if (!(p.x >= known.left - 1e-6 && p.x <= known.right + 1e-6 && p.y >= known.top && p.y <= known.bottom)) return false;
  if (known.test) return known.test(p);
  if (++known.times >= FILE_EDGES_FROM) known.test = testByBands(poly, known);
  return isPointVisible(p, poly);
}

/** isPointVisible for one polygon, asking only the edges that reach the point's height. */
function testByBands({ points }: VisibilityPolygon, { top, bottom }: Asked): (p: Point) => boolean {
  if (points.length < 3 || !(bottom > top)) return () => false;
  const bands: Array<Array<[Point, Point]>> = Array.from({ length: Math.min(MOST_BANDS, points.length) }, () => []);
  const bandOf = (y: number) => Math.min(bands.length - 1, Math.floor(((y - top) / (bottom - top)) * bands.length));
  points.forEach((a, i) => {
    const b = points[i === 0 ? points.length - 1 : i - 1];
    if (a.y === b.y) return;
    for (let band = bandOf(Math.min(a.y, b.y)); band <= bandOf(Math.max(a.y, b.y)); band++) bands[band].push([a, b]);
  });
  return ({ x, y }) => {
    let inside = false;
    for (const [a, b] of bands[bandOf(y)]) {
      if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  };
}

/** How far short of a place a look at it ends, in px: a place on a wall's or a door's own line is seen from either side of it. */
const SHORT_PX = 2;

/** The point just short of `place` as seen from `eye`. */
export function shortOf(eye: Point, place: Point): Point {
  const away = Math.hypot(eye.x - place.x, eye.y - place.y);
  if (away <= SHORT_PX) return { x: eye.x, y: eye.y };
  return { x: place.x + ((eye.x - place.x) / away) * SHORT_PX, y: place.y + ((eye.y - place.y) / away) * SHORT_PX };
}

/** From this many lines asked of one long list of walls on, it is filed by place: who sees whom on a large map asks hundreds. */
const FILE_LINES_FROM = 8;
const linesAsked = new WeakMap<readonly WallSegment[], { times: number; walls: number; grid?: WallGrid }>();

/** The walls by their place, once enough lines were asked of them; null before, and for few walls or coordinates that are no numbers. */
function filedForLines(walls: readonly WallSegment[]): WallGrid | null {
  if (walls.length <= NEAR_FROM) return null;
  let known = linesAsked.get(walls);
  if (!known || known.walls !== walls.length) linesAsked.set(walls, known = { times: 0, walls: walls.length });
  if (known.grid) return known.grid;
  if (++known.times < FILE_LINES_FROM) return null;
  let [right, bottom] = [0, 0];
  for (const w of walls) {
    if (!(Number.isFinite(w.x1) && Number.isFinite(w.y1) && Number.isFinite(w.x2) && Number.isFinite(w.y2))) return null;
    right = Math.max(right, w.x1, w.x2);
    bottom = Math.max(bottom, w.y1, w.y2);
  }
  return known.grid = new WallGrid(walls, RAY_GRID_MIN_CELL, right, bottom);
}

/**
 * Whether a wall that blocks sight crosses the straight line from `a` to `b`,
 * both in map pixels (Mistwarden, 2026-12-14: a teleport's line of sight,
 * services/teleport.ts). The map's own edges do not count.
 */
export function sightLineBlocked(a: Point, b: Point, walls: readonly WallSegment[]): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const [left, right, top, bottom] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
  // A wall wholly to one side of the line's box cannot cross it: most walls of a large map.
  const aside = (w: WallSegment) => (w.x1 < left && w.x2 < left) || (w.x1 > right && w.x2 > right) || (w.y1 < top && w.y2 < top) || (w.y1 > bottom && w.y2 > bottom);
  const crosses = (w: WallSegment) => !aside(w) && blocksSight(w) && raySegmentHit(a.x, a.y, dx, dy, { ax: w.x1, ay: w.y1, bx: w.x2, by: w.y2 }) <= 1;
  return filedForLines(walls)?.someAlong(a.x, a.y, b.x, b.y, crosses) ?? walls.some(crosses);
}
