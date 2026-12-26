import { ClassProgressionSchema, SubclassProgressionSchema } from '../classes';
import { featureMappingSchema } from '../featureMappings';

describe('a subclass that casts', () => {
  const levels = Array.from({ length: 20 }, (_, i) => (i < 2 ? {} : { cantripsKnown: 2, spellsKnown: i + 1 }));
  it('keeps its caster kind, ability and counts', () => {
    const progression = { features: [], spellcasting: { casterKind: 'third', spellcastingAbility: 'intelligence', levels } };
    expect(SubclassProgressionSchema.parse(progression)).toEqual(progression);
  });
  it('is optional, and refuses a table that is not 20 levels or a kind that does not exist', () => {
    expect(SubclassProgressionSchema.parse({ features: [] })).toEqual({ features: [] });
    expect(SubclassProgressionSchema.safeParse({ features: [], spellcasting: { casterKind: 'third', levels: levels.slice(1) } }).success).toBe(false);
    expect(SubclassProgressionSchema.safeParse({ features: [], spellcasting: { casterKind: 'quarter' } }).success).toBe(false);
  });
});

describe('a class that casts by its own row', () => {
  const base = { hitDie: 8, savingThrows: [], casterKind: 'half-up', spellcastingAbility: 'intelligence', subclassLevel: 3, levels: Array.from({ length: 20 }, () => ({ features: [] })) };
  const ok = (more: object) => ClassProgressionSchema.safeParse({ ...base, ...more }).success;

  it('keeps the kind, the prepared count and what multiclassing asks and gives', () => {
    const progression = {
      ...base,
      preparedSpells: { level: 'half', ability: 'wisdom' },
      multiclass: { minimums: { all: ['intelligence'], any: ['strength', 'dexterity'], score: 14 }, proficiencies: [{ what: 'armor', give: ['Light armor'] }, { what: 'skill', pick: { count: 1, fromClassList: true } }] },
    };
    expect(ClassProgressionSchema.parse(progression)).toEqual(progression);
    expect(ClassProgressionSchema.parse(base)).toEqual(base);
    expect(SubclassProgressionSchema.safeParse({ spellcasting: { casterKind: 'half-up' } }).success).toBe(true);
  });

  it('refuses a count with no ability to go by, and values out of bounds', () => {
    expect(ok({ preparedSpells: { level: 'full' } })).toBe(true);
    expect(ok({ preparedSpells: { level: 'full' }, spellcastingAbility: undefined })).toBe(false);
    expect(ok({ preparedSpells: { level: 'third' } })).toBe(false);
    expect(ok({ multiclass: { minimums: {}, proficiencies: [] } })).toBe(true);
    expect(ok({ multiclass: { minimums: { score: 15 } } })).toBe(false);
    expect(ok({ multiclass: { minimums: { all: [] } } })).toBe(false);
    expect(ok({ multiclass: { minimums: { all: ['wisdom', 'wisdom'] } } })).toBe(false);
    expect(ok({ multiclass: { minimums: { all: ['luck'] } } })).toBe(false);
    expect(ok({ multiclass: { minimums: { all: ['wisdom'], score: 31 } } })).toBe(false);
    expect(ok({ multiclass: { proficiencies: Array.from({ length: 7 }, () => ({ what: 'tool', give: ['x'] })) } })).toBe(false);
    expect(ok({ multiclass: { minimum: {} } })).toBe(false);
  });
});

describe('optional features and spells that join a list', () => {
  const base = { hitDie: 8, savingThrows: [], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, (_, i) => ({ features: i === 1 ? ['Test Trick (2)', 'Ability Score Improvement'] : [] })) };
  const errors = (optionalFeatures: unknown) => ClassProgressionSchema.safeParse({ ...base, optionalFeatures }).error?.issues.map((i) => i.path.join('.')) ?? [];

  it('keeps a feature added and one that replaces a feature the class has by then', () => {
    const progression = { ...base, optionalFeatures: [{ name: 'Test Extra', level: 1 }, { name: 'Test Swap', level: 2, replaces: 'Test Trick' }, { name: 'Test Extra', level: 5 }] };
    expect(ClassProgressionSchema.parse(progression)).toEqual(progression);
  });

  it('refuses one that could never be offered, one listed twice at a level, and too many', () => {
    expect(errors([{ name: 'Test Swap', level: 1, replaces: 'Test Trick' }])).toEqual(['optionalFeatures.0.replaces']);
    expect(errors([{ name: 'Test Swap', level: 4, replaces: 'Ability Score Improvement' }])).toEqual(['optionalFeatures.0.replaces']);
    expect(errors([{ name: 'Test Extra', level: 1 }, { name: 'test extra', level: 1 }])).toEqual(['optionalFeatures.1.name']);
    expect(errors([{ name: 'Test Extra', level: 21 }])).toEqual(['optionalFeatures.0.level']);
    expect(errors(Array.from({ length: 61 }, (_, i) => ({ name: `Test ${i}`, level: 1 })))).toEqual(['optionalFeatures']);
  });

  it('takes 1 to 60 spells on a subclass feature and on a mapping', () => {
    const named = (n: number) => Array.from({ length: n }, (_, i) => `Test Spell ${i}`);
    for (const [n, ok] of [[0, false], [1, true], [60, true], [61, false]] as const) {
      expect(SubclassProgressionSchema.safeParse({ features: [{ level: 1, name: 'Test Spells', listSpells: named(n) }] }).success).toBe(ok);
      expect(featureMappingSchema.safeParse({ listSpells: named(n) }).success).toBe(ok);
    }
  });

  it('takes groups by class level, 60 spells in all', () => {
    const group = (level: number, n: number) => ({ level, spells: Array.from({ length: n }, (_, i) => `Test Spell ${level}-${i}`) });
    const ok = (listSpells: unknown) => featureMappingSchema.safeParse({ listSpells }).success;
    expect(featureMappingSchema.parse({ listSpells: ['Light', group(3, 2)] })).toEqual({ listSpells: ['Light', group(3, 2)] });
    expect([ok([group(3, 30), group(5, 30)]), ok([group(3, 30), group(5, 31)]), ok([group(3, 0)]), ok([group(21, 1)]), ok([{ ...group(1, 1), extra: 1 }])]).toEqual([true, false, false, false, false]);
  });
});

