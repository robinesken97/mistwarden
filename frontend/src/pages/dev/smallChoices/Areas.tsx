// Added for Mistwarden on 2026-12-20.
// ============================================
// The squares an area counts, lightly tinted under its true shape (owner, 20.12.: "Form behalten + zählende Felder leicht getönt").
// The app's own layers on one canvas each: drawAreas (shape, edge, label) with the tint drawn before it, page-local. The tinted
// cells come from the rule that hits: a cell whose centre lies inside the outline (areaDifficultCells with its audience and
// terrain filters set aside), a Flaming Sphere's from withinTurnEndReach. Creatures are plain discs; a ring says "hit", by the
// server's rule (token centre inside the outline; nearest square for the sphere). Names are SRD 5.1 or invented.
// Round 2 (20.12.): the stepped line is thinner and weaker than the shape's own line; the labels are drawn by this page, clear of every outline,
// stepped line and token frame (drawAreas' own plate sits on the outline); ?s=pair shows a Large pair under today's rule and the proposed one.
// Round 3 (20.12.): ?s=paar (V and Z side by side) | deckung (V in three strengths) | kegel | wuerfel; V = the whole squares of the box round the shape, Z = the squares whose middle lies in it; ?a=0.14 the tint, ?map=light.
// Round 4 (20.12.): the switch "Squares that are hit": ?s=r4&p=fireball-aus|fireball-an|kegel-aus|kegel-an|linie-aus|linie-an|gross-aus|gross-an&look=a|b&map=light (one picture each), ?s=r4all (all of them),
// ?s=r4schalter (the real Show on map group with the fifth row). Off = V (round 3); on = H: only the hit squares, one connected outline and an even fill above the effect.
// Round 5 (20.12.): switch off = the shape alone (owner: no square round it), on = the hit squares; every square the shape touches is hit (?s=r5&p=fireball|kegel|linie|gross|aura|fireball-aus|kegel-heute|linie-heute|fireball-heute, ?s=r5all, ?s=r5stats); the rule is page-local (cellsBy), the build plan puts it in utils/areaGeometry.ts.
// Query: ?s=all | circle2 | fireball | cone | line | cube | sphere | large | pair | free | hex | stats  ?map=dark|light  ?t=0 (today) | 1 (weak) | 2 (strong)  ?m=fill | edge | both (default both)  ?rule=centre | any
// ============================================

import { useEffect, useRef } from 'react';
import { drawAreas } from '@/components/campaign/map/layers/drawAreas';
import { areaBounds, placedAreaPath } from '@/components/campaign/map/aoeGeometry';
import { themeRgb } from '@/components/campaign/map/themeRgb';
import { drawMapTip, mapTipBox, mapTipFont } from '@/components/campaign/map/mapTip';
import { areaStyle } from '@/components/campaign/map/layers/drawAreas';
import { createAreaFxCache } from '@/components/campaign/map/layers/drawAreaFx';
import { areaShow } from '@/components/campaign/map/areaDisplay';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { areaDifficultCells, areaPath, pointInArea, withinTurnEndReach, type AreaFrame, type AreaOutline, type Pt } from '@/utils/areaGeometry';
import { cellCentre } from '@/utils/tokenCentre';
import type { MapArea } from '@/types/areas';
import { MockNote } from '../targetPick/parts';
import { RowGroup } from '@/components/ui/Row';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { AREA_SWITCHES } from '@/components/campaign/DisplaySettings';

const q = new URLSearchParams(window.location.search);
const WHICH = q.get('s') ?? 'all';
const LIGHT = q.get('map') === 'light';
const MODE = q.get('m') === 'edge' ? 'edge' : q.get('m') === 'fill' ? 'fill' : 'both';
const STRENGTH = q.get('t') === '2' ? 2 : 1;
const RULE_PAGE: Rule = q.get('rule') === 'any' ? 'any' : 'centre';
/** ?t=0: today's look, no tint. */
const TINT = q.get('t') !== '0';
/** ?a=0.14: the round 3 tint strength (V and Z pictures). */
const ALPHA3 = Number(q.get('a') ?? '0.14');
/** The tint's alpha: two strengths to choose from. */
const ALPHA = { dark: { 1: 0.2, 2: 0.36 }, light: { 1: 0.3, 2: 0.42 } } as const;

const frameOf = (width: number, height: number, cell: number, gridType = 'square'): AreaFrame => ({ width, height, gridSize: cell, gridType, gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' });

const area = (over: Partial<MapArea>): MapArea => ({
  id: 'a', authorId: null, audience: 'ALL', shape: 'sphere', anchorX: 0, anchorY: 0, angle: 0, sizeFt: 5, widthFt: null,
  exact: false, element: 'fire', animated: false, label: null, spellId: null,
  followTokenId: null, remainingRounds: 10, effect: 'damage', damage: '8d6', damageType: 'fire', saveAbility: 'dex', saveDc: 15, blocksSight: false, blocksMovement: false, difficultTerrain: false,
  movementCost: null, damageWhen: null, concentrationOf: null,
  kind: 'area', triggerFiresOn: null, triggerCreatureType: null, onceOnly: false, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  createdAt: '2026-12-20T00:00:00.000Z', ...over,
}) as unknown as MapArea;

/** Who is hit: today the creature's centre inside the outline; proposed, any one of the squares it stands on counted. */
type Rule = 'centre' | 'any';
type Cre = { name: string; col: number; row: number; size: 1 | 2 | 3; friendly?: boolean };
interface Scene { id: string; title: string; note: string; cols: number; rows: number; cell: number; area: MapArea; more?: MapArea[]; creatures?: Cre[]; gridType?: string; cells?: CellRule; strongLine?: boolean; anyOf?: boolean }
/** Round 3 (20.12.): V = the complete square around the shape (whole grid squares), Z = only the squares whose middle lies in the shape. */
type Variant = 'V' | 'Z' | 'H';

/** A cell's top-left corner and size in pixels: cell.y counts from the bottom, rows from the top. */
const middleOf = (col: number, row: number, cell: number) => ({ x: (col + 0.5) * cell, y: (row + 0.5) * cell });

/** The counted cells as "x,y" (y from the bottom): the same rule that hits. */
export function counted(a: MapArea, frame: AreaFrame): Set<string> {
  if (a.damageWhen === 'turnEnd') {
    const keys = new Set<string>();
    for (let x = 0; x < frame.width; x++) for (let y = 0; y < frame.height; y++) if (withinTurnEndReach(a, { position: { x, y } }, frame)) keys.add(`${x},${y}`);
    return keys;
  }
  if (frame.gridType !== 'square') {
    // Hexes: the same rule, every hex whose centre lies inside the outline (areaDifficultCells is square-only).
    const keys = new Set<string>();
    const { outline } = areaPath(a, frame);
    for (let x = 0; x < frame.width; x++) for (let y = 0; y < frame.height; y++) if (pointInArea(outline, cellCentre({ x, y }, frame))) keys.add(`${x},${y}`);
    return keys;
  }
  return areaDifficultCells([{ ...a, audience: 'ALL', difficultTerrain: true }], frame);
}

/** V: every whole grid square of the box round the shape (round 3). Keys as in `counted` (y from the bottom). */
export function boxCells(a: MapArea, frame: AreaFrame): Set<string> {
  const gs = frame.gridSize;
  const path = placedAreaPath(a, frame);
  const b = areaBounds(path.reach ?? path.outline);
  const e = 0.02 * gs;
  const c0 = Math.floor((b.minX + e) / gs), c1 = Math.ceil((b.maxX - e) / gs) - 1, r0 = Math.floor((b.minY + e) / gs), r1 = Math.ceil((b.maxY - e) / gs) - 1;
  const keys = new Set<string>();
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) keys.add(`${c},${frame.height - 1 - r}`);
  return keys;
}
const cellsOf = (v: Variant, a: MapArea, frame: AreaFrame) => (v === 'V' ? boxCells(a, frame) : counted(a, frame));
/** Round 4: look a = outline and fill in the element's colour lightened over the full effect; b = the effect itself dimmed to half while the switch is on. */
const LOOK = q.get('look') === 'b' ? 'b' : 'a';

/** Whether a creature is hit: its centre inside the outline (the sphere: its nearest square within reach). */
function hitBy(a: MapArea, frame: AreaFrame, c: Cre): boolean {
  if (a.damageWhen === 'turnEnd') return withinTurnEndReach(a, { position: { x: c.col, y: frame.height - c.row - c.size }, size: { width: c.size, height: c.size } }, frame);
  const mid = middleOf(c.col + (c.size - 1) / 2, c.row + (c.size - 1) / 2, frame.gridSize);
  return pointInArea(areaPath(a, frame).outline, mid);
}

/** Large (2 x 2) creatures at every grid crossing: how many touch the area, are hit with a square untinted, or touch without being hit. */
export function largeStats(a: MapArea, frame: AreaFrame) {
  const cells = counted(a, frame);
  let touching = 0, hitPartial = 0, missTouch = 0, hitAll = 0;
  for (let col = 0; col < frame.width - 1; col++) {
    for (let row = 0; row < frame.height - 1; row++) {
      const squares = [[col, row], [col + 1, row], [col, row + 1], [col + 1, row + 1]].map(([c, r]) => cells.has(`${c},${frame.height - 1 - r}`));
      const n = squares.filter(Boolean).length;
      const hit = hitBy(a, frame, { name: '', col, row, size: 2 });
      if (n === 0 && !hit) continue;
      touching++;
      if (hit && n < 4) hitPartial++;
      else if (hit) hitAll++;
      else missTouch++;
    }
  }
  return { touching, hitAll, hitPartial, missTouch };
}

/** The proposal: a creature is hit as soon as one of the squares it stands on is a counted one (cells keyed x,y with y from the bottom, row from the top). */
function hitByAny(a: MapArea, frame: AreaFrame, c: Cre): boolean {
  if (a.damageWhen === 'turnEnd') return hitBy(a, frame, c);
  const cells = counted(a, frame);
  for (let dc = 0; dc < c.size; dc++) for (let dr = 0; dr < c.size; dr++) if (cells.has(`${c.col + dc},${frame.height - 1 - (c.row + dr)}`)) return true;
  return false;
}


// ── Round 5: the squares a shape touches ──
/** Which squares an area hits: `centre` today's rule (the square's middle inside), `touch` any shared area, `half` at least half of the square covered. */
type CellRule = 'centre' | 'touch' | 'half' | 'third' | 'quarter';
/** The share of a square a shape must cover, for the rules that ask for one. */
const MIN_COVER: Partial<Record<CellRule, number>> = { half: 0.5, third: 1 / 3, quarter: 0.25 };

/** A convex polygon for a polygon or a sector (the arc in 24 steps), else null (a circle). */
function polyOf(o: AreaOutline): Pt[] | null {
  if (o.kind === 'polygon') return o.points;
  if (o.kind === 'sector') {
    const pts: Pt[] = [o.centre];
    for (let i = 0; i <= 24; i++) { const a = o.from + ((o.to - o.from) * i) / 24; pts.push({ x: o.centre.x + o.radius * Math.cos(a), y: o.centre.y + o.radius * Math.sin(a) }); }
    return pts;
  }
  return null;
}

/** Whether the outline and the axis-aligned square share AREA (an edge or a corner alone does not count). Convex outlines: separating axes. */
export function touchesSquare(o: AreaOutline, x0: number, y0: number, x1: number, y1: number): boolean {
  const E = 1e-6;
  if (o.kind === 'circle') {
    const dx = Math.max(x0 - o.centre.x, 0, o.centre.x - x1), dy = Math.max(y0 - o.centre.y, 0, o.centre.y - y1);
    return Math.hypot(dx, dy) < o.radius - E;
  }
  const pts = polyOf(o) as Pt[];
  const axes: Pt[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }];
  pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; const n = Math.hypot(b.x - a.x, b.y - a.y) || 1; axes.push({ x: -(b.y - a.y) / n, y: (b.x - a.x) / n }); });
  const rect = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  return axes.every((ax) => {
    const pa = pts.map((p) => p.x * ax.x + p.y * ax.y), pb = rect.map((p) => p.x * ax.x + p.y * ax.y);
    return Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb)) > E;
  });
}

