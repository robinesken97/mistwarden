// Added for Mistwarden on 2026-12-14.
/**
 * A campaign's optional and variant rules for 5E (2014): which are on
 * (Campaign.optionalRules), and the grid geometry two of them need: cover
 * (SRD 5.1, "Cover"; the DMG's corner-to-corner reading of it on a grid) and
 * flanking (the DMG's variant).
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/optionalRules.ts
 *   frontend/src/utils/rules/optionalRules.ts
 * byte for byte. backend/src/__tests__/keepInStep.test.ts compares the two.
 * The server reads it for an area's Dexterity save (services/areaZones.ts),
 * the client for an attack (rules/targetContext.ts).
 * ---------------------------------------------------------------------------
 *
 * Geometry is worked in grid squares on a square grid, x to the right and y
 * upward, as a token's stored position counts them (utils/tokenCentre.ts):
 * a token covers [x, x + width] by [y, y + height]. Walls are stored in map
 * pixels with y from the top, and are turned into squares here. On a
 * hex grid both are worked in map pixels, a token of any size on its one hex.
 */

import { cellCentre, isHexGrid, squareOrigin, type GridFrame } from '../tokenCentre';

// ---------------------------------------------------------------------------
// The switches
// ---------------------------------------------------------------------------

/** The optional rules a campaign can switch, in the order the Rules tab lists them. */
export const OPTIONAL_RULES = ['cover', 'flanking', 'feats', 'multiclassing', 'optionalFeatures'] as const;
export type OptionalRule = (typeof OPTIONAL_RULES)[number];
export type OptionalRules = Record<OptionalRule, boolean>;

/** A rule left out of the stored map: feats and multiclassing on; cover (a basic rule of the SRD, switched on by the DM), flanking (a DMG variant) and a class row's optional features off. */
export const OPTIONAL_RULE_DEFAULTS: Readonly<OptionalRules> = { cover: false, flanking: false, feats: true, multiclassing: true, optionalFeatures: false };

/** The stored map read with its defaults: anything but a boolean counts as left out. */
export function optionalRulesOf(stored: unknown): OptionalRules {
  const map = stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const out = { ...OPTIONAL_RULE_DEFAULTS };
  for (const rule of OPTIONAL_RULES) if (typeof map[rule] === 'boolean') out[rule] = map[rule] as boolean;
  return out;
}

// ---------------------------------------------------------------------------
// Cover
// ---------------------------------------------------------------------------

export const COVER_LEVELS = ['none', 'half', 'threeQuarters', 'total'] as const;
export type CoverLevel = (typeof COVER_LEVELS)[number];

/** What cover adds to AC and to Dexterity saves (SRD 5.1, "Cover"); total cover cannot be targeted at all. */
export const COVER_BONUS: Readonly<Record<CoverLevel, number>> = { none: 0, half: 2, threeQuarters: 5, total: 0 };
export const COVER_NAMES: Readonly<Record<CoverLevel, string>> = { none: 'No cover', half: 'Half cover', threeQuarters: 'Three-quarters cover', total: 'Total cover' };

/** "Half cover +2 AC", "Total cover"; empty for none. `what` is "AC" on an attack, "Dex save" on a save. */
export function coverLabel(level: CoverLevel, what = 'AC'): string {
  if (level === 'none') return '';
  return level === 'total' ? COVER_NAMES.total : `${COVER_NAMES[level]} +${COVER_BONUS[level]} ${what}`;
}

/** A token as the geometry reads it. */
export interface GridToken {
  id: string;
  position: { x: number; y: number };
  size?: { width: number; height: number } | null;
}

/** A map's frame, as tokenCentre.ts reads it. */
export interface GridMap {
  width?: number;
  height?: number;
  gridSize?: number;
  gridType?: string;
  gridOffsetX?: number;
  gridOffsetY?: number;
}

/** A wall segment as stored (types/walls.ts): map pixels, y from the top. */
export interface MapWall { x1: number; y1: number; x2: number; y2: number; type: string }

interface P { x: number; y: number }
interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Walls that block a line of effect: walls and closed or locked doors. An open door and a window do not (raycasting.ts blocksSight). */
const blocks = (w: MapWall) => w.type === 'wall' || w.type === 'door-closed' || w.type === 'door-locked';

/** How far a corner is moved into its own square, so a line to it does not run along a wall drawn on the grid line. */
const INSET = 0.01;
/** How far a creature's space is taken in before a line through it counts: a line along its edge passes it. */
const CREATURE_INSET = 0.1;
const EPS = 1e-9;

const footprint = (t: GridToken): Rect => ({ x0: t.position.x, y0: t.position.y, x1: t.position.x + (t.size?.width ?? 1), y1: t.position.y + (t.size?.height ?? 1) });

/** Whether the map is a square grid the geometry can read; a hex map or one without a grid size is not. */
export function squareGrid(map: GridMap): boolean {
  return !isHexGrid({ gridType: map.gridType ?? 'square' }) && (map.gridSize ?? 0) > 0 && (map.height ?? 0) > 0;
}

