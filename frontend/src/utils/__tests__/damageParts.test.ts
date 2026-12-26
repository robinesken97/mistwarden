// Added for Mistwarden on 2026-12-16.
/**
 * Which part of a damage roll is of which type (rules/effects/damageParts.ts,
 * the same file on the server): what is kept beside the dice, how a roll reads
 * back, and that every roll the sheet sends passes the server's own check.
 */
import { describe, it, expect } from 'vitest';
import { rollDice, type RerollRule } from '../dice-parser';
import { rollKindLabel, rollParts } from '../rollKinds';
import { attackDamageRoll, sheetDerivedAttacks } from '../sheetAttacks';
import { fallRoll } from '@/components/campaign/tokenCard/handDamage';
import { addFlat, damageByType, readDamageType, soundDamageParts, withDamageParts, type AttackRider, type DamageRollPart } from '@/utils/rules/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

/** Dice that show these values in turn, each given as [value, sides]. */
const showing = (...dice: Array<[number, number]>) => { let i = 0; return () => { const [value, sides] = dice[i++]; return (value - 0.5) / sides; }; };
const part = (expression: string, type: DamageRollPart['type']): DamageRollPart => ({ expression, type });
/** A roll stored with its parts, as the server stores it. */
const stored = (parts: DamageRollPart[], random: () => number, reroll?: RerollRule) => {
  const expression = parts.map((p) => p.expression).join('+');
  const breakdown = withDamageParts(rollDice(expression, random, reroll), parts);
  return { breakdown, result: breakdown.total, kind: 'damage', purpose: 'Longbow Damage (piercing, radiant)' };
};

describe('damageByType', () => {
  it.each<[string, DamageRollPart[], Array<[number, number]>, Array<[string | null, number]>]>([
    ['two types', [part('1d8', 'piercing'), part('1d4', 'radiant')], [[7, 8], [3, 4]], [['piercing', 7], ['radiant', 3]]],
    ["a rider of the weapon's own type, as one amount", [part('1d8+4', 'piercing'), part('1d6', 'piercing'), part('1d4', 'radiant')], [[7, 8], [5, 6], [3, 4]], [['piercing', 16], ['radiant', 3]]],
    ['a critical hit with a rider', [part('2d8+4', 'piercing'), part('2d4', 'radiant')], [[7, 8], [2, 8], [3, 4], [4, 4]], [['piercing', 13], ['radiant', 7]]],
    ["the flat amount on the weapon's type", [part('1d8+3', 'slashing'), part('2d6+2', 'fire')], [[1, 8], [6, 6], [5, 6]], [['slashing', 4], ['fire', 13]]],
    ['an amount taken off', [part('1d4-1', 'piercing'), part('1d6-2', 'cold')], [[4, 4], [5, 6]], [['piercing', 3], ['cold', 3]]],
    ['a part of no known type', [part('1d8+2', null), part('1d4', 'radiant')], [[6, 8], [2, 4]], [[null, 8], ['radiant', 2]]],
    ['a weapon without dice', [part('4', 'bludgeoning'), part('1d6', 'bludgeoning'), part('1d4', 'radiant')], [[6, 6], [1, 4]], [['bludgeoning', 10], ['radiant', 1]]],
    ['dice that keep the highest', [part('2d8kh1+1', 'force'), part('1d4', 'cold')], [[2, 8], [7, 8], [1, 4]], [['force', 8], ['cold', 1]]],
  ])('splits %s', (_what, parts, dice, expected) => {
    const roll = stored(parts, showing(...dice));
    expect(roll.breakdown.parts).toEqual(parts);
    expect(damageByType(roll)).toEqual(expected.map(([type, amount]) => ({ type, amount })));
  });

  it('counts a die rolled again as it shows now', () => {
    const roll = stored([part('2d6+3', 'slashing'), part('1d4', 'radiant')], showing([1, 6], [6, 6], [4, 6], [2, 4]), (sides, value) => (sides === 6 && value <= 2 ? 'Great Weapon Fighting' : null));
    expect(roll.breakdown.rolls[0].rerolls).toHaveLength(1);
    expect(damageByType(roll)).toEqual([{ type: 'slashing', amount: 13 }, { type: 'radiant', amount: 2 }]);
  });

  it('reads spaces and capitals as the parser does', () => {
    const parts = [part('1D8 + 3', 'slashing'), part('1d4', 'radiant')];
    const breakdown = withDamageParts(rollDice('1d8+3 + 1d4', showing([5, 8], [2, 4])), parts);
    expect(damageByType({ breakdown, result: breakdown.total, kind: 'damage' })).toEqual([{ type: 'slashing', amount: 8 }, { type: 'radiant', amount: 2 }]);
  });

  it('is no damage where its kind says so, parts or not', () => {
    const roll = stored([part('1d8+4', 'piercing')], showing([7, 8]));
    expect(damageByType(roll)).not.toBeNull();
    expect(damageByType({ ...roll, kind: 'attack' })).toBeNull();
  });

  it('gives null where a type falls below 0: no defense reads that', () => {
    expect(damageByType(stored([part('1d4-3', 'piercing'), part('1d6', 'cold')], showing([1, 4], [5, 6])))).toBeNull();
    expect(damageByType(stored([part('1d4-3', 'piercing'), part('1d6', 'cold')], showing([4, 4], [5, 6])))).toEqual([{ type: 'piercing', amount: 1 }, { type: 'cold', amount: 5 }]);
  });

  it('gives null where the stored roll and its parts do not fit', () => {
    const good = stored([part('1d8+4', 'piercing'), part('1d4', 'radiant')], showing([7, 8], [3, 4]));
    expect(damageByType(good)).not.toBeNull();
    const broken = (over: Record<string, unknown>) => damageByType({ ...good, breakdown: { ...good.breakdown, ...over } });
    expect(broken({ parts: [part('1d8+4', 'piercing')] })).toBeNull();
    expect(broken({ parts: [] })).toBeNull();
    expect(broken({ parts: 'piercing' })).toBeNull();
    expect(broken({ rolls: undefined })).toBeNull();
    expect(broken({ rolls: good.breakdown.rolls.slice(0, 2) })).toBeNull();
    expect(broken({ rolls: [null, null, null] })).toBeNull();
    expect(broken({ rolls: [...good.breakdown.rolls].reverse() })).toBeNull();
    expect(broken({ formula: undefined })).toBeNull();
    expect(broken({ formula: '7 - 4 + 3' })).toBeNull();
    expect(broken({ formula: '7 * 4 + 3' })).toBeNull();
    expect(broken({ formula: '8 + 4 + 3' })).toBeNull();
    expect(damageByType({ ...good, result: good.result + 1 })).toBeNull();
  });

  it('gives null for dice changed after the roll was written: a die added to it', () => {
    const parts = [part('1d8+4', 'piercing')];
    const breakdown = withDamageParts(rollDice('1d8+4+1d6', showing([7, 8], [3, 6])), parts);
    expect(breakdown).not.toHaveProperty('parts');
    expect(damageByType({ breakdown, result: breakdown.total, kind: 'damage', purpose: 'Longbow Damage (piercing) (+d6 Bardic Inspiration from Lia)' })).toBeNull();
  });
});

