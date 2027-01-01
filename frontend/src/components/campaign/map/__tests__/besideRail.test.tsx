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

  it('crosses to the map\'s other side off the boxes worked on, and back only once it covers them there', () => {
    // The card where it stands: 336 by 200 at the cell, moved by what its column is.
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.hasAttribute('data-rail-area')) return rect(0, 0, 800, 600);
      if (this.tagName === 'NAV') return rect(740, 40, 792, 560);
      const moved = parseFloat(this.parentElement!.style.translate) || 0;
      return this.className.includes('shrink-0') ? rect(396 + moved, 344, 732 + moved, 544) : rect(744, 500, 788, 544);
    };
    const shown = (clearOf?: { x: number; y: number; width: number; height: number }[]) => (
      <div data-rail-area=""><nav><div><BesideRail clearOf={clearOf}><p>card</p></BesideRail></div></nav></div>
    );
    const box = (x: number, y = 400) => ({ x, y, width: 100, height: 100 });
    const { rerender } = render(shown([box(500, 0)]));
    const moved = () => screen.getByText('card').parentElement!.parentElement!.style.translate;
    expect(moved()).toBe('');
    rerender(shown([box(500)]));
    expect(moved()).toBe('-388px');
    rerender(shown([]));
    expect(moved()).toBe('-388px');
    rerender(shown([box(100)]));
    expect(moved()).toBe('');
    // As much on both sides: it stays.
    rerender(shown([box(100), box(500)]));
    expect(moved()).toBe('');
  });
});
