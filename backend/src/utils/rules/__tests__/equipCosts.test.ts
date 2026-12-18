// Added for Mistwarden on 2026-12-15 (equipment slots, part C).
import fs from 'fs';
import path from 'path';
import { ARMOR_WARNING, EQUIP_RULE_DEFAULTS, EQUIP_RULE_KEYS, equipCost, equipRulesOf, type EquipRules } from '../equipCosts';

const root = path.resolve(__dirname, '../../../../..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const rules = (more: Partial<EquipRules> = {}): EquipRules => ({ ...EQUIP_RULE_DEFAULTS, ...more });

describe('the equipment cost settings, read', () => {
  it('default to an action for a weapon, shield or worn item, one free weapon change, and no armor in a fight', () => {
    expect(equipRulesOf(undefined)).toEqual({ equipCostWeapon: 'action', equipCostShield: 'action', equipCostWorn: 'action', freeWeaponChanges: 1, armorInCombat: false });
    expect(equipRulesOf({})).toEqual(EQUIP_RULE_DEFAULTS);
    expect(equipRulesOf(null)).toEqual(EQUIP_RULE_DEFAULTS);
    expect(equipRulesOf([1, 2])).toEqual(EQUIP_RULE_DEFAULTS);
  });

  it('take a partial setting over the defaults and ignore every other rule', () => {
    expect(equipRulesOf({ equipCostShield: 'bonus', freeWeaponChanges: 2, exhaustion: '2024-stacking' }))
      .toEqual({ ...EQUIP_RULE_DEFAULTS, equipCostShield: 'bonus', freeWeaponChanges: 2 });
    expect(equipRulesOf({ armorInCombat: true }).armorInCombat).toBe(true);
    expect(equipRulesOf({ freeWeaponChanges: 0 }).freeWeaponChanges).toBe(0);
  });

  it('count a stored value that is no choice as left out', () => {
    expect(equipRulesOf({ equipCostWeapon: 'free', equipCostShield: 3, equipCostWorn: null, freeWeaponChanges: 3, armorInCombat: 'yes' })).toEqual(EQUIP_RULE_DEFAULTS);
    expect(equipRulesOf({ freeWeaponChanges: 1.5 }).freeWeaponChanges).toBe(1);
  });

  it('name exactly the five keys', () => {
    expect([...EQUIP_RULE_KEYS].sort()).toEqual(['armorInCombat', 'equipCostShield', 'equipCostWorn', 'equipCostWeapon', 'freeWeaponChanges'].sort());
    expect(Object.keys(EQUIP_RULE_DEFAULTS).sort()).toEqual([...EQUIP_RULE_KEYS].sort());
  });
});

describe('what a change costs', () => {
  it('is free for the first weapon change, then an action', () => {
    expect(equipCost(rules(), 'weapon', 0)).toEqual({ cost: 'free' });
    expect(equipCost(rules(), 'weapon', 1)).toEqual({ cost: 'action' });
    expect(equipCost(rules(), 'weapon', 5)).toEqual({ cost: 'action' });
  });

  it('has no free change at 0 and two at 2', () => {
    expect(equipCost(rules({ freeWeaponChanges: 0 }), 'weapon', 0)).toEqual({ cost: 'action' });
    const two = rules({ freeWeaponChanges: 2 });
    expect([0, 1, 2].map((n) => equipCost(two, 'weapon', n).cost)).toEqual(['free', 'free', 'action']);
  });

  it('follows the setting for each kind: none, bonus action, action', () => {
    for (const cost of ['none', 'bonus', 'action'] as const) {
      expect(equipCost(rules({ equipCostShield: cost }), 'shield', 3)).toEqual({ cost });
      expect(equipCost(rules({ equipCostWorn: cost }), 'worn', 3)).toEqual({ cost });
      expect(equipCost(rules({ equipCostWeapon: cost, freeWeaponChanges: 0 }), 'weapon', 0)).toEqual({ cost });
    }
  });

  it('never counts a shield or a worn item as a free weapon change', () => {
    expect(equipCost(rules({ freeWeaponChanges: 2 }), 'shield', 0)).toEqual({ cost: 'action' });
    expect(equipCost(rules({ freeWeaponChanges: 2 }), 'worn', 0)).toEqual({ cost: 'action' });
  });

  it('costs nothing for a weapon when the setting says none, even with free changes left, so nothing is counted', () => {
    expect(equipCost(rules({ equipCostWeapon: 'none' }), 'weapon', 0)).toEqual({ cost: 'none' });
  });

  it('is an action for armor where armor may change in a fight, else nothing but a warning', () => {
    expect(equipCost(rules({ armorInCombat: true }), 'armor', 0)).toEqual({ cost: 'action' });
    expect(equipCost(rules(), 'armor', 0)).toEqual({ cost: 'none', warning: ARMOR_WARNING });
    expect(ARMOR_WARNING).toMatch(/minutes/);
  });

  it('reads a negative or fractional count as none so far', () => {
    expect(equipCost(rules(), 'weapon', -3).cost).toBe('free');
    expect(equipCost(rules(), 'weapon', 0.5).cost).toBe('free');
  });
});

describe('the file in the browser and on the server', () => {
  it('is the same file', () => {
    expect(read('frontend/src/utils/rules/equipCosts.ts')).toBe(read('backend/src/utils/rules/equipCosts.ts'));
  });
});
