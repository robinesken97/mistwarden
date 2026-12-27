// Added for Mistwarden on 2026-12-23.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import LogList, { type LogListProps } from '../LogList';
import LogStream from '../LogStream';
import { sameData } from '../sameData';
import type { LogBlock, LogMessage } from '../model';
import type { Message } from '@/types';
import { EVENING, openable } from '@/pages/dev/logRows/samples';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';

const DM = CAMPAIGN_ROLE_SHORT.GM;

/** Every entry has its own height: jsdom lays nothing out. */
const HEIGHTS: Record<string, number> = { a: 120, b: 40, c: 200, d: 90, e: 310, x: 70, y: 130, z: 55 };
const VIEW = 300;

const said = (key: string, rest: Partial<LogMessage> = {}): LogMessage => ({
  kind: 'message', key, at: '2026-12-22T20:14:00.000Z', name: 'Odo', dm: false, own: false, text: `text ${key}`, whisper: null, state: { kind: 'sent' }, message: { id: key } as Message, ...rest,
});
const blocks = (keys: string) => keys.split('').map((key) => said(key));

const contentHeight = (el: Element) => [...el.querySelectorAll('[data-log-message]')].reduce((sum, m) => sum + heights[m.getAttribute('data-log-message')!], 0);

const heights = { ...HEIGHTS };
const tops = new WeakMap<Element, number>();
const isList = (el: Element) => el.hasAttribute('data-log-scroll');

/** What the list's own observer hands on, said by the test. */
let resized: (entries: Array<{ target: Element }>) => void = () => {};

