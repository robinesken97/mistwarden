// Added for Mistwarden on 2027-01-01.
/**
 * A rule that looks inside an element with :has() and then styles *anything* in it (`.a:has(.b) > *`, or a `*:` utility
 * behind a `has-` one) makes Chromium restyle the whole page at every element that comes or goes anywhere: at the table
 * that was 30 ms a change on a desktop and over 200 ms on a slow one, for every tab and tool. Six such rules did it;
 * one is enough. Name what the rule styles instead.
 */
import { describe, expect, it } from 'vitest';

const STYLESHEETS = import.meta.glob<string>(['/src/index.css', '/src/styles/*.css'], { query: '?raw', import: 'default', eager: true });
const SOURCES = import.meta.glob<string>(['/src/**/*.{ts,tsx}'], { query: '?raw', import: 'default', eager: true });

/** The selectors of `css`, a nested one joined to its parents', each without its parentheses' content but a marked :has(). */
function selectorsOf(css: string): string[] {
  const found: string[] = [];
  const parents: string[] = [];
  let from = 0;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === ';') from = i + 1;
    else if (c === '{') {
      const own = text.slice(from, i).trim();
      const above = parents[parents.length - 1] ?? '';
      const whole = own.startsWith('@') ? above : own.includes('&') ? own.split('&').join(above) : `${above} ${own}`.trim();
      parents.push(whole);
      if (!own.startsWith('@')) found.push(whole);
      from = i + 1;
    } else if (c === '}') { parents.pop(); from = i + 1; }
  }
  return found;
}

/** `selector` with what stands in parentheses taken out, `:has` left as a mark, split at its own commas. */
function branches(selector: string): string[] {
  let depth = 0;
  let out = '';
  // `:nth-child(2 of .b)` names what it styles.
  const text = selector.replace(/:nth-child\([^()]* of (\.[\w-]+)\)/g, '$1');
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === ')') depth -= 1;
    if (depth === 0) out += c;
    // One inside an :is() or :not() asks as much.
    else if (text.startsWith(':has(', i)) out += ':has(';
    if (c === '(') depth += 1;
  }
  return out.split(',').map((s) => s.trim());
}

const stylesAnything = (selector: string) => branches(selector).some((s) => {
  const last = /[^\s>+~]*$/.exec(s)![0];
  const ahead = s.slice(0, s.length - last.length);
  // `:first-child` alone is anything too.
  return ahead.includes(':has(') && (last === '*' || /^:(?!is\(|where\()/.test(last));
});

describe('no :has() rule styles just anything', () => {
  it('is read right', () => {
    expect(stylesAnything('.a:has(.b) > *')).toBe(true);
    expect(stylesAnything('.a:has(> :is(.b, .c)) > :first-child')).toBe(true);
    expect(stylesAnything('.a > :is(:hover, :has(.b)) + *')).toBe(true);
    expect(stylesAnything('.a > :is(:hover, :has(.b)) + label')).toBe(false);
    expect(stylesAnything('.a:has(.b > *) > .c')).toBe(false);
    expect(stylesAnything('.a:has(.b) .c:first-child')).toBe(false);
    expect(selectorsOf('.a { color: red; & > * { top: 0; } } @media print { .b { top: 0; } }')).toEqual(['.a', '.a > *', '.b']);
  });

  it.each(Object.keys(STYLESHEETS).filter((path) => !path.endsWith('/print.css')))('%s', (path) => {
    expect(selectorsOf(STYLESHEETS[path]!).filter(stylesAnything)).toEqual([]);
  });

  it('nor does an arbitrary variant', () => {
    const variant = /\[(&[^\s'"`]*:has\([^\s'"`]*)\]:/g;
    const found = Object.entries(SOURCES).flatMap(([path, text]) => [...text.matchAll(variant)].map((m) => m[1]!.replace(/_/g, ' ')).filter(stylesAnything).map((s) => `${path}: ${s}`));
    expect(found).toEqual([]);
  });

  // `body:has(...)` and `.x:has(~ * ...)` search the page to its end wherever they find nothing (utils/pageMarks.ts).
  it('none searches the whole page at the table', () => {
    for (const [path, css] of Object.entries(STYLESHEETS)) {
      if (path.endsWith('/print.css')) continue;
      const wide = selectorsOf(css).filter((s) => /(^|[\s,(])(html|body|:root)[^\s>+~,]*:has\(/.test(s) || (s.includes(':has(~') && !/:not\(:where\(\[data-at-table\] \*\)\):has\(~/.test(s)));
      expect(wide, path).toEqual([]);
    }
  });

  it('nor does a component ask the page with body:has(...)', () => {
    // `body:has(...)` is the comment that names it.
    const asks = /(?<![\w-])(?:html|body|:root):has\((?!\.{3})/;
    expect(asks.test('[body:has([data-open])_&]:hidden')).toBe(true);
    expect(Object.entries(SOURCES).filter(([path, text]) => !path.endsWith('.test.ts') && asks.test(text)).map(([path]) => path)).toEqual([]);
  });

  it('nor does a utility class', () => {
    // Put together here, so that Tailwind does not read them out of this file.
    const behindHas = new RegExp(String.raw`[\w@/-]*\bhas-\[[^\s'"\x60]*\]:\*{1,2}:[^\s'"\x60]+`, 'g');
    const notGroup = new RegExp(`${['not', 'group', 'has'].join('-')}-`, 'g');
    const found = Object.entries(SOURCES).flatMap(([path, text]) => [...(text.match(behindHas) ?? []), ...(text.match(notGroup) ?? [])].map((c) => `${path}: ${c}`));
    expect(found).toEqual([]);
  });
});