describe('a mapping that lets a character learn spells', () => {
  it('takes picks and cantrips, and refuses a pick of none', () => {
    const learn = { pick: { count: 1, level: 0, list: 'druid' }, cantrips: ['Guidance'] };
    expect(featureMappingSchema.parse({ learn })).toEqual({ learn });
    expect(featureMappingSchema.safeParse({ learn: { pick: { count: 0, level: 0 } } }).success).toBe(false);
    expect(featureMappingSchema.safeParse({ learn: { cantrips: [] } }).success).toBe(false);
  });

  it('takes the ability the spells are cast with and classes to choose the list from', () => {
    const learn = { pick: { count: 2, level: 0, lists: ['cleric', 'wizard'] }, ability: 'wis' };
    expect(featureMappingSchema.parse({ learn })).toEqual({ learn });
    expect(featureMappingSchema.safeParse({ learn: { ...learn, ability: 'luck' } }).success).toBe(false);
    expect(featureMappingSchema.safeParse({ learn: { pick: { count: 1, level: 0, lists: [] } } }).success).toBe(false);
  });
});

describe('a mapping that keeps spells always prepared', () => {
  it('takes groups by class level, and refuses an empty group, a level out of range or another key', () => {
    const alwaysSpells = [{ level: 1, spells: ['Bless', 'Cure Wounds'] }, { level: 3, spells: ['Spiritual Weapon'] }];
    expect(featureMappingSchema.parse({ alwaysSpells })).toEqual({ alwaysSpells });
    expect(featureMappingSchema.safeParse({ alwaysSpells: [{ level: 1, spells: [] }] }).success).toBe(false);
    expect(featureMappingSchema.safeParse({ alwaysSpells: [{ level: 21, spells: ['Bless'] }] }).success).toBe(false);
    expect(featureMappingSchema.safeParse({ alwaysSpells: [{ level: 1, spells: ['Bless'], prepared: true }] }).success).toBe(false);
    expect(featureMappingSchema.safeParse({ alwaysSpells: [] }).success).toBe(false);
  });
});

describe('a mapping that gives proficiencies', () => {
  it('takes fixed grants and picks, and refuses one that does neither or both', () => {
    const grants = [{ what: 'weapon', give: ['Battleaxe'] }, { what: 'skill', level: 'expertise', pick: { count: 2 } }, { what: 'tool', pick: { count: 1, from: ["Smith's tools"] } }];
    expect(featureMappingSchema.parse({ grants })).toEqual({ grants });
    expect(featureMappingSchema.safeParse({ grants: [{ what: 'skill' }] }).success).toBe(false);
    expect(featureMappingSchema.safeParse({ grants: [{ what: 'skill', give: ['Stealth'], pick: { count: 1 } }] }).success).toBe(false);
    expect(featureMappingSchema.safeParse({ grants: [{ what: 'spell', give: ['x'] }] }).success).toBe(false);
  });
});

describe('a healing that works once per creature', () => {
  it('is of one creature, never shared out among several', () => {
    const ok = (more: object) => featureMappingSchema.safeParse({ effects: [{ name: 'Test Balm', source: { kind: 'feature', name: 'Test Balm' }, modifiers: [{ kind: 'heal', points: 'pool', action: 'action', ...more }] }] }).success;
    expect([ok({ to: 'one', oncePerTarget: 'long' }), ok({ to: 'several' }), ok({ to: 'several', oncePerTarget: 'long' })]).toEqual([true, true, false]);
  });
});
