// Modified for Mistwarden on 2026-12-25: the other presets and the custom colours come from utils/themeLadder.ts.
// Modified for Mistwarden on 2026-12-20: four preset themes instead of seventeen; RETIRED_THEMES reads a retired id as its successor. applyThemeColors makes the light discs' symbol filter.
// Modified for Mistwarden on 2026-12-04: the Cozy Default theme is shown as Warm Earth; its id stays.
/**
 * Mistwarden Theme Definitions
 *
 * Modified for Mistwarden on 2026-11-24: added the Mistwarden theme and font
 * and made them the first entries, which are the defaults.
 *
 * Each theme defines RGB channel triplets (e.g. "74 93 78") for every CSS
 * variable consumed by Tailwind, set on the page as --rgb-x. The @theme block in
 * index.css gives Tailwind each one as --color-x: rgb(var(--rgb-x)).
 *
 * Readability contract: every theme meets WCAG AA contrast (≥4.5:1) between
 * text colors and the backgrounds they are rendered on. This is enforced, not
 * assumed — see utils/__tests__/themes.contrast.test.ts, which fails the build
 * on any violation.
 *
 * Colors that exist to be *fills* (accent, spirit, danger, and the state hues)
 * get a derived `-ink` variant for use as text; see deriveReadableTokens.
 * Authored values that already pass are never modified.
 */

import { TOKEN_HUES, TOKEN_RING_HUES } from './utils/tokenColours';
import { AA_LARGE, AA_TEXT, contrastRatioChannels, ensureReadableChannels, ensureReadableOnAll, parseRgb, relativeLuminance } from './utils/color';
import { custom, DAMAGE_HUES, DARK_DISC, ladder, over, RING_HUES, STATE_HUES, type CustomPicks } from './utils/themeLadder';

export { DAMAGE_HUES, RING_HUES, STATE_HUES, type CustomPicks };

export interface ThemeColors {
  brand: string;
  brandDark: string;
  accent: string;
  accentHover: string;
  accentText: string;
  bgBase: string;
  bgSurface: string;
  bgSurfaceLight: string;
  bgSurfaceDark: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  paper: string;
  danger: string;
  spirit: string;
  /** Derived tokens a theme writes itself, over what deriveReadableTokens would work out (the sketches' values in the default). */
  authored?: Record<string, string>;
  /**
   * The surfaces the coloured inks are worked out on, when a theme wants the
   * inks of other surfaces than its own (the default theme keeps the coloured
   * words it had on its first, lighter ground). Unset: the theme's own.
   */
  inkBasis?: { bgBase: string; bgSurface: string; bgSurfaceLight: string; paper: string };
  /** Custom colours only: the picks that were moved so that they read (Admin's and the profile's Readability). */
  adjusted?: ('background' | 'accent' | 'text')[];
}

export interface ThemeDefinition {
  id: string;
  name: string;
  description: string;
  colors: ThemeColors;
  category: 'warm' | 'cool' | 'dark' | 'neutral' | 'vibrant';
}

export interface FontOption {
  id: string;
  name: string;
  heading: string;
  body: string;
  mono: string;
  /**
   * Small uppercase headings: a menu's section labels, a roster's groups.
   * The heading font when left out; the text font for a display face that
   * reads badly small and in capitals (blackletter, Cinzel's all-caps).
   */
  label?: string;
}

// ────────────────────────────────────────────────────
// Preset Themes
// ────────────────────────────────────────────────────

