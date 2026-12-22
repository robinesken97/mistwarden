/**
 * Theme Contrast — the readability contract, enforced
 *
 * themes.ts promises WCAG AA (≥4.5:1) between text colors and the backgrounds
 * they render on. Before this test existed, all 16 preset themes broke that
 * promise somewhere — muted text sat at 3.3–4.4:1 in 13 of them, and accent
 * text bottomed out at 1.84:1 in Northern Frost.
 *
 * The pairs below are the ones the UI genuinely renders, with the class usage
 * counts that justify each entry. If a token stops being used as text, remove
 * its pair rather than lowering the bar.
 */

import { describe, it, expect } from 'vitest';
import { PRESET_THEMES, buildCustomThemeColors, deriveReadableTokens, type ThemeColors } from '@/themes';
import { contrastRatioChannels, AA_TEXT, AA_LARGE } from '../color';

/** Backgrounds text is rendered on, by the token that provides them. */
const BACKGROUNDS = ['bgBase', 'bgSurface', 'paper'] as const;
type BackgroundToken = (typeof BACKGROUNDS)[number];

interface TextToken {
  /** Where the value comes from: an authored theme color or a derived token */
  resolve: (colors: ThemeColors, derived: Record<string, string>) => string;
  label: string;
  /** Which backgrounds this text actually appears on */
  on: BackgroundToken[];
  threshold: number;
}

const TEXT_TOKENS: TextToken[] = [
  // text-charcoal / text-ink — 92 uses
  { label: 'ink', on: [...BACKGROUNDS], threshold: AA_TEXT, resolve: (c) => c.ink },
  // text-warm-gray / text-ink-secondary — 321 uses
  { label: 'ink-secondary', on: [...BACKGROUNDS], threshold: AA_TEXT, resolve: (c) => c.inkSecondary },
  // text-stone-gray / text-ink-muted — 597 uses (the most common text color in the app)
  { label: 'ink-muted (derived)', on: [...BACKGROUNDS], threshold: AA_TEXT,
    resolve: (_c, d) => d['--rgb-ink-muted'] },
  // text-brand-ink — 471 uses (brand is also a fill in ~290 places, which keeps
  // the authored color; only the text variant is derived)
  { label: 'brand-ink (derived)', on: [...BACKGROUNDS], threshold: AA_TEXT,
    resolve: (_c, d) => d['--rgb-brand-ink'] },
  // text-warm-amber / text-accent — 74 uses, now routed through accent-ink
  { label: 'accent-ink (derived)', on: [...BACKGROUNDS], threshold: AA_TEXT,
    resolve: (_c, d) => d['--rgb-accent-ink'] },
  // text-spirit / text-spirit-purple — 98 uses
  { label: 'spirit-ink (derived)', on: [...BACKGROUNDS], threshold: AA_TEXT,
    resolve: (_c, d) => d['--rgb-spirit-ink'] },
  // text-spirit-red / text-danger and .alert-danger
  { label: 'danger-ink (derived)', on: [...BACKGROUNDS], threshold: AA_TEXT,
    resolve: (_c, d) => d['--rgb-danger-ink'] },
  // .alert-success / .badge-success
  { label: 'success-ink (derived)', on: [...BACKGROUNDS], threshold: AA_TEXT,
    resolve: (_c, d) => d['--rgb-success-ink'] },
  // .alert-warning / .badge-warning
  { label: 'warning-ink (derived)', on: [...BACKGROUNDS], threshold: AA_TEXT,
    resolve: (_c, d) => d['--rgb-warning-ink'] },
  // .alert-info
  { label: 'info-ink (derived)', on: [...BACKGROUNDS], threshold: AA_TEXT,
    resolve: (_c, d) => d['--rgb-info-ink'] },
];

