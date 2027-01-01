// Added for Mistwarden on 2026-12-15 (equipment slots, part C).
import { describe, expect, it } from 'vitest';
import { RULESET_PRESETS } from '../ruleset';
import { EQUIP_RULE_KEYS } from '@/utils/rules/equipCosts';
import { TABLE_RULE_KEYS } from '@/utils/rules/tableRules';

describe('the house equipment settings next to the presets', () => {
  it('are not in what picking a preset saves, so a pick keeps them (the server merges the rules one level deep)', () => {
    for (const edition of ['2014', '2024'] as const) {
      const saved = JSON.parse(JSON.stringify(RULESET_PRESETS[edition])) as { rules: Record<string, unknown> };
      for (const key of EQUIP_RULE_KEYS) expect(saved.rules).not.toHaveProperty(key);
    }
  });
});

describe('the table rules next to the presets', () => {
  it('are no part of an edition, and a pick leaves them as they are', () => {
    for (const edition of ['2014', '2024'] as const) {
      const saved = JSON.parse(JSON.stringify(RULESET_PRESETS[edition])) as { rules: Record<string, unknown> };
      for (const key of TABLE_RULE_KEYS) expect(saved.rules).not.toHaveProperty(key);
    }
  });
});
