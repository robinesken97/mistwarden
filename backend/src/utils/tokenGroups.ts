// Added for Mistwarden on 2027-01-01.
/** Creatures that stand together, as one group: each no more than GROUP_FT from another of it. */

import type { Token } from '../websocket/shared';
import { tokenDistanceFt } from './rules/targetContext';

/** Creatures this near to one another are one group. */
export const GROUP_FT = 30;

/** Whether two tokens stand within so many feet of each other, on the same plane. */
export const within = (a: Token, b: Token, feet: number, map: Parameters<typeof tokenDistanceFt>[2]): boolean => a.layer === b.layer && tokenDistanceFt(a, b, map) <= feet;

/** These creatures by groups, in their order. */
export function groupsOf(creatures: readonly Token[], map: Parameters<typeof tokenDistanceFt>[2]): Token[][] {
  const rest = new Set(creatures);
  return creatures.flatMap((first) => {
    if (!rest.delete(first)) return [];
    const group = [first];
    // Grows while it is gone through.
    for (const member of group) for (const other of rest) if (within(member, other, GROUP_FT, map)) { rest.delete(other); group.push(other); }
    return [group];
  });
}
