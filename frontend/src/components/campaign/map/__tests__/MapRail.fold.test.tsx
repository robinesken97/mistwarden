import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Circle } from 'lucide-react';
import { MapRail, RailCell, RailSlide, useRailSlide } from '../MapRail';

// jsdom has no Web Animations: each call is held here and ended by hand.
const runs: { onfinish: (() => void) | null }[] = [];
const reduced = (on: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: on && query.includes('reduce') }));
const noop = () => {};
const rail = (folded: boolean) => (
  <MapRail folded={folded} onFold={noop} twoColumns={false} gm={[]} view={[]}
    tools={[<RailCell key="a" label="Measure" icon={Circle} onClick={noop} />, <RailCell key="b" label="Ping" icon={Circle} pressed onClick={noop} />]} />
);
const cell = (name: string) => screen.queryByRole('button', { name, hidden: true });

beforeEach(() => {
  runs.length = 0;
  reduced(false);
  Object.assign(HTMLElement.prototype, { animate: () => { const run = { onfinish: null, cancel: noop, playState: 'running' }; runs.push(run); return run; } });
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
    view.rerender(rail(false));
    expect(cell('Measure')!.closest('[inert]')).toBeNull();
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

  it('goes at once with reduced motion', () => {
    reduced(true);
    const view = render(<Cards open="Grid" />);
    view.rerender(<Cards open={null} />);
    expect(box()).toBeNull();
  });
});
