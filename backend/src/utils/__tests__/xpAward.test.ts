/**
 * Experience points (utils/xpAward.ts): SRD 5.1 "Experience Points by
 * Challenge Rating" and "Character Advancement".
 *
 * Reads the frontend's XP_BY_LEVEL, so it is listed in cross-project-tests.txt.
 */

import fs from 'fs';
import path from 'path';
import { levelReached, splitXp, sumXp, xpOfChallengeRating, xpOfStatBlock, XP_BY_LEVEL } from '../xpAward';

const BY_CHALLENGE: Array<[string, number]> = [
  ['0', 10], ['1/8', 25], ['1/4', 50], ['1/2', 100], ['1', 200], ['2', 450], ['3', 700], ['4', 1100], ['5', 1800],
  ['6', 2300], ['7', 2900], ['8', 3900], ['9', 5000], ['10', 5900], ['11', 7200], ['12', 8400], ['13', 10000],
  ['14', 11500], ['15', 13000], ['16', 15000], ['17', 18000], ['18', 20000], ['19', 22000], ['20', 25000],
  ['21', 33000], ['22', 41000], ['23', 50000], ['24', 62000], ['25', 75000], ['26', 90000], ['27', 105000],
  ['28', 120000], ['29', 135000], ['30', 155000],
];

describe('the points of a stat block', () => {
  it.each(BY_CHALLENGE)('challenge %s is worth %i', (cr, xp) => {
    expect(xpOfChallengeRating(cr)).toBe(xp);
    expect(xpOfStatBlock({ challengeRating: cr })).toBe(xp);
  });

  it('reads a fraction written as a number', () => {
    expect([0, 0.125, 0.25, 0.5].map(xpOfChallengeRating)).toEqual([10, 25, 50, 100]);
  });

  it('takes the stat block\'s own xp first, 0 included', () => {
    expect(xpOfStatBlock({ challengeRating: '5', xp: 0 })).toBe(0);
    expect(xpOfStatBlock({ challengeRating: '0', xp: 0 }, '3')).toBe(0);
    expect(xpOfStatBlock({ xp: 450 })).toBe(450);
  });

  it('falls back to the library creature\'s challenge rating, after the stat block\'s', () => {
    expect(xpOfStatBlock({}, '1/4')).toBe(50);
    expect(xpOfStatBlock(null, '2')).toBe(450);
    expect(xpOfStatBlock({ challengeRating: '1' }, '2')).toBe(200);
  });

  it('is unknown without either, or with a rating the table does not hold', () => {
    for (const block of [null, undefined, {}, { challengeRating: '' }, { challengeRating: '31' }, { challengeRating: 'none' }, { xp: -5 }, { xp: 1.5 }]) {
      expect(xpOfStatBlock(block)).toBeNull();
    }
  });
});

describe('sum, share and level', () => {
  it('sums the known points and counts the unknown', () => {
    expect(sumXp([100, null, 0, 450])).toEqual({ sum: 550, unknown: 1 });
    expect(sumXp([])).toEqual({ sum: 0, unknown: 0 });
  });

  it('rounds the share down and names the rest', () => {
    expect(splitXp(1000, 3)).toEqual({ each: 333, rest: 1 });
    expect(splitXp(900, 3)).toEqual({ each: 300, rest: 0 });
    expect(splitXp(2, 3)).toEqual({ each: 0, rest: 2 });
    expect(splitXp(50, 0)).toEqual({ each: 0, rest: 50 });
  });

  it('names the next level once the points are there', () => {
    expect(levelReached(1, 299)).toBeNull();
    expect(levelReached(1, 300)).toBe(2);
    expect(levelReached(1, 100000)).toBe(2);
    expect(levelReached(19, 355000)).toBe(20);
    expect(levelReached(20, 999999)).toBeNull();
    expect(levelReached(undefined, 999999)).toBeNull();
  });

  it('holds the same level table as the frontend', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../../../../frontend/src/utils/characterBuilder.ts'), 'utf8');
    const printed = /export const XP_BY_LEVEL = \[([^\]]+)\]/.exec(source)![1];
    expect(printed.split(',').map(Number)).toEqual([...XP_BY_LEVEL]);
  });
});
