// ============================================
// Spell areas placed on the map, each in its element's colour and effect.
//
// Drawn on the overlay with the drawings, over a player's fog and the lit
// darkness, so the table sees a template laid over ground it cannot see,
// as it sees the drawings there. An area for the GM alone shows in the
// GM's own view only.
//
// Each element but `none` is drawn in layers (drawAreaFx.ts): marks on the
// ground, a moving body of noise through the element's colours, particles
// and accents, then the crisp edge drawn here. An animated area moves on
// the overlay's timer, about thirty frames a second while one is on the
// screen; it stands still when `now` is null (reduced motion, the device
// setting off, or the area made still), and a still area costs one copied
// picture per repaint. A time budget steps the effects down on a slow
// device (areaFx.ts AreaBudget). `none`, and an element this page does not
// know, is a plain template.
// ============================================

import type { MapArea } from '@/types/areas';
import type { AreaElement } from '@/constants/areaLimits';
import { areaBounds, areaHitFor, areaHitsToken, makesDifficult, placedAreaPath, pointInArea, traceArea, type AreaFrame, type AreaOutline, type CreatureHit } from '../aoeGeometry';
import { hatchArea } from './drawDifficult';
import { isHexGrid } from '@/utils/tokenCentre';
import { FX_STILL, lookFor } from './areaFx';
import { areasChanged, drawAreaFx, edgeShake, type AreaFxCache } from './drawAreaFx';
import { areaPlateY, areaSizeLabel, drawReach } from './drawOverlays';
import { areaHitLoops, drawHitLoops } from './drawHitCells';
import { NAME_PLATE_HEIGHT, plateFont, plateHeight } from '../namePlates';
import { drawMapTip } from '../mapTip';
import { drawStateGlyph } from '../stateBadges';
import { areaDrawn, type AreaShow } from '../areaDisplay';
import type { Viewport } from './types';
import { themeRgb } from '../themeRgb';

interface ElementStyle {
  /** The chip's name in the AoE panel. */
  name: string;
  fill: string;
  stroke: string;
  /** The label's colour, readable on the fill. */
  ink: string;
}

const TAU = Math.PI * 2;

/** Every element's look, `none` a plain neutral template. */
export const AREA_ELEMENT_STYLES: Record<AreaElement, ElementStyle> = {
  fire: { name: 'Fire', fill: 'rgba(234, 88, 12, 0.32)', stroke: 'rgba(249, 115, 22, 0.95)', ink: '#fed7aa' },
  cold: { name: 'Cold', fill: 'rgba(186, 230, 253, 0.3)', stroke: 'rgba(125, 211, 252, 0.95)', ink: '#e0f2fe' },
  water: { name: 'Water', fill: 'rgba(37, 99, 235, 0.28)', stroke: 'rgba(59, 130, 246, 0.95)', ink: '#dbeafe' },
  lightning: { name: 'Lightning', fill: 'rgba(250, 204, 21, 0.22)', stroke: 'rgba(254, 240, 138, 1)', ink: '#fefce8' },
  acid: { name: 'Acid', fill: 'rgba(132, 204, 22, 0.3)', stroke: 'rgba(163, 230, 53, 0.95)', ink: '#ecfccb' },
  poison: { name: 'Poison', fill: 'rgba(101, 163, 13, 0.24)', stroke: 'rgba(132, 204, 22, 0.9)', ink: '#f7fee7' },
  necrotic: { name: 'Necrotic', fill: 'rgba(46, 16, 101, 0.4)', stroke: 'rgba(109, 40, 217, 0.95)', ink: '#ede9fe' },
  radiant: { name: 'Radiant', fill: 'rgba(250, 204, 21, 0.25)', stroke: 'rgba(253, 224, 71, 1)', ink: '#fffbeb' },
  thunder: { name: 'Thunder', fill: 'rgba(100, 116, 139, 0.3)', stroke: 'rgba(148, 163, 184, 0.95)', ink: '#f1f5f9' },
  force: { name: 'Force', fill: 'rgba(167, 139, 250, 0.2)', stroke: 'rgba(196, 181, 253, 0.95)', ink: '#f5f3ff' },
  psychic: { name: 'Psychic', fill: 'rgba(219, 39, 119, 0.25)', stroke: 'rgba(236, 72, 153, 0.95)', ink: '#fce7f3' },
  none: { name: 'None', fill: 'rgba(120, 113, 108, 0.22)', stroke: 'rgba(87, 83, 78, 0.9)', ink: '#fafaf9' },
};

