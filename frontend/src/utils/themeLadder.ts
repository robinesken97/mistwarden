// Added for Mistwarden on 2026-12-25: the other themes and the custom colours in the default theme's new look.
/**
 * One OKLCH lightness ladder (nacht sketches, themes): a theme only chooses a
 * neutral hue and chroma, an accent hue and chroma and, on dark, a lift. Every
 * role is then nudged until it reads. The default theme is authored in
 * themes.ts and does not go through here.
 */

import { AA_LARGE, AA_TEXT, contrastRatioChannels, ensureReadableChannels, ensureReadableOnAll, parseRgb, readableTextOn, relativeLuminance } from './color';
import { TOKEN_HUES, TOKEN_RING_HUES } from './tokenColours';
import type { ThemeColors } from '../themes';

export const STATE_HUES = {
  success: '34 139 68',
  warning: '191 129 20',
  info: '37 99 190',
  // The dice log's damage and check rolls (rollKinds.ts).
  damage: '200 60 140',
  check: '30 150 160',
} as const;

/**
 * The damage types' symbol colours (ui/DamageTypeIcon), the spell-area colours
 * of the map (areaFx.ts). Bludgeoning, piercing and slashing have none: they
 * are drawn in ink-secondary. Each is nudged per theme until the symbol stands
 * out 3:1 from the surfaces (a radiant sun on a light paper turns amber).
 */
export const DAMAGE_HUES = {
  acid: '190 242 100',
  cold: '125 190 240',
  fire: '234 100 16',
  // Dark red (Robin 15.12.), lightened per theme as far as it must be to read.
  force: '190 40 45',
  lightning: '234 179 8',
  necrotic: '167 139 250',
  poison: '101 163 13',
  psychic: '236 72 153',
  radiant: '254 249 195',
  // Dark pink (Robin 15.12.), well under psychic's bright one.
  thunder: '160 40 100',
} as const;

/** The ring round a spell, effect or condition: what it does (Robin 22.12.). A symbol, so nudged per theme to 3:1 as DAMAGE_HUES. */
export const RING_HUES = {
  'ring-help': '46 187 92',
  'ring-harm': '229 57 53',
  'ring-plain': '177 175 167',
} as const;

/** The dark discs with a gradient of their own (optionIcons, the builder's steps) on a dark theme: centre, edge, symbol. */
export const DARK_DISC = { centre: '58 56 67', edge: '23 22 27', glyph: '242 240 247' } as const;

/** `top` laid over `under` at `alpha`, as `bg-danger/15` draws it. */
export function over(top: string, under: string, alpha: number): string {
  const t = parseRgb(top);
  return parseRgb(under).map((v, i) => Math.round(v + (t[i] - v) * alpha)).join(' ');
}

// ── OKLab ──────────────────────────────────────────────────────────────────

function linearRgb(L: number, a: number, b: number): number[] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** OKLCH as sRGB channels, the chroma lowered until the colour is in gamut. */
export function oklch(L: number, C: number, h: number): string {
  for (let c = C; ; c -= 0.002) {
    const k = Math.max(c, 0);
    const v = linearRgb(L, k * Math.cos((h * Math.PI) / 180), k * Math.sin((h * Math.PI) / 180));
    if (k === 0 || v.every((x) => x >= -0.0005 && x <= 1.0005)) {
      return v
        .map((x) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.max(x, 0) ** (1 / 2.4) - 0.055))
        .map((x) => Math.round(Math.min(255, Math.max(0, x))))
        .join(' ');
    }
  }
}

export function toLch(channels: string): { L: number; C: number; h: number } {
  const [r, g, b] = parseRgb(channels).map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, C: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}

// ── The ladder ─────────────────────────────────────────────────────────────

export type Scheme = 'light' | 'dark';

const STEPS = {
  dark: { well: 0.114, page: 0.14, card: 0.186, fill: 0.243, hover: 0.283, ink: 0.94, sec: 0.806, muted: 0.754, accent: 0.775, onAccent: 0.22 },
  light: { well: 0.962, page: 0.955, card: 0.99, fill: 0.885, hover: 0.845, ink: 0.23, sec: 0.31, muted: 0.37, accent: 0.42, onAccent: 0.99 },
} as const;

export interface LadderParams {
  scheme: Scheme;
  neutral: { h: number; C: number; cardK?: number; shift?: number };
  accent: { h: number; C: number; L?: number };
  lift?: number;
  /** The user's own text colour, nudged to 9:1. */
  ink?: string;
  /** The user's own primary button colour; only its lightness moves, and only when it cannot be told from the card. */
  button?: string;
}

