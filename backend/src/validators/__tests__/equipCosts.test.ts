// Added for Mistwarden on 2026-12-15 (equipment slots, part C).
import { RULE_DEFAULTS, RulesSchema, UpdateCampaignSchema } from '../campaigns';
import { EconomyEquipSchema, EconomySetSchema } from '../economy';
import { EQUIP_RULE_DEFAULTS } from '../../utils/rules/equipCosts';

describe('the equipment cost rules', () => {
  it('are five flat optional keys that a partial setting may carry', () => {
    expect(RulesSchema.parse({})).toEqual({});
    expect(RulesSchema.parse({ equipCostShield: 'bonus' })).toEqual({ equipCostShield: 'bonus' });
    expect(RulesSchema.parse({ equipCostWeapon: 'none', equipCostShield: 'bonus', equipCostWorn: 'action', freeWeaponChanges: 2, armorInCombat: true }))
      .toEqual({ equipCostWeapon: 'none', equipCostShield: 'bonus', equipCostWorn: 'action', freeWeaponChanges: 2, armorInCombat: true });
    expect(UpdateCampaignSchema.safeParse({ rules: { freeWeaponChanges: 0, armorInCombat: false } }).success).toBe(true);
  });

  it('refuse a value that is no choice', () => {
    for (const bad of [{ equipCostWeapon: 'free' }, { equipCostShield: 1 }, { equipCostWorn: 'minute' }, { freeWeaponChanges: 3 }, { freeWeaponChanges: -1 }, { freeWeaponChanges: 1.5 }, { freeWeaponChanges: '1' }, { armorInCombat: 'yes' }]) {
      expect(RulesSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('have their defaults in RULE_DEFAULTS, the same the reader uses', () => {
    expect(RULE_DEFAULTS).toMatchObject({ equipCostWeapon: 'action', equipCostShield: 'action', equipCostWorn: 'action', freeWeaponChanges: 1, armorInCombat: false });
    expect(RULE_DEFAULTS).toMatchObject(EQUIP_RULE_DEFAULTS);
  });
});

describe('economy.equip', () => {
  it('takes the token, the kind of change and whether to spend, and nothing else', () => {
    expect(EconomyEquipSchema.parse({ tokenId: 't', change: 'weapon' })).toEqual({ tokenId: 't', change: 'weapon' });
    for (const change of ['weapon', 'shield', 'worn', 'armor']) expect(EconomyEquipSchema.safeParse({ tokenId: 't', change, spend: false }).success).toBe(true);
    expect(EconomyEquipSchema.safeParse({ tokenId: 't', change: 'ring' }).success).toBe(false);
    expect(EconomyEquipSchema.safeParse({ tokenId: '', change: 'weapon' }).success).toBe(false);
    expect(EconomyEquipSchema.safeParse({ change: 'weapon' }).success).toBe(false);
    expect(EconomyEquipSchema.safeParse({ tokenId: 't', change: 'weapon', spend: 'no' }).success).toBe(false);
  });

  it('never takes a cost from the client', () => {
    expect(EconomyEquipSchema.safeParse({ tokenId: 't', change: 'weapon', cost: 'none' }).success).toBe(false);
    expect(EconomyEquipSchema.safeParse({ tokenId: 't', change: 'weapon', slot: 'bonus' }).success).toBe(false);
  });
});

describe('economy.set weaponChanges', () => {
  const set = (weaponChanges: unknown) => EconomySetSchema.safeParse({ tokenId: 't', patch: { weaponChanges } }).success;
  it('takes 0 to 20 as a whole number', () => {
    expect([0, 1, 20].map(set)).toEqual([true, true, true]);
    expect([-1, 21, 1.5, '1', null].map(set)).toEqual([false, false, false, false, false]);
  });
});
