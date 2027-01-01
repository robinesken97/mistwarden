/**
 * Campaign.optionalRules (Mistwarden, 2026-12-14): the switches PUT /api/campaigns/:id takes and an archive brings,
 * and what an attack's effects may set aside (`attackIgnore`).
 */

import { CampaignSettingsSchema } from '../campaignImport';
import { OptionalRulesSchema, UpdateCampaignSchema } from '../campaigns';
import { modifierSchema } from '../effects';
import { OPTIONAL_RULE_DEFAULTS, optionalRulesOf } from '../../utils/rules/optionalRules';

describe('the optional rules a campaign saves', () => {
  it('takes each rule as true or false, and any subset of them', () => {
    expect(UpdateCampaignSchema.safeParse({ optionalRules: { cover: false } }).success).toBe(true);
    expect(UpdateCampaignSchema.safeParse({ optionalRules: { cover: true, flanking: true, feats: false, multiclassing: false } }).success).toBe(true);
    expect(OptionalRulesSchema.parse({})).toEqual({});
  });

  it('refuses a rule it does not know and a value that is not true or false', () => {
    expect(UpdateCampaignSchema.safeParse({ optionalRules: { facing: true } }).success).toBe(false);
    const bad = UpdateCampaignSchema.safeParse({ optionalRules: { cover: 'no' } });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toBe('optionalRules.cover must be true or false');
    expect(UpdateCampaignSchema.safeParse({ optionalRules: [true] }).success).toBe(false);
  });

  it('reads back with the defaults for what was left out', () => {
    const saved = OptionalRulesSchema.parse({ flanking: true });
    expect(optionalRulesOf(saved)).toEqual({ ...OPTIONAL_RULE_DEFAULTS, flanking: true });
  });

  it('comes from an archive, and an archive without them or with a bad value imports with the defaults', () => {
    const base = { name: 'Keep' };
    expect(CampaignSettingsSchema.parse({ ...base, optionalRules: { cover: false } }).optionalRules).toEqual({ cover: false });
    expect(CampaignSettingsSchema.parse(base).optionalRules).toBeUndefined();
    // Read key by key, as the table rules are: a rule this version does not know, or a bad value, drops only itself.
    expect(CampaignSettingsSchema.parse({ ...base, optionalRules: { cover: 'x' } }).optionalRules).toEqual({});
    expect(CampaignSettingsSchema.parse({ ...base, optionalRules: { cover: true, flanking: true, facing: true, feats: 'x' } }).optionalRules).toEqual({ cover: true, flanking: true });
    for (const optionalRules of [[true], 'cover', 3, null]) expect(CampaignSettingsSchema.parse({ ...base, optionalRules }).optionalRules).toBeUndefined();
  });
});

it('a hit reduction and a bonus attack may wait for what is worn, held or a state', () => {
  const reduce = { kind: 'weaponHitReduce', amount: 3, damage: ['slashing'] };
  const bonus = { kind: 'bonusAttack', hook: { on: 'attackAction', unlock: { do: 'shove' } } };
  for (const m of [reduce, bonus]) {
    for (const when of [['wearingHeavyArmor'], ['holdingShield'], ['state:rage']]) expect(modifierSchema.safeParse({ ...m, when }).success).toBe(true);
    expect(modifierSchema.safeParse({ ...m, when: ['toHide'] }).success).toBe(false);
  }
  expect(modifierSchema.safeParse({ ...reduce, amount: 0 }).success).toBe(false);
});

describe('an attackIgnore modifier', () => {

  it('takes long range and cover on the weapon attacks a modifier names', () => {
    expect(modifierSchema.safeParse(({ kind: 'attackIgnore', on: 'ranged', ignore: 'longRange' })).success).toBe(true);
    expect(modifierSchema.safeParse(({ kind: 'attackIgnore', on: 'ranged', ignore: 'cover' })).success).toBe(true);
    expect(modifierSchema.safeParse(({ kind: 'attackIgnore', on: 'spell', ignore: 'hostileNear' })).success).toBe(true);
  });

  it('refuses anything else to ignore', () => {
    expect(modifierSchema.safeParse(({ kind: 'attackIgnore', on: 'ranged', ignore: 'totalCover' })).success).toBe(false);
    expect(modifierSchema.safeParse(({ kind: 'attackIgnore', on: 'ranged' })).success).toBe(false);
  });
});

describe('the modifiers a feat brings', () => {
  it.each([
    { kind: 'concentrationHinder' }, { kind: 'shieldSave' }, { kind: 'weaponDiceTwice' }, { kind: 'offhandAnyMelee' },
    { kind: 'mediumArmor', dexCap: 3, quiet: true }, { kind: 'terrain', ignores: 'dashing' }, { kind: 'spellMod', mod: { do: 'doubleRange' } },
    { kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['vsGrappled'] },
    { kind: 'knack', does: 'quickStand' }, { kind: 'resist', damage: ['fire', 'piercing'], level: 'resistance', fromTraps: true }, { kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsTrap'] },
    { kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['vsNotActed'] }, { kind: 'knack', does: 'critSurprised' }, { kind: 'knack', does: 'sneakAlone' },
    { kind: 'knack', does: 'nimble' }, { kind: 'knack', does: 'guardAfterHit' }, { kind: 'knack', does: 'markMoves', when: ['state:test-curse'] },
    { kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['withMarked'] }, { kind: 'aura', feet: 5, reach: 'others', grants: { turns: [{ at: 'turnStart', damage: 3, type: 'poison' }] } },
    { kind: 'teleport', feet: 60, action: 'bonus', after: { modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['byMelee'] }], once: [{ kind: 'attack', melee: true }], turnEnd: true } }, { kind: 'opportunity', rule: { do: 'onMove' } },
  ])('takes $kind', (modifier) => {
    expect(modifierSchema.safeParse(modifier).success).toBe(true);
  });

  it('refuses a knack it does not know, and one that waits for anything but a state', () => {
    expect(modifierSchema.safeParse({ kind: 'knack', does: 'markMoves', when: ['vsMarked'] }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'knack', does: 'juggles' }).success).toBe(false);
  });

  it('refuses a medium armor rule that says nothing', () => {
    expect(modifierSchema.safeParse({ kind: 'mediumArmor' }).success).toBe(false);
  });
});
