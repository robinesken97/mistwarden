import { describe, expect, it } from 'vitest';
import { addDice, cantripSteps, damageAddsUp, damageParts, noDamageOnCast, readHigherLevel, spellDamage } from '../spellDice';
import { diceExpressionProblem } from '../diceExpression';

const FIREBALL = { damage: '8d6 fire', higherLevel: '1d6', spellLevel: 3, characterLevel: 9 };
const first = (input: Parameters<typeof spellDamage>[0]) => spellDamage(input)[0]?.expression;

describe('readHigherLevel', () => {
  it('reads the three forms the library stores', () => {
    expect(readHigherLevel('1d6')).toEqual({ kind: 'slot', dice: '1d6', every: 1 });
    expect(readHigherLevel('1d8/2')).toEqual({ kind: 'slot', dice: '1d8', every: 2 });
    expect(readHigherLevel('cantrip:1d10')).toEqual({ kind: 'cantrip', dice: '1d10' });
  });
  it('treats text, empty and null as no dice', () => {
    expect(readHigherLevel('Target one more creature')).toBeNull();
    expect(readHigherLevel('')).toBeNull();
    expect(readHigherLevel(null)).toBeNull();
  });
});

describe('damageParts', () => {
  it('splits entries and their types', () => {
    expect(damageParts('2d6 fire; 1d8 radiant')).toEqual([
      { expression: '2d6', type: 'fire', scaled: false }, { expression: '1d8', type: 'radiant', scaled: false },
    ]);
    expect(damageParts('1d4+1 force')[0].expression).toBe('1d4+1');
  });
  it('skips what is not dice', () => {
    expect(damageParts('half on save')).toEqual([]);
    expect(damageParts(null)).toEqual([]);
  });
});

describe('addDice', () => {
  it('adds the same die', () => {
    expect(addDice('8d6', '1d6', 1)).toBe('9d6');
    expect(addDice('8d6', '1d6', 2)).toBe('10d6');
  });
  it('keeps the modifier', () => expect(addDice('1d4+1', '1d4', 2)).toBe('3d4+1'));
  it('adds a different die after', () => expect(addDice('1d8', '1d6', 1)).toBe('1d8+1d6'));
  it('leaves what it cannot read', () => expect(addDice('lots', '1d6', 1)).toBe('lots'));
});

describe('spell damage upcast', () => {
  it('rolls the base dice at the spell level and below', () => {
    expect(first({ ...FIREBALL, slotLevel: 3 })).toBe('8d6');
    expect(first({ ...FIREBALL })).toBe('8d6');
  });
  it('adds one die per slot level above', () => {
    expect(first({ ...FIREBALL, slotLevel: 4 })).toBe('9d6');
    expect(first({ ...FIREBALL, slotLevel: 5 })).toBe('10d6');
    expect(first({ ...FIREBALL, slotLevel: 9 })).toBe('14d6');
  });
  it('rounds a per-two-levels step down', () => {
    const input = { damage: '4d8 radiant', higherLevel: '1d8/2', spellLevel: 2, characterLevel: 9 };
    expect(first({ ...input, slotLevel: 3 })).toBe('4d8');
    expect(first({ ...input, slotLevel: 4 })).toBe('5d8');
    expect(first({ ...input, slotLevel: 5 })).toBe('5d8');
    expect(first({ ...input, slotLevel: 6 })).toBe('6d8');
  });
  it('changes no dice when higherLevel is text or missing', () => {
    expect(first({ ...FIREBALL, higherLevel: 'One more target', slotLevel: 5 })).toBe('8d6');
    expect(first({ ...FIREBALL, higherLevel: null, slotLevel: 5 })).toBe('8d6');
  });
  it('grows only the first of several entries and marks it scaled', () => {
    const parts = spellDamage({ damage: '3d6 fire; 1d8 radiant', higherLevel: '1d6', spellLevel: 2, slotLevel: 4, characterLevel: 9 });
    expect(parts.map((p) => p.expression)).toEqual(['5d6', '1d8']);
    expect(parts.map((p) => p.scaled)).toEqual([true, false]);
  });
  it('gives nothing for a spell without damage dice', () => expect(spellDamage({ ...FIREBALL, damage: null, slotLevel: 5 })).toEqual([]));
  it('builds expressions the dice parser rolls', () => {
    for (const slot of [3, 4, 5, 9]) expect(diceExpressionProblem(first({ ...FIREBALL, slotLevel: slot })!)).toBeNull();
    expect(diceExpressionProblem(first({ damage: '1d8 fire', higherLevel: '1d6', spellLevel: 1, slotLevel: 3, characterLevel: 5 })!)).toBeNull();
    expect(diceExpressionProblem(first({ damage: '1d4+1 force', higherLevel: '1d4', spellLevel: 1, slotLevel: 4, characterLevel: 5 })!)).toBeNull();
  });
});

