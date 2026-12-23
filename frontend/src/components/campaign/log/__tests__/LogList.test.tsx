// Added for Mistwarden on 2026-12-23.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import LogList, { type LogListProps } from '../LogList';
import LogStream from '../LogStream';
import { sameData } from '../sameData';
import type { LogBlock, LogMessage } from '../model';
import type { Message } from '@/types';
import { EVENING, openable } from '@/pages/dev/logRows/samples';

/** Every entry has its own height: jsdom lays nothing out. */
const HEIGHTS: Record<string, number> = { a: 120, b: 40, c: 200, d: 90, e: 310, x: 70, y: 130, z: 55 };
const VIEW = 300;

const said = (key: string, rest: Partial<LogMessage> = {}): LogMessage => ({
  kind: 'message', key, at: '2026-12-22T20:14:00.000Z', name: 'Odo', dm: false, own: false, text: `text ${key}`, whisper: null, state: { kind: 'sent' }, message: { id: key } as Message, ...rest,
});
const blocks = (keys: string) => keys.split('').map((key) => said(key));

const contentHeight = (el: Element) => [...el.querySelectorAll('[data-log-message]')].reduce((sum, m) => sum + HEIGHTS[m.getAttribute('data-log-message')!], 0);

const tops = new WeakMap<Element, number>();
const isList = (el: Element) => el.hasAttribute('data-log-scroll');

beforeEach(() => {
  Object.defineProperties(HTMLElement.prototype, {
    scrollHeight: { configurable: true, get(this: HTMLElement) { return isList(this) ? contentHeight(this) : 0; } },
    clientHeight: { configurable: true, get(this: HTMLElement) { return isList(this) ? VIEW : 0; } },
    scrollTop: {
      configurable: true,
      get(this: HTMLElement) { return tops.get(this) ?? 0; },
      set(this: HTMLElement, value: number) { tops.set(this, Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight))); },
    },
  });
});
afterEach(() => {
  for (const key of ['scrollHeight', 'clientHeight', 'scrollTop']) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key];
});

const base: LogListProps = {
  blocks: blocks('abcd'), loading: false, error: null, reload: vi.fn(), hasOlder: false, loadOlder: vi.fn(), loadingOlder: false, olderCount: 0,
  quiet: false, latest: null, onAtNewest: vi.fn(), showSecret: true, hasSecret: false, retry: vi.fn(), discard: vi.fn(),
};
const arrival = (key: string, own = false) => ({ key, own, secret: false });

function list(props: Partial<LogListProps> = {}) {
  const view = render(<LogList {...base} {...props} />);
  const el = view.container.querySelector<HTMLElement>('[data-log-scroll]')!;
  const scrollTo = (top: number) => {
    el.scrollTop = top;
    fireEvent.scroll(el);
  };
  const update = (next: Partial<LogListProps>) => view.rerender(<LogList {...base} {...props} {...next} />);
  return { el, scrollTo, update };
}

describe('the log list', () => {
  it('opens at the end and follows what arrives there', () => {
    const { el, update } = list();
    expect(el.scrollTop).toBe(450 - VIEW);
    update({ blocks: blocks('abcde'), latest: arrival('e') });
    expect(el.scrollTop).toBe(760 - VIEW);
    expect(screen.queryByRole('button', { name: 'Newest' })).toBeNull();
  });

  it('leaves a reader above where they are and offers "Newest"', () => {
    const onAtNewest = vi.fn();
    const { el, scrollTo, update } = list({ onAtNewest });
    scrollTo(20);
    expect(onAtNewest).toHaveBeenLastCalledWith(false);
    update({ blocks: blocks('abcde'), latest: arrival('e') });
    expect(el.scrollTop).toBe(20);
    fireEvent.click(screen.getByRole('button', { name: 'Newest' }));
    expect(el.scrollTop).toBe(760 - VIEW);
    expect(screen.queryByRole('button', { name: 'Newest' })).toBeNull();
    expect(onAtNewest).toHaveBeenLastCalledWith(true);
  });

  it('goes to the end for the reader\'s own entry', () => {
    const { el, scrollTo, update } = list();
    scrollTo(20);
    update({ blocks: blocks('abcde'), latest: arrival('e', true) });
    expect(el.scrollTop).toBe(760 - VIEW);
  });

  it('keeps the reader\'s place when older entries of other heights come in above, twice', () => {
    const { el, scrollTo, update } = list({ hasOlder: true });
    scrollTo(30);
    update({ blocks: blocks('xyabcd'), olderCount: 1 });
    expect(el.scrollTop).toBe(30 + 70 + 130);
    update({ blocks: blocks('zxyabcd'), olderCount: 2 });
    expect(el.scrollTop).toBe(30 + 70 + 130 + 55);
    expect(screen.queryByRole('button', { name: 'Newest' })).toBeNull();
  });

  it('says why it is empty, and offers to read again', () => {
    const reload = vi.fn();
    const { update } = list({ blocks: [], showSecret: false, hasSecret: true, reload });
    expect(screen.getByText('Secret rolls are hidden. Use the eye button to show them.')).toBeInTheDocument();
    update({ showSecret: true, error: { of: 'newest', text: 'The log could not be read' } });
    expect(screen.getByRole('alert')).toHaveTextContent('The log could not be read.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(reload).toHaveBeenCalled();
  });
});

describe('what was said', () => {
  const whisper = { peer: 'DM', mine: true, canReply: true };

  it('whispers back from the note, and only there where it may', () => {
    const back = vi.fn();
    const { container } = render(<LogStream blocks={[said('a', { whisper }), said('b', { dm: true, name: 'DM', whisper: { ...whisper, mine: false, canReply: false } })]} onWhisperBack={back} />);
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to DM' }));
    expect(back).toHaveBeenCalledWith({ id: 'a' });
    expect(container).toHaveTextContent('Whisper to you');
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('tries a message that did not go out again, or drops it', () => {
    const retry = vi.fn();
    const discard = vi.fn();
    const { container, rerender } = render(<LogStream blocks={[said('a', { state: { kind: 'notSent', reason: 'no connection.' } })]} onRetry={retry} onDiscard={discard} />);
    expect(screen.getByRole('status')).toHaveTextContent('Not sent: no connection.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(retry).toHaveBeenCalledWith({ id: 'a' });
    expect(discard).toHaveBeenCalledWith({ id: 'a' });
    rerender(<LogStream blocks={[said('a', { state: { kind: 'sending' } })]} />);
    expect(container).toHaveTextContent('Sending.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('writes what a creature took from the note\'s parts', () => {
    const { container } = render(<LogStream blocks={EVENING} defaultOpen={openable(EVENING)} />);
    expect(container).toHaveTextContent('Takes all 28 and goes down.');
    expect(container).toHaveTextContent('Immune to fire, takes 0.');
    expect(container).toHaveTextContent('28, halved by the save, halved by resistance.');
  });
});

describe('sameData', () => {
  it('tells a rebuilt copy from a changed one', () => {
    const block = (hp: number): LogBlock => ({ ...said('a'), message: { id: 'a', metadata: { hp, list: [1, 2] } } as unknown as Message });
    expect(sameData(block(3), block(3))).toBe(true);
    expect(sameData(block(3), block(4))).toBe(false);
    expect(sameData([1, 2], [1, 2, 3])).toBe(false);
    expect(sameData({ a: undefined }, { b: undefined })).toBe(false);
    // Not plain data: only the same one is the same.
    expect(sameData(new Date(0), new Date(0))).toBe(false);
  });
});
