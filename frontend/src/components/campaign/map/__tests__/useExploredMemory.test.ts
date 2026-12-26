import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useExploredMemory, type ExplorationSocket, type ExplorationState, type ExploredMemory } from '../useExploredMemory';
import { emptyParts, hasPart } from '@/utils/exploredParts';

const RASTER = { cols: 8, rows: 4 };
/** A memory of the parts numbered `of`. */
const memory = (of: number[], raster = RASTER): ExploredMemory => {
  const parts = emptyParts(raster);
  for (const i of of) parts[i >> 3] |= 1 << (i & 7);
  return { ...raster, parts };
};
/** The numbers of the parts a memory holds. */
const held = (m: ExploredMemory | null) => m && Array.from({ length: m.cols * m.rows }, (_, i) => i).filter((i) => hasPart(m.parts, i));
/** `of` as the server sends it: the whole memory, or parts to add. */
const sent = (userId: string | null, of: number[], whole = true, mapId = 'map-1'): ExplorationState =>
  ({ mapId, userId, ...RASTER, whole, runs: of.flatMap((i, n) => [i - (n > 0 ? of[n - 1] + 1 : 0), 1]) });

/** A socket that records requests and lets the test deliver state events. */
function fakeSocket() {
  const handlers = new Set<(data: ExplorationState) => void>();
  const emit = vi.fn();
  const socket: ExplorationSocket = {
    on: (_e, h) => handlers.add(h),
    off: (_e, h) => handlers.delete(h),
    emit,
  };
  return {
    source: { getSocket: () => socket },
    emit,
    deliver: (data: ExplorationState) => act(() => { for (const h of handlers) h(data); }),
    listeners: () => handlers.size,
  };
}

