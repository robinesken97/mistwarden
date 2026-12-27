// Added for Mistwarden on 2026-12-25.
/**
 * Features that ask others for a save (effects/saveAttack.ts), worked out on SRD 5.1 sheets: Breath Weapon by ancestry and level,
 * Intimidating Presence, which listed feature is the SRD's, what a use costs, and the limits of the `saveAttack` modifier.
 */

import type { FeatureEntry } from '../../featureEntries';
import { modifierSchema } from '../../../validators/effects';
import { rechargesOn } from '../fifthEdition';
import { formulaValue } from '../effects/formula';
import type { FeatureSaveAttack } from '../effects/model';
import { dragonbornResistance } from '../effects/res';
import { saveAttackEffect, saveAttackFacts, saveAttackImmunity, saveAttackOf, saveAttackSpent } from '../effects/saveAttack';
import { SRD_FEATURES } from '../effects/srdFeatures';

const ability = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const BREATH: FeatureEntry = { name: 'Breath Weapon', uses: { max: 1, used: 0, recharge: 'short' } };
const dragonborn = (level: number, color = 'Red', more: object = {}) => ({
  race: 'Dragonborn', level, classes: [{ name: 'Fighter', level }], proficiencyBonus: 2 + Math.floor((level - 1) / 4),
  stats: { constitution: ability(16), intelligence: ability(18), charisma: ability(14) },
  featuresAndTraits: [{ name: `Draconic Ancestry (${color})` }, BREATH], ...more,
});
const factsOf = (sheet: object, entry: FeatureEntry = BREATH) => {
  const facts = saveAttackFacts(sheet, saveAttackOf(sheet, entry)!);
  if ('problem' in facts) throw new Error(facts.problem);
  return facts;
};

describe('Breath Weapon', () => {
  const LINE = { shape: 'line', feet: 30, widthFt: 5 };
  const CONE = { shape: 'cone', feet: 15 };
  it.each([
    ['Black', 'acid', LINE, 'dex'], ['Blue', 'lightning', LINE, 'dex'], ['Brass', 'fire', LINE, 'dex'], ['Bronze', 'lightning', LINE, 'dex'], ['Copper', 'acid', LINE, 'dex'],
    ['Gold', 'fire', CONE, 'dex'], ['Green', 'poison', CONE, 'con'], ['Red', 'fire', CONE, 'dex'], ['Silver', 'cold', CONE, 'con'], ['White', 'cold', CONE, 'con'],
  ])('%s: %s damage', (color, type, area, save) => {
    expect(factsOf(dragonborn(1, color))).toMatchObject({ type, area, ability: save });
    expect(dragonbornResistance('Dragonborn', [`Draconic Ancestry (${color})`, 'Damage Resistance'])!.modifiers).toEqual([{ kind: 'resist', damage: [type], level: 'resistance' }]);
  });

  it.each([[1, '2d6', 13], [5, '2d6', 14], [6, '3d6', 14], [10, '3d6', 15], [11, '4d6', 15], [15, '4d6', 16], [16, '5d6', 16], [20, '5d6', 17]])('at level %i: %s against DC %i', (level, dice, dc) => {
    expect(factsOf(dragonborn(level))).toMatchObject({ dice, dc });
  });

  it('counts the character level of two classes, and a wizard\'s DC with Constitution', () => {
    expect(factsOf(dragonborn(6, 'Red', { classes: [{ name: 'Wizard', level: 3 }, { name: 'Fighter', level: 3 }], spellcasting: { ability: 'intelligence' } }))).toMatchObject({ dice: '3d6', dc: 14 });
  });

  it('waits for the ancestry where the sheet names none', () => {
    const sheet = dragonborn(1, 'Red', { featuresAndTraits: [BREATH] });
    expect(saveAttackFacts(sheet, saveAttackOf(sheet, BREATH)!)).toEqual({ problem: 'Choose the draconic ancestry on the sheet first' });
  });

  it('is spent once, and comes back on a short and a long rest', () => {
    const attack = saveAttackOf(dragonborn(1), BREATH)!;
    const spent = saveAttackSpent([BREATH], 0, attack, {}) as { features: FeatureEntry[] };
    expect(spent.features[0].uses).toEqual({ max: 1, used: 1, recharge: 'short' });
    expect(saveAttackSpent(spent.features, 0, attack, {})).toEqual({ problem: 'No uses of Breath Weapon left' });
    expect(saveAttackSpent([{ name: 'Breath Weapon' }], 0, attack, {})).toEqual({ problem: 'Breath Weapon has no count of uses' });
    const { recharge } = SRD_FEATURES['species:dragonborn:breath weapon'].uses!;
    expect([rechargesOn(recharge, 'short'), rechargesOn(recharge, 'long')]).toEqual([true, true]);
  });
});

it('a DC by the better of two abilities', () => {
  const dc = { sum: [8, { best: ['str', 'dex'] as const }] };
  expect(formulaValue(dc, { stats: { strength: ability(8), dexterity: ability(16) } })).toBe(11);
  expect(formulaValue(dc, { stats: { strength: ability(8), dexterity: ability(6) } })).toBe(7);
  expect(formulaValue({ best: [] }, {})).toBe(0);
});

