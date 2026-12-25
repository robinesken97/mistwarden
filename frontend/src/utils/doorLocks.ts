// Added for Mistwarden on 2026-12-18 (D3).
// ============================================
// A door's lock as the GM's Walls panel shows it. The rules are the
// server's (backend services/doorLocks.ts); this only reads a door's fields
// and works out the DC the panel names.
// ============================================

import type { WallSegment } from '@/types/walls';

/** What the Walls panel edits of one door's lock. */
export interface DoorLock {
  /** The DC to pick or force it; null for none set. */
  lockDc: number | null;
  /** Arcane Lock holds it. */
  arcaneLock: boolean;
  /** Rounds Knock still suppresses the Arcane Lock; 0 for none. */
  suppressedRounds: number;
  /** The DC to force it, where it is not the lock's. */
  breakDc?: number;
}

/** What Arcane Lock adds to the DC to pick or force the door (backend ARCANE_LOCK_DC_BONUS). */
export const ARCANE_LOCK_DC_BONUS = 10;

const isDoor = (wall: WallSegment) => wall.type === 'door-closed' || wall.type === 'door-open' || wall.type === 'door-locked';

/** A door's lock, or null for a wall that is no door. */
export function doorLockOf(wall: WallSegment): DoorLock | null {
  if (!isDoor(wall)) return null;
  return { lockDc: wall.lockDc ?? null, arcaneLock: wall.arcaneLock === true, suppressedRounds: wall.lockSuppressedRounds ?? 0, ...(wall.breakDc !== undefined && { breakDc: wall.breakDc }) };
}

/** The DC to pick the door's lock, or to force the door (its `breakDc`, else its lock's), 10 more under an Arcane Lock Knock does not suppress; null where none is set. */
export function lockDcOf(lock: DoorLock, how: 'pick' | 'force' = 'pick'): number | null {
  const dc = how === 'force' ? lock.breakDc ?? lock.lockDc : lock.lockDc;
  if (dc === null) return null;
  return dc + (lock.arcaneLock && !lock.suppressedRounds ? ARCANE_LOCK_DC_BONUS : 0);
}

/**
 * A door with its lock changed: a DC set or taken off (null), an Arcane Lock
 * put on or taken off. Putting the spell on locks a shut door and keeps any
 * names the door holds; taking it off takes Knock's suppression and the names
 * with it, and leaves the door locked (the GM unlocks it by hand).
 */
export function withDoorLock(wall: WallSegment, change: Partial<DoorLock>): WallSegment {
  const next: WallSegment = { ...wall };
  if (change.lockDc !== undefined) {
    if (change.lockDc === null) delete next.lockDc;
    else next.lockDc = change.lockDc;
  }
  if (change.arcaneLock !== undefined) {
    // Put on, it locks the door if it is shut, as the server stores it (backend doorLocks.ts arcaneLockApplied).
    if (change.arcaneLock) {
      if (!next.arcaneLock && !next.lockSuppressedRounds && next.type === 'door-closed') next.type = 'door-locked';
      next.arcaneLock = true;
    }
    else {
      delete next.arcaneLock;
      delete next.lockPasses;
      delete next.lockSuppressedRounds;
    }
  }
  return next;
}
