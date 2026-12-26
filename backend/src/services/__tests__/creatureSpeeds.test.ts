// Added for Mistwarden on 2026-12-16.
import type { Character } from '@prisma/client';
import { moveKinds, speedsOf, speedsOfTokens, turnSpeed } from '../creatureSpeeds';
import type { Effect } from '../../utils/rules/effects';

const sheet = (data: Record<string, unknown>, gameSystem = 'FIFTH_EDITION') => ({ gameSystem, data }) as unknown as Pick<Character, 'gameSystem' | 'data'>;
const effect = (name: string, modifiers: unknown[]) => ({ name, source: { kind: 'spell', name }, modifiers, duration: { until: 'manual' } }) as unknown as Effect;
const HASTE = effect('Haste', [{ kind: 'speedScale', factor: 2 }]);
const creature = (speed?: string, conditions: string[] = []) => ({ conditions, statBlock: speed === undefined ? null : { speed } });

describe('speedsOf', () => {
  it('reads a stat block, with the effects and the conditions on it', () => {
    expect(speedsOf(creature('10 ft., fly 60 ft., swim 30 ft.'), null, [], {})).toEqual({ walk: 10, fly: 60, burrow: null, climb: null, swim: 30 });
    expect(speedsOf(creature('0 ft., fly 50 ft.'), null, [HASTE], {})).toMatchObject({ walk: 0, fly: 100 });
    expect(speedsOf(creature('30 ft., climb 30 ft.', ['Restrained']), null, [HASTE], {})).toMatchObject({ walk: 0, climb: 0 });
    expect(speedsOf(creature(), null, [HASTE], {})).toEqual({ walk: null, fly: null, burrow: null, climb: null, swim: null });
  });

  it('reads a 5E sheet, worked out or typed, the effects on both, a speed nobody filled in as none', () => {
    const none = creature('90 ft.');
    expect(speedsOf(none, sheet({ baseSpeed: 30, speedMode: 'computed' }), [HASTE], {}).walk).toBe(60);
    expect(speedsOf(none, sheet({ speed: 25, speedMode: 'manual' }), [], {}).walk).toBe(25);
    expect(speedsOf(none, sheet({ speed: 25, speedMode: 'manual' }), [HASTE], {}).walk).toBe(50);
    expect(speedsOf(none, sheet({ speed: 0 }), [], {}).walk).toBeNull();
    expect(speedsOf(none, sheet({ baseSpeed: 30, speedMode: 'computed', exhaustionLevel: 5 }), [], {}).walk).toBe(0);
    expect(speedsOf(none, sheet({ baseSpeed: 30, speedMode: 'computed' }), [effect('Wings', [{ kind: 'set', target: 'speed.fly', value: 60 }])], {}).fly).toBe(60);
  });

  it('counts exhaustion on a typed speed too, after the table\'s effects, by the campaign\'s rule', () => {
    const typed = (exhaustionLevel: number) => sheet({ speed: 25, speedMode: 'manual', exhaustionLevel });
    const walk = (level: number, effects: Effect[] = [], rules: object = {}) => speedsOf(creature(), typed(level), effects, rules).walk;
    expect([1, 2, 4, 5].map((level) => walk(level))).toEqual([25, 12, 12, 0]);
    expect(walk(2, [HASTE])).toBe(25);
    expect(walk(2, [], { exhaustion: '2024-stacking' })).toBe(15);
  });

  it('reads a Fantasy d20 sheet', () => {
    expect(speedsOf(creature(), sheet({ speed: { land: 25, other: ['fly 40 feet'] } }, 'FANTASY_D20'), [], {})).toMatchObject({ walk: 25, fly: 40 });
  });
});

