/** Where a notice stands at the table: in the top cards' row when it fits there on one line, else on top of the card column. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import ToastContainer from '../ToastContainer';
import { FrameTop } from '@/components/ui/PageFrame';
import { ToastProvider, useToast } from '@/contexts/ToastContext';
import { PHONE_QUERY } from '@/constants/layout';
import { NO_COVER, useTableChrome } from '@/stores/tableChromeStore';

/** The notice's width on one line, which jsdom does not lay out. */
const oneLine = (width: number) => vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width);

function Say() {
  const { showToast } = useToast();
  return <button type="button" onClick={() => showToast('Someone is already standing there.', 'warning', 0)}>Say</button>;
}

function show() {
  useTableChrome.setState({ mapCover: { ...NO_COVER, top: 60 }, headerRoom: { top: 8, left: 300, right: 700 } });
  render(<ToastProvider><Say /><ToastContainer /></ToastProvider>);
  act(() => screen.getByRole('button', { name: 'Say' }).click());
  return screen.getByLabelText('Notifications');
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useTableChrome.setState({ mapCover: NO_COVER, mapTop: 0, rail: 0, headerRoom: null });
});

describe('a notice at the table', () => {
  it('stands in the middle of the top cards’ row and takes no room in the column', () => {
    oneLine(320);
    expect(show().style.left).toBe('500px');
    expect(useTableChrome.getState().toastRoom).toBe(0);
    // It stays until it is answered: the rail's hint waits for it.
    expect(useTableChrome.getState().toastWaits).toBe(true);
  });

  it('stands on top of the card column when one line does not fit the row, and says the room it takes', () => {
    oneLine(500);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(54);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(700, 8, 380, 54));
    const box = show();
    expect(box.style.left).toBe('');
    expect(box.style.right).not.toBe('');
    expect(useTableChrome.getState().toastRoom).toBe(62);
    expect(useTableChrome.getState().toastLeft).toBe(700);
  });

  it('grows out of the column to keep its one line, but not without end', () => {
    oneLine(490);
    expect(show().style.width).toContain('max(24rem, 491px)');
    cleanup();
    oneLine(700);
    expect(show().style.width).toContain('max(24rem, 0px)');
  });

  it('stands under the top cards where a line over the whole page (two-factor) pushes them down', () => {
    oneLine(500);
    useTableChrome.setState({ mapTop: 105 });
    expect(show().style.top).toBe('173px');
  });

  it('stands under a page’s top cards on a phone while it waits, and back over the page without them', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === PHONE_QUERY, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    const toasts = (page: boolean) => <ToastProvider><Say />{page && <FrameTop />}<ToastContainer /></ToastProvider>;
    const { container, rerender } = render(toasts(true));
    const slot = container.querySelector('[data-toast-slot]');
    expect(slot).toBeEmptyDOMElement();
    act(() => screen.getByRole('button', { name: 'Say' }).click());
    expect(slot).toContainElement(screen.getByRole('alert'));
    rerender(toasts(false));
    expect(screen.getByLabelText('Notifications')).toHaveClass('fixed');
  });

  it('leaves a phone’s map tools free while it waits for an answer', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === PHONE_QUERY, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    oneLine(500);
    useTableChrome.setState({ rail: 54 });
    expect(show().style.right).toBe('70px');
  });
});
