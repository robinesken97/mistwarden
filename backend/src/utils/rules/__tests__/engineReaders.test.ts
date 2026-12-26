// Added for Mistwarden on 2026-12-14.
/**
 * The readers an instance's feature mappings need: other speeds, carrying
 * capacity, the attunement limit, passive scores, a feature's own temporary
 * hit points, the cantrip-only spell damage filter, a rider die that steps up
 * with the level, the `inSunlight` context, a cost spent from another
 * feature's pool, and senses from features. Made-up feature names only.
 */

import {
  ATTUNEMENT_BASE,
  carryingCapacity,
  fifthEditionAttunementMax,
  fifthEditionCarryingCapacity,
  fifthEditionOtherSpeeds,
  fifthEditionPassiveBreakdown,
  otherSpeedsText,
  readDamageRider,
  readFeatureCost,
  riderDamage,
} from '../fifthEdition';
import { collectSheetFeatures } from '../../featureEntries';
import { dieChoices, dieCostAfter, featureCostAfter, featureCostText } from '../effects/dice';
import { rollNotes, sheetModifiers, sheetRollReasons, sheetSenses, waitsOnContext } from '../effects/evaluate';
import { bestFeatureTempHp, featureTempHpGrants, givesFeatureTempHp, withFeatureTempHp } from '../effects/featureTempHp';
import { effectTempHp, givesTempHp } from '../effects/tempHp';
import { withSpellDamageMods } from '../effects/spellMods';
import type { Effect, Modifier } from '../effects/model';
import { featureMappingSchema } from '../../../validators/featureMappings';
import { modifierSchema } from '../../../validators/effects';

/** A listed feature with effects of its own. */
const feature = (name: string, ...modifiers: Modifier[]) => ({ name, effects: [{ name, source: { kind: 'feature' as const, name }, modifiers }] });
const sheet = (extra: Record<string, unknown> = {}, ...features: unknown[]) => ({
  classes: [{ name: 'Sorcerer', level: 5 }],
  stats: { strength: { score: 15 }, wisdom: { score: 14 }, intelligence: { score: 12 } },
  skills: { perception: { proficient: true }, investigation: {}, insight: {} },
  proficiencyBonus: 3,
  speed: 30, baseSpeed: 30,
  hp: { current: 20, maximum: 30, temporary: 0 },
  featuresAndTraits: features,
  ...extra,
});
const d = (value: number) => () => value;

describe('other speeds', () => {
  it('gives a fly speed from a set, a swim speed equal to walking, and adds bonuses', () => {
    const data = sheet({},
      feature('Gliding Wings', { kind: 'set', target: 'speed.fly', value: 30 }),
      feature('Webbed Feet', { kind: 'set', target: 'speed.swim', value: 0, asWalk: true }),
      feature('Strong Swimmer', { kind: 'bonus', target: 'speed.swim', amount: 10 }));
    const speeds = fifthEditionOtherSpeeds(data);
    expect(speeds).toEqual([
      { kind: 'fly', feet: 30, sources: ['Gliding Wings'] },
      { kind: 'swim', feet: 40, sources: ['Webbed Feet', 'Strong Swimmer'] },
    ]);
    expect(otherSpeedsText(speeds)).toBe('fly 30 ft, swim 40 ft');
  });

  it('scales every other speed with speedScale, and asWalk reads the walking speed before it', () => {
    const hasted = sheet({},
      feature('Webbed Feet', { kind: 'set', target: 'speed.swim', value: 0, asWalk: true }),
      feature('Quickened', { kind: 'speedScale', factor: 2 }));
    expect(fifthEditionOtherSpeeds(hasted)).toEqual([{ kind: 'swim', feet: 60, sources: ['Webbed Feet', 'Quickened'] }]);
  });

  it('gives no speed from a bonus alone, and takes exhaustion as the walking speed does', () => {
    expect(fifthEditionOtherSpeeds(sheet({}, feature('Strong Swimmer', { kind: 'bonus', target: 'speed.swim', amount: 10 })))).toEqual([]);
    const tired = sheet({ exhaustionLevel: 2 }, feature('Gliding Wings', { kind: 'set', target: 'speed.fly', value: 30 }));
    expect(fifthEditionOtherSpeeds(tired, '2014-levels')[0].feet).toBe(15);
  });
});

