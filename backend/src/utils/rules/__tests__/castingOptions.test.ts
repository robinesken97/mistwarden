// Added for Mistwarden on 2026-12-18.
/**
 * Casting options (effects/castingOptions.ts): Metamagic known, its costs, what fits a spell and what may combine, what
 * it changes of a cast; Sculpt Spells, Overchannel and its necrotic dice; Empowered Spell's reroll; who casts a ritual;
 * and the sorcery points spent through the feature cost path (effects/dice.ts namedCostAfter).
 */
import {
  bonusCastFeature, charismaCount, distantRange, empoweredReroll, extendedDuration, knownMetamagic, metamagicCost, metamagicProblem,
  maximizedDice, metamagicSetProblem, metamagicTotal, namedCostAfter, overchannelProblem, overchannelSelfDamage, ritualCastable, sorceryPayer, sculptCount, sculptProblem,
  SORCERY_POINTS, sheetModifiers, type CastFacts,
} from '../effects';
import { readRerollRule, rerollsFor } from '../fifthEdition';
import { rerollRuleSchema } from '../../../validators/game-systems/featureEntry.schema';
import { collectSheetFeatures } from '../../featureEntries';
import { rollDice } from '../../dice-parser';
import { damageByType, withDamageParts } from '../effects/damageParts';
import { DiceRollSchema } from '../../../validators/dice';

const fireball: CastFacts = { level: 3, range: '150 feet', duration: 'Instantaneous', castingTime: '1 action', save: true, damage: true, area: true };
const hold: CastFacts = { level: 2, range: '60 feet', duration: 'Concentration, up to 1 minute', castingTime: '1 action', save: true };
const touch: CastFacts = { level: 0, range: 'Touch', duration: 'Instantaneous', castingTime: '1 action', damage: true };