describe('cantrip damage', () => {
  const FIRE_BOLT = { damage: '1d10 fire', higherLevel: 'cantrip:1d10', spellLevel: 0 };
  it('steps at character level 5, 11 and 17', () => {
    expect([1, 4, 5, 10, 11, 16, 17, 20].map(cantripSteps)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect([1, 4, 5, 10, 11, 16, 17, 20].map((characterLevel) => first({ ...FIRE_BOLT, characterLevel }))).toEqual(
      ['1d10', '1d10', '2d10', '2d10', '3d10', '3d10', '4d10', '4d10'],
    );
  });
  it('ignores the slot level', () => expect(first({ ...FIRE_BOLT, characterLevel: 5, slotLevel: 3 })).toBe('2d10'));
  it('does not grow a leveled spell by a cantrip step, nor a cantrip by a slot step', () => {
    expect(first({ damage: '8d6 fire', higherLevel: 'cantrip:1d6', spellLevel: 3, characterLevel: 17, slotLevel: 3 })).toBe('8d6');
    expect(first({ damage: '1d10 fire', higherLevel: '1d6', spellLevel: 0, characterLevel: 17 })).toBe('1d10');
  });
});

describe('a flat higher-level step (a healing spell\'s)', () => {
  it('reads as a step but changes no damage dice', () => {
    expect(readHigherLevel('10')).toEqual({ kind: 'slot', dice: '10', every: 1 });
    expect(spellDamage({ damage: '8d6 fire', higherLevel: '10', spellLevel: 6, slotLevel: 8, characterLevel: 15 })[0].expression).toBe('8d6');
  });
});

describe('which of several entries grow', () => {
  const TWO = { damage: '2d8 fire; 4d6 cold', higherLevel: '1d8', spellLevel: 1, slotLevel: 3, characterLevel: 5 };
  const grown = (input: Partial<Parameters<typeof spellDamage>[0]>) => spellDamage({ ...TWO, ...input }).map((p) => p.expression);
  it('grows the first where the row says nothing', () => expect(grown({})).toEqual(['4d8', '4d6']));
  it('grows the entry of the type the row names, else the first', () => {
    expect(grown({ scaledDamage: 'cold' })).toEqual(['2d8', '4d6+2d8']);
    expect(grown({ scaledDamage: 'radiant' })).toEqual(['4d8', '4d6']);
  });
  it('grows every alternative where the row says all', () => {
    expect(grown({ scaledDamage: 'all' })).toEqual(['4d8', '4d6+2d8']);
    expect(grown({ damage: '1d8 necrotic; 1d12 necrotic', higherLevel: 'cantrip:die', spellLevel: 0, scaledDamage: 'all' })).toEqual(['2d8', '2d12']);
  });
  it('adds uneven steps from their slot level on', () => {
    const at = (slotLevel: number) => grown({ damage: '2d8 force', higherLevel: 'steps:3=1d8,5=2d8,7=3d8', slotLevel })[0];
    expect([2, 3, 4, 5, 7, 9].map(at)).toEqual(['2d8', '3d8', '3d8', '4d8', '5d8', '5d8']);
  });
});

describe('a row\'s flags before the SRD names', () => {
  it('reads the name only where the row says nothing', () => {
    expect([damageAddsUp('Flame Strike'), damageAddsUp('Flame Strike', false), damageAddsUp('Twin Blast', true), damageAddsUp('Twin Blast', null)]).toEqual([true, false, true, false]);
    expect([noDamageOnCast('Web'), noDamageOnCast('Web', false), noDamageOnCast('Twin Blast', true), noDamageOnCast('Twin Blast', null)]).toEqual([true, false, true, false]);
  });
});
