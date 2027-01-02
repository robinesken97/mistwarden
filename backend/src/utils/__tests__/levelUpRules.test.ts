// Added for Mistwarden on 2026-12-18 (table rules).
import { addedLevelUps, sheetLevel, addsLevelUpOrClass, changesLevels, levelUpRefusal, optionalFeatureRefusal } from '../levelUpRules';
import { TABLE_RULE_DEFAULTS, classMinimums, tableRulesOf } from '../rules/tableRules';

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

describe('a save that changes levels (a stand-in may not send one)', () => {
  const stored = sheet({ levelUps: [{ className: 'Fighter', level: 3 }] });

  it('is a level gained, taken back or swapped for another class', () => {
    for (const next of [
      afterLevelUp(stored, hp('average')),
      sheet({ levelUps: [] }),
      sheet({ levelUps: stored.levelUps, level: 4, classes: [{ name: 'Fighter', level: 4 }] }),
      sheet({ levelUps: stored.levelUps, classes: [{ name: 'Wizard', level: 3 }] }),
      sheet({ levelUps: stored.levelUps, classes: [{ name: 'Fighter', level: 2 }, { name: 'Wizard', level: 1 }] }),
    ]) expect(changesLevels(stored, next)).toBe(true);
  });

  it('is another class text beside the classes', () => {
    expect(changesLevels({ ...stored, class: 'Fighter' }, { ...stored, class: 'Wizard' })).toBe(true);
    expect(changesLevels({ ...stored, class: 'Fighter ' }, { ...stored, class: 'Fighter' })).toBe(false);
  });

  it('is another subclass, one taken or one dropped', () => {
    const of = (subclass?: string) => ({ ...stored, classes: [{ name: 'Fighter', level: 3, ...(subclass !== undefined && { subclass }) }] });
    expect(changesLevels(of('Champion'), of('Thief'))).toBe(true);
    expect(changesLevels(of(), of('Champion'))).toBe(true);
    expect(changesLevels(of('Champion'), of())).toBe(true);
    expect(changesLevels(of('Champion'), of(' Champion'))).toBe(false);
    expect(changesLevels(of(), of(''))).toBe(false);
  });

  it('is a plain level where the sheet has no classes', () => {
    expect(changesLevels({ level: 3 }, { level: 4 })).toBe(true);
    expect(changesLevels({ level: 3 }, { level: 3 })).toBe(false);
  });

  it('is not one of play: hit points, uses, a level-up recorded with the same facts', () => {
    const next = { ...structuredClone(stored), hp: { current: 3 }, classes: [{ name: 'Fighter', level: 3, hitDice: 1 }] };
    expect(changesLevels(stored, next)).toBe(false);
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

  it('is judged on a sheet that kept only its class line, by the classes the save confirms', () => {
    const line = (intelligence: number) => ({ level: 3, class: 'Fighter', stats: { strength: { score: 15 }, intelligence: { score: intelligence } }, levelUps: [] });
    const taking = (stored: Record<string, unknown>, name: string, classLevel: number) => levelUpRefusal(TABLE_RULE_DEFAULTS, true, stored, {
      ...afterLevelUp(stored, { ...hp('average', name), classLevel, level: 4 }),
      classes: name === 'Fighter' ? [{ name: 'Fighter', level: 4 }] : [{ name: 'Fighter', level: 3 }, { name, level: 1 }],
    });
    expect(taking(line(12), 'Wizard', 1)).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
    expect(taking(line(13), 'Wizard', 1)).toBeNull();
    expect(taking(line(8), 'Fighter', 4)).toBeNull();
  });

  it('is not refused on a class line for scores raised between the levels one save brings, or missing on the sheet', () => {
    const line = (stats: Record<string, unknown>) => ({ level: 3, class: 'Fighter', levelUps: [], ...(stats && { stats }) });
    const twoLevels = (stats: Record<string, unknown>, raised: number) => levelUpRefusal(TABLE_RULE_DEFAULTS, true, line(stats), {
      ...line(stats), level: 5, stats: { ...stats, intelligence: { score: raised } }, classes: [{ name: 'Fighter', level: 4 }, { name: 'Wizard', level: 1 }],
      levelUps: [{ ...hp('average', 'Fighter'), classLevel: 4, level: 4 }, { ...hp('average', 'Wizard'), classLevel: 1, level: 5 }],
    });
    const strong = { strength: { score: 15 }, intelligence: { score: 12 } };
    expect(twoLevels(strong, 13)).toBeNull();
    expect(twoLevels(strong, 12)).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
    const one = (stats: Record<string, unknown>, next = stats) => levelUpRefusal(TABLE_RULE_DEFAULTS, true, line(stats), {
      ...line(next), level: 4, classes: [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 1 }], levelUps: [{ ...hp('average', 'Wizard'), classLevel: 1, level: 4 }],
    });
    expect(one({})).toBeNull();
    // One level alone raises no score before it: the stored one counts.
    expect(one(strong, { ...strong, intelligence: { score: 13 } })).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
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

describe('a new class whose library row states its minimums', () => {
  const own = classMinimums([{ name: 'Test Tinker', progression: { multiclass: { minimums: { all: ['intelligence'] } } } }, { name: 'Test Plain', progression: {} }]);
  const fighter = (intelligence: number) => sheet({ stats: { strength: { score: 15 }, intelligence: { score: intelligence } } });
  const taking = (stored: Record<string, unknown>, name: string) => levelUpRefusal(TABLE_RULE_DEFAULTS, true, stored, afterLevelUp(stored, hp('average', name)), own);

  it('needs them: Intelligence 12 is refused, 13 is not, and a row that states none asks nothing', () => {
    expect(taking(fighter(12), 'Test Tinker')).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
    expect(taking(fighter(13), 'Test Tinker')).toBeNull();
    expect(taking(fighter(8), 'Test Plain')).toBeNull();
  });

  it('needs them of a class held, and with no level-up entry', () => {
    const tinker = { ...fighter(12), classes: [{ name: 'Test Tinker', level: 3 }] };
    expect(taking(tinker, 'Fighter')).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
    const added = { ...fighter(12), classes: [{ name: 'Fighter', level: 3 }, { name: 'test tinker', level: 1 }] };
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, fighter(12), added, own)).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, fighter(12), added)).toBeNull();
  });
});

describe('a class\'s optional features while the rule for them is off', () => {
  const rows = [{ name: 'Fighter', progression: { levels: [{ features: ['Test Trick'] }], optionalFeatures: [{ name: 'Test Extra', level: 4 }, { name: 'Test Trick', level: 4 }] } }];
  const stored = sheet();
  const taking = (entry: Record<string, unknown>) => optionalFeatureRefusal(stored, afterLevelUp(stored, { className: 'Fighter', changes: [], ...entry }), rows);
  const added = (feature: Record<string, unknown>) => ({ changes: [{ path: 'featuresAndTraits', added: [feature] }] });
  const ofClass = { kind: 'class', owner: 'Fighter' };

  it('refuses a level-up that takes one: by its choices, a feature taken out, or the name the class row lists', () => {
    for (const entry of [
      { choices: { optionalFeatures: ['Test Extra'] } },
      { changes: [{ path: 'featuresAndTraits', removed: [{ index: 0, item: { name: 'Test Trick' } }] }] },
      added({ name: 'Anything', replaces: 'Test Trick', origin: ofClass }),
      added({ name: 'Test Extra', origin: ofClass }),
    ]) expect(taking(entry)).toMatchObject({ code: 'OPTIONAL_FEATURES_OFF' });
  });

  it('lets through the class\'s own feature, a feat of the same name, and what the sheet had before', () => {
    expect(taking(added({ name: 'Test Trick', origin: ofClass }))).toBeNull();
    expect(taking(added({ name: 'Test Extra', origin: { kind: 'feat', owner: 'Test Extra' } }))).toBeNull();
    expect(taking({ choices: { hp: 'average' } })).toBeNull();
    const held = sheet({ levelUps: [{ className: 'Fighter', choices: { optionalFeatures: ['Test Extra'] } }] });
    expect(optionalFeatureRefusal(held, afterLevelUp(held, { className: 'Fighter' }), rows)).toBeNull();
  });
});

describe('a new class added with no level-up entry', () => {
  const stored = sheet({ stats: { strength: { score: 15 }, intelligence: { score: 12 } } });
  const withClass = (name: string, extra: Record<string, unknown> = {}) => ({ ...stored, classes: [...(stored.classes as unknown[]), { name, level: 1 }], ...extra });

  it('is refused for a score under 13, with no levelUps entry or an entry without a recorded choice', () => {
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, stored, withClass('Wizard'))).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, stored, withClass('Wizard', { levelUps: [...(stored.levelUps as unknown[]), { className: 'Wizard' }] }))).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
  });

  it('is let through with the scores met, an ignoring table, Multiclassing off, or a name the SRD does not list', () => {
    const strong = sheet({ stats: { strength: { score: 15 }, intelligence: { score: 14 } } });
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, strong, { ...strong, classes: [...(strong.classes as unknown[]), { name: 'Wizard', level: 1 }] })).toBeNull();
    expect(levelUpRefusal(rules({ multiclassMinimums: false }), true, stored, withClass('Wizard'))).toBeNull();
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, false, stored, withClass('Wizard'))).toBeNull();
    // A rename (Fighter to a homebrew name) is no new SRD class.
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, stored, { ...stored, classes: [{ name: 'Fighter (Champion)', level: 3 }] })).toBeNull();
  });

  it('is a save that needs a look, where an ordinary one is not', () => {
    expect(addsLevelUpOrClass(stored, withClass('Wizard'))).toBe(true);
    expect(addsLevelUpOrClass(stored, afterLevelUp(stored, hp('average')))).toBe(true);
    expect(addsLevelUpOrClass(stored, { ...stored, hp: { current: 1 } })).toBe(false);
  });
});