// The encumbrance variant (Campaign.rules.encumbrance, utils/rules/tableRules.ts): 5 times Strength slows by 10 feet, 10 times by 20.
describe('speedsOf under the encumbrance variant', () => {
  const none = creature('90 ft.');
  const VARIANT = { encumbrance: 'variant' };
  const loaded = (weight: number, more: Record<string, unknown> = {}) => sheet({
    baseSpeed: 30, speedMode: 'computed', stats: { strength: { score: 16 } }, inventory: [{ name: 'Pack', weight, quantity: 1 }], ...more,
  });

  it('takes 10 feet off a character carrying over 5 times its Strength, and 20 over 10 times', () => {
    expect(speedsOf(none, loaded(80), [], VARIANT).walk).toBe(30);
    expect(speedsOf(none, loaded(81), [], VARIANT).walk).toBe(20);
    expect(speedsOf(none, loaded(160), [], VARIANT).walk).toBe(20);
    expect(speedsOf(none, loaded(161), [], VARIANT).walk).toBe(10);
  });

  it('takes it off every speed, a typed walking speed too, and counts the table\'s effects first', () => {
    const wings = effect('Wings', [{ kind: 'set', target: 'speed.fly', value: 60 }]);
    expect(speedsOf(none, loaded(81), [wings], VARIANT)).toMatchObject({ walk: 20, fly: 50 });
    expect(speedsOf(none, loaded(81, { speedMode: 'manual', speed: 25, baseSpeed: undefined }), [], VARIANT).walk).toBe(15);
    expect(speedsOf(none, loaded(81), [HASTE], VARIANT).walk).toBe(50);
  });

  it('leaves a speed as it is under the SRD rule, with no variant stored, with weight not tracked, or with no Strength score', () => {
    expect(speedsOf(none, loaded(240), [], {}).walk).toBe(30);
    expect(speedsOf(none, loaded(240), [], { encumbrance: 'simple' }).walk).toBe(30);
    expect(speedsOf(none, loaded(400), [], VARIANT, false).walk).toBe(30);
    expect(speedsOf(none, loaded(400, { stats: {} }), [], VARIANT).walk).toBe(30);
  });

  it('is 5 feet over the carrying capacity (Strength 16: 240 lb.), by any rule that tracks weight, and a speed of 0 stays 0', () => {
    const wings = effect('Wings', [{ kind: 'set', target: 'speed.fly', value: 60 }]);
    expect(speedsOf(none, loaded(241), [wings], {})).toMatchObject({ walk: 5, fly: 5 });
    expect(speedsOf(none, loaded(241), [], VARIANT).walk).toBe(5);
    expect(speedsOf(none, loaded(241, { speedMode: 'manual', speed: 25, baseSpeed: undefined }), [], {}).walk).toBe(5);
    expect(speedsOf(none, loaded(241, { exhaustionLevel: 5 }), [], {}).walk).toBe(0);
    expect(speedsOf(creature('30 ft.', ['Grappled']), loaded(241), [], {}).walk).toBe(0);
    expect(speedsOf(none, loaded(241), [], {}, false).walk).toBe(30);
  });

  it('ignores the armor\'s Strength column only while the variant is on and weight is tracked', () => {
    const mail = (score: number) => loaded(55, { stats: { strength: { score } }, inventory: [{ name: 'Chain mail', weight: 55, quantity: 1, equipped: true, armor: { kind: 'heavy', base: 16, strengthReq: 13 } }] });
    expect(speedsOf(none, mail(10), [], VARIANT).walk).toBe(20);
    expect(speedsOf(none, mail(12), [], VARIANT).walk).toBe(30);
    expect(speedsOf(none, mail(12), [], {}).walk).toBe(20);
    expect(speedsOf(none, mail(12), [], VARIANT, false).walk).toBe(20);
  });

  it('never takes a speed below 0', () => {
    expect(speedsOf(none, loaded(500, { baseSpeed: 10 }), [], VARIANT).walk).toBe(0);
  });
});

