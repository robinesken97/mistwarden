// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { mobHits, neededRoll, repeatDamage } from './mobAttacks';

describe('a crowd that attacks', () => {
  it('hits as often as the odds say, rounded down', () => {
    expect(neededRoll(15, 4)).toBe(11);
    expect(mobHits(10, 15, 4)).toBe(5);
    expect(mobHits(3, 15, 4)).toBe(1);
    expect(mobHits(1, 15, 4)).toBe(0);
    // A 20 always hits, a 1 always misses.
    expect(mobHits(20, 40, 0)).toBe(1);
    expect(mobHits(20, 1, 9)).toBe(19);
    expect(mobHits(500, 10, 0)).toBe(27);
  });

  it('deals every hit its damage in one roll', () => {
    expect(repeatDamage('1d6+2', 3)).toBe('3d6+6');
    expect(repeatDamage('2d8+1d6-1', 2)).toBe('4d8+2d6-2');
    expect(repeatDamage('1', 4)).toBe('4');
  });
});
