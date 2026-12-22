// Added for Mistwarden on 2026-12-22.
import { describe, it, expect } from 'vitest';
import { placeByAnchor } from '../anchorPanel';

const box = (top: number, height: number) => ({ top, bottom: top + height, left: 40, right: 140, width: 100, height }) as DOMRect;

/** A 422 px panel by a trigger in the middle of a 900 px screen: 405 px are free below it, 403 above. */
const place = (cover?: boolean) => {
  Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
  const anchor = document.createElement('button');
  anchor.getBoundingClientRect = () => box(427, 44);
  const panel = document.createElement('div');
  Object.defineProperty(panel, 'scrollHeight', { value: 422 });
  panel.getBoundingClientRect = () => box(0, Math.min(422, parseFloat(panel.style.maxHeight)));
  placeByAnchor(anchor, panel, { tall: 0.8, cover });
  return { top: panel.style.top, maxHeight: panel.style.maxHeight };
};

describe('placeByAnchor where neither side holds the panel', () => {
  it('a menu scrolls under its trigger', () => expect(place()).toEqual({ top: '479px', maxHeight: '405px' }));
  it('a window that covers stays whole, 16 px above the screen\'s foot', () => expect(place(true)).toEqual({ top: '462px', maxHeight: '720px' }));
});
