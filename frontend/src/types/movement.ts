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
  | { ok: true; check: TeleportCheck; moved: boolean }
  | { ok: false; error: string; reason?: 'range' | 'lineOfSight'; check?: TeleportCheck };
