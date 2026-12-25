import { describe, expect, it } from 'vitest';
import { hitDie, immuneTypes } from '../model';

describe('creature model', () => {
  it('reads the plain immunities only', () => {
    expect(immuneTypes('Acid, poison')).toEqual(['acid', 'poison']);
    expect(immuneTypes('bludgeoning from nonmagical attacks')).toEqual([]);
    expect(immuneTypes(undefined)).toEqual([]);
  });

  it('takes the die from the hit dice', () => {
    expect(hitDie('17d12 + 85')).toBe(12);
    expect(hitDie(undefined)).toBe(8);
  });
});
