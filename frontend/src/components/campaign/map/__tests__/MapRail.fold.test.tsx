import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Circle } from 'lucide-react';
import { useTableChrome } from '@/stores/tableChromeStore';
import { MapRail, RailCell, RailHint, RailSlide, useRailSlide } from '../MapRail';

// jsdom has no Web Animations: each call is held here and ended by hand.
const runs: { onfinish: (() => void) | null }[] = [];
const reverse = vi.fn();
const reduced = (on: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: on && query.includes('reduce') }));
const noop = () => {};
const rail = (folded: boolean) => (
  <MapRail folded={folded} onFold={noop} twoColumns={false} gm={[]} view={[]}
    tools={[<RailCell key="a" label="Measure" icon={Circle} onClick={noop} />, <RailCell key="b" label="Ping" icon={Circle} pressed onClick={noop} />]} />
);
const cell = (name: string) => screen.queryByRole('button', { name, hidden: true });

beforeEach(() => {
  runs.length = 0;
  reverse.mockClear();
  reduced(false);
  Object.assign(HTMLElement.prototype, { animate: () => { const run = { onfinish: null, cancel: noop, reverse }; runs.push(run); return run; } });
});
afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the rail folding', () => {
  it('keeps a cell, out of reach, until it has closed; the tool that is on stays', () => {
    const view = render(rail(false));
    view.rerender(rail(true));
    expect(cell('Measure')!.closest('[inert]')).toBeTruthy();
    expect(cell('Ping')!.closest('[inert]')).toBeNull();
    act(() => runs.forEach((r) => r.onfinish?.()));
    expect(cell('Measure')).toBeNull();
    expect(cell('Ping')).toBeTruthy();
  });

  it('turns round when pressed again half way', () => {
    const view = render(rail(false));
    view.rerender(rail(true));
    expect(cell('Measure')!.closest('[inert]')).toBeTruthy();
    const running = runs.length;
    view.rerender(rail(false));
    expect(cell('Measure')!.closest('[inert]')).toBeNull();
    expect(reverse).toHaveBeenCalledTimes(running);
    expect(runs).toHaveLength(running);
  });

  it('keeps the line under the fold cell while a cell stays, and not without one', () => {
    reduced(true);
    const view = render(rail(true));
    const lines = () => Array.from(document.querySelectorAll('[data-rail-item="line"]:not([data-out])'));
    expect(lines()).toHaveLength(1);
    view.rerender(<MapRail folded onFold={noop} twoColumns={false} gm={[]} view={[]} tools={[<RailCell key="a" label="Measure" icon={Circle} onClick={noop} />]} />);
    expect(lines()).toHaveLength(0);
  });

  it('hands the keys to the fold cell when the focused cell goes', () => {
    reduced(true);
    const view = render(rail(true));
    act(() => { (cell('Ping') as HTMLButtonElement).focus(); });
    view.rerender(<MapRail folded onFold={noop} twoColumns={false} gm={[]} view={[]} tools={[<RailCell key="b" label="Ping" icon={Circle} pressed={false} onClick={noop} />]} />);
    expect(document.activeElement).toBe(cell('Show tools'));
  });

  it('folds at once with reduced motion', () => {
    reduced(true);
    const view = render(rail(false));
    view.rerender(rail(true));
    expect(cell('Measure')).toBeNull();
  });
});

function Cards({ open }: { open: string | null }) {
  const { leaving, fresh } = useRailSlide(open);
  const shown = open ?? leaving;
  return shown && <RailSlide key={shown} from="rail" fresh={fresh} leaving={!open}><button type="button">{open}</button></RailSlide>;
}
const box = () => document.querySelector('[data-rail-slide]');

describe('a rail card coming and going', () => {
  it('slides in from nothing, and leaves showing what it showed, out of reach', () => {
    vi.useFakeTimers();
    const view = render(<Cards open={null} />);
    view.rerender(<Cards open="Grid" />);
    expect(box()!.className).toContain('starting:translate-x-2');
    view.rerender(<Cards open={null} />);
    expect(box()).toHaveTextContent('Grid');
    expect(box()).toHaveAttribute('inert');
    act(() => { vi.advanceTimersByTime(180); });
    expect(box()).toBeNull();
  });

  it('does not slide again from one card to another', () => {
    const view = render(<Cards open="Draw" />);
    view.rerender(<Cards open="Grid" />);
    expect(box()!.className).not.toContain('starting:');
  });

  it('marks the page while it stands, not while it leaves', () => {
    const marked = () => document.body.hasAttribute('data-rail-card');
    const view = render(<Cards open="Draw" />);
    view.rerender(<Cards open="Grid" />);
    expect(marked()).toBe(true);
    view.rerender(<Cards open={null} />);
    expect(box()).toHaveAttribute('data-rail-slide', 'out');
    expect(marked()).toBe(false);
  });
});

describe('the hint beside the rail', () => {
  it('waits while a card, the strip or a notice is up', () => {
    render(<RailHint onDismiss={() => {}} />);
    const hint = () => screen.queryByText('Press and hold for names.');
    expect(hint()).not.toBeNull();
    for (const over of [{ waiting: 1 }, { stripRoom: 86 }, { toastRoom: 62 }, { toastWaits: true }]) {
      act(() => useTableChrome.setState(over));
      expect(hint()).toBeNull();
      act(() => useTableChrome.setState({ waiting: 0, stripRoom: 0, toastRoom: 0, toastWaits: false }));
    }
    expect(hint()).not.toBeNull();
  });

  it('goes at once with reduced motion', () => {
    reduced(true);
    const view = render(<Cards open="Grid" />);
    view.rerender(<Cards open={null} />);
    expect(box()).toBeNull();
  });
});
