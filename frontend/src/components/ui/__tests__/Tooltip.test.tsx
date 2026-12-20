/**
 * A tooltip is on the page only while it shows.
 *
 * Hidden, it was still laid out, only transparent, so one beside the right
 * edge of the window made the whole page scroll sideways: 32 pixels on the
 * campaign page at any width, because of the header's last button.
 */

import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Tooltip from '../Tooltip';

afterEach(() => {
  vi.useRealTimers();
});

it('is on the page only while it shows', () => {
  vi.useFakeTimers();
  render(<Tooltip content="Hide session panel"><button>Panel</button></Tooltip>);
  const button = screen.getByRole('button', { name: 'Panel' });
  expect(screen.queryByRole('tooltip')).toBeNull();

  fireEvent.mouseEnter(button);
  act(() => { vi.advanceTimersByTime(400); });
  expect(screen.getByRole('tooltip').textContent).toBe('Hide session panel');
  expect(button.parentElement?.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);

  fireEvent.mouseLeave(button);
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('goes when its control is pressed, as a tap leaves no hover to end', () => {
  vi.useFakeTimers();
  render(<Tooltip content="Tour of the table"><button>Tour</button></Tooltip>);
  const button = screen.getByRole('button', { name: 'Tour' });

  // A tap: the hover a touch screen sends, then the click, and never a leave.
  fireEvent.mouseEnter(button);
  fireEvent.click(button);
  act(() => { vi.advanceTimersByTime(400); });
  expect(screen.queryByRole('tooltip')).toBeNull();

  // Shown already, a press takes it away too.
  fireEvent.mouseLeave(button);
  fireEvent.mouseEnter(button);
  act(() => { vi.advanceTimersByTime(400); });
  expect(screen.getByRole('tooltip')).toBeInTheDocument();
  fireEvent.click(button);
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('flash: a tap on a touch screen keeps the label for the flash time, a mouse click still takes it away', () => {
  vi.useFakeTimers();
  const coarse = vi.fn((query: string) => ({ matches: query === '(pointer: coarse)' }));
  vi.stubGlobal('matchMedia', coarse);
  render(<Tooltip content="3 of 4 slots left." flash={1500}><button>Gem</button></Tooltip>);
  const button = screen.getByRole('button', { name: 'Gem' });

  // A tap: the hover a touch screen sends, then the click. A scroll sends neither, so nothing shows.
  fireEvent.mouseEnter(button);
  fireEvent.click(button);
  expect(screen.getByRole('tooltip').textContent).toBe('3 of 4 slots left.');
  act(() => { vi.advanceTimersByTime(1400); });
  expect(screen.getByRole('tooltip')).toBeInTheDocument();
  act(() => { vi.advanceTimersByTime(200); });
  expect(screen.queryByRole('tooltip')).toBeNull();

  // A mouse (fine pointer): the click hides it, as before.
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
  fireEvent.mouseEnter(button);
  act(() => { vi.advanceTimersByTime(400); });
  fireEvent.click(button);
  expect(screen.queryByRole('tooltip')).toBeNull();
  vi.unstubAllGlobals();
});
