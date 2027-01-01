// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.

/**
 * areaGeometry.ts
 * Grid snapping for area-of-effect templates, and what an area covers.
 *
 * The same file, byte for byte, in backend/src/utils and frontend/src/utils
 * (keepInStep.test.ts): the page draws areas with it, and the server works
 * out which tokens stand in a zone or an aura (services/areaZones.ts).
 *
 * AoE shapes used to be anchored at the *centre of the hovered square*, so a
 * 10 ft cube on a 5 ft grid — exactly two squares across — straddled four
 * squares by half a square in each direction instead of covering two cleanly.
 * The same offset skewed lines and cones.
 *
 * The rule that fixes it is the parity rule familiar from grid play: a span an
 * **even** number of squares wide has its edges on grid lines when it is
 * centred on a grid *intersection*, and an **odd** span does when it is centred
 * on a square *centre*. Snapping each axis by the parity of the span across it
 * puts every edge on a grid line.
 *
 * Cones and lines need a second thing the parity rule cannot give them: they are
 * *aimed*, so they need a point to emerge from as well as a square to sit in.
 * That is `squareExitPoint`, and the rule there is that the origin must be a
 * **continuous** function of the anchor and the aim — see its comment for why
 * anything that classifies the angle into sectors is wrong.
 *
 * All coordinates here are **map pixels with a top-left origin**, matching
 * coords.ts — grid lines fall on exact multiples of `gridSize`, so no
 * bottom-left flip is involved.
 */

import { SRD_SPELL_NAMES } from './rules/effects/srdSpellNames';
import { cellAt, cellCentre, cellOnMap, isHexGrid, squareOrigin, tokenCentre, type CentredToken, type GridFrame } from './tokenCentre';
import type { DarkFn } from './visibilityRule';

export interface Pt {
  x: number;
  y: number;
}

/** Snap a coordinate to the nearest grid line. */
export function snapToGridLine(value: number, gridSize: number): number {
  return Math.round(value / gridSize) * gridSize;
}

/** Snap a coordinate to the nearest square centre. */
export function snapToSquareCentre(value: number, gridSize: number): number {
  return (Math.floor(value / gridSize) + 0.5) * gridSize;
}

/**
 * Snap one axis so a span of `squares` squares centred on the result has both
 * its edges on grid lines.
 *
 * A fractional span (a 7.5 ft effect on a 5 ft grid) cannot align either way,
 * so it falls back to the square centre — a stable anchor that at least keeps
 * the shape under the cursor instead of drifting.
 */
export function snapSpanCentre(value: number, gridSize: number, squares: number): number {
  if (!Number.isInteger(squares)) return snapToSquareCentre(value, gridSize);
  return squares % 2 === 0
    ? snapToGridLine(value, gridSize)
    : snapToSquareCentre(value, gridSize);
}

/** How many grid squares a distance in feet covers. */
export function squaresFor(feet: number, feetPerSquare: number): number {
  if (!Number.isFinite(feetPerSquare) || feetPerSquare <= 0) return 0;
  return feet / feetPerSquare;
}

/**
 * The axis-aligned square a cube template covers.
 *
 * Cubes are deliberately **not** rotated. A rotated square cannot line up with
 * a square grid, and on a grid a cube occupies whole squares — so this snaps to
 * cover exactly `sideSquares × sideSquares` of them, centred near the cursor.
 *
 * Returns the top-left corner and side length in map pixels.
 */
export function cubeRect(
  cursor: Pt,
  gridSize: number,
  sideSquares: number
): { x: number; y: number; size: number } {
  const size = sideSquares * gridSize;
  const cx = snapSpanCentre(cursor.x, gridSize, sideSquares);
  const cy = snapSpanCentre(cursor.y, gridSize, sideSquares);
  return { x: cx - size / 2, y: cy - size / 2, size };
}

/**
 * Where a ray leaving the centre of a square crosses that square's edge.
 *
 * This is the point a cone or line aimed in `angleRad` actually emerges from.
 * It tracks the aim *continuously*, which is the whole point: the apex used to
 * be picked by classifying the angle into one of eight 45° sectors and snapping
 * each axis to a grid line or a square centre, so rotating a template made the
 * origin teleport between a handful of fixed spots instead of sweeping around
 * the square. Worse, the snap was direction-blind — aiming left and aiming
 * right produced the same point, so a leftward cone emerged from the right edge
 * and cut back through the caster.
 *
 * Aimed along an axis the ray lands on the midpoint of that edge; aimed exactly
 * diagonally it lands on the corner. Both fall out of the maths, so neither is
 * special-cased and there is no sector boundary to jump across.
 *
 * `centre` is expected to be a square centre, since that is what the anchor
 * snaps to; any point works, but the result is only "on the edge" for a centre.
 */
export function squareExitPoint(centre: Pt, gridSize: number, angleRad: number): Pt {
  const h = gridSize / 2;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);

  // Distance along the ray to each of the two candidate edges; the nearer one
  // is the crossing. A zero component divides to Infinity, so the other axis
  // wins — which is exactly right for an axis-aligned aim.
  const t = Math.min(h / Math.abs(cos), h / Math.abs(sin));

  // A non-finite angle (or a zero grid) leaves t unusable; fall back to the
  // centre rather than drawing the template off at NaN.
  if (!Number.isFinite(t)) return { x: centre.x, y: centre.y };

  return { x: centre.x + cos * t, y: centre.y + sin * t };
}

// Sphere and cylinder have no entry here on purpose. They sit on their anchor
// point: a circle does not tile squares whatever it is centred on, and that
// placement was not part of the reported misalignment.

/**
 * How a game system draws a cone. 5E: a cone's width at any point along
 * its length equals that point's distance from where it starts, so it is a
 * triangle whose far edge, at its full length, is as wide as it is long.
 * Fantasy d20: a quarter circle, a 90 degree sector of its length.
 * Both checked against the systems' rulebooks.
 */
export type ConeRule = 'width-equals-distance' | 'quarter-circle';

export type ConeOutline =
  | { kind: 'triangle'; points: [Pt, Pt, Pt] }
  | { kind: 'sector'; centre: Pt; radius: number; from: number; to: number };

