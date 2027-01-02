import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { untilStill } from '../untilStill';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('looks again while something still moves, then rests', () => {
  const measure = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValue(false);
  untilStill(measure, 250);
  vi.advanceTimersByTime(5000);
  expect(measure).toHaveBeenCalledTimes(3);
});

it('stops when told to, also between two looks', () => {
  const measure = vi.fn().mockReturnValue(true);
  const stop = untilStill(measure, 250);
  vi.advanceTimersByTime(600);
  stop();
  vi.advanceTimersByTime(5000);
  expect(measure).toHaveBeenCalledTimes(2);
});
