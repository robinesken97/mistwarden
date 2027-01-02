// Added for Mistwarden on 2026-12-27.
/**
 * Other creatures' spaces on a move (SRD 5.1, Moving Around Other Creatures): which of them stand in the way at all, which
 * cost as difficult terrain and which cannot be passed. The same file, byte for byte, in backend/src/utils and
 * frontend/src/utils (visionParity.test.ts): the server judges a move by it (services/movement.ts), the ruler draws the
 * same way (map/movementBudget.ts) by what its page knows. Who the mover's side may know of is the caller's to filter first.
 */

import { cellKey } from './movementCost';
import { SIZES, targetContext, type ContextToken, type CreatureSize } from './rules/targetContext';

/** What of a token its space is judged by; a stored or a sent `Token` will do. */
export type SpaceToken = ContextToken & { mountedOn?: string | null };

const traitText = (statBlock: unknown): string => {
  const { traits, actions } = (statBlock ?? {}) as { traits?: unknown; actions?: unknown };
  return JSON.stringify([traits, actions]) ?? '';
};
/** Whether a stat block lets its creature stop in another's space (SRD 5.1: Swarm, Air, Fire and Water Form, a cube's Engulf). */
export const entersSpaces = (statBlock: unknown): boolean => /can (?:enter|occupy) (?:a hostile creature['’]s|another creature['’]s|Large or smaller creatures['’]) space/i.test(traitText(statBlock));
/** Whether a stat block lets others stop in its creature's space (Swarm, Ooze Cube). */
export const sharesSpace = (statBlock: unknown): boolean => /occupy another creature['’]s space and vice versa|other creatures can enter the space/i.test(traitText(statBlock));

/** Whether two creatures' spaces meet in height: each as tall as it is wide. */
export function sameHeight(a: SpaceToken, b: SpaceToken, feetPerSquare: number): boolean {
  const [low, high] = (a.elevation ?? 0) <= (b.elevation ?? 0) ? [a, b] : [b, a];
  return (high.elevation ?? 0) - (low.elevation ?? 0) < Math.max(1, low.size?.width ?? 1, low.size?.height ?? 1) * feetPerSquare;
}

/** The creatures whose space the mover has to do with: not its mount or riders, nor another rider of its mount, no object and no dead one. */
export function standsInTheWay<T extends SpaceToken>(mover: T, others: readonly T[], isDead: (t: T) => boolean, feetPerSquare: number): T[] {
  return others.filter((t) => t.id !== mover.id && t.type !== 'object' && t.layer === mover.layer && t.mountedOn !== mover.id && mover.mountedOn !== t.id
    && !(mover.mountedOn && t.mountedOn === mover.mountedOn) && !isDead(t) && sameHeight(mover, t, feetPerSquare));
}

/** Whether the player who controls the mover may stop on this one: both their own and either Tiny (a familiar on the shoulder, whichever of the two moves). */
export const ownTiny = (mover: SpaceToken, t: SpaceToken, feetPerSquare: number): boolean =>
  !!t.controlledBy && t.controlledBy === mover.controlledBy && [targetContext(mover, t, { feetPerSquare, tokens: [] }), targetContext(t, mover, { feetPerSquare, tokens: [] })].some((c) => c.size === 'Tiny');

/** Whether two creatures stand in one another, by the room their tokens take. */
const meets = (a: SpaceToken, b: SpaceToken): boolean => a.position.x < b.position.x + (b.size?.width ?? 1) && b.position.x < a.position.x + (a.size?.width ?? 1)
  && a.position.y < b.position.y + (b.size?.height ?? 1) && b.position.y < a.position.y + (a.size?.height ?? 1);

/** The squares a creature stands on, as difficult terrain is kept (cellKey). */
function cellsOf(t: SpaceToken, hex?: boolean): string[] {
  if (hex) return [cellKey(t.position)];
  const { width, height } = { width: t.size?.width ?? 1, height: t.size?.height ?? 1 };
  const cells: string[] = [];
  for (let x = Math.floor(t.position.x); x < t.position.x + width; x++) for (let y = Math.floor(t.position.y); y < t.position.y + height; y++) cells.push(cellKey({ x, y }));
  return cells;
}

/**
 * The squares of these creatures (standsInTheWay): `slow` cost as difficult terrain, `blocked` cannot be passed. Blocked is
 * a foe's space, unless one of the two is at least two sizes larger, the mover slips through what is larger than itself
 * (`nimble`, Halfling Nimbleness), either's stat block shares spaces (`enters`: the mover's), or the two stand in one
 * another already. An unknown size blocks. `mover`: as it stands before the move.
 */
export function creatureSpaces<T extends SpaceToken>(
  mover: T, others: readonly T[],
  how: { isFoe: (t: T) => boolean; sizeOf: (t: T) => CreatureSize | null; nimble: boolean; enters: boolean; feetPerSquare: number; /** A hex map, where a token of any size stands on one hex. */ hex?: boolean },
): { slow: Set<string>; blocked: Set<string> } {
  const slow = new Set<string>();
  const blocked = new Set<string>();
  const passes = (t: T): boolean => {
    const [own, its] = [how.sizeOf(mover), how.sizeOf(t)].map((size) => (size ? SIZES.indexOf(size) : null));
    return own !== null && its !== null && (Math.abs(its - own) >= 2 || (how.nimble && its > own));
  };
  for (const t of others) {
    const cells = cellsOf(t, how.hex);
    const open = how.enters || !how.isFoe(t) || sharesSpace(t.statBlock) || (how.hex ? mover.position.x === t.position.x && mover.position.y === t.position.y : meets(mover, t)) || ownTiny(mover, t, how.feetPerSquare) || passes(t);
    for (const cell of cells) (open ? slow : blocked).add(cell);
  }
  return { slow, blocked };
}