describe('Metamagic', () => {
  it('knows the picks of its choice and the options a typed entry names', () => {
    expect(knownMetamagic({ choices: [{ feature: 'class:sorcerer:metamagic', option: 'twinned spell' }, { feature: 'class:warlock:pact boon', option: 'pact of the tome' }] })).toEqual(['Twinned Spell']);
    expect(knownMetamagic({ featuresAndTraits: [{ name: 'Metamagic (Careful Spell, Quickened Spell)', description: '' }] })).toEqual(['Careful Spell', 'Quickened Spell']);
    expect(knownMetamagic({ featuresAndTraits: [] })).toEqual([]);
  });

  it("takes another feature's picks, and its own points before the sorcerer's", () => {
    const gift = { feature: 'feat:*:test gift', option: 'quickened spell' };
    const pool = (name: string, used: number) => ({ name, description: '', pool: { max: 2, used, recharge: 'long' as const } });
    const sheet = (giftUsed: number, fontUsed: number) => ({ choices: [gift], featuresAndTraits: [pool('Font of Magic', fontUsed), pool('Test Gift', giftUsed)] });
    expect(knownMetamagic(sheet(0, 0))).toEqual(['Quickened Spell']);
    expect(sorceryPayer(sheet(0, 0), 2)).toEqual(['test gift']);
    expect(sorceryPayer(sheet(1, 0), 2)).toEqual(['Font of Magic']);
    expect(sorceryPayer(sheet(2, 1), 2)).toEqual(['Font of Magic']);
    expect(sorceryPayer({ featuresAndTraits: [] }, 1)).toBe(SORCERY_POINTS);
  });

  it('costs its points: Twinned the spell level, 1 for a cantrip', () => {
    expect(metamagicCost('Heightened Spell', 3)).toBe(3);
    expect(metamagicCost('Quickened Spell', 3)).toBe(2);
    expect(metamagicCost('Twinned Spell', 4)).toBe(4);
    expect(metamagicCost('Twinned Spell', 0)).toBe(1);
    expect(metamagicTotal(['Empowered Spell', 'Quickened Spell'], 3)).toBe(3);
  });

  it('fits only the spells each option is for', () => {
    expect(metamagicProblem('Careful Spell', fireball)).toBeNull();
    expect(metamagicProblem('Careful Spell', touch)).toMatch(/save/);
    expect(metamagicProblem('Heightened Spell', hold)).toBeNull();
    expect(metamagicProblem('Empowered Spell', hold)).toMatch(/damage/);
    expect(metamagicProblem('Extended Spell', fireball)).toMatch(/duration/);
    expect(metamagicProblem('Extended Spell', hold)).toBeNull();
    expect(metamagicProblem('Quickened Spell', { ...hold, castingTime: '1 minute' })).toMatch(/1 action/);
    expect(metamagicProblem('Distant Spell', { ...hold, range: 'Self (15-foot cone)' })).toMatch(/range/);
    expect(metamagicProblem('Twinned Spell', fireball)).toMatch(/one creature/);
    expect(metamagicProblem('Twinned Spell', hold)).toBeNull();
    expect(metamagicProblem('Subtle Spell', fireball)).toBeNull();
  });

  it('takes one option per spell, Empowered Spell aside, and only known ones', () => {
    const known = ['Careful Spell', 'Empowered Spell', 'Heightened Spell'] as const;
    expect(metamagicSetProblem(['Careful Spell', 'Empowered Spell'], known, fireball)).toBeNull();
    expect(metamagicSetProblem(['Careful Spell', 'Heightened Spell'], known, fireball)).toMatch(/One Metamagic option/);
    expect(metamagicSetProblem(['Quickened Spell'], known, fireball)).toMatch(/not one of/);
    expect(metamagicSetProblem(['Careful Spell', 'Careful Spell'], known, fireball)).toMatch(/once/);
  });

  it('doubles the range and the duration', () => {
    expect(distantRange('Touch')).toBe('30 feet');
    expect(distantRange('150 feet')).toBe('300 feet');
    expect(distantRange('1 mile')).toBe('2 miles');
    expect(distantRange('Self')).toBeNull();
    expect(extendedDuration('Concentration, up to 1 minute')).toBe('Concentration, up to 2 minutes');
    expect(extendedDuration('8 hours')).toBe('16 hours');
    expect(extendedDuration('Concentration, up to 12 hours')).toBe('Concentration, up to 24 hours');
    expect(extendedDuration('Concentration, up to 30 minutes')).toBe('Concentration, up to 1 hour');
    expect(extendedDuration('24 hours')).toBeNull();
    expect(extendedDuration('1 round')).toBeNull();
  });

  it('counts Careful and Empowered by the Charisma modifier, at least one', () => {
    expect(charismaCount({ stats: { charisma: { score: 18 } } })).toBe(4);
    expect(charismaCount({ stats: { charisma: { score: 8 } } })).toBe(1);
  });

  it('pays its points from Font of Magic, refusing too few', () => {
    const sheet = { featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 3, recharge: 'long' } }] };
    const spent = namedCostAfter(collectSheetFeatures(sheet), SORCERY_POINTS, 2, sheet);
    expect('features' in spent && spent.features[0].pool).toMatchObject({ used: 5 });
    expect(namedCostAfter(collectSheetFeatures(sheet), SORCERY_POINTS, 3, sheet)).toEqual({ problem: expect.stringMatching(/2 left/) });
    expect(namedCostAfter([], SORCERY_POINTS, 1, {})).toEqual({ problem: 'Font of Magic is not on the sheet' });
  });

  it('Empowered rolls again at most its count of dice, each at or below its middle', () => {
    // Every die shows 1 first; a die rolled again shows 6: two of the four are.
    let n = 0;
    const faces = [0, 0.99, 0, 0.99, 0, 0];
    const rolled = rollDice('4d6', () => faces[n++] ?? 0, empoweredReroll(2));
    expect(rolled.rolls[0].rerolls).toHaveLength(2);
    expect(rolled.total).toBe(6 + 6 + 1 + 1);
  });
});