/** A cone from `origin`, aimed along `angleRad`, `length` map pixels long. */
export function coneOutline(origin: Pt, angleRad: number, length: number, rule: ConeRule): ConeOutline {
  if (rule === 'quarter-circle') {
    return { kind: 'sector', centre: origin, radius: length, from: angleRad - Math.PI / 4, to: angleRad + Math.PI / 4 };
  }
  // The far edge's middle, a cone's length out, and half its width either side.
  const fx = origin.x + Math.cos(angleRad) * length;
  const fy = origin.y + Math.sin(angleRad) * length;
  const px = -Math.sin(angleRad) * (length / 2);
  const py = Math.cos(angleRad) * (length / 2);
  return { kind: 'triangle', points: [origin, { x: fx - px, y: fy - py }, { x: fx + px, y: fy + py }] };
}

// ── One path for every area: the preview, a placed area, and what it covers ──

/** What places an area: the fields a placed area stores (types/areas.ts), radians for the angle. */
export interface AreaSpec {
  shape: string;
  anchorX: number;
  anchorY: number;
  angle: number;
  sizeFt: number;
  widthFt: number | null;
  exact: boolean;
  /** The spell it was cast from; an area without one (drawn by hand) reaches through walls. */
  spellId?: string | null;
  label?: string | null;
  /** Where its caster stands, for a cube a creature casts: that is what walls are traced from. */
  from?: Pt;
}

/** A wall as cover reads it, in map pixels. */
export interface CoverWall { x1: number; y1: number; x2: number; y2: number }

/**
 * SRD 5.1, Areas of Effect: "If no unblocked straight line extends from the point of origin to a location within the area of
 * effect, that location isn't included". `walls`: what stops sight (raycasting.ts blocksSight); `round`: the areas they do not stop.
 */
export interface AreaCover { walls: readonly CoverWall[]; round: (area: Pick<AreaSpec, 'spellId' | 'label'>) => boolean }

/** SRD 5.1's spells whose text says that the area spreads around corners, for a reader that has no text at hand. */
const ROUND_CORNERS = new Set([
  'circle of death', 'cloudkill', 'darkness', 'delayed blast fireball', 'fireball', 'fog cloud', 'glyph of warding', 'incendiary cloud', 'insect plague', 'meteor swarm',
  'stinking cloud', 'sunburst',
]);
/** Whether a spell's area reaches round corners: its text or its name says so; a wall stands where it was put, whatever lies across it. */
export function goesRoundCorners(name: string | null | undefined, text?: string | null): boolean {
  const key = (name ?? '').trim().toLowerCase();
  return ROUND_CORNERS.has(key) || /^(?:wall of |wind wall$|blade barrier$)/.test(key) || /\bspreads? around corners\b/i.test(text ?? '');
}

/** The map's grid, its feet per square, its game system's cone and its campaign's rule for who is in an area. */
export interface AreaFrame extends GridFrame {
  feetPerSquare: number;
  coneRule: ConeRule;
  /** The campaign setting (utils/rules/tableRules.ts areaHit); left out, `centre`, the rule before squares counted (areaHitFor). */
  areaHit?: AreaHitSetting;
  /** The walls an area does not reach past (tableRules.ts wallsStopAreas); left out where who is in an area is not asked, or no wall stops one. */
  cover?: AreaCover;
  /** The campaign's rule for lines under `areaHit: 'touch'` (tableRules.ts lineHit); left out, AREA_HIT_BY_SHAPE's. */
  lineHit?: LineHitSetting;
}

export type AreaOutline = (
  | { kind: 'circle'; centre: Pt; radius: number }
  | { kind: 'polygon'; points: Pt[] }
  | { kind: 'sector'; centre: Pt; radius: number; from: number; to: number }
) & {
  /** Its point of origin and the walls near it, where walls stop it (AreaFrame `cover`): a square behind them is not in it. */
  cover?: { from: Pt; walls: readonly CoverWall[] };
};

/** Where an area lies, in map pixels from the top-left corner, and the point its label sits over. */
export interface AreaPath {
  outline: AreaOutline;
  origin: Pt;
}

/**
 * The point an area turns about, in map pixels: the anchor itself when it
 * was placed freely or on a hex map, otherwise the centre of the square it
 * was placed in, counted from the grid's offset.
 */
export function areaPivot(anchor: Pt, exact: boolean, frame: GridFrame): Pt {
  if (exact || isHexGrid(frame)) return { x: anchor.x, y: anchor.y };
  const o = squareOrigin(frame);
  return {
    x: o.x + snapToSquareCentre(anchor.x - o.x, frame.gridSize),
    y: o.y + snapToSquareCentre(anchor.y - o.y, frame.gridSize),
  };
}

/** The angle from an area's pivot to `aim`, in radians, as a cone or line placed there points. */
export function aimAngle(anchor: Pt, exact: boolean, aim: Pt, frame: GridFrame): number {
  const p = areaPivot(anchor, exact, frame);
  return Math.atan2(aim.y - p.y, aim.x - p.x);
}

/**
 * Where an area lies on the map. A square grid's offset is taken out, the
 * area worked out on squares from the corner and put back, so a template
 * lines up with the squares it is drawn over; hexes are not squares to snap
 * to, so an area on a hex map sits exactly where it was placed.
 */
export function areaPath(spec: AreaSpec, frame: AreaFrame): AreaPath {
  const path = plainPath(spec, frame);
  // A cube's point of origin lies on one of its faces, not in its middle, and nothing says on which: its caster's place stands in
  // for it, and a cube without one (placed by hand, a trap) is not stopped.
  if (!frame.cover || !spec.spellId || frame.cover.round(spec) || (spec.shape === 'cube' && !spec.from)) return path;
  // A cone or a line is traced from the middle of the square it starts in: its own first point lies on that square's edge, as a wall may.
  const from = (spec.shape === 'cube' && spec.from) || areaPivot({ x: spec.anchorX, y: spec.anchorY }, spec.exact, frame);
  const box = areaBounds(path.outline);
  const [g, minX, minY, maxX, maxY] = [frame.gridSize, Math.min(box.minX, from.x), Math.min(box.minY, from.y), Math.max(box.maxX, from.x), Math.max(box.maxY, from.y)];
  const walls = frame.cover.walls.filter((w) => Math.max(w.x1, w.x2) >= minX - g && Math.min(w.x1, w.x2) <= maxX + g && Math.max(w.y1, w.y2) >= minY - g && Math.min(w.y1, w.y2) <= maxY + g);
  return walls.length > 0 ? { ...path, outline: { ...path.outline, cover: { from, walls } } } : path;
}

