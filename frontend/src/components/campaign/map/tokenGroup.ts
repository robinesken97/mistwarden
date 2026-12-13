// ============================================
// Several selected tokens at once (the Select tool, Shift-click): which ones
// a box catches, and where each lands when one of them is moved. Pure: no
// React, no DOM.
// ============================================

import type { Position, Token } from '@/types';
import { isHexGrid, nearestHexOnMap, shiftCell, tokenCentre } from '@/utils/tokenCentre';
import { roundTokenPosition, snapStepOf, snapToStep } from '@/utils/tokenCopy';
import { gridFrame, type MapGrid } from './layers/types';
import { pointInRect, type SelectionRect } from './mapSelection';
import { coupledIds, keepGroupOnMap } from './mounts';

/** The ids of the tokens whose centre lies in `rect` (map pixels), in the order given. */
export function tokensInBox(tokens: readonly Token[], rect: SelectionRect, map: MapGrid): string[] {
  const frame = gridFrame(map);
  return tokens.filter((t) => pointInRect(tokenCentre(t, frame), rect)).map((t) => t.id);
}

/**
 * Where each of `ids` lands when `lead` (one of them) is put down on
 * `leadAt`: the same step for all, so they keep their places beside each
 * other, the whole group (with the mounts and riders the server moves along)
 * kept on the map. Snapped, each lands on whole squares (half squares for a token under a square); placed freely, to
 * hundredths. On a hex map each takes the lead's step on the lattice to the
 * nearest hex on the map, as the server moves a mount's riders.
 */
export function groupLanding(
  tokens: readonly Token[],
  ids: readonly string[],
  lead: Token,
  leadAt: Position,
  map: MapGrid,
  snap: boolean,
): Map<string, Position> {
  const members = ids.map((id) => tokens.find((t) => t.id === id)).filter((t): t is Token => !!t);
  const landing = new Map<string, Position>();
  const frame = gridFrame(map);
  if (isHexGrid(frame)) {
    for (const t of members) landing.set(t.id, t.id === lead.id ? leadAt : nearestHexOnMap(shiftCell(t.position, lead.position, leadAt, frame), frame));
    return landing;
  }
  const moving = new Set(members.flatMap((t) => coupledIds(tokens, t.id)));
  const boxed = keepGroupOnMap(tokens.filter((t) => moving.has(t.id)), lead, leadAt, map);
  const dx = boxed.x - lead.position.x;
  const dy = boxed.y - lead.position.y;
  for (const t of members) {
    const at = { x: t.position.x + dx, y: t.position.y + dy };
    // Kept on the map above, and the map is whole squares, so rounding keeps it there.
    // A token under a square lands on half squares, and a Tiny one beside a Medium keeps to its own grid.
    const step = snapStepOf(t.size);
    landing.set(t.id, snap ? { x: snapToStep(at.x, step), y: snapToStep(at.y, step) } : roundTokenPosition(at));
  }
  return landing;
}
