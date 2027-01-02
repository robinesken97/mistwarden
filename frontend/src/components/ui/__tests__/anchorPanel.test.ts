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
  it('a window that covers stays whole, 16 px above the screen\'s foot', () => expect(place(true)).toEqual({ top: '462px', maxHeight: '868px' }));
});

describe('placeByAnchor where the menu does not fit from the left edge of its trigger', () => {
  /** A menu of `width` on a 96 px button that ends 16 px before the edge of a 384 px box. */
  const edges = (width: number) => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true });
    const clip = document.createElement('div');
    clip.style.overflowY = 'auto';
    clip.getBoundingClientRect = () => ({ left: 500, right: 884 }) as DOMRect;
    const anchor = document.createElement('button');
    clip.append(anchor);
    document.body.append(clip);
    anchor.getBoundingClientRect = () => ({ top: 20, bottom: 64, left: 772, right: 868, width: 96, height: 44 }) as DOMRect;
    const panel = document.createElement('div');
    Object.defineProperty(panel, 'offsetWidth', { value: width });
    placeByAnchor(anchor, panel);
    clip.remove();
    const left = parseFloat(panel.style.left);
    return [left, left + width];
  };
  it('starts with it where it fits', () => expect(edges(110)).toEqual([772, 882]));
  it('ends with it where it does not', () => expect(edges(124)).toEqual([744, 868]));
  it('stays in the box where it fits from neither edge', () => expect(edges(376)).toEqual([508, 884]));
});

describe('placeByAnchor from the right edge of its trigger', () => {
  /** A 240 px menu on a 44 px button whose left edge is at `x`, on a `screen` px wide screen. */
  const left = (x: number, screen = 1180) => {
    Object.defineProperty(window, 'innerWidth', { value: screen, configurable: true });
    const anchor = document.createElement('button');
    anchor.getBoundingClientRect = () => ({ top: 20, bottom: 64, left: x, right: x + 44, width: 44, height: 44 }) as DOMRect;
    const panel = document.createElement('div');
    Object.defineProperty(panel, 'offsetWidth', { value: 240 });
    placeByAnchor(anchor, panel, { end: true });
    return panel.style.left;
  };
  it('ends with a button at the right', () => expect(left(1100)).toBe('904px'));
  it('ends with a button that stands less than 16 px from the screen\'s edge', () => expect(left(304, 360)).toBe('108px'));
  it('starts with a button near the left edge, where it does not fit from the right one', () => expect(left(120)).toBe('120px'));
});
