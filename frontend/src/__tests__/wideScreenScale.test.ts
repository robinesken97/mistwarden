/**
 * A large monitor scales the page up.
 *
 * On a 1920 px or 4K monitor at 100 % the app was drawn at a laptop's size,
 * its 12 px labels tiny from a desk's distance. index.css sets the root font
 * to 125 % from 1920 px of width and grows it from 2200 px, so every rem size
 * follows, and leaves everything narrower alone. Sizes the components write in
 * pixels get a rem rule in the same media query. jsdom evaluates no media
 * query, so this reads the rule and works it out at the widths that matter,
 * with the browser's usual 16 px text.
 */
import { describe, it, expect } from 'vitest';
import indexCss from '../index.css?raw';

const RULE =
  /@media \(min-width: (\d+)px\) \{\s*html \{\s*font-size: clamp\((\d+)%, calc\((\d+)% \+ \(100vw - (\d+)px\) \/ (\d+)\), (\d+)%\);\s*\}\s*\}/;

/** The root font size in px at a window `width` px wide, by the rule in index.css. */
function rootPx(width: number): number {
  const match = RULE.exec(indexCss);
  if (!match) throw new Error('index.css has no wide-screen font rule in the expected form');
  const [from, low, base, start, per, high] = match.slice(1).map(Number);
  if (width < from) return 16;
  return Math.min(Math.max((16 * base) / 100 + (width - start) / per, (16 * low) / 100), (16 * high) / 100);
}

/** The text of every .ts and .tsx file under src, tests left out. */
const sources = import.meta.glob(['../**/*.{ts,tsx}', '!../**/__tests__/**', '!../test/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/**
 * A pixel size in a Tailwind class: a box size, text size, line height, radius,
 * padding, margin, gap or offset. Borders, rings, outline widths and offsets
 * stay out (a hairline is 1 px at every size), as do shadows, inset-* (one touch
 * hit area on a ::after, which a class on the element cannot reach), arbitrary
 * properties ([vertical-align:calc(.35em-7px)]) and the min-[820px]
 * breakpoints. A class made important (text-[13px]!) needs its own important
 * rule, the plain one does not name it.
 */
const PX_CLASS = new RegExp(
  '(?<![\\w-])(-?(?:size|h|w|min-h|min-w|max-h|max-w|text|leading|rounded|p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y|top|right|bottom|left|align)-\\[-?[\\d.]+px\\]!?)',
  'g',
);

/**
 * A pixel size inside a longer value (grid-cols-[40px_minmax(0,1fr)], top-[calc(100%+2px)],
 * px-[max(24px,calc(...))]), with the variants in front of it. It needs a rule
 * for the class exactly as written, so the variants keep their order (a base
 * column list, then sm:, lg:, xl: after it). A max-* variant is a narrow
 * screen's and has no business in the 1920 rules.
 */
const COMPOUND_PX_CLASS =
  /(?<![\w[-])((?:[\w@[\]&>+*=.()-]+:)*-?(?:grid-cols|grid-rows|h|w|min-h|min-w|max-h|max-w|px|py|p|top|right|bottom|left|gap)-\[(?=[^\]\s"'`]*\d(?:\.\d+)?px)[^\]\s"'`]*\])/g;

describe('the wide-screen scale', () => {
  it('leaves every window under 1920 px at the browser size', () => {
    for (const width of [390, 1024, 1440, 1512, 1919]) expect(rootPx(width)).toBe(16);
  });

  it('is 125 % from 1920 px to 2200 px, 137.5 % at 2560 and 150 % at 3840', () => {
    for (const width of [1920, 2048, 2200]) expect(rootPx(width) / 16).toBe(1.25);
    expect(rootPx(2560) / 16).toBeCloseTo(1.375, 3);
    expect(rootPx(3840) / 16).toBe(1.5);
  });

  it('grows steadily in between and never past 150 %', () => {
    let last = 20;
    for (let width = 1920; width <= 5120; width += 40) {
      const px = rootPx(width);
      expect(px).toBeGreaterThanOrEqual(last);
      expect(px).toBeLessThanOrEqual(24);
      last = px;
    }
  });

  it('has a rem rule for every size the components write in pixels', () => {
    const missing = new Set<string>();
    for (const text of Object.values(sources)) {
      for (const [, cls] of text.matchAll(PX_CLASS)) {
        if (!indexCss.includes(`[class~='${cls}']`)) missing.add(cls);
      }
    }
    expect([...missing]).toEqual([]);
  });

  it('has a rule for every pixel size inside a longer value', () => {
    const missing = new Set<string>();
    for (const text of Object.values(sources)) {
      for (const [, cls] of text.matchAll(COMPOUND_PX_CLASS)) {
        if (/(^|:)max-(sm|md|lg|xl|2xl|\[)/.test(cls) || /^-?[\w-]+-\[-?[\d.]+px\]$/.test(cls.replace(/^.*:/, ''))) continue;
        if (!indexCss.includes(`[class~='${cls}']`)) missing.add(cls);
      }
    }
    expect([...missing]).toEqual([]);
  });
});
