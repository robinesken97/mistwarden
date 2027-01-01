// A big window comes and goes with the panels' movement; what goes is an inert copy.
import { act, render } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { windowMotion } from '../slideAway';
import settingsLayer from '../../campaign/CampaignSettingsLayer.tsx?raw';
import editor from '../../character/CharacterSheetEditorModal.tsx?raw';
import viewer from '../../character/CharacterSheetViewerModal.tsx?raw';
import stepFrame from '../../character/StepFrame.tsx?raw';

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

  it('keeps what a portal put inside it, and the scrolling of what stands after', async () => {
    // jsdom scrolls nothing: a stand-in that remembers.
    const tops = new WeakMap<Element, number>();
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', { configurable: true, get() { return tops.get(this as Element) ?? 0; }, set(v: number) { tops.set(this as Element, v); } });
    const Portalled = ({ open }: { open: boolean }) => {
      const [foot, setFoot] = useState<HTMLElement | null>(null);
      return open ? <div ref={windowMotion} data-win=""><div><div ref={setFoot} />{foot && createPortal(<><button>Equip</button><b>x</b></>, foot)}<ul>list</ul></div></div> : null;
    };
    const view = render(<Portalled open />);
    document.querySelector('ul')!.scrollTop = 40;
    await act(async () => view.rerender(<Portalled open={false} />));
    const ghost = windows()[0] as HTMLElement;
    expect(ghost.textContent).toBe('Equipxlist');
    expect(ghost.querySelector('ul')!.scrollTop).toBe(40);
    act(() => { runs.filter((r) => r.el === ghost).forEach((r) => r.run.onfinish?.()); });
    expect(windows()).toHaveLength(0);
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTop;
  });

  // Text, not a render: each of these needs its own server mocks to stand.
  it.each(Object.entries({
    'campaign settings': settingsLayer, 'sheet viewer': viewer, 'sheet editor': editor, 'builder and level-up': stepFrame,
  }))('moves the %s', (_, source) => {
    expect(source).toContain('ref={windowMotion}');
  });

  it('comes and goes at once with reduced motion', async () => {
    reduced(true);
    const view = render(<Window open />);
    await act(async () => view.rerender(<Window open={false} />));
    expect(runs).toHaveLength(0);
    expect(windows()).toHaveLength(0);
  });
});
