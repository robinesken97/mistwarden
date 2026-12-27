import { describe, it, expect } from 'vitest';
import { AUTOMATION_DEFAULTS, AUTOMATION_GROUPS, AUTOMATION_PRESETS, deriveAutomationPreset, withAutomationDefaults } from '../automation';

describe('the automation presets', () => {
  it('set every setting, and each derives back to itself', () => {
    for (const [name, values] of Object.entries(AUTOMATION_PRESETS)) {
      expect(Object.keys(values).sort()).toEqual(Object.keys(AUTOMATION_DEFAULTS).filter((k) => !['reactionTimeout', 'playerResults'].includes(k)).sort());
      expect(deriveAutomationPreset(values)).toBe(name);
    }
  });

  it('are Digital all auto with dice in the app, Table all by hand with dice at the table, Hybrid in between', () => {
    expect(Object.entries(AUTOMATION_PRESETS.digital).every(([k, v]) => v === (k === 'dice' ? 'app' : 'auto'))).toBe(true);
    expect(Object.entries(AUTOMATION_PRESETS.table).every(([k, v]) => v === (k === 'dice' ? 'table' : 'manual'))).toBe(true);
    expect(AUTOMATION_PRESETS.hybrid).toMatchObject({
      dice: 'table', slotsOnCast: 'auto', ammoCharges: 'auto', effectClock: 'auto', conditionsOnRolls: 'auto', deathSaves: 'auto',
      attackDamage: 'suggest', damageDefenses: 'suggest', opportunityAttacks: 'suggest', reactions: 'suggest', concentration: 'suggest', effects: 'suggest', equipSlots: 'suggest', movement: 'auto',
    });
  });

  it('set Standard actions and Opportunity attacks to Auto, Suggest and By hand, and leave the time to react and the player results alone', () => {
    expect([AUTOMATION_PRESETS.digital, AUTOMATION_PRESETS.hybrid, AUTOMATION_PRESETS.table].map((p) => [p.standardActions, p.opportunityAttacks]))
      .toEqual([['auto', 'auto'], ['suggest', 'suggest'], ['manual', 'manual']]);
    const values = withAutomationDefaults({ reactionTimeout: '30s', playerResults: 'apply' });
    for (const preset of Object.values(AUTOMATION_PRESETS)) {
      // What picking a preset saves (AutomationPresetControl): both are kept, and the preset still reads as itself.
      const picked = { ...values, ...preset };
      expect([picked.reactionTimeout, picked.playerResults]).toEqual(['30s', 'apply']);
      expect(deriveAutomationPreset(picked)).not.toBe('custom');
    }
    expect([AUTOMATION_DEFAULTS.reactionTimeout, AUTOMATION_DEFAULTS.playerResults]).toEqual(['none', 'wait']);
  });

  it('are kept by a campaign stored before the Movement rule, and by one that stored it as Suggest', () => {
    for (const [name, values] of Object.entries(AUTOMATION_PRESETS)) {
      const { movement: _movement, ...before } = values;
      expect(deriveAutomationPreset(withAutomationDefaults(before))).toBe(name);
    }
    expect(deriveAutomationPreset(withAutomationDefaults({ ...AUTOMATION_PRESETS.hybrid, movement: 'suggest' }))).toBe('hybrid');
    expect(withAutomationDefaults({ deathSaves: 'manual', effects: 'suggest' }).movement).toBe('auto');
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
  it('keep what the six original rules did before the presets, charges spent on Use as they always were', () => {
    expect(withAutomationDefaults({})).toMatchObject({
      attackDamage: 'suggest', conditionsOnRolls: 'auto', concentration: 'suggest', deathSaves: 'auto', slotsOnCast: 'auto', ammoCharges: 'auto',
    });
    expect(withAutomationDefaults(undefined)).toEqual(AUTOMATION_DEFAULTS);
    expect(withAutomationDefaults({ deathSaves: 'manual' }).deathSaves).toBe('manual');
  });

  it('read Custom, so a campaign that never chose keeps its behaviour and shows no preset', () => {
    expect(deriveAutomationPreset(withAutomationDefaults({}))).toBe('custom');
  });

  it('list every rule on a tile once', () => {
    const keys = AUTOMATION_GROUPS.flatMap((g) => g.rules.map((r) => r.key));
    // The time to react and the player results are rows of their own, not rules with modes.
    expect([...keys].sort()).toEqual(Object.keys(AUTOMATION_DEFAULTS).filter((k) => !['reactionTimeout', 'playerResults'].includes(k)).sort());
    expect([AUTOMATION_PRESETS.digital.effects, AUTOMATION_PRESETS.hybrid.effects, AUTOMATION_PRESETS.table.effects]).toEqual(['auto', 'suggest', 'manual']);
  });
});
