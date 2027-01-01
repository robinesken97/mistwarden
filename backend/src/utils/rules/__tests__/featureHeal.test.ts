/** What a feature that heals has to give and what a use takes (utils/rules/effects/heal.ts), the four SRD rows, and the validator. */

import { modifierSchema } from '../../../validators/effects';
import { featureHealOf, healAtMost, healExpression, healPointsLeft, healSpent } from '../effects/heal';
import type { FeatureHeal } from '../effects/model';
import type { FeatureEntry } from '../../featureEntries';

const sheet = (name: string, level: number, features: unknown[], extra: object = {}) => ({ level, classes: [{ name, level, ...extra }], featuresAndTraits: features });
const uses = (max: number, used = 0) => ({ max, used, recharge: 'short' });
const pool = (cls: string, used = 0) => ({ max: { class: cls, times: 5 }, used, recharge: 'long' });

const CHANNEL = { name: 'Channel Divinity', description: '', uses: uses(2) };
const PRESERVE = { name: 'Channel Divinity: Preserve Life', description: '' };

describe('the SRD rows', () => {
  it('Second Wind rolls 1d10 + the fighter level, Wholeness of Body gives three times the monk level', () => {
    const fighter = sheet('Fighter', 7, [{ name: 'Second Wind' }]);
    expect(healExpression(featureHealOf(fighter, { name: 'Second Wind' })!, fighter)).toBe('1d10+7');
    const monk = sheet('Monk', 6, [{ name: 'Wholeness of Body' }], { subclass: 'Way of the Open Hand' });
    expect(healExpression(featureHealOf(monk, { name: 'Wholeness of Body' })!, monk)).toBe('18');
  });

  it('Lay on Hands gives what is left in its pool, and refuses more', () => {
    const entry = { name: 'Lay on Hands', description: '', pool: pool('paladin', 10) } as FeatureEntry;
    const paladin = sheet('Paladin', 4, [entry]);
    const heal = featureHealOf(paladin, entry)!;
    expect(healExpression(heal, paladin)).toBeNull();
    expect(healPointsLeft(heal, entry, paladin)).toBe(10);
    expect(healSpent([entry], 0, heal, 7, paladin)).toMatchObject({ features: [{ pool: { used: 17 } }] });
    expect(healSpent([entry], 0, heal, 11, paladin)).toEqual({ problem: 'Lay on Hands has only 10 points to give' });
  });

  it('Preserve Life has 30 points a use at cleric 6, twice, from Channel Divinity; an old pool of its own is not read or spent', () => {
    const old = { ...PRESERVE, pool: pool('cleric', 30) } as FeatureEntry;
    const cleric = sheet('Cleric', 6, [CHANNEL, old], { subclass: 'Life Domain' });
    const heal = featureHealOf(cleric, old)!;
    expect(healPointsLeft(heal, old, cleric)).toBe(30);
    const once = healSpent([CHANNEL, old] as FeatureEntry[], 1, heal, 30, cleric) as { features: FeatureEntry[] };
    expect(once.features[0].uses!.used).toBe(1);
    expect(once.features[1].pool).toEqual(old.pool);
    const twice = healSpent(once.features, 1, heal, 30, cleric) as { features: FeatureEntry[] };
    expect(twice.features[0].uses!.used).toBe(2);
    expect(healSpent(twice.features, 1, heal, 1, cleric)).toHaveProperty('problem');
    expect(healSpent([CHANNEL, old] as FeatureEntry[], 1, heal, 31, cleric)).toHaveProperty('problem');
  });
});

it('a feature\'s own effects speak before its mapping, and one that heals nobody has none', () => {
  const heal: FeatureHeal = { amount: 3, to: 'self', action: 'action' };
  const own = { name: 'Second Wind', effects: [{ name: 'x', source: { kind: 'feature' as const, name: 'x' }, modifiers: [{ kind: 'heal' as const, ...heal }] }] };
  expect(featureHealOf(sheet('Fighter', 7, [own]), own)).toMatchObject(heal);
  expect(featureHealOf(sheet('Fighter', 7, []), { name: 'Indomitable' })).toBeUndefined();
});

it('a use of a feature without a count, or with none left, is refused', () => {
  const heal: FeatureHeal = { amount: 3, to: 'self', action: 'action' };
  const entry = (u?: object) => [{ name: 'Second Wind', description: '', ...(u && { uses: u }) }] as FeatureEntry[];
  expect(healSpent(entry(), 0, heal, 0, {})).toEqual({ problem: 'Second Wind has no count of uses' });
  expect(healSpent(entry(uses(1, 1)), 0, heal, 0, {})).toEqual({ problem: 'No uses of Second Wind left' });
});

