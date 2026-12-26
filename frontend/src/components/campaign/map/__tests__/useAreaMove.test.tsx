// Added for Mistwarden on 2026-12-19 (P8).
/**
 * Move on the tapped area's card (map/useAreaMove.ts): offered only where the
 * server's preview says the area moves for this member; a press or a drag on
 * the map picks where it goes, previewed; Move sends `area.move`.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { AreaMoveAck, AreaMoveRequest } from '@/types/movement';
import type { PointerAt } from '../tools/types';
import { areaMovePreview, reachWords, useAreaMove } from '../useAreaMove';

const REACH = { feet: 30, cost: 'bonus' as const };
const at = (x: number, y: number) => ({ mapPx: { x, y }, via: 'mouse' }) as unknown as PointerAt;
const answer = (movedFt: number, over: Partial<Extract<AreaMoveAck, { ok: true }>['result']> = {}): AreaMoveAck => ({
  ok: true, moved: false, reach: REACH, result: { to: { x: 1, y: 1 }, anchor: { x: 0, y: 0 }, movedFt, rammed: null, stoppedBy: null, ...over },
});

describe('areaMovePreview', () => {
  it('says how far it goes of its reach and what stops it', () => {
    expect(areaMovePreview({ to: { x: 1, y: 1 }, anchor: { x: 0, y: 0 }, movedFt: 30, rammed: null, stoppedBy: null }, REACH)).toBe('It moves 30 ft of 30.');
    expect(areaMovePreview({ to: { x: 1, y: 1 }, anchor: { x: 0, y: 0 }, movedFt: 10, rammed: 'gob', stoppedBy: 'creature' }, REACH)).toBe('It moves 10 ft of 30, then a creature stops it and rams it.');
    expect(areaMovePreview({ to: { x: 1, y: 1 }, anchor: { x: 0, y: 0 }, movedFt: 0, rammed: null, stoppedBy: 'wall' }, REACH)).toBe('It cannot move: a wall is in the way.');
    expect(areaMovePreview({ to: { x: 1, y: 1 }, anchor: { x: 0, y: 0 }, movedFt: 5, rammed: null, stoppedBy: 'early' }, REACH)).toBe('It moves 5 ft of 30, then it is stopped early.');
    expect(reachWords(REACH)).toBe('Bonus action, up to 30 ft.');
    expect(reachWords({ feet: 60, cost: 'action' })).toBe('Action, up to 60 ft.');
  });
});

describe('useAreaMove', () => {
  it('asks whether the area moves, previews a picked point, then sends the move', async () => {
    const moveArea = vi.fn(async (data: AreaMoveRequest): Promise<AreaMoveAck> => (data.preview ? answer(data.to.x === 100 ? 0 : 30) : { ...answer(30), moved: true } as AreaMoveAck));
    const socket = { moveArea };
    const { result } = renderHook(() => useAreaMove({ mapId: 'm', areaId: 'a1', anchor: { x: 100, y: 100 }, socket }));
    await waitFor(() => expect(result.current.reach).toEqual(REACH));
    expect(moveArea).toHaveBeenCalledWith({ mapId: 'm', areaId: 'a1', to: { x: 100, y: 100 }, preview: true });
    expect(result.current.words).toBeNull();

    // The first Move arms the map; the map is not taken before.
    expect(result.current.tool.down?.(at(400, 100))).toBe(false);
    await act(async () => { await result.current.go(); });
    expect(result.current.armed).toBe(true);
    expect(result.current.words).toBe('Tap or drag on the map to where it goes.');
    expect(result.current.ready).toBe(false);

    // A drag: down, then move, picks the last point.
    act(() => { result.current.tool.down?.(at(300, 100)); });
    act(() => { result.current.tool.move?.(at(400, 100)); result.current.tool.up?.(); });
    await waitFor(() => expect(result.current.words).toBe('It moves 30 ft of 30.'));
    expect(moveArea).toHaveBeenLastCalledWith({ mapId: 'm', areaId: 'a1', to: { x: 400, y: 100 }, preview: true });
    expect(result.current.ready).toBe(true);
    // The map draws the area where the server says it stops (the answer's anchor), not at the raw pick.
    expect(result.current.landing).toEqual({ x: 0, y: 0 });

    await act(async () => { await result.current.go(); });
    expect(moveArea).toHaveBeenLastCalledWith({ mapId: 'm', areaId: 'a1', to: { x: 400, y: 100 } });
    expect(result.current.armed).toBe(false);
    expect(result.current.landing).toBeNull();
  });

  it('paces the previews of a drag under the server ceiling and ends on the last point', async () => {
    const moveArea = vi.fn(async (_data: AreaMoveRequest): Promise<AreaMoveAck> => answer(30));
    const socket = { moveArea };
    const { result } = renderHook(() => useAreaMove({ mapId: 'm', areaId: 'a1', anchor: { x: 1, y: 1 }, socket }));
    await waitFor(() => expect(result.current.reach).toEqual(REACH));
    await act(async () => { await result.current.go(); });
    vi.useFakeTimers();
    try {
      moveArea.mockClear();
      // A second of a finger's moves, one each 8 ms.
      act(() => { result.current.tool.down?.(at(100, 1)); });
      for (let i = 1; i <= 125; i++) await act(async () => { result.current.tool.move?.(at(100 + i, 1)); await vi.advanceTimersByTimeAsync(8); });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(moveArea.mock.calls.length).toBeGreaterThan(2);
      expect(moveArea.mock.calls.length).toBeLessThanOrEqual(12);
      expect(moveArea).toHaveBeenLastCalledWith({ mapId: 'm', areaId: 'a1', to: { x: 225, y: 1 }, preview: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws nothing where the area would not move', async () => {
    const stays = { moveArea: vi.fn(async (): Promise<AreaMoveAck> => answer(0, { stoppedBy: 'wall' })) };
    const { result } = renderHook(() => useAreaMove({ mapId: 'm', areaId: 'a1', anchor: { x: 1, y: 1 }, socket: stays }));
    await waitFor(() => expect(result.current.reach).toEqual(REACH));
    await act(async () => { await result.current.go(); });
    act(() => { result.current.tool.down?.(at(300, 1)); });
    await waitFor(() => expect(result.current.words).toBe('It cannot move: a wall is in the way.'));
    expect(result.current.landing).toBeNull();
  });

  it('offers no Move where the server refuses, and shows a refused move', async () => {
    const refused = vi.fn(async (): Promise<AreaMoveAck> => ({ ok: false, error: 'Only Flaming Sphere and Moonbeam can be moved by their caster.' }));
    const refusing = { moveArea: refused };
    const { result } = renderHook(() => useAreaMove({ mapId: 'm', areaId: 'web', anchor: { x: 1, y: 1 }, socket: refusing }));
    await waitFor(() => expect(refused).toHaveBeenCalled());
    expect(result.current.reach).toBeNull();

    const turn = vi.fn(async (data: AreaMoveRequest): Promise<AreaMoveAck> => (data.preview ? answer(30) : { ok: false, error: 'Moving it is a bonus action on its caster\'s turn.' }));
    const turning = { moveArea: turn };
    const sphere = renderHook(() => useAreaMove({ mapId: 'm', areaId: 'a1', anchor: { x: 1, y: 1 }, socket: turning })).result;
    await waitFor(() => expect(sphere.current.reach).toEqual(REACH));
    await act(async () => { await sphere.current.go(); });
    act(() => { sphere.current.tool.down?.(at(300, 1)); });
    await waitFor(() => expect(sphere.current.ready).toBe(true));
    await act(async () => { await sphere.current.go(); });
    expect(sphere.current.words).toBe('Moving it is a bonus action on its caster\'s turn.');
    // Escape lets go of the map.
    act(() => { expect(sphere.current.tool.escape?.()).toBe(true); });
    expect(sphere.current.armed).toBe(false);
  });
});
