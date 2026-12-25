// ============================================
// Experience points for defeated creatures and for levels (SRD 5.1).
// ============================================
//
// Pure: no database. routes/campaignXp.ts reads and writes.

import { CR_XP } from '../services/creatureSeed';
import { parseChallengeRating } from './rules/fifthEdition';

/** SRD 5.1 "Character Advancement": the experience points each level starts at. As XP_BY_LEVEL in the frontend's utils/characterBuilder.ts. */
export const XP_BY_LEVEL = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000] as const;

/** CR_XP by the number a challenge rating stands for, so '1/8' and 0.125 read alike. */
const XP_BY_CR = new Map(Object.entries(CR_XP).map(([cr, xp]) => [parseChallengeRating(cr), xp]));

/** The points of a challenge rating, or null where it names none. */
export function xpOfChallengeRating(cr: unknown): number | null {
  if (typeof cr !== 'string' && typeof cr !== 'number') return null;
  const parsed = parseChallengeRating(cr);
  return parsed === null ? null : XP_BY_CR.get(parsed) ?? null;
}

/**
 * The points one stat block is worth: its own `xp`, else its challenge rating,
 * else `libraryCr` (the challenge rating of the library creature it came from),
 * else null, unknown.
 */
export function xpOfStatBlock(statBlock: unknown, libraryCr?: string | null): number | null {
  const block = (statBlock && typeof statBlock === 'object' ? statBlock : {}) as { xp?: unknown; challengeRating?: unknown };
  if (typeof block.xp === 'number' && Number.isInteger(block.xp) && block.xp >= 0) return block.xp;
  const printed = block.challengeRating;
  return xpOfChallengeRating(printed === undefined || printed === null || printed === '' ? libraryCr : printed);
}

/** The sum of the known points, and how many are unknown. */
export function sumXp(points: ReadonlyArray<number | null>): { sum: number; unknown: number } {
  let sum = 0;
  let unknown = 0;
  for (const p of points) {
    if (p === null) unknown += 1;
    else sum += p;
  }
  return { sum, unknown };
}

/** An equal share of `total` for each of `count` characters, rounded down, and what is left over. */
export function splitXp(total: number, count: number): { each: number; rest: number } {
  if (count < 1) return { each: 0, rest: total };
  const each = Math.floor(total / count);
  return { each, rest: total - each * count };
}

/**
 * The next level, where a character of `level` holding `experiencePoints` has
 * the points for it; null short of them, at level 20 and without a level.
 */
export function levelReached(level: unknown, experiencePoints: number): number | null {
  if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level >= XP_BY_LEVEL.length) return null;
  return experiencePoints >= XP_BY_LEVEL[level] ? level + 1 : null;
}