describe('carrying capacity and attunement', () => {
  it('doubles the capacity for each size larger a feature counts', () => {
    expect(carryingCapacity(15)).toEqual({ carry: 225, pushDragLift: 450 });
    expect(carryingCapacity(15, 1)).toEqual({ carry: 450, pushDragLift: 900 });
    const data = sheet({}, feature('Broad Frame', { kind: 'bonus', target: 'carry', amount: 1 }));
    expect(fifthEditionCarryingCapacity(data, 15)).toEqual({ carry: 450, pushDragLift: 900, sources: ['Broad Frame'] });
  });

  it('raises the attunement limit', () => {
    expect(fifthEditionAttunementMax(sheet())).toBe(ATTUNEMENT_BASE);
    expect(fifthEditionAttunementMax(sheet({}, feature('Item Savant', { kind: 'bonus', target: 'attunementMax', amount: 1 })))).toBe(4);
  });
});

describe('passive scores', () => {
  it('adds a passive-only bonus to perception, investigation and insight, not to the check', () => {
    const data = sheet({},
      feature('Keen Watcher', { kind: 'bonus', target: 'passive.perception', amount: 5 }, { kind: 'bonus', target: 'passive.investigation', amount: 5 }),
      feature('Read the Room', { kind: 'bonus', target: 'passive.insight', amount: 2 }));
    const plain = fifthEditionPassiveBreakdown(sheet(), 'perception');
    const keen = fifthEditionPassiveBreakdown(data, 'perception');
    expect(keen.total).toBe(plain.total + 5);
    expect(keen.terms).toContainEqual(expect.objectContaining({ label: 'Keen Watcher', amount: 5 }));
    expect(fifthEditionPassiveBreakdown(data, 'investigation').total).toBe(fifthEditionPassiveBreakdown(sheet(), 'investigation').total + 5);
    expect(fifthEditionPassiveBreakdown(data, 'insight').total).toBe(fifthEditionPassiveBreakdown(sheet(), 'insight').total + 2);
    expect(fifthEditionPassiveBreakdown(data, 'perception', 1).total).toBe(keen.total + 1);
  });
});

describe('passive scores with advantage and disadvantage', () => {
  const keen = feature('Keen Eyes', { kind: 'roll', on: { kind: 'check', ability: 'wis', skill: 'perception' }, mode: 'adv' });
  const passive = (data: unknown, table?: Parameters<typeof fifthEditionPassiveBreakdown>[4]) =>
    fifthEditionPassiveBreakdown(data, 'perception', 0, undefined, table).total - fifthEditionPassiveBreakdown(sheet(), 'perception').total;

  it('adds 5 for advantage and takes 5 for disadvantage, and both cancel', () => {
    expect(passive(sheet({}, keen))).toBe(5);
    expect(passive(sheet({ conditions: ['poisoned'] }))).toBe(-5);
    expect(passive(sheet({ exhaustionLevel: 1 }))).toBe(-5);
    expect(passive(sheet(), { tokenConditions: ['poisoned'] })).toBe(-5);
    expect(passive(sheet({ conditions: ['poisoned'] }, keen))).toBe(0);
  });

  it('leaves conditions out where the campaign keeps them by hand', () => {
    expect(passive(sheet({ conditions: ['poisoned'] }), { automation: { conditionsOnRolls: 'manual' } })).toBe(0);
    expect(passive(sheet({ exhaustionLevel: 1 }), { rules: { exhaustion: '2024-stacking' } })).toBe(0);
  });
});

