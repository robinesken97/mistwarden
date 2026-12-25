/**
 * Where Mapmaker's card stands on the map: in the corner, left of the rail,
 * until the GM drags it by its head (useCardDrag). One width, whatever the
 * card holds; the card scrolls inside the room the map leaves it.
 */

import { describe, it, expect, beforeAll, vi } from 'vitest';
import { render, fireEvent, screen, act } from '@testing-library/react';
import { createRef, useRef } from 'react';
import GmToolPanelContainer, { useCardDrag } from '../GmToolPanelContainer';
import type { TopBand } from '../map/toolbarLayout';
import type { MapCover } from '@/stores/tableChromeStore';

/** A card as RailCard takes the drag: its head is dragged, Reset position comes once moved. */
function Card({ onClose }: { onClose?: () => void }) {
  const drag = useCardDrag();
  return (
    <section>
      <div {...drag?.head} data-testid="head">
        <h3>Mapmaker</h3>
        <button type="button" onClick={onClose}>Close</button>
      </div>
      {drag?.reset && <button type="button" onClick={drag.reset}>Reset position</button>}
      <div data-card-body="">Tools</div>
    </section>
  );
}

describe('GmToolPanelContainer', () => {
  // A finger's drag on the head scrolled the page, which cancelled the drag.
  it('makes the card\'s head the handle, and keeps the touch from scrolling', () => {
    render(<GmToolPanelContainer containerRef={createRef<HTMLDivElement>()}><Card /></GmToolPanelContainer>);
    const head = screen.getByTitle(/Drag to move the panels/);
    expect(head).toBe(screen.getByTestId('head'));
    expect(classesOf(head)).toContain('touch-none');
  });

  // Its corner sat under the map's toolbar wherever the toolbar reached it:
  // a wrapped toolbar on a narrow map, or a touch screen's bigger buttons.
  it('starts its corner under the toolbar where the toolbar reaches it, and beside it otherwise', () => {
    const beside = { bottom: 68, buttonsRight: 503, width: 900, wrapped: false };
    const { container, rerender } = render(
      <GmToolPanelContainer containerRef={createRef<HTMLDivElement>()} band={beside}><Card /></GmToolPanelContainer>
    );
    const stack = container.firstElementChild as HTMLElement;
    expect(stack.style.top).toBe('1rem');
    expect(stack.style.right).toBe('16px');

    rerender(
      <GmToolPanelContainer containerRef={createRef<HTMLDivElement>()} band={{ ...beside, buttonsRight: 700, bottom: 78 }}>
        <Card />
      </GmToolPanelContainer>
    );
    expect(stack.style.top).toBe('86px');
    expect(stack.style.right).toBe('16px');
    // jsdom rewrites calc(); the stack's height is still reckoned from its new top.
    expect(stack.style.maxHeight).toContain('86px');
  });

  it('gives the card one fixed width, so long notes wrap', () => {
    const { container } = render(<GmToolPanelContainer containerRef={createRef<HTMLDivElement>()}><Card /></GmToolPanelContainer>);
    // Set from the same number the corner's reach is worked out from.
    expect((container.firstElementChild as HTMLElement).style.width).toBe('336px');
  });
});

const classesOf = (el: Element) => el.className.split(/\s+/);

/** A box at `left, top` of `width` by `height`, as getBoundingClientRect gives it. */
const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

/**
 * The stack inside a map container at (100, 50) of 800 by 600 pixels, the
 * stack itself 200 by 300. `resize` changes the container's size.
 */
function renderInMap(extra: { topLimit?: number; cover?: MapCover } = {}) {
  let mapBox = box(100, 50, 800, 600);
  // As drawn, and its content's, which a maxHeight squeeze leaves alone.
  let height = 300;
  let content = 300;
  function Map({ band, hidden = false, cover = extra.cover }: { band: TopBand | null; hidden?: boolean; cover?: MapCover }) {
    const ref = useRef<HTMLDivElement>(null);
    return (
      <div ref={ref} data-testid="map">
        <GmToolPanelContainer containerRef={ref} band={band} hidden={hidden} topLimit={extra.topLimit} cover={cover}><Card /></GmToolPanelContainer>
      </div>
    );
  }
  const { rerender } = render(<Map band={null} />);
  const setBand = (band: TopBand | null) => rerender(<Map band={band} />);
  const setHidden = (hidden: boolean) => rerender(<Map band={null} hidden={hidden} />);
  const setCover = (cover?: MapCover) => rerender(<Map band={null} cover={cover} />);
  const setHeight = (next: number, ofContent = next) => { height = next; content = ofContent; };
  const map = screen.getByTestId('map');
  const stack = map.firstElementChild as HTMLElement;
  map.getBoundingClientRect = () => mapBox;
  Object.defineProperty(stack, 'scrollHeight', { get: () => content });
  stack.getBoundingClientRect = () => {
    const left = parseFloat(stack.style.left);
    const top = parseFloat(stack.style.top);
    return Number.isNaN(left) ? box(mapBox.right - 208, mapBox.top + 56, 200, height) : box(mapBox.left + left, mapBox.top + top, 200, height);
  };
  const handle = screen.getByTestId('head');
  const drag = (dx: number, dy: number) => {
    fireEvent.pointerDown(handle, { clientX: 500, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 500 + dx, clientY: 200 + dy, pointerId: 1 });
    fireEvent.pointerUp(handle, { pointerId: 1 });
  };
  const resize = (width: number, height: number) => {
    mapBox = box(100, 50, width, height);
    act(() => { window.dispatchEvent(new Event('resize')); });
  };
  return { stack, handle, drag, resize, setBand, setHidden, setCover, setHeight };
}