/** The share (0 to 1) of the square the outline covers: a polygon or sector exactly (Sutherland-Hodgman), a circle by 60 x 60 samples. */
export function coverOf(o: AreaOutline, x0: number, y0: number, x1: number, y1: number): number {
  let pts = polyOf(o);
  if (!pts) {
    const N = 60;
    let n = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (pointInArea(o, { x: x0 + ((i + 0.5) / N) * (x1 - x0), y: y0 + ((j + 0.5) / N) * (y1 - y0) })) n++;
    return n / (N * N);
  }
  const edges: Array<(p: Pt) => number> = [(p) => p.x - x0, (p) => x1 - p.x, (p) => p.y - y0, (p) => y1 - p.y];
  for (const d of edges) {
    const out: Pt[] = [];
    pts.forEach((a, i) => {
      const b = (pts as Pt[])[(i + 1) % (pts as Pt[]).length], da = d(a), db = d(b);
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }); }
    });
    pts = out;
    if (!pts.length) return 0;
  }
  let area = 0;
  pts.forEach((a, i) => { const b = (pts as Pt[])[(i + 1) % (pts as Pt[]).length]; area += a.x * b.y - b.x * a.y; });
  return Math.abs(area) / 2 / ((x1 - x0) * (y1 - y0));
}

/** The squares an area hits by `rule`, keys as `counted` (y from the bottom). A turn-end sphere keeps its own reach rule. */
export function cellsBy(a: MapArea, frame: AreaFrame, rule: CellRule): Set<string> {
  if (rule === 'centre' || a.damageWhen === 'turnEnd' || frame.gridType !== 'square') return counted(a, frame);
  const gs = frame.gridSize, { outline } = areaPath(a, frame), b = areaBounds(outline), keys = new Set<string>();
  for (let x = Math.max(0, Math.floor(b.minX / gs)); x <= Math.min(frame.width - 1, Math.floor(b.maxX / gs)); x++) {
    for (let r = Math.max(0, Math.floor(b.minY / gs)); r <= Math.min(frame.height - 1, Math.floor(b.maxY / gs)); r++) {
      const x0 = x * gs, y0 = r * gs;
      if (!touchesSquare(outline, x0, y0, x0 + gs, y0 + gs)) continue;
      const min = MIN_COVER[rule];
      if (min !== undefined && coverOf(outline, x0, y0, x0 + gs, y0 + gs) < min - 1e-6) continue;
      keys.add(`${x},${frame.height - 1 - r}`);
    }
  }
  return keys;
}

/** A creature is hit as soon as any square it stands on is in the set. */
function hitAnySquare(cells: Set<string>, frame: AreaFrame, c: Cre): boolean {
  for (let dc = 0; dc < c.size; dc++) for (let dr = 0; dr < c.size; dr++) if (cells.has(`${c.col + dc},${frame.height - 1 - (c.row + dr)}`)) return true;
  return false;
}

const A = (over: Partial<MapArea>, cell: number, at: [number, number], exactCrossing = false) =>
  area({ anchorX: at[0] * cell, anchorY: at[1] * cell, exact: exactCrossing, ...over });

const mk = (cols: number, rows: number, cell: number) => ({ cols, rows, cell });
const SCENES: Scene[] = (() => {
  const s1 = mk(7, 6, 60), s2 = mk(13, 13, 36), s3 = mk(9, 7, 54), s4 = mk(13, 6, 40), s5 = mk(8, 6, 56), s6 = mk(9, 7, 54);
  return [
    { id: 'circle2', title: 'Kreis, 10 ft Durchmesser', note: 'Auf einer Gitterkreuzung: vier Felder, die Tönung reicht in die Ecken.', ...s1,
      area: A({ shape: 'sphere', sizeFt: 5, label: '10 ft across' }, s1.cell, [3, 3], true), creatures: [{ name: 'Wolf', col: 2, row: 2, size: 1 }, { name: 'Goblin', col: 4, row: 2, size: 1 }, { name: 'Imp', col: 1, row: 3, size: 1 }, { name: 'Scout', col: 5, row: 4, size: 1 }] },
    { id: 'fireball', title: 'Feuerball, 20 ft Radius', note: '49 Felder zählen, der Rand folgt dem Kreis.', ...s2,
      area: A({ shape: 'sphere', sizeFt: 20, label: 'Fireball' }, s2.cell, [6.5, 6.5]), creatures: [] },
    { id: 'cone', title: 'Kegel, 15 ft', note: 'Ein Feld zählt, wenn seine Mitte im Kegel liegt.', ...s3,
      area: A({ shape: 'cone', sizeFt: 15, angle: 0.43, label: 'Burning Hands' }, s3.cell, [1.5, 2.5]), creatures: [] },
    { id: 'line', title: 'Linie, 40 x 5 ft', note: 'Schräg gezielt: ein Feld zählt, wenn seine Mitte im Streifen liegt.', ...s4,
      area: A({ shape: 'line', sizeFt: 40, widthFt: 5, angle: 0.22, element: 'lightning', label: 'Lightning Bolt' }, s4.cell, [1.5, 1.5]), creatures: [] },
    { id: 'cube', title: 'Würfel, 15 ft', note: 'Form und Tönung sind dieselben Felder.', ...s5,
      area: A({ shape: 'cube', sizeFt: 15, element: 'cold', label: 'Cube' }, s5.cell, [3.5, 2.5]), creatures: [] },
    { id: 'sphere', title: 'Flaming Sphere, 3 x 3', note: 'Die neun Felder, die die Kugel am Zugende trifft.', ...s6,
      area: A({ shape: 'sphere', sizeFt: 5, damageWhen: 'turnEnd', label: 'Flaming Sphere', remainingRounds: 80, damage: '2d6' }, s6.cell, [4.5, 3.5]), creatures: [{ name: 'Ogre', col: 5, row: 2, size: 1 }, { name: 'Imp', col: 2, row: 4, size: 1 }, { name: 'Giant Spider', col: 7, row: 3, size: 1 }] },
  ];
})();