describe('temporary hit points from features', () => {
  const vigor = (on: 'rest' | 'longRest' | 'rageStart' | 'turnStart', amount: number) => feature(`Vigor ${on}`, { kind: 'tempHp', amount, on });

  it('grants on its trigger only; a long rest is a rest too', () => {
    const data = sheet({}, vigor('rest', 4), vigor('longRest', 9), vigor('turnStart', 2), vigor('rageStart', 6));
    expect(featureTempHpGrants(data, 'rest', d(1))).toEqual([{ name: 'Vigor rest', amount: 4 }]);
    expect(featureTempHpGrants(data, 'longRest', d(1)).map((g) => g.amount)).toEqual([4, 9]);
    expect(bestFeatureTempHp(data, 'longRest', d(1))).toEqual({ name: 'Vigor longRest', amount: 9 });
    expect(bestFeatureTempHp(data, 'turnStart', d(1))?.amount).toBe(2);
    expect(givesFeatureTempHp(data, 'rageStart')).toBe(true);
    expect(givesFeatureTempHp(sheet(), 'rageStart')).toBe(false);
  });

  it('rolls dice and reads a formula', () => {
    const data = sheet({}, feature('Stone Hide', { kind: 'tempHp', amount: { ability: 'wis' }, dice: { count: 1, sides: 6 }, on: 'turnStart' }));
    expect(bestFeatureTempHp(data, 'turnStart', d(4))?.amount).toBe(6);
  });

  it('does not stack: the higher counts, and an effect mark on the old points goes', () => {
    const data = sheet({ hp: { current: 20, maximum: 30, temporary: 3, temporaryFrom: { effectId: 'row-1', amount: 3 } } }, vigor('rest', 5));
    const taken = withFeatureTempHp(data, 'rest', d(1));
    expect(taken.taken).toEqual({ name: 'Vigor rest', amount: 5 });
    expect(taken.sheet.hp).toEqual({ current: 20, maximum: 30, temporary: 5 });
    const more = sheet({ hp: { current: 20, maximum: 30, temporary: 8 } }, vigor('rest', 5));
    const kept = withFeatureTempHp(more, 'rest', d(1));
    expect(kept.sheet).toBe(more);
    expect(kept.kept).toBe(8);
  });

  it('is never given when an effect carrying it is put on a creature', () => {
    const effect: Effect = { name: 'Vigor', source: { kind: 'feature', name: 'Vigor' }, modifiers: [{ kind: 'tempHp', amount: 5, on: 'rest' }] };
    expect(givesTempHp(effect)).toBe(false);
    expect(effectTempHp(effect, {}, d(1))).toBe(0);
  });
});

describe('cantrip-only spell damage', () => {
  it('adds to a cantrip and not to a levelled spell', () => {
    const data = sheet({}, feature('Arcane Edge', { kind: 'spellMod', mod: { do: 'damage', amount: { ability: 'wis' }, cantrip: true } }));
    const mods = sheetModifiers(data);
    expect(withSpellDamageMods([{ expression: '1d10', type: 'fire' }], data, mods, { level: 0 })[0]).toMatchObject({ expression: '1d10+2', terms: [{ label: 'Arcane Edge', amount: 2 }] });
    expect(withSpellDamageMods([{ expression: '8d6', type: 'fire' }], data, mods, { level: 3 })[0]).toMatchObject({ expression: '8d6', terms: [] });
  });
});

describe('rider die scaling by level', () => {
  const rider = readDamageRider({ dice: { count: 1, sides: { class: 'rogue', steps: [{ level: 3, value: 6 }, { level: 9, value: 8 }, { level: 17, value: 10 }] } } })!;
  const rogue = (level: number) => ({ classes: [{ name: 'Rogue', level }] });

  it('reads a die that follows the level, and refuses a step that is no rider die', () => {
    expect(rider).toBeDefined();
    expect(readDamageRider({ dice: { count: 1, sides: { class: 'rogue', steps: [{ level: 1, value: 7 }] } } })).toBeUndefined();
    expect(readDamageRider({ dice: { count: 1, sides: { class: 'rogue', times: 2 } } })).toBeUndefined();
  });

  it('steps the die up at the listed levels, and adds nothing below the first', () => {
    expect(riderDamage('Shadow Bite', rider, rogue(3))).toMatchObject({ expression: '+1d6', sides: 6 });
    expect(riderDamage('Shadow Bite', rider, rogue(9))).toMatchObject({ expression: '+1d8', sides: 8 });
    expect(riderDamage('Shadow Bite', rider, rogue(20))).toMatchObject({ expression: '+1d10', sides: 10 });
    expect(riderDamage('Shadow Bite', rider, rogue(2))).toEqual({ problem: 'Shadow Bite adds nothing at this level' });
  });
});

