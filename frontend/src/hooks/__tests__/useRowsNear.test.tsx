// Added for Mistwarden on 2027-01-01.
/** A long list draws its first rows, more as its end comes near, and starts again when it becomes another list. */

import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paint } from '@/utils/afterPaint';
import { firstRows, ROWS_AT_ONCE, sharedRows, useRowsNear } from '@/hooks/useRowsNear';

/** The observers still watching; `near` says to them that the end is close. */
const watching = new Set<{ near: () => void; root: Element | null; margin?: string }>();
class Observer {
  private readonly entry: { near: () => void; root: Element | null; margin?: string };
  constructor(tell: (entries: Array<{ isIntersecting: boolean }>) => void, options: { root: Element | null; rootMargin?: string }) {
    this.entry = { near: () => tell([{ isIntersecting: true }]), root: options.root, margin: options.rootMargin };
  }
  observe() { watching.add(this.entry); }
  disconnect() { watching.delete(this.entry); }
}
const reachEnd = () => act(async () => { for (const w of [...watching]) w.near(); });

function List({ total, of }: { total: number; of: string }) {
  const { drawn, end } = useRowsNear(total, of);
  return (
    <div data-testid="scroller" style={{ overflowY: 'auto' }}>
      {Array.from({ length: drawn }, (_, i) => <p key={i}>row</p>)}
      {drawn < total && <div ref={end} />}
    </div>
  );
}
const rows = () => screen.queryAllByText('row').length;

describe('useRowsNear', () => {
  beforeEach(() => vi.stubGlobal('IntersectionObserver', Observer));
  afterEach(() => { vi.unstubAllGlobals(); watching.clear(); });

  it('draws the first rows, and more each time the end comes near, until all are there', async () => {
    render(<List total={firstRows() + ROWS_AT_ONCE + 10} of="a" />);
    expect(rows()).toBe(firstRows());
    expect([...watching].map((w) => w.root)).toEqual([screen.getByTestId('scroller')]);
    await reachEnd();
    expect(rows()).toBe(firstRows() + ROWS_AT_ONCE);
    await reachEnd();
    expect(rows()).toBe(firstRows() + ROWS_AT_ONCE + 10);
    expect(watching.size).toBe(0);
  });

  // One wheel or flick went past the end of the first rows, stopped there, and was then carried along with that end.
  it('draws further ahead than a strong flick goes at once', () => {
    render(<List total={500} of="a" />);
    expect([...watching].map((w) => parseInt(w.margin ?? '0', 10))).toEqual([3000]);
  });

  it('keeps its place when the same list is read again, and starts again as another one', async () => {
    const { rerender } = render(<List total={500} of="a" />);
    await reachEnd();
    rerender(<List total={499} of="a" />);
    expect(rows()).toBe(firstRows() + ROWS_AT_ONCE);
    rerender(<List total={400} of="b" />);
    expect(rows()).toBe(firstRows());
    rerender(<List total={3} of="c" />);
    expect(rows()).toBe(3);
  });

  it('draws what stands under the screen only once nobody types', async () => {
    vi.useFakeTimers();
    paint.waits = true;
    try {
      const { rerender } = render(<List total={500} of="a" />);
      expect(watching.size).toBe(1);
      for (const of of ['ab', 'abc']) {
        rerender(<List total={400} of={of} />);
        await act(async () => { vi.advanceTimersByTime(100); });
        expect(watching.size).toBe(0);
      }
      await act(async () => { vi.advanceTimersByTime(200); });
      expect(watching.size).toBe(1);
      await reachEnd();
      expect(rows()).toBe(firstRows() + ROWS_AT_ONCE);
    } finally {
      paint.waits = false;
      vi.useRealTimers();
    }
  });

  it('draws every row where the browser cannot tell what is on screen', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<List total={300} of="a" />);
    expect(rows()).toBe(300);
  });
});

describe('sharedRows', () => {
  it('gives the folders their rows in order until the count is used up, and says when rows are left out', () => {
    const { take, more } = sharedRows(5);
    expect(take([1, 2, 3])).toEqual([1, 2, 3]);
    expect(more()).toBe(false);
    expect(take([4, 5, 6])).toEqual([4, 5]);
    expect(take([7])).toEqual([]);
    expect(more()).toBe(true);
  });

  it('gives every row where all are drawn', () => {
    const { take, more } = sharedRows(Infinity);
    expect(take([1, 2])).toEqual([1, 2]);
    expect(more()).toBe(false);
  });
});
