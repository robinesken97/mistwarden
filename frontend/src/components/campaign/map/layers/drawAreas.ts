// ============================================
// Spell areas placed on the map, each in its element's colour and effect.
//
// Drawn on the overlay with the drawings, over a player's fog and the lit
// darkness, so the table sees a template laid over ground it cannot see,
// as it sees the drawings there. An area for the GM alone shows in the
// GM's own view only.
//
// Two passes (drawAreaLooks.ts has the looks): the ground (filling, marks,
// wisps, burst, edge, hit squares) goes to a buffer out of which the token
// layer is cut, so it reads as lying under the tokens; a faint second burst,
// names, dots and rings go over everything.
//
// Three kinds: an instant spell bursts and leaves its outline until its damage
// is dealt (castAreas.ts); a lasting one moves quietly; one that blocks
// sight is opaque for a player, over the tokens of others, and see-through for the DM.
//
// An animated area moves on the overlay's timer, about thirty frames a second
// while one is on the screen; it stands still when `now` is null (reduced
// motion, the device setting off, or the area made still). A time budget steps
// the effects down on a slow device (areaFx.ts AreaBudget).
// ============================================

import type { MapArea } from '@/types/areas';
import type { AreaElement } from '@/constants/areaLimits';
import { areaBounds, areaHitFor, areaHitsToken, makesDifficult, placedAreaPath, pointInArea, traceArea, type AreaFrame, type AreaOutline, type CreatureHit } from '../aoeGeometry';
import { hatchArea } from './drawDifficult';
import { isHexGrid } from '@/utils/tokenCentre';
import { FX_STILL, STILL_T, lookFor } from './areaFx';
import { areasChanged, drawAreaFx, edgeShake, type AreaFxCache } from './drawAreaFx';
import {
  BURST, LOOK_RGB, clearMiddle, drawBlind, drawBurst, drawEdge, drawGround, drawRim, drawWisps,
  hidesSight, lookOf, rgbOf, withAlpha, type LookDraw,
} from './drawAreaLooks';
import { areaPlateY, areaSizeLabel, type PlateSide, plateOnEdge, sectorPlate } from './drawOverlays';
import { areaHitLoops, drawHitLoops } from './drawHitCells';
import { NAME_PLATE_HEIGHT, plateFont, plateHeight } from '../namePlates';
import { drawMapTip } from '../mapTip';
import { drawStateGlyph } from '../stateBadges';
import { areaDrawn, type AreaShow } from '../areaDisplay';
import type { Viewport } from './types';
import { mapRgb } from '../themeRgb';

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

/** What an area's spell says about it, by the spell's id. */
export interface AreaSpell {
  name: string;
  instant: boolean;
}
type Spells = ReadonlyMap<string, AreaSpell> | undefined;

const spellOf = (area: Pick<MapArea, 'spellId'>, spells: Spells) => (area.spellId ? spells?.get(area.spellId) : undefined);

/** The spell's own look (by its name, else by the area's label) and the area's colour, "r g b". */
export function areaLook(area: Pick<MapArea, 'spellId' | 'label' | 'element'>, spells?: Spells) {
  const look = lookOf(spellOf(area, spells)?.name ?? area.label);
  // The plain template's own grey is too dark for a line on a dark floor.
  const style = areaStyle(area.element);
  return { look, rgb: look ? LOOK_RGB[look] : style === AREA_ELEMENT_STYLES.none ? '168 162 158' : rgbOf(style.stroke) };
}

/** Whether an area moves at all when animated; an instant spell's only bursts, which asks for its own frames. */
const moves = (area: MapArea, spells: Spells) => area.animated && !spellOf(area, spells)?.instant
  && (lookFor(area.element) !== null || areaLook(area, spells).look !== null);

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

/** Whether any area this viewer is shown lies in `visible`: where none does, nothing the overlay draws follows the tokens. */
export function areasInView(areas: readonly MapArea[], frame: AreaFrame, showGmOnly: boolean, visible: Box | null): boolean {
  return areas.some((a) => (showGmOnly || a.audience === 'ALL') && overlaps(grown(areaBounds(placedAreaPath(a, frame).hit), frame.gridSize), visible));
}

