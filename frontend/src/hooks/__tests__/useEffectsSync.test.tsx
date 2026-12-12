/**
 * useEffectsSync: `effects.state` is mirrored into the game store as it
 * arrives, asked for on joining and again (once, after a pause) when the
 * set of tokens the page is sent changes, and what a turn hook says is shown
 * as a toast. Listeners are put on and taken off through the socket client.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { EffectHookEvent, EffectsStateEvent } from '@/types/effects';
import { useGameStore } from '@/stores/gameStore';

const handlers = new Map<string, (data: never) => void>();
const client = {
  requests: 0,
  onEffectsState: vi.fn((cb: (e: EffectsStateEvent) => void) => handlers.set('effects.state', cb)),
  onEffectHook: vi.fn((cb: (e: EffectHookEvent) => void) => handlers.set('effect.hook', cb)),
  off: vi.fn((event: string) => handlers.delete(event)),
  emitEffectsRequestState: vi.fn(() => { client.requests += 1; }),
};
let joinedEpoch = 1;
const showToast = vi.fn();
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: client, joinedEpoch }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));

import { useEffectsSync } from '../useEffectsSync';

const view = {
  id: 'e1', targetTokenId: 'gob', remainingRounds: 10, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name: 'Bane', source: { kind: 'spell', name: 'Bane' }, modifiers: [] },
};

beforeEach(() => {
  vi.useFakeTimers();
  handlers.clear();
  client.requests = 0;
  client.off.mockClear();
  showToast.mockClear();
  joinedEpoch = 1;
  useGameStore.getState().clearGameState();
});
afterEach(() => vi.useRealTimers());

describe('useEffectsSync', () => {
  it('writes what arrives into the store, whole each time', () => {
    renderHook(() => useEffectsSync());
    act(() => handlers.get('effects.state')!({ effects: [view] } as never));
    expect(useGameStore.getState().effects).toEqual([view]);
    act(() => handlers.get('effects.state')!({ effects: [] } as never));
    expect(useGameStore.getState().effects).toEqual([]);
  });

  it('asks for the state at once on joining, and again on each rejoin', () => {
    const { rerender } = renderHook(() => useEffectsSync());
    expect(client.requests).toBe(1);
    joinedEpoch = 2;
    rerender();
    expect(client.requests).toBe(2);
  });

  it('asks again, once, a moment after the tokens it is sent change, and not for a token that only moves', () => {
    renderHook(() => useEffectsSync());
    act(() => { vi.advanceTimersByTime(1000); });
    expect(client.requests).toBe(1);
    act(() => useGameStore.getState().setTokens([{ id: 'a' }, { id: 'b' }] as never, 'm1'));
    act(() => useGameStore.getState().setTokens([{ id: 'a' }, { id: 'b' }, { id: 'c' }] as never, 'm1'));
    expect(client.requests).toBe(1);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(client.requests).toBe(2);
    act(() => useGameStore.getState().setTokens([{ id: 'a', position: { x: 2, y: 2 } }, { id: 'b' }, { id: 'c' }] as never, 'm1'));
    act(() => { vi.advanceTimersByTime(1000); });
    expect(client.requests).toBe(2);
  });

  it('shows what a hook says as a toast, and lets go of its listeners when it unmounts', () => {
    const { unmount } = renderHook(() => useEffectsSync());
    act(() => handlers.get('effect.hook')!({ effectId: 'e1', effect: 'Regeneration', text: 'Regeneration: heals 3' } as never));
    expect(showToast).toHaveBeenCalledWith('Regeneration: heals 3', 'info', 8000);
    unmount();
    expect(client.off).toHaveBeenCalledWith('effects.state', expect.any(Function));
    expect(client.off).toHaveBeenCalledWith('effect.hook', expect.any(Function));
  });
});
