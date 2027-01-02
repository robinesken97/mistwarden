// Added for Mistwarden on 2026-11-27.
// ============================================
// Name plates: a token's name in a small dark pill under it, readable on a
// light map and a dark one. A device setting (Display on this device) shows
// them always (the default since 2026-12-13), on the token pointed at or
// tapped, or never. Drawn in screen pixels at the approved token mock's sizes
// (13.12.) on a token of a full cell, smaller with a smaller one: `scale`.
// ============================================

import { drawStateGlyph } from './stateBadges';
import { optionalStorage } from '@/utils/optionalStorage';
import { mapRgb } from './themeRgb';
import { HP_HUES, TOKEN_HUES, hpTier, type DispositionValue } from '@/utils/tokenColours';

export const TOKEN_NAME_MODES = ['always', 'hover', 'never'] as const;
export type TokenNameMode = (typeof TOKEN_NAME_MODES)[number];
export const TOKEN_NAMES_KEY = 'mistwarden.tokenNames';
/** Sent when this device's choice changes, so the map redraws without a reload. */
export const TOKEN_NAMES_EVENT = 'mistwarden:tokennames';

/** This device's choice; always unless it chose otherwise (Robin, 2026-12-13: the name is always under the token). */
export const tokenNameMode = (): TokenNameMode => {
  const value = optionalStorage.getItem(TOKEN_NAMES_KEY);
  return TOKEN_NAME_MODES.some((m) => m === value) ? (value as TokenNameMode) : 'always';
};

export function setTokenNameMode(mode: TokenNameMode): void {
  optionalStorage.setItem(TOKEN_NAMES_KEY, mode);
  window.dispatchEvent(new Event(TOKEN_NAMES_EVENT));
}

/** This device's choice: the HP numbers inside the bar under a token (shown unless it chose otherwise). */
export const HP_NUMBERS_KEY = 'mistwarden.hpNumbers';
export const hpNumbersShown = (): boolean => optionalStorage.getItem(HP_NUMBERS_KEY) !== 'off';
export function setHpNumbersShown(shown: boolean): void {
  optionalStorage.setItem(HP_NUMBERS_KEY, shown ? 'on' : 'off');
  // The map reads the plate and bar choices on the same event.
  window.dispatchEvent(new Event(TOKEN_NAMES_EVENT));
}

/** The room between the token and its name plate, in screen pixels at full size; a flying token's plate hangs lower. */
export const UNDER_TOKEN_GAP = 3;
export const UNDER_FLYING_TOKEN_GAP = 12;
/** The room between the HP bar and the token under it: the plate's, so the bar and the plate stand equally far off. */
export const OVER_TOKEN_GAP = UNDER_TOKEN_GAP;
/** How far the aim's target ring reaches past a token, in screen px: the bar and the name plate of a ringed token clear it. */
export const AIM_RING_REACH = 7;

/**
 * How big a token's bar, plate and badges are drawn: the mock's sizes where
 * one cell is FULL_SIZE_CELL_PX on screen or more, smaller in step with the
 * map zoomed out, so a crowded map stays a map.
 */
export const FULL_SIZE_CELL_PX = 56;
export const furnitureScale = (cellPx: number): number => Math.max(0.25, Math.min(1, cellPx / FULL_SIZE_CELL_PX));

// ── Plates: the one look of every label on the map ──────────────────────
// A translucent pill in the panels' dark tone (--rgb-bg-surface of the default
// theme), a faint light edge and a soft drop under it, so a label reads on a
// light map and a dark one alike. Name plates, area labels, the ruler, the fog
// selection size and ping names all draw with it.

const PLATE_FILL = 'rgba(35, 33, 38, 0.84)';
const PLATE_EDGE = 'rgba(255, 255, 255, 0.18)';
// A drop without shadowBlur, which costs a slow iPad on every frame an area moves.
const PLATE_DROP = 'rgba(0, 0, 0, 0.28)';
export const PLATE_INK = '#eceae8';
export const plateFont = (px: number): string => `600 ${px}px 'Inter', system-ui, -apple-system, sans-serif`;
/** A plate's height for a label in `size` px of text. */
export const plateHeight = (size: number): number => size * 1.75;
/** And its room left and right of the text. */
export const platePadX = (size: number): number => size * 0.75;

