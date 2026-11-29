// Added for Mistwarden on 2026-11-27.
// ============================================
// Name plates: a token's name in a small dark pill under it, readable on a
// light map and a dark one. A device setting (Display on this device) shows
// them always, on the token pointed at or tapped, or never; a token smaller
// than NAME_PLATE_MIN_TOKEN_PX on screen gets none. Drawn in screen pixels,
// so a plate keeps its size at any zoom.
// ============================================

import { optionalStorage } from '@/utils/optionalStorage';

export const TOKEN_NAME_MODES = ['always', 'hover', 'never'] as const;
export type TokenNameMode = (typeof TOKEN_NAME_MODES)[number];
export const TOKEN_NAMES_KEY = 'mistwarden.tokenNames';
/** Sent when this device's choice changes, so the map redraws without a reload. */
export const TOKEN_NAMES_EVENT = 'mistwarden:tokennames';

/** This device's choice; on the token pointed at or tapped unless it chose otherwise. */
export const tokenNameMode = (): TokenNameMode => {
  const value = optionalStorage.getItem(TOKEN_NAMES_KEY);
  return TOKEN_NAME_MODES.some((m) => m === value) ? (value as TokenNameMode) : 'hover';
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

/** The room between the token, its HP bar and its name, in screen pixels. */
export const UNDER_TOKEN_GAP = 4;

/** A token narrower than this on screen, in CSS pixels, gets no plate. */
export const NAME_PLATE_MIN_TOKEN_PX = 28;

const FONT = "600 13px 'Inter', system-ui, sans-serif";
const HEIGHT = 22;
const PAD_X = 9;
const MAX_TEXT = 120;
/** Room for the GM's hidden-name mark, left of the name. */
const MARK = 14;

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

/**
 * A plate centred under `x`, its top at `y` (map units), at `zoom`. `hidden`
 * marks a name the GM keeps from the table: a dashed amber edge and a
 * crossed eye, on the GM's screen only.
 */
export function drawNamePlate(ctx: CanvasRenderingContext2D, x: number, y: number, zoom: number, name: string, hidden: boolean): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 / zoom, 1 / zoom);
  ctx.font = FONT;
  const { text, width } = fit(ctx, name);
  const mark = hidden ? MARK : 0;
  const w = width + PAD_X * 2 + mark;
  const left = -w / 2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(left, 0, w, HEIGHT, HEIGHT / 2);
  else ctx.rect(left, 0, w, HEIGHT);
  ctx.fillStyle = 'rgba(14, 13, 20, 0.74)';
  ctx.fill();
  if (hidden) {
    ctx.setLineDash([3, 2]);
    ctx.strokeStyle = 'rgba(217, 180, 74, 0.95)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
    // A crossed eye: an almond, its pupil, and a stroke through both.
    const ex = left + PAD_X + 5;
    const ey = HEIGHT / 2;
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.85)';
    ctx.beginPath();
    ctx.ellipse(ex, ey, 5, 3, 0, 0, Math.PI * 2);
    ctx.moveTo(ex + 1.2, ey);
    ctx.arc(ex, ey, 1.2, 0, Math.PI * 2);
    ctx.moveTo(ex - 5, ey + 4);
    ctx.lineTo(ex + 5, ey - 4);
    ctx.stroke();
  }
  ctx.textAlign = 'left';
  // Centred on the capitals, not on 'middle', which sits Inter a pixel or two low.
  ctx.textBaseline = 'alphabetic';
  if (capHeight === null) capHeight = ctx.measureText('H').actualBoundingBoxAscent || 9;
  ctx.fillStyle = hidden ? 'rgba(244, 241, 234, 0.8)' : '#f4f1ea';
  ctx.fillText(text, left + PAD_X + mark, (HEIGHT + capHeight) / 2);
  ctx.restore();
}

const HP_FONT = "600 12px 'Inter', system-ui, sans-serif";
/** The HP bar's height on screen: tall enough for its numbers, or a thin bar without them. */
const HP_BAR_HEIGHT = 16;
const HP_BAR_THIN = 6;
/** Its width: the token's, but never narrower than its numbers need nor wider than this. */
const HP_BAR_MIN = 56;
const HP_BAR_MAX = 200;
const HP_TRACK = 'rgba(15, 15, 15, 0.85)';

/** The HP bar's height on screen, with its numbers or without. */
export const hpBarHeight = (numbers: boolean): number => (numbers ? HP_BAR_HEIGHT : HP_BAR_THIN);

/**
 * An HP bar centred under `x`, its top at `y` (map units), at `zoom`, as wide
 * as the token (`tokenPx` on screen): a dark track, the part left in `fill`,
 * temporary HP laid over its end in `tempFill`, and with `numbers` the
 * current and maximum written in it. Returns its height on screen.
 */
export function drawHpBar(
  ctx: CanvasRenderingContext2D, x: number, y: number, zoom: number, tokenPx: number,
  hp: { current: number; max: number; temp: number }, fill: string, tempFill: string, numbers: boolean,
): number {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 / zoom, 1 / zoom);
  ctx.font = HP_FONT;
  const label = `${hp.current}/${hp.max}${hp.temp > 0 ? ` +${hp.temp}` : ''}`;
  const h = hpBarHeight(numbers);
  const w = Math.min(HP_BAR_MAX, Math.max(tokenPx, numbers ? Math.max(HP_BAR_MIN, ctx.measureText(label).width + 16) : 0));
  const left = -w / 2;
  const pct = Math.max(0, Math.min(1, hp.current / hp.max));
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(left, 0, w, h, h / 2);
  else ctx.rect(left, 0, w, h);
  ctx.fillStyle = HP_TRACK;
  ctx.fill();
  // The fill and the temporary HP inside the track's rounded ends.
  ctx.save();
  ctx.clip();
  if (pct > 0) {
    ctx.fillStyle = fill;
    ctx.fillRect(left, 0, w * pct, h);
  }
  if (hp.temp > 0) {
    const tempW = w * Math.min(1, hp.temp / hp.max);
    ctx.fillStyle = tempFill;
    ctx.fillRect(left + w - tempW, 0, tempW, h);
  }
  ctx.restore();
  if (numbers) {
    // Light figures with a dark edge, readable on every fill colour and on the track.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const cap = ctx.measureText('8').actualBoundingBoxAscent || 9;
    const baseline = (h + cap) / 2;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(10, 10, 15, 0.9)';
    ctx.strokeText(label, 0, baseline);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, 0, baseline);
  }
  ctx.restore();
  return h;
}
