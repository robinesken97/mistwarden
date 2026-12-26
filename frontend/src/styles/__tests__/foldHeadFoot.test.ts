/**
 * A closed group head that ends a window over its buttons (the creature
 * editor's "Advanced stats"): its tap area must not reach under the words, or
 * the scrolled end stands 28 px over the buttons instead of 16. jsdom lays
 * nothing out, so this holds the rule in place; the distance itself was
 * measured in the browser.
 */
import { describe, it, expect } from 'vitest';

const CSS = Object.values(import.meta.glob('/src/index.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0];

describe('a group head over the footer of a window', () => {
  it('keeps its tap area inside the 4 px the scroller leaves below', () => {
    expect(CSS).toMatch(/:has\(\+ \[data-modal-foot\]\) \.group-head:last-child \.hit-44::after \{[^}]*top: auto; bottom: -\.25rem;/);
  });
});