/** The presets and a dark and a light custom theme, as the settings build one. */
const WITH_CUSTOM: ReadonlyArray<{ name: string; colors: ThemeColors }> = [
  ...PRESET_THEMES,
  { name: 'Custom dark', colors: buildCustomThemeColors({ primary: '150 130 220', accent: '230 160 60', background: '24 26 30', text: '230 230 230' }) },
  { name: 'Custom light', colors: buildCustomThemeColors({ primary: '60 90 120', accent: '190 110 40', background: '250 248 242', text: '30 30 30' }) },
];

describe('preset theme contrast', () => {
  it('ships the themes the picker expects', () => {
    expect(PRESET_THEMES.map((t) => t.id)).toEqual(['mistwarden', 'cozy-default', 'midnight-court', 'slate-modern']);
  });

  describe.each(WITH_CUSTOM.map((t) => [t.name, t] as const))('%s', (_name, theme) => {
    const derived = deriveReadableTokens(theme.colors);

    // A ring is a symbol: 3:1 on page, card and fill (a light theme's fill is the surface under a wash of the ink).
    it.each(['help', 'harm', 'plain'])('the %s ring stands 3:1 on page, card and fill', (kind) => {
      const ring = derived[`--rgb-ring-${kind}`];
      const c = theme.colors;
      const washes = contrastRatioChannels(c.paper, '0 0 0') > 10 ? [over(c.ink, c.bgSurface, 0.1), over(c.ink, c.bgSurface, 0.17)] : [];
      for (const bg of [c.bgBase, c.bgSurface, c.bgSurfaceLight, ...washes]) {
        expect(contrastRatioChannels(ring, bg), `${theme.name}: ring ${kind} (${ring}) on ${bg}`).toBeGreaterThanOrEqual(AA_LARGE);
      }
    });

    it.each(
      TEXT_TOKENS.flatMap((token) =>
        token.on.map((bg) => [token.label, bg, token, bg] as const)
      )
    )('%s on %s meets AA', (_l, _b, token, bg) => {
      const fg = token.resolve(theme.colors, derived);
      const ratio = contrastRatioChannels(fg, theme.colors[bg]);
      expect(
        ratio,
        `${theme.name}: ${token.label} (${fg}) on ${bg} (${theme.colors[bg]}) = ${ratio.toFixed(2)}:1`
      ).toBeGreaterThanOrEqual(token.threshold);
    });

    // Button labels sit on the accent fill, not on a page background
    it('accent button label meets AA against the accent fill', () => {
      const accentText = derived['--rgb-accent-text'];
      const ratio = contrastRatioChannels(accentText, theme.colors.accent);
      expect(
        ratio,
        `${theme.name}: accentText (${accentText}) on accent (${theme.colors.accent}) = ${ratio.toFixed(2)}:1`
      ).toBeGreaterThanOrEqual(AA_TEXT);
    });

    // White on the brand fill fell to 2.7:1 in Obsidian Night, so a label on
    // brand is derived as the accent button's is: white where it reads.
    it('brand button label meets AA against the brand fill', () => {
      const label = derived['--rgb-brand-text'];
      const ratio = contrastRatioChannels(label, theme.colors.brand);
      expect(ratio, `${theme.name}: brand-text (${label}) on brand (${theme.colors.brand}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(AA_TEXT);
    });

    // The badges and counts of the sheet head fill with brand-ink, the brand as it reads on the page.
    it('on-brand label meets AA against the brand-ink fill', () => {
      const label = derived['--rgb-on-brand'];
      const fill = derived['--rgb-brand-ink'];
      const ratio = contrastRatioChannels(label, fill);
      expect(ratio, `${theme.name}: on-brand (${label}) on brand-ink (${fill}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(AA_TEXT);
    });

    // Brand buttons hover to brand-hover, the fill moved away from its label.
    it('brand button label meets AA on the hovered fill', () => {
      const label = derived['--rgb-brand-text'];
      const hovered = derived['--rgb-brand-hover'];
      const ratio = contrastRatioChannels(label, hovered);
      expect(ratio, `${theme.name}: brand-text (${label}) on brand-hover (${hovered}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(contrastRatioChannels(label, theme.colors.brand));
    });

    // The danger button was red-500 under white, 3.8:1 in every theme. Its
    // fill is the theme's danger colour, darkened until white reads on it.
    it('danger button fill takes a white label at AA', () => {
      const fill = derived['--rgb-danger-fill'];
      const ratio = contrastRatioChannels('255 255 255', fill);
      expect(ratio, `${theme.name}: white on danger-fill (${fill}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(AA_TEXT);
    });
  });
});

/** `fill` laid over `background` at `alpha`, as `bg-danger/15` draws it. */
function over(fill: string, background: string, alpha: number): string {
  const f = fill.split(/\s+/).map(Number);
  const b = background.split(/\s+/).map(Number);
  return f.map((v, i) => Math.round(v * alpha + b[i] * (1 - alpha))).join(' ');
}

// Text sits on tints too: a chip or panel is its colour at 10 to 15% with the
// -ink text on it (the alert and badge classes, and the sheets), and an inset
// panel or a hovered row is a wash of the ink at 5 to 10%. Text derived only
// against plain paper fell to about 3.5:1 there in the dark themes.
describe('text on tints', () => {
  const STATES = [
    ['danger-ink', (c: ThemeColors) => c.danger],
    ['spirit-ink', (c: ThemeColors) => c.spirit],
    ['accent-ink', (c: ThemeColors) => c.accent],
    ['brand-ink', (c: ThemeColors) => c.brand],
    ['success-ink', (_c: ThemeColors, d: Record<string, string>) => d['--rgb-success']],
    ['warning-ink', (_c: ThemeColors, d: Record<string, string>) => d['--rgb-warning']],
    ['info-ink', (_c: ThemeColors, d: Record<string, string>) => d['--rgb-info']],
    ['token-friendly-ink', (_c: ThemeColors, d: Record<string, string>) => d['--rgb-token-friendly']],
    ['token-hostile-ink', (_c: ThemeColors, d: Record<string, string>) => d['--rgb-token-hostile']],
    ['token-neutral-ink', (_c: ThemeColors, d: Record<string, string>) => d['--rgb-token-neutral']],
    ['token-player-ink', (_c: ThemeColors, d: Record<string, string>) => d['--rgb-token-player']],
    ['token-object-ink', (_c: ThemeColors, d: Record<string, string>) => d['--rgb-token-object']],
  ] as const;

  describe.each(PRESET_THEMES.map((t) => [t.name, t] as const))('%s', (_name, theme) => {
    const derived = deriveReadableTokens(theme.colors);

    // 15% for a chip or panel; 30% for the hovers that deepen one (bg-x/25
    // and bg-x/30), where the text fell to 3.4 to 4.2:1.
    it.each(STATES.flatMap(([token, fill]) => BACKGROUNDS.flatMap((bg) => [15, 30].map((pct) => [token, pct, bg, fill] as const))))(
      '%s on its %i%% tint over %s meets AA',
      (token, pct, bg, fill) => {
        const back = over(fill(theme.colors, derived), theme.colors[bg], pct / 100);
        const ratio = contrastRatioChannels(derived[`--rgb-${token}`], back);
        expect(ratio, `${theme.name}: ${token} on ${back} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(AA_TEXT);
      }
    );

    it.each([
      ['ink-muted', derived['--rgb-ink-muted']],
      ['ink-secondary', derived['--rgb-ink-secondary'] ?? theme.colors.inkSecondary],
    ] as const)('%s on a 10%% ink wash over paper and surface meets AA', (token, fg) => {
      for (const bg of ['paper', 'bgSurface'] as const) {
        const back = over(theme.colors.ink, theme.colors[bg], 0.1);
        const ratio = contrastRatioChannels(fg, back);
        expect(ratio, `${theme.name}: ${token} on ${back} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(AA_TEXT);
      }
    });
  });
});

// Light themes draw buttons and fields as the surface under a wash of the ink (index.css --color-fill 10 %, --color-fill-on 17 %).
describe('text and damage symbols on the light fill', () => {
  it.each(PRESET_THEMES.filter((t) => t.category !== 'dark' && contrastRatioChannels(t.colors.paper, '0 0 0') > 10).flatMap((t) => [0.1, 0.17].map((wash) => [t.name, wash, t] as const)))(
    '%s at %s', (_name, wash, theme) => {
      const derived = deriveReadableTokens(theme.colors);
      const back = over(theme.colors.ink, theme.colors.bgSurface, wash);
      expect(contrastRatioChannels(theme.colors.ink, back)).toBeGreaterThanOrEqual(AA_TEXT);
      for (const [token, value] of Object.entries(derived)) {
        if (token.startsWith('--rgb-dt-')) expect(contrastRatioChannels(value, back), token).toBeGreaterThanOrEqual(AA_LARGE);
        else if (token.endsWith('-ink') || token.startsWith('--rgb-ink-')) expect(contrastRatioChannels(value, back), token).toBeGreaterThanOrEqual(AA_TEXT);
      }
    });
});

describe('derived tokens never weaken an authored color', () => {
  it.each(PRESET_THEMES.map((t) => [t.name, t] as const))('%s', (_name, theme) => {
    const derived = deriveReadableTokens(theme.colors);
    // inkMuted is clamped, so it may change — but only ever to improve contrast
    const before = contrastRatioChannels(theme.colors.inkMuted, theme.colors.bgBase);
    const after = contrastRatioChannels(derived['--rgb-ink-muted'], theme.colors.bgBase);
    expect(after).toBeGreaterThanOrEqual(Math.min(before, AA_LARGE));
  });
});

// The map's tip plates (map/mapTip.ts) are drawn on the raised surface with the theme's ink: words and the toned borders must read on it in every theme.
describe('map tip plate', () => {
  for (const theme of PRESET_THEMES) {
    it(`${theme.id}: ink and the toned borders read on the raised surface`, () => {
      const d = deriveReadableTokens(theme.colors);
      expect(contrastRatioChannels(theme.colors.ink, theme.colors.bgSurfaceLight)).toBeGreaterThanOrEqual(AA_TEXT);
      for (const token of ['--rgb-brand-ink', '--rgb-success-ink', '--rgb-danger-ink']) {
        expect(contrastRatioChannels(d[token]!, theme.colors.bgSurfaceLight)).toBeGreaterThanOrEqual(AA_LARGE);
      }
    });
  }
});

// Robin's approved darks and rings of the default theme (22.12.), exactly: no derivation may nudge them.
describe('the default theme', () => {
  const { colors } = PRESET_THEMES[0];
  const derived = deriveReadableTokens(colors);

  it('has exactly the approved page, card, fill, well and rings', () => {
    expect([colors.bgBase, colors.bgSurface, colors.paper, colors.bgSurfaceLight, colors.bgSurfaceDark]).toEqual(['9 9 8', '19 19 18', '19 19 18', '32 32 30', '5 5 4']);
    expect(['help', 'harm', 'plain'].map((kind) => derived[`--rgb-ring-${kind}`])).toEqual(['46 187 92', '229 57 53', '177 175 167']);
  });

  // 42 42 40 is the hovered and chosen fill (index.css --color-fill-on).
  it('keeps muted ink at 6.3:1 or more on every surface', () => {
    for (const bg of [colors.bgBase, colors.bgSurface, colors.bgSurfaceLight, colors.bgSurfaceDark, '42 42 40']) {
      expect(contrastRatioChannels(derived['--rgb-ink-muted'], bg), bg).toBeGreaterThanOrEqual(6.3);
    }
  });
});
