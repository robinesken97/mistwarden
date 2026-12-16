// Added for Mistwarden on 2026-12-16.
/**
 * The symbol behind a dice term of the log's formula (rollKinds.ts damageTermTypes): which term of the printed formula is of which type,
 * read from the parts a damage roll is stored with, in the order displayExpression prints the dice terms. Rolls are made by the real
 * parser with the dice shown, and stored with their parts, as the server stores them.
 */
import { describe, it, expect } from 'vitest';
import { rollDice } from '../dice-parser';
import { damageTermTypes, displayExpression } from '../rollKinds';
import { withDamageParts, type DamageRollPart } from '@/utils/rules/effects/damageParts';

const part = (expression: string, type: DamageRollPart['type']): DamageRollPart => ({ expression, type });
/** Dice that show these values in turn, each given as [value, sides]. */
const showing = (...dice: Array<[number, number]>) => { let i = 0; return () => { const [value, sides] = dice[i++]; return (value - 0.5) / sides; }; };
const stored = (parts: DamageRollPart[], random: () => number, over: { kind?: string; purpose?: string } = {}) => {
  const expression = parts.map((p) => p.expression).join('+');
  const breakdown = withDamageParts(rollDice(expression, random), parts);
  return { expression, result: breakdown.total, kind: 'damage', purpose: 'Longbow Damage (piercing, radiant)', breakdown, ...over };
};

describe('damageTermTypes', () => {
  it('gives every dice term of a one-type roll its type, and none a flat part', () => {
    const roll = stored([part('1d8+4', 'piercing'), part('1d6', 'piercing')], showing([5, 8], [3, 6]));
    expect(displayExpression(roll.expression)).toBe('1d8 + 1d6 + 4');
    expect(damageTermTypes(roll)).toEqual(['piercing', 'piercing']);
  });

  it('gives each term the type of its own part, in the order the formula prints them (flat parts folded to the end)', () => {
    const roll = stored([part('2d8+4', 'piercing'), part('1d6', 'radiant')], showing([6, 8], [7, 8], [3, 6]));
    expect(displayExpression(roll.expression)).toBe('2d8 + 1d6 + 4');
    expect(damageTermTypes(roll)).toEqual(['piercing', 'radiant']);
    // The flat number first in a part changes nothing: it is no dice term.
    expect(damageTermTypes(stored([part('3+1d8', 'slashing'), part('2d6', 'fire')], showing([2, 8], [4, 6], [1, 6])))).toEqual(['slashing', 'fire']);
  });

  it('tells the same die apart in two types', () => {
    const roll = stored([part('4d6', 'fire'), part('4d6', 'radiant')], showing(...[6, 2, 5, 3, 4, 4, 1, 6].map((v): [number, number] => [v, 6])));
    expect(displayExpression(roll.expression)).toBe('4d6 + 4d6');
    expect(damageTermTypes(roll)).toEqual(['fire', 'radiant']);
  });

  it('reads a critical hit as rolled (the doubled dice are the terms), and a kept-highest suffix as one term', () => {
    const crit = stored([part('4d8+4', 'piercing'), part('2d4', 'radiant')], showing(...[[7, 8], [2, 8], [5, 8], [3, 8], [3, 4], [4, 4]] as Array<[number, number]>));
    expect(displayExpression(crit.expression)).toBe('4d8 + 2d4 + 4');
    expect(damageTermTypes(crit)).toEqual(['piercing', 'radiant']);
    expect(damageTermTypes(stored([part('2d8kh1+1', 'force'), part('1d4', 'cold')], showing([2, 8], [7, 8], [1, 4])))).toEqual(['force', 'cold']);
  });

  it('gives null for a term of a part with no known type, and keeps the others', () => {
    expect(damageTermTypes(stored([part('1d8+2', null), part('1d4', 'radiant')], showing([6, 8], [2, 4])))).toEqual([null, 'radiant']);
  });

  it('keeps a stored roll whole where a defense applies: resistance halves the hit point change, not the roll', () => {
    // The parts are the roll's, whatever the target resists later; a half-damage expression is no plain sum, so it has no parts and no symbol.
    expect(damageTermTypes(stored([part('8d6', 'fire')], showing(...[4, 6, 3, 5, 2, 6, 1, 2].map((v): [number, number] => [v, 6]))))).toEqual(['fire']);
    const half = { expression: '(8d6)/2', result: 14, kind: 'damage', purpose: 'Fireball Damage (fire)', breakdown: { expression: '(8d6)/2', total: 14, formula: '29 / 2', rolls: [{ type: 'dice' as const, notation: '8d6', total: 29 }], parts: [part('(8d6)/2', 'fire')] } };
    expect(damageTermTypes(half)).toBeNull();
  });

  it('gives null for healing, and for a roll whose parts do not fit what was rolled', () => {
    const heal = stored([part('2d8+7', 'radiant')], showing([5, 8], [6, 8]), { kind: 'heal', purpose: 'Cure Wounds Healing (2nd level, WIS +3)' });
    expect(damageTermTypes(heal)).toBeNull();
    const roll = stored([part('1d8+4', 'piercing'), part('1d4', 'radiant')], showing([7, 8], [3, 4]));
    expect(damageTermTypes({ ...roll, result: roll.result + 1 })).toBeNull();
    expect(damageTermTypes({ ...roll, breakdown: { ...roll.breakdown, parts: [part('1d8+4', 'piercing')] } })).toBeNull();
  });

  it('reads a roll stored before the parts by its purpose: one type gives every term that type, anything less sure none', () => {
    const old = (purpose: string) => {
      const breakdown = rollDice('1d8+1d6+3', showing([5, 8], [2, 6]));
      return { expression: '1d8+1d6+3', result: breakdown.total, kind: 'damage', purpose, breakdown };
    };
    expect(damageTermTypes(old('Longsword Damage (slashing)'))).toEqual(['slashing', 'slashing']);
    expect(damageTermTypes(old('Longsword Damage (slashing, radiant)'))).toBeNull();
    expect(damageTermTypes(old("Longsword Damage (slashing, Hunter's Mark +1d6)"))).toBeNull();
    expect(damageTermTypes(old('Hand of Mystery Damage'))).toBeNull();
  });
});
