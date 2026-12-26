// ============================================
// Who owns the map's presses and keys.
//
// While Paint, Draw or a GM tool (walls, fog, lights) is up, it takes every
// left press on the map, so no token is picked up and no door opened under
// it; the right button pans, no long-press or right-click opens a menu, and
// a double tap pings nothing. Paint takes the keys as well. One value says
// which it is, and every place that keeps the other tools out reads it.
//
// Placing summoned creatures (useSummon.ts) is one of them: every left press
// takes a square, and the choice waits while a stronger tool is up.
//
// The Select tool is the lightest owner: a press on empty ground draws its
// box, a press on a token still goes to the token tool, and the right button
// pans, so no right-click menu opens; a finger's long-press still does.
//
// While targets are chosen (stores/targetStore.ts) a press takes a creature or
// pans, so it selects, opens and moves nothing. While creatures are chosen a
// right click without a drag and a long-press on one open it as with no tool
// up; a right drag pans.
// ============================================

export type MapInputOwner = 'paint' | 'draw' | 'gm-tool' | 'summon' | 'target' | 'select' | null;

export interface MapInputState {
  /** Paint is on. */
  painting: boolean;
  /** Draw is open. */
  drawing: boolean;
  /** The GM has a wall, fog or light tool armed. */
  gmTool: boolean;
  /** The DM is choosing squares for summoned creatures. */
  summoning?: boolean;
  /** Targets are chosen on this map. */
  choosing?: boolean;
  /** The Select tool is on. */
  selecting?: boolean;
}

/** Paint first, then Draw, then a GM tool, then summoned creatures, then the targets, then Select; null while none is up. */
export function mapInputOwner(state: MapInputState): MapInputOwner {
  if (state.painting) return 'paint';
  if (state.drawing) return 'draw';
  if (state.gmTool) return 'gm-tool';
  if (state.summoning) return 'summon';
  if (state.choosing) return 'target';
  if (state.selecting) return 'select';
  return null;
}
