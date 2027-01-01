// Added for Mistwarden on 2027-01-01.
import { createElement, useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { columnsOf, splitRuns, useColumns } from '../tab-sheet/columns';

describe('splitRuns', () => {
  it('cuts in order so that the tallest run is as low as it can be', () => {
    expect(splitRuns([5, 5, 5, 5], 2)).toEqual([2]);
    expect(splitRuns([9, 1, 1, 1, 9], 3)).toEqual([1, 4]);
  });
  it('takes the more even cut where the tallest is the same', () => {
    expect(splitRuns([10, 4, 1, 1], 3)).toEqual([1, 2]);
  });
  it('gives each group its own column where there are fewer than columns', () => {
    expect(splitRuns([3, 7], 3)).toEqual([1]);
    expect(splitRuns([3], 3)).toEqual([]);
  });
});

describe('columnsOf', () => {
  it('keeps the order without a filler, and where the filler gains nothing', () => {
    expect(columnsOf([5, 5, 5, 5], 2)).toEqual([0, 0, 1, 1]);
    expect(columnsOf([5, 5, 5, 5], 2, [2])).toEqual([0, 0, 1, 1]);
  });
  it('puts the filler where the longest column is the shortest', () => {
    // In order 3 | 5 + 2 is 7 high, with the last one under the first 5.
    expect(columnsOf([3, 5, 2], 2)).toEqual([0, 1, 1]);
    expect(columnsOf([3, 5, 2], 2, [2])).toEqual([0, 1, 0]);
  });
});

describe('useColumns', () => {
  afterEach(() => vi.restoreAllMocks());

  /** Groups as high as they say, and like everything in a hidden tab 0 by 0. */
  const Tab = ({ hidden = false, heights, name = '', open = false }: { hidden?: boolean; heights: number[]; name?: string; open?: boolean }) => {
    const grid = useRef<HTMLDivElement>(null);
    useColumns(grid, 2);
    return createElement('div', { hidden }, createElement('div', { ref: grid, 'data-testid': 'grid' },
      heights.map((h, i) => createElement('section', { key: i === 1 ? `1${name}` : i, 'data-h': h }, open && i === 0 && createElement('p', { 'data-open': '' })))));
  };
  const draw = (first: Parameters<typeof Tab>[0]) => {
    const shown = (e: Element) => !e.closest('[hidden]');
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) { return shown(this) ? 1000 : 0; });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) { return { height: shown(this) ? Number(this.dataset.h ?? 0) : 0 } as DOMRect; });
    const view = render(createElement(Tab, first));
    const grid = view.getByTestId('grid');
    return {
      grid, rerender: (next: Parameters<typeof Tab>[0]) => act(async () => view.rerender(createElement(Tab, next))),
      laid: () => [grid.style.height, ...[...grid.children].map((g) => `${(g as HTMLElement).dataset.column} ${(g as HTMLElement).style.top}`)],
    };
  };

  it('keeps its layout while the tab is hidden, and has the new one before the tab is painted again', async () => {
    const { grid, rerender, laid } = draw({ heights: [30, 20, 10] });
    const before = ['30px', '0 0px', '1 0px', '1 20px'];
    expect(laid()).toEqual(before);
    await rerender({ heights: [30, 20, 10], hidden: true });
    await act(async () => { grid.firstElementChild!.append('late'); });
    expect(laid()).toEqual(before);
    // What grew meanwhile is there as the layout effects are through, no frame later.
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0);
    await rerender({ heights: [30, 25, 10], hidden: true });
    await rerender({ heights: [30, 25, 10] });
    expect(laid()).toEqual(['35px', '0 0px', '1 0px', '1 25px']);
  });

  it('gives a group that takes another\'s place a column too while a row stands open', async () => {
    const { rerender, laid } = draw({ heights: [30, 20, 10], open: true });
    await rerender({ heights: [30, 20, 10], open: true, name: 'new' });
    expect(laid()).toEqual(['30px', '0 0px', '1 0px', '1 20px']);
  });
});
