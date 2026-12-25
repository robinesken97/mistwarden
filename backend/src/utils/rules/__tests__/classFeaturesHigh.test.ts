// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 class features from 11th level on, as data: each from its level in its own class, read once however often the sheet
 * lists it, and what of it the server's checks accept. What happens at the table: websocket/__tests__/classFeaturesHigh.integration.test.ts.
 */
import { collectModifiers, SRD_FEATURES, type Effect } from '../effects';
import { bonusActionMoves } from '../effects/bonusAttacks';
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
