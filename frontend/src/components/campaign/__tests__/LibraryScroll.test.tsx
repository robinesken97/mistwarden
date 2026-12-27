/**
 * What every Library tab shares under its search row: the area that
 * scrolls, with Back to top once it is a screen down, and the search row's
 * "+" and import buttons.
 */

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Library } from 'lucide-react';
import { type ReactNode } from 'react';
import { LibraryActions, LibraryScroll } from '../LibraryScroll';
import SlideOver, { InPanelContext, PanelTabsContext, SlideOverHeader } from '@/components/ui/SlideOver';
import { LayoutProvider } from '@/contexts/LayoutContext';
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

  it('scrolls its head away with the rows, then offers the way back and gives the head the focus', () => {
    render(<LibraryScroll head={<input aria-label="Search spells" />}><p>Rows</p></LibraryScroll>);
    const area = screen.getByText('Rows').parentElement!;
    const head = screen.getByRole('textbox', { name: 'Search spells' }).parentElement!;
    expect(head.parentElement).toBe(area);
    Object.defineProperty(head, 'offsetHeight', { configurable: true, value: 137 });

    // Not there, and so not in the tab order, while any of the head still shows.
    scrolled(area, 136);
    expect(screen.queryByRole('button', { name: 'Back to top' })).toBeNull();
    scrolled(area, 137);
    const scrollTo = vi.spyOn(area, 'scrollTo');
    fireEvent.click(screen.getByRole('button', { name: 'Back to top' }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    // The head's row, not the field: a finger raises no keyboard.
    expect(document.activeElement).toBe(head);
    expect(screen.getByRole('group', { name: 'Search and filters' })).toBe(head);
  });

  it('goes to the top at once where motion is reduced', () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    try {
      render(<LibraryScroll><p>Rows</p></LibraryScroll>);
      const area = screen.getByText('Rows').parentElement!;
      scrolled(area, 500);
      const scrollTo = vi.spyOn(area, 'scrollTo');
      fireEvent.click(screen.getByRole('button', { name: 'Back to top' }));
      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
    } finally {
      window.matchMedia = matchMedia;
    }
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

describe('the panel header on a scrolling list', () => {
  let frames: FrameRequestCallback[] = [];
  const flush = () => act(() => { const queued = frames; frames = []; queued.forEach((f) => f(0)); });

  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  function panel(compact: boolean) {
    const { container } = render(
      <LayoutProvider compact={compact}>
        <InPanelContext.Provider value>
          <SlideOver open onClose={() => {}}>
            <PanelTabsContext.Provider value={{ title: 'Library', subtitle: 'Yours', icon: Library, tabs: <p>Tiles</p> }}>
              <SlideOverHeader title="Library" />
            </PanelTabsContext.Provider>
            <LibraryScroll><p>Rows</p></LibraryScroll>
          </SlideOver>
        </InPanelContext.Provider>
      </LayoutProvider>,
    );
    const area = screen.getByText('Rows').parentElement!;
    const header = container.querySelector('[data-panel-header]') as HTMLElement;
    return { area, header };
  }
  /** One scroll event, then the frame it is handled in; the list is 2,000 px long in a 400 px window. */
  function scrollTo(area: HTMLElement, top: number, height = 2000) {
    Object.defineProperty(area, 'clientHeight', { configurable: true, value: 400 });
    Object.defineProperty(area, 'scrollHeight', { configurable: true, value: height });
    area.scrollTop = top;
    fireEvent.scroll(area);
    flush();
  }

  it('slides up while the list is scrolled down on a compact layout, and returns on the first scroll up', () => {
    const { area, header } = panel(true);
    expect(header).not.toHaveAttribute('data-collapsed');
    expect(header.firstElementChild).not.toHaveClass('-translate-y-full');

    scrollTo(area, 100);
    scrollTo(area, 300);
    expect(header).toHaveAttribute('data-collapsed');
    expect(header.firstElementChild).toHaveClass('-translate-y-full', 'opacity-0');
    expect(header).toHaveAttribute('inert');

    // A finger's wobble is not a scroll up.
    scrollTo(area, 296);
    expect(header).toHaveAttribute('data-collapsed');
    scrollTo(area, 400);
    scrollTo(area, 380);
    expect(header).not.toHaveAttribute('data-collapsed');
    expect(header).not.toHaveAttribute('inert');
  });

  it('starts 4 px under a phone sheet’s handle, so its tile stands 16 px from the card’s edge', () => {
    expect(panel(true).header.querySelector('.border-b')).toHaveClass('pt-1');
    cleanup();
    expect(panel(false).header.querySelector('.border-b')).not.toHaveClass('pt-1');
  });

  it('slides over a list that keeps its place and its height', () => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.hasAttribute('data-panel-header') ? 120 : 0; });
    try {
      const { area, header } = panel(true);
      const place = () => [area.parentElement!.style.marginTop, area.style.paddingTop];
      expect(place()).toEqual(['-120px', 'calc(120px + var(--list-top, 0px))']);
      expect(area.style.getPropertyValue('--under-head')).toBe('120px');
      scrollTo(area, 300);
      expect(header).toHaveAttribute('data-collapsed');
      expect(place()).toEqual(['-120px', 'calc(120px + var(--list-top, 0px))']);
      expect(area.style.getPropertyValue('--under-head')).toBe('0px');
      cleanup();
      expect(panel(false).area.parentElement!.style.marginTop).toBe('');
    } finally {
      height.mockRestore();
    }
  });

  it('stays with its rows below it while a message stands between, and reaches a list one box further in', () => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.hasAttribute('data-panel-header') ? 120 : this.role === 'status' ? 20 : 0; });
    const drawn = (between: ReactNode) => (
      <LayoutProvider compact>
        <InPanelContext.Provider value>
          <SlideOver open onClose={() => {}}>
            <PanelTabsContext.Provider value={{ title: 'Library', subtitle: 'Yours', icon: Library, tabs: null }}><SlideOverHeader title="Library" /></PanelTabsContext.Provider>
            <div>{between}<LibraryScroll><p>Rows</p></LibraryScroll></div>
          </SlideOver>
        </InPanelContext.Provider>
      </LayoutProvider>
    );
    try {
      const { container, rerender } = render(drawn(null));
      const area = screen.getByText('Rows').parentElement!;
      const header = container.querySelector('[data-panel-header]') as HTMLElement;
      expect(area.parentElement!.style.marginTop).toBe('-120px');
      scrollTo(area, 300);
      expect(header).toHaveAttribute('data-collapsed');
      rerender(drawn(<p role="status">Imported 3 spells.</p>));
      expect(area.parentElement!.style.marginTop).toBe('');
      expect(header).not.toHaveAttribute('data-collapsed');
      scrollTo(area, 600);
      expect(header).not.toHaveAttribute('data-collapsed');
    } finally {
      height.mockRestore();
    }
  });

  it('returns at the top of the list', () => {
    const { area, header } = panel(true);
    scrollTo(area, 300);
    expect(header).toHaveAttribute('data-collapsed');
    scrollTo(area, 0);
    expect(header).not.toHaveAttribute('data-collapsed');
  });

  it('stays where the list is near its top, or too short to be worth it', () => {
    const { area, header } = panel(true);
    scrollTo(area, 30);
    expect(header).not.toHaveAttribute('data-collapsed');
    scrollTo(area, 300, 600);
    expect(header).not.toHaveAttribute('data-collapsed');
  });

  it('does not slide away on the wide layout, whose panel has the height', () => {
    const { area, header } = panel(false);
    scrollTo(area, 300);
    scrollTo(area, 600);
    expect(header).not.toHaveAttribute('data-collapsed');
  });

  it('handles a burst of scroll events once per frame', () => {
    const { area } = panel(true);
    fireEvent.scroll(area);
    fireEvent.scroll(area);
    fireEvent.scroll(area);
    expect(frames).toHaveLength(1);
  });

  it('is shown and hidden at once, with no transition, where motion is reduced', () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    try {
      const { area, header } = panel(true);
      expect(header.innerHTML).not.toMatch(/transition-\[translate/);
      scrollTo(area, 300);
      expect(header).toHaveAttribute('data-collapsed');
      expect(header.innerHTML).not.toMatch(/transition-\[translate/);
    } finally {
      window.matchMedia = matchMedia;
    }
    cleanup();
    const { header } = panel(true);
    expect(header.firstElementChild!.className).toMatch(/transition-\[translate,opacity\]/);
  });
});

