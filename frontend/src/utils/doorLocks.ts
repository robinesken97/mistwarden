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
  /** Stuck or barred: nobody but the DM opens it, and Knock frees it. Only a locked door is. */
  stuck?: true;
  /** A wall to the players while it is shut. */
  secret?: true;
  /** The DC to notice a secret door. */
  findDc?: number;
}

/** A change to a door: a DC of null is taken off. */
export type DoorLockChange = Partial<Pick<DoorLock, 'lockDc' | 'arcaneLock'>> & { breakDc?: number | null; findDc?: number | null; stuck?: boolean; secret?: boolean };

/** What Arcane Lock adds to the DC to pick or force the door (backend ARCANE_LOCK_DC_BONUS). */
export const ARCANE_LOCK_DC_BONUS = 10;

const isShut = (wall: Pick<WallSegment, 'type'>) => wall.type === 'door-closed' || wall.type === 'door-locked';
const isDoor = (wall: WallSegment) => isShut(wall) || wall.type === 'door-open';

/** A secret door the players have as a wall: shut, and not found. */
export const isUnfoundDoor = (wall: WallSegment): boolean => wall.secret === true && isShut(wall);

/** A wall as the players are sent it, for the DM's player preview (backend utils/spirit-layer.ts playersWall): a locked door as a closed one, a shut secret door as a wall, nothing of either. */
export function wallForPlayers(wall: WallSegment): WallSegment {
  const { lockDc: _dc, arcaneLock: _arcane, lockPasses: _passes, lockSuppressedRounds: _knock, secret: _secret, findDc: _find, breakDc: _break, stuck: _stuck, structure: _structure, ...seen } = wall;
  if (isUnfoundDoor(wall)) return { ...seen, type: 'wall' };
  return seen.type === 'door-locked' ? { ...seen, type: 'door-closed' } : seen;
}

/** A wall with its type changed: a door that is not locked is stuck no longer, as the server stores it (backend doorLocks.ts freed). */
export function withWallType(wall: WallSegment, type: WallSegment['type']): WallSegment {
  const next: WallSegment = { ...wall, type };
  if (type !== 'door-locked') delete next.stuck;
  if (!wall.broken || type === 'door-open') return next;
  // Shut or locked, a broken one is mended, whole again; what was a wall is one again (backend doorLocks.ts structureSettled).
  delete next.broken;
  if (wall.structure) {
    const { was, ...structure } = wall.structure;
    next.structure = { ...structure, hp: { ...structure.hp, current: structure.hp.current || structure.hp.max } };
    if (was && !was.startsWith('door-')) next.type = was;
  }
  return next;
}

/** A door's lock, or null for a wall that is no door. */
export function doorLockOf(wall: WallSegment): DoorLock | null {
  if (!isDoor(wall)) return null;
  return { lockDc: wall.lockDc ?? null, arcaneLock: wall.arcaneLock === true, suppressedRounds: wall.lockSuppressedRounds ?? 0, ...(wall.breakDc !== undefined && { breakDc: wall.breakDc }), ...(wall.stuck && { stuck: true }), ...(wall.secret && { secret: true }), ...(wall.findDc !== undefined && { findDc: wall.findDc }) };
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
 * with it, and leaves the door locked (the GM unlocks it by hand). Stuck locks
 * the door as well, the only one the server keeps it on, and leaves it locked.
 * A door secret no longer keeps its DC, for when it is secret again.
 */
export function withDoorLock(wall: WallSegment, change: DoorLockChange): WallSegment {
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
  for (const key of ['breakDc', 'findDc'] as const) {
    const dc = change[key];
    if (dc === null) delete next[key];
    else if (dc !== undefined) next[key] = dc;
  }
  if (change.stuck) {
    next.stuck = true;
    next.type = 'door-locked';
  } else if (change.stuck === false) delete next.stuck;
  if (change.secret) next.secret = true;
  else if (change.secret === false) delete next.secret;
  return next;
}