describe('Sculpt Spells and Overchannel', () => {
  const wizard = (feature: string) => ({ classes: [{ name: 'Wizard', level: 14 }], featuresAndTraits: [{ name: feature, description: '' }] });

  it('Sculpt Spells needs the feature and an evocation, and protects 1 + the spell level', () => {
    expect(sculptProblem(wizard('Sculpt Spells'), 'Evocation')).toBeNull();
    expect(sculptProblem(wizard('Sculpt Spells'), 'Conjuration')).toMatch(/evocation/);
    expect(sculptProblem(wizard('Arcane Recovery'), 'Evocation')).toMatch(/not on the sheet/);
    expect(sculptCount(3)).toBe(4);
  });

  it('Overchannel needs the feature and a damaging wizard spell of 1st to 5th level', () => {
    expect(overchannelProblem(wizard('Overchannel'), { level: 3, damage: true, classes: ['Sorcerer', 'Wizard'] })).toBeNull();
    expect(overchannelProblem(wizard('Overchannel'), { level: 6, damage: true })).toMatch(/1st to 5th/);
    expect(overchannelProblem(wizard('Overchannel'), { level: 3, damage: true, classes: ['Cleric'] })).toMatch(/Wizard spell/);
    expect(overchannelProblem(wizard('Overchannel'), { level: 3 })).toMatch(/damage/);
    // A spell a feature adds to the wizard's list is a wizard spell; one of another name is not.
    const lore = { classes: [{ name: 'Wizard', level: 14 }], featuresAndTraits: [{ name: 'Overchannel' }, { name: 'Test Lore', listSpells: ['Flame Strike'], origin: { kind: 'class', owner: 'Wizard' } }] };
    expect(overchannelProblem(lore, { name: 'Flame Strike', level: 5, damage: true, classes: ['Cleric'] })).toBeNull();
    expect(overchannelProblem(lore, { name: 'Sacred Flame', level: 1, damage: true, classes: ['Cleric'] })).toMatch(/Wizard spell/);
  });

  it('maximizes each die of an expression', () => {
    expect(maximizedDice('8d6+3')).toBe('48+3');
    expect(maximizedDice('d10+2d4')).toBe('10+8');
    expect(rollDice(maximizedDice('8d6+3')).total).toBe(51);
    expect(maximizedDice('4d6kh3')).toBe('18');
    expect(maximizedDice('4d6dl1+2')).toBe('18+2');
    expect(maximizedDice('2d20kl1')).toBe('20');
    expect(rollDice(maximizedDice('4d6kh3+1d8')).total).toBe(26);
  });

  it('a maximized roll with its damage type passes the dice check and keeps its type (the sheet\'s Overchannel roll)', () => {
    const expression = maximizedDice('8d6');
    const sent = { expression, purpose: 'Fireball damage (Overchannel: most damage)', kind: 'damage', damageParts: [{ expression, type: 'fire' }] };
    expect(DiceRollSchema.safeParse(sent).success).toBe(true);
    const rolled = rollDice(expression);
    expect(damageByType({ result: rolled.total, kind: 'damage', breakdown: withDamageParts(rolled, sent.damageParts) })).toEqual([{ amount: 48, type: 'fire' }]);
  });

  it('hurts the caster from the second use: 2d12 per level, then one d12 per level more', () => {
    expect(overchannelSelfDamage(3, 0)).toBeNull();
    expect(overchannelSelfDamage(3, 1)).toBe('6d12');
    expect(overchannelSelfDamage(3, 2)).toBe('9d12');
  });
});

