/**
 * Wall and Fog of War Types — Frontend
 *
 * IMPORTANT: Keep this file in sync with backend/src/types/walls.ts.
 * These types define the data structures for the wall segment and fog of war
 * systems. Any changes here must be mirrored in the backend type file.
 */

import type { WallStructure } from '@/utils/rules/worldRules';

// ── Wall Segments ─────────────────────────────────────────────────────────────

export type WallType = 'wall' | 'door-closed' | 'door-open' | 'door-locked' | 'window';

/** `door.knock`: the DM's Knock on a locked or held door. `suppressed`: an Arcane Lock held it and rests for 10 minutes. */
export interface DoorKnockEvent { mapId: string; doorId: string }
export type DoorKnockAck = { ok: true; suppressed: boolean } | { ok: false; error: string };

/** One character against a secret door (backend services/trapDetection.ts), told to the DM alone. */
export interface DoorNoticer {
  tokenId: string;
  name: string;
  /** Its passive Perception, the light and the scene counted; null where nothing gives it. */
  passive: number | null;
  light: import('@/utils/rules/traps').TrapLight;
  /** The conditions of the scene counted in `passive`, by their labels. */
  reasons?: string[];
  /** Null where it cannot be told: no passive, no DC, or a place it does not see. */
  notices: boolean | null;
  distanceFt: number;
  /** No wall between it and the door. */
  inSight: boolean;
}

/** `door.noticed`: to the DM alone, unasked, as a creature ends a move near a shut secret door it notices or may notice. */
export interface DoorNoticedEvent { mapId: string; wallId: string; characters: DoorNoticer[] }
/** `door.notice`: who would notice this secret door in passing. */
export type DoorNoticeAck = { ok: true; mapId: string; wallId: string; findDc: number | null; characters: DoorNoticer[] } | { ok: false; error: string };

export interface WallSegment {
  id: string;   // UUID, assigned on creation
  x1: number;   // map-space pixels, origin top-left
  y1: number;
  x2: number;
  y2: number;
  type: WallType;
  /** A door's lock: the DC to pick it or force it open (an Arcane Lock adds 10). The GM's alone; anyone else is sent none of these fields. */
  lockDc?: number;
  /** Arcane Lock holds the door shut: a closed door is locked again whenever a player closes it, its `lockPasses` open it. */
  arcaneLock?: boolean;
  /** The caster of the Arcane Lock and the creatures they named: character ids, or token ids for creatures without a sheet. */
  lockPasses?: string[];
  /** Rounds Knock still suppresses the Arcane Lock (10 minutes: 100); the door opens and shuts as an unlocked one meanwhile. */
  lockSuppressedRounds?: number;
  /** A secret door: anyone but the GM is sent it as a plain wall while it is shut, until the GM takes this off. */
  secret?: true;
  /** The DC to find a secret door: a creature whose passive Perception reaches it notices it. */
  findDc?: number;
  /** The DC to force the door open, where it is not `lockDc`. */
  breakDc?: number;
  /** A door stuck or barred, stored on a `door-locked` one: no Arcane Lock's creature opens it, Knock frees it. */
  stuck?: true;
  /** What a door or a wall piece is made of and its hit points (utils/rules/worldRules.ts structureOf). The GM's alone. */
  structure?: WallStructure;
  /** At 0 hit points: a `door-open` nobody shuts, whatever it was. Sent to everyone; taken off when the GM mends it. */
  broken?: true;
}

/** A wall a batch add did not add: its place in the request, and why (the single add's message). */
export interface SkippedWall {
  index: number;
  reason: string;
}

/** What a batch add of walls answers: the walls added, those skipped, and how many the map now holds. */
export interface WallsAdded {
  added: WallSegment[];
  skipped: SkippedWall[];
  total: number;
}

// ── Fog of War ────────────────────────────────────────────────────────────────

/**
 * Fog state: a flat array of booleans, one per fog cell.
 * Cell (col, row) maps to index: row * fogCols + col.
 * true = revealed to players, false = hidden.
 */
export interface FogState {
  fogCols: number;     // number of fog cells horizontally
  fogRows: number;     // number of fog cells vertically
  cellPx: number;      // fog cell size in map pixels (default 32)
  revealed: boolean[]; // length = fogCols * fogRows
}

export type FogOperation =
  | { op: 'reveal'; cells: number[] }   // cell indices to reveal
  | { op: 'hide'; cells: number[] }     // cell indices to hide
  | { op: 'reveal_all' }
  | { op: 'hide_all' };

// ── Light Sources ────────────────────────────────────────────────────────────

export interface LightSource {
  id: string;          // UUID, assigned on creation
  x: number;           // map-space pixels, origin top-left
  y: number;
  brightRadius: number; // bright-light radius in grid squares (full visibility, strong glow)
  dimRadius: number;    // dim-light radius in grid squares (lightly obscured, faint glow; >= brightRadius)
  color: string;        // hex color e.g. '#ffcc66' (warm amber default)
  enabled: boolean;     // toggle without deleting (extinguished torch)
  /** The glow moves like a flame on screen; absent, its colour decides. Looks only: sight and dim or bright light never change. */
  flicker?: boolean;
  /** Its whole reach in feet, kept where the map's scale cut its radii (utils/rules/gearRules.ts lightAtScale). */
  reach?: import('../utils/rules/gearRules').LightReach;
}

/**
 * A light a token carries: a light source without a place of its own, since
 * it stands at the token's centre and moves with it. GM-only on write.
 */
export type CarriedLight = Pick<LightSource, 'brightRadius' | 'dimRadius' | 'color' | 'enabled' | 'flicker' | 'reach'>;
