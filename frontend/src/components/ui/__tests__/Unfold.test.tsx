import { render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Unfold from '../Unfold';

// jsdom has no Web Animations: each call is held here and ended by hand.
const runs: { to: number; onfinish: (() => void) | null; cancelled: boolean }[] = [];
const animate = vi.fn((frames: Keyframe[]) => {
  const run = { to: parseFloat(String(frames[1].height)), onfinish: null as (() => void) | null, cancelled: false, playState: 'running', cancel() { this.cancelled = true; } };
  runs.push(run);
  return run;
});
const finish = () => act(() => runs[runs.length - 1].onfinish!());
const reduced = (on: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: on && query.includes('reduce') }));
const ui = (open: boolean, text = 'Inside') => <Unfold open={open}><button type="button">{text}</button></Unfold>;

beforeEach(() => {
  runs.length = 0;
  animate.mockClear();
  reduced(false);
  Object.assign(HTMLElement.prototype, { animate });
});
afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
  vi.unstubAllGlobals();
});

describe('Unfold', () => {
  it('holds nothing while shut and opens with one movement', () => {
    const view = render(ui(false));
    expect(screen.queryByRole('button')).toBeNull();
    view.rerender(ui(true));
    expect(screen.getByRole('button')).toBeTruthy();
    expect(animate).toHaveBeenCalledTimes(1);
    const box = screen.getByRole('button').closest('[data-unfold]')!;
    expect(box.hasAttribute('data-unfolding')).toBe(true);
    finish();
    expect(box.hasAttribute('data-unfolding')).toBe(false);
  });

  it('does not move what is open from the start', () => {
    render(ui(true));
    expect(animate).not.toHaveBeenCalled();
  });

  it('keeps what it showed, out of reach, until it has closed', () => {
    const view = render(ui(true));
    view.rerender(ui(false, 'Something else'));
    const button = screen.getByText('Inside');
    expect(button.closest('[inert]')).toBeTruthy();
    expect(screen.queryByText('Something else')).toBeNull();
    expect(runs[0].to).toBe(0);
    finish();
    expect(screen.queryByText('Inside')).toBeNull();
  });

  it('turns round when pressed again while closing', () => {
    const view = render(ui(true));
    view.rerender(ui(false));
    view.rerender(ui(true));
    expect(runs[0].cancelled).toBe(true);
    expect(screen.getByRole('button').closest('[inert]')).toBeNull();
    finish();
    expect(screen.getByRole('button')).toBeTruthy();
  });

  it("opens and closes a parent's gap along with itself", () => {
    const inParent = (open: boolean) => <div style={{ rowGap: '12px' }}><span />{ui(open)}</div>;
    const view = render(inParent(false));
    view.rerender(inParent(true));
    expect(animate.mock.calls[0][0].map((f) => f.marginBottom)).toEqual(['-12px', '0px']);
    view.rerender(inParent(false));
    expect(animate.mock.calls[1][0][1].marginBottom).toBe('-12px');
  });

  it('stands as a column of the same gap in a column, and only there', () => {
    const view = render(<div style={{ display: 'flex', flexDirection: 'column' }}>{ui(true)}</div>);
    expect(screen.getByRole('button').closest('[data-unfold]')!.hasAttribute('data-column')).toBe(true);
    view.unmount();
    render(<div>{ui(true)}</div>);
    expect(screen.getByRole('button').closest('[data-unfold]')!.hasAttribute('data-column')).toBe(false);
  });

  it('follows late content, but leaves a row opened inside to move on its own', () => {
    const watchers: (() => void)[] = [];
    vi.stubGlobal('ResizeObserver', class { constructor(changed: () => void) { watchers.push(changed); } observe() {} disconnect() {} });
    let height = 100;
    const measured = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ height }) as DOMRect);
    const nested = (open: boolean) => <Unfold open>{ui(open)}</Unfold>;
    const view = render(nested(false));
    view.rerender(nested(true));
    expect(animate).toHaveBeenCalledTimes(1);
    height = 140;
    watchers[0]();
    expect(animate).toHaveBeenCalledTimes(1);
    finish();
    height = 160;
    watchers[0]();
    expect(animate).toHaveBeenCalledTimes(2);
    measured.mockRestore();
  });

  it('does not move at all for reduced motion', () => {
    reduced(true);
    const view = render(ui(false));
    view.rerender(ui(true));
    expect(screen.getByRole('button')).toBeTruthy();
    view.rerender(ui(false));
    expect(screen.queryByRole('button')).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });
});