describe('the inSunlight context', () => {
  const data = sheet({}, feature('Light Blindness', { kind: 'roll', on: { kind: 'attack' }, mode: 'dis', when: ['inSunlight'] }));
  const mods = sheetModifiers(data);

  it('is a roll note until the table tells it, then counts', () => {
    expect(rollNotes(data, { kind: 'attack' }, mods)).toEqual(['Disadvantage in direct sunlight: Light Blindness']);
    expect(sheetRollReasons(data, { kind: 'attack' }, mods, { inSunlight: true })).toEqual([{ label: 'Light Blindness', effect: 'dis' }]);
    expect(sheetRollReasons(data, { kind: 'attack' }, mods, { inSunlight: false })).toEqual([]);
  });

  it('says whether the roll popup offers the switch', () => {
    expect(waitsOnContext(mods, 'inSunlight')).toBe(true);
    expect(waitsOnContext(sheetModifiers(sheet()), 'inSunlight')).toBe(false);
  });
});

describe('a cost spent from another feature', () => {
  const points = (used: number) => ({ name: 'Font Points', pool: { max: 5, used, recharge: 'long' } });
  const twist = { name: 'Twisted Spell', cost: { from: 'Font Points', amount: 2 } };

  it('reads a cost, and refuses one without a payer', () => {
    expect(readFeatureCost({ from: 'Font Points', amount: 2 })).toEqual({ from: 'Font Points', amount: 2 });
    expect(readFeatureCost({ from: ['Luck Points', 'Lucky'] })).toEqual({ from: ['Luck Points', 'Lucky'] });
    expect(readFeatureCost({ amount: 2 })).toBeUndefined();
    expect(readFeatureCost({ from: 'Font Points', amount: 0 })).toBeUndefined();
  });

  it('spends the amount from the named pool, and refuses when too little is left', () => {
    const data = sheet({}, points(0), twist);
    const features = collectSheetFeatures(data);
    const spent = featureCostAfter(features, 1, data);
    expect(spent).toMatchObject({ spent: { from: 'Font Points', amount: 2 } });
    expect('features' in spent && spent.features[0].pool?.used).toBe(2);
    expect(featureCostText(features, 1, data)).toBe('2 Font Points (5 left)');
    const low = sheet({}, points(4), twist);
    expect(featureCostAfter(collectSheetFeatures(low), 1, low)).toEqual({ problem: 'Font Points has 1 left, and this costs 2' });
    const none = sheet({}, twist);
    expect(featureCostAfter(collectSheetFeatures(none), 0, none)).toEqual({ problem: 'Font Points is not on the sheet' });
  });

  it('spends uses where the payer counts uses, one per point', () => {
    const data = sheet({}, { name: 'Luck Points', uses: { max: 3, used: 1, recharge: 'long' } }, { name: 'Bend Fate', cost: { from: 'Luck Points' } });
    const spent = featureCostAfter(collectSheetFeatures(data), 1, data);
    expect('features' in spent && spent.features[0].uses?.used).toBe(2);
  });

  it('pays a dice action without a from of its own', () => {
    const data = sheet({}, { name: 'Luck Points', uses: { max: 3, used: 0, recharge: 'long' } },
      { name: 'Bend Fate', die: { do: 'reroll', on: ['attack'], whose: 'own' }, cost: { from: 'Luck Points' } });
    const features = collectSheetFeatures(data);
    expect(dieChoices(data, 'attack')[0]).toMatchObject({ name: 'Bend Fate', left: 3 });
    const charged = dieCostAfter(features, 1, data);
    expect('features' in charged && charged.features[0].uses?.used).toBe(1);
  });
});