// A dragged stack was fixed to the window: it stayed where it was dropped
// when the map moved or shrank, and could be left outside the map with no
// way back but a reload.
describe('moving the DM tool panels', () => {
  beforeAll(() => {
    // jsdom has no pointer capture
    HTMLElement.prototype.setPointerCapture = () => {};
  });

  it('keeps a dragged stack where it was dropped on the map, not on the window', () => {
    const { stack, drag } = renderInMap();
    drag(-300, 100);
    expect(stack.style.position).toBe('absolute');
    // From (692, 106) on the page, 300 left and 100 down, is (392, 206):
    // 292 and 156 from the map's corner.
    expect(stack.style.left).toBe('292px');
    expect(stack.style.top).toBe('156px');
  });

  it('keeps the stack on the map while it is dragged', () => {
    const { stack, drag } = renderInMap();
    drag(-2000, 2000);
    expect(stack.style.left).toBe('0px');
    expect(stack.style.top).toBe('300px');
  });

  it('keeps a dragged stack out from under what covers the map', () => {
    const cover = { top: 40, right: 120, bottom: 60, left: 90 };
    const { stack, drag } = renderInMap({ cover });
    drag(-2000, 2000);
    // The map is 800 by 600 and the stack 200 by 300.
    expect(stack.style.left).toBe('90px');
    expect(stack.style.top).toBe('240px');
    drag(2000, -2000);
    expect(stack.style.left).toBe('480px');
    expect(stack.style.top).toBe('40px');
  });

  it('brings the stack back onto the map when the map shrinks', () => {
    const { stack, drag, resize } = renderInMap();
    drag(0, 250);
    resize(500, 400);
    expect(stack.style.left).toBe('300px');
    expect(stack.style.top).toBe('100px');
  });

  // The dock opening over a dragged stack moved it up for good.
  it('returns the stack to where it was dropped once the cover or a smaller map gives the room back', () => {
    const { stack, drag, resize, setCover, setHeight } = renderInMap();
    drag(-300, 200);
    expect(stack.style.top).toBe('256px');

    setCover({ top: 0, right: 0, bottom: 338, left: 0 });
    expect(stack.style.top).toBe('0px');
    // Moved up it has room to grow, which must not move where it was dropped.
    setHeight(400);
    setCover(undefined);
    expect(stack.style.top).toBe('256px');

    resize(500, 400);
    expect(stack.style.top).toBe('100px');
    resize(800, 600);
    expect(stack.style.top).toBe('256px');
    expect(stack.style.left).toBe('292px');
  });

  // The dock squeezes the stack before it is measured, which left it squeezed where it was.
  it('moves a squeezed stack up to show the height it was dropped with', () => {
    const { stack, drag, setCover, setHeight } = renderInMap();
    drag(-300, 200);

    setHeight(96, 300);
    setCover({ top: 0, right: 0, bottom: 200, left: 0 });

    expect(stack.style.top).toBe('100px');
  });

  // A map moved between two arrangements of the page waits in a box of no
  // size for a frame (tableHosts.tsx). The stack was brought "onto" it, to
  // 0,0, and stayed in the map's top left corner once the map had its size.
  it('keeps a dragged stack where it was dropped while the map has no size', () => {
    const { stack, drag, resize } = renderInMap();
    drag(-300, 100);

    resize(0, 0);
    expect(stack.style.left).toBe('292px');
    expect(stack.style.top).toBe('156px');

    resize(800, 600);
    expect(stack.style.left).toBe('292px');
    expect(stack.style.top).toBe('156px');
  });

  // Where the GM dropped it is theirs, whatever the toolbar does.
  it('keeps a dragged stack where it was dropped when the toolbar wraps', () => {
    const { stack, drag, setBand } = renderInMap();
    drag(-300, 100);
    setBand({ bottom: 130, buttonsRight: 700, width: 800, wrapped: true });
    expect(stack.style.top).toBe('156px');
  });

  it('goes back to its corner on a double-click of the handle', () => {
    const { stack, handle, drag } = renderInMap();
    drag(-300, 100);
    fireEvent.doubleClick(handle);
    expect(stack.style.left).toBe('');
    expect(stack.style.right).toBe('16px');
    expect(stack.style.top).toBe('1rem');
  });

  // The double-click was the only way back, which a finger rarely lands.
  it('offers Reset position once moved, which puts it back in its corner as a double-click does', () => {
    const { stack, drag } = renderInMap();
    expect(screen.queryByRole('button', { name: 'Reset position' })).toBeNull();

    drag(-300, 100);
    fireEvent.click(screen.getByRole('button', { name: 'Reset position' }));

    expect(stack.style.left).toBe('');
    expect(stack.style.right).toBe('16px');
    expect(stack.style.top).toBe('1rem');
    expect(screen.queryByRole('button', { name: 'Reset position' })).toBeNull();
  });

  it('starts no drag from a button in the head', () => {
    const onClose = vi.fn();
    const { container } = render(<GmToolPanelContainer containerRef={createRef<HTMLDivElement>()}><Card onClose={onClose} /></GmToolPanelContainer>);
    const close = screen.getByRole('button', { name: 'Close' });
    fireEvent.pointerDown(close, { clientX: 500, clientY: 200, pointerId: 2 });
    fireEvent.pointerMove(close, { clientX: 400, clientY: 300, pointerId: 2 });
    fireEvent.pointerUp(close, { pointerId: 2 });
    fireEvent.click(close);
    expect((container.firstElementChild as HTMLElement).style.left).toBe('');
    expect(onClose).toHaveBeenCalled();
  });

  // The card's body scrolls, so the stack's own height says nothing of what the card holds.
  it('moves a card whose body is squeezed up to show the height it was dropped with', () => {
    const { stack, drag, setCover, setHeight } = renderInMap();
    drag(-300, 200);
    const body = stack.querySelector('[data-card-body]') as HTMLElement;
    Object.defineProperty(body, 'scrollHeight', { get: () => 204 });
    Object.defineProperty(body, 'clientHeight', { get: () => 0 });
    setHeight(96);
    setCover({ top: 0, right: 0, bottom: 200, left: 0 });

    expect(stack.style.top).toBe('100px');
  });

  // The Preview Player View button sits 5rem above the map's bottom edge; a
  // tall stack ran over it and hid the Lights panel's Place button behind it.
  it('stops above the Preview Player View button', () => {
    const { stack } = renderInMap();
    // The map's height less the stack's 1rem from the top and 8rem kept at
    // the bottom, never under 6rem; the style engine may fold the sum.
    expect(stack.style.maxHeight.replace(/\s+/g, '')).toMatch(/^max\(6rem,(calc\()?100%-(1rem-8rem|9rem)\)?\)$/);
  });

  // On the compact layout the dock at the map's foot holds Preview over the
  // details card, which 8rem did not leave room for.
  it('stops above the room it is told to leave below it', () => {
    const { container } = render(
      <GmToolPanelContainer containerRef={createRef<HTMLDivElement>()} roomBelow={218}><Card /></GmToolPanelContainer>
    );
    const maxHeight = (container.firstElementChild as HTMLElement).style.maxHeight.replace(/\s+/g, '');
    expect(maxHeight).toContain('218px');
    expect(maxHeight).not.toContain('8rem');
  });
});

