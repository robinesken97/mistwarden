// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 class features from 11th level on, as data: each from its level in its own class, read once however often the sheet
 * lists it, and what of it the server's checks accept. What happens at the table: websocket/__tests__/classFeaturesHigh.integration.test.ts.
 */
import { collectModifiers, SRD_FEATURES, type Effect } from '../effects';
import { bonusActionMoves } from '../effects/bonusAttacks';
import { attackOptions } from '../effects/attacks';
import { pickChoice, unpickChoice } from '../effects/choices';
import { featureHealOf, healSpent } from '../effects/heal';
import { defensesAgainst, hitAfterDefenses, type HitTraits } from '../effects/res';
import { reactionOptions } from '../effects/reactions';
import { zeroHpSaveCounted, zeroHpSaveOf } from '../effects/relentless';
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
    expect(save(sheet('Barbarian', 11, raging))).toEqual({ name: 'Relentless Rage', ability: 'con', dc: 10 });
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
    expect(pickChoice(picked.sheet, [], { feature: KEY, option: 'Cold' }).ok).toBe(false);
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