/**
 * Whether any area this viewer is shown would move on the screen now:
 * animated, of an element that moves, and in `visible`. The overlay's timer
 * runs for it, so a map whose areas are off screen or still costs nothing.
 */
export function areasAnimate(areas: readonly MapArea[], frame: AreaFrame, showGmOnly: boolean, visible: Box | null, spells?: Spells): boolean {
  return areas.some((a) => (showGmOnly || a.audience === 'ALL') && moves(a, spells) && overlaps(areaBounds(placedAreaPath(a, frame).hit), visible));
}

/** A drawn token as its area dots read it: its centre and radius in map pixels, and its place and size on the grid (left out: by its centre). */
export interface DotToken {
  id?: string;
  x: number;
  y: number;
  r: number;
  position?: { x: number; y: number };
  size?: { width: number; height: number } | null;
  /** The viewer's own token. */
  mine?: boolean;
  /** Where it is drawn while it glides to its place. */
  drawn?: { x: number; y: number };
}

export interface AreasLayerState {
  /**
   * A player's hand-painted fog over the areas `lies` names (castAreas.ts liesUnderFog). Their ground is drawn as one group, on top
   * of the others', and the hidden squares punched out of it once; `clip` is for the little drawn straight onto the map.
   */
  fog?: { lies: (area: MapArea) => boolean; punch: (g: CanvasRenderingContext2D) => void; clip: (g: CanvasRenderingContext2D, near?: Box) => void };
  /** Where the names go, to be drawn after what is aimed over the areas; drawn at once without it. */
  plates?: Array<() => void>;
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
  /** The spells the areas came from, for their looks and kinds; left out, an area goes by its label and element. */
  spells?: ReadonlyMap<string, AreaSpell>;
  /** The token layer, cut out of the ground pass so that it lies under the tokens. */
  tokenLayer?: HTMLCanvasElement | null;
  /** A player on a lit map: only their own tokens and those they see are cut out, so no gap tells where another stands. */
  sees?: (x: number, y: number) => boolean;
  /** This screen may animate, though nothing on it moves right now: an instant spell's burst plays. Left out: as `now` says. */
  motion?: boolean;
  /** The token being carried, where it is drawn: cut out as the viewer's own. */
  carried?: DotToken | null;
  /** Ask for one more frame (a burst is running). */
  again?: () => void;
  /** A token is being carried: no plate changes sides meanwhile. */
  holdPlates?: boolean;
}

/** A trigger's accent (mapTip.ts TIP_EDGE accent, the default theme's), its tint and its glyph's ink. */
const TRIGGER_EDGE = 'rgb(186, 175, 230)';
const TRIGGER_TINT = 'rgba(186, 175, 230, 0.16)';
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

/** All a trigger draws lies in this box, which keeps a player's fog clip small: its square and, under it, its name tip. */
function triggerBox(area: MapArea, box: Box, zoom: number): Box {
  const fontSize = Math.max(10, 12 / zoom);
  // Generous: a letter is under one font size wide.
  const reach = fontSize * (`${area.label ?? 'Trigger'}, DM only`.length / 2 + 3);
  const x = (box.minX + box.maxX) / 2;
  const edge = 4 / zoom;
  return { minX: Math.min(box.minX - edge, x - reach), maxX: Math.max(box.maxX + edge, x + reach), minY: box.minY - edge, maxY: box.maxY + fontSize * 3 };
}

/** The dots' dark rim, so a dot stays apart from a token's ring of a like colour. */
const dotRim = (): string => mapRgb('bg-base', '9 9 8');