describe('turnSpeed', () => {
  const speeds = { walk: 10, fly: 60, burrow: 20, climb: null, swim: 40 };
  it('is the best speed it has, or the one of the kind chosen', () => {
    expect([turnSpeed(speeds, undefined), turnSpeed(speeds, 'swim'), turnSpeed(speeds, 'climb')]).toEqual([60, 40, 10]);
    expect([turnSpeed(speeds, 'walk'), turnSpeed(speeds, 'fly'), turnSpeed({ ...speeds, fly: null }, 'fly')]).toEqual([10, 60, 10]);
    expect(turnSpeed({ walk: null, fly: null, burrow: null, climb: null, swim: null }, undefined)).toBeNull();
  });
});

describe('moveKinds (SRD 5.1, Using Different Speeds)', () => {
  const speeds = { walk: 10, fly: 60, burrow: null, climb: null, swim: 40 };
  const kinds = (moving: Parameters<typeof moveKinds>[1], conditions: string[] = [], of = speeds as Parameters<typeof moveKinds>[0]) =>
    moveKinds(of, moving, conditions).map((k) => `${k.kind} ${k.speed}${k.slowed ? ' slowed' : ''}`);

  it('tries the kind chosen first, then every other speed the creature has', () => {
    expect(kinds(undefined)).toEqual(['walk 10', 'fly 60', 'swim 40']);
    expect(kinds('fly')).toEqual(['fly 60', 'walk 10', 'swim 40']);
    expect(kinds('burrow')).toEqual(['walk 10', 'fly 60', 'swim 40']);
  });

  it('climbs slowed at the walking speed without a climbing speed, and does not walk instead', () => {
    expect(kinds('climb')).toEqual(['climb 10 slowed', 'fly 60', 'swim 40']);
    expect(kinds('swim')).toEqual(['swim 40', 'fly 60']);
  });

  it('only crawls while prone, by the best speed where it has no walking speed', () => {
    expect(kinds(undefined, ['Prone'])).toEqual(['walk 10 slowed']);
    expect(kinds('fly', ['Prone'])).toEqual(['walk 10 slowed']);
    expect(kinds(undefined, ['Prone'], { ...speeds, walk: 0 })).toEqual(['walk 60 slowed']);
  });

  it('has no limit where no speed is known', () => {
    expect(kinds(undefined, [], { walk: null, fly: null, burrow: null, climb: null, swim: null })).toEqual(['walk null']);
  });
});

// A character in a form (hp.form) carries no gear: no load, even where the form's library creature is gone.
describe('speedsOfTokens for a character in a form', () => {
  const heavy = (form?: Record<string, unknown>) => ({
    id: 'c1', gameSystem: 'FIFTH_EDITION',
    data: { baseSpeed: 30, speedMode: 'computed', stats: { strength: { score: 16 } }, inventory: [{ name: 'Pack', weight: 81, quantity: 1 }], hp: { current: 5, maximum: 5, ...(form && { form }) } },
  });
  const db = (character: unknown, templates: unknown[]) => ({
    character: { findMany: async () => [character] },
    activeEffect: { findMany: async () => [] },
    creatureTemplate: { findMany: async () => templates },
    campaign: { findUnique: async () => ({ trackEncumbrance: true }) },
  }) as unknown as Parameters<typeof speedsOfTokens>[0];
  const token = { id: 't1', characterId: 'c1', conditions: [], statBlock: null } as unknown as Parameters<typeof speedsOfTokens>[2][number];
  const walk = async (character: unknown, templates: unknown[] = []) => (await speedsOfTokens(db(character, templates), 'camp', [token], { encumbrance: 'variant' })).get('t1')!.walk;

  it('slows a loaded character out of a form, not in one whose creature is gone', async () => {
    expect(await walk(heavy())).toBe(20);
    expect(await walk(heavy({ creatureId: 'gone', current: 5, maximum: 5 }))).toBe(30);
  });

  it('moves a form at the creature\'s printed speed, load or not', async () => {
    expect(await walk(heavy({ creatureId: 'wolf', current: 5, maximum: 5 }), [{ id: 'wolf', statBlock: { speed: '40 ft.' } }])).toBe(40);
  });
});
