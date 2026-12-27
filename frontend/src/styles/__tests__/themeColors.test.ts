// A `bg-<name>` whose name the theme does not know produces no CSS, silently (`bg-hover` did).
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = resolve(__dirname, '../..');
const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(tsx?|css)$/.test(f) && !f.includes('__tests__'));
const texts = files.map((f) => readFileSync(resolve(src, f), 'utf8'));
const css = readFileSync(resolve(src, 'index.css'), 'utf8');

const theme = new Set([...css.matchAll(/--color-([a-z0-9-]+)\s*:/g)].map((m) => m[1]));
/** Tailwind's own: its keywords, its palette and the background utilities that name no colour. */
const TAILWIND = /^(white|black|transparent|current|inherit|none|cover|contain|auto|center|top|bottom|left|right|fixed|local|scroll|repeat|no-repeat|(repeat|clip|origin|blend|gradient|linear|radial|conic|position|size)(-.*)?|(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+)$/;

describe('background classes', () => {
  it('name a colour the theme has', () => {
    const unknown = texts.flatMap((text, i) => [...text.matchAll(/(?<=[\s'"`:])(?<!(?:mapRgb|themeRgb|push)\(\s*'|\*=')bg-([a-z][a-z0-9-]*)(?=[\s'"`/!])/g)]
      .filter((m) => !theme.has(m[1]) && !TAILWIND.test(m[1]!))
      .map((m) => `${files[i]}: bg-${m[1]}`));
    expect([...new Set(unknown)]).toEqual([]);
    expect(theme.has('hover')).toBe(true);
  });
});