describe('rituals', () => {
  const spell = { ritual: true, prepared: false };
  it('a wizard and a bard cast any listed ritual, a cleric and a druid only prepared ones', () => {
    expect(ritualCastable({ classes: [{ name: 'Wizard', level: 3 }] }, spell)).toBe(true);
    expect(ritualCastable({ classes: [{ name: 'Bard', level: 3 }] }, spell)).toBe(true);
    expect(ritualCastable({ classes: [{ name: 'Cleric', level: 3 }] }, spell)).toBe(false);
    expect(ritualCastable({ classes: [{ name: 'Druid', level: 3 }] }, { ...spell, prepared: true })).toBe(true);
    expect(ritualCastable({ classes: [{ name: 'Wizard', level: 3 }] }, { ritual: false })).toBe(false);
  });

  it('goes by the class the spell is listed for, and lets another class by a Ritual Casting feature', () => {
    const multi = { classes: [{ name: 'Cleric', level: 3 }, { name: 'Wizard', level: 2 }] };
    expect(ritualCastable(multi, { ...spell, class: 'Cleric' })).toBe(false);
    expect(ritualCastable(multi, { ...spell, class: 'Wizard' })).toBe(true);
    expect(ritualCastable({ classes: [{ name: 'Fighter', level: 4 }] }, spell)).toBe(false);
    expect(ritualCastable({ classes: [{ name: 'Fighter', level: 4 }], featuresAndTraits: [{ name: 'Ritual Casting', description: '' }] }, spell)).toBe(true);
  });

  it('a replaced Ritual Casting does not come back by the entry another class gave', () => {
    const cleric = { name: 'Ritual Casting', description: '', origin: { kind: 'class', owner: 'Cleric', level: 1 } };
    const book = { name: 'Test Book', description: '', origin: { kind: 'class', owner: 'Wizard', level: 1 }, replaces: 'Ritual Casting' };
    const sheet = { classes: [{ name: 'Wizard', level: 1 }, { name: 'Cleric', level: 3 }], featuresAndTraits: [book, cleric] };
    expect(ritualCastable(sheet, { ...spell, class: 'Wizard' })).toBe(false);
    expect(ritualCastable(sheet, { ...spell, class: 'Cleric', prepared: true })).toBe(true);
    // Its own entry, one typed by hand and a feat named for rituals still give it.
    expect(ritualCastable({ ...sheet, featuresAndTraits: [book, { name: 'Ritual Casting', description: '' }] }, { ...spell, class: 'Wizard' })).toBe(true);
    expect(ritualCastable({ ...sheet, featuresAndTraits: [book, cleric, { name: 'Test Ritual Feat', description: '' }] }, { ...spell, class: 'Wizard' })).toBe(true);
  });

  it('a spell a feature gives as a ritual only is one, for a sheet that casts no other', () => {
    expect([undefined, true as const].map((ritualOnly) => ritualCastable({ classes: [{ name: 'Fighter', level: 4 }] }, { ritual: true, ...(ritualOnly && { ritualOnly }) }))).toEqual([false, true]);
  });

  it('a feature that gives rituals adds to the class rule: a feat named for rituals, Book of Ancient Secrets; a cleric\'s own Ritual Casting does not', () => {
    const feat = { name: 'Ritual Adept (homebrew)', description: '' };
    expect(ritualCastable({ classes: [{ name: 'Fighter', level: 4 }], featuresAndTraits: [feat] }, spell)).toBe(true);
    expect(ritualCastable({ classes: [{ name: 'Warlock', level: 3 }], featuresAndTraits: [{ name: 'Book of Ancient Secrets', description: '' }] }, spell)).toBe(true);
    expect(ritualCastable({ classes: [{ name: 'Cleric', level: 3 }], featuresAndTraits: [feat] }, spell)).toBe(true);
    expect(ritualCastable({ classes: [{ name: 'Cleric', level: 3 }], featuresAndTraits: [{ name: 'Ritual Casting', description: '' }] }, spell)).toBe(false);
  });
});

describe('a spell as a bonus action', () => {
  const mods = (...does: string[]) => sheetModifiers({ featuresAndTraits: [{ name: 'Test Swift Caster', effects: [{ name: 'Test Swift Caster', source: { kind: 'feature', name: 'Test Swift Caster' }, modifiers: [{ kind: 'bonusAction', does }] }] }] });
  const cast = (level: number, school: string, castingTime = '1 action') => ({ level, school, castingTime });

  it('is a cantrip or a spell of a school the feature names, with a casting time of 1 action', () => {
    expect(bonusCastFeature(mods('castCantrip'), cast(0, 'Evocation'))).toBe('Test Swift Caster');
    expect(bonusCastFeature(mods('castCantrip'), cast(1, 'Evocation'))).toBeUndefined();
    expect(bonusCastFeature(mods('castIllusion'), cast(3, 'Illusion'))).toBe('Test Swift Caster');
    expect(bonusCastFeature(mods('castIllusion'), cast(3, 'Evocation'))).toBeUndefined();
    expect(bonusCastFeature(mods('castCantrip'), cast(0, 'Evocation', '1 minute'))).toBeUndefined();
    expect(bonusCastFeature(mods('dash'), cast(0, ''))).toBeUndefined();
  });
});

describe('a reroll of healing dice', () => {
  const rule = { type: 'reroll' as const, on: ['heal' as const], atMost: 2, weaponOnly: true, spellOnly: true as const };

  it('takes any die of a healing roll and of no other, and no extra d20', () => {
    expect(readRerollRule(rule)).toEqual(rule);
    expect(rerollRuleSchema.safeParse(rule).success).toBe(true);
    const of = (kind: string) => rerollsFor([{ name: 'Test Mender', reroll: rule }], kind);
    expect(of('heal')).toEqual([{ sides: 'any', atMost: 2, reason: 'Test Mender' }]);
    expect([of('damage'), of('check')]).toEqual([[], []]);
    expect(readRerollRule({ type: 'extraD20', on: ['heal'] })).toBeUndefined();
    expect(rerollRuleSchema.safeParse({ type: 'extraD20', on: ['heal'] }).success).toBe(false);
  });
});
