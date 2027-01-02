// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 class features from 11th level on, as data: each from its level in its own class, read once however often the sheet
 * lists it, and what of it the server's checks accept. What happens at the table: websocket/__tests__/classFeaturesHigh.integration.test.ts.
 */
import { collectModifiers, SRD_FEATURES, type Effect } from '../effects';
import { collectTriggers, switchableStates, type SourcedModifier } from '../effects/evaluate';
import { auraGrantEffect } from '../effects/aura';
import { saveAttackFacts, saveAttackOf } from '../effects/saveAttack';
import { triggerFollowUps } from '../../hitFollowUps';
import { bonusActionMoves } from '../effects/bonusAttacks';
import { attackOptions } from '../effects/attacks';
import { pickChoice, unpickChoice } from '../effects/choices';
import { featureHealOf, healSpent } from '../effects/heal';
import { defensesAgainst, hitAfterDefenses, type HitTraits } from '../effects/res';
import { reactionOptions } from '../effects/reactions';
import { enduresFall, zeroHpSaveCounted, zeroHpSaveOf } from '../effects/relentless';
import { effectSchema } from '../../../validators/effects';
import { fifthEditionCharacterDataSchema } from '../../../validators/game-systems/fifthEdition.schema';

type Extra = Record<string, unknown>;
const s = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (name: string, level: number, extra: Extra = {}) => ({
  class: name, level, classes: [{ name, level }], proficiencyBonus: 5, hp: { current: 30, maximum: 30, temporary: 0 },
  stats: { strength: s(14), dexterity: s(16), constitution: s(12), intelligence: s(10), wisdom: s(14), charisma: s(18) }, ...extra,
});
const listed = (...names: string[]) => names.map((name) => ({ name, description: '' }));
const mods = (data: unknown, ...applied: Effect[]) => collectModifiers({ sheet: data, applied });

it.each([
  'class:barbarian:relentless rage', 'class:ranger:vanish', 'subclass:path of the berserker:retaliation', 'subclass:hunter:uncanny dodge',
  'subclass:hunter:whirlwind attack', 'subclass:hunter:volley', 'subclass:oath of devotion:purity of spirit', 'subclass:oath of devotion:holy nimbus',
  'subclass:*:hurl through hell', 'subclass:*:fiendish resilience', 'class:paladin:cleansing touch',
  "subclass:circle of the land:nature's sanctuary", 'subclass:way of the open hand:tranquility', 'subclass:way of the open hand:quivering palm',
  'subclass:draconic bloodline:draconic presence', 'subclass:hunter:stand against the tide',
])('%s is data the server takes from an instance too', (key) => {
  for (const effect of SRD_FEATURES[key].effects!) expect(effectSchema.safeParse(effect)).toMatchObject({ success: true });
});

describe('Vanish', () => {
  const moves = (data: unknown) => bonusActionMoves(mods(data)).filter((m) => m.feature === 'Vanish');
  it('is Hide as a bonus action from ranger level 14, once', () => {
    expect(moves(sheet('Ranger', 14))).toEqual([{ feature: 'Vanish', does: ['hide'] }]);
    expect(moves(sheet('Ranger', 14, { featuresAndTraits: listed('Vanish') }))).toHaveLength(1);
  });
  it('counts the ranger level, not the character\'s', () => {
    expect(moves(sheet('Ranger', 13, { classes: [{ name: 'Ranger', level: 13 }, { name: 'Fighter', level: 4 }] }))).toEqual([]);
  });
});

describe('Uncanny Dodge of a Hunter', () => {
  const keys = (data: unknown) => reactionOptions(data, 'hit').map((o) => o.key);
  it('is offered where the sheet lists it, and once for a rogue who has it as well', () => {
    expect(keys(sheet('Ranger', 15, { featuresAndTraits: listed('Uncanny Dodge') }))).toEqual(['feature:uncanny dodge']);
    const both = { classes: [{ name: 'Rogue', level: 5 }, { name: 'Ranger', level: 15 }], featuresAndTraits: listed('Uncanny Dodge') };
    expect(keys(sheet('Rogue', 20, both))).toEqual(['feature:uncanny dodge']);
    expect(mods(sheet('Rogue', 20, both)).filter((m) => m.source.name === 'Uncanny Dodge')).toHaveLength(1);
  });
  it('is not had unlisted', () => expect(keys(sheet('Ranger', 15))).toEqual([]));
});