/** A plate's pill at x, y, w, h; `unit` is one screen pixel in the current units. Leaves the pill as the path. */
export function fillPlate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, unit: number): void {
  const pill = (dy: number) => {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y + dy, w, h, h / 2);
    else ctx.rect(x, y + dy, w, h);
  };
  pill(1.5 * unit);
  ctx.fillStyle = PLATE_DROP;
  ctx.fill();
  pill(0);
  ctx.fillStyle = PLATE_FILL;
  ctx.fill();
  ctx.strokeStyle = PLATE_EDGE;
  ctx.lineWidth = unit;
  ctx.stroke();
}

export interface LabelPlateOptions {
  /** The text's colour; the plate's light ink unless given. */
  ink?: string;
  /** A dot in this colour before the text, tying the label to what it names. */
  accent?: string;
  /** 'left': `x` is the plate's left edge; otherwise its centre. */
  align?: 'center' | 'left';
}

/**
 * `text` on a plate centred on `cy`, in `textSize` of the current units,
 * `unit` being one screen pixel in them. Returns the plate's width.
 */
export function drawLabelPlate(
  ctx: CanvasRenderingContext2D, text: string, x: number, cy: number, textSize: number, unit: number, options: LabelPlateOptions = {},
): number {
  ctx.save();
  ctx.font = plateFont(textSize);
  const padX = platePadX(textSize);
  const dot = options.accent ? textSize * 0.5 : 0;
  const gap = options.accent ? textSize * 0.45 : 0;
  const w = ctx.measureText(text).width + padX * 2 + dot + gap;
  const h = plateHeight(textSize);
  const left = options.align === 'left' ? x : x - w / 2;
  fillPlate(ctx, left, cy - h / 2, w, h, unit);
  if (options.accent) {
    ctx.beginPath();
    ctx.arc(left + padX + dot / 2, cy, dot / 2, 0, Math.PI * 2);
    ctx.fillStyle = options.accent;
    ctx.fill();
  }
  ctx.textAlign = 'left';
  // Centred on the capitals, not on 'middle', which sits Inter a pixel or two low.
  ctx.textBaseline = 'alphabetic';
  const cap = ctx.measureText('H').actualBoundingBoxAscent || textSize * 0.7;
  ctx.fillStyle = options.ink ?? PLATE_INK;
  ctx.fillText(text, left + padX + dot + gap, cy + cap / 2);
  ctx.restore();
  return w;
}

const FONT = plateFont(12);
/** The name plate's body and inset rim: the HP bar under the same look. */
const NAME_FILL = 'rgba(35, 33, 38, 0.88)';
const NAME_RIM = 'rgba(255, 255, 255, 0.18)';
/** A name plate at full size: 22 px tall, its text 12 px, 6 px in from each end. */
export const NAME_PLATE_HEIGHT = 22;
/** A box in map units. */
export interface MapBox { x: number; y: number; w: number; h: number }
/** How far a name keeps from what lies over the map. */
const PLATE_AIR = 8;
/**
 * How far a name as wide as `plate` moves aside (canvas pixels) so that neither the edge of `view` nor anything in
 * `covered` cuts it, or null where it is left off: what it names lies under one of them itself, or there is no room for it.
 */