export const PRESET_THEMES: ThemeDefinition[] = [
  // ── MISTWARDEN (default: the first entry is the fallback and first paint) ──
  {
    id: 'mistwarden',
    name: 'Mistwarden',
    description: 'Lantern light and lilac mist over a night-dark table.',
    category: 'dark',
    colors: {
      brand: '186 175 230',
      brandDark: '208 201 238',
      accent: '186 175 230',
      accentHover: '201 193 236',
      // One night blue on every lilac fill, the sketches' --onbrand (9:1).
      accentText: '22 18 40',
      // Calm neutral warm greys (style B): page, card, one fill, and a darker well.
      bgBase: '9 9 8',
      bgSurface: '19 19 18',
      bgSurfaceLight: '32 32 30',
      bgSurfaceDark: '5 5 4',
      ink: '236 235 232',
      inkSecondary: '194 192 182',
      inkMuted: '177 175 167',
      // Panels drawn on paper are cards: the surface, not the fill.
      paper: '19 19 18',
      danger: '200 70 60',
      spirit: '160 130 230',
      // The coloured words keep the look they had on the old, lighter ground (20 / 30 / 30).
      inkBasis: { bgBase: '20 20 19', bgSurface: '30 30 29', bgSurfaceLight: '40 40 38', paper: '30 30 29' },
      // Lilac words are the fill's own lilac, not lifted for the tints; the label on a brand fill is the accent's.
      authored: { '--rgb-brand-ink': '186 175 230', '--rgb-accent-ink': '186 175 230', '--rgb-brand-text': '22 18 40' },
    },
  },

  // ── WARM ──
  {
    id: 'cozy-default',
    name: 'Warm Earth',
    description: 'The original warm, earthy palette.',
    category: 'warm',
    // Moss green for the buttons.
    colors: ladder({ scheme: 'light', neutral: { h: 88, C: 0.03, cardK: 1, shift: -0.025 }, accent: { h: 136, C: 0.085, L: 0.34 } }),
  },

  // ── DARK ──
  {
    id: 'midnight-court',
    name: 'Midnight Court',
    description: 'Royal dark blue with gold accents for noble intrigue.',
    category: 'dark',
    colors: ladder({ scheme: 'dark', neutral: { h: 270, C: 0.036 }, accent: { h: 92, C: 0.095 }, lift: 0.035 }),
  },

  // ── NEUTRAL ──
  {
    id: 'slate-modern',
    name: 'Slate Modern',
    description: 'Clean modern greys with blue-grey accent.',
    category: 'neutral',
    colors: ladder({ scheme: 'light', neutral: { h: 255, C: 0.012 }, accent: { h: 252, C: 0.09 } }),
  },
];

// ────────────────────────────────────────────────────
// Font Options (open-source, served by this instance:
// src/assets/fonts/fonts.css declares every family named first below)
// ────────────────────────────────────────────────────

export const FONT_OPTIONS: FontOption[] = [
  {
    // Installed serifs for headings and the device's own sans for text, so
    // nothing is downloaded.
    id: 'mistwarden',
    name: 'Mistwarden (Iowan Old Style + system)',
    heading: "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
    body: "system-ui, -apple-system, 'Segoe UI', sans-serif",
    mono: "'JetBrains Mono', monospace",
  },
  {
    id: 'default',
    name: 'Default (Quicksand + Inter)',
    heading: "'Quicksand', 'Comfortaa', sans-serif",
    body: "'Inter', 'Open Sans', sans-serif",
    mono: "'JetBrains Mono', monospace",
  },
  {
    id: 'medieval',
    name: 'Medieval (MedievalSharp + Merriweather)',
    heading: "'MedievalSharp', cursive",
    body: "'Merriweather', serif",
    mono: "'JetBrains Mono', monospace",
  },
  {
    id: 'elegant',
    name: 'Elegant (Playfair Display + Lora)',
    heading: "'Playfair Display', serif",
    body: "'Lora', serif",
    mono: "'JetBrains Mono', monospace",
  },
  {
    id: 'modern',
    name: 'Modern (Poppins + Nunito)',
    heading: "'Poppins', sans-serif",
    body: "'Nunito', sans-serif",
    mono: "'Fira Code', monospace",
  },
  {
    id: 'handwritten',
    name: 'Handwritten (Caveat + Patrick Hand)',
    heading: "'Caveat', cursive",
    body: "'Patrick Hand', cursive",
    mono: "'JetBrains Mono', monospace",
  },
  {
    id: 'clean',
    name: 'Clean (Raleway + Source Sans 3)',
    heading: "'Raleway', sans-serif",
    body: "'Source Sans 3', sans-serif",
    mono: "'Source Code Pro', monospace",
  },
  {
    id: 'scholarly',
    name: 'Scholarly (Cinzel + EB Garamond)',
    heading: "'Cinzel', serif",
    body: "'EB Garamond', serif",
    mono: "'JetBrains Mono', monospace",
    label: "'EB Garamond', serif",
  },
  {
    id: 'gothic',
    name: 'Gothic (UnifrakturMaguntia + Crimson Text)',
    heading: "'UnifrakturMaguntia', cursive",
    body: "'Crimson Text', serif",
    mono: "'JetBrains Mono', monospace",
    label: "'Crimson Text', serif",
  },
];