/** What is kept beside the effects' cache across repaints. */
interface Kept {
  buffer: CanvasRenderingContext2D | null;
  /** When each instant area's burst began (performance.now). */
  bursts: Map<string, number>;
  seen: Set<string>;
  /** The side each plate is on, by area id; 'aim' is the template being aimed. */
  sides: Map<string, PlateSide>;
  /** The instant casts drawn, by area id, with the name's tip; `gone` once the area left the map and they fade. */
  outlines: Map<string, { area: MapArea; path: ReturnType<typeof placedAreaPath>; rgb: string; plate?: () => void; gone?: number }>;
}
const keptBy = new WeakMap<AreaFxCache, Kept>();
function keptFor(cache: AreaFxCache): Kept {
  let kept = keptBy.get(cache);
  if (!kept) keptBy.set(cache, (kept = { buffer: null, bursts: new Map(), seen: new Set(), sides: new Map(), outlines: new Map() }));
  return kept;
}
export const plateSides = (cache: AreaFxCache) => keptFor(cache).sides;

/** A clear buffer the size of `ctx`'s canvas with its transform, or null where there is none to be had (tests). */
function groundBuffer(ctx: CanvasRenderingContext2D, kept: Kept): CanvasRenderingContext2D | null {
  const { canvas } = ctx;
  if (!canvas || typeof ctx.getTransform !== 'function') return null;
  kept.buffer ??= document.createElement('canvas').getContext('2d');
  const g = kept.buffer;
  if (!g) return null;
  if (g.canvas.width !== canvas.width || g.canvas.height !== canvas.height) {
    g.canvas.width = canvas.width;
    g.canvas.height = canvas.height;
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.setTransform(ctx.getTransform());
  return g;
}

const drawnAt = (t: DotToken) => t.drawn ?? t;

/**
 * Cut the tokens out of the ground buffer: all of the token layer, or only around the tokens `which` lets through. Beside one it
 * does not, a token's cut keeps to its own width: its name may lose its ends, the other token does not show.
 */
function cutTokens(g: CanvasRenderingContext2D, layer: HTMLCanvasElement, tokens: readonly DotToken[], which: ((t: DotToken) => boolean) | null, zoom: number) {
  if (!layer.width || !layer.height) return;
  g.save();
  if (which) {
    g.beginPath();
    const m = 8 / zoom;
    const kept = tokens.filter(which).map((t) => ({ ...drawnAt(t), r: t.r }));
    const others = tokens.filter((t) => !which(t)).map((t) => ({ ...drawnAt(t), r: t.r }));
    for (const t of kept) {
      const high = t.r + NAME_PLATE_HEIGHT / zoom + m;
      const beside = others.some((o) => Math.abs(o.x - t.x) < t.r * 2 + o.r * 2 && Math.abs(o.y - t.y) < high + o.r);
      const half = beside ? t.r : t.r * 2;
      g.rect(t.x - half, t.y - t.r - m, half * 2, t.r + m + high);
    }
    g.clip();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'destination-out';
  g.drawImage(layer, 0, 0);
  g.restore();
}

type Under = Pick<AreasLayerState, 'tokenLayer' | 'sees' | 'dotTokens' | 'carried'>;

/** The ground buffer onto `ctx`, the tokens cut out of it first: all of the token layer, or only those `sees` lets through; `ownOnly`: the viewer's own alone. */
function layDown(ctx: CanvasRenderingContext2D, buffer: CanvasRenderingContext2D, under: Under, zoom: number, ownOnly = false) {
  const { tokenLayer, sees, dotTokens = [], carried } = under;
  if (tokenLayer) {
    const which = ownOnly || sees ? (t: DotToken) => t.mine || t === carried || (!ownOnly && sees!(drawnAt(t).x, drawnAt(t).y)) : null;
    cutTokens(buffer, tokenLayer, carried ? [...dotTokens, carried] : dotTokens, which, zoom);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(buffer.canvas, 0, 0);
  ctx.restore();
}

/** `draw` so that it lies under the tokens: on a buffer they are cut out of. Without a token layer, straight onto `ctx`. */
export function onGround(ctx: CanvasRenderingContext2D, cache: AreaFxCache, under: Under, zoom: number, draw: (g: CanvasRenderingContext2D) => void) {
  const buffer = under.tokenLayer ? groundBuffer(ctx, keptFor(cache)) : null;
  const g = buffer ?? ctx;
  g.save();
  draw(g);
  g.restore();
  if (buffer) layDown(ctx, buffer, under, zoom);
}

/** How long an instant cast's outline takes to fade once its area is gone. */
const FADE_MS = 300;

/** Whether an outline still has to fade, or may have to: then the layer is drawn though no area is left. */
export const outlinesLeft = (cache: AreaFxCache): boolean => (keptBy.get(cache)?.outlines.size ?? 0) > 0;
/** Another map: what stood on the last one does not fade over this one. */
export const forgetOutlines = (cache: AreaFxCache): void => keptBy.get(cache)?.outlines.clear();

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
  const kept = keptFor(fx);
  const buffer = groundBuffer(ctx, kept);
  const ground = buffer ?? ctx;
  const dotAreas: Array<{ outline: AreaOutline; box: Box; hit: CreatureHit; colour: string; alpha?: number }> = [];
  const over: Array<() => void> = [];
  const shown = state.areas.filter((area) => {
    // A trigger hidden from the players is the DM's alone, so not drawn in the DM's preview as a player (p10).
    if (!state.showGmOnly && (area.audience !== 'ALL' || area.hiddenFromPlayers)) return false;
    return !state.show || areaDrawn(area, state.show);
  }).map((area) => ({ area, path: placedAreaPath(area, state.frame), ...areaLook(area, state.spells) }));

  const fogged = (area: MapArea) => !!state.fog?.lies(area);
  const clipFog = (g: CanvasRenderingContext2D, area: MapArea, near?: Box) => { if (fogged(area)) state.fog!.clip(g, near); };
  // The ground, in runs: what a player's fog lies over is punched clear of it before it is laid down, so each run of such
  // areas has the buffer to itself. Oldest first where areas come near each other; a run costs a layer, so an area that
  // touches nothing in between joins an earlier one. Without a buffer each is clipped by itself instead.
  let laid = false;
  const onBuffer = <E extends { area: MapArea; now: number | null; box: Box }>(list: E[], draw: (group: E[]) => void, ownOnly = false) => {
    const runs: E[][] = [];
    for (const e of list) {
      // The last run with an area near this one: it may join that one or a later one of its kind, no earlier one.
      const near = grown(e.box, state.frame.gridSize);
      let from = runs.length - 1;
      while (from > 0 && !runs[from].some((o) => overlaps(o.box, near))) from--;
      const run = runs.slice(Math.max(from, 0)).find((r) => fogged(r[0].area) === fogged(e.area));
      if (run) run.push(e);
      else runs.push([e]);
    }
    for (const group of runs) {
      if (buffer && laid) groundBuffer(ctx, kept); // cleared for the next run
      draw(group);
      if (!buffer) continue;
      const started = performance.now();
      if (fogged(group[0].area)) state.fog!.punch(buffer);
      layDown(ctx, buffer, state, zoom, ownOnly);
      // Part of what a moving frame costs, so the budget sees it.
      if (group.some((e) => e.now !== null)) movingMs += performance.now() - started;
      laid = true;
    }
  };

  // The element effects first, alone in the buffer, so calming their middles touches nothing else.
  const entries = shown.filter(({ area }) => area.kind !== 'trigger').map((entry) => {
    const { area, path } = entry;
    const box = areaBounds(path.outline);
    const spell = spellOf(area, state.spells);
    const blind = !state.showGmOnly && hidesSight(area, entry.look);
    const onScreen = overlaps(path.reach ? areaBounds(path.reach) : box, view);
    const now = moves(area, state.spells) && level < FX_STILL ? state.now : null;
    if (state.dotTokens?.length && state.show?.dots !== false) dotAreas.push({ outline: path.hit, box: areaBounds(path.hit), hit: areaHitFor(area, state.frame), colour: withAlpha(entry.rgb, 0.95) });
    return { ...entry, box, spell, blind, onScreen, now };
  });
  // Difficult terrain inside it (terrain mock 7): the painted squares' hatch, clipped to its outline; only where movement counts it.
  const drawHatch = (g: CanvasRenderingContext2D, area: MapArea, path: { outline: AreaOutline }, box: Box) => {
    if (area.audience !== 'ALL' || !makesDifficult(area) || isHexGrid(state.frame)) return;
    g.save();
    traceArea(g, path.outline);
    g.clip();
    hatchArea(g, box, state.frame.gridSize, zoom);
    g.restore();
  };
  const drawEffects = (group: typeof entries) => { for (const e of group) {
    if (e.look || e.spell?.instant) continue;
    const started = performance.now();
    const style = areaStyle(e.area.element);
    ground.save();
    if (!buffer) clipFog(ground, e.area);
    if (drawAreaFx(ground, fx, e.area, e.path, e.box, state.frame, style.fill, zoom, e.now, level)) {
      if (buffer) clearMiddle(ground, e.path.outline);
    } else {
      drawRim(ground, e.path.outline, e.rgb, state.frame.gridSize || 40);
    }
    ground.restore();
    if (e.now !== null) {
      movingMs += performance.now() - started;
      moved = true;
    }
  } };

  const drawLooks = (group: typeof entries) => { for (const e of group) {
    const { area, path, box, look, rgb, now, spell } = e;
    const started = performance.now();
    const d: LookDraw = { ctx: ground, outline: path.outline, look, rgb, t: now === null ? STILL_T : now / 1000, cell: state.frame.gridSize, zoom, seed: area.id };
    ground.save();
    if (!buffer) clipFog(ground, area);
    // The wisps lie under the tokens with the rest of the ground, so a name plate covers them.
    if (look) {
      drawGround(d);
      ground.save();
      drawWisps(d);
      ground.restore();
    }
    drawHatch(ground, area, path, box);
    // An instant spell just cast (the server's clock and this one may differ a little) bursts out from where it was cast.
    if (spell?.instant) {
      if (!kept.seen.has(area.id)) {
        kept.seen.add(area.id);
        const age = Date.now() - Date.parse(area.createdAt);
        if ((state.motion ?? state.now !== null) && area.animated && age < 3000 && age > -10000) kept.bursts.set(area.id, performance.now());
      }
      const began = kept.bursts.get(area.id);
      const age = began === undefined ? BURST : (performance.now() - began) / 1000;
      if (age < BURST) {
        drawBurst(d, path.origin, age, 1, area.element);
        over.push(() => {
          clipFog(ctx, area);
          drawBurst({ ...d, ctx }, path.origin, age, 0.18, area.element);
        });
        state.again?.();
      } else kept.bursts.delete(area.id);
    }
    const shake = edgeShake(area, state.frame.gridSize, now);
    if (shake) ground.translate(shake.x, shake.y);
    drawEdge(ground, path.outline, rgb, zoom, { dash: area.audience === 'GM' ? [6, 4] : undefined, selected: area.id === state.selectedId });
    if (shake) ground.translate(-shake.x, -shake.y);
    // "Squares that are hit": the squares the area counts, above its filling and its edge (the label stands the same on and off).
    if (state.show?.hits) drawHitLoops(ground, areaHitLoops(area, path.hit, state.frame), withAlpha(rgb, 0.95), zoom, state.lightMap, path.outline);
    ground.restore();
    if (look && now !== null) {
      movingMs += performance.now() - started;
      moved = true;
    }
  } };

  onBuffer(entries.filter((e) => e.onScreen && !e.blind), (group) => {
    drawEffects(group);
    drawLooks(group);
  });
  for (const draw of over) {
    ctx.save();
    draw();
    ctx.restore();
  }

  // An instant cast's outline does not blink away once its damage is dealt: it fades (reduced motion: it just goes).
  for (const { area, path, spell, rgb } of entries) {
    if (spell?.instant && area.id.startsWith('cast:')) kept.outlines.set(area.id, { area, path, rgb });
  }
  const held = new Set(state.areas.map((a) => a.id));
  for (const [id, o] of kept.outlines) {
    if (held.has(id)) continue;
    o.gone ??= performance.now();
    const left = (state.motion ?? state.now !== null) && o.area.animated ? 1 - (performance.now() - o.gone) / FADE_MS : 0;
    if (left <= 0) {
      kept.outlines.delete(id);
      continue;
    }
    const { area, path, rgb, plate } = o;
    onGround(ctx, fx, state, zoom, (g) => {
      // Clipped, not punched: without a buffer this is the overlay, and a punch there would cut the player's fog.
      clipFog(g, area);
      g.globalAlpha = left;
      drawEdge(g, path.outline, rgb, zoom, { dash: area.audience === 'GM' ? [6, 4] : undefined });
      if (state.show?.hits) drawHitLoops(g, areaHitLoops(area, path.hit, state.frame), withAlpha(rgb, 0.95), zoom, state.lightMap, path.outline);
    });
    // It was in the buffer: whatever is drawn there next clears it first.
    laid = true;
    // Its dots and its name go with it.
    if (state.dotTokens?.length && state.show?.dots !== false) dotAreas.push({ outline: path.hit, box: areaBounds(path.hit), hit: areaHitFor(area, state.frame), colour: withAlpha(rgb, 0.95), alpha: left });
    if (plate && state.show?.names !== false) {
      const fading = () => {
        ctx.save();
        ctx.globalAlpha = left;
        plate();
        ctx.restore();
      };
      if (state.plates) state.plates.push(fading);
      else fading();
    }
    state.again?.();
  }

  // What hides sight, for a player: opaque and over everybody's tokens but their own. A picture, not a secret: the server
  // keeps back what they may not know (areaZones.ts seenBy, on a map with vision).
  const blinds = entries.filter((e) => e.blind);
  onBuffer(blinds.filter((e) => e.onScreen), (group) => {
    const g = ground;
    for (const { area, path, box, look, rgb, now } of group) {
      g.save();
      if (!buffer) clipFog(g, area);
      drawBlind({ ctx: g, outline: path.outline, look, rgb, t: now === null ? STILL_T : now / 1000, cell: state.frame.gridSize, zoom, seed: area.id }, look === 'darkness' || area.effect === 'magicalDarkness');
      drawHatch(g, area, path, box);
      drawEdge(g, path.outline, rgb, zoom, { selected: area.id === state.selectedId });
      if (state.show?.hits) drawHitLoops(g, areaHitLoops(area, path.hit, state.frame), withAlpha(rgb, 0.95), zoom, state.lightMap, path.outline);
      g.restore();
    }
  }, true);
  const covered = (p: { x: number; y: number }) => blinds.some((e) => pointInArea(e.path.outline, p));

  for (const { area, path } of shown) {
    if (area.kind !== 'trigger') continue;
    ctx.save();
    clipFog(ctx, area, triggerBox(area, areaBounds(path.outline), zoom));
    drawTrigger(ctx, area, path, state.show?.names !== false, zoom, state.visible, area.id === state.selectedId);
    ctx.restore();
  }

  // The label, or the size: a map tip edged in the area's colour (mapTip.ts), on the top edge of a circle or square (mock 1),
  // so it leaves the token an aura follows free; over where a cone or line starts.
  if (state.show?.names !== false) {
    for (const { area, path, box, rgb, look, onScreen } of entries) {
      if (!onScreen) continue;
      const text = area.label ?? areaSizeLabel(area);
      const fontSize = Math.max(10, 12 / zoom);
      const { x: ox, y: oy } = path.origin;
      const round = plateOnEdge(area.shape, box);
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
        // It keeps its side until that one is taken; a new area takes over the side its aim template was on.
        const placed = kept.sides.get(area.id);
        const held = placed ?? kept.sides.get('aim');
        if (!placed) kept.sides.delete('aim');
        const bottom = tipBox.maxY + off;
        tipY = held && state.holdPlates ? (held === 'top' ? tipBox.minY - off : bottom)
          : areaPlateY(tipBox.minY - off, bottom, { x: cx - w / 2, y: 0, w, h: plateHeight(fontSize) }, tokens, state.frame.height * state.frame.gridSize, held);
        kept.sides.set(area.id, tipY === bottom ? 'bottom' : 'top');
      }
      // A plain template's grey edge would vanish on the tip: it keeps the neutral one.
      const start = path.outline.kind === 'sector' ? sectorPlate(path.outline) : { x: ox, y: oy - fontSize * 1.5 };
      const x = round ? cx : start.x;
      const y = round ? tipY : start.y;
      const plate = () => {
        ctx.save();
        // Generous round the plate: a letter is under one font size wide.
        const reach = fontSize * (text.length / 2 + 3);
        clipFog(ctx, area, { minX: x - reach, maxX: x + reach, minY: y - fontSize * 3, maxY: y + fontSize * 3 });
        drawMapTip(ctx, text, x, y, fontSize, 1 / zoom, { edge: !look && areaStyle(area.element) === AREA_ELEMENT_STYLES.none ? undefined : withAlpha(rgb, 0.95) });
        ctx.restore();
      };
      const fade = kept.outlines.get(area.id);
      if (fade) fade.plate = plate;
      if (state.plates) state.plates.push(plate);
      else plate();
    }
  }

  // A frame that made an area's geometry or marks costs once, not every frame: it is left out.
  if (moved && fx.builds === builds) fx.budget.record(movingMs);
  // Forget what was kept for areas no longer there.
  const ids = new Set(state.areas.map((a) => a.id));
  for (const map of [kept.bursts, kept.seen, kept.sides]) for (const id of [...map.keys()]) if (id !== 'aim' && !ids.has(id)) map.delete(id);

  // A dot per area a token stands in, at its top right (at most three), in the area's colour.
  // With the plates, after the template being aimed: a dot stands over every fill and lit square.
  const dots = () => {
    ctx.save();
    for (const t of state.dotTokens ?? []) {
      const at = drawnAt(t);
      if (!t.mine && covered(at)) continue;
      // An area whose box the token's box does not reach cannot hit it: most pairs end here, before the squares are tested.
      const stood = dotAreas
        .filter((a) => t.x + t.r > a.box.minX && t.x - t.r < a.box.maxX && t.y + t.r > a.box.minY && t.y - t.r < a.box.maxY)
        .filter((a) => (t.position ? areaHitsToken(a.outline, state.frame, { position: t.position, size: t.size }, a.hit) : pointInArea(a.outline, t)))
        .slice(0, 3);
      const d = Math.max(7 / zoom, t.r * 0.5);
      stood.forEach(({ colour, alpha }, i) => {
        ctx.globalAlpha = alpha ?? 1;
        ctx.beginPath();
        ctx.arc(at.x + t.r * 0.9 - (stood.length - 1 - i) * (d + 2 / zoom), at.y - t.r * 0.9, d / 2, 0, TAU);
        ctx.fillStyle = colour;
        ctx.fill();
        ctx.strokeStyle = dotRim();
        ctx.lineWidth = 1.5 / zoom;
        ctx.stroke();
      });
    }
    ctx.restore();
  };
  if (dotAreas.length > 0) {
    if (state.plates) state.plates.unshift(dots);
    else dots();
  }

  if (state.highlighted.length > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = 3 / zoom;
    const own = (h: { x: number; y: number }) => state.dotTokens?.some((t) => t.mine && t.x === h.x && t.y === h.y);
    for (const h of state.highlighted) {
      if (covered(h) && !own(h)) continue;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/**
 * Where Move would put the tapped area: its own outline at the square the server says it stops in (the placing preview's drawing, `areaPath`),
 * dashed in its own colour over a light rim, so a pick is seen before it is sent.
 */
export function drawAreaMoveTarget(ctx: CanvasRenderingContext2D, state: { area: MapArea; to: { x: number; y: number }; frame: AreaFrame; /** This device shows the squares that are hit. */ hits?: boolean; lightMap?: boolean; spells?: ReadonlyMap<string, AreaSpell> }, viewport: Viewport): void {
  const { rgb } = areaLook(state.area, state.spells);
  const moved = { ...state.area, anchorX: state.to.x, anchorY: state.to.y };
  const { outline, hit } = placedAreaPath(moved, state.frame);
  ctx.save();
  drawRim(ctx, outline, rgb, state.frame.gridSize);
  drawEdge(ctx, outline, rgb, viewport.zoom, { dash: [8, 5] });
  ctx.restore();
  if (state.hits) drawHitLoops(ctx, areaHitLoops(moved, hit, state.frame), withAlpha(rgb, 0.95), viewport.zoom, state.lightMap, outline);
}