beforeEach(() => {
  Object.assign(heights, HEIGHTS);
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: typeof resized) { resized = callback; }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const scroller = this.closest('[data-log-scroll]');
    let top = 0;
    if (scroller && this.hasAttribute('data-log-message')) {
      top = -scroller.scrollTop;
      for (const m of scroller.querySelectorAll('[data-log-message]')) {
        if (m === this) break;
        top += heights[m.getAttribute('data-log-message')!];
      }
    }
    return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) };
  });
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

  /** The list's content got another size without a new entry: a state wraps, a button or a font comes in. */
  const grow = (el: HTMLElement, key: string, by: number) => act(() => {
    heights[key] += by;
    resized([{ target: el.firstElementChild! }]);
  });

  it('stays at the end when what is there grows', () => {
    const { el } = list();
    grow(el, 'd', 80);
    expect(el.scrollTop).toBe(530 - VIEW);
    expect(screen.queryByRole('button', { name: 'Newest' })).toBeNull();
  });

  it('holds what a reader above looks at when something over it grows', () => {
    const { el, scrollTo } = list({ blocks: blocks('abcde') });
    scrollTo(130);
    grow(el, 'a', 80);
    expect(el.scrollTop).toBe(130 + 80);
  });

  it('stays at the end when its box gets shorter, and leaves a reader above where they are', () => {
    const { el, scrollTo } = list({ blocks: blocks('abcde') });
    let shown = VIEW;
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => shown });
    shown = 100;
    act(() => resized([{ target: el }]));
    expect(el.scrollTop).toBe(760 - 100);
    scrollTo(20);
    shown = 60;
    act(() => resized([{ target: el }]));
    expect(el.scrollTop).toBe(20);
  });

  it('stands at its newest entry when it comes back from having no height', () => {
    const onAtNewest = vi.fn();
    const { el, scrollTo, update } = list({ blocks: blocks('abcde'), onAtNewest });
    scrollTo(20);
    let shown = 0;
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => shown });
    act(() => resized([{ target: el }]));
    expect(onAtNewest).toHaveBeenLastCalledWith(true);
    update({ blocks: blocks('abcdex'), latest: arrival('x') });
    shown = VIEW;
    act(() => resized([{ target: el }]));
    expect(el.scrollTop).toBe(830 - VIEW);
    expect(screen.queryByRole('button', { name: 'Newest' })).toBeNull();
  });

  it('stands at its newest entry when the scroll is told before the new size, as WebKit does', () => {
    const { el, scrollTo } = list({ blocks: blocks('abcde') });
    let shown = 0;
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => shown });
    act(() => resized([{ target: el }]));
    shown = VIEW;
    scrollTo(0);
    act(() => resized([{ target: el }]));
    expect(el.scrollTop).toBeGreaterThanOrEqual(el.scrollHeight - VIEW);
  });

  it('does not touch the place while the reader scrolls and nothing over it moved, nor undo a scroll not yet told', () => {
    const { el, scrollTo } = list({ blocks: blocks('abcde') });
    scrollTo(130);
    const write = vi.spyOn(el, 'scrollTop', 'set');
    grow(el, 'e', 60);
    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
    el.scrollTop = 160; // the finger, before its scroll event
    grow(el, 'a', 80);
    expect(el.scrollTop).toBe(160 + 80);
  });

  it('leaves a row the reader just opened where they pressed it', () => {
    const { el } = list({ blocks: [...EVENING, ...blocks('abcd')] });
    const before = el.scrollTop;
    fireEvent.click(el.querySelector('[data-log-row] button[aria-expanded]')!);
    grow(el, 'd', 200);
    expect(el.scrollTop).toBe(before);
  });

  it('brings a row opened at the end into view with its details, and moves no reader further up', async () => {
    const { el, scrollTo } = list({ blocks: [...blocks('abcd'), ...EVENING] });
    const button = el.querySelector<HTMLElement>('[data-log-row] button[aria-expanded]')!;
    const rect = (top: number, bottom: number) => () => ({ top, bottom }) as DOMRect;
    el.getBoundingClientRect = rect(0, VIEW);
    el.scrollTo = vi.fn();
    const frame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
    const press = async (top: number, bottom: number) => {
      button.closest('[data-log-row]')!.getBoundingClientRect = rect(top, bottom);
      fireEvent.click(button);
      await frame();
    };
    const at = el.scrollTop;
    await press(250, 420);
    // One step per frame while the row grows (ui/Unfold), so no smooth scroll of its own.
    expect(el.scrollTo).toHaveBeenLastCalledWith({ top: at + 420 - VIEW + 24, behavior: 'auto' });
    // Closing it moves nothing, a row taller than the list shows its top.
    await press(100, 130);
    await press(100, 900);
    expect(el.scrollTo).toHaveBeenLastCalledWith({ top: at + 100 - 24, behavior: 'auto' });
    vi.mocked(el.scrollTo).mockClear();
    await press(100, 130);
    scrollTo(20);
    await press(250, 420);
    expect(el.scrollTo).not.toHaveBeenCalled();
  });

  it('offers "Newest" for what a rejoin brings', () => {
    const { el, scrollTo, update } = list();
    scrollTo(20);
    update({ blocks: [...blocks('abcd'), said('e', { at: '2026-12-22T20:20:00.000Z' })] });
    expect(el.scrollTop).toBe(20);
    expect(screen.getByRole('button', { name: 'Newest' })).toBeInTheDocument();
  });

  it('reads out new entries only, and nothing while history is put in', () => {
    const { el, update } = list({ quiet: true });
    expect(el).toHaveAttribute('aria-live', 'off');
    expect(el).toHaveAttribute('aria-relevant', 'additions');
    update({ quiet: false });
    expect(el).toHaveAttribute('aria-live', 'polite');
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
  const whisper = { peer: DM, mine: true, canReply: true };

  it('whispers back from the note, and only there where it may', () => {
    const back = vi.fn();
    const { container } = render(<LogStream blocks={[said('a', { whisper }), said('b', { dm: true, name: DM, whisper: { ...whisper, mine: false, canReply: false } })]} onWhisperBack={back} />);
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

describe('a memoised block', () => {
  it('is drawn again when something deep in it changed', () => {
    const { container, rerender } = render(<LogStream blocks={EVENING} />);
    const changed = structuredClone(EVENING);
    const group = changed.find((b) => b.kind === 'group')!;
    if (group.kind === 'group') group.entries[0].rows[0].name.text = 'Renamed';
    rerender(<LogStream blocks={changed} />);
    expect(container).toHaveTextContent('Renamed');
  });

  it('says the day of a system line that is not from today', () => {
    const line = (key: string, at: Date): LogBlock => ({ kind: 'system', key, at: at.toISOString(), text: `${key} joined.` });
    const { container } = render(<LogStream blocks={[line('Old', new Date(2020, 11, 14, 20, 14)), line('New', new Date())]} />);
    expect(container.querySelector('[data-log-system="Old"]')).toHaveTextContent('Old joined. 14 Dec 2020 20:14');
    expect(container.querySelector('[data-log-system="New"]')!.textContent).toBe('New joined.');
  });

  it('says all of what changed an amount beside an immunity, and the fall', () => {
    const blocks = structuredClone(EVENING);
    for (const block of blocks) {
      for (const row of block.kind === 'group' ? block.entries.flatMap((e) => e.rows) : []) {
        for (const note of row.details?.notes ?? []) {
          if (note.kind === 'took' && note.marks.includes('immunity')) Object.assign(note, { marks: ['immunity', 'resistance'], amount: 8, down: 'down' });
        }
      }
    }
    const { container } = render(<LogStream blocks={blocks} defaultOpen={openable(blocks)} />);
    expect(container).toHaveTextContent('Immune to fire, halved by resistance, takes 8 and goes down.');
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
