import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { footCut, scrollFade, scrollMore, useScrollMore } from '../ScrollCue';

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

  it('does not count what is hidden within the slack', () => {
    expect(scrollMore(box({ scrollTop: 0, clientHeight: 586, scrollHeight: 592 }), 'y', 12)).toBe('none');
    expect(scrollMore(box({ scrollTop: 0, clientHeight: 586, scrollHeight: 620 }), 'y', 12)).toBe('end');
  });
});

describe('scrollFade', () => {
  it('fades a list at its foot with axis y', () => {
    expect(scrollFade('end', { axis: 'y' })).toContain('to_top');
    expect(scrollFade('none', { axis: 'y' })).toBeUndefined();
  });
});

describe('footCut', () => {
  const at = <T extends HTMLElement>(el: T, top: number, bottom: number) => Object.assign(el, { getBoundingClientRect: () => ({ top, bottom }) as DOMRect });
  /** A list 600 px long from y = 50, its controls 44 px tall and ending at `ends` in it. */
  const list = (scrollTop: number, ...ends: number[]) => {
    const el = Object.assign(at(document.createElement('div'), 50, 0), { scrollTop });
    Object.defineProperty(el, 'scrollHeight', { value: 600 });
    ends.forEach((end) => el.appendChild(at(document.createElement('button'), 6 + end - scrollTop, 50 + end - scrollTop)));
    return el;
  };

  it('runs the foot through the last control that shows whole, wherever the list is scrolled', () => {
    expect(footCut(list(0, 100, 290, 340), 300)).toBe(22);
    expect(footCut(list(80, 100, 290, 340), 300)).toBe(22);
  });

  it('takes nothing where enough of what follows shows, or where the list shows whole', () => {
    expect(footCut(list(0, 275, 324), 300)).toBe(0);
    expect(footCut(list(0, 275, 325), 300)).toBe(37);
    expect(footCut(list(0, 252, 400), 300)).toBe(0);
    expect(footCut(list(0, 590), 600)).toBe(0);
  });
});

describe('useScrollMore', () => {
  it('measures again when a panel is shown in another\'s place', async () => {
    const panel = document.createElement('div');
    let height = 600;
    Object.defineProperties(panel, { scrollTop: { value: 0 }, clientHeight: { value: 300 }, scrollHeight: { get: () => height } });
    const short = panel.appendChild(document.createElement('div'));
    const hook = renderHook(() => useScrollMore<HTMLDivElement>(undefined, 'y'));
    act(() => { hook.result.current.ref(panel as HTMLDivElement); });
    expect(hook.result.current.more).toBe('end');
    height = 300;
    await act(async () => { short.hidden = true; await new Promise(requestAnimationFrame); });
    expect(hook.result.current.more).toBe('none');
  });

  it('measures once for all that changes before the next frame', async () => {
    const list = document.createElement('div');
    let read = 0;
    Object.defineProperties(list, { scrollTop: { get: () => { read += 1; return 0; } }, clientHeight: { value: 300 }, scrollHeight: { value: 600 } });
    const hook = renderHook(() => useScrollMore<HTMLDivElement>(undefined, 'y'));
    act(() => { hook.result.current.ref(list as HTMLDivElement); });
    read = 0;
    await act(async () => {
      for (let n = 0; n < 3; n++) { list.append(document.createElement('p')); await Promise.resolve(); }
      await new Promise(requestAnimationFrame);
    });
    expect(read).toBe(1);
  });
});