/** Whether wall `w` crosses the line from `a` to `b`, its ends included. One that `a` lies on does not: an area placed on a wall's own line reaches both sides. */
function wallCrosses(a: Pt, b: Pt, w: CoverWall): boolean {
  const [rx, ry, sx, sy] = [b.x - a.x, b.y - a.y, w.x2 - w.x1, w.y2 - w.y1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return false;
  const t = ((w.x1 - a.x) * sy - (w.y1 - a.y) * sx) / den;
  const u = ((w.x1 - a.x) * ry - (w.y1 - a.y) * rx) / den;
  return t > 1e-9 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9;
}

/** How far a corner is moved towards its square's middle, so that a line to it does not run along a wall on the grid line (as optionalRules.ts INSET). */
const CORNER_INSET = 0.02;

/** Whether a square (a hex) has total cover from an area's point of origin: walls cross the line to every one of its corners, as optionalRules.ts coverFrom reads cover on a grid. */
function behindWalls(outline: AreaOutline, square: readonly Pt[]): boolean {
  if (!outline.cover) return false;
  const { from, walls } = outline.cover;
  const mid = { x: square.reduce((n, p) => n + p.x, 0) / square.length, y: square.reduce((n, p) => n + p.y, 0) / square.length };
  return square.every((p) => {
    const corner = { x: p.x + (mid.x - p.x) * CORNER_INSET, y: p.y + (mid.y - p.y) * CORNER_INSET };
    return walls.some((w) => wallCrosses(from, corner, w));
  });
}

/** Whether a creature whose middle passes `p` is in the area there (areaTriggers.ts movedInto by `footprint`). */
export const pointReached = (outline: AreaOutline, frame: GridFrame, p: Pt): boolean =>
  pointInArea(outline, p) && !(outline.cover && behindWalls(outline, squareAt(p, frame)));

function plainPath(spec: AreaSpec, frame: AreaFrame): AreaPath {
  const hex = isHexGrid(frame);
  const o = hex ? { x: 0, y: 0 } : squareOrigin(frame);
  const gs = frame.gridSize;
  const exact = spec.exact || hex;
  const anchor = { x: spec.anchorX - o.x, y: spec.anchorY - o.y };
  const pivot = exact ? anchor : { x: snapToSquareCentre(anchor.x, gs), y: snapToSquareCentre(anchor.y, gs) };
  const sizeSquares = squaresFor(spec.sizeFt, frame.feetPerSquare);
  const size = sizeSquares * gs;
  const width = squaresFor(spec.widthFt ?? 5, frame.feetPerSquare) * gs;
  const back = (p: Pt): Pt => ({ x: p.x + o.x, y: p.y + o.y });
  const angle = spec.angle;

  switch (spec.shape) {
    case 'cube': {
      // A free-placed cube sits on the pivot; otherwise it covers whole squares.
      const r = exact ? { x: pivot.x - size / 2, y: pivot.y - size / 2, size } : cubeRect(pivot, gs, sizeSquares);
      const points = [{ x: r.x, y: r.y }, { x: r.x + r.size, y: r.y }, { x: r.x + r.size, y: r.y + r.size }, { x: r.x, y: r.y + r.size }].map(back);
      return { outline: { kind: 'polygon', points }, origin: back({ x: r.x + r.size / 2, y: r.y + r.size / 2 }) };
    }
    case 'cone':
    case 'line': {
      // Out of the anchor square where the aim leaves it, unless placed freely.
      const from = exact ? pivot : squareExitPoint(pivot, gs, angle);
      if (spec.shape === 'cone') {
        const c = coneOutline(from, angle, size, frame.coneRule);
        return {
          outline: c.kind === 'sector'
            ? { kind: 'sector', centre: back(c.centre), radius: c.radius, from: c.from, to: c.to }
            : { kind: 'polygon', points: c.points.map(back) },
          origin: back(from),
        };
      }
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const px = -sin * (width / 2);
      const py = cos * (width / 2);
      const points = [
        { x: from.x + px, y: from.y + py },
        { x: from.x + cos * size + px, y: from.y + sin * size + py },
        { x: from.x + cos * size - px, y: from.y + sin * size - py },
        { x: from.x - px, y: from.y - py },
      ].map(back);
      return { outline: { kind: 'polygon', points }, origin: back(from) };
    }
    default:
      // A sphere or a cylinder: a circle about the pivot.
      return { outline: { kind: 'circle', centre: back(pivot), radius: size }, origin: back(pivot) };
  }
}

/**
 * A `turnEnd` area (Flaming Sphere) stands in ONE square of a square grid, the square its anchor lies in, whatever `exact` says and
 * wherever in the square the anchor is: its sphere is 5 ft across (that square's inscribed circle on 5-ft squares), and its dice reach `sizeFt`
 * from the square (3 x 3 squares for 5 ft). `withinTurnEndReach` is the rule; the outlines are what is drawn, picked and listed.
 * Null for any other area, and on a hex map (shortcut: there the area keeps `areaPath`'s drawing and the square rule as before).
 */
export interface TurnEndStand {
  cell: Pt;
  centre: Pt;
  sphere: AreaOutline;
  reach: AreaOutline;
}

export function turnEndStand(
  area: Pick<AreaSpec, 'anchorX' | 'anchorY' | 'sizeFt'> & { damageWhen?: string | null; kind?: string },
  frame: AreaFrame
): TurnEndStand | null {
  if (area.damageWhen !== 'turnEnd' || area.kind === 'trigger' || isHexGrid(frame)) return null;
  const cell = cellAt({ x: area.anchorX, y: area.anchorY }, frame);
  const centre = cellCentre(cell, frame);
  const half = (0.5 + Math.max(0, Math.floor(area.sizeFt / frame.feetPerSquare))) * frame.gridSize;
  const points = [
    { x: centre.x - half, y: centre.y - half }, { x: centre.x + half, y: centre.y - half },
    { x: centre.x + half, y: centre.y + half }, { x: centre.x - half, y: centre.y + half },
  ];
  return { cell, centre, sphere: { kind: 'circle', centre, radius: Math.min(0.5, 2.5 / frame.feetPerSquare) * frame.gridSize }, reach: { kind: 'polygon', points } };
}

/**
 * Whether a token stands within a `turnEnd` area's reach: a creature next to the square is 5 feet from it, every diagonal one
 * square (5E flat); a large token counts by its nearest square. Square counted from the square the anchor lies in. A creature
 * in that square is in reach on any map (squares of 10 feet are farther apart than the sphere's 5).
 */
export function withinTurnEndReach(
  area: Pick<AreaSpec, 'anchorX' | 'anchorY' | 'sizeFt'>,
  token: { position: Pt; size?: { width: number; height: number } | null },
  frame: AreaFrame
): boolean {
  const cell = cellAt({ x: area.anchorX, y: area.anchorY }, frame);
  const gap = (a: number, b: number, bw: number) => Math.max(0, b - (a + 1), a - (b + bw));
  const width = token.size?.width ?? 1;
  const height = token.size?.height ?? 1;
  const within = (a: number, b: number, bw: number) => b < a + 1 && a < b + bw;
  if (within(cell.x, token.position.x, width) && within(cell.y, token.position.y, height)) return true;
  const squares = Math.max(gap(cell.x, token.position.x, width), gap(cell.y, token.position.y, height));
  return (squares + 1) * frame.feetPerSquare <= area.sizeFt;
}

/** The tokens a placed area covers, as its Covers list names them: those within a `turnEnd` area's reach, else those it hits (areaHitFor). */
export function tokensInPlacedArea<T extends CentredToken>(
  tokens: readonly T[],
  area: AreaSpec & { damageWhen?: string | null; kind?: string; followTokenId?: string | null },
  frame: AreaFrame
): T[] {
  return turnEndStand(area, frame)
    ? tokens.filter((t) => withinTurnEndReach(area, t, frame))
    : tokensInArea(tokens, areaPath(area, frame).outline, frame, areaHitFor(area, frame));
}

/**
 * Where a placed area is drawn and picked: `areaPath`'s outline, but a `turnEnd` area's sphere in its square, and `reach` (the
 * quiet outline of what its dice meet) where it has one. `hit` is what a tap on the map picks it by.
 */
export function placedAreaPath(
  area: AreaSpec & { damageWhen?: string | null; kind?: string },
  frame: AreaFrame
): AreaPath & { reach: AreaOutline | null; hit: AreaOutline } {
  const stand = turnEndStand(area, frame);
  if (!stand) {
    const path = areaPath(area, frame);
    return { ...path, reach: null, hit: path.outline };
  }
  return { outline: stand.sphere, origin: stand.centre, reach: stand.reach, hit: stand.reach };
}

/** The path calls of a canvas context traceArea makes; written out, so the server's copy needs no DOM types. */
export interface PathContext {
  beginPath(): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
}

/** Trace an outline as the current path of `ctx`, to fill, stroke or clip. */
export function traceArea(ctx: PathContext, outline: AreaOutline): void {
  ctx.beginPath();
  if (outline.kind === 'circle') {
    ctx.arc(outline.centre.x, outline.centre.y, outline.radius, 0, Math.PI * 2);
    return;
  }
  if (outline.kind === 'sector') {
    ctx.moveTo(outline.centre.x, outline.centre.y);
    ctx.arc(outline.centre.x, outline.centre.y, outline.radius, outline.from, outline.to);
    ctx.closePath();
    return;
  }
  outline.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
}

/** Whether `p` lies inside an outline, its edge included. */
export function pointInArea(outline: AreaOutline, p: Pt): boolean {
  const EPS = 1e-9;
  if (outline.kind === 'circle') return Math.hypot(p.x - outline.centre.x, p.y - outline.centre.y) <= outline.radius + EPS;
  if (outline.kind === 'sector') {
    const dx = p.x - outline.centre.x;
    const dy = p.y - outline.centre.y;
    if (Math.hypot(dx, dy) > outline.radius + EPS) return false;
    if (dx === 0 && dy === 0) return true;
    const turn = 2 * Math.PI;
    const span = outline.to - outline.from;
    const along = (((Math.atan2(dy, dx) - outline.from) % turn) + turn) % turn;
    return along <= span + EPS || along >= turn - EPS;
  }
  // Inside or on an edge of a convex polygon: on one side of every edge.
  const pts = outline.points;
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (Math.abs(cross) <= EPS * Math.max(1, Math.hypot(b.x - a.x, b.y - a.y))) continue;
    const s = Math.sign(cross);
    if (sign !== 0 && s !== sign) return false;
    sign = s;
  }
  return true;
}