/** Round 3 scenes (20.12.). Circles of an even number of squares across stand on a grid crossing (anchor at whole numbers, exact), so the box is whole squares. */
const X = 40;
function fireballX(): Scene {
  const s = mk(13, 13, 36);
  return { id: 'fireballx', title: 'Feuerball', note: '', ...s, area: A({ shape: 'sphere', sizeFt: 20, label: 'Fireball' }, s.cell, [6, 7], true),
    creatures: [{ name: 'Wolf', col: 5, row: 5, size: 1 }, { name: 'Imp', col: 9, row: 3, size: 1 }, { name: 'Scout', col: 11, row: 6, size: 1 }] };
}
function deckungScene(): Scene {
  const s = mk(13, 12, 36);
  return { id: 'deckung', title: 'Feuerball und Kreis', note: '', ...s, area: A({ shape: 'sphere', sizeFt: 20, label: 'Fireball' }, s.cell, [5, 6], true),
    more: [A({ id: 'b', shape: 'sphere', sizeFt: 5, label: '10 ft across' }, s.cell, [11, 6], true)], creatures: [] };
}
function coneScene(): Scene { const s = mk(13, 8, X); return { id: 'cone3', title: 'Kegel 15 ft schräg', note: '', ...s, area: A({ shape: 'cone', sizeFt: 15, angle: 0.43, label: 'Burning Hands' }, s.cell, [1.5, 3.5]), creatures: [] }; }
function coneFlat(): Scene { const s = mk(13, 7, X); return { id: 'cone-flat', title: 'Kegel 15 ft gerade', note: '', ...s, area: A({ shape: 'cone', sizeFt: 15, angle: 0, label: 'Burning Hands' }, s.cell, [1.5, 3.5]), creatures: [] }; }
function lineFlat(): Scene { const s = mk(13, 5, X); return { id: 'line-flat', title: 'Linie 40 x 5 ft', note: '', ...s, area: A({ shape: 'line', sizeFt: 40, widthFt: 5, angle: 0, element: 'lightning', label: 'Lightning Bolt' }, s.cell, [1.5, 3.5]), creatures: [] }; }
function lineSlant(): Scene { const s = mk(13, 6, X); return { id: 'line-slant', title: 'Linie schräg', note: '', ...s, area: A({ shape: 'line', sizeFt: 40, widthFt: 5, angle: 0.22, element: 'lightning', label: 'Lightning Bolt' }, s.cell, [1.5, 1.5]), creatures: [] }; }
function lineSlant12(): Scene { const s = mk(13, 6, X); return { id: 'line-slant12', title: 'Linie schräg 12 Grad', note: '', ...s, area: A({ shape: 'line', sizeFt: 40, widthFt: 5, angle: (12 * Math.PI) / 180, element: 'lightning', label: 'Lightning Bolt' }, s.cell, [1.5, 1.5]), creatures: [] }; }
function cubeScene(): Scene { const s = mk(8, 6, 56); return { ...SCENES[4], ...s, id: 'cube3', area: A({ shape: 'cube', sizeFt: 15, element: 'cold', label: 'Cube' }, s.cell, [3.5, 2.5]) }; }
function sphereScene(): Scene { const s = mk(9, 7, 54); return { ...SCENES[5], ...s, id: 'sphere3' }; }

/** Large creatures at the edge of a Fireball: one hit with squares untinted, one touching without being hit. Found by the page, not placed by hand. */
function largeScene(): Scene {
  const base = SCENES[1];
  const frame = frameOf(base.cols, base.rows, base.cell);
  const cells = counted(base.area, frame);
  const squaresOf = (col: number, row: number) => [[col, row], [col + 1, row], [col, row + 1], [col + 1, row + 1]].filter(([c, r]) => cells.has(`${c},${frame.height - 1 - r}`)).length;
  let hit: Cre | null = null, miss: Cre | null = null;
  for (let col = 9; col < frame.width - 1; col++) for (let row = 0; row < frame.height - 1; row++) {
    const c: Cre = { name: 'Ogre', col, row, size: 2 };
    const n = squaresOf(col, row);
    // the east side, in the upper half (hit) and the lower half (miss), so they do not crowd
    if (!hit && row < 6 && n === 2 && hitBy(base.area, frame, c)) hit = c;
    if (!miss && row >= 8 && n >= 1 && n < 4 && !hitBy(base.area, frame, c)) miss = { name: 'Troll', col, row, size: 2 };
  }
  return { ...base, id: 'large', title: 'Große Figuren am Rand', note: 'Zwei Große Figuren (2 x 2) am Rand eines Feuerballs.', creatures: [hit, miss].filter(Boolean) as Cre[] };
}

function freeScene(): Scene {
  const base = SCENES[0];
  return { ...base, id: 'free', title: 'Placed freely', note: 'Alt held, the circle between the crossings: the counted squares are those whose middle lies in it.', cols: 9, rows: 7, cell: 54,
    area: area({ shape: 'sphere', sizeFt: 10, exact: true, anchorX: 4.3 * 54, anchorY: 3.7 * 54, label: '20 ft across' }),
    creatures: [{ name: 'Wolf', col: 2, row: 2, size: 1 }, { name: 'Scout', col: 5, row: 4, size: 1 }] };
}

function hexScene(): Scene {
  return { id: 'hex', title: 'A hex map', note: 'Hexes: the same rule (a hex counts when its middle lies in the circle). Left: today, the outline alone. Right: the tinted hexes (areaDifficultCells is square-only, so a build adds this).', cols: 11, rows: 8, cell: 46, gridType: 'hexPointy',
    area: area({ shape: 'sphere', sizeFt: 15, exact: true, anchorX: 5.5 * 46, anchorY: 4 * 46, label: 'Fireball' }), creatures: [] };
}


/** Round 4: the outer (and inner) boundary of a set of squares as closed clockwise loops in map pixels, collinear points dropped. */
export function loopsOf(keys: Set<string>, cell: number, rows: number): Array<Array<[number, number]>> {
  const edges = new Map<string, Array<[number, number]>>();
  const add = (a: [number, number], b: [number, number]) => { const k = `${a[0]},${a[1]}`; edges.set(k, [...(edges.get(k) ?? []), b]); };
  const has = (x: number, y: number) => keys.has(`${x},${y}`);
  for (const key of keys) {
    const [cx, cy] = key.split(',').map(Number);
    const x0 = cx * cell, y0 = (rows - 1 - cy) * cell, x1 = x0 + cell, y1 = y0 + cell;
    if (!has(cx, cy + 1)) add([x0, y0], [x1, y0]);
    if (!has(cx + 1, cy)) add([x1, y0], [x1, y1]);
    if (!has(cx, cy - 1)) add([x1, y1], [x0, y1]);
    if (!has(cx - 1, cy)) add([x0, y1], [x0, y0]);
  }
  const out: Array<Array<[number, number]>> = [];
  while (edges.size) {
    const [startKey, firsts] = edges.entries().next().value as [string, Array<[number, number]>];
    const start = startKey.split(',').map(Number) as [number, number];
    const pts: Array<[number, number]> = [start];
    let next = firsts.shift() as [number, number];
    if (!firsts.length) edges.delete(startKey);
    while (next[0] !== start[0] || next[1] !== start[1]) {
      pts.push(next);
      const k = `${next[0]},${next[1]}`, list = edges.get(k) as Array<[number, number]>;
      next = list.shift() as [number, number];
      if (!list.length) edges.delete(k);
    }
    out.push(pts.filter((p, i) => { const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length]; return (p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0]); }));
  }
  return out;
}

/** The colour mixed towards white by k (0 to 1), at alpha a. */
const lighten = (rgba: string, k: number, a: number) => rgba.replace(/rgba?\(([^,]+),([^,]+),([^,]+)[^)]*\)/, (_m, r, g, b) => `rgba(${[r, g, b].map((v) => Math.round(+v + (255 - +v) * k)).join(',')},${a})`);

const shade = (rgba: string, k: number) => rgba.replace(/rgba?\(([^,]+),([^,]+),([^,]+)[^)]*\)/, (_m, r, g, b) => `rgba(${Math.round(+r * k)},${Math.round(+g * k)},${Math.round(+b * k)},1)`);
const rgbaOf = (rgba: string, alpha: number) => rgba.replace(/rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)/, `rgba($1,$2,$3,${alpha})`);

