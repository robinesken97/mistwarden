// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 class features that were wrong or missing, each with a worked example: what Rage gives and that heavy armor
 * takes it away, Purity of Body and Nature's Ward, Lifedrinker's minimum of 1, Improved Divine Smite's `always`,
 * Potent Cantrip, Diamond Soul's reroll and the unlimited rages of a barbarian 20.
 */
import { collectSheetFeatures } from '../../featureEntries';
import { effectSchema } from '../../../validators/effects';
import { featureMappingSchema, riderWarnings } from '../../../validators/featureMappings';
import { damageRiderSchema } from '../../../validators/game-systems/featureEntry.schema';
import { dieChoices, dieCostAfter } from '../effects/dice';
import { collectModifiers, defendedDamage, sheetRollReasons } from '../effects/evaluate';
import type { Modifier } from '../effects/model';
import { conditionImmunities } from '../effects/res';
import { applyMapping, resolveMapping, resyncFeatures } from '../effects/resync';
import { cantripSaveHalf } from '../effects/spellMods';
import { SRD_FEATURES } from '../effects/srdFeatures';
import { rageCastingHint } from '../effects/turn';
import { readDamageRider, riderDamage, srdRider } from '../fifthEdition';

const abilities = (over: Record<string, number> = {}) => Object.fromEntries(
  ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: over[k] ?? 10 }]),
);
const sheet = (name: string, level: number, extra: Record<string, unknown> = {}) => ({
  class: name, level, classes: [{ name, level }], stats: abilities(), hp: { maximum: 80, current: 80, temporary: 0 }, ...extra,
});
const plate = [{ name: 'Plate', kind: 'armor', equipped: true }];
const rage = [{ id: 'r', name: 'Rage' }];
const reasons = (data: unknown, kind: 'check' | 'save', ability: 'str' | 'dex') =>
  sheetRollReasons(data, { kind, ability }, collectModifiers({ sheet: data })).filter((r) => r.label === 'Rage');
const immuneTo = (data: unknown) => conditionImmunities(collectModifiers({ sheet: data })).map((c) => c.condition).sort();

