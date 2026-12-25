// Added for Mistwarden on 2026-12-25.
/**
 * A class of the library that casts by its own row: the caster kind `half-up`, a prepared count, multiclass minimums and
 * proficiencies, through the level-up and the builder onto the sheet. The classes are invented for the test.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { applyLevelUp, levelUp, mayTakeClass, prepareLevelUpWithOffers, undoLastLevelUp, type ClassProgression, type LevelUpChoices, type LibraryClass } from '../levelUp';
import { buildCharacter, emptyBuilderState } from '../characterBuilder';
import { readProficiencyGroups } from '../proficiencies';
import { classCastingOf, fifthEditionPreparedMax, fifthEditionSpellSaveDC, sheetClassLevels, spellIsToPrepare } from '../rules/fifthEdition';
import { castingClasses, withSpellAbility } from '../rules/spellAbility';
import type { MappingRow } from '../rules/effects';

const row = (name: string, over: Partial<ClassProgression> = {}): LibraryClass => ({
  name, source: 'custom:test',
  progression: { hitDie: 8, savingThrows: [], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, () => ({ features: [] })), ...over },
});
const TINKER = row('Test Tinker', {
  casterKind: 'half-up', spellcastingAbility: 'intelligence', preparedSpells: { level: 'half' }, skillChoices: { count: 2, from: ['Arcana', 'History'] },
  multiclass: {
    minimums: { all: ['intelligence'] },
    proficiencies: [{ what: 'armor', give: ['Light armor', 'Shields'] }, { what: 'skill', pick: { count: 1, fromClassList: true } }],
  },
});
const WIZARD: LibraryClass = { ...row('Wizard', { casterKind: 'full', spellcastingAbility: 'intelligence' }), source: 'srd' };
const CLERIC: LibraryClass = { ...row('Cleric', { casterKind: 'full', spellcastingAbility: 'wisdom' }), source: 'srd' };
const FIGHTER: LibraryClass = { ...row('Fighter'), source: 'srd' };
const LIBRARY = [TINKER, WIZARD, CLERIC, FIGHTER];

const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });
/** Intelligence 16 (+3), Wisdom 12 (+1). */
function sheet(classes: Array<{ name: string; level: number }>, over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData {
  const level = classes.reduce((sum, c) => sum + c.level, 0);
  return {
    characterName: 'Test', class: classes.map((c) => c.name).join(' / '), level, classes, race: 'Human', proficiencyBonus: 2,
    stats: { strength: score(10), dexterity: score(10), constitution: score(10), intelligence: score(16), wisdom: score(12), charisma: score(10) },
    hp: { maximum: 20, current: 20, temporary: 0 }, ...over,
  };
}
const choices = (cls: LibraryClass, over: Partial<LevelUpChoices> = {}): LevelUpChoices => ({ cls, hp: 'average', library: LIBRARY, ...over });
const slots = (s: FifthEditionCharacterData) => Object.values(s.spellcasting?.slots ?? {}).map((x) => (x as { total: number }).total).filter((n) => n > 0);
const fresh = () => sheet([], { level: 0, class: '', hp: { maximum: 0, current: 0, temporary: 0 } });

/** Levelled from nothing to `level` in the class. */
function raised(cls: LibraryClass, level: number, from = fresh()): FifthEditionCharacterData {
  let s = from;
  for (let i = 0; i < level; i++) s = levelUp(s, choices(cls)).sheet;
  return s;
}

describe('slots of a half-up class on the sheet', () => {
  it('are two of 1st level at class level 1, and those of a 3rd-level caster at 3 with a wizard level', () => {
    expect(slots(raised(TINKER, 1))).toEqual([2]);
    expect(slots(raised(WIZARD, 1, raised(TINKER, 3)))).toEqual([4, 2]);
  });
});

describe('the prepared count of a class row', () => {
  it('is the modifier plus half the class level rounded down: 3 + 0 at 1, 3 + 2 at 5', () => {
    expect(fifthEditionPreparedMax(raised(TINKER, 1))).toMatchObject({ prepares: true, mode: 'computed', max: 3 });
    const five = fifthEditionPreparedMax(raised(TINKER, 5));
    expect(five.max).toBe(5);
    expect(five.computed?.terms.map((t) => [t.label, t.amount])).toContainEqual(['Half Test Tinker level', 2]);
  });

  it('is at least one, and takes the whole level and another ability where the row says so', () => {
    const slow = raised(TINKER, 1, { ...fresh(), stats: { ...fresh().stats, intelligence: score(8) } });
    expect(fifthEditionPreparedMax(slow).max).toBe(1);
    // Wisdom +1 and 4 levels.
    const whole = row('Test Tinker', { ...TINKER.progression, preparedSpells: { level: 'full', ability: 'wisdom' } });
    expect(fifthEditionPreparedMax(raised(whole, 4)).max).toBe(5);
  });

  it('wins over the name table, which a row without it still follows', () => {
    // SRD wizard 4: 3 + 4; a wizard row that prepares by half its level: 3 + 2.
    expect(fifthEditionPreparedMax(raised(WIZARD, 4)).max).toBe(7);
    const own = row('Wizard', { ...WIZARD.progression, preparedSpells: { level: 'half' } });
    expect(fifthEditionPreparedMax(raised(own, 4)).max).toBe(5);
    expect(raised(WIZARD, 4).classes).toEqual([{ name: 'Wizard', level: 4 }]);
  });

  it('adds up beside another prepared class, each on its own, and makes its spells ones to prepare', () => {
    const both = raised(CLERIC, 2, raised(TINKER, 5));
    // Tinker 5: 3 + 2; cleric 2: 1 + 2.
    expect(fifthEditionPreparedMax(both).max).toBe(8);
    expect(spellIsToPrepare(both, 'Test Tinker', undefined)).toBe(true);
    expect(spellIsToPrepare(both, undefined, ['test tinker'])).toBe(true);
    expect(spellIsToPrepare({ classes: [{ name: 'Test Tinker', level: 5 }] }, 'Test Tinker', undefined)).toBe(false);
  });
});

describe('the casting ability of a class row', () => {
  it('counts from class level 1 for a half-up class, beside a cleric, before it has a spell row', () => {
    const s = raised(TINKER, 1, raised(CLERIC, 1));
    expect(castingClasses(s)).toEqual([{ name: 'Cleric', ability: 'wis' }, { name: 'Test Tinker', ability: 'int' }]);
    // 8 + 2 + 3 with Intelligence, 8 + 2 + 1 with Wisdom.
    expect(fifthEditionSpellSaveDC(withSpellAbility(s, { class: 'Test Tinker' }))).toBe(13);
    expect(fifthEditionSpellSaveDC(withSpellAbility(s, { class: 'Cleric' }))).toBe(11);
  });

  it('follows the kind and not the name: a half-up class called Ranger casts from 1, a half caster from 2', () => {
    const at = (casterKind: 'half' | 'half-up', level: number) => castingClasses(raised(row('Ranger', { casterKind, spellcastingAbility: 'wisdom', preparedSpells: { level: 'half' } }), level)).length;
    expect([at('half-up', 1), at('half', 1), at('half', 2)]).toEqual([1, 0, 1]);
  });
});

describe('what the sheet keeps of it', () => {
  it('is written for a class of the sheet that gains no level too, and taken back by undo', () => {
    // A sheet from before the row said how it casts.
    const before = sheet([{ name: 'Test Tinker', level: 3 }, { name: 'Fighter', level: 1 }]);
    const { sheet: after } = levelUp(before, choices(FIGHTER));
    expect(after.classes).toEqual([
      { name: 'Test Tinker', level: 3, casting: { casterKind: 'half-up', spellcastingAbility: 'intelligence', preparedSpells: { ability: 'intelligence', level: 'half' } } },
      { name: 'Fighter', level: 2 },
    ]);
    expect(undoLastLevelUp(JSON.parse(JSON.stringify(after)))?.sheet.classes).toEqual(before.classes);
  });

  it('is nothing for a row with none of the new fields, and a value that does not read is no casting', () => {
    for (const casterKind of ['full', 'half', 'third', 'pact', 'none'] as const) expect(classCastingOf({ casterKind, spellcastingAbility: 'wisdom' })).toBeUndefined();
    expect(sheetClassLevels({ classes: [{ name: 'Wizard', level: 1, casting: { casterKind: 'quarter' } }] })).toEqual([{ name: 'Wizard', level: 1 }]);
  });

  it('comes with a character from the builder', () => {
    const state = { ...emptyBuilderState(), cls: { name: 'Test Tinker', level: 2, hitDie: 8 }, scores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 16, wisdom: 12, charisma: 10 } };
    const built = buildCharacter(fresh(), state as never, { cls: TINKER, library: LIBRARY });
    const int = built.stats.intelligence.modifier;
    expect(slots(built)).toEqual([2]);
    expect(fifthEditionPreparedMax(built).max).toBe(Math.max(1, int + 1));
    expect(built.classes?.[0].casting?.casterKind).toBe('half-up');
  });
});

