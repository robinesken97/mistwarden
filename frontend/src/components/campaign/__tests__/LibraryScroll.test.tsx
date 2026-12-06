/**
 * What every Library tab shares under its search row: the area that
 * scrolls, with Back to top once it is a screen down, and the search row's
 * "+" and import buttons.
 */

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { LibraryActions, LibraryScroll } from '../LibraryScroll';
import type { MenuAction } from '@/components/ui/menu';

function scrolled(area: HTMLElement, top: number, height = 400) {
  Object.defineProperty(area, 'clientHeight', { configurable: true, value: height });
  area.scrollTop = top;
  fireEvent.scroll(area);
}

describe('LibraryScroll', () => {
  it('shows Back to top only once scrolled past a screen, and scrolls to the top with it', () => {
    render(<LibraryScroll><p>Rows</p></LibraryScroll>);
    const area = screen.getByText('Rows').parentElement!;
    expect(screen.queryByRole('button', { name: 'Back to top' })).toBeNull();

    scrolled(area, 200);
    expect(screen.queryByRole('button', { name: 'Back to top' })).toBeNull();
    scrolled(area, 500);
    const toTop = screen.getByRole('button', { name: 'Back to top' });
    expect(toTop).toHaveAttribute('title', 'Back to top');

    const scrollTo = vi.spyOn(area, 'scrollTo');
    fireEvent.click(toTop);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    scrolled(area, 0);
    expect(screen.queryByRole('button', { name: 'Back to top' })).toBeNull();
  });

  it('keeps room under the last row for the button', () => {
    render(<LibraryScroll className="p-4"><p>Rows</p></LibraryScroll>);
    expect(screen.getByText('Rows').parentElement).toHaveClass('pb-16');
  });
});

const markdown: MenuAction = { kind: 'command', id: 'markdown', label: 'Import from Markdown', run: vi.fn() };
const srd: MenuAction = { kind: 'command', id: 'srd', label: 'Import SRD spells', run: vi.fn() };

describe('LibraryActions', () => {
  it('makes one at once with +, named and with a tooltip', () => {
    const run = vi.fn();
    render(<LibraryActions add={{ label: 'New spell', run }} />);
    const add = screen.getByRole('button', { name: 'New spell' });
    expect(add).toHaveAttribute('title', 'New spell');
    fireEvent.click(add);
    expect(run).toHaveBeenCalledWith(add);
    expect(screen.queryByRole('button', { name: /Import/ })).toBeNull();
  });

  it("starts a tab's one import at once", () => {
    render(<LibraryActions imports={[markdown]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import from Markdown' }));
    expect(markdown.run).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens a menu of several imports', () => {
    render(<LibraryActions imports={[srd, markdown]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const menu = screen.getByRole('menu', { name: 'Import' });
    expect(within(menu).getAllByRole('menuitem').map((r) => r.textContent)).toEqual(['Import SRD spells', 'Import from Markdown']);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Import SRD spells' }));
    expect(srd.run).toHaveBeenCalledTimes(1);
  });

  it('draws nothing for a reader who may do neither', () => {
    const { container } = render(<LibraryActions />);
    expect(container).toBeEmptyDOMElement();
  });
});