export function plateAside(plate: MapBox, of: { x: number; y: number }, view: MapBox, covered: readonly MapBox[]): number | null {
  if (of.x < view.x || of.x > view.x + view.w || of.y < view.y || of.y > view.y + view.h) return null;
  let [from, to] = [view.x + PLATE_AIR, view.x + view.w - PLATE_AIR];
  if (plate.y + plate.h > view.y + view.h || plate.y < view.y) return null;
  for (const box of covered) {
    if (of.x >= box.x && of.x <= box.x + box.w && of.y >= box.y && of.y <= box.y + box.h) return null;
    if (plate.y >= box.y + box.h || plate.y + plate.h <= box.y) continue;
    if (of.x < box.x) to = Math.min(to, box.x - PLATE_AIR);
    else if (of.x > box.x + box.w) from = Math.max(from, box.x + box.w + PLATE_AIR);
    else return null;
  }
  return to - from < plate.w ? null : Math.max(from, Math.min(to - plate.w, plate.x)) - plate.x;
}
/** What a name or a tag on a travel map keeps clear of (any one unit): points of the way, and round things: markers, places, a mark on the trail. */
export interface Obstacles { way: readonly { x: number; y: number }[]; round: ReadonlyArray<{ x: number; y: number; r: number }> }
/** How badly `box`, kept `air` clear all round, lies on them: a round thing weighs more than any stretch of the way. */
export function coveredBy({ x, y, w, h }: MapBox, { way, round }: Obstacles, air: number): number {
  const off = (p: { x: number; y: number }) => Math.hypot(Math.max(x - p.x, 0, p.x - x - w), Math.max(y - p.y, 0, p.y - y - h));
  return way.filter((p) => off(p) < air).length + 1000 * round.filter((c) => off(c) < c.r + air).length;
}
/** The first of `places` that lies on nothing, else the one that lies on least; null where none has room (Infinity). */
export function clearest<T>(places: readonly T[], cost: (place: T) => number): T | null {
  let best: T | null = null, least = Infinity;
  for (const place of places) {
    const c = cost(place);
    if (c < least) [best, least] = [place, c];
    if (c === 0) break;
  }
  return best;
}
const PAD_X = 6;
const MAX_TEXT = 120;
/** Room for the GM's hidden-name mark, left of the name. */
const MARK = 14;
/** The flying mark: wings 14 px wide, 4 px either side, then the height in the elevation blue. */
const WING = 14;
const WING_GAP = 4;
export const ELEVATION_INK = 'rgb(129, 170, 230)';
/** The disposition cue at the plate's left end: an 18 px disc concentric with the round end (2 px in), 4 px before the name. */
const CUE = 18;
const CUE_INSET = (22 - CUE) / 2;
const CUE_GAP = 4;
/** The cue's glyph by disposition [pending: Robin's reference pictures; lucide swords and handshake, the minus for neither side]. */
const CUE_GLYPH = { hostile: 'swords', friendly: 'handshake', neutral: 'minus' } as const;
/** White on the red and the green disc, the map's dark on the yellow one. */
const cueInk = (d: DispositionValue): string => (d === 'neutral' ? mapRgb('bg-base', '9 9 8') : '#ffffff');

/** Each name as it fits a plate, with its width: measured once, not every frame. */
const fitted = new Map<string, { text: string; width: number }>();
/** The font's cap height, which centres a name in its plate; measured with the widths. */
let capHeight: number | null = null;
// A width measured before the web font arrived is the fallback font's, which left
// the plate's sides uneven: measure again once fonts have loaded.
if (typeof document !== 'undefined' && document.fonts) {
  document.fonts.addEventListener('loadingdone', () => { fitted.clear(); capHeight = null; });
}

function fit(ctx: CanvasRenderingContext2D, name: string): { text: string; width: number } {
  const known = fitted.get(name);
  if (known) return known;
  let text = name;
  let width = ctx.measureText(text).width;
  if (width > MAX_TEXT) {
    let chars = [...name];
    while (chars.length > 1 && ctx.measureText(`${chars.join('').trimEnd()}…`).width > MAX_TEXT) chars = chars.slice(0, -1);
    text = `${chars.join('').trimEnd()}…`;
    width = ctx.measureText(text).width;
  }
  // shortcut: one cache for the page, emptied at 500 names; no table has that many.
  if (fitted.size >= 500) fitted.clear();
  const entry = { text, width };
  fitted.set(name, entry);
  return entry;
}

/** Said on the plate of a target too far away, `PART_GAP` either side of the line before it. */
export const OUT_OF_REACH = 'Out of reach';
const PART_GAP = 8;

export interface NamePlateMarks {
  /** The GM keeps the name from the table: a dashed amber edge and a crossed eye, on the GM's screen only. */
  nameHidden?: boolean;
  /** The token is hidden from the players (GM's screen): a bright edge. */
  tokenHidden?: boolean;
  /** The crossed eye without the amber edge: a hidden place of a travel map, which carries no badge. */
  eye?: boolean;
  /** How high it flies, in feet: wings and the height after the name. */
  elevation?: number;
  /** It is this token's turn: the plate is filled in the palette's gold, its name in the map's dark. */
  active?: boolean;
  /** A creature's disposition as a disc with a glyph at the plate's left end; a plate with no name is the disc alone. */
  disposition?: DispositionValue;
  /** Too far for the action whose targets are chosen: said after the name, a short line between. */
  outOfReach?: boolean;
  /** Not one the action is for: the name alone, muted like the token. */
  notFor?: boolean;
}

