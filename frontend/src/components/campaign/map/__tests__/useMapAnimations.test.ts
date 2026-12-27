import { it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useFogRevealAnimation } from '../useMapAnimations';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it.each([60, 240])('fades a revealed square in over 400 ms on a screen of %i Hz', (hz) => {
  let now = 0;
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  const { result, rerender } = renderHook(({ cells }) => useFogRevealAnimation(() => undefined, null, cells), { initialProps: { cells: new Set<number>() } });
  result.current.current.set(7, 1);
  rerender({ cells: new Set([7]) });

  const run = (until: number) => { while (now < until) { now += 1000 / hz; frames.shift()?.(now); } };
  run(200);
  expect(result.current.current.get(7)).toBeGreaterThan(0.45);
  expect(result.current.current.get(7)).toBeLessThan(0.51);
  run(420);
  expect(result.current.current.size).toBe(0);
});
