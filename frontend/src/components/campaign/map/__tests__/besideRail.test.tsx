// A card or popover beside the rail (map/cardParts.tsx) stays inside the map
// shown, less what covers it (tableChromeStore's mapCover).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { BesideRail } from '../cardParts';
import { NO_COVER, useTableChrome } from '@/stores/tableChromeStore';

const rect = (left: number, top: number, right: number, bottom: number) =>
  ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

const original = HTMLElement.prototype.getBoundingClientRect;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  // The map 800 by 600, the rail on its right, the cell low on the rail.
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.hasAttribute('data-rail-area')) return rect(0, 0, 800, 600);
    if (this.tagName === 'NAV') return rect(740, 40, 792, 560);
    return rect(744, 500, 788, 544);
  };
});
afterEach(() => {
  cleanup();
  HTMLElement.prototype.getBoundingClientRect = original;
  vi.unstubAllGlobals();
  useTableChrome.setState({ mapCover: NO_COVER });
});

function column(area: string) {
  render(
    <div data-rail-area={area}>
      <nav>
        <div>
          <BesideRail><p>card</p></BesideRail>
        </div>
      </nav>
    </div>,
  );
  const { top, height } = screen.getByText('card').parentElement!.parentElement!.style;
  return { top, height };
}

describe('a card beside the rail', () => {
  const cover = { ...NO_COVER, top: 100, bottom: 50 };

  it.each([
    ['the whole map with nothing over it', '', NO_COVER, { top: '-492px', height: '584px' }],
    ['what is uncovered of the whole map', '', cover, { top: '-392px', height: '434px' }],
    // A centred rail's own box already stops short of the cover.
    ['the box of a centred rail', 'inset', cover, { top: '-492px', height: '584px' }],
  ])('stays inside %s', (_what, area, over, placed) => {
    useTableChrome.setState({ mapCover: over });
    expect(column(area)).toEqual(placed);
  });

  it.each(['', 'inset'])('is no wider than what a cover on the left leaves beside the rail (area "%s")', (area) => {
    useTableChrome.setState({ mapCover: { ...NO_COVER, left: 500 } });
    render(
      <div data-rail-area="">
        <div data-rail-area={area}>
          <nav><div><BesideRail><p>card</p></BesideRail></div></nav>
        </div>
      </div>,
    );
    // The rail starts 740 px from the map's left, less the cover and 8 px on each side.
    expect(screen.getByText('card').parentElement!.parentElement!.style.maxWidth).toBe('224px');
  });

  describe('with boxes worked on under it', () => {
    type Boxes = { x: number; y: number; width: number; height: number }[];
    let tall = 200;
    // The card, 336 wide, with its foot at 544 beside the rail, measured where its column has been moved to.
    beforeEach(() => {
      tall = 200;
      HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
        if (this.hasAttribute('data-rail-area')) return rect(0, 0, 800, 600);
        if (this.tagName === 'NAV') return rect(740, 40, 792, 560);
        const column = this.closest<HTMLElement>('.absolute');
        if (!column) return rect(744, 500, 788, 544);
        const [x, y = 0] = (column.style.translate || '0 0').split(' ').map(parseFloat);
        return this === column ? rect(396 + x, 8 + y, 732 + x, 592 + y) : rect(396 + x, 544 - tall + y, 732 + x, 544 + y);
      };
    });
    const shown = (clearOf?: Boxes, keepFree?: Boxes) => (
      <div data-rail-area=""><nav><div><BesideRail clearOf={clearOf} keepFree={keepFree}><p>card</p></BesideRail></div></nav></div>
    );
    const box = (x: number, y: number, width = 100, height = 100) => ({ x, y, width, height });
    const moved = () => screen.getByText('card').parentElement!.parentElement!.style.translate;

    it('stays beside the rail while nothing lies there', () => {
      render(shown([box(500, 0)], [box(100, 400)]));
      expect(moved()).toBe('');
    });

    it('opens at the nearest place free of them, of tokens and of doors', () => {
      const { unmount } = render(shown([box(500, 400)]));
      // Up, 8 px over the box at least.
      expect(moved()).toBe('0px -160px');
      unmount();
      // A token stands up there, so to the left.
      render(shown([box(500, 400)], [box(600, 250, 40, 40)]));
      expect(moved()).toBe('-240px');
    });

    it('goes on only once a box worked on comes under it or it grows, not for a token or a smaller cover', () => {
      const { rerender } = render(shown([box(500, 400)]));
      rerender(shown([]));
      expect(moved()).toBe('0px -160px');
      rerender(shown([], [box(600, 250, 40, 40)]));
      expect(moved()).toBe('0px -160px');
      tall = 280;
      rerender(shown([], [box(600, 250, 40, 40)]));
      expect(moved()).not.toBe('0px -160px');
      const at = moved();
      // The whole map is sheltered: no place is better.
      rerender(shown([box(0, 0, 800, 600)]));
      expect(moved()).toBe(at);
      // Its way out.
      rerender(shown());
      expect(moved()).toBe(at);
    });

    it('stays clear of what covers the map on the left', () => {
      useTableChrome.setState({ mapCover: { ...NO_COVER, left: 300 } });
      render(shown([box(390, 0, 350, 600)]));
      // No free place right of the cover: the one that covers least is as far left as it may stand.
      expect(moved()).toBe('-80px');
    });
  });
});