/** An element's style, a stored name this page does not know drawn as none. */
export function areaStyle(element: string): ElementStyle {
  return (AREA_ELEMENT_STYLES as Record<string, ElementStyle | undefined>)[element] ?? AREA_ELEMENT_STYLES.none;
}

/** Whether an area moves at all when animated. */
const moves = (area: Pick<MapArea, 'animated' | 'element'>) => area.animated && lookFor(area.element) !== null;

type Box = { minX: number; minY: number; maxX: number; maxY: number };
/** `box` grown by `by` on every side. */
const grown = (box: Box, by: number): Box => ({ minX: box.minX - by, minY: box.minY - by, maxX: box.maxX + by, maxY: box.maxY + by });
const overlaps = (a: Box, b: Box | null) => !b || (a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY);

/**
 * The overlay timer's next delay in ms, or null for no timer. About thirty
 * frames a second while an area moves and a repaint costs under 8 ms, else
 * ten, as the mist alone always has. Areas the budget made still tick twice
 * a second, so its retry can move them again; areas that do not move here
 * (device switch off, reduced motion, not animated, off screen) need no
 * timer at all unless the mist does.
 */
export function overlayTickMs(areasMoving: boolean, level: number, mist: boolean, overlayMs: number): number | null {
  if (!areasMoving && !mist) return null;
  const live = areasMoving && level < FX_STILL;
  return live && overlayMs < 8 ? 33 : live || mist ? 100 : 500;
}

/**
 * Whether any area this viewer is shown would move on the screen now:
 * animated, of an element that moves, and in `visible`. The overlay's timer
 * runs for it, so a map whose areas are off screen or still costs nothing.
 */
export function areasAnimate(areas: readonly MapArea[], frame: AreaFrame, showGmOnly: boolean, visible: Box | null): boolean {
  return areas.some((a) => (showGmOnly || a.audience === 'ALL') && moves(a) && overlaps(areaBounds(placedAreaPath(a, frame).hit), visible));
}

/** A drawn token as its area dots read it: its centre and radius in map pixels, and its place and size on the grid (left out: by its centre). */
export interface DotToken {
  x: number;
  y: number;
  r: number;
  position?: { x: number; y: number };
  size?: { width: number; height: number } | null;
}

export interface AreasLayerState {
  areas: readonly MapArea[];
  frame: AreaFrame;
  showGmOnly: boolean;
  /** performance.now() while areas move, null to hold every one still. */
  now: number | null;
  /** The area tapped, drawn with a ring. */
  selectedId: string | null;
  /** The centres and radii of the tokens the selected area covers, ringed. */
  highlighted: ReadonlyArray<{ x: number; y: number; r: number }>;
  /** The part of the map on screen; null draws everything. */
  visible: Box | null;
  /** The effects made for each area, and the time budget, kept by the caller across repaints (createAreaFxCache). */
  cache: AreaFxCache;
  /** What this device draws (Display on this device › Show on map); everything when left out. */
  show?: AreaShow;
  /** The tokens this screen draws, by centre and radius, and where they stand: each gets a dot per area that hits it (areaHitFor). */
  dotTokens?: ReadonlyArray<DotToken>;
  /** The map's picture is a light one (mapLuma.ts): the lit squares are drawn dark on it. */
  lightMap?: boolean;
}

/** A trigger's accent (mapTip.ts TIP_EDGE accent, the default theme's), its tint and its glyph's ink. */
const TRIGGER_EDGE = 'rgb(169, 155, 224)';
const TRIGGER_TINT = 'rgba(169, 155, 224, 0.16)';
const TRIGGER_INK = 'rgb(205, 196, 240)';

/**
 * A trigger (p10, mock trig-item 1): its square tinted and edged in the accent, dashed, the glyph in the middle, and
 * its name in an accent tip under it, ", DM only" while the players are not sent it (then only the DM's own view draws it). No effects, no token dots: it
 * marks a square, it is not a zone.
 */