describe('the level-up entries a save adds', () => {
  const entry = (n: number) => ({ at: `t${n}`, className: 'Bard', classLevel: n, level: n });
  const full = Array.from({ length: 20 }, (_, i) => entry(i + 1));
  const sheet = (levelUps: unknown[]) => ({ levelUps });

  it('finds the new one where the full list of 20 does not grow', () => {
    expect(addedLevelUps(sheet(full), sheet([...full.slice(1), entry(21)]))).toEqual([entry(21)]);
  });

  it('adds none for the same list or an undo', () => {
    expect(addedLevelUps(sheet(full), sheet(full))).toEqual([]);
    expect(addedLevelUps(sheet(full), sheet(full.slice(0, -1)))).toEqual([]);
    expect(addedLevelUps(null, sheet([entry(1)]))).toEqual([entry(1)]);
  });
});

describe('a class changed for another', () => {
  const entry = (className: string, classLevel: number, level: number) => ({ at: `2027-01-0${level}`, className, classLevel, level, choices: { hp: 'average' } });
  const fighter = sheet({ stats: { strength: { score: 15 }, intelligence: { score: 8 }, wisdom: { score: 14 } }, levelUps: [entry('Fighter', 2, 2), entry('Fighter', 3, 3)] });
  const wizard = { ...fighter, classes: [{ name: 'Wizard', level: 3 }], levelUps: [entry('Wizard', 2, 2), entry('Wizard', 3, 3)] };

  it('is no level-up: its levels on record are the same ones under another name', () => {
    expect(addedLevelUps(fighter, wizard)).toEqual([]);
    expect(sheetLevel(wizard)).toBe(sheetLevel(fighter));
  });

  it('asks for no minimums alone, and for them beside another class', () => {
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, fighter, wizard)).toBeNull();
    const two = (first: string) => ({ ...fighter, classes: [{ name: first, level: 2 }, { name: 'Cleric', level: 1 }] });
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, two('Fighter'), two('Wizard'))).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
    // Both changed, or a class more beside the changed one: each is judged beside the other.
    expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, fighter, two('Wizard'))).toMatchObject({ code: 'MULTICLASS_MINIMUMS' });
  });

  it('with a level more is a level-up all the same', () => {
    expect(addedLevelUps(fighter, { ...wizard, level: 4, levelUps: [...wizard.levelUps, entry('Wizard', 4, 4)] })).toHaveLength(1);
    expect(sheetLevel({ ...wizard, classes: [{ name: 'Wizard', level: 4 }] })).toBe(4);
  });
});
