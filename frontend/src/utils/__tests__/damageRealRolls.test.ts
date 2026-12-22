// Added for Mistwarden on 2026-12-16.
/**
 * The symbols of the dice log on rolls made the way the app makes them: attackDamageRoll (the sheet) -> damageParts of dice.roll ->
 * withDamageParts (the server, a granted die drops them) -> damageByType (the right column) and damageTermTypes (behind each dice term).
 */
import { describe, it, expect } from 'vitest';
import { rollDice } from '../dice-parser';
import { damageTermTypes, displayExpression, rollKindLabel, rollParts } from '../rollKinds';
import { attackDamageRoll } from '../sheetAttacks';
import { withGrantedDie } from '../rules/fifthEdition';
import { damageByType, withDamageParts, type AttackRider, type DamageRollPart } from '@/utils/rules/effects';

const rider = (name: string, expression: string, type: AttackRider['type']) => ({ name, damage: { expression, dice: 0, sides: null, bonus: 0, label: name }, effectName: name, on: true, type }) as AttackRider;
const attack = (damageRoll: string, riders: AttackRider[] = [], damageType = 'Piercing') => ({ name: 'Longbow', damageRoll, damageType, riders });
const favor = rider('Divine Favor', '+1d4', 'radiant');
const mark = rider("Hunter's Mark", '+1d6', null);
const sneak = rider('Sneak Attack', '+2d6', null);

/** What the server stores for a sent roll: the parts kept beside the dice, dropped where a granted die is added. */
function serverRoll(sent: { expression: string; purpose: string; damageParts: DamageRollPart[] }, granted?: number) {
  const expression = granted ? withGrantedDie(sent.expression, granted) : sent.expression;
  const purpose = granted ? `${sent.purpose} (+d${granted} Bardic Inspiration from Lia)` : sent.purpose;
  const breakdown = withDamageParts(rollDice(expression), granted ? undefined : sent.damageParts);
  return { expression, purpose, kind: 'damage', result: breakdown.total, breakdown };
}
const symbols = (roll: ReturnType<typeof serverRoll>) => ({ sums: damageByType(roll)?.map((p) => p.type) ?? null, terms: damageTermTypes(roll) });

describe('which real rolls show symbols', () => {
  it('a weapon hit with Divine Favor: two types, a symbol per sum and per term', () => {
    expect(symbols(serverRoll(attackDamageRoll(attack('1d8+3', [favor]))))).toEqual({ sums: ['piercing', 'radiant'], terms: ['piercing', 'radiant'] });
  });

  it("Hunter's Mark and Sneak Attack name no type: they take the weapon's, one type, a symbol behind every die", () => {
    expect(symbols(serverRoll(attackDamageRoll(attack('1d8+3', [mark]))))).toEqual({ sums: ['piercing'], terms: ['piercing', 'piercing'] });
    expect(symbols(serverRoll(attackDamageRoll(attack('1d8+3', [sneak, favor]))))).toEqual({ sums: ['piercing', 'radiant'], terms: ['piercing', 'piercing', 'radiant'] });
  });

  it('a weapon with no type of its own: the parts are known, so the amounts keep their place, with no symbol', () => {
    expect(symbols(serverRoll(attackDamageRoll(attack('1d8+3', [favor], ''))))).toEqual({ sums: [null, 'radiant'], terms: [null, 'radiant'] });
    expect(symbols(serverRoll(attackDamageRoll(attack('1d8+3', [mark], ''))))).toEqual({ sums: [null], terms: [null, null] });
  });

  it('a spell with two types is two rolls, each of one type', () => {
    for (const [expression, type] of [['8d6', 'fire'], ['1d8', 'radiant']] as const) {
      const roll = serverRoll({ expression, purpose: 'Flame Strike Damage', damageParts: [{ expression, type }] });
      expect(symbols(roll)).toEqual({ sums: [type], terms: [type] });
    }
  });

  it('a critical hit: doubled dice and the riders\' doubled dice keep their types', () => {
    const roll = serverRoll(attackDamageRoll(attack('1d8+3', [favor]), { critical: true }));
    expect(displayExpression(roll.expression)).toBe('2d8 + 2d4 + 3');
    expect(symbols(roll)).toEqual({ sums: ['piercing', 'radiant'], terms: ['piercing', 'radiant'] });
  });

  it('dice the player added, on a critical hit: each type keeps its own sum, for resistance and immunity', () => {
    const added = [{ label: 'Sneak Attack (2d6)', expression: '2d6', type: null }, { label: 'Divine Smite', expression: '2d8', type: 'radiant' as const }, { label: 'Rage', expression: '2', type: null }];
    const roll = serverRoll(attackDamageRoll(attack('1d8+3', [favor]), { critical: true, added }));
    expect(damageByType(roll)!.map((p) => p.type)).toEqual(['piercing', 'radiant']);
    const [piercing, radiant] = damageByType(roll)!;
    expect(piercing.amount + radiant.amount).toBe(roll.result);
    // The piercing sum holds the weapon's d8s and 3, Sneak Attack's d6s and Rage's 2; the radiant one Divine Favor's d4s and the smite's d8s.
    const rolls = roll.breakdown.rolls.filter((r) => r.type === 'dice');
    const faces = (i: number) => rolls[i].results!.reduce((a, b) => a + b, 0);
    expect(radiant.amount).toBe(faces(1) + faces(3));
    expect(piercing.amount).toBe(faces(0) + faces(2) + 3 + 2);
    expect(symbols(roll).terms).toEqual(['piercing', 'radiant', 'piercing', 'radiant']);
    expect(rollParts('damage', rollKindLabel({ purpose: roll.purpose }).label).damageTypes).toEqual(['piercing', 'radiant']);
  });

  it('a granted die (the server drops the parts): the total alone where the purpose names a rider or the bracket no longer ends the purpose', () => {
    expect(symbols(serverRoll(attackDamageRoll(attack('1d8+3', [favor])), 8))).toEqual({ sums: null, terms: null });
    expect(symbols(serverRoll(attackDamageRoll(attack('1d8+3')), 8))).toEqual({ sums: null, terms: null });
  });
});