describe('Relentless Rage', () => {
  const fall = { before: 5, after: 0, damage: 5, max: 30 };
  const raging = { activeEffects: [{ id: 'r', name: 'Rage', until: 'manual' }] };
  const save = (data: unknown, by = fall) => zeroHpSaveOf(mods(data), data, by);
  it('is DC 10, and 5 more for each save the sheet counts', () => {
    expect(save(sheet('Barbarian', 11, raging))).toEqual({ name: 'Relentless Rage', ability: 'con', dc: 10, counted: true });
    expect(save(sheet('Barbarian', 11, { ...raging, zeroHpSaves: { 'Relentless Rage': 3 } }))?.dc).toBe(25);
    expect(save(sheet('Barbarian', 11, { ...raging, zeroHpSaves: 'x' }))?.dc).toBe(10);
  });
  it('needs the rage, the level and a fall that does not kill', () => {
    expect(save(sheet('Barbarian', 11))).toBeNull();
    expect(save(sheet('Barbarian', 10, raging))).toBeNull();
    expect(save(sheet('Barbarian', 11, raging), { ...fall, damage: 35 })).toBeNull();
    expect(save(sheet('Barbarian', 11, raging), { ...fall, after: 1, damage: 4 })).toBeNull();
  });
  it('is counted on the sheet, which the server accepts', () => {
    const zeroHpSaves = zeroHpSaveCounted({ zeroHpSaves: { 'Relentless Rage': 1 } }, 'Relentless Rage');
    expect(zeroHpSaves).toEqual({ 'Relentless Rage': 2 });
    expect(fifthEditionCharacterDataSchema.shape.zeroHpSaves.safeParse(zeroHpSaves).success).toBe(true);
  });
});

describe('what keeps a creature at 1 hit point by its own effects', () => {
  const fall = { before: 5, after: 0, damage: 5, max: 30 };
  const own = (name: string, modifier: object) => [{ source: { kind: 'feature' as const, name }, modifier }] as unknown as SourcedModifier[];
  const has = (...featuresAndTraits: object[]) => ({ featuresAndTraits });
  const listed1 = { name: 'Barrow Will', uses: { max: 1, used: 0, recharge: 'long' } };
  const will = own('Barrow Will', { kind: 'zeroHpSave', ability: 'cha', dc: 5, dcDamage: true, notFrom: ['radiant'], notCritical: true, spends: true });
  it('sets the DC by the damage taken, temporary hit points included, and counts no saves', () => {
    expect(zeroHpSaveOf(will, has(listed1), { ...fall, taken: 9 })).toMatchObject({ dc: 14, counted: false, features: [{ uses: { used: 1 } }] });
    expect(zeroHpSaveOf(will, has(listed1), fall)?.dc).toBe(10);
  });
  it.each<[string, object, object]>([
    ['radiant damage in it', { types: ['cold', 'radiant'] }, listed1], ['a critical hit', { critical: true }, listed1], ['instant death', { damage: 40 }, listed1],
    ['no use left', {}, { ...listed1, uses: { ...listed1.uses, used: 1 } }], ['the feature off the sheet', {}, { name: 'Other' }],
  ])('asks no save with %s', (_what, over, feature) => expect(zeroHpSaveOf(will, has(feature), { ...fall, ...over })).toBeNull());
  it('goes past instant death only where it says so, and pays what it costs', () => {
    const ward = (outright?: true) => own('Grave Ward', { kind: 'zeroHpStay', cost: { from: 'Breath', amount: 2 }, ...(outright && { outright }) });
    const breath = has({ name: 'Breath', uses: { max: 3, used: 0, recharge: 'short' } });
    expect(enduresFall(breath, { ...fall, damage: 40 }, ward(true))).toEqual({ name: 'Grave Ward', cost: { from: 'Breath', amount: 2 }, features: [expect.objectContaining({ uses: { max: 3, used: 2, recharge: 'short' } })] });
    expect(enduresFall(breath, { ...fall, damage: 40 }, ward())).toBeNull();
    expect(enduresFall(has({ name: 'Breath', uses: { max: 3, used: 2, recharge: 'short' } }), fall, ward())).toBeNull();
    expect(enduresFall(has(), fall, ward())).toBeNull();
  });
});

describe('Fiendish Resilience', () => {
  const KEY = 'subclass:*:fiendish resilience';
  const warlock = (...names: string[]) => sheet('Warlock', 10, { classes: [{ name: 'Warlock', level: 10, subclass: 'The Fiend' }], featuresAndTraits: listed(...names) });
  const taken = (data: unknown, type: 'fire' | 'cold' | 'slashing', hit: HitTraits = {}) => hitAfterDefenses([{ amount: 10, type }], hit, defensesAgainst([], mods(data))).amount;

  it('is resistance to the type its entry names, and to none before one is chosen', () => {
    expect(taken(warlock('Fiendish Resilience'), 'fire')).toBe(10);
    const fire = warlock('Fiendish Resilience (Fire)');
    expect([taken(fire, 'fire'), taken(fire, 'cold')]).toEqual([5, 10]);
  });
  it('gives way to magical and silvered weapons, not to a spell or a blaze', () => {
    const data = warlock('Fiendish Resilience (Slashing)');
    expect([{}, { magical: true }, { silvered: true }, { magical: true, spell: true }, { magical: true, attack: false }].map((hit) => taken(data, 'slashing', hit))).toEqual([5, 10, 10, 5, 5]);
  });
  it('another type takes the place of the first', () => {
    const picked = pickChoice(warlock('Fiendish Resilience'), [], { feature: KEY, option: 'Fire' });
    if (!picked.ok) throw new Error(picked.error);
    expect(taken(picked.sheet, 'fire')).toBe(5);
    expect(pickChoice(picked.sheet, [], { feature: KEY, option: 'Cold' })).toMatchObject({ ok: true, view: { over: 1 } });
    const open = unpickChoice(picked.sheet, [], { feature: KEY, option: 'Fire' });
    if (!open.ok) throw new Error(open.error);
    const next = pickChoice(open.sheet, [], { feature: KEY, option: 'Cold' });
    if (!next.ok) throw new Error(next.error);
    expect([taken(next.sheet, 'fire'), taken(next.sheet, 'cold')]).toEqual([10, 5]);
  });
});