/** A hex map's frame, or null for a square map or one without a size. */
export function hexFrame(map: GridMap): GridFrame | null {
  const { width = 0, height = 0, gridSize = 0, gridType = 'square', gridOffsetX = 0, gridOffsetY = 0 } = map;
  return isHexGrid({ gridType }) && width > 0 && height > 0 && gridSize > 0 ? { width, height, gridSize, gridType, gridOffsetX, gridOffsetY } : null;
}

/** The corners of the hex `t` stands on, in map pixels in turn, drawn in toward its middle by `inset` of a hex's width. */
function hexCorners(t: GridToken, frame: GridFrame, inset: number): P[] {
  const c = cellCentre(t.position, frame);
  const r = (frame.gridSize / Math.sqrt(3)) * (1 - 2 * inset);
  const start = frame.gridType === 'hexFlat' ? 0 : Math.PI / 6;
  return Array.from({ length: 6 }, (_, i) => ({ x: c.x + r * Math.cos(start + (i * Math.PI) / 3), y: c.y + r * Math.sin(start + (i * Math.PI) / 3) }));
}

/** Whether segment a-b passes through the inside of a convex space whose corners run one way round (y down: clockwise). */
function throughSpace(a: P, b: P, corners: readonly P[]): boolean {
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < corners.length; i++) {
    const c = corners[i];
    const d = corners[(i + 1) % corners.length];
    const side = (p: P) => (d.x - c.x) * (p.y - c.y) - (d.y - c.y) * (p.x - c.x);
    const [from, to] = [side(a), side(b)];
    if (from <= 0 && to <= 0) return false;
    if (from < 0) t0 = Math.max(t0, from / (from - to));
    else if (to < 0) t1 = Math.min(t1, from / (from - to));
  }
  return t1 - t0 > EPS;
}

/** A map-pixel point (y from the top) in squares (y upward). */
function toSquares(p: P, map: GridMap): P {
  const g = map.gridSize ?? 1;
  const o = squareOrigin({ gridSize: g, gridOffsetX: map.gridOffsetX ?? 0, gridOffsetY: map.gridOffsetY ?? 0 });
  return { x: (p.x - o.x) / g, y: (map.height ?? 0) - (p.y - o.y) / g };
}

/** Whether segment a-b crosses segment c-d, touching at an end included. */
function crosses(a: P, b: P, c: P, d: P): boolean {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < EPS) return false;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t > EPS && t < 1 - EPS && u >= -EPS && u <= 1 + EPS;
}

