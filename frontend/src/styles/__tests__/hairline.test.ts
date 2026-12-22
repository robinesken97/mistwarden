/**
 * One line colour (ui-design-rules §1): every line that separates takes
 * `hairline` (border-hairline, divide-hairline, bg-hairline,
 * var(--color-hairline)), never a hand-picked share of ink. This fails on a
 * one-sided border or divide in ink/N, an ink side colour, a 1 px bar filled
 * with ink/N, and a line in a stylesheet mixed by hand. A line whose colour and
 * side sit in different strings is not seen.
 */
import { describe, it, expect } from 'vitest';

const SOURCES = import.meta.glob(['/src/**/*.tsx', '/src/**/*.ts', '!/src/**/__tests__/**', '!/src/**/*.test.ts', '!/src/**/*.test.tsx'], {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>;
const STYLESHEETS = import.meta.glob('/src/**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const literals = (source: string) => [...source.matchAll(/(['"`])((?:(?!\1)[^\n])*?)\1/g)].map((m) => m[2]);

/** A class without its variants; '' for a state's colour (hover, focus and the like), which is no resting line. */
const resting = (cls: string) => (/(hover|focus|active|disabled|aria-|data-|checked|has-)[^:]*:/.test(cls) ? '' : cls.split(':').pop()!.replace(/!/g, ''));

function isInkLine(text: string): boolean {
  const cls = text.split(/\s+/).map(resting);
  const some = (re: RegExp) => cls.some((c) => re.test(c));
  return (some(/^(border-[btlrxy]|divide-[xy])(-[1-9]\d*|-\[\d[^\]]*\])?$/) && some(/^(border|divide)(-[btlrxyse])?-ink\/\d/))
    || some(/^border-[btlrxyse]-ink\/\d/)
    || (some(/^(w|h)-px$/) && some(/^bg-ink\/\d/));
}

const CSS_LINE = /(?:border[\w-]*|background)\s*:[^;{}]*rgb\(var\(--rgb-ink\)\s*\/\s*0?\.1\d*\)/g;

/** Lines that are not separators, each with why; an entry that no longer matches fails too. */
const EXCEPTIONS: Record<string, [number, string]> = {
  '/src/components/campaign/combat/EventLog.tsx': [3, 'the thread that joins a log entry to what it caused: a connector, stronger than a row line'],
};

describe('one hairline', () => {
  it('no line is drawn in a hand-picked share of ink', () => {
    const found: Record<string, number> = {};
    for (const [file, source] of Object.entries(SOURCES)) {
      const n = literals(source).filter(isInkLine).length;
      if (n) found[file] = n;
    }
    for (const [file, source] of Object.entries(STYLESHEETS)) {
      const n = (source.match(CSS_LINE) ?? []).length;
      if (n) found[file] = n;
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(EXCEPTIONS).map(([file, [n]]) => [file, n])));
  });

  it('knows a line from an area and from a frame', () => {
    expect(isInkLine('border-t border-ink/12 pt-2')).toBe(true);
    expect(isInkLine('divide-y divide-ink/10')).toBe(true);
    expect(isInkLine('max-sm:border-y-ink/12')).toBe(true);
    expect(isInkLine('h-6 w-px bg-ink/15')).toBe(true);
    expect(isInkLine('rounded-full border border-ink/15 bg-ink/5')).toBe(false);
    expect(isInkLine('border-t border-hairline hover:border-ink/25')).toBe(false);
  });
});