/** Every colour of a theme from its hues (see the module note). */
export function ladder({ scheme, neutral, accent, lift = 0, ink: pickedInk, button: pickedButton }: LadderParams): ThemeColors {
  const l = STEPS[scheme];
  const light = scheme === 'light';
  const n = (L: number, k = 1) => oklch(L, neutral.C * k, neutral.h);
  const shift = lift + (neutral.shift ?? 0);

  const well = n(l.well + shift);
  const page = n(l.page + shift);
  const card = n(Math.min(1, l.card + shift), light ? neutral.cardK ?? 0.45 : 1);
  const fill = n(l.fill + shift);
  const hover = n(l.hover + shift);
  const surfaces = [page, card, fill, hover];
  const everywhere = [...surfaces, well];
  const ink = ensureReadableOnAll(pickedInk ?? n(l.ink, 0.6), everywhere, 9);
  const secondary = ensureReadableOnAll(n(l.sec + lift / 2), everywhere, 7.2);
  const muted = ensureReadableOnAll(n(l.muted + lift / 2), everywhere, 6.3);
  const rawAccent = oklch(accent.L ?? l.accent, accent.C, accent.h);
  const words = ensureReadableOnAll(rawAccent, [page, card, fill, over(rawAccent, light ? page : card, 0.31)], AA_TEXT);
  const onWords = ensureReadableOnAll(oklch(l.onAccent, Math.min(accent.C, light ? 0.01 : 0.03), accent.h), [words], AA_TEXT);

  // The primary button: the accent, or the user's own.
  let button = words;
  let onButton = onWords;
  if (pickedButton) {
    const a = toLch(pickedButton);
    button = pickedButton;
    for (let L = Math.min(0.99, Math.max(0.01, a.L)); contrastRatioChannels(button, card) < 1.25 && L > 0 && L < 1; L += light ? -0.01 : 0.01) button = oklch(L, a.C, a.h);
    onButton = readableTextOn(button);
  }

  // Coloured words also stand on their own colour's tint, and on the deeper one a filled pill hovers with (bg-x/30 on the page).
  // `pill` is null where no such pill exists (damage and check rolls, the concentration ring).
  const text = (hue: string, pill: string | null = hue) => ensureReadableOnAll(hue, [...surfaces, over(hue, card, 0.15), ...(pill === null ? [] : [over(pill, page, 0.3)])], AA_TEXT);
  const state = light
    ? { danger: '192 57 43', success: STATE_HUES.success, warning: oklch(0.45, 0.13, 50), info: STATE_HUES.info, damage: STATE_HUES.damage, check: STATE_HUES.check, spirit: '122 92 196' }
    : { danger: '218 134 128', success: '46 187 92', warning: '232 156 24', info: '108 157 226', damage: '218 128 180', check: '37 186 199', spirit: '186 164 237' };
  let danger = text(state.danger, light ? '192 57 43' : '200 70 60');
  let warning = text(state.warning, STATE_HUES.warning);
  const success = text(state.success, STATE_HUES.success);
  const info = text(state.info, STATE_HUES.info);
  const damage = text(state.damage, null);
  const check = text(state.check, null);
  const spirit = text(state.spirit, light ? '122 92 196' : '160 130 230');
  const token = Object.fromEntries((Object.keys(TOKEN_HUES) as (keyof typeof TOKEN_HUES)[]).map((k) => [k, text(light ? TOKEN_HUES[k] : TOKEN_RING_HUES[k], TOKEN_HUES[k])])) as Record<keyof typeof TOKEN_HUES, string>;

  // The washes of a critical and a natural-1 row (index.css draws them), and the words that stand on them.
  const critical = over(light ? '232 156 24' : warning, fill, light ? 0.2 : 0.14);
  for (let i = 0; i < 3; i++) {
    const fumble = light ? over('229 57 53', fill, 0.16) : over(danger, fill, 0.14);
    danger = ensureReadableOnAll(danger, [...surfaces, fumble, critical], AA_TEXT);
  }
  warning = ensureReadableOnAll(warning, [...surfaces, critical], AA_TEXT);

  const symbol = (hue: string) => ensureReadableOnAll(hue, [page, card, fill], AA_LARGE);
  // Acid and poison, radiant and lightning would meet after the nudge to paper: their own lightness there.
  const apart: Partial<Record<keyof typeof DAMAGE_HUES, string>> = light
    ? { acid: oklch(0.58, 0.15, 122), poison: oklch(0.4, 0.11, 155), radiant: oklch(0.6, 0.125, 95), lightning: oklch(0.45, 0.1, 58) }
    : {};
  const neutralRing = light ? oklch(0.84, 0.17, 92) : TOKEN_RING_HUES.neutral;
  const disc = light ? { centre: fill, edge: over(ink, fill, 0.12), glyph: ink } : DARK_DISC;

  return {
    brand: words,
    brandDark: over(ink, words, 0.15),
    accent: button,
    accentHover: over(relativeLuminance(parseRgb(onButton)) > 0.5 ? '0 0 0' : '255 255 255', button, 0.12),
    accentText: onButton,
    bgBase: page,
    bgSurface: card,
    bgSurfaceLight: fill,
    bgSurfaceDark: well,
    ink,
    inkSecondary: secondary,
    inkMuted: muted,
    paper: card,
    danger: light ? '192 57 43' : '200 70 60',
    spirit: light ? '122 92 196' : '160 130 230',
    authored: {
      '--rgb-ink-secondary': secondary,
      '--rgb-ink-muted': muted,
      '--rgb-accent-text': onButton,
      '--rgb-brand-text': onWords,
      '--rgb-brand-hover': over(relativeLuminance(parseRgb(onWords)) > 0.5 ? '0 0 0' : '255 255 255', words, 0.12),
      '--rgb-brand-ink': words,
      '--rgb-accent-ink': words,
      '--rgb-on-brand': onWords,
      '--rgb-danger-fill': ensureReadableChannels(light ? '192 57 43' : '200 70 60', '255 255 255'),
      '--rgb-danger-ink': danger,
      '--rgb-spirit-ink': spirit,
      '--rgb-success-ink': success,
      '--rgb-warning-ink': warning,
      '--rgb-info-ink': info,
      '--rgb-damage-ink': damage,
      '--rgb-check-ink': check,
      ...Object.fromEntries(Object.entries(token).map(([k, v]) => [`--rgb-token-${k}-ink`, v])),
      // The ring round a creature in a row or the log (the map's tokens stay dark in every theme).
      ...Object.fromEntries(Object.entries(token).map(([k, v]) => [`--rgb-ring-token-${k}`, light ? v : TOKEN_RING_HUES[k as keyof typeof TOKEN_HUES]])),
      '--rgb-ring-token-neutral': neutralRing,
      '--rgb-ring-token-neutral-edge': light ? symbol(oklch(0.62, 0.125, 85)) : neutralRing,
      '--rgb-ring-help': symbol(RING_HUES['ring-help']),
      '--rgb-ring-harm': symbol(RING_HUES['ring-harm']),
      '--rgb-ring-plain': symbol(light ? muted : RING_HUES['ring-plain']),
      '--rgb-ring-concentration': text(state.spirit, null),
      ...Object.fromEntries((Object.keys(DAMAGE_HUES) as (keyof typeof DAMAGE_HUES)[]).map((k) => [`--rgb-dt-${k}`, symbol(apart[k] ?? DAMAGE_HUES[k])])),
      '--rgb-die': light ? secondary : '214 212 204',
      '--rgb-fill-on': hover,
      '--rgb-disc-centre': disc.centre,
      '--rgb-disc-edge': disc.edge,
      '--rgb-disc-glyph': disc.glyph,
    },
  };
}