describe('the validator', () => {
  const ok = (m: object) => modifierSchema.safeParse({ kind: 'heal', to: 'one', action: 'action', ...m }).success;
  it('takes an amount, dice or points, and nothing beside them', () => {
    expect(ok({ dice: { count: 1, sides: 10 }, amount: { class: 'fighter' } })).toBe(true);
    expect(ok({ points: 'pool', cure: 5, notOn: ['undead'], feet: 5 })).toBe(true);
    expect(ok({ points: { class: 'cleric', times: 5 }, to: 'several', atMostHalf: true, cost: { from: 'Channel Divinity' } })).toBe(true);
    expect(ok({})).toBe(false);
    expect(ok({ points: 'pool', amount: 3 })).toBe(false);
    expect(ok({ amount: 3, to: 'several' })).toBe(false);
    expect(ok({ amount: 3, cure: 5 })).toBe(false);
    expect(ok({ amount: 3, to: 'several', atMost: 6, temp: true, oncePerTarget: 'short' })).toBe(true);
    expect(ok({ amount: 3, atMost: 6 })).toBe(false);
    expect(ok({ points: 'pool', to: 'several', oncePerTarget: 'short' })).toBe(false);
    expect(ok({ amount: 3, hitDice: true, kit: true, oncePerTarget: 'short' })).toBe(true);
    expect(ok({ points: 'pool', hitDice: true })).toBe(false);
    expect(ok({ amount: 3, notOn: ['humanoid'] })).toBe(false);
    expect(ok({ amount: 3, action: 'reaction' })).toBe(false);
    expect(ok({ amount: 3, cost: { from: '' } })).toBe(false);
  });
});

describe('a feature that gives an effect', () => {
  const gives = { modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }], duration: { rounds: 10 } };
  const heal = (more: object = {}): FeatureHeal => ({ to: 'one', feet: 5, action: 'action', gives, ...more } as unknown as FeatureHeal);
  const row = (more: object = {}, own: object = {}) => ({ name: 'Test Blessing', description: '', effects: [{ name: 'Test Blessing', source: { kind: 'feature', name: 'Test Blessing' }, modifiers: [{ kind: 'heal', ...heal(more) }] }], ...own }) as unknown as FeatureEntry;

  it('takes one of its uses, or nothing where it is free; one that counts no uses and is not free has no button', () => {
    const counted = row({}, { uses: uses(1) });
    expect(featureHealOf({}, counted)).toMatchObject({ gives });
    expect(healSpent([counted], 0, heal(), 0, {})).toMatchObject({ features: [{ uses: { used: 1 } }] });
    expect(healSpent([row({}, { uses: uses(1, 1) })], 0, heal(), 0, {})).toEqual({ problem: 'No uses of Test Blessing left' });
    const free = row({ free: true }, { uses: uses(1, 1), blocksMode: { effects: 'computed' } });
    expect(featureHealOf({}, free)).toMatchObject({ free: true });
    expect(healSpent([free], 0, heal({ free: true }), 0, {})).toEqual({ features: [free] });
    expect(featureHealOf({}, row({}, { blocksMode: { effects: 'computed' } }))).toBeUndefined();
    expect(featureHealOf({}, row({ free: true }, { blocksMode: { effects: 'computed' } }))).toBeDefined();
  });

  it('reaches as many creatures as its formula says, one at least', () => {
    expect(healAtMost(heal({ to: 'several', atMost: { proficiency: true } }), { level: 5 })).toBe(3);
    expect(healAtMost(heal({ to: 'several', atMost: { ability: 'cha' } }), { level: 5 })).toBe(1);
    expect(healAtMost(heal(), {})).toBeUndefined();
  });

  it('is taken by the validator as it is, and never with a healing, a price of its own where it is free, or its user where it is for others', () => {
    const ok = (more: object = {}) => modifierSchema.safeParse({ kind: 'heal', ...heal(more) });
    const full = { to: 'several', atMost: { sum: [1, { ability: 'cha', min: 1 }] }, others: true, free: true, gives: { ...gives, name: 'Test Bond', state: 'test-bond', single: true } };
    expect(ok(full)).toMatchObject({ success: true, data: { kind: 'heal', ...full } });
    // A d3 is a die an effect may add.
    expect(ok({ action: undefined, gives: { ...gives, once: [{ kind: 'check', skill: 'initiative' }], whileRage: true, userTempHp: { ability: 'con', min: 1 } } }).success).toBe(true);
    for (const once of [[], [{ kind: 'save' }], [{ kind: 'attack', skill: 'acrobatics' }], [{ kind: 'check', melee: true }]]) expect(ok({ gives: { ...gives, once } }).success).toBe(false);
    expect(ok({ gives: { modifiers: [{ kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 3 } }], duration: { rounds: 100 } } }).success).toBe(true);
    for (const wrong of [{ amount: 3 }, { cure: 'spell' }, { temp: true }, { free: true, cost: { from: 'Ki' } }, { others: true, to: 'self' }, { to: 'several' }, { gives: { modifiers: [], duration: { rounds: 1 } } }]) expect(ok(wrong).success).toBe(false);
  });
});