describe('a roll without parts', () => {
  const old = (purpose: string | null, kind: string | null = 'damage') => damageByType({ breakdown: rollDice('1d8+3', showing([5, 8])), result: 8, kind, purpose });

  it('is all of the one type its purpose names', () => {
    expect(old('Longsword Damage (slashing)')).toEqual([{ type: 'slashing', amount: 8 }]);
    expect(old('Dagger (Off-hand) Damage (Piercing, Critical)', null)).toEqual([{ type: 'piercing', amount: 8 }]);
  });

  it.each([
    'Longbow Damage (piercing, Hunter\'s Mark +1d6)', 'Longbow Damage (radiant, Divine Favor +1d4)', 'Greatsword Damage (slashing, Heavy Swing +10)',
    'Longbow Damage (piercing, radiant)', 'Longsword Damage (Two-handed)', 'Longsword Damage', 'Longsword Damage (slashing) (+d6 Bardic Inspiration from Lia)', null,
  ])('is its total alone: %s', (purpose) => { expect(old(purpose)).toBeNull(); });

  it('is no damage where its kind says so', () => {
    expect(old('Trap damage (fire)', 'custom')).toBeNull();
  });

  it("names a zone's and a fall's type, and the log shows it", () => {
    const fall = fallRoll('Cult Fanatic', 20);
    for (const [purpose, type] of [['Moonbeam damage (radiant)', 'radiant'], ['purpose' in fall ? fall.purpose : '', 'bludgeoning']]) {
      expect(old(purpose)).toEqual([{ type, amount: 8 }]);
      const { kind, label } = rollKindLabel({ kind: 'damage', purpose });
      expect(rollParts(kind, label).damageTypes).toEqual([type]);
    }
  });
});