/** An outline's box, for culling to the screen and placing a popover. */
export function areaBounds(outline: AreaOutline): { minX: number; minY: number; maxX: number; maxY: number } {
  if (outline.kind !== 'polygon') {
    const { centre: c, radius: r } = outline;
    return { minX: c.x - r, minY: c.y - r, maxX: c.x + r, maxY: c.y + r };
  }
  const xs = outline.points.map((p) => p.x);
  const ys = outline.points.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

// ── Who is in an area: the squares it touches, and the creatures on them ──

/**
 * How a square (or hex) is hit by an area: `touch` when the area covers any
 * part of it, an edge or a corner shared alone not counting; `centre` when its
 * centre lies inside, the edge included; `{ share }` when the area covers at
 * least that part of it (a third: 1 / 3), with a small tolerance.
 */
export type AreaHit = 'touch' | 'centre' | { share: number };

/** The campaign setting (utils/rules/tableRules.ts areaHit): each shape's rule, or the centre as before. */
export type AreaHitSetting = 'touch' | 'centre';

/** The campaign setting for lines (utils/rules/tableRules.ts lineHit), read under `areaHit: 'touch'` only. */
export type LineHitSetting = 'centre' | 'third' | 'quarter' | 'touch';

/** What each line setting counts a square by: its centre, a third or a quarter of it covered, any part. */
export const LINE_HIT_RULES: Readonly<Record<LineHitSetting, AreaHit>> = {
  centre: 'centre',
  third: { share: 1 / 3 },
  quarter: { share: 0.25 },
  touch: 'touch',
};

/**
 * How a creature is hit: by any square it stands on (`touch` or `centre`, as a
 * square is), or `footprint`, the centre of its whole footprint, the rule
 * before squares counted. The campaign setting `centre` reads every area so;
 * auras ("within N feet of you") always do.
 */
export type CreatureHit = AreaHit | 'footprint';

/**
 * Each shape's rule under the campaign setting `touch`. A line's is the
 * campaign's `lineHit` (LINE_HIT_RULES); this value stands where none is
 * given. One value per shape: change it here.
 */
export const AREA_HIT_BY_SHAPE: Readonly<Record<string, AreaHit>> = {
  sphere: 'touch',
  cylinder: 'touch',
  cube: 'touch',
  cone: 'touch',
  line: 'centre',
};

/** A shape's rule for a square under the campaign setting `touch`: a line's by `lineHit`, any other's from AREA_HIT_BY_SHAPE. */
export function shapeHit(shape: string, frame: Pick<AreaFrame, 'lineHit'>): AreaHit {
  if (shape === 'line' && frame.lineHit) return LINE_HIT_RULES[frame.lineHit];
  return AREA_HIT_BY_SHAPE[shape] ?? 'touch';
}

/**
 * The rule one area is read by: `footprint` under the campaign setting
 * `centre` (or none, `frame.areaHit` left out) and for an aura, an area that
 * follows a creature; otherwise its shape's (shapeHit).
 */
export function areaHitFor(area: { shape: string; followTokenId?: string | null }, frame: Pick<AreaFrame, 'areaHit' | 'lineHit'>): CreatureHit {
  if (frame.areaHit !== 'touch' || area.followTokenId) return 'footprint';
  return shapeHit(area.shape, frame);
}

/** Steps along a sector's arc when it is taken as a polygon (areaOverlap.ts takes it so). */
const ARC_STEPS = 16;
/** Steps round a circle when its share of a cell is measured. */
const CIRCLE_STEPS = 128;
/** How far under a share a cell may fall and still count: a line at 45 degrees covers its neighbours by exactly a quarter. */
const SHARE_TOLERANCE = 1e-6;

/** A cell's corners, in map pixels: a square's four, a hex's six (its corner radius gridSize/√3, a point at the top on `hexPointy`). */
const cellPolygon = (cell: Pt, frame: GridFrame): Pt[] => squareAt(cellCentre(cell, frame), frame);

/** The same shape about any point. */
function squareAt(c: Pt, frame: GridFrame): Pt[] {
  const g = frame.gridSize;
  if (!isHexGrid(frame)) {
    const h = g / 2;
    return [{ x: c.x - h, y: c.y - h }, { x: c.x + h, y: c.y - h }, { x: c.x + h, y: c.y + h }, { x: c.x - h, y: c.y + h }];
  }
  const r = g / Math.sqrt(3);
  const start = frame.gridType === 'hexFlat' ? 0 : Math.PI / 6;
  return Array.from({ length: 6 }, (_, i) => ({ x: c.x + r * Math.cos(start + (i * Math.PI) / 3), y: c.y + r * Math.sin(start + (i * Math.PI) / 3) }));
}

/** An outline as a convex polygon: a sector as its centre and points along its arc; a circle has none. */
function outlinePolygon(outline: AreaOutline): Pt[] | null {
  if (outline.kind === 'circle') return null;
  if (outline.kind === 'polygon') return outline.points;
  const { centre, radius, from, to } = outline;
  const arc = Array.from({ length: ARC_STEPS + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / ARC_STEPS;
    return { x: centre.x + Math.cos(a) * radius, y: centre.y + Math.sin(a) * radius };
  });
  return [centre, ...arc];
}

/** A polygon's area, signed: positive when its corners run clockwise on the map (y down). */
function signedArea(points: readonly Pt[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** `subject` cut to the convex polygon `clip` (Sutherland–Hodgman): the part of it inside. */
function clipToConvex(subject: readonly Pt[], clip: readonly Pt[]): Pt[] {
  const turn = Math.sign(signedArea(clip)) || 1;
  let out: Pt[] = [...subject];
  for (let i = 0; i < clip.length && out.length > 0; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const side = (p: Pt) => turn * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j];
      const q = input[(j + 1) % input.length];
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
    }
  }
  return out;
}

/** The part of a cell an outline covers, 0 to 1: the cell cut to the outline's polygon (a circle taken as one of CIRCLE_STEPS sides). */
function coveredShare(outline: AreaOutline, cell: readonly Pt[]): number {
  const shape = outline.kind === 'circle'
    ? Array.from({ length: CIRCLE_STEPS }, (_, i) => ({
      x: outline.centre.x + outline.radius * Math.cos((2 * Math.PI * i) / CIRCLE_STEPS),
      y: outline.centre.y + outline.radius * Math.sin((2 * Math.PI * i) / CIRCLE_STEPS),
    }))
    : outlinePolygon(outline)!;
  const whole = Math.abs(signedArea(cell));
  return whole === 0 ? 0 : Math.abs(signedArea(clipToConvex(cell, shape))) / whole;
}

/** Whether an edge of `a` (a unit normal, so `eps` is pixels) has `b` wholly on its far side or just on it. */
function edgeSeparates(a: readonly Pt[], b: readonly Pt[], eps: number): boolean {
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = a[(i + 1) % a.length];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len === 0) continue;
    const nx = (q.y - p.y) / len;
    const ny = (p.x - q.x) / len;
    let aMin = Infinity;
    let aMax = -Infinity;
    let bMin = Infinity;
    let bMax = -Infinity;
    for (const v of a) { const d = nx * v.x + ny * v.y; aMin = Math.min(aMin, d); aMax = Math.max(aMax, d); }
    for (const v of b) { const d = nx * v.x + ny * v.y; bMin = Math.min(bMin, d); bMax = Math.max(bMax, d); }
    if (bMin >= aMax - eps || bMax <= aMin + eps) return true;
  }
  return false;
}

