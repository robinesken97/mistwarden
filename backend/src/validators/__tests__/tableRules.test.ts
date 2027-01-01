// Added for Mistwarden on 2026-12-18 (table rules).
import { RULE_DEFAULTS, RulesSchema, UpdateCampaignSchema } from '../campaigns';
import { TABLE_RULE_DEFAULTS } from '../../utils/rules/tableRules';

describe('the table rules in Campaign.rules', () => {
  it('are flat optional keys that a partial setting may carry', () => {
    expect(RulesSchema.parse({})).toEqual({});
    const all = { restVariant: 'gritty', longRestHealing: 'slow', levelUpHp: 'rerollOnes', freeFeatAtLevel1: true, multiclassMinimums: false, encumbrance: 'variant', unseenKillFeatures: false, waterCombat: false, instantDeath: true, materialComponents: 'all', coinWeight: true, wallsStopAreas: false, wallsStopPlayers: false };
    expect(RulesSchema.parse(all)).toEqual(all);
    expect(RulesSchema.parse({ restVariant: 'epic' })).toEqual({ restVariant: 'epic' });
    expect(UpdateCampaignSchema.safeParse({ rules: all, trackEncumbrance: true }).success).toBe(true);
  });

  it('take every choice of each rule', () => {
    for (const restVariant of ['normal', 'gritty', 'epic']) expect(RulesSchema.safeParse({ restVariant }).success).toBe(true);
    for (const longRestHealing of ['full', 'slow', 'none']) expect(RulesSchema.safeParse({ longRestHealing }).success).toBe(true);
    for (const levelUpHp of ['choose', 'average', 'roll', 'rerollOnes']) expect(RulesSchema.safeParse({ levelUpHp }).success).toBe(true);
    for (const encumbrance of ['simple', 'variant']) expect(RulesSchema.safeParse({ encumbrance }).success).toBe(true);
    for (const materialComponents of ['off', 'costly', 'all']) expect(RulesSchema.safeParse({ materialComponents }).success).toBe(true);
    for (const areaHit of ['touch', 'centre']) expect(RulesSchema.safeParse({ areaHit }).success).toBe(true);
    for (const lineHit of ['centre', 'third', 'quarter', 'touch']) expect(RulesSchema.safeParse({ lineHit }).success).toBe(true);
  });

  it('refuse a value that is no choice', () => {
    for (const bad of [{ restVariant: 'long' }, { longRestHealing: 'half' }, { levelUpHp: 'max' }, { freeFeatAtLevel1: 'yes' }, { multiclassMinimums: 1 }, { unseenKillFeatures: 'off' }, { waterCombat: 'on' }, { instantDeath: 'on' }, { materialComponents: true }, { coinWeight: 50 }, { encumbrance: 'off' }, { encumbrance: true }, { areaHit: 'corner' }, { areaHit: true }, { lineHit: 'half' }, { wallsStopAreas: 'on' }, { wallsStopPlayers: 1 }]) {
      expect(RulesSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('have their SRD defaults in RULE_DEFAULTS, the same the reader uses', () => {
    expect(RULE_DEFAULTS).toMatchObject(TABLE_RULE_DEFAULTS);
  });
});
