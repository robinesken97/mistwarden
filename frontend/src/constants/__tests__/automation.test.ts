import { describe, it, expect } from 'vitest';
import { AUTOMATION_DEFAULTS, AUTOMATION_GROUPS, AUTOMATION_LIVE, AUTOMATION_PRESETS, deriveAutomationPreset, withAutomationDefaults } from '../automation';

describe('the automation presets', () => {
  it('set every setting, and each derives back to itself', () => {
    for (const [name, values] of Object.entries(AUTOMATION_PRESETS)) {
      expect(Object.keys(values).sort()).toEqual(Object.keys(AUTOMATION_DEFAULTS).sort());
      expect(deriveAutomationPreset(values)).toBe(name);
    }
  });

  it('are Digital all auto with dice in the app, Table all by hand with dice at the table, Hybrid in between', () => {
    expect(Object.entries(AUTOMATION_PRESETS.digital).every(([k, v]) => v === (k === 'dice' ? 'app' : 'auto'))).toBe(true);
    expect(Object.entries(AUTOMATION_PRESETS.table).every(([k, v]) => v === (k === 'dice' ? 'table' : 'manual'))).toBe(true);
    expect(AUTOMATION_PRESETS.hybrid).toMatchObject({
      dice: 'table', slotsOnCast: 'auto', ammoCharges: 'auto', effectClock: 'auto', conditionsOnRolls: 'auto', deathSaves: 'auto',
      attackDamage: 'suggest', damageDefenses: 'suggest', opportunityAttacks: 'suggest', reactions: 'suggest', concentration: 'suggest', effects: 'suggest',
    });
  });

  it('read Custom after any single change', () => {
    for (const values of Object.values(AUTOMATION_PRESETS)) {
      for (const key of Object.keys(values) as Array<keyof typeof values>) {
        const other = key === 'dice' ? (values.dice === 'app' ? 'table' : 'app') : (values[key] === 'auto' ? 'manual' : 'auto');
        expect(deriveAutomationPreset({ ...values, [key]: other })).toBe('custom');
      }
    }
  });
});

describe('the automation defaults', () => {
  it('keep what the six original rules did before the presets', () => {
    expect(withAutomationDefaults({})).toMatchObject({
      attackDamage: 'suggest', conditionsOnRolls: 'auto', concentration: 'suggest', deathSaves: 'auto', slotsOnCast: 'auto', ammoCharges: 'manual',
    });
    expect(withAutomationDefaults(undefined)).toEqual(AUTOMATION_DEFAULTS);
    expect(withAutomationDefaults({ deathSaves: 'manual' }).deathSaves).toBe('manual');
  });

  it('read Custom, so a campaign that never chose keeps its behaviour and shows no preset', () => {
    expect(deriveAutomationPreset(withAutomationDefaults({}))).toBe('custom');
  });

  it('list every rule on a tile once, and only existing rules as live', () => {
    const keys = AUTOMATION_GROUPS.flatMap((g) => g.rules.map((r) => r.key));
    expect([...keys].sort()).toEqual(Object.keys(AUTOMATION_DEFAULTS).sort());
    for (const live of AUTOMATION_LIVE) expect(keys).toContain(live);
    // The effect store reads effects; nothing reads dice or reactions yet.
    expect([...AUTOMATION_LIVE].sort()).toEqual(['concentration', 'conditionsOnRolls', 'deathSaves', 'effects', 'slotsOnCast']);
    expect([AUTOMATION_PRESETS.digital.effects, AUTOMATION_PRESETS.hybrid.effects, AUTOMATION_PRESETS.table.effects]).toEqual(['auto', 'suggest', 'manual']);
  });
});
