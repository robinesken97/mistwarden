// Added for Mistwarden on 2026-12-15 (equipment slots, part C).
import { describe, expect, it } from 'vitest';
import { RULESET_PRESETS, derivePreset, withDefaults } from '../ruleset';
import { EQUIP_RULE_KEYS } from '@/utils/rules/equipCosts';
import { TABLE_RULE_KEYS } from '@/utils/rules/tableRules';

describe('the house equipment settings next to the presets', () => {
  it('are no part of an edition: a changed cost leaves 2014 and 2024 as they are', () => {
    expect(derivePreset('2014', { equipCostWeapon: 'bonus' })).toBe('2014');
    expect(derivePreset('2014', { freeWeaponChanges: 2, armorInCombat: true, equipCostShield: 'none', equipCostWorn: 'bonus' })).toBe('2014');
    expect(derivePreset('2024', { ...RULESET_PRESETS['2024'].rules, equipCostWeapon: 'none', freeWeaponChanges: 0 })).toBe('2024');
  });

  it('still make Custom of a changed edition rule', () => {
    expect(derivePreset('2014', { equipCostWeapon: 'bonus', oneSlotPerTurn: true })).toBe('custom');
    expect(derivePreset('2024', { equipCostWeapon: 'bonus' })).toBe('custom');
  });

  it('are not in what picking a preset saves, so a pick keeps them (the server merges the rules one level deep)', () => {
    for (const edition of ['2014', '2024'] as const) {
      const saved = JSON.parse(JSON.stringify(RULESET_PRESETS[edition])) as { rules: Record<string, unknown> };
      for (const key of EQUIP_RULE_KEYS) expect(saved.rules).not.toHaveProperty(key);
    }
  });

  it('survive the rows of the Rules tab, which save every value they show', () => {
    const shown = withDefaults({ equipCostWorn: 'bonus', armorInCombat: true });
    expect(shown).toMatchObject({ equipCostWorn: 'bonus', armorInCombat: true, exhaustion: '2014-levels' });
    expect(derivePreset('2014', shown)).toBe('2014');
  });
});

describe('the table rules next to the presets', () => {
  it('are no part of an edition, and a pick leaves them as they are', () => {
    expect(derivePreset('2014', { restVariant: 'gritty', longRestHealing: 'none', levelUpHp: 'roll', freeFeatAtLevel1: true, multiclassMinimums: false, encumbrance: 'variant' })).toBe('2014');
    for (const edition of ['2014', '2024'] as const) {
      const saved = JSON.parse(JSON.stringify(RULESET_PRESETS[edition])) as { rules: Record<string, unknown> };
      for (const key of TABLE_RULE_KEYS) expect(saved.rules).not.toHaveProperty(key);
    }
  });
});
