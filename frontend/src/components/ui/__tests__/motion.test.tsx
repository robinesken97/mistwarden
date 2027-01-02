// Cards, menus and hints come and go (slideAway.ts): from the side they belong to, as an inert copy, and nothing stays behind.
import { act, render, screen } from '@testing-library/react';
import { StrictMode, useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import FloatingLayer from '../FloatingLayer';
import { cardMotion, glide, hintMotion, menuMotion, noticeMotion, tokenCardMotion, useMotionRef, type Motion } from '../slideAway';

type Run = { el: HTMLElement; frames: Keyframe[]; timing: KeyframeAnimationOptions; run: { onfinish: null | (() => void); playState: string } };
const runs: Run[] = [];
const ghosts = () => [...document.querySelectorAll<HTMLElement>('[data-window-leaving]')];
const finish = () => act(async () => { for (const { run } of runs) { run.playState = 'finished'; run.onfinish?.(); } });
const settle = () => act(async () => {});
const reduced = (on: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: on }));

beforeEach(() => {
  runs.length = 0;
  reduced(false);
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[], timing: KeyframeAnimationOptions) {
    const run = { onfinish: null, pause: () => {}, play: () => {}, cancel: () => {}, playState: 'running' };
    runs.push({ el: this, frames, timing, run });
    return run as unknown as Animation;
  } as typeof HTMLElement.prototype.animate;
});
afterEach(() => {
  delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
  vi.unstubAllGlobals();
});

const Menu = ({ open, side }: { open: boolean; side?: string }) => (
  <FloatingLayer>{open && <div role="menu" id="m" data-side={side}><input name="pick" /></div>}</FloatingLayer>
);

it.each([['bottom', '-0.25rem'], ['top', '0.25rem']])('moves a menu that opens to the %s 4 px from its button, in and out', async (side, by) => {
  const view = render(<Menu open side={side} />);
  await settle();
  expect(runs).toMatchObject([{ frames: [{ opacity: 0.01, transform: `translateY(${by})` }], timing: { duration: 120 } }]);
  await finish();
  await act(async () => view.rerender(<Menu open={false} side={side} />));
  expect(screen.queryByRole('menu')).toBeNull();
  const [ghost] = ghosts();
  expect(ghost.hasAttribute('inert')).toBe(true);
  expect(ghost.style.pointerEvents).toBe('none');
  // Nobody finds the copy for the real one.
  expect(ghost.id).toBe('');
  expect(ghost.querySelector('[name]')).toBeNull();
  expect(runs[1]).toMatchObject({ frames: [{ offset: 0 }, { offset: 1, opacity: 0.01, transform: `translateY(${by})` }], timing: { duration: 90 } });
  await finish();
  expect(ghosts()).toHaveLength(0);
});

it('leaves nothing behind after twelve times, closed mid-way or not', async () => {
  const view = render(<Menu open={false} />);
  const before = document.querySelectorAll('*').length;
  for (let i = 0; i < 12; i++) {
    await act(async () => view.rerender(<Menu open />));
    if (i % 2) await finish();
    await act(async () => view.rerender(<Menu open={false} />));
  }
  await finish();
  expect(document.querySelectorAll('*')).toHaveLength(before);
});

const Card = ({ open, move, words = '' }: { open: boolean; move: Motion; words?: string }) => {
  const own = useRef<HTMLDivElement>(null);
  const ref = useMotionRef(move, own);
  return <div data-testid="map">{open && <div ref={ref} data-testid="card">{words}</div>}</div>;
};

it('moves a card once, however often it is drawn, and under StrictMode', async () => {
  const view = render(<StrictMode><Card open move={cardMotion.above} /></StrictMode>);
  await settle();
  view.rerender(<StrictMode><Card open move={cardMotion.above} words="new" /></StrictMode>);
  await settle();
  expect(runs).toMatchObject([{ frames: [{ transform: 'translateY(-0.75rem)' }], timing: { duration: 180 } }]);
  expect(ghosts()).toHaveLength(0);
});

it('only fades a hint', async () => {
  render(<Card open move={hintMotion} />);
  await settle();
  expect(runs[0].frames).toEqual([{ offset: 0, opacity: 0.01 }]);
  expect(runs[0].timing.duration).toBe(90);
});

it('leaves no copy of a card whose page went with it', async () => {
  const view = render(<div><Card open move={cardMotion.below} /></div>);
  await settle();
  await act(async () => view.unmount());
  expect(ghosts()).toHaveLength(0);
});

it('comes and goes at once with reduced motion', async () => {
  reduced(true);
  const view = render(<Card open move={menuMotion} />);
  await settle();
  await act(async () => view.rerender(<Card open={false} move={menuMotion} />));
  expect(runs).toHaveLength(0);
  expect(ghosts()).toHaveLength(0);
});

it('puts the copy of a closing menu behind one that opens with the same press', async () => {
  const Two = ({ second }: { second: boolean }) => <FloatingLayer>{second ? <p key="b">b</p> : <p key="a">a</p>}</FloatingLayer>;
  const view = render(<Two second={false} />);
  await finish();
  await act(async () => view.rerender(<Two second />));
  const [ghost] = ghosts();
  expect(ghost.textContent).toBe('a');
  expect(ghost.compareDocumentPosition(screen.getByText('b'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  await finish();
  expect([...document.body.childNodes].filter((n) => n.nodeType === Node.COMMENT_NODE)).toHaveLength(0);
  await act(async () => view.unmount());
  await finish();
});

it.each([['seen', 120, 1], ['scrolled out', -80, 0]])('leaves a copy of a notice only where it was %s', async (_, top, copies) => {
  const host = document.body.appendChild(document.createElement('div'));
  host.innerHTML = '<div data-notice-host><div class="overflow-y-auto"><p></p></div></div>';
  const [stack, notice] = [host.querySelector('.overflow-y-auto')!, host.querySelector('p')!];
  stack.getBoundingClientRect = () => new DOMRect(0, 100, 300, 400);
  notice.getBoundingClientRect = () => new DOMRect(0, top, 300, 60);
  const end = noticeMotion(notice);
  await settle();
  end?.();
  notice.remove();
  await settle();
  expect(ghosts()).toHaveLength(copies);
  host.remove();
});

it('swaps one token card for the next without a movement', async () => {
  const At = ({ id }: { id: string }) => <div><p key={id} ref={tokenCardMotion} data-token-hover="">{id}</p></div>;
  const view = render(<At id="a" />);
  await finish();
  await act(async () => view.rerender(<At id="b" />));
  expect(ghosts()).toHaveLength(0);
  expect(runs.filter((r) => r.el.textContent === 'b')).toHaveLength(0);
  await act(async () => view.unmount());
});

it('glides what stays in a stack to its new place', () => {
  const stack = document.body.appendChild(document.createElement('div'));
  const [a, b] = [0, 1].map(() => stack.appendChild(document.createElement('p')));
  for (const el of [a, b]) Object.assign(el, { getAnimations: () => [], getBoundingClientRect: () => ({ top: 50 * [...stack.children].indexOf(el) }) });
  glide(stack, () => a.remove());
  expect(runs).toMatchObject([{ el: b, frames: [{ transform: 'translateY(50px)' }, { transform: 'none' }] }]);
  stack.remove();
});
