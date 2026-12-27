// Added for Mistwarden on 2026-12-13.
// ============================================
// The state badges on a token (approved token mock, 13.12.): a disc per kind
// in its ring's colour (red harms, green helps, grey neither) with a light
// edge and a ring in the map's dark background colour, its pictogram, and from
// two states up the count small at its lower right. Drawn in screen pixels.
// Each badge is drawn once into a small canvas per pictogram, colours and size
// (a sprite) and kept, so a map of fifty tokens draws pictures, not paths,
// every frame.
// ============================================

import { mapRgb } from './themeRgb';
import { STATE_ICON_GLYPHS, type StateIcon, type StateIconGlyph } from './stateIconData';
import type { StateBadge, StateKind } from '@/utils/tokenStates';
import type { RingKind } from '@/utils/spellKinds';

/**
 * A ring kind's fill, edge and pictogram colour: harms red, helps green, concentration the theme's lilac, everything else its grey disc
 * with an ink pictogram (white on it is 2.2:1), as STATE_KIND_TONE has it (tokenCard/stateTone.tsx).
 */
export function stateTone(ring: RingKind): { fill: string; edge: string; glyph: string } {
  if (ring === 'harms') return { fill: 'rgb(200, 70, 60)', edge: 'rgb(224, 152, 148)', glyph: '#ffffff' };
  if (ring === 'helps') return { fill: 'rgb(34, 139, 68)', edge: 'rgb(50, 203, 100)', glyph: '#ffffff' };
  if (ring === 'concentration') return { fill: mapRgb('brand', '186 175 230'), edge: mapRgb('brand-ink', '186 175 230'), glyph: mapRgb('brand-text', '22 18 40') };
  return { fill: mapRgb('bg-surface-light', '32 32 30'), edge: mapRgb('ring-plain', '177 175 167'), glyph: mapRgb('ink', '236 235 232') };
}
/** The map's dark background, ringed round a badge so it stands off a token and its neighbours. */
export const MAP_BACKGROUND = '#14161b';
/** The badge's light edge and the dark ring outside it, in screen pixels. */
const EDGE = 1.5;
const RING = 2;
/** The pictogram's share of the badge, and its stroke whatever its size. */
const GLYPH_SHARE = 0.78;
const GLYPH_STROKE = 1.75;

const paths = new Map<StateIcon, Array<{ path: Path2D; fill?: true; dash?: number[]; solid?: true }>>();
function glyphParts(icon: StateIcon) {
  let parts = paths.get(icon);
  if (!parts) {
    const glyph: StateIconGlyph = STATE_ICON_GLYPHS[icon];
    parts = glyph.parts.map((p) => ({ path: new Path2D(p.d), fill: p.fill, dash: p.dash, solid: p.solid }));
    paths.set(icon, parts);
  }
  return parts;
}

/**
 * A pictogram `size` wide centred on (cx, cy) in the current units, with a
 * `stroke` wide line in those units: its 24-unit box placed so the glyph's
 * own bounds sit in the middle (stateIconData.ts).
 */
export function drawStateGlyph(ctx: CanvasRenderingContext2D, icon: StateIcon, cx: number, cy: number, size: number, colour: string, stroke = GLYPH_STROKE): void {
  // No Path2D (jsdom, which the tests run in): no glyph, the rest is drawn.
  if (typeof Path2D === 'undefined') return;
  const glyph = STATE_ICON_GLYPHS[icon];
  const k = size / 24;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(k, k);
  ctx.translate(-glyph.x, -glyph.y);
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = stroke / k;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const part of glyphParts(icon)) {
    if (part.solid) { ctx.fill(part.path, 'evenodd'); continue; }
    if (part.fill) { ctx.fill(part.path); continue; }
    ctx.setLineDash(part.dash ?? []);
    ctx.stroke(part.path);
  }
  ctx.restore();
}