describe('Rage', () => {
  it('halves 20 slashing to 10, and a barbarian 9 in plate takes all 20', () => {
    expect(defendedDamage(sheet('Barbarian', 9, { activeEffects: rage }), undefined, 20, 'slashing').amount).toBe(10);
    expect(defendedDamage(sheet('Barbarian', 9, { activeEffects: rage, inventory: plate }), undefined, 20, 'slashing').amount).toBe(20);
  });

  it('gives advantage on Strength checks and saves while raging without heavy armor, on nothing else', () => {
    const raging = sheet('Barbarian', 1, { activeEffects: rage });
    expect(reasons(raging, 'check', 'str')).toEqual([{ label: 'Rage', effect: 'adv' }]);
    expect(reasons(raging, 'save', 'str')).toEqual([{ label: 'Rage', effect: 'adv' }]);
    expect(reasons(raging, 'save', 'dex')).toEqual([]);
    expect(reasons(sheet('Barbarian', 1), 'check', 'str')).toEqual([]);
    expect(reasons(sheet('Barbarian', 1, { activeEffects: rage, inventory: plate }), 'check', 'str')).toEqual([]);
  });

  it('a resist settled by the sheet carries no tag on, a form wears none of its armor, and a creature without a sheet keeps it', () => {
    const own = [{ id: 'x', name: 'Hide', modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance', when: ['noHeavyArmor'] }] }];
    const fire = (mods: ReturnType<typeof collectModifiers>) => mods.filter((m) => m.modifier.kind === 'resist').map((m) => m.modifier);
    expect(fire(collectModifiers({ sheet: sheet('Fighter', 1, { activeEffects: own }) }))).toEqual([{ kind: 'resist', damage: ['fire'], level: 'resistance' }]);
    expect(fire(collectModifiers({ sheet: sheet('Fighter', 1, { activeEffects: own, inventory: plate }) }))).toEqual([]);
    expect(fire(collectModifiers({ sheet: sheet('Fighter', 1, { activeEffects: own, inventory: plate }), mind: 'own' }))).toHaveLength(1);
    expect(fire(collectModifiers({ applied: [{ name: 'Hide', source: { kind: 'manual', name: 'Hide' }, modifiers: own[0].modifiers as Modifier[] }] }))).toHaveLength(1);
  });

  it('the validator lets a resist wait for the sheet, not for a roll', () => {
    const parse = (tag: string) => effectSchema.safeParse({ name: 'Hide', source: { kind: 'manual', name: 'Hide' }, modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance', when: [tag] }] }).success;
    expect([parse('noHeavyArmor'), parse('state:rage'), parse('vsMagic')]).toEqual([true, true, false]);
  });

  it('says that a raging caster can neither cast nor concentrate', () => {
    expect(rageCastingHint(sheet('Barbarian', 1, { activeEffects: rage }))).toMatch(/cast/);
    expect(rageCastingHint(sheet('Barbarian', 1))).toBeNull();
  });

  it('is counted 6 times at level 19 and not at all at 20, twice over with the same result', () => {
    const entry = { name: 'Rage', description: '', origin: { kind: 'class' as const, owner: 'Barbarian' }, uses: { max: 6, used: 2, recharge: 'long' as const }, blocksMode: { uses: 'computed' as const } };
    const sync = (level: number, features: unknown[]) => resyncFeatures(sheet('Barbarian', level, { featuresAndTraits: features }), [], {});
    const at = (level: number) => collectSheetFeatures(sync(level, [entry]).sheet)[0];
    expect(at(19).uses).toEqual({ max: 6, used: 2, recharge: 'long' });
    expect(at(20).uses).toBeUndefined();
    const once = sync(20, [entry]);
    expect(once.changes).toContainEqual({ index: 0, feature: 'Rage', key: 'uses', before: entry.uses, after: undefined });
    expect(resyncFeatures(once.sheet, [], {}).changes).toEqual([]);
    // A count set by hand is the player's.
    expect(collectSheetFeatures(sync(20, [{ ...entry, blocksMode: { uses: 'manual' } }]).sheet)[0].uses?.max).toBe(6);
  });
});

describe('Purity of Body and Nature\'s Ward', () => {
  it('make immune to poison damage, to being poisoned and to disease', () => {
    expect(immuneTo(sheet('Monk', 10))).toEqual(['disease', 'poisoned']);
    expect(immuneTo(sheet('Monk', 9))).toEqual([]);
    const druid = sheet('Druid', 10, { featuresAndTraits: [{ name: "Nature's Ward" }] });
    expect(immuneTo(druid)).toEqual(['charmed by elemental, fey', 'disease', 'frightened by elemental, fey', 'poisoned']);
    expect(defendedDamage(druid, undefined, 12, 'poison').amount).toBe(0);
  });
});

describe('the rider block', () => {
  const lifedrinker = SRD_FEATURES['class:*:lifedrinker'].rider!;
  const cha = (charisma: number) => ({ stats: abilities({ charisma }) });

  it.each([[8, '+1'], [10, '+1'], [12, '+1'], [18, '+4']])('Lifedrinker at Charisma %i adds %s necrotic', (score, expression) => {
    expect(riderDamage('Lifedrinker', lifedrinker, cha(score))).toMatchObject({ expression, type: 'necrotic' });
  });

  it('a copy stored before the minimum and `always` reads them from the SRD table, another feature\'s does not', () => {
    expect(riderDamage('Lifedrinker', { bonus: { ability: 'cha' }, type: 'necrotic' }, cha(10))).toMatchObject({ expression: '+1' });
    expect(riderDamage('Foe Slayer', { bonus: { ability: 'cha' } }, cha(10))).toHaveProperty('problem');
    expect(srdRider('Improved Divine Smite', { dice: { count: 1, sides: 8 } })).toMatchObject({ always: true, type: 'radiant' });
    expect(srdRider('Rage', { bonus: 2 })).toMatchObject({ bonus: 2, when: ['noHeavyArmor'] });
  });

  it('only Improved Divine Smite is on from the start, and Rage while its state is', () => {
    expect(Object.entries(SRD_FEATURES).flatMap(([key, m]) => (m.rider?.always ? [[key, m.rider.always]] : []))).toEqual([['class:barbarian:rage', 'state:rage'], ['class:paladin:improved divine smite', true]]);
  });

  it('reader and validator keep `min`, `always` and `when`, and refuse what is out of range', () => {
    const rider = { bonus: { ability: 'cha', min: 1 }, always: true, when: ['noHeavyArmor'] };
    expect(readDamageRider(rider)).toEqual(rider);
    expect(damageRiderSchema.parse(rider)).toEqual(rider);
    for (const bad of [{ bonus: { ability: 'cha', min: 0 } }, { bonus: { ability: 'cha', min: 31 } }, { bonus: 1, when: ['vsMagic'] }, { bonus: 1, when: [] }]) {
      expect(readDamageRider(bad)).toBeUndefined();
      expect(damageRiderSchema.safeParse(bad).success).toBe(false);
    }
    expect(damageRiderSchema.safeParse({ bonus: 1, always: false }).success).toBe(false);
    for (const { rider: srd } of Object.values(SRD_FEATURES)) if (srd) expect(readDamageRider(srd)).toEqual(srd);
  });

  it('a mapping whose rider names no damage type is told that it takes the weapon\'s', () => {
    expect(riderWarnings({ rider: { bonus: 2 } })).toHaveLength(1);
    expect(riderWarnings({ rider: { bonus: 2, type: 'fire' } })).toEqual([]);
    const effects = (rider: object) => [{ name: 'Edge', source: { kind: 'feature' as const, name: 'Edge' }, modifiers: [{ kind: 'rider', rider } as Modifier] }];
    expect(riderWarnings({ effects: effects({ bonus: 2 }) })).toEqual([expect.stringContaining('Edge')]);
    expect(riderWarnings({})).toEqual([]);
  });
});

describe('Potent Cantrip', () => {
  const wizard = (extra: object = {}) => collectModifiers({ sheet: sheet('Wizard', 6, { featuresAndTraits: [{ name: 'Potent Cantrip' }], ...extra }) });
  it('halves a cantrip\'s damage on a made save, whatever class gives it, and no levelled spell\'s', () => {
    expect(cantripSaveHalf(wizard(), 0)).toBe('Potent Cantrip');
    expect(cantripSaveHalf(wizard(), 1)).toBeUndefined();
    expect(cantripSaveHalf(collectModifiers({ sheet: sheet('Wizard', 6) }), 0)).toBeUndefined();
  });
  it('the validator takes the modifier and nothing beside it', () => {
    const parse = (mod: object) => featureMappingSchema.safeParse({ effects: [{ name: 'P', source: { kind: 'feature', name: 'P' }, modifiers: [{ kind: 'spellMod', mod }] }] }).success;
    expect([parse({ do: 'saveHalf', cantrip: true }), parse({ do: 'saveHalf' }), parse({ do: 'saveHalf', cantrip: true, flat: 2 })]).toEqual([true, false, false]);
  });
});

describe('Diamond Soul', () => {
  const resolved = resolveMapping({ kind: 'class', owner: 'Monk' }, 'Diamond Soul', [])!;
  const monk = (ki: string, used = 0) => {
    const base = sheet('Monk', 14);
    const { entry } = applyMapping({ name: 'Diamond Soul', description: '' }, resolved, base);
    return { ...base, featuresAndTraits: [entry, { name: ki, description: '', pool: { max: { class: 'monk', fromLevel: 2 }, used, recharge: 'short' } }] };
  };
  it.each(['Ki', 'Ki Points'])('rerolls a save for 1 of 14 points of "%s"', (name) => {
    const data = monk(name);
    expect(dieChoices(data, 'save')).toEqual([expect.objectContaining({ name: 'Diamond Soul', left: 14, action: { do: 'reroll', on: ['save'], whose: 'own' } })]);
    const after = dieCostAfter(collectSheetFeatures(data), 0, data);
    expect('features' in after && after.features[1].pool?.used).toBe(1);
    expect(dieChoices(data, 'check')).toEqual([]);
  });
  it('is refused without ki left, and still gives proficiency in every save', () => {
    expect(dieChoices(monk('Ki', 14), 'save')[0].problem).toMatch(/0 left/);
    expect(collectModifiers({ sheet: monk('Ki') }).some((m) => m.modifier.kind === 'proficiency' && m.source.name === 'Diamond Soul')).toBe(true);
  });
});
