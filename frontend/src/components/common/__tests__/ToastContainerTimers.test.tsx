/**
 * Each pop-up message leaves after its own time.
 *
 * Every card's timer started again whenever the stack drew itself, because
 * each card was handed a new dismiss function each time. A message that
 * arrived while others were up made them all wait out its time, so messages
 * that came one after another all left together.
 *
 * A card's close button is big enough for a finger on a touch screen.
 */

import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { ToastProvider, useToast } from '@/contexts/ToastContext';
import ToastContainer from '../ToastContainer';
import { useTableChrome } from '@/stores/tableChromeStore';
import Toast from '@/components/Toast';

vi.mock('framer-motion', () => {
  const MotionDiv = (props: Record<string, unknown>) => {
    const { children, ...rest } = props as { children?: unknown } & Record<string, unknown>;
    const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition|layout)$/.test(k)));
    return <div {...(plain as Record<string, unknown>)}>{children as never}</div>;
  };
  return {
    useDragControls: () => ({ start: () => {} }),
    useReducedMotionConfig: () => false,
    motion: new Proxy({}, { get: () => MotionDiv }),
    AnimatePresence: ({ children }: { children?: unknown }) => <>{children as never}</>,
  };
});

let show: ReturnType<typeof useToast>['showToast'] = () => {};
function Trigger() {
  show = useToast().showToast;
  return null;
}

afterEach(() => {
  vi.useRealTimers();
});

it('takes the first message away after its own time, while a later one stays', () => {
  vi.useFakeTimers();
  render(<ToastProvider><Trigger /><ToastContainer /></ToastProvider>);
  act(() => show('Saved the map', 'success', 5000));
  act(() => { vi.advanceTimersByTime(3000); });
  act(() => show('Token placed', 'success', 5000));
  act(() => { vi.advanceTimersByTime(2100); });

  expect(screen.queryByText('Saved the map.')).toBeNull();
  expect(screen.getByText('Token placed.')).toBeTruthy();
});

// The close button was the 16-pixel cross alone. jsdom cannot show a touch
// screen's size, so the classes are what is checked.
it('gives a card a close button big enough for a finger, with its cross in the middle', () => {
  render(<ToastProvider><Trigger /><ToastContainer /></ToastProvider>);
  act(() => show('Saved the map', 'success', 5000));

  expect(screen.getByRole('button', { name: 'Dismiss notification' }).className.split(/\s+/))
    .toEqual(expect.arrayContaining(['touch-target', 'inline-flex', 'items-center', 'justify-center']));
});

// Placed 16 px from the right, the stack was as wide as the screen left it, so
// a long message met a phone's left edge. jsdom does no layout, so the class
// that keeps it 8 px from both edges, as wide as the top bar's card, is what is checked.
it('keeps the stack 8 px from both edges of a narrow screen', () => {
  render(<ToastProvider><Trigger /><ToastContainer /></ToastProvider>);
  act(() => show('Saved the map', 'success', 5000));

  expect(screen.getByLabelText('Notifications').className.split(/\s+/))
    .toEqual(expect.arrayContaining(['fixed', 'left-1/2', 'max-w-[calc(100vw-1rem)]']));
});

it('draws a message on the solid colour of its kind, as the single toast does', () => {
  render(<ToastProvider><Trigger /><ToastContainer /></ToastProvider>);
  act(() => show('The wall was not added', 'error', 0));
  const card = screen.getByRole('alert');
  expect(card.querySelector('[data-tone="error"]')).not.toBeNull();
  expect(card.className).toContain('bg-surface');
  expect(card.className).not.toMatch(/glass-panel|bg-[a-z]+\/\d+/);
});

it('stands in the top cards\' row where they leave room, else under them', () => {
  useTableChrome.setState({ mapCover: { top: 60, right: 0, bottom: 0, left: 0 }, headerRoom: { top: 8, left: 400, right: 900 } });
  render(<ToastProvider><Trigger /><ToastContainer /></ToastProvider>);
  act(() => show('Saved the map', 'success', 0));
  const stack = screen.getByLabelText('Notifications');
  expect([stack.style.top, stack.style.left, stack.style.maxWidth]).toEqual(['8px', '650px', '484px']);
  act(() => { useTableChrome.setState({ headerRoom: null }); });
  expect(stack.style.top).toBe('68px');
  useTableChrome.setState({ mapCover: { top: 0, right: 0, bottom: 0, left: 0 } });
});

it('takes a page\'s own toast into the same box, so two never lie on each other', () => {
  render(<ToastProvider><Trigger /><ToastContainer /><Toast show message="Saved here" onClose={() => {}} /></ToastProvider>);
  act(() => show('Saved there', 'success', 0));
  const box = screen.getByLabelText('Notifications');
  expect(screen.getAllByRole('alert').every((a) => box.contains(a))).toBe(true);
});

it('carries one button, whose press does its work once and takes the message away', () => {
  render(<ToastProvider><Trigger /><ToastContainer /></ToastProvider>);
  const work = vi.fn();
  act(() => show('Harpy falls 30 ft: it is prone.', 'info', 0, { label: 'Apply fall damage', onClick: work }));
  act(() => screen.getByRole('button', { name: 'Apply fall damage' }).click());
  expect(work).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('alert')).toBeNull();
});