describe('useExploredMemory', () => {
  it('asks for the memory of whoever it explores as, and keeps that reply', () => {
    const s = fakeSocket();
    const hook = renderHook(() => useExploredMemory(s.source, 'map-1', RASTER, true, 'alice', 1));
    expect(s.emit).toHaveBeenCalledWith('exploration:request', { mapId: 'map-1', userId: 'alice' });
    s.deliver(sent('alice', [3, 4]));
    expect(held(hook.result.current.explored)).toEqual([3, 4]);
  });

  it('keeps the memory of the player the DM switches the preview to', () => {
    // The GM's own view explores as nobody; the listener is registered then.
    const s = fakeSocket();
    const hook = renderHook(({ who }) => useExploredMemory(s.source, 'map-1', RASTER, true, who, 1), {
      initialProps: { who: null as string | null },
    });
    expect(s.emit).not.toHaveBeenCalled();

    hook.rerender({ who: 'alice' });
    expect(s.emit).toHaveBeenLastCalledWith('exploration:request', { mapId: 'map-1', userId: 'alice' });
    s.deliver(sent('alice', [7]));
    expect(held(hook.result.current.explored)).toEqual([7]);

    hook.rerender({ who: 'bob' });
    expect(hook.result.current.explored).toBeNull();
    s.deliver(sent('alice', [7]));
    expect(hook.result.current.explored).toBeNull();
    s.deliver(sent('bob', [9]));
    expect(held(hook.result.current.explored)).toEqual([9]);
  });

  // The server sends a player's memory to the GM sockets following them, and
  // a socket follows whoever its last request named. Closing the preview sent
  // nothing, so the GM went on being sent that player's memory on every
  // reveal. Ending it asks as nobody, which stops the following.
  it('stops following the player when the DM closes the preview', () => {
    const s = fakeSocket();
    const hook = renderHook(({ who }) => useExploredMemory(s.source, 'map-1', RASTER, true, who, 1), {
      initialProps: { who: 'alice' as string | null },
    });
    expect(s.emit).toHaveBeenLastCalledWith('exploration:request', { mapId: 'map-1', userId: 'alice' });

    hook.rerender({ who: null });
    expect(s.emit).toHaveBeenLastCalledWith('exploration:request', { mapId: 'map-1' });
    expect(s.emit).toHaveBeenCalledTimes(2);
  });

  it('drops another user\'s memory and another map\'s', () => {
    const s = fakeSocket();
    const hook = renderHook(() => useExploredMemory(s.source, 'map-1', RASTER, true, 'alice', 1));
    s.deliver(sent('bob', [1]));
    s.deliver(sent('alice', [2], true, 'map-2'));
    expect(hook.result.current.explored).toBeNull();
  });

  it('a reset empties the memory whoever it is', () => {
    const s = fakeSocket();
    const hook = renderHook(() => useExploredMemory(s.source, 'map-1', RASTER, true, 'alice', 1));
    s.deliver(sent('alice', [3]));
    s.deliver(sent(null, []));
    expect(held(hook.result.current.explored)).toEqual([]);
  });

  it('asks for nothing while memory or lighting is off, and holds nothing', () => {
    const s = fakeSocket();
    const hook = renderHook(() => useExploredMemory(s.source, 'map-1', RASTER, false, 'alice', 1));
    expect(s.emit).not.toHaveBeenCalled();
    act(() => hook.result.current.addExplored(memory([5, 6])));
    expect(hook.result.current.explored).toBeNull();
  });

  it('adds what this tab and another one see to what it holds, and takes a whole memory in its place', () => {
    const s = fakeSocket();
    const hook = renderHook(() => useExploredMemory(s.source, 'map-1', RASTER, true, 'alice', 1));
    s.deliver(sent('alice', [1]));
    act(() => hook.result.current.addExplored(memory([5, 6])));
    s.deliver(sent('alice', [6, 31], false));
    expect(held(hook.result.current.explored)).toEqual([1, 5, 6, 31]);

    // The echo of what is held changes nothing, so nothing is drawn again.
    const same = hook.result.current.explored;
    s.deliver(sent('alice', [5, 6], false));
    expect(hook.result.current.explored).toBe(same);

    s.deliver(sent(null, []));
    expect(held(hook.result.current.explored)).toEqual([]);
  });

  // The DM changes the size of the map's picture: the server sends the ground
  // moved to its new places, with the raster unchanged and nobody asking.
  it('takes a whole memory nobody asked for in place of what was seen before it', () => {
    const s = fakeSocket();
    const hook = renderHook(() => useExploredMemory(s.source, 'map-1', RASTER, true, 'alice', 1));
    s.deliver(sent('alice', [1]));
    act(() => hook.result.current.addExplored(memory([5, 6])));
    s.deliver(sent('alice', [5, 6], false));
    s.deliver(sent('alice', [10, 11]));
    expect(held(hook.result.current.explored)).toEqual([10, 11]);
    act(() => hook.result.current.addExplored(memory([12])));
    s.deliver(sent('alice', [20]));
    expect(held(hook.result.current.explored)).toEqual([20]);
  });

  it('reads the plain bits a dense memory is sent as', () => {
    const s = fakeSocket();
    const hook = renderHook(() => useExploredMemory(s.source, 'map-1', RASTER, true, 'alice', 1));
    s.deliver({ mapId: 'map-1', userId: 'alice', ...RASTER, whole: true, bits: btoa(String.fromCharCode(...memory([0, 9, 31]).parts)) });
    expect(held(hook.result.current.explored)).toEqual([0, 9, 31]);
  });

  it('keeps what was seen while the answer was on its way, and none of it past a reset', () => {
    const s = fakeSocket();
    const hook = renderHook(({ joined }) => useExploredMemory(s.source, 'map-1', RASTER, true, 'alice', joined), { initialProps: { joined: 1 } });
    // Nothing to add to before the answer: the canvas waits with its reports too.
    s.deliver(sent('alice', [2], false));
    expect(hook.result.current.explored).toBeNull();
    s.deliver(sent('alice', [1]));
    expect(held(hook.result.current.explored)).toEqual([1, 2]);

    s.deliver(sent(null, []));
    hook.rerender({ joined: 2 });
    s.deliver(sent('alice', [7]));
    expect(held(hook.result.current.explored)).toEqual([7]);
  });

  it('asks again for a map whose size changed, and shows no memory counted in another raster', () => {
    const s = fakeSocket();
    const wider = { cols: 16, rows: 4 };
    const hook = renderHook(({ raster }) => useExploredMemory(s.source, 'map-1', raster, true, 'alice', 1), { initialProps: { raster: RASTER } });
    s.deliver(sent('alice', [3]));
    hook.rerender({ raster: wider });
    expect(hook.result.current.explored).toBeNull();
    expect(s.emit).toHaveBeenCalledTimes(2);
    s.deliver({ mapId: 'map-1', userId: 'alice', ...wider, whole: true, runs: [40, 1] });
    expect(held(hook.result.current.explored)).toEqual([40]);
  });

  it('unregisters its listener when it goes away', () => {
    const s = fakeSocket();
    const hook = renderHook(() => useExploredMemory(s.source, 'map-1', RASTER, true, 'alice', 1));
    expect(s.listeners()).toBe(1);
    hook.unmount();
    expect(s.listeners()).toBe(0);
  });

  it('waits for the connection to join the campaign, and asks again after a rejoin', () => {
    const s = fakeSocket();
    const hook = renderHook(
      ({ joined }) => useExploredMemory(s.source, 'map-1', RASTER, true, 'alice', joined),
      { initialProps: { joined: 0 } }
    );
    expect(s.emit).not.toHaveBeenCalled();
    hook.rerender({ joined: 1 });
    expect(s.emit).toHaveBeenCalledTimes(1);
    hook.rerender({ joined: 2 });
    expect(s.emit).toHaveBeenCalledTimes(2);
    expect(s.emit).toHaveBeenLastCalledWith('exploration:request', { mapId: 'map-1', userId: 'alice' });
  });

  // A reconnect throws the socket away and builds a new one. The re-request
  // already followed the rejoin; the listener did not, so the reply to that
  // request arrived with nobody listening and the GM's reset or another
  // tab's reveals never reached this canvas again.
  it('listens on the socket a rejoin built, and no longer on the one it replaced', () => {
    const first = fakeSocket();
    const second = fakeSocket();
    let live = first;
    const source = { getSocket: () => live.source.getSocket() };
    const hook = renderHook(({ epoch }) => useExploredMemory(source, 'map-1', RASTER, true, 'alice', epoch), {
      initialProps: { epoch: 1 },
    });
    expect(first.listeners()).toBe(1);

    live = second;
    hook.rerender({ epoch: 2 });
    expect(second.emit).toHaveBeenCalledWith('exploration:request', { mapId: 'map-1', userId: 'alice' });
    expect(second.listeners()).toBe(1);
    expect(first.listeners()).toBe(0);
    second.deliver(sent('alice', [5]));
    expect(held(hook.result.current.explored)).toEqual([5]);
  });

  it('keeps what it is showing across a rejoin, instead of blanking the map', () => {
    // The re-request was emitted before the campaign had been rejoined, so the
    // server dropped it; clearing first meant the memory stayed blank until
    // the map or the previewed player changed.
    const s = fakeSocket();
    const hook = renderHook(
      ({ joined }) => useExploredMemory(s.source, 'map-1', RASTER, true, 'alice', joined),
      { initialProps: { joined: 1 } }
    );
    s.deliver(sent('alice', [1, 2, 3]));
    expect(held(hook.result.current.explored)).toEqual([1, 2, 3]);
    hook.rerender({ joined: 2 });
    expect(held(hook.result.current.explored)).toEqual([1, 2, 3]);
  });
});
