// Added for Mistwarden on 2026-12-14.
/** Extra weapon dice on a critical hit: Brutal Critical (Barbarian) and Savage Attacks (Half-Orc), SRD 5.1. */
import { attackDamage, collectModifiers, critDiceOf, critExpression, deriveAttacks, sheetModifiers } from '../effects';
import { modifierSchema } from '../../../validators/effects';

const scores = { strength: { score: 16 }, dexterity: { score: 14 }, constitution: { score: 14 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 10 } };
const barbarian = (level: number, extra: Record<string, unknown> = {}) => ({
  level, proficiencyBonus: 3, stats: scores, classes: [{ name: 'Barbarian', level }], inventory: [{ name: 'Greataxe', equipped: true }, { name: 'Longbow', equipped: true }], ...extra,
});
const mods = (data: Record<string, unknown>) => collectModifiers({ sheet: data });

describe('critExpression with extra dice', () => {
  it('doubles every die and adds the extra to the first', () => {
    expect(critExpression('1d12+3')).toBe('2d12+3');
    expect(critExpression('1D12+2')).toBe('2d12+2');
    expect(critExpression('1d12+3', 1)).toBe('3d12+3');
    expect(critExpression('2d6+1d8+4', 2)).toBe('6d6+2d8+4');
    expect(critExpression('d8', 3)).toBe('5d8');
    expect(critExpression('4', 2)).toBe('4');
  });
});

describe('Brutal Critical', () => {
  it.each([[8, 0], [9, 1], [12, 1], [13, 2], [17, 3], [20, 3]])('Barbarian %i: %i extra dice on a melee crit', (level, count) => {
    const data = barbarian(level);
    expect(critDiceOf({ range: 5 }, mods(data), data).count).toBe(count);
  });

  it('not on a ranged attack', () => {
    const data = barbarian(17);
    expect(critDiceOf({ range: 150 }, mods(data), data).count).toBe(0);
  });

  it('not on a melee weapon thrown, whatever the range says', () => {
    const data = barbarian(17);
    for (const range of [5, 20]) expect(critDiceOf({ range, thrown: true }, mods(data), data).count).toBe(0);
    expect(critDiceOf({ range: 5, thrown: false }, mods(data), data).count).toBe(3);
  });

  it('collected by class level, whether the feature is listed or not', () => {
    expect(sheetModifiers(barbarian(13)).filter((m) => m.modifier.kind === 'critDice').map((m) => m.source.name)).toEqual(['Brutal Critical']);
  });

  it('the critical damage of the worked-out Greataxe row carries the extra dice', () => {
    const data = barbarian(13);
    const [axe] = deriveAttacks(data, mods(data));
    const extra = critDiceOf(axe, mods(data), data);
    expect(extra).toEqual({ count: 2, from: ['Brutal Critical'] });
    expect(attackDamage(axe, { critical: true, critDice: extra.count }).expression).toBe('4d12+3');
    // Not a critical hit: no extra dice.
    expect(attackDamage(axe, { critDice: extra.count }).expression).toBe('1d12+3');
  });
});

describe('Savage Attacks', () => {
  const orc = (level: number) => barbarian(level, { race: 'Half-Orc', featuresAndTraits: [{ name: 'Savage Attacks' }] });

  it('one extra die on a melee crit, adding to Brutal Critical', () => {
    const data = orc(9);
    expect(critDiceOf({ range: 5 }, mods(data), data)).toEqual({ count: 2, from: ['Brutal Critical', 'Savage Attacks'] });
  });

  it('alone at a low level, never at range', () => {
    const data = orc(1);
    expect(critDiceOf({ range: 5 }, mods(data), data)).toEqual({ count: 1, from: ['Savage Attacks'] });
    expect(critDiceOf({ range: 80 }, mods(data), data).count).toBe(0);
  });
});

describe('validator', () => {
  it('accepts a critDice modifier and refuses a bad one', () => {
    expect(modifierSchema.safeParse({ kind: 'critDice', count: 1, on: 'melee' }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'critDice', count: 1, on: 'thrown' }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'critDice', count: 1 }).success).toBe(false);
  });
});

describe('an extra crit die for any attack that deals its type of damage', () => {
  const data = barbarian(1);
  const any = mods(barbarian(1, { featuresAndTraits: [{ name: 'Test Pierce', effects: [{ name: 'Test Pierce', source: { kind: 'feature', name: 'Test Pierce' }, modifiers: [{ kind: 'critDice', count: 1, on: 'any', damageType: 'piercing' }] }] }] }));
  it.each([[5, 'piercing', 1], [150, 'piercing', 1], [150, 'slashing', 0]])('range %i, %s: %i', (range, damageType, count) => {
    expect(critDiceOf({ range, damageType }, any, data).count).toBe(count);
  });
  it('is a valid modifier', () => {
    expect(modifierSchema.safeParse({ kind: 'critDice', count: 1, on: 'any', damageType: 'piercing' }).success).toBe(true);
  });
});
