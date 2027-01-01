// Added for Mistwarden on 2027-01-01.
/** What the bar asks of dice thrown at the table, read from the attacks it sends and the damage the server names. */
import { describe, expect, it } from 'vitest';
import type { CombatRequest } from '@/utils/rules/effects/combatEvent';
import { typedOf } from '../../useAskRoll';
import { d20Of, d20Question, damageQuestion, withFaces } from '../TypedDice';

const attack = (expression: string) => ({ kind: 'attack', roll: { expression } }) as unknown as Extract<CombatRequest, { kind: 'attack' }>;

describe('an attack\'s d20', () => {
  it.each([
    ['1d20+5', 1, null, '+5'], ['2d20kh1+5', 2, 'higher', '+5'], ['2d20kl1-1', 2, 'lower', '\u22121'], ['1d20+5+1d4-1d6', 1, null, '+5 +1d4 \u22121d6'], ['1d20', 1, null, ''],
  ])('%s', (expression, count, keep, adds) => {
    expect(d20Of(attack(expression))).toEqual({ count, keep, adds });
  });

  it('says what to type and what comes next', () => {
    expect(d20Question([attack('1d20')]).line).toBe('Roll a d20 and type what it shows. On a hit the app asks for the damage.');
    expect(d20Question([attack('2d20kl1+5')]).line).toBe('Roll two d20s and type both. The lower counts. The app adds the bonus. On a hit it asks for the damage.');
    expect(d20Question([attack('1d20+5+1d4')]).line).toBe('Roll a d20 and type what it shows. The app adds the bonus and rolls the other dice. On a hit it asks for the damage.');
    expect(d20Question([attack('1d20+5'), attack('2d20kh1+5')])).toMatchObject({
      line: 'Roll the d20s and type what each shows. The app adds the bonus. On a hit it asks for the damage.',
      fields: [{ label: 'Attack 1: your d20' }, { label: 'Attack 2: first d20' }, { label: 'Attack 2: second d20', adds: '+5' }],
    });
  });

  it('gives each attack its own faces', () => {
    expect(withFaces([attack('1d20+5'), attack('2d20kh1+5')], [9, 3, 18])).toMatchObject([{ typed: [9] }, { typed: [3, 18] }]);
  });

  it('comes to a total where it is rolled plainly after all', () => {
    expect(typedOf('2d20kl1+5', [20, 1])).toEqual({ total: 6, natural: 1 });
    expect(typedOf('1d20-1', [12])).toEqual({ total: 11 });
  });
});

describe('the damage dice', () => {
  const part = (dice: string, low: number, high: number, flat = 0) => ({ dice, low, high, flat, type: null });
  it('has one box for each part with dice', () => {
    expect(damageQuestion({ parts: [part('1d8', 1, 8, 3), part('', 0, 0, 2), part('2d6', 2, 12)] }).fields.map((f) => [f.label, f.adds])).toEqual([['Your 1d8', '+3'], ['Your 2d6', undefined]]);
  });
  it.each([
    [[part('1d8', 1, 8)], 'Roll the die and type what it shows. Then the app works out what the target takes.'],
    [[part('2d6', 2, 12, 3)], 'Roll the dice and type their sum. The app adds the bonus. Then it works out what the target takes.'],
    [[part('1d8', 1, 8), part('1d6', 1, 6)], 'Roll the dice and type the sum of each kind. Then the app works out what the target takes.'],
  ])('says what to type: %#', (parts, line) => {
    expect(damageQuestion({ parts }).line).toBe(line);
  });
});