// Hidden, the card stays mounted and keeps where it was dropped.
describe('a hidden card', () => {
  beforeAll(() => {
    HTMLElement.prototype.setPointerCapture = () => {};
  });

  it('is hidden and still mounted while hidden, what it holds kept', () => {
    const { container, rerender } = render(
      <GmToolPanelContainer containerRef={createRef<HTMLDivElement>()} hidden><Card /></GmToolPanelContainer>
    );
    const stack = container.firstElementChild as HTMLElement;
    expect(stack).toHaveAttribute('hidden');
    expect(screen.getByText('Mapmaker')).toBeInTheDocument();

    rerender(<GmToolPanelContainer containerRef={createRef<HTMLDivElement>()}><Card /></GmToolPanelContainer>);
    expect(stack).not.toHaveAttribute('hidden');
  });

  // Dragged up over the compact layout's band, it covered Map controls,
  // where Tools is.
  it('keeps a dragged stack under the least top it is given', () => {
    const { stack, drag } = renderInMap({ topLimit: 62 });
    drag(0, -500);
    expect(stack.style.top).toBe('62px');
  });

  it('leaves a hidden stack where it is, and brings it onto the map once shown', () => {
    const { stack, drag, resize, setHidden } = renderInMap();
    drag(0, 250);
    setHidden(true);
    resize(500, 400);
    expect(stack.style.left).toBe('592px');
    expect(stack.style.top).toBe('300px');

    setHidden(false);
    resize(500, 400);
    expect(stack.style.left).toBe('300px');
    expect(stack.style.top).toBe('100px');
  });
});

