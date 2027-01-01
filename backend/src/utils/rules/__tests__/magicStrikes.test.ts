// Added for Mistwarden on 2026-12-27.
/** Whose attacks count as magical (the `magicStrikes` modifier): named attacks, weapons a feature makes monk weapons, a beast form's. Made-up features. */
import { collectModifiers, deriveAttacks, type Modifier } from '../effects';
import { formView } from '../transform';
import { effectSchema } from '../../../validators/effects';

const s = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const NAME = 'Gleaming Edge';
const effects = (...modifiers: Modifier[]) => [effectSchema.parse({ name: NAME, source: { kind: 'feature', name: NAME }, modifiers })];
const sheet = (modifiers: Modifier[], inventory: string[] = []) => ({
  class: 'Monk', level: 6, classes: [{ name: 'Monk', level: 6 }], proficiencyBonus: 3,
  stats: { strength: s(8), dexterity: s(14), constitution: s(12), intelligence: s(18), wisdom: s(10), charisma: s(10) },
  inventory: inventory.map((name) => ({ name, equipped: true })), featuresAndTraits: [{ name: NAME, effects: effects(...modifiers) }],
});
const magical = (data: unknown) => deriveAttacks(data, collectModifiers({ sheet: data })).filter((a) => a.properties.includes(`magical (${NAME})`)).map((a) => a.name);

describe('magicStrikes', () => {
  it('makes the attacks it names magical, a weapon or a feature\'s own', () => {
    expect(magical(sheet([{ kind: 'magicStrikes', names: ['Shortbow'] }], ['Shortbow', 'Dagger']))).toEqual(['Shortbow']);
    const gore: Modifier = { kind: 'attack', attack: { name: 'Gore', abilities: ['str'], die: { count: 1, sides: 6 }, damageType: 'piercing' } };
    expect(magical(sheet([gore, { kind: 'magicStrikes', names: ['Gore'] }], ['Dagger']))).toEqual(['Gore']);
  });

  it('makes the weapons a feature lets count as monk weapons magical, no other', () => {
    expect(magical(sheet([{ kind: 'weaponAs', names: ['Longsword'], monk: true }, { kind: 'magicStrikes', of: 'monkWeapon' }], ['Longsword', 'Dagger']))).toEqual(['Longsword']);
  });

  it('makes a beast form\'s attacks magical, not the sheet\'s and not another creature\'s', () => {
    const data = sheet([{ kind: 'magicStrikes', of: 'beastForm' }], ['Dagger']);
    expect(magical(data)).toEqual([]);
    const as = (creatureType: string) => formView(data, { name: 'Shape', challengeRating: '1', creatureType, statBlock: {
      ac: 12, speed: '30 ft.', abilities: {}, actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.' }],
    } }, { mind: 'own', keepsProficiencies: true }, 3, collectModifiers({ sheet: data, mind: 'own' })).attacks[0].properties ?? [];
    expect(as('Medium beast')).toEqual([`magical (${NAME})`]);
    expect(as('Large elemental')).toEqual([]);
  });

  it('is scoped one way only', () => {
    expect(() => effects({ kind: 'magicStrikes', names: ['Shortbow'], of: 'beastForm' })).toThrow();
  });
});

describe('a creature\'s own magic weapons', () => {
  const bite = { name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.' };
  const form = (traits: Array<{ name: string; description: string }>) => formView(sheet([]), { name: 'Shape', challengeRating: '1', creatureType: 'Large fiend', statBlock: { ac: 12, speed: '30 ft.', abilities: {}, actions: [bite], traits } }, { mind: 'own', keepsProficiencies: true }, 3).attacks[0].properties ?? [];

  it('come with a form whose trait says its weapon attacks are magical', () => {
    expect(form([{ name: 'Hellish Weapons', description: 'The devil\'s weapon attacks are magical and deal more.' }])).toEqual(['magical (Hellish Weapons)']);
    expect(form([{ name: 'Keen Smell', description: 'It has advantage on checks that rely on smell.' }])).toEqual([]);
  });
});

describe('magic ammunition', () => {
  const shot = (...ammo: Array<{ name: string; quantity: number }>) => {
    const data = { ...sheet([]), inventory: [{ name: 'Longbow', equipped: true }, { name: 'Longsword', equipped: true }, ...ammo] };
    return deriveAttacks(data, []).filter((a) => a.properties.includes('magical (ammunition)')).map((a) => a.name);
  };

  it('makes the weapon that fires it magical while nothing else is there to fire', () => {
    expect(shot({ name: '+1 Arrows', quantity: 5 })).toEqual(['Longbow']);
    expect(shot({ name: '+1 Arrows', quantity: 5 }, { name: 'Arrows', quantity: 0 })).toEqual(['Longbow']);
  });

  it('says nothing beside plain arrows, with none left, or for another weapon\'s ammunition', () => {
    expect(shot({ name: '+1 Arrows', quantity: 5 }, { name: 'Arrows', quantity: 3 })).toEqual([]);
    expect(shot({ name: '+1 Arrows', quantity: 0 })).toEqual([]);
    expect(shot({ name: '+1 Crossbow bolts', quantity: 5 })).toEqual([]);
    expect(shot()).toEqual([]);
  });
});
