import { describe, expect, it } from 'vitest';
import { scrollFade, scrollMore } from '../ScrollCue';

/** A box with the given scroll measures, as jsdom lays nothing out. */
const box = (m: Partial<Record<'scrollLeft' | 'clientWidth' | 'scrollWidth' | 'scrollTop' | 'clientHeight' | 'scrollHeight', number>>): HTMLElement =>
  Object.defineProperties(document.createElement('div'), Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { value: v }])));

describe('scrollMore', () => {
  it('reads a sideways row by default', () => {
    expect(scrollMore(box({ scrollLeft: 0, clientWidth: 100, scrollWidth: 300 }))).toBe('end');
  });

  it('reads a list up and down with axis y', () => {
    expect(scrollMore(box({ scrollTop: 0, clientHeight: 300, scrollHeight: 600 }), 'y')).toBe('end');
    expect(scrollMore(box({ scrollTop: 100, clientHeight: 300, scrollHeight: 600 }), 'y')).toBe('both');
    expect(scrollMore(box({ scrollTop: 300, clientHeight: 300, scrollHeight: 600 }), 'y')).toBe('start');
    expect(scrollMore(box({ scrollTop: 0, clientHeight: 300, scrollHeight: 300 }), 'y')).toBe('none');
  });
});

describe('scrollFade', () => {
  it('fades a list at its foot with axis y', () => {
    expect(scrollFade('end', { axis: 'y' })).toContain('to_top');
    expect(scrollFade('none', { axis: 'y' })).toBeUndefined();
  });
});