/** The shortest distance from `p` to the segment a–b. */
function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Whether an area hits one cell (a stored position: x from the left, y from
 * the bottom; a hex as tokenCentre.ts counts it). `touch`: the separating axis
 * test of the cell against the outline's convex polygon (a cone's arc as a
 * polygon), a circle by the distance to the cell's nearest point; both strict
 * by one small epsilon, so an edge on a grid line is no hit. `centre`: the
 * cell's centre inside, the edge included. `{ share }`: the cell cut to the
 * outline covers at least that part of it.
 */
export function cellTouched(outline: AreaOutline, frame: GridFrame, cell: Pt, hit: AreaHit): boolean {
  return cellCovered(outline, frame, cell, hit) && !(outline.cover && behindWalls(outline, cellPolygon(cell, frame)));
}

/** cellTouched by the outline alone, whatever walls stand between. */
function cellCovered(outline: AreaOutline, frame: GridFrame, cell: Pt, hit: AreaHit): boolean {
  if (hit === 'centre') return pointInArea(outline, cellCentre(cell, frame));
  const square = cellPolygon(cell, frame);
  if (hit !== 'touch') return coveredShare(outline, square) >= hit.share - SHARE_TOLERANCE;
  const eps = frame.gridSize * 1e-6;
  if (outline.kind === 'circle') {
    const { centre, radius } = outline;
    if (pointInArea({ kind: 'polygon', points: square }, centre)) return radius > eps;
    return square.some((a, i) => segmentDistance(centre, a, square[(i + 1) % square.length]) < radius - eps);
  }
  const shape = outlinePolygon(outline)!;
  return !edgeSeparates(shape, square, eps) && !edgeSeparates(square, shape, eps);
}

