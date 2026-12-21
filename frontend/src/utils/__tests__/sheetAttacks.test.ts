import { describe, expect, it } from 'vitest';
import { attackFacts } from '@/utils/sheetAttacks';

describe("an attack's facts", () => {
  it('says a range once: the normal and long range with the unit, in the place of the normal range', () => {
    expect(attackFacts(150, ['ammunition', 'heavy', 'range 150/600', 'two-handed'])).toEqual({ label: 'Range', distance: '150/600 ft', properties: ['ammunition', 'heavy', 'two-handed'] });
  });
  it('gives a thrown weapon its unit, keeps a single range, and reads a reach as a reach', () => {
    expect(attackFacts(5, ['finesse', 'thrown (20/60)'])).toEqual({ label: 'Reach', distance: '5 ft', properties: ['finesse', 'thrown 20/60 ft'] });
    expect(attackFacts(120, [])).toEqual({ label: 'Range', distance: '120 ft', properties: [] });
    expect(attackFacts(undefined, ['light'])).toEqual({ label: 'Range', distance: null, properties: ['light'] });
  });
});