function drawTrigger(ctx: CanvasRenderingContext2D, area: MapArea, path: ReturnType<typeof placedAreaPath>, names: boolean, zoom: number, visible: Box | null, selected: boolean): void {
  const box = areaBounds(path.outline);
  if (!overlaps(box, visible)) return;
  ctx.save();
  traceArea(ctx, path.outline);
  ctx.fillStyle = TRIGGER_TINT;
  ctx.fill();
  ctx.strokeStyle = selected ? 'rgba(255, 255, 255, 0.95)' : TRIGGER_EDGE;
  ctx.lineWidth = (selected ? 3 : 2) / zoom;
  ctx.setLineDash([6 / zoom, 4 / zoom]);
  ctx.stroke();
  ctx.setLineDash([]);
  const side = Math.min(box.maxX - box.minX, box.maxY - box.minY);
  drawStateGlyph(ctx, 'glyph', (box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2, side * 0.55, TRIGGER_INK, 1.75 / zoom);
  if (names) {
    const fontSize = Math.max(10, 12 / zoom);
    const text = `${area.label ?? 'Trigger'}${area.hiddenFromPlayers ? ', DM only' : ''}`;
    drawMapTip(ctx, text, (box.minX + box.maxX) / 2, box.maxY + fontSize * 1.4, fontSize, 1 / zoom, { tone: 'accent' });
  }
  ctx.restore();
}

/** The dots' dark rim, so a dot stays apart from a token's ring of a like colour. */
const dotRim = (): string => themeRgb('bg-base', '20 20 19');

/** Every area this viewer is shown, oldest first, so the newest lies on top. */
export function drawAreas(ctx: CanvasRenderingContext2D, state: AreasLayerState, viewport: Viewport): void {
  const { zoom } = viewport;
  const fx = state.cache;
  areasChanged(fx, state.areas);
  fx.frame++;
  // Another zoom costs differently: still areas try moving again (zooming back in after the still picture).
  const zoomStep = Math.round(Math.log2(zoom));
  if (zoomStep !== fx.zoomStep) {
    fx.zoomStep = zoomStep;
    fx.budget.zoomed();
  }
  fx.budget.tick(performance.now());
  const level = fx.budget.level;
  const builds = fx.builds;
  let movingMs = 0;
  let moved = false;
  // The lit squares reach up to one square past an outline: with them on, an area is still drawn while only they are on the screen.
  const view = state.show?.hits && state.visible ? grown(state.visible, state.frame.gridSize) : state.visible;
  const dotAreas: Array<{ outline: AreaOutline; box: Box; hit: CreatureHit; colour: string }> = [];
  for (const area of state.areas) {
    // A trigger hidden from the players is the DM's alone, so not drawn in the DM's preview as a player (p10).
    if (!state.showGmOnly && (area.audience !== 'ALL' || area.hiddenFromPlayers)) continue;
    if (state.show && !areaDrawn(area, state.show)) continue;
    const path = placedAreaPath(area, state.frame);
    if (area.kind === 'trigger') {
      drawTrigger(ctx, area, path, state.show?.names !== false, zoom, state.visible, area.id === state.selectedId);
      continue;
    }
    const style = areaStyle(area.element);
    if (state.dotTokens?.length && state.show?.dots !== false) dotAreas.push({ outline: path.hit, box: areaBounds(path.hit), hit: areaHitFor(area, state.frame), colour: style.stroke });
    const box = areaBounds(path.outline);
    if (!overlaps(path.reach ? areaBounds(path.reach) : box, view)) continue;
    ctx.save();
    const now = moves(area) && level < FX_STILL ? state.now : null;
    const started = performance.now();
    if (!drawAreaFx(ctx, fx, area, path, box, state.frame, style.fill, zoom, now, level)) {
      traceArea(ctx, path.outline);
      ctx.fillStyle = style.fill;
      ctx.fill();
    }
    // Difficult terrain inside it (terrain mock 7): the painted squares' hatch, clipped to its outline; only where movement counts it.
    if (area.audience === 'ALL' && makesDifficult(area) && !isHexGrid(state.frame)) {
      ctx.save();
      traceArea(ctx, path.outline);
      ctx.clip();
      hatchArea(ctx, box, state.frame.gridSize, zoom);
      ctx.restore();
    }
    if (now !== null) {
      movingMs += performance.now() - started;
      moved = true;
    }
    const shake = edgeShake(area, state.frame.gridSize, now);
    if (shake) ctx.translate(shake.x, shake.y);
    traceArea(ctx, path.outline);
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = 2 / zoom;
    if (area.audience === 'GM') ctx.setLineDash([6 / zoom, 4 / zoom]);
    ctx.stroke();
    if (area.id === state.selectedId) {
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.lineWidth = 4 / zoom;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (shake) ctx.translate(-shake.x, -shake.y);
    if (path.reach) drawReach(ctx, path.reach, style.stroke, zoom);
    // "Squares that are hit": the squares the area counts, above its effect and its edge, under the label (the label stands the same on and off).
    if (state.show?.hits) drawHitLoops(ctx, areaHitLoops(area, path.hit, state.frame), style.stroke, zoom, state.lightMap);

    // The label, or the size: a map tip edged in the area's colour (mapTip.ts), on the top edge of a circle or square (mock 1),
    // so it leaves the token an aura follows free; over where a cone or line starts.
    if (state.show?.names !== false) {
      const text = area.label ?? areaSizeLabel(area);
      const fontSize = Math.max(10, 12 / zoom);
      const { x: ox, y: oy } = path.origin;
      const round = area.shape === 'sphere' || area.shape === 'cylinder' || area.shape === 'cube';
      // A turnEnd area's plate stands just outside its reach's top edge (bottom edge where that is taken), clear of the creatures round its square and their dots.
      const tipBox = path.reach ? areaBounds(path.reach) : box;
      const off = path.reach ? plateHeight(fontSize) / 2 + 8 / zoom : 0;
      const cx = (tipBox.minX + tipBox.maxX) / 2;
      // On the bottom edge where the top one would cover a token and its name or leave the map (Robin 18.12., 02a, as drawAoEOverlay).
      let tipY = tipBox.minY - off;
      if (round && state.dotTokens?.length) {
        ctx.font = plateFont(fontSize);
        const w = ctx.measureText(text).width + fontSize * 2.45;
        const tokens = state.dotTokens.map((t) => ({ x: t.x - t.r, y: t.y - t.r, w: t.r * 2, h: t.r * 2 + NAME_PLATE_HEIGHT / zoom }));
        tipY = areaPlateY(tipBox.minY - off, tipBox.maxY + off, { x: cx - w / 2, y: 0, w, h: plateHeight(fontSize) }, tokens, state.frame.height * state.frame.gridSize);
      }
      // A plain template's grey edge would vanish on the tip: it keeps the neutral one.
      drawMapTip(ctx, text, round ? cx : ox, round ? tipY : oy - fontSize * 1.5, fontSize, 1 / zoom, { edge: style === AREA_ELEMENT_STYLES.none ? undefined : style.stroke });
    }
    ctx.restore();
  }

  // A frame that made an area's geometry or marks costs once, not every frame: it is left out.
  if (moved && fx.builds === builds) fx.budget.record(movingMs);

  // A dot per area a token stands in, at its top right (at most three), in the area's colour.
  if (dotAreas.length > 0) {
    ctx.save();
    for (const t of state.dotTokens ?? []) {
      // An area whose box the token's box does not reach cannot hit it: most pairs end here, before the squares are tested.
      const colours = dotAreas
        .filter((a) => t.x + t.r > a.box.minX && t.x - t.r < a.box.maxX && t.y + t.r > a.box.minY && t.y - t.r < a.box.maxY)
        .filter((a) => (t.position ? areaHitsToken(a.outline, state.frame, { position: t.position, size: t.size }, a.hit) : pointInArea(a.outline, t)))
        .map((a) => a.colour)
        .slice(0, 3);
      const d = Math.max(7 / zoom, t.r * 0.5);
      colours.forEach((colour, i) => {
        ctx.beginPath();
        ctx.arc(t.x + t.r * 0.9 - (colours.length - 1 - i) * (d + 2 / zoom), t.y - t.r * 0.9, d / 2, 0, TAU);
        ctx.fillStyle = colour;
        ctx.fill();
        ctx.strokeStyle = dotRim();
        ctx.lineWidth = 1.5 / zoom;
        ctx.stroke();
      });
    }
    ctx.restore();
  }

  if (state.highlighted.length > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = 3 / zoom;
    for (const h of state.highlighted) {
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/**
 * Where Move would put the tapped area: its own outline at the square the server says it stops in (the placing preview's drawing, `areaPath`),
 * dashed in its element's colour over a light fill, so a pick is seen before it is sent.
 */
export function drawAreaMoveTarget(ctx: CanvasRenderingContext2D, state: { area: MapArea; to: { x: number; y: number }; frame: AreaFrame; /** This device shows the squares that are hit. */ hits?: boolean; lightMap?: boolean }, viewport: Viewport): void {
  const style = areaStyle(state.area.element);
  const moved = { ...state.area, anchorX: state.to.x, anchorY: state.to.y };
  const { outline, reach, hit } = placedAreaPath(moved, state.frame);
  const px = 1 / viewport.zoom;
  ctx.save();
  traceArea(ctx, outline);
  ctx.fillStyle = style.fill;
  ctx.fill();
  ctx.setLineDash([8 * px, 5 * px]);
  ctx.lineWidth = 2 * px;
  ctx.strokeStyle = style.stroke;
  ctx.stroke();
  ctx.restore();
  if (reach) drawReach(ctx, reach, style.stroke, viewport.zoom);
  if (state.hits) drawHitLoops(ctx, areaHitLoops(moved, hit, state.frame), style.stroke, viewport.zoom, state.lightMap);
}
