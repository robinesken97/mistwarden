// Added for Mistwarden on 2026-12-18 (D3).
/** A door's lock as the Walls panel reads and sets it (utils/doorLocks.ts). */

import { describe, it, expect } from 'vitest';
import { doorLockOf, isUnfoundDoor, lockDcOf, wallForPlayers, withDoorLock, withWallType } from '../doorLocks';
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

describe('a secret or stuck door', () => {
  it('sets and takes off its DCs and marks, never storing false', () => {
    const set = withDoorLock(door({ type: 'door-closed' }), { secret: true, findDc: 15, breakDc: 20 });
    expect(set).toEqual(door({ type: 'door-closed', secret: true, findDc: 15, breakDc: 20 }));
    expect(doorLockOf(set)).toMatchObject({ secret: true, findDc: 15, breakDc: 20 });
    expect(withDoorLock(set, { secret: false, findDc: null, breakDc: null })).toEqual(door({ type: 'door-closed' }));
  });

  it('stuck locks the door, and goes as the door is no longer locked', () => {
    const stuck = withDoorLock(door({ type: 'door-open' }), { stuck: true });
    expect(stuck).toEqual(door({ stuck: true }));
    expect(withWallType(stuck, 'door-closed')).toEqual(door({ type: 'door-closed' }));
    expect(withWallType(stuck, 'door-locked').stuck).toBe(true);
    expect(withDoorLock(stuck, { stuck: false })).toEqual(door());
  });

  it('is a plain wall to the players while it is shut, and an open one a door, with nothing of either', () => {
    const all = { secret: true, findDc: 15, breakDc: 20, lockDc: 12, arcaneLock: true, lockPasses: ['c'], lockSuppressedRounds: 3 } as const;
    expect(wallForPlayers(door({ ...all, lockPasses: ['c'], stuck: true }))).toEqual(door({ type: 'wall' }));
    expect(wallForPlayers(door({ ...all, lockPasses: ['c'], type: 'door-closed' }))).toEqual(door({ type: 'wall' }));
    expect(wallForPlayers(door({ ...all, lockPasses: ['c'], type: 'door-open' }))).toEqual(door({ type: 'door-open' }));
    expect(wallForPlayers(door({ lockDc: 12 }))).toEqual(door({ type: 'door-closed' }));
    expect(isUnfoundDoor(door({ secret: true, type: 'door-open' }))).toBe(false);
  });
});

describe('a broken door or wall piece', () => {
  const broken = (was: 'wall' | 'door-locked') => door({ type: 'door-open', broken: true, structure: { substance: 'wood', hp: { current: 0, max: 18 }, was } });

  it('shut by the DM is mended: whole again, and a wall where it was one', () => {
    expect(withWallType(broken('door-locked'), 'door-closed')).toEqual(door({ type: 'door-closed', structure: { substance: 'wood', hp: { current: 18, max: 18 } } }));
    expect(withWallType(broken('wall'), 'door-closed').type).toBe('wall');
    expect(withWallType(broken('wall'), 'door-open')).toEqual(broken('wall'));
  });

  it('is shown to players as broken, without what it is made of', () => {
    expect(wallForPlayers(broken('wall'))).toEqual(door({ type: 'door-open', broken: true }));
  });
});