// ────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────

/**
 * The preset themes Mistwarden no longer offers (2026-12-20: four instead of
 * seventeen), each with the one that takes its place: a light theme becomes a
 * light one and a dark theme a dark one.
 *
 * The one table for what the database migration does not reach: the browser's
 * cached theme (ThemeContext, `cozyvtt_user_theme`), an older server's answer,
 * a tab opened before the update, and the theme pickers. The server keeps the
 * same table (backend/src/validators/appearance.ts) and the migration
 * 20261220120000_retired_themes wrote it into the stored settings; keepInStep.test.ts
 * and the migration's test hold all three to it.
 */
export const RETIRED_THEMES: Readonly<Record<string, string>> = {
  'autumn-hearth': 'cozy-default',
  'desert-sand': 'cozy-default',
  'rose-garden': 'cozy-default',
  'dragonfire': 'cozy-default',
  'parchment-classic': 'cozy-default',
  'ocean-depths': 'slate-modern',
  'northern-frost': 'slate-modern',
  'enchanted-forest': 'slate-modern',
  'twilight-vale': 'slate-modern',
  'arcane-storm': 'slate-modern',
  'obsidian-night': 'mistwarden',
  'shadow-realm': 'mistwarden',
  'deep-dungeon': 'midnight-court',
};

/** A stored theme id as the app knows it now: a retired one is its successor, anything else (a current id, `custom`, an unknown id) stays as it is. */
export function currentThemeId(id: string): string {
  return Object.prototype.hasOwnProperty.call(RETIRED_THEMES, id) ? RETIRED_THEMES[id] : id;
}

/** The preset theme an id names, a retired id naming its successor; undefined for `custom` and an unknown id (the caller falls back to PRESET_THEMES[0]). */
export function getThemeById(id: string): ThemeDefinition | undefined {
  const current = currentThemeId(id);
  return PRESET_THEMES.find(t => t.id === current);
}

export function getFontById(id: string): FontOption | undefined {
  return FONT_OPTIONS.find(f => f.id === id);
}

export function hexToRgbChannels(hex: string): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `${r} ${g} ${b}`;
}

/** A coin's metal (ui/Price), the same in every theme: the colours of the sheet's purse (Robin 15.12.: every coin looks like those). */
export const COIN_HUES = {
  gp: '224 180 105',
  sp: '201 201 209',
  cp: '201 138 90',
  ep: '159 195 216',
  pp: '227 225 234',
} as const;

/**
 * Tokens computed from a theme rather than authored in it.
 *
 * Two kinds live here:
 *   - `-ink` variants: readable text versions of colors that exist to be
 *     *fills* (accent, spirit, danger, and the state hues). The fill keeps its
 *     designed color; only text uses the ink.
 *   - a clamped `inkMuted`: authored values that already pass are returned
 *     unchanged, so this only moves the themes whose muted text is genuinely
 *     too faint.
 */