// ── Custom colours ─────────────────────────────────────────────────────────

/** The user's picks, as "R G B" channels; only the primary colour is needed. */
export interface CustomPicks {
  primary: string;
  accent?: string;
  background?: string;
  text?: string;
  /** Light or dark, asked for only while no background decides it. */
  scheme?: Scheme;
}

/**
 * A theme from the user's picks: the primary gives the accent's hue, the
 * background the page, the neutrals' hue and light or dark, the text the ink,
 * the accent the primary button. `adjusted` names the picks that were moved.
 */
export function custom({ primary, accent, background, text, scheme = 'light' }: CustomPicks): ThemeColors {
  const p = toLch(primary);
  const bg = background === undefined ? null : toLch(background);
  const mode: Scheme = bg ? (bg.L > 0.6 ? 'light' : 'dark') : scheme;
  const neutral = bg ? { h: bg.h, C: Math.min(bg.C, 0.04) } : { h: p.h, C: Math.min(p.C * 0.15, mode === 'dark' ? 0.016 : 0.014) };
  const [lo, hi] = mode === 'dark' ? [0.125, 0.2] : [0.93, 0.965];
  const lightness = bg ? Math.min(hi, Math.max(lo, bg.L)) : STEPS[mode].page;
  const colors = ladder({ scheme: mode, neutral, accent: { h: p.h, C: Math.min(p.C, 0.12) }, lift: lightness - STEPS[mode].page, ink: text, button: accent });
  const adjusted = [
    ...(bg && Math.abs(lightness - bg.L) > 0.005 ? ['background' as const] : []),
    ...(accent !== undefined && colors.accent !== accent ? ['accent' as const] : []),
    ...(text !== undefined && colors.ink !== text ? ['text' as const] : []),
  ];
  return { ...colors, adjusted };
}