/**
 * Whether an area hits a creature. `footprint`: the centre of its whole
 * footprint inside, as before. Otherwise: on a square grid, any square it
 * stands on, whatever its size; on a hex map, its one hex. A token placed
 * between squares (freely, or on a map that does not snap) stands on its own
 * squares where it is: (x + i, y + j) for its size, the fraction kept.
 */
export function areaHitsToken(outline: AreaOutline, frame: GridFrame, token: CentredToken, hit: CreatureHit): boolean {
  const hex = isHexGrid(frame);
  if (hit === 'footprint' && (!outline.cover || hex)) return pointReached(outline, frame, tokenCentre(token, frame));
  if (hit !== 'footprint' && hex) return cellTouched(outline, frame, token.position, hit);
  const { x, y } = token.position;
  const ys = sideCells(y, token.size?.height);
  // By its middle, a creature is in where any square it stands on is reached.
  if (hit === 'footprint') return pointInArea(outline, tokenCentre(token, frame)) && sideCells(x, token.size?.width).some((cx) => ys.some((cy) => !behindWalls(outline, cellPolygon({ x: cx, y: cy }, frame))));
  return sideCells(x, token.size?.width).some((cx) => ys.some((cy) => cellTouched(outline, frame, { x: cx, y: cy }, hit)));
}

/**
 * The squares a creature's side stands on, from `at`: its own, the fraction kept. A side of a part square (Tiny; Medium on a
 * 10-ft map) stands in the map's squares it covers, never in one it only borders.
 */
function sideCells(at: number, side = 1): number[] {
  const whole = Number.isInteger(side);
  const from = whole ? at : Math.floor(at);
  const count = Math.max(1, whole ? side : Math.ceil(at + side) - from);
  return Array.from({ length: count }, (_, i) => from + i);
}

/**
 * Where a creature stands against an area: `in` when the rule in force (`hit`)
 * counts it; `edge` when the area touches a square it stands on but the rule
 * does not count it; `out` otherwise. For the target picker that offers the
 * creatures on the edge.
 */
export function areaPlace(outline: AreaOutline, frame: GridFrame, token: CentredToken, hit: CreatureHit): 'in' | 'edge' | 'out' {
  if (areaHitsToken(outline, frame, token, hit)) return 'in';
  return areaHitsToken(outline, frame, token, 'touch') ? 'edge' : 'out';
}

/**
 * The cells an outline hits, as stored positions, on the map only: what a map
 * marks for an area, an aura or a shape being aimed. `hit` is the campaign
 * setting: under `touch` the shape's own rule (shapeHit, a line's by
 * `frame.lineHit`), under `centre` each cell's centre. An aura passes `centre`.
 * `keep` (hex only): which positions count as on the map, for a drawing that
 * also lights the hexes the map's edge cuts.
 */
export function hitCells(outline: AreaOutline, frame: GridFrame & Pick<AreaFrame, 'lineHit'>, shape: string, hit: AreaHitSetting, keep: (cell: Pt) => boolean = (cell) => cellOnMap(cell, frame)): Pt[] {
  const rule: AreaHit = hit === 'touch' ? shapeHit(shape, frame) : 'centre';
  const box = areaBounds(outline);
  const out: Pt[] = [];
  if (!isHexGrid(frame)) {
    // y runs down in pixels and up in cells: the box's bottom is the lowest row.
    const low = cellAt({ x: box.minX, y: box.maxY }, frame);
    const high = cellAt({ x: box.maxX, y: box.minY }, frame);
    for (let x = Math.max(0, low.x); x <= Math.min(frame.width - 1, high.x); x++) {
      for (let y = Math.max(0, low.y); y <= Math.min(frame.height - 1, high.y); y++) {
        if (cellTouched(outline, frame, { x, y }, rule)) out.push({ x, y });
      }
    }
    return out;
  }
  // A hex whose part lies in the box has its centre within a hex's corner radius of it; stored positions follow pixels to within one.
  const g = frame.gridSize;
  const corners = [
    cellAt({ x: box.minX - g, y: box.minY - g }, frame), cellAt({ x: box.maxX + g, y: box.minY - g }, frame),
    cellAt({ x: box.minX - g, y: box.maxY + g }, frame), cellAt({ x: box.maxX + g, y: box.maxY + g }, frame),
  ];
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  for (let x = Math.min(...xs) - 1; x <= Math.max(...xs) + 1; x++) {
    for (let y = Math.min(...ys) - 1; y <= Math.max(...ys) + 1; y++) {
      if (keep({ x, y }) && cellTouched(outline, frame, { x, y }, rule)) out.push({ x, y });
    }
  }
  return out;
}