export function deriveReadableTokens(colors: ThemeColors): Record<string, string> {
  const basis = colors.inkBasis ?? colors;
  const onPage = [basis.bgBase, basis.bgSurface];
  const onPaper = [basis.paper];
  const everywhere = [...onPage, ...onPaper];
  // Coloured text also sits on its own colour's tint (a chip or panel at 10
  // to 15%: the alert and badge classes, deepened to 25 or 30% on hover), and
  // plain text on a wash of the ink (an inset panel or a hovered row at 5 to
  // 10%). The other themes write every shade themselves (utils/themeLadder.ts).
  const andItsTint = (fill: string) => [
    ...everywhere,
    ...everywhere.map((bg) => over(fill, bg, 0.15)),
    ...everywhere.map((bg) => over(fill, bg, 0.3)),
  ];
  const andInkWash = [...everywhere, over(colors.ink, basis.paper, 0.1), over(colors.ink, basis.bgSurface, 0.1)];
  const brandText = ensureReadableChannels('255 255 255', colors.brand);
  const brandInk = ensureReadableOnAll(colors.brand, andItsTint(colors.brand));

  return {
    '--rgb-ink-secondary': ensureReadableOnAll(colors.inkSecondary, andInkWash),
    '--rgb-ink-muted': ensureReadableOnAll(colors.inkMuted, andInkWash),
    // Label on an accent-filled button. Authored values that already contrast
    // are kept; the rest are nudged until the label is legible.
    '--rgb-accent-text': ensureReadableChannels(colors.accentText, colors.accent),
    // Label on a brand-filled button or tick: white where it reads, a shade
    // nudged from white where the brand is too light for it.
    '--rgb-brand-text': brandText,
    // The brand button's hover: the fill moved away from its label, darker
    // under a light label and lighter under a dark one, so it reads as well.
    '--rgb-brand-hover': over(relativeLuminance(parseRgb(brandText)) > 0.5 ? '0 0 0' : '255 255 255', colors.brand, 0.12),
    // The danger button's fill: the theme's danger colour, darkened until a
    // white label reads on it.
    '--rgb-danger-fill': ensureReadableChannels(colors.danger, '255 255 255'),
    // brand is a fill in ~290 places (buttons, borders) AND text in ~470.
    // The fill keeps the authored color; text uses this readable shade of it.
    '--rgb-brand-ink': brandInk,
    // A symbol or figure on a brand-ink fill: a night blue, white where that fill is too dark for it.
    '--rgb-on-brand': contrastRatioChannels('22 18 40', brandInk) >= AA_TEXT ? '22 18 40' : ensureReadableChannels('255 255 255', brandInk),
    '--rgb-accent-ink': ensureReadableOnAll(colors.accent, andItsTint(colors.accent)),
    '--rgb-spirit-ink': ensureReadableOnAll(colors.spirit, andItsTint(colors.spirit)),
    '--rgb-danger-ink': ensureReadableOnAll(colors.danger, andItsTint(colors.danger)),
    '--rgb-success': STATE_HUES.success,
    '--rgb-success-ink': ensureReadableOnAll(STATE_HUES.success, andItsTint(STATE_HUES.success)),
    '--rgb-warning': STATE_HUES.warning,
    '--rgb-warning-ink': ensureReadableOnAll(STATE_HUES.warning, andItsTint(STATE_HUES.warning)),
    '--rgb-info': STATE_HUES.info,
    '--rgb-info-ink': ensureReadableOnAll(STATE_HUES.info, andItsTint(STATE_HUES.info)),
    '--rgb-damage-ink': ensureReadableOnAll(STATE_HUES.damage, andItsTint(STATE_HUES.damage)),
    '--rgb-check-ink': ensureReadableOnAll(STATE_HUES.check, andItsTint(STATE_HUES.check)),
    // The map's token colours (utils/tokenColours.ts), fixed in every theme,
    // each with a readable shade for text in the panels.
    ...Object.fromEntries((['player', 'hostile', 'friendly', 'neutral', 'object'] as const).flatMap((kind) => [
      [`--rgb-token-${kind}`, TOKEN_HUES[kind]],
      [`--rgb-token-${kind}-ink`, ensureReadableOnAll(TOKEN_HUES[kind], andItsTint(TOKEN_HUES[kind]))],
    ])),
    // A symbol, not text: 3:1 on the surfaces and the fill it sits on (a select, a chip).
    ...Object.fromEntries(Object.entries(DAMAGE_HUES).map(([type, hue]) => [`--rgb-dt-${type}`, ensureReadableOnAll(hue, [...everywhere, basis.bgSurfaceLight], AA_LARGE)])),
    ...Object.fromEntries(Object.entries(RING_HUES).map(([name, hue]) => [`--rgb-${name}`, ensureReadableOnAll(hue, [...everywhere, basis.bgSurfaceLight], AA_LARGE)])),
    ...Object.fromEntries(Object.entries(COIN_HUES).map(([coin, hue]) => [`--rgb-coin-${coin}`, hue])),
    // The ring round a creature in a row or the log; a light theme writes its own (the map's tokens keep TOKEN_RING_HUES).
    ...Object.fromEntries((['player', 'hostile', 'friendly', 'neutral', 'object'] as const).map((kind) => [`--rgb-ring-token-${kind}`, TOKEN_RING_HUES[kind]])),
    '--rgb-ring-token-neutral-edge': TOKEN_RING_HUES.neutral,
    '--rgb-ring-concentration': colors.brand,
    '--rgb-die': colors.ink,
    // The hovered or chosen fill, one step above the fill.
    '--rgb-fill-on': over(colors.ink, colors.bgSurfaceLight, 0.05),
    '--rgb-disc-centre': DARK_DISC.centre,
    '--rgb-disc-edge': DARK_DISC.edge,
    '--rgb-disc-glyph': DARK_DISC.glyph,
    ...colors.authored,
  };
}

