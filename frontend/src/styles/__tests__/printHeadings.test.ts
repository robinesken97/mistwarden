// Added for Mistwarden on 2026-12-26.
/** A heading inside a text on the printed sheet (a feature's Markdown) takes the sheet's font, not a browser's serif. */
import { expect, it } from 'vitest';

it('gives every heading on paper the body font', () => {
  const css = Object.values(import.meta.glob('/src/styles/print.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0];
  expect(css).toMatch(/\.print-root :where\(h1, h2, h3, h4, h5, h6\) \{\s*font-family: var\(--font-body\);/);
});