it('Whirlwind Attack is offered on melee weapons, Volley on ranged ones, each once', () => {
  const data = sheet('Ranger', 11, { featuresAndTraits: listed('Whirlwind Attack', 'Volley', 'Volley') });
  const names = (attack: object) => attackOptions(attack, mods(data)).map((o) => o.name);
  expect([names({ range: 5 }), names({ range: 150, properties: ['Ammunition'] })]).toEqual([['Whirlwind Attack'], ['Volley']]);
});

it('Cleansing Touch costs one of its uses, and heals nothing', () => {
  const features = [{ name: 'Cleansing Touch', description: '', uses: { max: 4, used: 3, recharge: 'long' as const } }];
  const data = sheet('Paladin', 14, { featuresAndTraits: features });
  const heal = featureHealOf(data, features[0])!;
  expect(heal).toMatchObject({ to: 'one', feet: 5, cure: 'spell' });
  const once = healSpent(features, 0, heal, 0, data);
  if ('problem' in once) throw new Error(once.problem);
  expect(once.features[0].uses?.used).toBe(4);
  expect(healSpent(once.features, 0, heal, 0, data)).toEqual({ problem: 'No uses of Cleansing Touch left' });
});

describe('states and saves of the highest levels', () => {
  const kept = (data: unknown, kind: string) => mods(data).filter(({ modifier }) => modifier.kind === kind).map(({ modifier }) => modifier);
  it('Tranquility wards only while it is on', () => {
    const monk = sheet('Monk', 11, { featuresAndTraits: listed('Tranquility') });
    expect(kept(monk, 'ward')).toEqual([]);
    const [{ effect }] = switchableStates(monk);
    expect(effect).toMatchObject({ duration: { until: 'long' }, inState: { key: 'tranquility', ends: ['harming'] } });
    expect(mods(monk, effect).filter(({ modifier }) => modifier.kind === 'ward')).toHaveLength(1);
  });
  it('Draconic Presence is one state for awe and one for fear, each for 5 points and held by concentration', () => {
    const sorcerer = sheet('Sorcerer', 18, { featuresAndTraits: listed('Draconic Presence') });
    expect(switchableStates(sorcerer)).toMatchObject(['Awe', 'Fear'].map((word) => ({ name: `Draconic Presence (${word})`, cost: { amount: 5 }, effect: { concentration: true, duration: { rounds: 10 } } })));
  });
  it('the save of its aura has the DC of the sorcerer\'s spells, as a number', () => {
    const [aura] = SRD_FEATURES['subclass:draconic bloodline:draconic presence'].effects![1].modifiers;
    if (aura.kind !== 'aura' || !('grants' in aura)) throw new Error('no aura');
    // 8 + proficiency 5 + Charisma 4.
    expect(auraGrantEffect(aura.grants, sheet('Sorcerer', 18, { spellcasting: { ability: 'charisma', slots: {}, spells: [] } }))).toMatchObject({ harmful: true, hooks: [{ at: 'turnStart', of: 'target', action: { auraSave: { ability: 'wis', dc: 17, gives: 'frightened', immuneRounds: 14400 } } }] });
  });
  it('Quivering Palm asks a Constitution save of the marked creature, and its mark lasts a day for each monk level alone', () => {
    const monk = sheet('Monk', 17, { classes: [{ name: 'Monk', level: 17, subclass: 'Way of the Open Hand' }, { name: 'Fighter', level: 3 }], level: 20, featuresAndTraits: listed('Quivering Palm') });
    const attack = saveAttackOf(monk, { name: 'Quivering Palm' })!;
    expect(saveAttackFacts(monk, attack)).toMatchObject({ ability: 'con', dc: 15, dice: '10d10', type: 'necrotic', attack: { marked: true, toZero: true } });
    const plans = (weapon: string) => triggerFollowUps(collectTriggers({ sheet: monk }, 'hit'), monk, weapon, true).filter((p) => p.name === 'Quivering Palm');
    expect(plans('Unarmed Strike')).toMatchObject([{ mark: true, cost: { amount: 3 }, effect: { duration: { rounds: 17 * 14400 } } }]);
    expect(plans('Quarterstaff')).toEqual([]);
  });
  it('Stand Against the Tide answers a melee attack that misses, once however it is listed', () => {
    const data = sheet('Ranger', 15, { featuresAndTraits: listed("Superior Hunter's Defense: Stand Against the Tide", 'Stand Against the Tide') });
    expect(reactionOptions(data, 'missed')).toMatchObject([{ name: 'Stand Against the Tide', hook: { do: 'redirect', attack: 'melee' } }]);
    expect(reactionOptions(data, 'hit')).toEqual([]);
  });
});