describe('whose feature it is', () => {
  it('is not another\'s of the same name', () => {
    expect(saveAttackOf(dragonborn(1, 'Red', { race: 'Elf', featuresAndTraits: [BREATH] }), BREATH)).toBeUndefined();
    expect(saveAttackOf(dragonborn(1), { ...BREATH, origin: { kind: 'feat', owner: 'Homebrew' } })).toBeUndefined();
    expect(saveAttackOf(dragonborn(1), { ...BREATH, blocksMode: { effects: 'manual' } })).toBeUndefined();
    const own = [{ name: 'Breath Weapon', source: { kind: 'feature' as const, name: 'Breath Weapon' }, modifiers: [] }];
    expect(saveAttackOf(dragonborn(1), { ...BREATH, effects: own })).toBeUndefined();
    expect(saveAttackOf({ classes: [{ name: 'Barbarian', level: 10, subclass: 'Homebrew' }] }, { name: 'Intimidating Presence' })).toBeUndefined();
  });
});

describe('Intimidating Presence', () => {
  const sheet = { classes: [{ name: 'Barbarian', level: 10, subclass: 'Path of the Berserker' }], level: 10, proficiencyBonus: 4, stats: { charisma: ability(14) } };
  it('asks Wisdom against 8 + 4 + 2 within 30 feet, and leaves the fear of one more turn', () => {
    const facts = factsOf(sheet, { name: 'Intimidating Presence' });
    expect(facts).toMatchObject({ ability: 'wis', dc: 14, dice: null, area: { shape: 'one', feet: 30 } });
    expect(saveAttackEffect('Intimidating Presence', facts)).toEqual({
      name: 'Intimidating Presence', source: { kind: 'feature', name: 'Intimidating Presence' }, modifiers: [{ kind: 'condition', condition: 'frightened' }], duration: { rounds: 2 }, tone: 'harmful',
      hooks: [{ at: 'turnEnd', of: 'source', action: { end: true } }, { at: 'turnEnd', of: 'target', action: { endApart: { feet: 60, outOfSight: true } } }],
    });
    expect(saveAttackImmunity('Intimidating Presence', facts.attack)).toMatchObject({ duration: { rounds: 14400 }, modifiers: [] });
    expect(saveAttackSpent([], 0, facts.attack, sheet)).toEqual({ features: null });
  });
});

describe('an amount added to the dice', () => {
  const burst = { kind: 'saveAttack', area: { shape: 'sphere', feet: 30 }, ability: 'con', dc: 15, damage: { dice: { count: 2, sides: 10 }, amount: { class: 'Cleric' }, type: 'radiant' }, half: true, action: 'action' };
  it('stands in the one expression that is rolled and halved', () => {
    expect(modifierSchema.safeParse(burst).success).toBe(true);
    const dice = (level: number) => (saveAttackFacts({ level, classes: [{ name: 'Cleric', level }], stats: {} }, burst as unknown as FeatureSaveAttack) as { dice: string }).dice;
    expect([dice(6), dice(12)]).toEqual(['2d10+6', '2d10+12']);
    expect((saveAttackFacts({ level: 3, classes: [{ name: 'Fighter', level: 3 }], stats: {} }, burst as unknown as FeatureSaveAttack) as { dice: string }).dice).toBe('2d10');
  });
});

describe('the modifier\'s limits', () => {
  const good = { kind: 'saveAttack', area: { shape: 'cone', feet: 15 }, ability: 'dex', dc: 13, damage: { dice: { count: 2, sides: 6 }, type: 'fire' }, half: true, action: 'action' };
  const reads = (change: object) => modifierSchema.safeParse({ ...good, ...change }).success;
  it('takes the SRD rows and a repeat save against the class\'s DC at another feature\'s cost', () => {
    for (const key of ['species:dragonborn:breath weapon', 'subclass:path of the berserker:intimidating presence']) expect(modifierSchema.safeParse(SRD_FEATURES[key].effects![0].modifiers[0]).success).toBe(true);
    expect(reads({ dc: 'spellDC', class: 'Cleric', cost: { from: 'Channel Divinity' }, condition: { gives: 'charmed', rounds: 10, repeat: true }, only: ['humanoid'], notCharmImmune: true })).toBe(true);
    expect(saveAttackEffect('X', { attack: { condition: { gives: 'charmed', rounds: 10, repeat: true } } as FeatureSaveAttack, ability: 'wis', dc: 15 })!.hooks).toEqual([{ at: 'turnEnd', of: 'target', action: { save: { ability: 'wis', dc: 15 }, onSuccess: 'end' } }]);
  });
  it.each<[string, object]>([
    ['no area', { area: undefined }], ['an area and an ancestry', { by: 'ancestry' }], ['neither damage nor condition', { damage: undefined, half: undefined }],
    ['a width on a cone', { area: { shape: 'cone', feet: 15, widthFt: 5 } }], ['too far', { area: { shape: 'cone', feet: 505 } }], ['a class without its DC', { class: 'Cleric' }],
    ['at will and a cost', { atWill: true, cost: { from: 'Ki' } }], ['more than a day', { condition: { gives: 'charmed', rounds: 14400 } }], ['an unknown field', { secret: 1 }],
  ])('refuses %s', (_what, change) => { expect(reads(change)).toBe(false); });
});