/**
 * The tokens an area hits by `hit` (areaHitsToken), wherever the token stands,
 * between squares or on a hex. Pass only the tokens this screen draws, so it
 * never names one the viewer cannot see.
 */
export function tokensInArea<T extends CentredToken>(tokens: readonly T[], outline: AreaOutline, frame: GridFrame, hit: CreatureHit): T[] {
  return tokens.filter((t) => areaHitsToken(outline, frame, t, hit));
}

/**
 * The outlines of the areas that are magical darkness (effect `magicalDarkness`).
 * Only those every reader is sent (audience ALL): the server and each browser
 * must name the same darkness, and a GM-only area is never sent to a player.
 * One that follows a token names it (`follows`), as fogAreas does.
 */
export function darknessOutlines(areas: ReadonlyArray<AreaSpec & { effect: string; audience: string; followTokenId?: string | null }>, frame: AreaFrame): DarknessOutline[] {
  return areas.filter((a) => a.effect === 'magicalDarkness' && a.audience === 'ALL')
    .map((a) => ({ ...areaPath(a, frame).outline, ...(a.followTokenId && { follows: a.followTokenId }) }));
}

/** The outline of a magical darkness, and the token it follows, if any. */
export type DarknessOutline = AreaOutline & { follows?: string };

/**
 * These areas with each one that follows a token about the centre of that token as it stands in `tokens`. The stored
 * anchor is moved only after a move is told, so sight worked out from the tokens must not go by it.
 */
export function areasAtTokens<A extends AreaSpec & { followTokenId?: string | null }>(areas: readonly A[], tokens: ReadonlyArray<CentredToken & { id: string }>, frame: GridFrame): A[] {
  return areas.map((a) => {
    const bearer = a.followTokenId ? tokens.find((t) => t.id === a.followTokenId) : undefined;
    if (!bearer) return a;
    const at = tokenCentre(bearer, frame);
    return { ...a, anchorX: at.x, anchorY: at.y, exact: true };
  });
}

/**
 * A light an area sheds (effect `light` or `dimLight`), as a map light: at the
 * area's centre, its radii in squares, as types/walls.ts LightSource has them.
 */
export interface AreaLight {
  id: string;
  x: number;
  y: number;
  brightRadius: number;
  dimRadius: number;
  color: string;
  enabled: boolean;
  flicker: boolean;
}

/** The warm white an area's light is drawn in. */
export const AREA_LIGHT_COLOR = '#fff2cc';

/**
 * The lights these areas shed: `light` bright to its radius and dim as far
 * again, `dimLight` dim to its radius. Only those every reader is sent
 * (audience ALL, not a trigger), so the server and each browser count the
 * same lights. A followed area's anchor is its token's centre, so its light
 * moves with the token (a Light cast on a shield).
 */
export function areaLights(areas: ReadonlyArray<AreaSpec & { id: string; effect: string; audience: string; kind?: string; element?: string | null }>, frame: AreaFrame): AreaLight[] {
  return areas.flatMap((a) => {
    if ((a.effect !== 'light' && a.effect !== 'dimLight') || a.audience !== 'ALL' || a.kind === 'trigger') return [];
    const { outline } = areaPath(a, frame);
    const centre = outline.kind === 'circle' || outline.kind === 'sector'
      ? outline.centre
      : { x: outline.points.reduce((s, p) => s + p.x, 0) / outline.points.length, y: outline.points.reduce((s, p) => s + p.y, 0) / outline.points.length };
    const squares = a.sizeFt / frame.feetPerSquare;
    return [{
      id: `area:${a.id}`, x: centre.x, y: centre.y,
      brightRadius: a.effect === 'light' ? squares : 0,
      dimRadius: a.effect === 'light' ? squares * 2 : squares,
      color: AREA_LIGHT_COLOR, enabled: true,
      // A fire spell's light flickers (Continual Flame); Light and Daylight stand still.
      flicker: a.element === 'fire',
    }];
  });
}

/** Whether a point lies in any of these outlines; undefined for none, which visibilityRule.ts reads as no darkness. */
export function darknessTest(outlines: readonly AreaOutline[]): ((p: Pt) => boolean) | undefined {
  return outlines.length === 0 ? undefined : (p) => outlines.some((o) => pointInArea(o, p));
}

/** An area no line of sight crosses (effect `heavilyObscured`), and the token it follows, if any. */
export interface FogArea {
  outline: AreaOutline;
  /** It counts only for a viewer who may be sent this token (utils/spirit-layer.ts sightScene). */
  follows?: string;
}

/**
 * The fog among these areas: Fog Cloud, Cloudkill and the like (effect `heavilyObscured`). Only what every reader is sent
 * (audience ALL, not a trigger), as darknessOutlines. Kept apart from the darkness, which is painted and follows rules of its own.
 */
export function fogAreas(areas: ReadonlyArray<AreaSpec & { effect: string; audience: string; kind?: string; followTokenId?: string | null }>, frame: AreaFrame): FogArea[] {
  return areas.filter((a) => a.effect === 'heavilyObscured' && a.audience === 'ALL' && a.kind !== 'trigger')
    .map((a) => ({ outline: areaPath(a, frame).outline, ...(a.followTokenId && { follows: a.followTokenId }) }));
}

/** A line that lies inside fog for no more than this, in px, only touches it. */
const GRAZE_PX = 0.01;

/**
 * Whether the line from `a` to `b` passes through an outline: one end lies in it, its edge included, or a stretch of the
 * line does. A line that only touches a corner or runs along an edge does not. Worked out exactly, not sampled: outlines
 * are convex (a sector is at most a half circle), so what lies inside is one stretch, cut down edge by edge.
 */