describe('a folded header never stays hidden with nothing to scroll it back', () => {
  let frames: FrameRequestCallback[] = [];
  const flush = () => act(() => { const queued = frames; frames = []; queued.forEach((f) => f(0)); });
  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  /** One Library panel, as the campaign page mounts them: always there, drawn while `open`. */
  function Panel({ name, open, list = true, children = 'Rows' }: { name: string; open: boolean; list?: boolean; children?: ReactNode }) {
    return (
      <SlideOver open={open} onClose={() => {}}>
        <PanelTabsContext.Provider value={{ title: name, subtitle: 'Yours', icon: Library, tabs: <p>Tiles {name}</p> }}>
          <SlideOverHeader title={name} />
        </PanelTabsContext.Provider>
        {list ? <LibraryScroll><p data-rows={name}>{children}</p></LibraryScroll> : <p>No list</p>}
      </SlideOver>
    );
  }
  const Page = ({ compact = true, ...props }: { compact?: boolean; a: boolean; b: boolean; aRows?: ReactNode; bList?: boolean }) => (
    <LayoutProvider compact={compact}>
      <InPanelContext.Provider value>
        <Panel name="Spells" open={props.a}>{props.aRows ?? 'Rows'}</Panel>
        <Panel name="Creatures" open={props.b} list={props.bList ?? true} />
      </InPanelContext.Provider>
    </LayoutProvider>
  );
  const header = (name: string) => screen.getByText(`Tiles ${name}`).closest('[data-panel-header]') as HTMLElement;
  function fold(top = 300, scrollHeight = 2000) {
    const area = document.querySelector('[data-rows="Spells"]')!.parentElement!;
    Object.defineProperty(area, 'clientHeight', { configurable: true, value: 400 });
    Object.defineProperty(area, 'scrollHeight', { configurable: true, value: scrollHeight });
    area.scrollTop = top;
    fireEvent.scroll(area);
    flush();
    return area;
  }

  it('shows the next panel whole after a tab switch, and the first whole when it is reopened', () => {
    const { rerender } = render(<Page a b={false} />);
    fold();
    expect(header('Spells')).toHaveAttribute('data-collapsed');

    rerender(<Page a={false} b />);
    expect(header('Creatures')).not.toHaveAttribute('data-collapsed');
    expect(header('Creatures')).not.toHaveAttribute('inert');

    rerender(<Page a b={false} />);
    expect(header('Spells')).not.toHaveAttribute('data-collapsed');
    expect(header('Spells')).not.toHaveAttribute('inert');
  });

  it('unfolds when the panel is closed and opened again', () => {
    const { rerender } = render(<Page a b={false} />);
    fold();
    rerender(<Page a={false} b={false} />);
    rerender(<Page a b={false} />);
    expect(header('Spells')).not.toHaveAttribute('data-collapsed');
  });

  it('unfolds when a search or filter leaves too few rows to scroll', () => {
    const { rerender } = render(<Page a b={false} />);
    const area = fold();
    expect(header('Spells')).toHaveAttribute('data-collapsed');

    // Two rows: the list is as tall as its window.
    Object.defineProperty(area, 'scrollHeight', { configurable: true, value: 300 });
    rerender(<Page a b={false} aRows="Two rows" />);
    expect(header('Spells')).not.toHaveAttribute('data-collapsed');
  });

  it('unfolds when the list goes and a form takes its place', () => {
    const { rerender } = render(<Page a b={false} />);
    fold();
    rerender(
      <LayoutProvider compact>
        <InPanelContext.Provider value>
          <Panel name="Spells" open list={false} />
        </InPanelContext.Provider>
      </LayoutProvider>,
    );
    expect(header('Spells')).not.toHaveAttribute('data-collapsed');
  });

  it('never folds a panel without a scrolling list, nor on the wide layout', () => {
    const { rerender } = render(<Page a={false} b bList={false} />);
    expect(header('Creatures')).not.toHaveAttribute('data-collapsed');

    rerender(<Page compact={false} a b={false} />);
    fold(600);
    expect(header('Spells')).not.toHaveAttribute('data-collapsed');
  });

  it('unfolds when the layout turns wide while folded', () => {
    const { rerender } = render(<Page a b={false} />);
    fold();
    rerender(<Page compact={false} a b={false} />);
    expect(header('Spells')).not.toHaveAttribute('data-collapsed');
  });
});
