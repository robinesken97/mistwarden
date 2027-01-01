// A big window comes and goes with the panels' movement; what goes is an inert copy.
import { act, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { windowMotion } from '../slideAway';

const runs: { el: Element; frames: Keyframe[]; run: { onfinish: null | (() => void) } }[] = [];
const Window = ({ open }: { open: boolean }) => (open ? <div ref={windowMotion} data-win=""><p>Settings</p></div> : null);
const reduced = (on: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: on }));
const windows = () => document.querySelectorAll('[data-win]');

beforeEach(() => {
  runs.length = 0;
  reduced(false);
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    const run = { onfinish: null, pause: () => {}, play: () => {}, playState: 'paused' };
    runs.push({ el: this, frames, run });
    return run as unknown as Animation;
  } as typeof HTMLElement.prototype.animate;
});
afterEach(() => {
  delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('windowMotion', () => {
  it('comes in, and leaves an inert copy that goes once it has faded', async () => {
    const view = render(<Window open />);
    expect(runs.map((r) => r.frames[r.frames.length - 1])).toEqual([{ opacity: 1 }, { transform: 'none' }]);
    await act(async () => view.rerender(<Window open={false} />));
    expect(windows()).toHaveLength(1);
    const ghost = windows()[0] as HTMLElement;
    expect(ghost.hasAttribute('inert')).toBe(true);
    expect(ghost.style.pointerEvents).toBe('none');
    expect(ghost.textContent).toBe('Settings');
    act(() => { runs.filter((r) => r.el === ghost).forEach((r) => r.run.onfinish?.()); });
    expect(windows()).toHaveLength(0);
  });

  it('makes no copy while the window stays, as StrictMode re-attaches it', async () => {
    const view = render(<StrictMode><Window open /></StrictMode>);
    await act(async () => {});
    expect(windows()).toHaveLength(1);
    // Gone while the stubs are still there.
    await act(async () => view.unmount());
  });

  it('comes and goes at once with reduced motion', async () => {
    reduced(true);
    const view = render(<Window open />);
    await act(async () => view.rerender(<Window open={false} />));
    expect(runs).toHaveLength(0);
    expect(windows()).toHaveLength(0);
  });
});