export function lineCrossesArea(outline: AreaOutline, a: Pt, b: Pt): boolean {
  if (pointInArea(outline, a) || pointInArea(outline, b)) return true;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return false;
  let from = 0;
  let to = 1;
  /** Keep what lies on the inner side of the line through `p`, `(nx, ny)` pointing inward. */
  const keep = (p: Pt, nx: number, ny: number): void => {
    const start = (a.x - p.x) * nx + (a.y - p.y) * ny;
    const slope = dx * nx + dy * ny;
    if (slope === 0) {
      // Beside the edge all the way; along it is outside.
      if (start <= 1e-9 * Math.hypot(nx, ny)) to = -1;
    } else if (slope > 0) from = Math.max(from, -start / slope);
    else to = Math.min(to, -start / slope);
  };
  if (outline.kind === 'polygon') {
    const pts = outline.points;
    const middle = { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
    for (let i = 0; i < pts.length && from < to; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      const nx = p.y - q.y;
      const ny = q.x - p.x;
      const inward = (middle.x - p.x) * nx + (middle.y - p.y) * ny >= 0 ? 1 : -1;
      keep(p, nx * inward, ny * inward);
    }
  } else {
    const { centre: c, radius } = outline;
    const nearest = ((c.x - a.x) * dx + (c.y - a.y) * dy) / (length * length);
    const away = Math.hypot(a.x + dx * nearest - c.x, a.y + dy * nearest - c.y);
    if (away >= radius) return false;
    const half = Math.sqrt(radius * radius - away * away) / length;
    from = Math.max(from, nearest - half);
    to = Math.min(to, nearest + half);
    if (outline.kind === 'sector') {
      keep(c, -Math.sin(outline.from), Math.cos(outline.from));
      keep(c, Math.sin(outline.to), -Math.cos(outline.to));
    }
  }
  return (to - from) * length > GRAZE_PX;
}

/** What a map's darkness and fog do to sight, as visibilityRule.ts asks it; undefined for neither. */
export function sightTest(darkness: readonly AreaOutline[], fog: ReadonlyArray<Pick<FogArea, 'outline'>>): DarkFn | undefined {
  const dark: DarkFn | undefined = darknessTest(darkness);
  if (fog.length === 0) return dark;
  return Object.assign((p: Pt) => dark?.(p) ?? false, { fogBetween: (a: Pt, b: Pt) => fog.some((f) => lineCrossesArea(f.outline, a, b)) });
}

/** sightTest of the areas on a map: the one call for a caller that holds the areas themselves. */
export function areaSightTest(areas: Parameters<typeof fogAreas>[0], frame: AreaFrame): DarkFn | undefined {
  return sightTest(darknessOutlines(areas, frame), fogAreas(areas, frame));
}

/** Whether an area makes its squares difficult terrain: its own switch, the older `difficult` effect, or a dearer foot (`movementCost`); a trigger never. */
export function makesDifficult(area: { difficultTerrain?: boolean; effect?: string; kind?: string; movementCost?: number | null }): boolean {
  return area.kind !== 'trigger' && (area.difficultTerrain === true || area.effect === 'difficult' || (area.movementCost ?? 0) >= 2);
}

/**
 * The setting hitCells reads one area by: the campaign's (`frame.areaHit`,
 * left out `centre`), but `centre` for an aura, an area that follows a
 * creature (areaHitFor).
 */
export const areaCellSetting = (area: { shape: string; followTokenId?: string | null }, frame: Pick<AreaFrame, 'areaHit'>): AreaHitSetting =>
  (areaHitFor(area, frame) === 'footprint' ? 'centre' : 'touch');

/**
 * The squares these areas make difficult terrain, as "x,y" (x from the left,
 * y from the bottom, as token positions count; utils/movementCost.ts cellKey):
 * each square of the map one hits (hitCells; on a hex map each hex). Only
 * areas every reader is sent (audience ALL), so the server's count and each
 * browser's ruler agree.
 */
export function areaDifficultCells(
  areas: ReadonlyArray<AreaSpec & { audience: string; difficultTerrain?: boolean; effect?: string; kind?: string; movementCost?: number | null; followTokenId?: string | null }>,
  frame: AreaFrame
): Set<string> {
  const keys = new Set<string>();
  for (const a of areas) {
    if (a.audience !== 'ALL' || !makesDifficult(a)) continue;
    for (const c of hitCells(areaPath(a, frame).outline, frame, a.shape, areaCellSetting(a, frame))) keys.add(`${c.x},${c.y}`);
  }
  return keys;
}

/**
 * The squares where a foot costs more than difficult terrain's 2, by "x,y" as
 * areaDifficultCells counts them: the feet a foot costs there, the dearest
 * area's (Plant Growth, Wall of Thorns: 4; `movementCost`). Areas every
 * reader is sent only; a trigger never.
 */
export function areaMovementCosts(
  areas: ReadonlyArray<AreaSpec & { audience: string; movementCost?: number | null; kind?: string; followTokenId?: string | null }>,
  frame: AreaFrame
): Map<string, number> {
  const costs = new Map<string, number>();
  for (const a of areas) {
    const cost = a.movementCost ?? 0;
    if (a.audience !== 'ALL' || a.kind === 'trigger' || cost <= 2) continue;
    for (const key of areaDifficultCells([{ ...a, difficultTerrain: true }], frame)) costs.set(key, Math.max(cost, costs.get(key) ?? 0));
  }
  return costs;
}

/** Whether an area was made by magic: cast from a spell of the library, or named after one of the SRD's. What else the table draws is the ground itself. */
export const areaIsMagical = (area: { spellId?: string | null; label?: string | null }): boolean =>
  !!area.spellId || SRD_SPELL_NAMES.has((area.label ?? '').trim().toLowerCase());

/** A wall area's middle line, in map pixels: what it blocks. */
export interface AreaWall {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  blocksSight: boolean;
  blocksMovement: boolean;
}

/**
 * The walls among these areas: each line that blocks sight or movement, as
 * the segment down its middle (a Wall of Fire is opaque). Other shapes block
 * nothing.
 */
export function areaWalls(
  areas: ReadonlyArray<AreaSpec & { id: string; blocksSight?: boolean; blocksMovement?: boolean }>,
  frame: AreaFrame
): AreaWall[] {
  return areas.flatMap((a) => {
    if (a.shape !== 'line' || !(a.blocksSight || a.blocksMovement)) return [];
    const { outline } = areaPath(a, frame);
    if (outline.kind !== 'polygon') return [];
    const [p0, p1, p2, p3] = outline.points;
    return [{
      id: a.id, x1: (p0.x + p3.x) / 2, y1: (p0.y + p3.y) / 2, x2: (p1.x + p2.x) / 2, y2: (p1.y + p2.y) / 2,
      blocksSight: a.blocksSight === true, blocksMovement: a.blocksMovement === true,
    }];
  });
}