describe('soundDamageParts', () => {
  const nine = Array.from({ length: 9 }, () => part('1d4', 'fire'));
  it.each<[string, unknown, string]>([
    ['no list', { expression: '1d8', type: 'fire' }, '1d8'],
    ['an empty list', [], '1d8'],
    ['more than 8 parts', nine, nine.map((p) => p.expression).join('+')],
    ['a type there is not', [{ expression: '1d8', type: 'plasma' }], '1d8'],
    ['a part without its type', [{ expression: '1d8' }], '1d8'],
    ['a part that is null', [null], '1d8'],
    ['an expression that is no text', [{ expression: 8, type: 'fire' }], '8'],
    ['other dice', [part('1d10', 'fire')], '1d8'],
    ['parts in another order', [part('1d4', 'fire'), part('1d8', 'cold')], '1d8+1d4'],
    ['a part short of a term', [part('1d8+', 'fire'), part('3', 'cold')], '1d8++3'],
    ['parts that multiply', [part('1d8*2', 'fire')], '1d8*2'],
  ])('refuses %s', (_what, raw, expression) => { expect(soundDamageParts(raw, expression)).toBeNull(); });

  it('keeps the expression and the type alone', () => {
    expect(soundDamageParts([{ expression: '1d8', type: 'fire', label: 'Goblin King' }], '1d8')).toEqual([part('1d8', 'fire')]);
  });
});

// A part the server drops is dropped without a word, so what the sheet sends is checked here with the server's own check.
describe('what the sheet sends passes the server\'s check', () => {
  const rider = (name: string, expression: string, type: AttackRider['type']) => ({ name, damage: { expression, dice: 0, sides: null, bonus: 0, label: name }, effectName: name, on: true, type }) as AttackRider;
  const attack = (damageRoll: string, riders: AttackRider[] = [], damageType = 'Slashing') => ({ name: 'Longsword', damageRoll, damageType, riders });
  /** Two light weapons in the hands of a weak character (Strength 6, Dexterity 8): the off-hand attack takes the penalty off its damage. */
  const offHand = sheetDerivedAttacks({
    level: 1, proficiencyBonus: 2, stats: { strength: { score: 6 }, dexterity: { score: 8 } },
    inventory: [{ name: 'Shortsword', equipped: true }, { name: 'Dagger', equipped: true }],
  } as unknown as FifthEditionCharacterData).find((a) => a.name === 'Dagger (Off-hand)')!;
  const favor = rider('Divine Favor', '+1d4', 'radiant');
  const spell = { expression: addFlat('8d6', 5), type: 'fire' };

  it.each<[string, { expression: string; damageParts: DamageRollPart[] }, Array<DamageRollPart['type']>]>([
    ['a critical hit', attackDamageRoll(attack('1d8+3', [favor]), { critical: true }), ['slashing', 'radiant']],
    ['a critical hit with extra dice', attackDamageRoll(attack('1d12+3', [favor]), { critical: true, critDice: 2 }), ['slashing', 'radiant']],
    ['two-handed', attackDamageRoll(attack('1d10+3', [favor]), { label: 'Two-handed' }), ['slashing', 'radiant']],
    ['off-hand with a negative modifier', attackDamageRoll(offHand), ['piercing']],
    ['a rider with a flat bonus of its own', attackDamageRoll(attack('1d8+3', [rider('Flame', '+2d6+3', 'fire'), rider('Chill', '+1d6-1', 'cold')])), ['slashing', 'fire', 'cold']],
    ['a weapon without dice', attackDamageRoll(attack('4', [favor], 'bludgeoning')), ['bludgeoning', 'radiant']],
    ['a weapon typed with spaces', attackDamageRoll(attack('1d8 - 1', [favor])), ['slashing', 'radiant']],
    ['a spell part with a flat bonus', { expression: spell.expression, damageParts: [part(spell.expression, readDamageType(spell.type))] }, ['fire']],
  ])('%s', (_what, sent, types) => {
    const breakdown = withDamageParts(rollDice(sent.expression), sent.damageParts);
    expect(breakdown.parts).toEqual(sent.damageParts);
    const typed = damageByType({ breakdown, result: breakdown.total, kind: 'damage' });
    expect(typed?.map((p) => p.type)).toEqual(types);
  });

  it('a fixed damage is not doubled by a critical hit, its rider is', () => {
    const alone = attackDamageRoll(attack('4', [], 'bludgeoning'), { critical: true });
    expect(alone.expression).toBe('4');
    expect(alone.damageParts).toEqual([part('4', 'bludgeoning')]);
    const withRider = attackDamageRoll(attack('4', [favor], 'bludgeoning'), { critical: true });
    expect(withRider.expression).toBe('4+2d4');
    expect(withRider.damageParts).toEqual([part('4', 'bludgeoning'), part('2d4', 'radiant')]);
  });

  it('the off-hand attack takes its penalty off', () => {
    expect(offHand.damageRoll).toBe('1d4-1');
  });
});

describe('a copied term with the typographic minus', () => {
  it('matches the expression the roll was stored under', () => {
    expect(soundDamageParts([{ expression: '1d8 \u2212 1', type: null }], '1d8-1')).not.toBeNull();
  });
});
