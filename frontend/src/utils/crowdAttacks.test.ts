// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { crowdHits, mostHits, neededRoll, repeatDamage, withoutOtherDamage } from './crowdAttacks';

describe('a crowd that attacks', () => {
  it('hits as often as the odds say, rounded down', () => {
    expect(neededRoll(15, 4)).toBe(11);
    expect(crowdHits(10, 15, 4)).toBe(5);
    expect(crowdHits(3, 15, 4)).toBe(1);
    expect(crowdHits(1, 15, 4)).toBe(0);
    // A 20 always hits, a 1 always misses.
    expect(crowdHits(20, 40, 0)).toBe(1);
    expect(crowdHits(20, 1, 9)).toBe(19);
    expect(crowdHits(500, 10, 0)).toBe(27);
  });

  it("leaves a versatile weapon's other damage out, and keeps within 100 dice", () => {
    expect(withoutOtherDamage('Hit: 6 (1d8 + 2) slashing damage, or 7 (1d10 + 2) slashing damage if used with two hands, plus 3 (1d6) fire damage.'))
      .toBe('Hit: 6 (1d8 + 2) slashing damage, plus 3 (1d6) fire damage.');
    expect(withoutOtherDamage('Hit: 10 (4d4) piercing damage, or 5 (2d4) piercing damage if the swarm has half of its hit points or fewer.'))
      .toBe('Hit: 10 (4d4) piercing damage.');
    expect(mostHits('4d6+2d8+3')).toBe(16);
    expect(mostHits('1')).toBe(50);
  });

  it('deals every hit its damage in one roll', () => {
    expect(repeatDamage('1d6+2', 3)).toBe('3d6+6');
    expect(repeatDamage('2d8+1d6-1', 2)).toBe('4d8+2d6-2');
    expect(repeatDamage('1', 4)).toBe('4');
  });
});
