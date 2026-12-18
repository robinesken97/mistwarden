// Added for Mistwarden on 2026-12-13.
// ============================================
// The state badges on a token (approved token mock, 13.12.): a disc per kind
// in the kind's colour with a light edge and a ring in the map's dark
// background colour, its pictogram in white, and from two states up the
// count small at its lower right. Drawn in screen pixels. Each badge is drawn
// once into a small canvas per pictogram, kind and size (a sprite) and kept,
// so a map of fifty tokens draws pictures, not paths, every frame.
// ============================================

import { STATE_ICON_GLYPHS, type StateIcon, type StateIconGlyph } from './stateIconData';
import type { StateBadge, StateKind } from '@/utils/tokenStates';

/** Each kind's fill and edge: harmful red, beneficial green, neutral blue. */
export const STATE_TONES: Readonly<Record<StateKind, { fill: string; edge: string }>> = {
  harmful: { fill: 'rgb(200, 70, 60)', edge: 'rgb(224, 152, 148)' },
  beneficial: { fill: 'rgb(34, 139, 68)', edge: 'rgb(50, 203, 100)' },
  neutral: { fill: 'rgb(37, 99, 190)', edge: 'rgb(129, 170, 230)' },
};
/** The map's dark background, ringed round a badge so it stands off a token and its neighbours. */
export const MAP_BACKGROUND = '#14161b';
/** The badge's light edge and the dark ring outside it, in screen pixels. */
const EDGE = 1.5;
const RING = 2;
/** The pictogram's share of the badge, and its stroke whatever its size. */
const GLYPH_SHARE = 0.78;
const GLYPH_STROKE = 1.75;

const paths = new Map<StateIcon, Array<{ path: Path2D; fill?: true; dash?: number[] }>>();
function glyphParts(icon: StateIcon) {
  let parts = paths.get(icon);
  if (!parts) {
    const glyph: StateIconGlyph = STATE_ICON_GLYPHS[icon];
    parts = glyph.parts.map((p) => ({ path: new Path2D(p.d), fill: p.fill, dash: p.dash }));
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
    if (part.fill) { ctx.fill(part.path); continue; }
    ctx.setLineDash(part.dash ?? []);
    ctx.stroke(part.path);
  }
  ctx.restore();
}

/** The sprites made so far, by pictogram, kind and size in device pixels. */
const sprites = new Map<string, HTMLCanvasElement>();
/** How far a badge's sprite reaches past its disc. */
const OUTSET = EDGE + RING;

function badgeSprite(icon: StateIcon, kind: StateKind, size: number, deviceScale: number): HTMLCanvasElement | null {
  const px = Math.max(1, Math.round(size * deviceScale));
  const key = `${icon}|${kind}|${px}`;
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
  const tone = STATE_TONES[kind];
  g.beginPath(); g.arc(c, c, r + OUTSET * deviceScale, 0, Math.PI * 2); g.fillStyle = MAP_BACKGROUND; g.fill();
  g.beginPath(); g.arc(c, c, r + EDGE * deviceScale, 0, Math.PI * 2); g.fillStyle = tone.edge; g.fill();
  g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fillStyle = tone.fill; g.fill();
  drawStateGlyph(g, icon, c, c, px * GLYPH_SHARE, '#ffffff', GLYPH_STROKE * deviceScale);
  // shortcut: one cache for the page, emptied at 600 sprites (pictograms x kinds x sizes a zoom passes through).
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
  const sprite = badgeSprite(badge.icon, badge.kind, size, deviceScale);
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

/**
 * Where a token's badges stand, in screen pixels from its centre, as the
 * mock places them: harmful lower left and beneficial lower right on one
 * line, neutral upper right above beneficial, each inside the token's box.
 * `box` is the token's width on screen, `radius` its disc's.
 */
export function badgeLayout(box: number, radius: number, scale: number): { size: number; at: Record<StateKind, { x: number; y: number }> } {
  const size = Math.max(18 * scale, Math.min(32, box * 0.26));
  const lift = size / 2 + 3 * scale;
  const out = Math.min(radius * 0.9 + 4 * scale, box / 2 - lift);
  return { size, at: { harmful: { x: -out, y: lift }, beneficial: { x: out, y: lift }, neutral: { x: out, y: -lift } } };
}

/**
 * How far a token's badges reach past its edge, in screen pixels (0 when they stay inside): the rings round the token start
 * beyond it so none is drawn over by a badge. Reads the layout above and drawCompact's dot, and changes neither.
 * `square` measures a full-art token's box edge instead of its disc's.
 */
export function badgeOverhang(box: number, radius: number, scale: number, badges: readonly StateBadge[], compact: boolean, square = false): number {
  if (badges.length === 0) return 0;
  const reach = (x: number, y: number, r: number) => (square ? Math.max(Math.abs(x), Math.abs(y)) : Math.hypot(x, y)) + r - radius;
  if (compact) {
    // drawCompact: a dot of 7 (plus its 2 px edge) at (radius - 2, radius - 2), all times scale.
    const at = radius - 2 * scale;
    return Math.max(0, reach(at, at, 9 * scale));
  }
  const { size, at } = badgeLayout(box, radius, scale);
  let over = 0;
  for (const badge of badges) {
    const { x, y } = at[badge.kind];
    over = Math.max(over, reach(x, y, size / 2 + OUTSET));
    // A count rides at the badge's lower right (drawStateBadge): its figure and halo.
    if (badge.count > 1) over = Math.max(over, reach(x + size * 0.36, y + size * 0.4, 5 * scale + 2));
  }
  return over;
}
