// Added for Mistwarden on 2026-12-25.
/** A feature's timed state and an attacker's `defensePierce` in the schemas: what they take, what they refuse, and with which words. */
import { effectSchema, modifierSchema } from '../effects';
import { FeatureMappingWriteSchema } from '../featureMappings';
import { fifthEditionFeatureEntrySchema } from '../game-systems/featureEntry.schema';
import { resolveMapping } from '../../utils/rules/effects/resync';
import { stateEffect } from '../../utils/rules/effects/states';
import { readDamageRider } from '../../utils/rules/fifthEdition';
import type { Effect } from '../../utils/rules/effects/model';

const state = { key: 'test-stance', duration: { rounds: 10 }, ends: ['unconscious'] };
const effect = (extra: Record<string, unknown> = {}) => ({ name: 'Test Stance', source: { kind: 'feature', name: 'Test Stance' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1, when: ['state:test-stance'] }], ...extra });
const messages = (result: { success: boolean; error?: { issues: Array<{ message: string }> } }) => (result.success ? [] : result.error!.issues.map((i) => i.message));

describe('a state in the schemas', () => {
  it('round-trips a definition and the effect that switches it on', () => {
    expect(effectSchema.parse(effect({ state }))).toEqual(effect({ state }));
    expect(effectSchema.parse(effect({ state: { key: 'a', duration: { until: 'long' } } }))).toEqual(effect({ state: { key: 'a', duration: { until: 'long' } } }));
    const on = stateEffect(effect({ state }) as unknown as Effect);
    expect(effectSchema.parse(on)).toEqual(on);
  });

  it('keeps it on a sheet\'s feature entry and in an instance mapping', () => {
    const entry = { name: 'Test Stance', description: '', effects: [effect({ state })] };
    expect(fifthEditionFeatureEntrySchema.parse(entry)).toMatchObject({ effects: entry.effects });
    expect(FeatureMappingWriteSchema.parse({ kind: 'feat', owner: '*', name: 'Test Stance', mapping: { effects: [effect({ state })] } }).mapping!.effects).toEqual([effect({ state })]);
  });

  it('takes a name with a colon and finds its row again, but no such owner', () => {
    const write = (owner: string, name: string) => FeatureMappingWriteSchema.safeParse({ kind: 'subclass', owner, name, mapping: { uses: { max: 1, recharge: 'short' } } });
    const { kind, owner, name, mapping } = write('Test Domain', 'Channel Divinity: Test Glow').data!;
    expect(resolveMapping({ kind: 'subclass', owner: 'Test Domain' }, 'Channel Divinity: Test Glow', [{ kind, owner, name, mapping: mapping! }])).toMatchObject({ from: 'instance', mapping });
    expect(write('Test: Domain', 'Test Glow').success).toBe(false);
  });

  it('a spell\'s effect may put its target in a state, not name one to switch on', () => {
    const write = (extra: Record<string, unknown>) => FeatureMappingWriteSchema.safeParse({ kind: 'spell', name: 'Test Glow', mapping: { effects: [{ ...effect(extra), source: { kind: 'spell', name: 'Test Glow' } }] } });
    expect(write({ inState: { key: 'test-stance' } }).success).toBe(true);
    expect(messages(write({ state }))[0]).toMatch(/^Only a feature names a state/);
  });

  it.each<[string, unknown, RegExp]>([
    ['a size of two', { ...state, size: 2 }, /./],
    ['an unknown key', { ...state, script: 'x' }, /Unrecognized key.*script/],
    ['an unknown key in the duration', { ...state, duration: { rounds: 1, minutes: 1 } }, /Unrecognized key.*minutes/],
    ['no duration', { key: 'a' }, /./],
    ['an empty duration', { key: 'a', duration: {} }, /rounds or until a rest/],
    ['both durations', { key: 'a', duration: { rounds: 1, until: 'short' } }, /rounds or until a rest/],
    ['no rounds', { key: 'a', duration: { rounds: 0 } }, /./],
    ['more than a day', { key: 'a', duration: { rounds: 14401 } }, /./],
    ['a fraction of a round', { key: 'a', duration: { rounds: 1.5 } }, /./],
    ['a rest that is none', { key: 'a', duration: { until: 'concentration' } }, /./],
    ['a key with capitals', { ...state, key: 'Test' }, /state key/],
    ['a key with markup', { ...state, key: '<b>' }, /state key/],
    ['a key of 41 characters', { ...state, key: 'a'.repeat(41) }, /state key/],
    ['a key ending in a line break', { ...state, key: 'a\n' }, /state key/],
    ['a key that is no text', { ...state, key: { toString: 'a' } }, /./],
    ['an end it does not know', { ...state, ends: ['sneeze'] }, /./],
    ['a long list of ends', { ...state, ends: Array(50).fill('unconscious') }, /./],
    ['no object', 'test-stance', /./],
  ])('refuses a state with %s', (_name, bad, words) => {
    const result = effectSchema.safeParse(effect({ state: bad }));
    expect(result.success).toBe(false);
    expect(messages(result).join('; ')).toMatch(words);
  });

  it.each([[{ key: 'a', duration: { rounds: 1 } }], [{ key: 'A' }], [{}], ['a'], [{ key: 'a', ends: ['x'] }]])('refuses to put a creature in %j', (inState) => {
    expect(effectSchema.safeParse(effect({ inState })).success).toBe(false);
  });

  it.each<[string, unknown]>([
    ['a condition immunity', { kind: 'conditionImmunity', conditions: ['charmed'] }],
    ['a resistance', { kind: 'resist', damage: ['fire'], level: 'resistance' }],
    ['an Armor Class floor', { kind: 'acFloor', value: 16 }],
    ['a scaled speed', { kind: 'speedScale', factor: 2 }],
    ['dice off a roll', { kind: 'minusDice', target: 'save.all', dice: { count: 1, sides: 4 } }],
    ['a critical hit range', { kind: 'critRange', min: 19 }],
    ['critical hit dice', { kind: 'critDice', count: 1, on: 'melee' }],
    ['more attacks', { kind: 'attackCount', count: 2 }],
    ['magical strikes', { kind: 'magicStrikes' }],
    ['a damage rider', { kind: 'rider', rider: { dice: { count: 1, sides: 6 } } }],
    ['an attack', { kind: 'attack', attack: { name: 'Test Claw', abilities: ['str'], die: { count: 1, sides: 6 }, damageType: 'slashing' } }],
    ['a sense', { kind: 'sense', sense: 'darkvision', feet: 60 }],
    ['a spell modifier', { kind: 'spellMod', mod: { do: 'damage', amount: 2 } }],
    ['temporary hit points on a trigger', { kind: 'tempHp', amount: 5, on: 'turnStart' }],
    ['an aura', { kind: 'aura', feet: 10, grants: { resist: ['fire'] } }],
    ['an SRD aura', { kind: 'aura', feet: 10, effect: 'protection' }],
    ['pierced defenses', { kind: 'defensePierce', damage: ['fire'], pierce: 'immunityAsResistance' }],
  ])('%s may wait for a state, and only for a state', (name, modifier) => {
    const waits = { ...(modifier as object), when: ['state:rage'] };
    expect(modifierSchema.parse(modifier)).toEqual(modifier);
    expect(modifierSchema.parse(waits)).toEqual(waits);
    // A resistance may wait for the sheet too (Rage: no heavy armor), never for what only a roll knows.
    const sheetToo = name === 'a resistance';
    // A critical range may ask for the creature its state names besides.
    const only = name === 'a critical hit range' ? 'A critical range can only wait for a state (state:<key>) and the creature it names (vsMarked)' : 'This modifier can only wait for a state (state:<key>)';
    expect(messages(modifierSchema.safeParse({ ...waits, when: ['noShield'] }))).toEqual(sheetToo ? [] : [only]);
    expect(messages(modifierSchema.safeParse({ ...waits, when: ['vsMagic'] }))).toEqual([sheetToo ? 'This modifier can only wait for the sheet or a state (state:<key>)' : only]);
  });

  it('a stat or a roll may wait for a state beside its other conditions', () => {
    const modifier = { kind: 'bonus', target: 'ac', amount: 1, when: ['noShield', 'state:test-stance'] };
    expect(modifierSchema.parse(modifier)).toEqual(modifier);
  });

  it.each([['state:'], ['state:Rage'], ['state:a b'], ['State:rage'], ['state:__proto__'], [`state:${'a'.repeat(41)}`]])('refuses the condition %s', (tag) => {
    expect(messages(modifierSchema.safeParse({ kind: 'bonus', target: 'ac', amount: 1, when: [tag] }))).toEqual(['Not a condition a modifier can wait for']);
  });

  it.each([{ kind: 'offhandAbility' }, { kind: 'reroll', rule: { type: 'extraD20', on: ['attack'] } }])('refuses a state on a kind that would hold without it: %j', (modifier) => {
    expect(modifierSchema.safeParse(modifier).success).toBe(true);
    expect(messages(modifierSchema.safeParse({ ...modifier, when: ['state:rage'] }))).toEqual(['This kind of modifier cannot wait for a state']);
  });

  it('refuses a state on temporary hit points given when an effect is put on: they are given once', () => {
    expect(messages(modifierSchema.safeParse({ kind: 'tempHp', amount: 5, when: ['state:rage'] }))).toEqual(['Only temporary hit points given on a rest, a rage or a turn (on) can wait for a state']);
  });

  it('a rider block takes sheet tags and states, on a sheet and in a mapping, and nothing else', () => {
    const rider = { bonus: 2, when: ['noHeavyArmor', 'state:test-stance'] };
    const entry = (r: unknown) => fifthEditionFeatureEntrySchema.safeParse({ name: 'Test Stance', description: '', rider: r });
    const mapping = (r: unknown) => FeatureMappingWriteSchema.safeParse({ kind: 'feat', owner: '*', name: 'Test Stance', mapping: { rider: r } });
    expect(entry(rider).data).toMatchObject({ rider });
    expect(mapping(rider).data!.mapping).toEqual({ rider });
    expect(readDamageRider(rider)).toEqual(rider);
    for (const tag of ['state:', 'state:Rage', 'vsMagic', 'state:a\n']) {
      expect([entry({ ...rider, when: [tag] }).success, mapping({ ...rider, when: [tag] }).success, readDamageRider({ ...rider, when: [tag] })]).toEqual([false, false, undefined]);
    }
  });

  it('takes a state on attack rolls against the holder: their reader asks for it (rules/targetContext.ts effectsAgainst)', () => {
    const against = { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'dis' };
    expect(modifierSchema.safeParse(against).success).toBe(true);
    expect(modifierSchema.safeParse({ ...against, when: ['inDimLight'] }).success).toBe(true);
    expect(modifierSchema.parse({ ...against, when: ['state:rage'] })).toEqual({ ...against, when: ['state:rage'] });
  });

  it.each([
    ['an unknown key', { kind: 'defensePierce', damage: ['fire'], pierce: 'ignoreResistance', level: 'all' }],
    ['no type', { kind: 'defensePierce', damage: [], pierce: 'ignoreResistance' }],
    ['an unknown type', { kind: 'defensePierce', damage: ['sonic'], pierce: 'ignoreResistance' }],
    ['too many types', { kind: 'defensePierce', damage: Array(14).fill('fire'), pierce: 'ignoreResistance' }],
    ['an unknown word', { kind: 'defensePierce', damage: ['fire'], pierce: 'ignoreImmunity' }],
  ])('refuses pierced defenses with %s', (_name, modifier) => {
    expect(modifierSchema.safeParse(modifier).success).toBe(false);
  });
});