/** The sprites made so far, by pictogram, colours (so a change of theme draws new ones) and size in device pixels. */
const sprites = new Map<string, HTMLCanvasElement>();
/** How far a badge's sprite reaches past its disc. */
const OUTSET = EDGE + RING;

function badgeSprite(icon: StateIcon, ring: RingKind, size: number, deviceScale: number): HTMLCanvasElement | null {
  const px = Math.max(1, Math.round(size * deviceScale));
  const tone = stateTone(ring);
  const key = `${icon}|${tone.fill}|${tone.edge}|${tone.glyph}|${px}`;
  const known = sprites.get(key);
  if (known) return known;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const side = Math.ceil(px + 2 * OUTSET * deviceScale);
  canvas.width = canvas.height = side;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const c = side / 2;
  const r = px / 2;
  g.beginPath(); g.arc(c, c, r + OUTSET * deviceScale, 0, Math.PI * 2); g.fillStyle = MAP_BACKGROUND; g.fill();
  g.beginPath(); g.arc(c, c, r + EDGE * deviceScale, 0, Math.PI * 2); g.fillStyle = tone.edge; g.fill();
  g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fillStyle = tone.fill; g.fill();
  drawStateGlyph(g, icon, c, c, px * GLYPH_SHARE, tone.glyph, GLYPH_STROKE * deviceScale);
  // shortcut: one cache for the page, emptied at 600 sprites (pictograms x colours x sizes a zoom passes through).
  if (sprites.size >= 600) sprites.clear();
  sprites.set(key, canvas);
  return canvas;
}

/** The count's type: 12 px at full size, heavy, light on a dark halo. Never italic. */
const countFont = (px: number) => `800 ${px}px 'Inter', system-ui, -apple-system, sans-serif`;

/**
 * One badge of `size` screen pixels centred on (cx, cy), the current units
 * being screen pixels; `scale` is the token's furniture scale (1 at full size).
 */
export function drawStateBadge(ctx: CanvasRenderingContext2D, badge: StateBadge, cx: number, cy: number, size: number, scale: number): void {
  const deviceScale = Math.abs(ctx.getTransform().a) || 1;
  const sprite = badgeSprite(badge.icon, badge.ring, size, deviceScale);
  const outer = size / 2 + OUTSET;
  if (sprite) ctx.drawImage(sprite, cx - outer, cy - outer, outer * 2, outer * 2);
  if (badge.count < 2) return;
  const fontPx = 12 * scale;
  ctx.save();
  ctx.font = countFont(fontPx);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const label = String(badge.count);
  const cap = ctx.measureText(label).actualBoundingBoxAscent || fontPx * 0.72;
  const x = cx + size * 0.36;
  const y = cy + size * 0.4 + cap / 2;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.5 * scale;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
  ctx.strokeText(label, x, y);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, x, y);
  ctx.restore();
}

/** A badge's size in screen pixels: 40 % of the token's width, at least 20 (18 at the smallest zoom steps) and at most 40, so a Large token's badges stay a badge. */
export const BADGE_SHARE = 0.4;
export const BADGE_MAX = 40;

/**
 * Where a token's badges stand, in screen pixels from its centre: each centred on the token's rim, so half of it hangs over
 * the edge (Robin 18.12., round 2): harmful lower left, beneficial lower right, neutral upper right. A round token puts them
 * on its 45 degree points, a full-art one on the corners of its box. `box` is the token's width on screen, `radius` its disc's.
 */
export function badgeLayout(box: number, radius: number, scale: number, square = false): { size: number; at: Record<StateKind, { x: number; y: number }> } {
  const size = Math.max(20 * scale, Math.min(BADGE_MAX, box * BADGE_SHARE));
  const d = square ? box / 2 : radius * Math.SQRT1_2;
  return { size, at: { harmful: { x: -d, y: d }, beneficial: { x: d, y: d }, neutral: { x: d, y: -d } } };
}

