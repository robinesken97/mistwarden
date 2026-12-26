// Added for Mistwarden on 2026-12-14.
// ============================================
// A wall spell's side that burns (Wall of Fire): a trigger the DM's placement
// adds beside the wall, as long as the wall and as deep as the spell says,
// on the side to the right of the direction the wall was aimed. The server
// reads the pair (backend services/areaZones.ts fireWalls): a creature that
// ends its turn in the wall or on this side takes the wall's dice, and moving
// into this side sets off no card. It keeps the wall's clock and the
// concentration that holds it, so both end together.
//
// Aim the wall the other way to burn the other side.
// ============================================

import { AREA_LIMITS } from '@/constants/areaLimits';
import type { NewArea } from '@/types/areas';
import { areaPath, type AreaFrame, type AreaSpec } from '@/utils/areaGeometry';
import type { BurningSide } from '@/utils/spellAreaPresets';

const BURNING = ' (burning side)';

/** Whether an area is a wall's burning side: a trigger, but no trap (backend services/areaZones.ts isBurningSide). */
export const isBurningSide = (area: { kind: string; label: string | null }): boolean => area.kind === 'trigger' && !!area.label?.endsWith(BURNING);

/**
 * The trigger along a wall's burning side, as area:add takes it; null for a wall that is no line. `wall` is the wall
 * as placed: its anchor, aim, length and width, and the label, spell, clock and save DC it keeps.
 */
export function burningSideArea(
  wall: AreaSpec & Pick<NewArea, 'label' | 'spellId' | 'remainingRounds' | 'saveDc' | 'concentrationOf'>,
  frame: AreaFrame,
  side: BurningSide,
): NewArea | null {
  if (wall.shape !== 'line') return null;
  const { outline } = areaPath(wall, frame);
  if (outline.kind !== 'polygon') return null;
  // areaPath's corners: 0 and 3 are the two ends of the wall's near edge, either side of the line it was aimed along.
  const [p0, , , p3] = outline.points;
  const from = { x: (p0.x + p3.x) / 2, y: (p0.y + p3.y) / 2 };
  const halfWall = Math.hypot(p0.x - p3.x, p0.y - p3.y) / 2;
  const depthPx = (side.depthFt / frame.feetPerSquare) * frame.gridSize;
  // To the right of the aim, map y pointing down: (-sin, cos).
  const off = halfWall + depthPx / 2;
  const name = wall.label ?? 'Wall';
  return {
    kind: 'trigger',
    shape: 'line',
    anchorX: from.x - Math.sin(wall.angle) * off,
    anchorY: from.y + Math.cos(wall.angle) * off,
    angle: wall.angle,
    sizeFt: wall.sizeFt,
    widthFt: Math.max(AREA_LIMITS.minWidthFt, side.depthFt),
    exact: true,
    element: 'none',
    label: `${name.slice(0, AREA_LIMITS.maxLabelLength - BURNING.length)}${BURNING}`,
    spellId: wall.spellId ?? null,
    audience: 'ALL',
    followTokenId: null,
    effect: 'none',
    remainingRounds: wall.remainingRounds ?? null,
    // The wall's concentration holds its burning side too: both end together.
    concentrationOf: wall.concentrationOf ?? null,
    damage: side.damage,
    damageType: side.damageType,
    saveAbility: side.saveAbility,
    // The wall's DC where the DM typed one; a trigger follows nobody whose DC it could take.
    saveDc: wall.saveDc ?? null,
    triggerFiresOn: 'any',
    triggerCreatureType: null,
    onceOnly: false,
    hiddenFromPlayers: false,
  };
}