/**
 * A plate centred under `x`, its top at `y` (map units), at `zoom`, drawn
 * `scale` times its full size. Returns its width in map units.
 * `aside` says how far a plate so wide (pixels) moves from there, null for not at all drawn.
 */
export function drawNamePlate(ctx: CanvasRenderingContext2D, x: number, y: number, zoom: number, name: string, marks: NamePlateMarks = {}, scale = 1, aside?: (width: number) => { x: number; y: number } | null): number {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale / zoom, scale / zoom);
  ctx.font = FONT;
  const { text, width } = fit(ctx, name);
  if (capHeight === null) capHeight = ctx.measureText('H').actualBoundingBoxAscent || 8.6;
  const flying = (marks.elevation ?? 0) > 0;
  const height = flying ? String(marks.elevation) : '';
  const heightW = flying ? ctx.measureText(height).width : 0;
  const mark = marks.nameHidden || marks.eye ? MARK : 0;
  const said = marks.outOfReach ? ctx.measureText(OUT_OF_REACH).width : 0;
  /** No name to set it apart from. */
  const saidAlone = said > 0 && text === '';
  const cue = marks.disposition ? CUE_INSET + CUE + CUE_GAP - PAD_X : 0;
  // No name: the disc alone, the plate's round end all round it.
  const bare = !!marks.disposition && text === '' && !said;
  const w = bare ? NAME_PLATE_HEIGHT : width + PAD_X * 2 + cue + mark + (flying ? WING_GAP * 2 + WING + heightW : 0) + said + (said > 0 && !saidAlone ? PART_GAP * 2 + 1 : 0);
  const moved = aside ? aside(w * scale) : { x: 0, y: 0 };
  if (moved === null) {
    ctx.restore();
    return 0;
  }
  if (moved.x !== 0 || moved.y !== 0) ctx.translate(moved.x / scale, moved.y / scale);
  const left = -w / 2;
  const h = NAME_PLATE_HEIGHT;
  const cy = h / 2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(left, 0, w, h, h / 2);
  else ctx.rect(left, 0, w, h);
  ctx.fillStyle = marks.active ? mapRgb('warning-ink', '232 156 24') : marks.tokenHidden ? 'rgba(35, 33, 38, 0.95)' : NAME_FILL;
  ctx.fill();
  // The mock's inset edge: a 1 px line just inside the pill.
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(left + 0.5, 0.5, w - 1, h - 1, (h - 1) / 2);
  else ctx.rect(left + 0.5, 0.5, w - 1, h - 1);
  ctx.strokeStyle = marks.active ? 'rgba(0, 0, 0, 0.18)' : marks.tokenHidden ? 'rgba(255, 255, 255, 0.9)' : NAME_RIM;
  ctx.lineWidth = 1;
  ctx.stroke();
  if (marks.disposition) {
    // A dark ring round the disc stands it off the gold plate and the dark one alike.
    const cx = left + CUE_INSET + CUE / 2;
    const tone = mapRgb(`token-${marks.disposition}`, TOKEN_HUES[marks.disposition]);
    ctx.beginPath(); ctx.arc(cx, cy, CUE / 2 + 1, 0, Math.PI * 2); ctx.fillStyle = mapRgb('bg-base', '9 9 8'); ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, CUE / 2, 0, Math.PI * 2); ctx.fillStyle = tone; ctx.fill();
    drawStateGlyph(ctx, CUE_GLYPH[marks.disposition], cx, cy, CUE * 0.84, cueInk(marks.disposition), 1.5);
  }
  if (marks.nameHidden) {
    ctx.setLineDash([3, 2]);
    ctx.strokeStyle = 'rgba(217, 180, 74, 0.95)';
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (mark > 0) {
    // A crossed eye: an almond, its pupil, and a stroke through both.
    const ex = left + PAD_X + cue + 5;
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.85)';
    ctx.beginPath();
    ctx.ellipse(ex, cy, 5, 3, 0, 0, Math.PI * 2);
    ctx.moveTo(ex + 1.2, cy);
    ctx.arc(ex, cy, 1.2, 0, Math.PI * 2);
    ctx.moveTo(ex - 5, cy + 4);
    ctx.lineTo(ex + 5, cy - 4);
    ctx.stroke();
  }
  ctx.textAlign = 'left';
  // Centred on the capitals, not on 'middle', which sits Inter a pixel or two
  // low. The wings' ink box sits on the same cap band (Robin, 2026-12-13).
  ctx.textBaseline = 'alphabetic';
  const ink = marks.active ? mapRgb('bg-base', '9 9 8') : PLATE_INK;
  ctx.fillStyle = marks.active ? ink : marks.nameHidden ? 'rgba(236, 234, 232, 0.8)' : marks.outOfReach || marks.notFor ? mapRgb('ink-muted', '177 175 167') : PLATE_INK;
  const nameX = left + PAD_X + cue + mark;
  if (!bare) ctx.fillText(text, nameX, cy + capHeight / 2);
  if (flying) {
    const wingX = nameX + width + WING_GAP + WING / 2;
    drawStateGlyph(ctx, 'wing', wingX, cy, WING, ink);
    ctx.fillStyle = marks.active ? ink : ELEVATION_INK;
    ctx.fillText(height, wingX + WING / 2 + WING_GAP, cy + capHeight / 2);
  }
  if (said > 0) {
    const saidX = -left - PAD_X - said;
    if (!saidAlone) {
      ctx.fillStyle = marks.active ? 'rgba(0, 0, 0, 0.3)' : NAME_RIM;
      ctx.fillRect(saidX - PART_GAP - 1, cy - 6, 1, 12);
    }
    ctx.fillStyle = marks.active ? ink : mapRgb('warning-ink', '232 156 24');
    ctx.fillText(OUT_OF_REACH, saidX, cy + capHeight / 2);
  }
  ctx.restore();
  return (w * scale) / zoom;
}

