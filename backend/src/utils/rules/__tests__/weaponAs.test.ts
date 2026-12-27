// Added for Mistwarden on 2026-12-27.
/** What a feature lets a weapon count as (the `weaponAs` modifier): another ability for its attacks, a monk weapon, a finesse one. Made-up features. */
import { collectModifiers, deriveAttacks, type Modifier } from '../effects';
import { markedWeapons } from '../effects/attacks';
import { effectSchema } from '../../../validators/effects';
import { fifthEditionCharacterDataSchema } from '../../../validators/game-systems/fifthEdition.schema';

type Extra = Record<string, unknown>;
const s = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const NAME = 'Clockwork Hands';
const sheet = (modifier: Modifier, inventory: Extra[], extra: Extra = {}) => ({
  class: 'Monk', level: 11, classes: [{ name: 'Monk', level: 11 }], proficiencyBonus: 4,
  stats: { strength: s(8), dexterity: s(14), constitution: s(12), intelligence: s(18), wisdom: s(10), charisma: s(10) },
  inventory: inventory.map((row) => ({ equipped: true, ...row })),
  featuresAndTraits: [{ name: NAME, effects: [effectSchema.parse({ name: NAME, source: { kind: 'feature', name: NAME }, modifiers: [modifier] })] }], ...extra,
});
const rows = (data: unknown) => Object.fromEntries(deriveAttacks(data, collectModifiers({ sheet: data })).map((a) => [a.name, a]));
const term = (a: { toHit: { terms: Array<{ label: string; amount: number }> } }) => a.toHit.terms[0];

describe('an ability of the feature\'s own', () => {
  const magic: Modifier = { kind: 'weaponAs', magic: true, ability: 'int' };

  it('is used with a magic weapon, for the attack and the damage, and the breakdown says whose it is', () => {
    const { 'Longsword +1': sword, Mace, 'Unarmed Strike': fist } = rows(sheet(magic, [{ name: 'Longsword +1' }, { name: 'Mace' }]));
    expect(sword.ability).toBe('int');
    expect(term(sword)).toMatchObject({ label: `Intelligence (${NAME})`, amount: 4 });
    expect(sword.damageRoll).toBe('1d8+5');
    expect([Mace.ability, fist.ability]).toEqual(['dex', 'dex']);
    expect(term(Mace).label).toBe('Dexterity');
  });

  it('is left alone where another ability is higher', () => {
    const data = sheet(magic, [{ name: 'Longsword +1' }], { stats: { ...sheet(magic, []).stats, strength: s(20) } });
    expect(term(rows(data)['Longsword +1'])).toMatchObject({ label: 'Strength', amount: 5 });
  });

  it('is the marked weapon\'s alone, none without a mark, and none with a property it rules out', () => {
    const chosen: Modifier = { kind: 'weaponAs', onWeapon: 'chosenWeapon', ability: 'int', not: ['two-handed'] };
    const of = (...marked: string[]) => Object.values(rows(sheet(chosen, ['Mace', 'Rapier', 'Greatsword'].map((name) => ({ name, ...(marked.includes(name) && { chosenWeapon: true }) }))))).filter((a) => a.ability === 'int').map((a) => a.name);
    expect(of()).toEqual([]);
    expect(of('Rapier')).toEqual(['Rapier']);
    expect(of('Greatsword')).toEqual([]);
  });
});

describe('a weapon of a named kind', () => {
  it('counts as a monk weapon: Dexterity, the die, and said among its properties', () => {
    const data = sheet({ kind: 'weaponAs', names: ['Longsword', 'Shortbow'], monk: true }, [{ name: '+1 Longsword' }, { name: 'Battleaxe' }, { name: 'Shortbow' }]);
    const { '+1 Longsword': sword, Battleaxe, Shortbow } = rows(data);
    expect([sword.ability, sword.properties.at(-1)]).toEqual(['dex', `monk (${NAME})`]);
    expect([Shortbow.ability, Shortbow.damageRoll, Shortbow.dieFrom]).toEqual(['dex', '1d8+2', 'Martial Arts (d8)']);
    expect([Battleaxe.ability, Battleaxe.properties.join().includes('monk')]).toEqual(['str', false]);
  });

  it('a bow keeps Dexterity, however strong the monk is, and armor ends Martial Arts for it', () => {
    const as: Modifier = { kind: 'weaponAs', names: ['Shortbow'], monk: true };
    expect(rows(sheet(as, [{ name: 'Shortbow' }], { stats: { ...sheet(as, []).stats, strength: s(20) } })).Shortbow.ability).toBe('dex');
    expect(rows(sheet(as, [{ name: 'Shortbow' }, { name: 'Leather Armor', type: 'armor' }])).Shortbow.damageRoll).toBe('1d6+2');
  });

  it('has the finesse property', () => {
    const { Longsword } = rows(sheet({ kind: 'weaponAs', names: ['Longsword'], finesse: true }, [{ name: 'Longsword' }]));
    expect([Longsword.ability, Longsword.properties.includes('finesse')]).toEqual(['dex', true]);
  });
});

it('the mark is stored with the sheet, and a modifier that says nothing is refused', () => {
  const inventory = [{ name: 'Mace', equipped: true, chosenWeapon: true }];
  expect(fifthEditionCharacterDataSchema.shape.inventory.parse(inventory)).toEqual(inventory);
  expect(markedWeapons({ inventory })).toEqual({ chosenWeapon: 0 });
  const parse = (modifier: unknown) => effectSchema.safeParse({ name: NAME, source: { kind: 'feature', name: NAME }, modifiers: [modifier] }).success;
  expect([parse({ kind: 'weaponAs', magic: true, ability: 'int' }), parse({ kind: 'weaponAs', magic: true }), parse({ kind: 'weaponAs', ability: 'int' })]).toEqual([true, false, false]);
});