describe('multiclassing by a class row', () => {
  it('asks the minimums of the row, of a new class and of one held', () => {
    const on = { multiclassMinimums: true };
    const scores = (intelligence: number, strength: number) => ({ ...fresh().stats, intelligence: score(intelligence), strength: score(strength) });
    const fighter = (int: number) => sheet([{ name: 'Fighter', level: 3 }], { stats: scores(int, 15) });
    expect(mayTakeClass(fighter(13), 'Test Tinker', on, LIBRARY)).toBe(true);
    expect(mayTakeClass(fighter(12), 'Test Tinker', on, LIBRARY)).toBe(false);
    expect(mayTakeClass(fighter(12), 'Test Tinker', { multiclassMinimums: false }, LIBRARY)).toBe(true);
    expect(mayTakeClass(sheet([{ name: 'Test Tinker', level: 1 }], { stats: scores(12, 15) }), 'Fighter', on, LIBRARY)).toBe(false);
    // One more level in a class held asks nothing.
    expect(mayTakeClass(sheet([{ name: 'Test Tinker', level: 1 }], { stats: scores(8, 8) }), 'Test Tinker', on, LIBRARY)).toBe(true);
  });

  const fighter = () => sheet([{ name: 'Fighter', level: 1 }], { proficienciesAndLanguages: ['Common'], skills: { arcana: { proficient: false, expertise: false, bonus: 3 }, history: { proficient: false, expertise: false, bonus: 3 } } as never });
  const armorAfter = (cls: LibraryClass, over: Partial<LevelUpChoices> = {}) => {
    const { entry, offers } = prepareLevelUpWithOffers(fighter(), choices(cls, over));
    return { armor: readProficiencyGroups(applyLevelUp(fighter(), entry)).armor, offers };
  };

  it('gives the proficiencies of the row, with a pick from the class\'s skills', () => {
    const { armor, offers } = armorAfter(TINKER);
    expect(armor).toBe('Light armor, Shields');
    expect(offers).toMatchObject([{ what: 'skill', count: 1, from: ['Arcana', 'History'] }]);
  });

  it('puts the instance\'s mapping before the row, and the row before the SRD table', () => {
    const mappings: MappingRow[] = [{ kind: 'class', owner: 'test tinker', name: 'multiclass proficiencies', mapping: { grants: [{ what: 'armor', give: ['Heavy armor'] }] } }];
    expect(armorAfter(TINKER, { mappings }).armor).toBe('Heavy armor');
    expect(armorAfter(CLERIC).armor).toBe('Light armor, Medium armor, Shields');
    expect(armorAfter(row('Cleric', { multiclass: { proficiencies: [] } })).armor).toBe('');
  });
});
