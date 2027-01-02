// Added for Mistwarden on 2027-01-02.
/** The DM's switch of the time of day: one at a time, and nothing of it is left running once the card is closed. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const emitVibeUpdate = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: { emitVibeUpdate } }) }));

import { useVibeSwitch } from '../useVibeSwitch';

beforeEach(() => { vi.useFakeTimers(); emitVibeUpdate.mockReset(); });
afterEach(() => vi.useRealTimers());

it('takes another switch half a second after the last', () => {
  const { result } = renderHook(() => useVibeSwitch('day'));
  act(() => result.current.change('night'));
  act(() => result.current.change('dusk'));
  expect(emitVibeUpdate).toHaveBeenCalledExactlyOnceWith({ period: 'night' });
  act(() => { vi.advanceTimersByTime(500); });
  act(() => result.current.change('dusk'));
  expect(emitVibeUpdate).toHaveBeenLastCalledWith({ period: 'dusk' });
});

it('leaves no timer behind when it is closed right after a switch', () => {
  const { result, unmount } = renderHook(() => useVibeSwitch('day'));
  act(() => result.current.change('night'));
  const before = vi.getTimerCount();
  unmount();
  expect([before, vi.getTimerCount()]).toEqual([1, 0]);
});
