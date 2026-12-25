// Added for Mistwarden on 2026-12-18 (D3).
/** A door's lock as the Walls panel reads and sets it (utils/doorLocks.ts). */

import { describe, it, expect } from 'vitest';
import { doorLockOf, lockDcOf, withDoorLock } from '../doorLocks';
import type { WallSegment } from '@/types/walls';

const door = (over: Partial<WallSegment> = {}): WallSegment => ({ id: 'd', x1: 0, y1: 0, x2: 0, y2: 50, type: 'door-locked', ...over });

describe('a door\'s lock', () => {
  it('is read from a door, not from a wall', () => {
    expect(doorLockOf(door({ lockDc: 12 }))).toEqual({ lockDc: 12, arcaneLock: false, suppressedRounds: 0 });
    expect(doorLockOf(door({ type: 'wall' }))).toBeNull();
  });

  it('names the DC Arcane Lock makes, unless Knock suppresses it', () => {
    expect(lockDcOf({ lockDc: 15, arcaneLock: true, suppressedRounds: 0 })).toBe(25);
    expect(lockDcOf({ lockDc: 15, arcaneLock: true, suppressedRounds: 40 })).toBe(15);
    expect(lockDcOf({ lockDc: null, arcaneLock: true, suppressedRounds: 0 })).toBeNull();
  });

  it('has a DC of its own to force it, the lock\'s where none is set', () => {
    const both = doorLockOf(door({ lockDc: 15, breakDc: 20 }))!;
    expect([lockDcOf(both), lockDcOf(both, 'force')]).toEqual([15, 20]);
    const held = doorLockOf(door({ lockDc: 15, breakDc: 20, arcaneLock: true }))!;
    expect([lockDcOf(held), lockDcOf(held, 'force')]).toEqual([25, 30]);
    expect(lockDcOf(doorLockOf(door({ lockDc: 15 }))!, 'force')).toBe(15);
  });

  it('sets and takes off a DC; taking the spell off takes its names and Knock\'s rounds too', () => {
    expect(withDoorLock(door(), { lockDc: 18 }).lockDc).toBe(18);
    expect('lockDc' in withDoorLock(door({ lockDc: 18 }), { lockDc: null })).toBe(false);
    const off = withDoorLock(door({ arcaneLock: true, lockPasses: ['c'], lockSuppressedRounds: 9 }), { arcaneLock: false });
    expect(off).toEqual(door());
    expect(withDoorLock(door({ lockPasses: ['c'] }), { arcaneLock: true })).toMatchObject({ arcaneLock: true, lockPasses: ['c'] });
  });

  it('putting Arcane Lock on locks a shut door; an open one stays open', () => {
    expect(withDoorLock(door({ type: 'door-closed' }), { arcaneLock: true }).type).toBe('door-locked');
    expect(withDoorLock(door({ type: 'door-open' }), { arcaneLock: true }).type).toBe('door-open');
  });
});