/**
 * The HP bar at full size (the owner's pick, 18.12.): 16 px tall with its figures in 12 px, 8 px without; the GM's
 * eye 16 px; at least 44 px wide. It wears the name plate's look: the same pill, body and inset rim.
 */
const HP_BAR_HEIGHT = 16;
const HP_BAR_THIN = 8;
const HP_BAR_FONT = 12;
const HP_EYE = 16;
const HP_BAR_MIN = 44;

/** WCAG contrast of two `rgb(r, g, b)` colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/\d+/g) ?? ['0', '0', '0']).slice(0, 3).map((v) => {
      const x = Number(v) / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The figures' ink on a bar's fill: the map's dark or the plate's light, whichever has the higher contrast (the fills are bright: dark wins). */
export function figureInk(fill: string): string {
  const dark = mapRgb('bg-base', '9 9 8');
  return contrastRatio(fill, dark) >= contrastRatio(fill, 'rgb(236, 234, 232)') ? dark : PLATE_INK;
}

/** The bar's fill by tier, from the theme: 'good' is the middle step between the full green and the low amber. */
const HP_PALETTE: Partial<Record<keyof typeof HP_HUES, string>> = { full: 'success-ink', low: 'warning-ink', critical: 'token-hostile' };
export function hpFillColour(share: number): string {
  const tier = hpTier(share);
  if (tier !== 'good') return mapRgb(HP_PALETTE[tier]!, HP_HUES[tier]);
  const [r, g, b] = [mapRgb('success-ink', HP_HUES.full), mapRgb('warning-ink', HP_HUES.low)]
    .map((c) => c.match(/\d+/g)!.map(Number))
    .reduce((x, y) => x.map((v, i) => Math.round((v + y[i]) / 2)));
  return `rgb(${r}, ${g}, ${b})`;
}

/** Temporary hit points: their own pill after the bar, "+x" in dark ink. */
export const TEMP_HP_PILL = 'rgb(129, 170, 230)';
const TEMP_HP_INK = 'rgb(27, 26, 29)';
const TEMP_GAP = 3;
/** The room between the GM's eye and the bar. */
const HP_EYE_GAP = 2;
const TEMP_PAD = 4;

/** The HP bar's height on screen at full size, with its numbers or without. */
export const hpBarHeight = (numbers: boolean): number => (numbers ? HP_BAR_HEIGHT : HP_BAR_THIN);

const pill = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, h / 2);
  else ctx.rect(x, y, w, h);
};