/**
 * The area's name as the app's own map tip, put by the page where it touches nothing: above, else below, else left or right of the box that holds the
 * shape, its reach and every counted square (so never on an outline or the stepped line), and outside every creature's frame. Owner of the placement: this page.
 */
function drawLabel(ctx: CanvasRenderingContext2D, scene: Scene, frame: AreaFrame, keys: Set<string>, zoom: number, list: Cre[]): void {
  const text = scene.area.label;
  if (!text) return;
  const unit = 1 / zoom, cell = frame.gridSize;
  const path = placedAreaPath(scene.area, frame);
  const b = areaBounds(path.reach ?? path.outline);
  const o = areaBounds(path.outline);
  let box = { minX: Math.min(b.minX, o.minX), minY: Math.min(b.minY, o.minY), maxX: Math.max(b.maxX, o.maxX), maxY: Math.max(b.maxY, o.maxY) };
  for (const key of keys) {
    const [cx, cy] = key.split(',').map(Number);
    const x0 = cx * cell, y0 = (frame.height - 1 - cy) * cell;
    box = { minX: Math.min(box.minX, x0), minY: Math.min(box.minY, y0), maxX: Math.max(box.maxX, x0 + cell), maxY: Math.max(box.maxY, y0 + cell) };
  }
  const size = Math.max(10, 12 / zoom);
  const { height: h, padX } = mapTipBox(size, unit);
  ctx.save(); ctx.font = mapTipFont(size); const w = ctx.measureText(text).width + padX * 2; ctx.restore();
  const gap = 10 * unit, W = frame.width * cell, H = frame.height * cell, mx = (box.minX + box.maxX) / 2, my = (box.minY + box.maxY) / 2;
  const frames = list.map((c) => ({ x0: c.col * cell - gap / 2, y0: c.row * cell - gap / 2, x1: (c.col + c.size) * cell + gap / 2, y1: (c.row + c.size) * cell + gap / 2 }));
  const tries = [{ x: mx, y: box.minY - gap - h / 2 }, { x: mx, y: box.maxY + gap + h / 2 }, { x: box.minX - gap - w / 2, y: my }, { x: box.maxX + gap + w / 2, y: my }];
  const free = (t: { x: number; y: number }) => t.x - w / 2 >= 10 * unit && t.x + w / 2 <= W - 10 * unit && t.y - h / 2 >= 10 * unit && t.y + h / 2 <= H - 10 * unit
    && frames.every((f) => t.x + w / 2 < f.x0 || t.x - w / 2 > f.x1 || t.y + h / 2 + 3 * unit < f.y0 || t.y - h / 2 > f.y1);
  const at = tries.find(free) ?? tries[0];
  drawMapTip(ctx, text, at.x, at.y, size, unit, { edge: areaStyle(scene.area.element).stroke });
}