/** The part of segment a-b inside `box` as [t0, t1] along it, or null where it misses (Liang–Barsky). */
function clip(a: P, b: P, box: Rect): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const edges: Array<[number, number]> = [[-dx, a.x - box.x0], [dx, box.x1 - a.x], [-dy, a.y - box.y0], [dy, box.y1 - a.y]];
  for (const [p, q] of edges) {
    if (Math.abs(p) < EPS) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

/** Whether segment a-b passes through the inside of a creature's space. */
function throughCreature(a: P, b: P, space: Rect): boolean {
  const inner = { x0: space.x0 + CREATURE_INSET, y0: space.y0 + CREATURE_INSET, x1: space.x1 - CREATURE_INSET, y1: space.y1 - CREATURE_INSET };
  const part = clip(a, b, inner);
  return !!part && part[1] - part[0] > EPS;
}

/** The corners of a square, each moved INSET into it. */
const squareCorners = (sx: number, sy: number): P[] => [
  { x: sx + INSET, y: sy + INSET }, { x: sx + 1 - INSET, y: sy + INSET }, { x: sx + INSET, y: sy + 1 - INSET }, { x: sx + 1 - INSET, y: sy + 1 - INSET },
];

/** The grid corners of a token's space, each moved INSET into the space: where the attacker may trace its lines from. */
function spaceCorners(t: GridToken): P[] {
  const r = footprint(t);
  const out: P[] = [];
  for (let x = r.x0; x <= r.x1 + EPS; x += 1) {
    for (let y = r.y0; y <= r.y1 + EPS; y += 1) {
      out.push({ x: Math.min(Math.max(x, r.x0 + INSET), r.x1 - INSET), y: Math.min(Math.max(y, r.y0 + INSET), r.y1 - INSET) });
    }
  }
  return out;
}

const LEVEL_RANK: Record<CoverLevel, number> = { none: 0, half: 1, threeQuarters: 2, total: 3 };
const byWalls = (blocked: number): CoverLevel => (blocked >= 4 ? 'total' : blocked === 3 ? 'threeQuarters' : blocked >= 1 ? 'half' : 'none');

/** coverFrom on a hex map. */
function hexCover(source: CoverSource, target: GridToken, frame: GridFrame, walls: readonly MapWall[], creatures: readonly GridToken[]): CoverLevel {
  const segs = walls.filter(blocks).map((w) => ({ a: { x: w.x1, y: w.y1 }, b: { x: w.x2, y: w.y2 } }));
  const others = creatures.filter((c) => c.id !== target.id && !('token' in source && c.id === source.token.id)).map((c) => hexCorners(c, frame, CREATURE_INSET));
  const to = hexCorners(target, frame, INSET);
  let best: CoverLevel = 'total';
  for (const c of 'token' in source ? hexCorners(source.token, frame, INSET) : [source.point]) {
    const open = to.filter((k) => !segs.some((w) => crosses(c, k, w.a, w.b)));
    const walled = to.length - open.length;
    const level: CoverLevel = walled === 6 ? 'total' : walled >= 4 ? 'threeQuarters' : walled >= 1 || open.some((k) => others.some((o) => throughSpace(c, k, o))) ? 'half' : 'none';
    if (LEVEL_RANK[level] < LEVEL_RANK[best]) best = level;
  }
  return best;
}

/** Where cover is traced from: an attacker's space, or the point an area spreads from (map pixels, y from the top). */
export type CoverSource = { token: GridToken } | { point: { x: number; y: number } };

/**
 * The cover `target` has against `source` (SRD 5.1, "Cover"; the DMG's grid reading): from a corner of the
 * attacker's space, or the area's point of origin, a line to each corner of one square of the target's space.
 * Walls that block sight block a line: one or two blocked lines give half cover, three three-quarters, all four
 * total. A creature between them (any line through another creature's space) gives half cover, as the SRD has
 * it. The attacker takes the corner and the square that give the least.
 * On a hex map the lines go to the six corners of the target's one hex: one to three blocked give half cover, four or
 * five three-quarters, all six total.
 * Null on a map without a size: no cover is worked out there.
 * shortcut: a creature gives half cover at most, whatever its size and however many lines it blocks; the roll's choice sets more by hand.
 */
export function coverFrom(source: CoverSource, target: GridToken, map: GridMap, walls: readonly MapWall[], creatures: readonly GridToken[]): CoverLevel | null {
  const hex = hexFrame(map);
  if (hex) return hexCover(source, target, hex, walls, creatures);
  if (!squareGrid(map)) return null;
  const segs = walls.filter(blocks).map((w) => ({ a: toSquares({ x: w.x1, y: w.y1 }, map), b: toSquares({ x: w.x2, y: w.y2 }, map) }));
  const others = creatures.filter((c) => c.id !== target.id && !('token' in source && c.id === source.token.id)).map(footprint);
  const from = 'token' in source ? spaceCorners(source.token) : [toSquares(source.point, map)];
  const t = footprint(target);
  let best: CoverLevel = 'total';
  for (let sx = t.x0; sx < t.x1 - EPS; sx += 1) {
    for (let sy = t.y0; sy < t.y1 - EPS; sy += 1) {
      const to = squareCorners(sx, sy);
      for (const c of from) {
        let walled = 0;
        let creature = false;
        for (const k of to) {
          if (segs.some((w) => crosses(c, k, w.a, w.b))) walled += 1;
          else if (!creature && others.some((o) => throughCreature(c, k, o))) creature = true;
        }
        const wallLevel = byWalls(walled);
        const level = creature && LEVEL_RANK[wallLevel] < LEVEL_RANK.half ? 'half' : wallLevel;
        if (LEVEL_RANK[level] < LEVEL_RANK[best]) best = level;
        if (best === 'none') return best;
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Flanking (DMG variant)
// ---------------------------------------------------------------------------

/**
 * Whether `attacker` and `ally` stand on opposite sides or corners of `target`'s space: the line between the
 * centres of their spaces passes through the inside of the target's space and leaves it by the side (or corner)
 * opposite the one it entered by. Adjacency, sides and whether each can act are the caller's to check.
 * On a hex map (`map`) the target's hex lies on the straight line between theirs.
 */
export function oppositeAcross(attacker: GridToken, ally: GridToken, target: GridToken, map: GridMap = {}): boolean {
  const hex = hexFrame(map);
  if (hex) {
    const [p, q, t] = [attacker, ally, target].map((c) => cellCentre(c.position, hex));
    const [u, v] = [{ x: p.x - t.x, y: p.y - t.y }, { x: q.x - t.x, y: q.y - t.y }];
    return u.x * v.x + u.y * v.y < 0 && Math.abs(u.x * v.y - u.y * v.x) < 1e-6 * hex.gridSize ** 2;
  }
  const centre = (t: GridToken): P => { const r = footprint(t); return { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 }; };
  const a = centre(attacker);
  const b = centre(ally);
  const box = footprint(target);
  const part = clip(a, b, box);
  if (!part || part[1] - part[0] < EPS) return false;
  const at = (t: number): P => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const mid = at((part[0] + part[1]) / 2);
  // Along an edge is not through the space.
  if (!(mid.x > box.x0 + EPS && mid.x < box.x1 - EPS && mid.y > box.y0 + EPS && mid.y < box.y1 - EPS)) return false;
  const sides = (p: P) => ({
    left: Math.abs(p.x - box.x0) < 1e-6, right: Math.abs(p.x - box.x1) < 1e-6,
    bottom: Math.abs(p.y - box.y0) < 1e-6, top: Math.abs(p.y - box.y1) < 1e-6,
  });
  const i = sides(at(part[0]));
  const o = sides(at(part[1]));
  return (i.left && o.right) || (i.right && o.left) || (i.top && o.bottom) || (i.bottom && o.top);
}