/** The plate's 1 px rim just inside a pill at x, 0, w, h. */
const rim = (ctx: CanvasRenderingContext2D, x: number, w: number, h: number) => {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x + 0.5, 0.5, w - 1, h - 1, (h - 1) / 2);
  else ctx.rect(x + 0.5, 0.5, w - 1, h - 1);
  ctx.strokeStyle = NAME_RIM;
  ctx.lineWidth = 1;
  ctx.stroke();
};

/**
 * An HP bar centred on `x`, its top at `y` (map units), at `zoom`, `scale`
 * times its full size, in the name plate's look (pill, dark body, inset rim)
 * but as wide as the token's disc (`discPx` on screen), whatever the name or
 * figures, so bars compare across tokens of one size: the part left in
 * `fill`, with `numbers` the current and maximum written in it, and temporary hit points as "+x" in a pill of their
 * own after it (damage takes them first). With `playersSee` (the GM's
 * screen, a creature's bar the players are sent), an open green eye hangs
 * left of the bar; a bar the players do not get has no mark.
 */
export function drawHpBar(
  ctx: CanvasRenderingContext2D, x: number, y: number, zoom: number, discPx: number,
  hp: { current: number; max: number; temp: number }, fill: string, numbers: boolean, scale = 1, playersSee?: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale / zoom, scale / zoom);
  const h = hpBarHeight(numbers);
  const eyeRoom = HP_EYE + HP_EYE_GAP;
  // The bar stands on the token's axis, as the plate does, the same width with or without the GM's eye
  // (so every bar of a size compares); the eye hangs left of it and may reach past the token's square.
  // Tied to the token's width, never to the figures'; never under the least width its figures need.
  const w = Math.max(HP_BAR_MIN, discPx / scale - eyeRoom);
  const left = -w / 2;
  const middle = left + w / 2;
  // The plate's body; the part left is clipped to the pill, then the plate's 1 px inset rim over both.
  pill(ctx, left, 0, w, h);
  ctx.fillStyle = NAME_FILL;
  ctx.fill();
  const share = hp.max > 0 ? Math.max(0, Math.min(1, hp.current / hp.max)) : 0;
  if (share > 0) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = fill;
    ctx.fillRect(left, 0, w * share, h);
    ctx.restore();
  }
  rim(ctx, left, w, h);
  ctx.font = `600 ${HP_BAR_FONT}px 'Inter', system-ui, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  const cap = ctx.measureText('8').actualBoundingBoxAscent || HP_BAR_FONT * 0.73;
  const baseline = (h + cap) / 2;
  if (numbers) {
    // Plate ink on a dark edge, readable on every fill colour and on the track. The bar keeps its width (it ties to the token),
    // so figures that do not fit with the plate's 6 px at each end shrink to the current hit points alone.
    let label = `${hp.current}/${hp.max}`;
    if (ctx.measureText(label).width + PAD_X * 2 > w) label = String(hp.current);
    // No outline: the figures are cut at the fill's edge and set in the ink that reads on each side, dark over the fill, light over the track.
    const edge = left + w * share;
    const ink = (x: number, width: number, colour: string) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, 0, width, h);
      ctx.clip();
      ctx.fillStyle = colour;
      ctx.fillText(label, middle, baseline);
      ctx.restore();
    };
    ink(left, edge - left, figureInk(fill));
    ink(edge, left + w - edge, PLATE_INK);
  }
  // Only the exception is marked (owner, 18.12.): a creature's bar the players are sent. Hidden is the usual case and has no mark.
  if (playersSee) drawStateGlyph(ctx, 'eye', left - eyeRoom + HP_EYE / 2, h / 2, HP_EYE, 'rgb(50, 203, 100)');
  if (hp.temp > 0) {
    const label = `+${hp.temp}`;
    const tw = numbers ? ctx.measureText(label).width + TEMP_PAD * 2 : h;
    const tx = left + w + TEMP_GAP;
    pill(ctx, tx, 0, tw, h);
    ctx.fillStyle = TEMP_HP_PILL;
    ctx.fill();
    rim(ctx, tx, tw, h);
    if (numbers) {
      ctx.fillStyle = TEMP_HP_INK;
      ctx.fillText(label, tx + tw / 2, baseline);
    }
  }
  ctx.restore();
}
