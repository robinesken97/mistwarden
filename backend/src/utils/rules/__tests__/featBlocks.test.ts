// Added for Mistwarden on 2026-12-26.
/** Blocks that wait on what a creature wears and holds: the sheet tags for them, and a bonus attack settled by them. */
import { bonusHooks } from '../effects/bonusAttacks';
import { collectModifiers, sheetTags } from '../effects/evaluate';
import type { Modifier } from '../effects/model';
import { fifthEditionShieldBonus } from '../fifthEdition';

const shield = { name: 'Shield', quantity: 1, equipped: true, armor: { kind: 'shield', base: 2 } };
const plate = { name: 'Plate', quantity: 1, equipped: true, armor: { kind: 'heavy', base: 18 } };
const weapon = (name: string, more = {}) => ({ name, quantity: 1, equipped: true, ...more });
const sheet = (inventory: unknown[], ...modifiers: Modifier[]) => ({
  stats: { strength: { score: 16 }, dexterity: { score: 16 } }, inventory,
  featuresAndTraits: [{ name: 'Test Drill', description: '', effects: [{ name: 'Test Drill', source: { kind: 'feature', name: 'Test Drill' }, modifiers }] }],
});

describe('sheet tags', () => {
  it('know a shield, heavy armor and a melee weapon in each hand', () => {
    expect(sheetTags(sheet([shield, plate]))).toMatchObject({ holdingShield: true, wearingHeavyArmor: true, meleeWeaponEachHand: false });
    expect(sheetTags(sheet([]))).toMatchObject({ holdingShield: false, wearingHeavyArmor: false });
    const each = (...rows: unknown[]) => sheetTags(sheet(rows)).meleeWeaponEachHand;
    expect(each(weapon('Longsword'), weapon('Battleaxe'))).toBe(true);
    expect(each(weapon('Longsword', { quantity: 2, hand: 'each' }))).toBe(true);
    expect(each(weapon('Longsword'))).toBe(false);
    expect(each(weapon('Longsword'), weapon('Hand crossbow'))).toBe(false);
    expect(each(weapon('Longsword', { hands: 2 }), weapon('Dagger'))).toBe(false);
  });

  it('give the shield with its magic', () => {
    expect(fifthEditionShieldBonus(sheet([]))).toBe(0);
    expect(fifthEditionShieldBonus(sheet([plate, { ...shield, name: 'Shield +1' }]))).toBe(3);
    expect(fifthEditionShieldBonus(sheet([{ ...shield, equipped: false }]))).toBe(0);
  });
});

it('a bonus shove that waits for a shield is there with one alone', () => {
  const shove: Modifier = { kind: 'bonusAttack', hook: { on: 'attackAction', unlock: { do: 'shove' } }, when: ['holdingShield'] };
  const hooks = (inventory: unknown[]) => bonusHooks(collectModifiers({ sheet: sheet(inventory, shove) })).length;
  expect(hooks([shield])).toBe(1);
  expect(hooks([plate])).toBe(0);
});
