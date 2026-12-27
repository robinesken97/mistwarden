// Added for Mistwarden on 2026-12-14 (C-p08).
/**
 * Movement and teleport payloads (backend services/movement.ts,
 * services/teleport.ts, validators/movement.ts). Path costs and the budget
 * are computed with utils/movementCost.ts, the server's own file.
 */

/** A grid square as token positions count it: x from the left, y from the bottom. */
export interface GridCell {
  x: number;
  y: number;
}

/** `map:difficult:updated`: the map's difficult squares after the GM painted them (PUT /maps/:id `difficultCells`). */
export interface DifficultCellsUpdatedEvent {
  mapId: string;
  difficultCells: GridCell[];
  /** The operation id of the PUT that made it, when it carried one. */
  opId?: string;
}

/** `token.teleport`. Misty Step and Dimension Door are known; another spell needs `rangeFt`. */
export interface TeleportRequest {
  tokenId: string;
  mapId: string;
  to: GridCell;
  /** The spell's name, e.g. "Misty Step". */
  spell: string;
  /** With `spell` naming a feature of the token's sheet: which of its teleports. `takeAlong` names the creature one that moves another takes. */
  feature?: number;
  requestId?: string;
  /** The range in feet, for a spell the server does not know. */
  rangeFt?: number;
  /** Willing creatures within 5 feet, as many as the spell allows; they keep their place beside the token. */
  takeAlong?: string[];
  /** Hidden until its next turn starts (in a fight only). */
  vanish?: boolean;
  /** DM only: teleport although a wall blocks the line of sight. */
  override?: boolean;
  /** Only check: nothing moves, the answer's `check` fills the dialog's chips. */
  preview?: boolean;
}

/** What a teleport to the destination meets. */
export interface TeleportCheck {
  rangeFt: number;
  distanceFt: number;
  inRange: boolean;
  /** False when a wall or closed door stands between the token and the destination. */
  lineOfSight: boolean;
  /** How many creatures the spell takes along. */
  takeAlongMax: number;
}

export type TeleportAck =
  | { ok: true; check: TeleportCheck; moved: boolean; warning?: string; repeated?: true }
  | { ok: false; error: string; reason?: 'range' | 'lineOfSight'; check?: TeleportCheck };

/** `token.push` (backend services/forcedMove.ts): push a token away from, or pull it toward, a creature or a point. */
export interface ForcedMoveRequest {
  tokenId: string;
  mapId: string;
  /** The creature it is pushed from or pulled toward (the caster, the shover); or `from`, never both. */
  fromTokenId?: string;
  /** A point in map pixels, in place of `fromTokenId`. */
  from?: { x: number; y: number };
  feet: number;
  direction: 'away' | 'toward';
  /** What moves it, for the chat's line ("Thunderwave", "Shove"). */
  source?: string;
  /** The resolved combat event that grants the push (backend services/pushGrants.ts): the server checks feet, direction and origin against it. */
  eventId?: string;
  /** Only walk it: nothing moves. */
  preview?: boolean;
}

/** Where a push stopped and why. */
export interface PushResult {
  to: GridCell;
  path: GridCell[];
  movedFt: number;
  /** `early`: a creature this player is not sent stopped it, unnamed. */
  stoppedBy: 'edge' | 'wall' | 'creature' | 'origin' | 'early' | null;
}

/** `local`: no answer from the server (not connected, or none in time), as socket.ts askFor says; the request may be tried again. Without it the server itself refused. */
export type ForcedMoveAck = { ok: true; result: PushResult; moved: boolean } | { ok: false; error: string; local?: true };

/** `area.move` (backend services/areaMove.ts): its caster moves an area that moves (Flaming Sphere, Moonbeam) toward a point in map pixels. */
export interface AreaMoveRequest {
  mapId: string;
  areaId: string;
  to: { x: number; y: number };
  preview?: boolean;
}

export interface AreaMoveResult {
  to: GridCell;
  anchor: { x: number; y: number };
  movedFt: number;
  /** The creature it rammed, by token id; null to a player not sent it. */
  rammed: string | null;
  /** `early`: a creature this player is not sent stopped it, unnamed. */
  stoppedBy: 'wall' | 'edge' | 'creature' | 'early' | null;
}

/** How far one move of an area goes, and what it costs its caster in a fight. */
export interface AreaReach {
  feet: number;
  cost: 'bonus' | 'action';
}

export type AreaMoveAck = { ok: true; result: AreaMoveResult; moved: boolean; reach: AreaReach } | { ok: false; error: string };
