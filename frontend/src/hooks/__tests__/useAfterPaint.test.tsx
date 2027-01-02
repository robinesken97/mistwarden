// Added for Mistwarden on 2027-01-01.
/** What waits for a frame to be on the screen (utils/afterPaint.ts): the pressed state first, the content after it. */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import Later from '@/components/ui/Later';
import { afterPaint, paint } from '@/utils/afterPaint';
import { useAfterPaint, useShowsFirst } from '../useAfterPaint';

let frames: FrameRequestCallback[] = [];
/** One frame drawn, and the message sent from it read. */
const frame = () => act(async () => {
  const due = frames;
  frames = [];
  due.forEach((run) => run(0));
  await new Promise((done) => setTimeout(done, 20));
});

beforeEach(() => {
  paint.waits = true;
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
});
afterEach(async () => { await frame(); cleanup(); paint.waits = false; vi.unstubAllGlobals(); });

it('gives the content its new value a frame after the bar', async () => {
  const Tabs = ({ tab }: { tab: string }) => <p>{`bar ${tab}, content ${useAfterPaint(tab)}`}</p>;
  const { container, rerender } = render(<Tabs tab="a" />);
  expect(container.textContent).toBe('bar a, content a');
  rerender(<Tabs tab="b" />);
  expect(container.textContent).toBe('bar b, content a');
  // Pressed on before the frame: the one between is never drawn.
  rerender(<Tabs tab="c" />);
  await frame();
  expect(container.textContent).toBe('bar c, content c');
});

it('shows a press first and then does it, once', async () => {
  const done = vi.fn();
  function Tool() {
    const [on, setOn] = useState(false);
    const [turned, press] = useShowsFirst(false);
    return <button aria-pressed={turned ? !on : on} onClick={() => press(true, () => { done(); setOn(!on); })}>Measure</button>;
  }
  render(<Tool />);
  const tool = screen.getByRole('button');
  act(() => tool.click());
  expect(tool).toHaveAttribute('aria-pressed', 'true');
  expect(done).not.toHaveBeenCalled();
  await frame();
  expect(done).toHaveBeenCalledOnce();
  expect(tool).toHaveAttribute('aria-pressed', 'true');
});

it('runs what waits together, and nothing taken back', async () => {
  const ran: string[] = [];
  afterPaint(() => ran.push('a'));
  afterPaint(() => ran.push('b'))();
  afterPaint(() => ran.push('c'));
  expect(frames).toHaveLength(1);
  await frame();
  expect(ran).toEqual(['a', 'c']);
});

it('runs without a frame on a page that is not shown', async () => {
  const ran = vi.fn();
  afterPaint(ran);
  await act(async () => { await new Promise((done) => setTimeout(done, 260)); });
  expect(ran).toHaveBeenCalledOnce();
});

it('draws the rows a screen holds at once and the rest over the next frames, each keeping its state as the list is sorted', async () => {
  const Row = ({ name }: { name: string }) => { const [first] = useState(name); return <li>{first === name ? name : 'lost'}</li>; };
  const List = ({ names }: { names: string[] }) => <ul>{names.map((name, i) => <Later key={name} index={i}><Row name={name} /></Later>)}</ul>;
  const names = Array.from({ length: 20 }, (_, i) => `row ${i}`);
  const { rerender } = render(<List names={names} />);
  expect(screen.getAllByRole('listitem')).toHaveLength(12);
  await frame();
  expect(screen.getAllByRole('listitem')).toHaveLength(18);
  await frame();
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(names);
  const turned = [...names].reverse();
  rerender(<List names={turned} />);
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(turned);
});