describe('senses from features', () => {
  it('reads the farthest of each sense from the sheet and its features', () => {
    const data = sheet({ darkvisionFeet: 60 },
      feature('Deep Sight', { kind: 'sense', sense: 'darkvision', feet: 120 }),
      feature('Echo Sense', { kind: 'sense', sense: 'blindsight', feet: 10 }));
    expect(sheetSenses(data)).toEqual({ darkvision: 120, blindsight: 10, truesight: 0, tremorsense: 0 });
    expect(sheetSenses(sheet({ darkvisionFeet: 60 }))).toMatchObject({ darkvision: 60, blindsight: 0 });
  });
});

describe('the validator and the mapping schema', () => {
  const ok = (mapping: unknown) => featureMappingSchema.safeParse(mapping).success;
  const effect = (...modifiers: unknown[]) => ({ effects: [{ name: 'X', source: { kind: 'feature', name: 'X' }, modifiers }] });

  it.each([
    ['fly speed', effect({ kind: 'set', target: 'speed.fly', value: 30 })],
    ['swim as walk', effect({ kind: 'set', target: 'speed.swim', value: 0, asWalk: true })],
    ['climb bonus', effect({ kind: 'bonus', target: 'speed.climb', amount: 10 })],
    ['carry', effect({ kind: 'bonus', target: 'carry', amount: 1 })],
    ['attunementMax', effect({ kind: 'bonus', target: 'attunementMax', amount: 1 })],
    ['passive investigation', effect({ kind: 'bonus', target: 'passive.investigation', amount: 5 })],
    ['passive insight', effect({ kind: 'bonus', target: 'passive.insight', amount: 5 })],
    ['tempHp on rage', effect({ kind: 'tempHp', amount: { class: 'barbarian' }, on: 'rageStart' })],
    ['cantrip damage', effect({ kind: 'spellMod', mod: { do: 'damage', amount: { ability: 'wis' }, cantrip: true } })],
    ['sunlight', effect({ kind: 'roll', on: { kind: 'attack' }, mode: 'dis', when: ['inSunlight'] })],
    ['darkvision', effect({ kind: 'sense', sense: 'darkvision', feet: 120 })],
    ['rider die by level', { rider: { dice: { count: 1, sides: { class: 'rogue', steps: [{ level: 3, value: 6 }, { level: 9, value: 8 }] } } } }],
    ['cost', { cost: { from: 'Sorcery Points', amount: 2 } }],
  ])('accepts %s', (_, mapping) => expect(ok(mapping)).toBe(true));

  it.each([
    ['asWalk on walk', effect({ kind: 'set', target: 'speed.walk', value: 0, asWalk: true })],
    ['an unknown passive', effect({ kind: 'bonus', target: 'passive.stealth', amount: 5 })],
    ['an unknown trigger', effect({ kind: 'tempHp', amount: 5, on: 'dawn' })],
    ['a rider step that is no die', { rider: { dice: { count: 1, sides: { class: 'rogue', steps: [{ level: 3, value: 7 }] } } } }],
    ['a cost without a payer', { cost: { amount: 2 } }],
    ['a cost of 0', { cost: { from: 'Sorcery Points', amount: 0 } }],
  ])('refuses %s', (_, mapping) => expect(ok(mapping)).toBe(false));

  it('keeps the new fields through the modifier schema', () => {
    expect(modifierSchema.parse({ kind: 'tempHp', amount: 5, on: 'turnStart' })).toEqual({ kind: 'tempHp', amount: 5, on: 'turnStart' });
    expect(modifierSchema.parse({ kind: 'set', target: 'speed.swim', value: 0, asWalk: true })).toMatchObject({ asWalk: true });
  });
});
