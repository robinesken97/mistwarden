// Added for Mistwarden on 2026-12-14.
// ============================================
// drawMapTip: a small tooltip label on the map canvas (night briefs B17;
// mock base.css `.mp .ml`, round 3 "map labels are small tooltips"): the
// raised card surface, a 1 px border that says the state (grey, accent, green
// for in reach or seen, red for blocked or out of reach; no side bar), radius
// 8, a soft drop under it, the words in the ink. 11/14 with 2/8 padding on a
// small map, 13/16 with 4/10 from 13 px up, as the mock does from 820 px.
// For area names, path costs and line of sight (p04, p08, p09, p10); the
// older dark plates (namePlates.ts) stay for token names, the ruler and pings.
//
// Canvas, so the colours are read from the theme's channels (themeRgb), the
// default theme's values being the fallback (a canvas cannot read a CSS class).
// ============================================

import { themeRgb } from './themeRgb';

export type MapTipTone = 'neutral' | 'accent' | 'ok' | 'danger';

/** The theme's raised surface (--rgb-bg-surface-light, read live), nearly opaque. */
const tipFill = (): string => themeRgb('bg-surface-light', '32 32 30', 0.96);
// A drop without shadowBlur, which costs a slow iPad on every frame an area moves.
const TIP_DROP = 'rgba(0, 0, 0, 0.3)';
// The words, the check and the neutral border are the theme's ink, and the tones' borders its readable inks (-ink), so plate, words and edge
// always come from one scheme (a light theme once drew pale words on its pale plate).
const tipInk = (): string => themeRgb('ink', '236 235 232');
/** The border per state: ink at 20 %, the accent, success, danger (the theme's readable inks). */
const tipEdge = (tone: MapTipTone): string => {
  switch (tone) {
    case 'accent': return themeRgb('brand-ink', '186 175 230');
    case 'ok': return themeRgb('success-ink', '50 203 100');
    case 'danger': return themeRgb('danger-ink', '224 152 148');
    default: return themeRgb('ink', '236 235 232', 0.2);
  }
};

export const mapTipFont = (px: number): string => `400 ${px}px 'Inter', system-ui, -apple-system, sans-serif`;

/** The tip's box for `textSize` (in the current units; `unit` is one screen pixel in them): line height and padding by its size on screen. */
export function mapTipBox(textSize: number, unit: number): { height: number; padX: number } {
  const large = textSize / unit >= 13;
  return { height: (large ? 24 : 18) * unit, padX: (large ? 10 : 8) * unit };
}

export interface MapTipOptions {
  tone?: MapTipTone;
  /** 'left': `x` is the tip's left edge; otherwise its centre. */
  align?: 'center' | 'left';
  /** A colour for the border in place of the tone's: a spell area's own (p04, mock aura-zone 1). */
  edge?: string;
  /** A check or a cross before the words, 11 px, on their cap band (p08 line of sight, mock move-tele 9). */
  icon?: 'check' | 'cross';
  /** A dot in this colour before the words: the aim's plate, in its spell's colour (robin-vorschlag.png). */
  dot?: string;
}

/** The icon's box and its gap to the words, in screen pixels. */
const ICON_PX = 11;
const ICON_GAP_PX = 4;
const DOT_PX = 6;
const DOT_GAP_PX = 5;

/**
 * `text` in a tip centred on `cy`, in `textSize` of the current units, `unit`
 * being one screen pixel in them. Returns the tip's width.
 */
export function drawMapTip(ctx: CanvasRenderingContext2D, text: string, x: number, cy: number, textSize: number, unit: number, options: MapTipOptions = {}): number {
  ctx.save();
  ctx.font = mapTipFont(textSize);
  const { height: h, padX } = mapTipBox(textSize, unit);
  const iconW = options.icon ? (ICON_PX + ICON_GAP_PX) * unit : options.dot ? (DOT_PX + DOT_GAP_PX) * unit : 0;
  const w = ctx.measureText(text).width + iconW + padX * 2;
  const left = options.align === 'left' ? x : x - w / 2;
  const top = cy - h / 2;
  const box = (dy: number) => {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(left, top + dy, w, h, 8 * unit);
    else ctx.rect(left, top + dy, w, h);
  };
  box(3 * unit);
  ctx.fillStyle = TIP_DROP;
  ctx.fill();
  box(0);
  ctx.fillStyle = tipFill();
  ctx.fill();
  ctx.strokeStyle = options.edge ?? tipEdge(options.tone ?? 'neutral');
  ctx.lineWidth = unit;
  ctx.stroke();
  ctx.textAlign = 'left';
  // Centred on the capitals, not on 'middle', which sits Inter a pixel or two low.
  ctx.textBaseline = 'alphabetic';
  const cap = ctx.measureText('H').actualBoundingBoxAscent || textSize * 0.7;
  ctx.fillStyle = tipInk();
  ctx.fillText(text, left + padX + iconW, cy + cap / 2);
  if (options.dot && !options.icon) {
    ctx.beginPath();
    ctx.arc(left + padX + (DOT_PX / 2) * unit, cy, (DOT_PX / 2) * unit, 0, Math.PI * 2);
    ctx.fillStyle = options.dot;
    ctx.fill();
  }
  if (options.icon) {
    // Lucide's check and x in their 24 box, drawn into the 11 px box centred on the capitals.
    const s = (ICON_PX * unit) / 24;
    const ox = left + padX;
    const oy = cy - 12 * s;
    ctx.strokeStyle = tipInk();
    ctx.lineWidth = 2.5 * s;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (options.icon === 'check') {
      ctx.moveTo(ox + 20 * s, oy + 6 * s); ctx.lineTo(ox + 9 * s, oy + 17 * s); ctx.lineTo(ox + 4 * s, oy + 12 * s);
    } else {
      ctx.moveTo(ox + 18 * s, oy + 6 * s); ctx.lineTo(ox + 6 * s, oy + 18 * s);
      ctx.moveTo(ox + 6 * s, oy + 6 * s); ctx.lineTo(ox + 18 * s, oy + 18 * s);
    }
    ctx.stroke();
  }
  ctx.restore();
  return w;
}
