// Added for Mistwarden on 2026-12-18 (table rules).
import { levelUpRefusal } from '../levelUpRules';
import { TABLE_RULE_DEFAULTS, tableRulesOf } from '../rules/tableRules';

const sheet = (more: Record<string, unknown> = {}) => ({
  level: 3, classes: [{ name: 'Fighter', level: 3 }], stats: { strength: { score: 15 }, dexterity: { score: 12 }, intelligence: { score: 14 } }, levelUps: [{ className: 'Fighter' }], ...more,
});
const afterLevelUp = (stored: Record<string, unknown>, entry: Record<string, unknown>) => ({ ...stored, level: 4, levelUps: [...(stored.levelUps as unknown[]), entry] });
const hp = (taken: string, className = 'Fighter') => ({ className, choices: { hp: taken } });
const rules = (more: Record<string, unknown>) => tableRulesOf(more);

describe('hit points on a saved level-up', () => {
  const stored = sheet();
  it('allow either way under the SRD rule', () => {
    for (const taken of ['average', 'roll']) expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, stored, afterLevelUp(stored, hp(taken)))).toBeNull();
  });

  it('refuse a roll under the fixed average, and the average under a roll', () => {
    const avg = levelUpRefusal(rules({ levelUpHp: 'average' }), true, stored, afterLevelUp(stored, hp('roll')));
    expect(avg).toMatchObject({ code: 'LEVEL_UP_HP_RULE' });
    expect(levelUpRefusal(rules({ levelUpHp: 'average' }), true, stored, afterLevelUp(stored, hp('average')))).toBeNull();
    for (const rule of ['roll', 'rerollOnes']) {
      expect(levelUpRefusal(rules({ levelUpHp: rule }), true, stored, afterLevelUp(stored, hp('average')))).toMatchObject({ code: 'LEVEL_UP_HP_RULE' });
      expect(levelUpRefusal(rules({ levelUpHp: rule }), true, stored, afterLevelUp(stored, hp('roll')))).toBeNull();
    }
  });

  it('judge only the entries the save adds, and leave an entry with no recorded choice to the sheet', () => {
    const old = sheet({ levelUps: [hp('roll')] });
    expect(levelUpRefusal(rules({ levelUpHp: 'average' }), true, old, afterLevelUp(old, hp('average')))).toBeNull();
    expect(levelUpRefusal(rules({ levelUpHp: 'average' }), true, stored, afterLevelUp(stored, { className: 'Fighter' }))).toBeNull();
  });
});

describe('a new class on a saved level-up', () => {
  const stored = sheet();
  const into = (cls: string) => afterLevelUp(stored, hp('average', cls));

  it('needs 13 in its ability and in the classes held under the SRD rule', () => {
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, stored, into('Wizard'))).toBeNull();
    const weak = sheet({ stats: { strength: { score: 15 }, intelligence: { score: 12 } } });
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, weak, afterLevelUp(weak, hp('average', 'Wizard')))).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
    const frail = sheet({ stats: { strength: { score: 8 }, dexterity: { score: 8 }, intelligence: { score: 16 } } });
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, frail, afterLevelUp(frail, hp('average', 'Wizard')))).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
  });

  it('is let through when the table ignores the minimums, or no class is new', () => {
    const weak = sheet({ stats: { strength: { score: 15 }, intelligence: { score: 12 } } });
    expect(levelUpRefusal(rules({ multiclassMinimums: false }), true, weak, afterLevelUp(weak, hp('average', 'Wizard')))).toBeNull();
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, weak, afterLevelUp(weak, hp('average', 'Fighter')))).toBeNull();
  });

  it('is left to the Multiclassing rule when that is off', () => {
    const weak = sheet({ stats: { strength: { score: 15 }, intelligence: { score: 12 } } });
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, false, weak, afterLevelUp(weak, hp('average', 'Wizard')))).toBeNull();
  });
});