/** Sent on the window once a theme's colours stand on the page. */
export const THEME_EVENT = 'mistwarden:theme';

export function applyThemeColors(colors: ThemeColors): void {
  const root = document.documentElement;
  root.style.setProperty('--rgb-brand', colors.brand);
  root.style.setProperty('--rgb-brand-dark', colors.brandDark);
  root.style.setProperty('--rgb-accent', colors.accent);
  root.style.setProperty('--rgb-accent-hover', colors.accentHover);
  root.style.setProperty('--rgb-accent-text', colors.accentText);
  root.style.setProperty('--rgb-bg-base', colors.bgBase);
  root.style.setProperty('--rgb-bg-surface', colors.bgSurface);
  root.style.setProperty('--rgb-bg-surface-light', colors.bgSurfaceLight);
  root.style.setProperty('--rgb-bg-surface-dark', colors.bgSurfaceDark);
  root.style.setProperty('--rgb-ink', colors.ink);
  root.style.setProperty('--rgb-ink-secondary', colors.inkSecondary);
  root.style.setProperty('--rgb-ink-muted', colors.inkMuted);
  root.style.setProperty('--rgb-paper', colors.paper);
  root.style.setProperty('--rgb-danger', colors.danger);
  root.style.setProperty('--rgb-spirit', colors.spirit);

  // Readable text variants + state colors, computed from the above.
  // Set last: --rgb-ink-muted is intentionally overwritten with its clamped
  // value when the authored one is too faint to read.
  for (const [name, value] of Object.entries(deriveReadableTokens(colors))) {
    root.style.setProperty(name, value);
  }

  // The browser draws its own controls (text boxes, checkboxes, a dropdown's
  // open list) for the scheme it is told; a dark paper is a dark theme,
  // custom ones included.
  // data-scheme carries it to the stylesheet's light-theme rules (index.css).
  const scheme = relativeLuminance(parseRgb(colors.paper)) < 0.18 ? 'dark' : 'light';
  root.style.colorScheme = scheme;
  root.dataset.scheme = scheme;
  // A canvas reads its colours as it draws: the map draws again (MapCanvas).
  window.dispatchEvent(new Event(THEME_EVENT));
  paintSymbolInk(colors.ink);
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * The filter that paints the white symbol files of the round symbol discs in
 * the theme's ink on a light theme (index.css, `.symbol-disc img`). Made and
 * coloured here, with the scheme it serves: a page that is light always has
 * it, whatever its HTML holds, and it always carries the ink of the theme on
 * screen. A filter `url()` that names nothing leaves the white symbol white,
 * which on a light disc cannot be seen.
 */
function paintSymbolInk(ink: string): void {
  let flood = document.querySelector('#ms-symbol-ink feFlood');
  if (!flood) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('style', 'position:absolute');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.setAttribute('id', 'ms-symbol-ink');
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    flood = document.createElementNS(SVG_NS, 'feFlood');
    const cut = document.createElementNS(SVG_NS, 'feComposite');
    cut.setAttribute('in2', 'SourceAlpha');
    cut.setAttribute('operator', 'in');
    filter.append(flood, cut);
    svg.append(filter);
    (document.body ?? document.documentElement).append(svg);
  }
  flood.setAttribute('flood-color', `rgb(${ink.split(' ').join(', ')})`);
}

/**
 * Every family is declared in the bundled font stylesheet, and the browser
 * downloads a family's files only once the page uses it, so switching fonts
 * is only a matter of the four variables.
 */
export function applyFont(font: FontOption): void {
  const root = document.documentElement;
  root.style.setProperty('--font-heading', font.heading);
  root.style.setProperty('--font-body', font.body);
  root.style.setProperty('--font-mono', font.mono);
  root.style.setProperty('--font-label', font.label ?? font.heading);
}

/** A theme from the user's picks as "R G B" channels (utils/themeLadder.ts `custom`). */
export const buildCustomThemeColors = (picks: CustomPicks): ThemeColors => custom(picks);