function Stage({ scene, tint = TINT, fill = 'square', rule = RULE_PAGE, variant, alpha = ALPHA3, light = LIGHT, maxPx }: { scene: Scene; tint?: boolean; fill?: 'square' | 'hex'; rule?: Rule; variant?: Variant; alpha?: number; light?: boolean; maxPx?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { cols, rows, cell } = scene;
    const frame = frameOf(cols, rows, cell, scene.gridType);
    const cache = createAreaFxCache();
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width } = canvas.getBoundingClientRect();
      const zoom = width / (cols * cell);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(rows * cell * zoom * dpr);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      ctx.fillStyle = light ? 'rgb(226, 220, 203)' : 'rgb(38, 42, 34)';
      ctx.fillRect(0, 0, cols * cell, rows * cell);
      ctx.strokeStyle = light ? 'rgba(40, 30, 20, 0.28)' : 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 1 / zoom;
      if (frame.gridType === 'square') {
        for (let i = 0; i <= cols; i++) { ctx.beginPath(); ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, rows * cell); ctx.stroke(); }
        for (let i = 0; i <= rows; i++) { ctx.beginPath(); ctx.moveTo(0, i * cell); ctx.lineTo(cols * cell, i * cell); ctx.stroke(); }
      }
      const style = areaStyle(scene.area.element);
      const keys = counted(scene.area, frame);
      const hexPath = (cx: number, cy: number) => {
        const r = cell / Math.sqrt(3);
        ctx.beginPath();
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; const px = cx + r * Math.cos(a); const py = cy + r * Math.sin(a); if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
        ctx.closePath();
      };
      if (frame.gridType !== 'square') {
        for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) { const c = cellCentre({ x, y }, frame); hexPath(c.x, c.y); ctx.stroke(); }
      }
      if (tint && !variant && MODE !== 'fill' && frame.gridType === 'square') {
        // The other idea: no fill, the counted squares' outer boundary as a stepped line.
        // Weaker than the shape's own 2 px line, which stays full: 1.25 px at 70 %, in the element's colour (on the light map a darker one of it).
        ctx.strokeStyle = rgbaOf(light ? shade(style.stroke, 0.6) : style.stroke, 0.7);
        ctx.lineWidth = 1.25 / zoom;
        ctx.lineCap = 'butt';
        const has = (x: number, y: number) => keys.has(`${x},${y}`);
        ctx.beginPath();
        for (const key of keys) {
          const [cx, cy] = key.split(',').map(Number);
          const x0 = cx * cell, y0 = (rows - 1 - cy) * cell;
          if (!has(cx, cy + 1)) { ctx.moveTo(x0, y0); ctx.lineTo(x0 + cell, y0); }
          if (!has(cx, cy - 1)) { ctx.moveTo(x0, y0 + cell); ctx.lineTo(x0 + cell, y0 + cell); }
          if (!has(cx - 1, cy)) { ctx.moveTo(x0, y0); ctx.lineTo(x0, y0 + cell); }
          if (!has(cx + 1, cy)) { ctx.moveTo(x0 + cell, y0); ctx.lineTo(x0 + cell, y0 + cell); }
        }
        ctx.stroke();
      }
      if (tint && !variant && !(MODE === 'edge' && frame.gridType === 'square')) {
        ctx.fillStyle = rgbaOf(style.stroke, ALPHA[light ? 'light' : 'dark'][STRENGTH]);
        for (const key of keys) {
          const [cx, cy] = key.split(',').map(Number);
          if (frame.gridType === 'square') ctx.fillRect(cx * cell, (rows - 1 - cy) * cell, cell, cell);
          else if (fill === 'hex') { const c = cellCentre({ x: cx, y: cy }, frame); hexPath(c.x, c.y); ctx.fill(); }
        }
      }
      const areas = [scene.area, ...(scene.more ?? [])];
      const shown = areas.map((ar) => (variant === 'H' ? cellsBy(ar, frame, scene.cells ?? 'centre') : variant ? cellsOf(variant, ar, frame) : counted(ar, frame)));
      const hitSet = scene.cells ? cellsBy(scene.area, frame, scene.cells) : null;
      const edgeCells = scene.anyOf ? cellsBy(scene.area, frame, 'touch') : null;
      if (variant && variant !== 'H') {
        areas.forEach((ar, i) => {
          const st = areaStyle(ar.element);
          ctx.fillStyle = rgbaOf(light ? shade(st.stroke, 0.6) : st.stroke, alpha);
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (const key of shown[i]) {
            const [cx, cy] = key.split(',').map(Number);
            const px = cx * cell, py = (rows - 1 - cy) * cell;
            ctx.fillRect(px, py, cell, cell);
            x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px + cell); y1 = Math.max(y1, py + cell);
          }
          if (variant === 'V') {
            // the quiet edge of the box: one thin line, half strength
            ctx.strokeStyle = rgbaOf(light ? shade(st.stroke, 0.6) : st.stroke, 0.5);
            ctx.lineWidth = 1 / zoom;
            ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
          }
        });
      }
      const viewport: Viewport = { zoom, panOffset: { x: 0, y: 0 }, gridSize: cell, mapWidth: cols, mapHeight: rows };
      const list = scene.creatures ?? [];
      const dots = list.map((c) => ({ ...middleOf(c.col + (c.size - 1) / 2, c.row + (c.size - 1) / 2, cell), r: (c.size * cell) / 2 }));
      // The app's own name plate sits on the outline and its token dots hang on the token frame: both off here, the page draws the name clear of everything.
      const dim = variant === 'H' && LOOK === 'b';
      if (dim) ctx.globalAlpha = 0.5;
      drawAreas(ctx, { areas, frame, showGmOnly: true, now: null, selectedId: null, highlighted: [], visible: null, cache, show: { ...areaShow(), names: false, dots: false } }, viewport);
      if (dim) ctx.globalAlpha = 1;
      void dots;
      if (variant === 'H') {
        // Above the effect: every hit square whole, one connected outline round all of them, an even fill. A dark casing under the light line keeps it readable on bright fire.
        areas.forEach((ar, i) => {
          const st = areaStyle(ar.element);
          const path = new Path2D();
          for (const loop of loopsOf(shown[i], cell, rows)) { loop.forEach(([px, py], k) => (k === 0 ? path.moveTo(px, py) : path.lineTo(px, py))); path.closePath(); }
          ctx.lineJoin = 'round';
          ctx.fillStyle = light ? rgbaOf(shade(st.stroke, 0.55), 0.3) : lighten(st.stroke, 0.6, LOOK === 'b' ? 0.3 : 0.26);
          ctx.fill(path, 'nonzero');
          ctx.strokeStyle = light ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.5)'; ctx.lineWidth = 4.5 / zoom; ctx.stroke(path);
          ctx.strokeStyle = light ? rgbaOf(shade(st.stroke, 0.5), 1) : lighten(st.stroke, 0.7, 1); ctx.lineWidth = 2 / zoom; ctx.stroke(path);
        });
      }
      if (scene.strongLine) {
        // Round 5: the aura's circle line is drawn stronger than the app's grey one, so the radius reads; page-only.
        const o = areaPath(scene.area, frame).outline;
        if (o.kind === 'circle') { ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'; ctx.lineWidth = 2 / zoom; ctx.beginPath(); ctx.arc(o.centre.x, o.centre.y, o.radius, 0, Math.PI * 2); ctx.stroke(); }
      }
      areas.forEach((ar, i) => drawLabel(ctx, { ...scene, area: ar }, frame, variant ? shown[i] : keys, zoom, list));
      for (const c of list) {
        const m = middleOf(c.col + (c.size - 1) / 2, c.row + (c.size - 1) / 2, cell);
        // its footprint: the squares it stands on
        ctx.strokeStyle = light ? 'rgba(20, 20, 19, 0.7)' : 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.5 / zoom;
        ctx.strokeRect(c.col * cell + 2, c.row * cell + 2, c.size * cell - 4, c.size * cell - 4);
        ctx.beginPath(); ctx.arc(m.x, m.y, c.size * cell * 0.34, 0, Math.PI * 2);
        ctx.fillStyle = c.friendly ? 'rgb(108, 157, 226)' : 'rgb(218, 134, 128)'; ctx.fill();
        ctx.fillStyle = 'rgb(20, 20, 19)'; ctx.font = `700 ${Math.round(cell * 0.3 * (c.size >= 2 ? 1.4 : 1))}px 'Inter', system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(c.name[0], m.x, m.y + 1);
        if (hitSet && scene.area.damageWhen !== 'turnEnd' ? (scene.cells === 'centre' && !scene.anyOf ? hitBy(scene.area, frame, c) : hitAnySquare(hitSet, frame, c)) : (rule === 'any' ? hitByAny : hitBy)(scene.area, frame, c)) {
          ctx.lineWidth = 3 / zoom; ctx.strokeStyle = light ? 'rgb(20, 20, 19)' : 'rgba(255, 255, 255, 0.95)';
          ctx.beginPath(); ctx.arc(m.x, m.y, c.size * cell * 0.4, 0, Math.PI * 2); ctx.stroke();
        } else if (scene.anyOf && hitSet && edgeCells && hitAnySquare(edgeCells, frame, c)) {
          // Round 6: on the edge (the shape touches a square it stands on, this rule does not count it): the dashed lilac ring of the target pick.
          ctx.save(); ctx.lineWidth = 2 / zoom; ctx.setLineDash([5 / zoom, 4 / zoom]); ctx.strokeStyle = themeRgb('brand', '186 175 230');
          ctx.beginPath(); ctx.arc(m.x, m.y, c.size * cell * 0.4, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        }
      }
    };
    draw();
    const o = new ResizeObserver(draw);
    o.observe(canvas);
    return () => o.disconnect();
  }, [scene, tint, fill, rule, variant, alpha, light]);
  return <canvas ref={ref} role="img" aria-label={scene.title} className="block w-full rounded-[10px]" style={{ aspectRatio: `${scene.cols} / ${scene.rows}`, maxWidth: maxPx }} />;
}

function Panel({ scene, tint, fill, rule, caption, variant, alpha, light, maxPx }: { scene: Scene; tint?: boolean; fill?: 'square' | 'hex'; rule?: Rule; caption?: string; variant?: Variant; alpha?: number; light?: boolean; maxPx?: number }) {
  return (
    <section data-pic={caption ? `${scene.id}-${variant ?? rule}` : scene.id} className="flex flex-col gap-2">
      <MockNote><b>{caption ?? `${scene.title}.`}</b>{caption ? null : <> {scene.note}</>}</MockNote>
      <Stage scene={scene} tint={tint} fill={fill} rule={rule} variant={variant} alpha={alpha} light={light} maxPx={maxPx} />
    </section>
  );
}

/** Numbers for the captions: squares lit in V and Z, and how many of them the app counts (middle in the shape). */
const lit = (s: Scene, v: Variant) => cellsOf(v, s.area, frameOf(s.cols, s.rows, s.cell)).size;
const pct = (a: number) => `${Math.round(a * 100)} %`;

/** Round 3 pages. */
function Round3({ which }: { which: string }) {
  const nums: Record<string, unknown> = {};
  (window as unknown as { __nums: unknown }).__nums = nums;
  if (which === 'paar') {
    const s = fireballX();
    nums.fireball = { V: lit(s, 'V'), Z: lit(s, 'Z') };
    return (
      <div className="grid grid-cols-1 gap-6 min-[760px]:grid-cols-2">
        <Panel scene={s} variant="V" caption={`V: das ganze Viereck, ${lit(s, 'V')} Felder gleichmäßig getönt`} />
        <Panel scene={s} variant="Z" caption={`Z: nur Felder mit der Mitte im Kreis, ${lit(s, 'Z')} Felder`} />
      </div>
    );
  }
  if (which === 'deckung') {
    const s = deckungScene();
    return (
      <div className="grid grid-cols-1 gap-6 min-[900px]:grid-cols-3">
        {[false, true].flatMap((l) => [0.08, 0.14, 0.2].map((a) => <Panel key={`${l}${a}`} scene={s} variant="V" alpha={a} light={l} caption={`V, Tönung ${pct(a)}, ${l ? 'helle' : 'dunkle'} Karte`} />))}
      </div>
    );
  }
  if (which === 'kegel') {
    const list = [coneScene(), coneFlat(), lineFlat(), lineSlant()];
    const px = 43;
    return (
      <div className="grid grid-cols-1 gap-6 min-[760px]:grid-cols-2">
        {list.flatMap((s) => (['V', 'Z'] as const).map((v) => {
          const z = lit(s, 'Z'), vv = lit(s, 'V');
          nums[`${s.id}-${v}`] = { V: vv, Z: z };
          return <Panel key={`${s.id}${v}`} scene={s} variant={v} maxPx={s.cols * px} caption={`${s.title}, ${v}: ${v === 'V' ? vv : z} getönt, ${z} getroffen${v === 'V' && vv > z ? `, ${vv - z} zu viel` : ''}`} />;
        }))}
      </div>
    );
  }
  const sc = [cubeScene(), sphereScene()];
  return (
    <div className="grid grid-cols-1 gap-6 min-[760px]:grid-cols-2">
      {sc.map((s) => <Panel key={s.id} scene={s} variant="V" caption={`${s.title}, V: ${lit(s, 'V')} getönt, ${lit(s, 'Z')} getroffen`} />)}
    </div>
  );
}

/** The numbers for the sentence: every shape that has squares, with Large creatures at every crossing. */
function Stats() {
  const rows = [...SCENES, freeScene()].filter((s) => s.id !== 'cube').map((s) => {
    const frame = frameOf(s.cols, s.rows, s.cell);
    return { id: s.id, counted: counted(s.area, frame).size, ...largeStats(s.area, frame) };
  });
  (window as unknown as { __stats: unknown }).__stats = rows;
  return (
    <table data-pic="stats" className="text-sm">
      <thead><tr><th className="pr-4 text-left">shape</th><th className="pr-4">counted squares</th><th className="pr-4">Large touching</th><th className="pr-4">hit, all 4 tinted</th><th className="pr-4">hit, a square untinted</th><th>touching, not hit</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id}><td className="pr-4">{r.id}</td><td className="pr-4 text-center">{r.counted}</td><td className="pr-4 text-center">{r.touching}</td><td className="pr-4 text-center">{r.hitAll}</td><td className="pr-4 text-center">{r.hitPartial}</td><td className="text-center">{r.missTouch}</td></tr>)}</tbody>
    </table>
  );
}


/** Round 4 (20.12.): three tokens on a scene: one hit (a counted square), one in the box but not hit, one outside the box. By the page's own search, not placed by hand. */
function withTokens(s: Scene): Scene {
  const frame = frameOf(s.cols, s.rows, s.cell);
  const z = [...counted(s.area, frame)].map((k) => k.split(',').map(Number)), box = [...boxCells(s.area, frame)].map((k) => k.split(',').map(Number));
  const rowOf = (y: number) => frame.height - 1 - y;
  const mid = z.reduce((m, [x, y]) => ({ x: m.x + x / z.length, y: m.y + y / z.length }), { x: 0, y: 0 });
  const by = (list: number[][], score: (c: number[]) => number) => [...list].sort((a, b) => score(a) - score(b))[0];
  const hit = by(z, ([x, y]) => Math.hypot(x - mid.x, y - mid.y));
  const zs = new Set(counted(s.area, frame));
  const miss = by(box.filter(([x, y]) => !zs.has(`${x},${y}`)), ([x, y]) => -Math.hypot(x - mid.x, y - mid.y));
  const xs = box.map(([x]) => x), x1 = Math.max(...xs), x0 = Math.min(...xs);
  const out = x1 + 3 < frame.width ? [x1 + 3, hit[1]] : [x0 - 3, hit[1]];
  const mk1 = (name: string, c: number[]): Cre => ({ name, col: c[0], row: rowOf(c[1]), size: 1 });
  return { ...s, creatures: [mk1('Wolf', hit), mk1('Imp', miss), mk1('Scout', out)] };
}
/** A Large creature on the fireball's rim: two of its squares in the area, its middle outside, so today it is not hit. */
function grossScene(): Scene {
  const s = fireballX();
  const frame = frameOf(s.cols, s.rows, s.cell);
  const cells = counted(s.area, frame);
  for (let row = 3; row < frame.height - 1; row++) for (let col = 7; col < frame.width - 1; col++) {
    const c: Cre = { name: 'Ogre', col, row, size: 2 };
    const n = [[col, row], [col + 1, row], [col, row + 1], [col + 1, row + 1]].filter(([x, y]) => cells.has(`${x},${frame.height - 1 - y}`)).length;
    if (n === 2 && !hitBy(s.area, frame, c)) return { ...s, id: 'gross', creatures: [c] };
  }
  return s;
}
const R4: Record<string, { scene: () => Scene; on: boolean; text: string }> = (() => {
  const mk = (name: string, scene: () => Scene, aus: string, an: string) => ({
    [`${name}-aus`]: { scene, on: false, text: aus }, [`${name}-an`]: { scene, on: true, text: an },
  });
  return {
    ...mk('fireball', () => withTokens(fireballX()), 'Schalter aus: Form und das ganze Viereck', 'Schalter an: nur die getroffenen Felder'),
    ...mk('kegel', () => withTokens(coneScene()), 'Schalter aus: Kegel mit dem ganzen Viereck', 'Schalter an: Kegel, nur die getroffenen Felder'),
    ...mk('linie', lineSlant, 'Schalter aus: schräge Linie mit dem ganzen Viereck', 'Schalter an: schräge Linie, nur die getroffenen Felder'),
    ...mk('gross', grossScene, 'Große Figur, Schalter aus', 'Große Figur, Schalter an: Mitte außerhalb, heute nicht getroffen'),
  };
})();

function Round4Pic({ id, light = LIGHT, caption = false }: { id: string; light?: boolean; caption?: boolean }) {
  const r = R4[id];
  const s = r.scene();
  return (
    <section data-pic={id} className="flex flex-col gap-2">
      {caption ? <MockNote><b>{id}</b> {r.text}</MockNote> : null}
      <Stage scene={s} variant={r.on ? 'H' : 'V'} light={light} maxPx={s.cols * 52} />
    </section>
  );
}

/** The real Show on map group with the fifth row (the page adds it to the app's own list; the line's words are the owner's to approve). */
function Switch() {
  const rows = [...AREA_SWITCHES, { key: 'hits', label: 'Squares that are hit', hint: 'Marks the squares a spell area reaches.' }];
  return (
    <div data-pic="schalter" className="w-72 max-w-full rounded-xl border border-ink/10 bg-paper p-3">
      <RowGroup as="div" role="group" aria-label="Show on map" title="Show on map" note="Only on your screen. Hides the drawing, the effects still apply." className="row-group-ruled">
        {rows.map(({ key, label, hint }) => (
          <SettingsRow key={key} label={label} hint={hint} hintId={`sw-${key}`}>
            <OnOff label={label} checked={key !== 'hits'} onChange={() => undefined} describedBy={`sw-${key}`} />
          </SettingsRow>
        ))}
      </RowGroup>
    </div>
  );
}

function Round4() {
  const p = q.get('p');
  if (WHICH === 'r4schalter') return <Switch />;
  if (p && R4[p]) return <div className="w-fit"><Round4Pic id={p} /></div>;
  return (
    <div className="grid grid-cols-1 gap-6 min-[900px]:grid-cols-2">
      {Object.keys(R4).map((id) => <Round4Pic key={id} id={id} caption />)}
      <Round4Pic id="fireball-an" light caption />
      <Switch />
    </div>
  );
}


// ── Round 5 pictures ──
const cre = (name: string, c: number[], frame: AreaFrame, size: 1 | 2 | 3 = 1, friendly = false): Cre => ({ name, col: c[0], row: frame.height - 1 - c[1], size, friendly });
const parse = (set: Iterable<string>) => [...set].map((k) => k.split(',').map(Number));

/** Four creatures, found by the page: Wolf in a square the middle rule hits, Gnoll in one only the touch rule adds, Imp in the box but not hit, Scout well outside. */
function withTokens5(s: Scene, cells: CellRule, clear = false): Scene {
  const frame = frameOf(s.cols, s.rows, s.cell);
  const mid = (list: number[][]) => list.reduce((m, [x, y]) => ({ x: m.x + x / list.length, y: m.y + y / list.length }), { x: 0, y: 0 });
  const centre = counted(s.area, frame), touch = cellsBy(s.area, frame, 'touch'), box = boxCells(s.area, frame);
  const m = mid(parse(touch));
  const d = (c: number[]) => Math.hypot(c[0] - m.x, c[1] - m.y);
  const first = (list: number[][], score: (c: number[]) => number) => [...list].sort((a, b) => score(a) - score(b))[0];
  const wolf = first(parse(centre), d);
  const { outline } = areaPath(s.area, frame), gs = frame.gridSize;
  /** How clearly a square is outside by its middle and cut by the outline: the smaller of (distance of its middle from the outline / 0.3 square) and (share covered / 25 %). */
  const clarity = ([x, y]: number[]) => {
    const px = x * gs + gs / 2, py = (frame.height - 1 - y) * gs + gs / 2, pts = polyOf(outline);
    const out = pts ? Math.min(...pts.map((a, i) => { const b = pts[(i + 1) % pts.length]; const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - a.x - t * dx, py - a.y - t * dy); })) : 0;
    let n = 0;
    for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) if (pointInArea(outline, { x: x * gs + ((i + 0.5) / 20) * gs, y: (frame.height - 1 - y) * gs + ((j + 0.5) / 20) * gs })) n++;
    return Math.min(out / gs / 0.3, n / 400 / 0.25);
  };
  const rim = parse(touch).filter(([x, y]) => !centre.has(`${x},${y}`));
  const gnoll = clear ? first(rim, (c) => -clarity(c)) : first(rim, (c) => d(c) + (Math.abs(c[0] - wolf[0]) + Math.abs(c[1] - wolf[1]) < 2 ? 50 : 0));
  const imp = first(parse(box).filter(([x, y]) => !touch.has(`${x},${y}`)), (c) => -d(c));
  const near = new Set<string>();
  for (const [x, y] of parse(box)) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) near.add(`${x + dx},${y + dy}`);
  const out: number[][] = [];
  for (let x = 0; x < frame.width; x++) for (let y = 0; y < frame.height; y++) if (!near.has(`${x},${y}`)) out.push([x, y]);
  const scout = first(out, d);
  return { ...s, cells, creatures: [cre('Wolf', wolf, frame), cre('Gnoll', gnoll, frame), cre('Imp', imp, frame), cre('Scout', scout, frame)] };
}

/** A Large and a Huge creature on the fireball's rim: Large with two touched squares, Huge with one, both with their middle outside (today not hit). */
function gross5(): Scene {
  const s = fireballX();
  const frame = frameOf(s.cols, s.rows, s.cell);
  const touch = cellsBy(s.area, frame, 'touch');
  const n = (col: number, row: number, size: number) => { let k = 0; for (let dc = 0; dc < size; dc++) for (let dr = 0; dr < size; dr++) if (touch.has(`${col + dc},${frame.height - 1 - (row + dr)}`)) k++; return k; };
  let large: Cre | null = null, huge: Cre | null = null;
  for (let row = 0; row < frame.height - 2; row++) for (let col = 0; col < frame.width - 2; col++) {
    const L: Cre = { name: 'Ogre', col, row, size: 2 }, H: Cre = { name: 'Giant', col, row, size: 3 };
    if (!large && col >= 8 && row >= 2 && row <= 6 && n(col, row, 2) === 2 && !hitBy(s.area, frame, L)) large = L;
    if (!huge && col >= 7 && row >= 8 && n(col, row, 3) === 1 && !hitBy(s.area, frame, H)) huge = H;
  }
  return { ...s, id: 'gross5', cells: 'touch', creatures: [large, huge].filter(Boolean) as Cre[] };
}

/** An aura of 10 ft round a token by today's rule (the middle inside the circle), beside a breath cone by the touch rule. */
function auraScenes(): [Scene, Scene] {
  const s = mk(9, 9, 52), frame = frameOf(s.cols, s.rows, s.cell);
  const at = [4, 4];
  const aura: Scene = { id: 'aura5', title: 'Aura', note: '', ...s, cells: 'centre', strongLine: true,
    area: area({ shape: 'sphere', sizeFt: 10, exact: true, anchorX: (at[0] + 0.5) * s.cell, anchorY: (frame.height - 1 - at[1] + 0.5) * s.cell, element: 'none', effect: 'aura', label: 'Aura of Protection', followTokenId: 't', damage: null, damageType: null, saveAbility: null, saveDc: null }),
    creatures: [cre('Paladin', at, frame, 1, true), cre('Wolf', [at[0] + 1, at[1]], frame), cre('Imp', [at[0] - 1, at[1] + 1], frame), cre('Gnoll', [at[0] - 2, at[1] - 1], frame), cre('Scout', [at[0] + 1, at[1] - 3], frame)] };
  const c = mk(9, 9, 52);
  const cone: Scene = { id: 'breath5', title: 'Breath Weapon', note: '', ...c, cells: 'touch', area: A({ shape: 'cone', sizeFt: 15, angle: 0.43, label: 'Breath Weapon' }, c.cell, [1.5, 3.5]) };
  const cf = frameOf(c.cols, c.rows, c.cell), t = cellsBy(cone.area, cf, 'touch'), ctr = counted(cone.area, cf);
  const only = parse(t).filter(([x, y]) => !ctr.has(`${x},${y}`)), both = parse(ctr);
  cone.creatures = [cre('Dragonborn', [1, 5], cf, 1, true), cre('Wolf', both[Math.floor(both.length / 2)], cf), cre('Gnoll', only[0], cf), cre('Scout', [7, 0], cf)];
  return [aura, cone];
}

const R5SCENE: Record<string, () => Scene> = {
  fireball: () => withTokens5(fireballX(), 'touch'),
  'fireball-heute': () => withTokens5(fireballX(), 'centre'),
  'fireball-aus': () => withTokens5(fireballX(), 'touch'),
  kegel: () => withTokens5(coneScene(), 'touch', true),
  'kegel-aus': () => withTokens5(coneScene(), 'touch', true),
  'kegel-heute': () => withTokens5(coneScene(), 'centre', true),
  linie: () => withTokens5(lineSlant12(), 'touch'),
  'linie-aus': () => withTokens5(lineSlant12(), 'touch'),
  'linie-heute': () => withTokens5(lineSlant12(), 'centre'),
  gross: gross5,
};

function Round5Pic({ id, light = LIGHT }: { id: string; light?: boolean }) {
  if (id === 'aura') {
    const [a, b] = auraScenes();
    return (
      <div data-pic="aura" className="flex max-w-full flex-wrap items-start gap-4">
        {[a, b].map((sc) => <div key={sc.id} className="w-full" style={{ maxWidth: sc.cols * 52 }}><Stage scene={sc} variant="H" light={light} maxPx={sc.cols * 52} /></div>)}
      </div>
    );
  }
  const s = R5SCENE[id]();
  return <section data-pic={id}><Stage scene={s} variant={id.endsWith('-aus') ? undefined : 'H'} tint={false} light={light} maxPx={s.cols * 52} /></section>;
}

/** The numbers of the legend: the squares each rule hits, per shape. */
function Round5Stats() {
  const list: Array<[string, Scene]> = [['fireball', fireballX()], ['circle10', { ...SCENES[0], area: A({ shape: 'sphere', sizeFt: 10 }, 60, [3, 3], true) }], ['cone-flat', coneFlat()], ['cone-slant', coneScene()], ['line-flat', lineFlat()], ['line-slant', lineSlant12()], ['aura10', auraScenes()[0]]];
  const rows = list.map(([id, s]) => { const f = frameOf(s.cols, s.rows, s.cell); return { id, centre: counted(s.area, f).size, touch: cellsBy(s.area, f, 'touch').size, half: cellsBy(s.area, f, 'half').size, box: boxCells(s.area, f).size }; });
  (window as unknown as { __stats5: unknown }).__stats5 = rows;
  return <table data-pic="stats5" className="text-sm"><tbody>{rows.map((r) => <tr key={r.id}><td className="pr-4">{r.id}</td><td className="pr-4">{r.centre}</td><td className="pr-4">{r.touch}</td><td className="pr-4">{r.half}</td><td>{r.box}</td></tr>)}</tbody></table>;
}

function Round5() {
  const p = q.get('p');
  if (WHICH === 'r5stats') return <Round5Stats />;
  if (p) return <div className="w-fit"><Round5Pic id={p} /></div>;
  return <div className="flex flex-col gap-6">{[...Object.keys(R5SCENE), 'aura'].map((id) => <Round5Pic key={id} id={id} />)}</div>;
}

// ── Round 6: where a narrow rule gets awkward for a line (20.12.). M = the square's middle inside, D = at least a third covered, V = at least a quarter. ──
const R6RULE: Record<string, CellRule> = { m: 'centre', d: 'third', v: 'quarter' };
const R6CELL = 52;

/** A Lightning Bolt 5 x 40 ft: `at` in squares (x, y from the top), `exact` = placed on the point itself (a crossing), else it leaves the square it stands in. */
function line6(angleDeg: number, cols: number, rows: number, at: [number, number], exact: boolean): Scene {
  const s = mk(cols, rows, R6CELL);
  return { id: 'line6', title: 'Linie', note: '', ...s, anyOf: true, area: A({ shape: 'line', sizeFt: 40, widthFt: 5, angle: (angleDeg * Math.PI) / 180, element: 'lightning', label: 'Lightning Bolt' }, s.cell, at, exact), creatures: [] };
}

interface Sq { x: number; y: number; cover: number }
/** Every square the line touches, keys x,y with y from the bottom, with its covered share; `inRule` as the three sets. */
function squares6(s: Scene) {
  const frame = frameOf(s.cols, s.rows, s.cell), { outline } = areaPath(s.area, frame), gs = s.cell;
  const sets = { m: cellsBy(s.area, frame, 'centre'), d: cellsBy(s.area, frame, 'third'), v: cellsBy(s.area, frame, 'quarter') };
  const all: Sq[] = [];
  for (let x = 0; x < s.cols; x++) for (let r = 0; r < s.rows; r++) { const c = coverOf(outline, x * gs, r * gs, (x + 1) * gs, (r + 1) * gs); if (c > 1e-6) all.push({ x, y: s.rows - 1 - r, cover: c }); }
  return { frame, sets, all, key: (q: Sq) => `${q.x},${q.y}` };
}
const rowOf = (q: Sq, rows: number) => rows - 1 - q.y;
const near = (a: Sq, b: Sq, d: number) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < d;

/** The cases: scene, and the tokens found by their covered share, the same for all three rules. */
function case6(id: string): Scene {
  const mkS = (): Scene => {
    switch (id) {
      case 'g1': return line6(0, 12, 5, [1.5, 2.5], false);
      case 'g2': case 'g6': return line6(12, 12, 6, [1.5, 1.5], false);
      case 'g3': return line6(27, 12, 7, [1.5, 1.5], false);
      case 'g3b': return line6(35, 12, 8, [1.5, 1.5], false);
      case 'g4': return line6(45, 9, 8, [1, 1], true);
      default: return line6(0, 12, 5, [1, 2], true);
    }
  };
  const s = mkS();
  const { frame, sets, all } = squares6(s);
  const put = (name: string, q: Sq, size: 1 | 2 | 3 = 1): Cre => ({ name, col: q.x, row: rowOf(q, s.rows), size });
  const used: Sq[] = [];
  const pick = (list: Sq[], score: (q: Sq) => number): Sq => { const free = list.filter((q) => used.every((u) => !near(q, u, 2))); const q = [...(free.length ? free : list)].sort((a, b) => score(a) - score(b))[0]; if (!q) throw new Error(`${id}: no square for this token`); used.push(q); return q; };
  const inM = (q: Sq) => sets.m.has(`${q.x},${q.y}`), inD = (q: Sq) => sets.d.has(`${q.x},${q.y}`), inV = (q: Sq) => sets.v.has(`${q.x},${q.y}`);
  const mid = all.reduce((m, q) => ({ x: m.x + q.x / all.length, y: m.y + q.y / all.length }), { x: 0, y: 0 });
  const creatures: Cre[] = [];
  const scout = () => {
    const free: Sq[] = [];
    for (let x = 0; x < s.cols; x++) for (let y = 0; y < s.rows; y++) if (!all.some((q) => near(q, { x, y, cover: 0 }, 2))) free.push({ x, y, cover: 0 });
    return put('Scout', pick(free, (q) => Math.hypot(q.x - mid.x, q.y - mid.y)));
  };
  if (id === 'g1') {
    // Imp: a square beside the line with no share at all
    const beside: Sq[] = [];
    for (let x = 0; x < s.cols; x++) for (let y = 0; y < s.rows; y++) if (!all.some((q) => q.x === x && q.y === y) && all.some((a) => near(a, { x, y, cover: 0 }, 2))) beside.push({ x, y, cover: 0 });
    creatures.push(put('Wolf', pick(all.filter(inM), (q) => Math.abs(q.x - mid.x))), put('Imp', pick(beside, (q) => Math.abs(q.x - mid.x))), scout());
  } else if (id === 'g2') {
    creatures.push(
      put('Wolf', pick(all.filter((q) => q.cover >= 0.35 && q.cover <= 0.49), (q) => Math.abs(q.cover - 0.42))),
      put('Gnoll', pick(all.filter((q) => q.cover >= 0.26 && q.cover < 1 / 3 - 0.01), (q) => Math.abs(q.cover - 0.29))),
      put('Imp', pick(all.filter((q) => q.cover > 0.05 && q.cover < 0.25), (q) => Math.abs(q.cover - 0.15))),
      scout(),
    );
  } else if (id === 'g3' || id === 'g3b') {
    // the gap: a square the line cuts that the narrow rule leaves out (g3: M, g3b: M and D), with two squares of the rule touching it from the side
    const narrow = id === 'g3b' ? inD : inM;
    const side = (q: Sq) => all.filter((a) => narrow(a) && Math.abs(a.x - q.x) + Math.abs(a.y - q.y) === 1).length;
    const gaps = all.filter((q) => !narrow(q) && inV(q));
    const gap = pick(gaps, (q) => -(side(q) * 10 + q.cover));
    creatures.push(put('Wolf', pick(all.filter(inM), (q) => Math.hypot(q.x - mid.x, q.y - mid.y) + 5 * (near(q, gap, 3) ? 1 : 0))), put('Gnoll', gap), scout());
  } else if (id === 'g4') {
    creatures.push(put('Wolf', pick(all.filter(inM), (q) => Math.hypot(q.x - mid.x, q.y - mid.y))), put('Gnoll', pick(all.filter((q) => inV(q) && !inM(q)), (q) => Math.hypot(q.x - mid.x, q.y - mid.y))), put('Imp', pick(all.filter((q) => !inV(q)), (q) => -q.cover)), scout());
  } else if (id === 'g5') {
    const row = (r: number) => all.filter((q) => rowOf(q, s.rows) === r);
    creatures.push(put('Wolf', pick(row(1), (q) => Math.abs(q.x - mid.x))), put('Imp', pick(row(2), (q) => Math.abs(q.x - mid.x) + 3)), scout());
  } else {
    // g6: a Large creature (2 x 2) of which exactly one square is hit by M, its middle outside
    let best: Cre | null = null, bestScore = Infinity;
    for (let col = 0; col < s.cols - 1; col++) for (let row = 0; row < s.rows - 1; row++) {
      const n = [[0, 0], [1, 0], [0, 1], [1, 1]].filter(([dx, dy]) => sets.m.has(`${col + dx},${s.rows - 1 - (row + dy)}`)).length;
      if (n !== 1) continue;
      const sc = Math.hypot(col + 1 - mid.x, row + 1 - (s.rows - 1 - mid.y));
      if (sc < bestScore) { bestScore = sc; best = { name: 'Ogre', col, row, size: 2 }; }
    }
    if (best) creatures.push(best);
    const free: Sq[] = [];
    for (let x = 0; x < s.cols; x++) for (let y = 0; y < s.rows; y++) if (!all.some((q) => near(q, { x, y, cover: 0 }, 2)) && !(best && x >= best.col - 1 && x <= best.col + 2 && rowOf({ x, y, cover: 0 }, s.rows) >= best.row - 1 && rowOf({ x, y, cover: 0 }, s.rows) <= best.row + 2)) free.push({ x, y, cover: 0 });
    creatures.push(put('Scout', free.sort((a, b) => Math.hypot(a.x - mid.x, a.y - mid.y) - Math.hypot(b.x - mid.x, b.y - mid.y))[0]));
  }
  void frame;
  return { ...s, id, creatures };
}

function Round6Pic({ id }: { id: string }) {
  const [c, r] = id.split('-');
  const s = { ...case6(c), cells: R6RULE[r] };
  return <section data-pic={id}><Stage scene={s} variant="H" tint={false} light={LIGHT} maxPx={s.cols * s.cell} /></section>;
}

/** The numbers of the legend: per case the squares each rule hits, and the covered share of every token's square. */
function Round6Stats() {
  const rows = ['g1', 'g2', 'g3', 'g3b', 'g4', 'g5', 'g6'].map((id) => {
    let s: Scene;
    try { s = case6(id); } catch (e) { return { id, error: String(e) }; }
    const { sets, all } = squares6(s);
    const cover = (c: Cre) => [...Array(c.size * c.size).keys()].map((i) => { const q = all.find((a) => a.x === c.col + (i % c.size) && a.y === s.rows - 1 - (c.row + Math.floor(i / c.size))); return q ? Math.round(q.cover * 1000) / 10 : 0; });
    return { id, m: sets.m.size, d: sets.d.size, v: sets.v.size, touch: all.length, tokens: (s.creatures ?? []).map((c) => ({ name: c.name, col: c.col, row: c.row, cover: cover(c) })) };
  });
  (window as unknown as { __stats6: unknown }).__stats6 = rows; 
  return <pre data-pic="stats6" className="text-sm">{JSON.stringify(rows)}</pre>;
}

function Round6() {
  const p = q.get('p');
  if (WHICH === 'r6stats') return <Round6Stats />;
  if (p) return <div className="w-fit"><Round6Pic id={p} /></div>;
  return <div className="flex flex-col gap-6">{['g1-m', 'g2-m', 'g2-d', 'g2-v', 'g3-m', 'g3-d', 'g3-v', 'g3b-m', 'g3b-d', 'g3b-v', 'g4-m', 'g4-d', 'g4-v', 'g5-m', 'g6-m'].map((id) => <Round6Pic key={id} id={id} />)}</div>;
}

const R3 = ['paar', 'deckung', 'kegel', 'wuerfel'];

export default function Areas() {
  const extra: Record<string, Scene> = { large: largeScene(), free: freeScene(), hex: hexScene() };
  const one = SCENES.find((s) => s.id === WHICH) ?? extra[WHICH];
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <div className={`mx-auto flex ${R3.includes(WHICH) || WHICH.startsWith('r4') || WHICH.startsWith('r5') || WHICH.startsWith('r6') ? 'max-w-[90rem]' : 'max-w-[72rem]'} flex-col gap-6`}>
        {WHICH.startsWith('r6') ? <Round6 /> : WHICH.startsWith('r5') ? <Round5 /> : WHICH === 'r4' || WHICH === 'r4all' || WHICH === 'r4schalter' ? <Round4 /> : R3.includes(WHICH) ? <Round3 which={WHICH} /> : WHICH === 'stats' ? <Stats /> : WHICH === 'all' ? (
          <div className="grid grid-cols-1 gap-6 min-[900px]:grid-cols-3">{SCENES.map((s) => <Panel key={s.id} scene={s} />)}</div>
        ) : WHICH === 'hex' ? (
          <div className="grid grid-cols-1 gap-6 min-[900px]:grid-cols-2"><Panel scene={hexScene()} tint={false} /><Panel scene={hexScene()} fill="hex" /></div>
        ) : WHICH === 'pair' ? (
          <div className="grid grid-cols-1 gap-6 min-[760px]:grid-cols-2">
            <Panel scene={largeScene()} rule="centre" caption="Heute: getroffen, wenn die Mitte in der Fläche liegt" />
            <Panel scene={largeScene()} rule="any" caption="Vorschlag: getroffen, sobald eines der Felder zählt" />
          </div>
        ) : one ? <div className="max-w-[40rem]"><Panel scene={one} /></div> : null}
      </div>
    </main>
  );
}
