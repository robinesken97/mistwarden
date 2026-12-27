import { afterEach, describe, expect, it, vi } from 'vitest';
import { atFullSize } from '@/components/character-sheets/fifth-edition/print/PrintSymbol';
import { pageInView, paperZoom, typeLift } from '@/utils/printSpells';

describe('paperZoom', () => {
  it('shrinks the preview to the room and never enlarges it', () => {
    expect(paperZoom(326, 210)).toBeCloseTo(0.4107, 3);
    expect(paperZoom(1000, 210)).toBe(1);
    expect(paperZoom(-32, 210)).toBe(1);
    // From 1920 px the paper may grow with the app's root size.
    expect(paperZoom(1600, 210, 1.25)).toBe(1.25);
  });
});

describe('typeLift', () => {
  afterEach(() => vi.restoreAllMocks());
  it('says how far the browser lifts small type, and leaves nothing behind', () => {
    const box = document.createElement('div');
    expect(typeLift(box)).toBe(1);
    // Safari at 75 % page zoom: 9 px on the screen are 12 in the page.
    const lifted = document.createElement('i').style;
    lifted.setProperty('font-size', '12px');
    vi.spyOn(window, 'getComputedStyle').mockReturnValue(lifted);
    expect(typeLift(box)).toBe(1.333);
    expect(box).toBeEmptyDOMElement();
  });
});

describe('pageInView', () => {
  it('names the last page that has reached the middle, and the last one at the end of the scroll', () => {
    expect(pageInView([0, 800, 1600], 400, false)).toBe(1);
    expect(pageInView([-700, 100, 900], 400, false)).toBe(2);
    expect(pageInView([-900, -100, 500], 400, true)).toBe(3);
    expect(pageInView([], 400, false)).toBe(1);
  });
});

describe('atFullSize', () => {
  it('measures the paper unzoomed and gives the zoom back, also when the reading fails', () => {
    const root = document.createElement('div');
    root.className = 'print-root';
    root.style.setProperty('--pp-zoom', '0.45');
    const inside = root.appendChild(document.createElement('div'));
    expect(atFullSize(inside, () => root.style.getPropertyValue('--pp-zoom'))).toBe('1');
    expect(root.style.getPropertyValue('--pp-zoom')).toBe('0.45');
    expect(() => atFullSize(inside, () => { throw new Error('read'); })).toThrow('read');
    expect(root.style.getPropertyValue('--pp-zoom')).toBe('0.45');
  });
});
