// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { passivePerceptionOf, typicalFor, withRating, xpForCr } from './crTables';
import { CHALLENGE_RATINGS } from './rules/fifthEdition';
import type { NpcStatBlock } from '@/types';

const block = (more: object = {}) => ({ speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 }, ...more }) as unknown as NpcStatBlock;

describe('challenge rating figures', () => {
  it('has XP and typical figures for every rating, none falling as it rises', () => {
    let last = typicalFor('0')!;
    for (const cr of CHALLENGE_RATINGS) {
      expect(xpForCr(cr)).toBeGreaterThan(0);
      const typical = typicalFor(cr)!;
      for (const key of Object.keys(typical) as Array<keyof typeof typical>) expect(typical[key]).toBeGreaterThanOrEqual(last[key]);
      last = typical;
    }
    expect(typicalFor(undefined)).toBeNull();
  });

  it('carries the XP with the rating, but not over a number of the DM\'s own', () => {
    expect(withRating(block(), '5').xp).toBe(1800);
    expect(withRating(block({ challengeRating: '5', xp: 1800 }), '2').xp).toBe(450);
    expect(withRating(block({ challengeRating: '5', xp: 999 }), '2').xp).toBe(999);
  });

  it('works passive Perception out of the skill, else Wisdom', () => {
    expect(passivePerceptionOf(block())).toBe(12);
    expect(passivePerceptionOf(block({ skills: { perception: 5 } }))).toBe(15);
  });
});