/**
 * How far a token's badges hang past its top and bottom edge, in screen pixels (their dark ring included): the HP bar and the name
 * plate stand clear of them. Neutral sits above, harmful and beneficial below. A count rides inside the badge's own ring.
 */
export function badgeReach(box: number, radius: number, scale: number, badges: ReadonlyArray<Omit<StateBadge, 'ring'>>, square = false): { above: number; below: number } {
  const { size, at } = badgeLayout(box, radius, scale, square);
  const past = (y: number, out: number) => Math.max(0, Math.abs(y) + out - (square ? box / 2 : radius));
  let above = 0;
  let below = 0;
  for (const { kind, count } of badges) {
    // A count rides at the badge's lower right (drawStateBadge): its figure and halo reach a little further down.
    const down = count > 1 ? Math.max(size / 2 + OUTSET, size * 0.4 + 5 * scale + 2) : size / 2 + OUTSET;
    if (kind === 'neutral') above = Math.max(above, past(at.neutral.y, size / 2 + OUTSET));
    else below = Math.max(below, past(at[kind].y, down));
  }
  return { above, below };
}

/** The marks the GM's screen and the tracker add to a token: not rings, small discs at the token's upper left. */
export type TokenMark = 'hidden' | 'spirit' | 'obscured' | 'pointer';
const MARK_GLYPH: Record<Exclude<TokenMark, 'obscured'>, StateIcon> = { hidden: 'eyeoff', spirit: 'ghost', pointer: 'pointer' };
/** A mark's disc and its glyph, from the palette: the spirit one takes the table's spirit accent. */
const markTone = (mark: TokenMark, spirit: string): { fill: string; ink: string } => {
  const light = mapRgb('ink', '236 235 232');
  return mark === 'spirit' ? { fill: spirit, ink: light }
    : mark === 'pointer' ? { fill: light, ink: mapRgb('bg-base', '9 9 8') }
    : { fill: mapRgb('bg-surface-light', '32 32 30'), ink: light };
};

/** A mark's size: 30 % of the token's width, between 14 and 26 px at full size, smaller with the furniture scale (as the badges) on a zoomed-out map. */
export const markSize = (box: number, scale = 1): number => Math.max(14 * scale, Math.min(26, box * 0.3));

/** How far the marks hang past the token's top edge, in screen pixels: the HP bar stands clear of them. */
export const markReach = (box: number, radius: number, scale = 1, square = false): number =>
  Math.max(0, (square ? box / 2 : radius * Math.SQRT1_2) + markSize(box, scale) / 2 + OUTSET - (square ? box / 2 : radius));

/**
 * The marks of one token, the first centred on its rim at the upper left (half over the edge, as the badges),
 * any more one step further out to the left. Drawn like a badge: a light edge and a ring in the map's dark.
 */
export function drawTokenMarks(
  ctx: CanvasRenderingContext2D, marks: readonly TokenMark[], box: number, radius: number, scale: number, spirit: string, square = false,
): void {
  const size = markSize(box, scale);
  const d = square ? box / 2 : radius * Math.SQRT1_2;
  marks.forEach((mark, i) => {
    const cx = -d - i * (size + OUTSET * 2 + 1);
    const cy = -d;
    const tone = markTone(mark, spirit);
    const r = size / 2;
    for (const [grow, fill] of [[OUTSET, MAP_BACKGROUND], [EDGE, 'rgba(236, 235, 232, 0.85)'], [0, tone.fill]] as const) {
      ctx.beginPath(); ctx.arc(cx, cy, r + grow, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
    }
    if (mark === 'obscured') {
      ctx.font = `800 ${size * 0.72}px 'Inter', system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = tone.ink;
      ctx.fillText('?', cx, cy + size * 0.04);
    } else {
      drawStateGlyph(ctx, MARK_GLYPH[mark], cx, cy, size * GLYPH_SHARE, tone.ink);
    }
  });
}
