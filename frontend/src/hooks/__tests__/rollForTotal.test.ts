import { afterEach, describe, expect, it, vi } from 'vitest';
import { rollForTotal } from '../useTableRoll';
import type { DiceRolledEvent } from '@/types';

const event = (id: string, result: number) => ({ id, result }) as DiceRolledEvent;

function fakeSocket() {
  const handlers = new Set<(e: DiceRolledEvent) => void>();
  return { handlers, on: (_: string, h: (e: DiceRolledEvent) => void) => handlers.add(h), off: (_: string, h: (e: DiceRolledEvent) => void) => handlers.delete(h),
    emit: (e: DiceRolledEvent) => handlers.forEach((h) => h(e)) };
}

describe('rollForTotal', () => {
  it('returns the total of the roll the answer names, heard after the answer', async () => {
    const socket = fakeSocket();
    const answer = vi.fn(async (_: unknown, onMade?: (id: string) => void) => { onMade?.('r-1'); setTimeout(() => socket.emit(event('r-1', 31)), 5); return true; });
    expect(await rollForTotal(socket as never, answer as never, { expression: '9d6' })).toBe(31);
    expect(socket.handlers.size).toBe(0);
  });
  it('returns the total heard before the answer, ignoring other rolls', async () => {
    const socket = fakeSocket();
    const answer = vi.fn(async (_: unknown, onMade?: (id: string) => void) => { socket.emit(event('other', 4)); socket.emit(event('r-2', 17)); onMade?.('r-2'); return true; });
    expect(await rollForTotal(socket as never, answer as never, { expression: '2d4+2' })).toBe(17);
  });
  it('returns null when the roll was not made', async () => {
    const socket = fakeSocket();
    expect(await rollForTotal(socket as never, (async () => false) as never, { expression: '1d4' })).toBeNull();
    expect(socket.handlers.size).toBe(0);
  });

  afterEach(() => vi.useRealTimers());

  it('gives up with null after the wait when the result never comes, and lets the listener go', async () => {
    vi.useFakeTimers();
    const socket = fakeSocket();
    const answer = vi.fn(async (_: unknown, onMade?: (id: string) => void) => { onMade?.('r-lost'); return true; });
    const total = rollForTotal(socket as never, answer as never, { expression: '9d6' });
    await vi.advanceTimersByTimeAsync(2999);
    expect(socket.handlers.size).toBe(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(await total).toBeNull();
    expect(socket.handlers.size).toBe(0);
  });
  it('returns null and lets the listener go when the roll itself throws', async () => {
    const socket = fakeSocket();
    const answer = vi.fn(async () => { throw new Error('Not connected'); });
    expect(await rollForTotal(socket as never, answer as never, { expression: '1d4' })).toBeNull();
    expect(socket.handlers.size).toBe(0);
  });
});
