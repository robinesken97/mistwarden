// Added for Mistwarden on 2027-01-01.
/** What an ability score is made of, as the builder and the level-up write it and undo takes it back, with every total as it was without it. */
import { describe, expect, it } from 'vitest';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, LevelUpEntry } from '@/types/game-systems';
import type { FeatRow, SpeciesRow } from '@/types/characterOptions';
import { buildCharacter, emptyBuilderState, finalScores, speciesNumbers, type BuilderState } from '@/utils/characterBuilder';
import { exportCharacterToJSON, validateImportedCharacter } from '@/utils/character-export';
import { ASI_FEATURE, applyLevelUp, levelUp, prepareLevelUp, undoLastLevelUp, type LevelUpChoices, type LibraryClass } from '@/utils/levelUp';
import { bonusSum, type ScoreBonus } from '@/utils/rules/scoreParts';

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const WIZARD: LibraryClass = {
  name: 'Wizard', source: 'srd', featureTexts: {},
  progression: { hitDie: 6, savingThrows: [], casterKind: 'none', subclassLevel: 21, levels: Array.from({ length: 20 }, (_, i) => ({ features: [4, 8, 12].includes(i + 1) ? [ASI_FEATURE] : [] })) },
};
const BARBARIAN: LibraryClass = { name: 'Barbarian', source: 'srd', featureTexts: {}, progression: { ...WIZARD.progression, hitDie: 12, levels: Array.from({ length: 20 }, (_, i) => ({ features: i === 19 ? ['Primal Champion'] : [] })) } };
const at = (level: number, over: Partial<FifthEditionCharacterData> = {}, name = 'Wizard') => ({
  characterName: 'Elowen', race: 'High Elf', class: name, level, classes: [{ name, level }], proficiencyBonus: 2,
  stats: { strength: score(10), dexterity: score(14), constitution: score(14), intelligence: score(17), wisdom: score(12), charisma: score(8) },
  hp: { maximum: 20, current: 20, temporary: 0 }, hitDice: [{ class: name, die: 'd6', maximum: level, remaining: level }], featuresAndTraits: [], ...over,
}) as FifthEditionCharacterData;
const choices = (over: Partial<LevelUpChoices> = {}): LevelUpChoices => ({ cls: WIZARD, hp: 'average', at: new Date('2027-01-01T00:00:00Z'), ...over });
const ELF = { kind: 'race' as const, source: 'High Elf', what: 'Ability Score Increase', amount: 2 };
const PARTS = { intelligence: { base: 15, bonuses: [ELF] } };
const IMPROVED = { kind: 'improvement', source: 'Wizard 4', what: ASI_FEATURE, amount: 2, level: 4 };
/** As the server stores and sends it. */
const stored = <T,>(value: T) => JSON.parse(JSON.stringify(value)) as T;

describe('a level-up', () => {
  it('notes its improvement with the class and level, and undo takes it back', () => {
    const before = at(3, { scoreParts: PARTS });
    const { sheet } = levelUp(before, choices({ asi: { intelligence: 2 } }));
    expect(sheet.stats.intelligence).toEqual(score(19));
    expect(sheet.scoreParts).toEqual({ intelligence: { base: 15, bonuses: [ELF, IMPROVED] } });
    expect(undoLastLevelUp(stored(sheet))).toEqual({ sheet: before, kept: [] });
  });

  it('begins the parts of a sheet without any: the total before it is the base; undone, there are none again', () => {
    const before = at(3);
    const { sheet } = levelUp(before, choices({ asi: { intelligence: 1, wisdom: 1 } }));
    expect(sheet.scoreParts).toEqual({ intelligence: { base: 17, bonuses: [{ ...IMPROVED, amount: 1 }] }, wisdom: { base: 12, bonuses: [{ ...IMPROVED, amount: 1 }] } });
    expect(undoLastLevelUp(stored(sheet))).toEqual({ sheet: before, kept: [] });
  });

  it('notes a feat by its name, and only what the cap of 20 leaves', () => {
    const { sheet } = levelUp(at(3, { stats: { ...at(3).stats, intelligence: score(19) } }), choices({ asi: { intelligence: 2 } }));
    expect(sheet.scoreParts?.intelligence?.bonuses).toEqual([{ ...IMPROVED, amount: 1 }]);
    const feat = levelUp(at(3), choices({ feat: { name: 'Hearty Supper', asi: { constitution: 1 } } })).sheet;
    expect(feat.scoreParts).toEqual({ constitution: { base: 14, bonuses: [{ kind: 'feat', source: 'Hearty Supper', what: 'Feat', amount: 1, level: 4 }] } });
  });

  it('notes what a class feature raises by the feature', () => {
    const { sheet } = levelUp(at(19, {}, 'Barbarian'), choices({ cls: BARBARIAN }));
    expect(sheet.stats.strength.score).toBe(14);
    expect(sheet.scoreParts?.strength).toEqual({ base: 10, bonuses: [{ kind: 'feature', source: 'Barbarian 20', what: 'Primal Champion', amount: 4, level: 20 }] });
  });

  it('writes none where no score is raised', () => {
    expect(levelUp(at(1), choices()).sheet).not.toHaveProperty('scoreParts');
    expect(levelUp(at(1, { scoreParts: PARTS }), choices()).sheet.scoreParts).toBe(PARTS);
  });

  const TOME = { kind: 'item' as const, source: 'Tome of Clear Thought', amount: 2 };
  it.each<[string, FifthEditionCharacterData['scoreParts'], (b: ScoreBonus) => { base: number; bonuses: ScoreBonus[] }, { base: number; bonuses: ScoreBonus[] }]>([
    ['a changed base', PARTS, (up) => ({ base: 16, bonuses: [ELF, up] }), { base: 16, bonuses: [ELF] }],
    ['a Tome', PARTS, (up) => ({ base: 15, bonuses: [ELF, up, TOME] }), { base: 15, bonuses: [ELF, TOME] }],
    ['a Tome, on a sheet without parts before', undefined, (up) => ({ base: 17, bonuses: [up, TOME] }), { base: 17, bonuses: [TOME] }],
    ['a DM\'s correction', PARTS, (up) => ({ base: 15, bonuses: [ELF, { ...up, amount: 1, standard: 2 }] }), { base: 15, bonuses: [ELF] }],
    ['the increase taken away by the DM', PARTS, (up) => ({ base: 15, bonuses: [ELF, { ...up, standard: 2, removed: true }] }), { base: 15, bonuses: [ELF] }],
  ])('undone after %s, the score is lower by the increase, and the level retaken lists it once', (_what, scoreParts, between, left) => {
    const saves = (n: number) => ({ intelligence: { proficient: false, bonus: score(n).modifier } }) as unknown as FifthEditionCharacterData['savingThrows'];
    const { sheet } = levelUp(at(3, { scoreParts, savingThrows: saves(17) }), choices({ asi: { intelligence: 2 } }));
    const now = between(IMPROVED as ScoreBonus);
    const total = now.base + bonusSum(now.bonuses);
    const undone = undoLastLevelUp(stored({ ...sheet, savingThrows: saves(total), stats: { ...sheet.stats, intelligence: score(total) }, scoreParts: { intelligence: now } }))!;
    const expected = left.base + bonusSum(left.bonuses);
    expect(undone.sheet.stats.intelligence).toEqual(score(expected));
    expect(undone.sheet.scoreParts?.intelligence).toEqual(left);
    expect(undone.sheet.savingThrows).toEqual(saves(expected));
    expect(undone.kept).toEqual([]);
    const again = levelUp(undone.sheet, choices({ asi: { intelligence: 1, wisdom: 1 } })).sheet;
    expect(again.scoreParts?.intelligence?.bonuses.filter((b) => b.kind === 'improvement')).toEqual([{ ...IMPROVED, amount: 1 }]);
  });

  it('undone, the level retaken after Level was typed lower gives back its own increase, not the first one\'s', () => {
    const first = levelUp(at(3, { scoreParts: PARTS }), choices({ asi: { intelligence: 2 } })).sheet;
    const lowered = stored({ ...first, level: 3, classes: [{ name: 'Wizard', level: 3 }] });
    const again = levelUp(lowered, choices({ asi: { intelligence: 1, wisdom: 1 }, at: new Date('2027-01-02T00:00:00Z') })).sheet;
    const undone = undoLastLevelUp(stored(again))!.sheet;
    expect(undone.stats).toEqual(first.stats);
    expect(undone.scoreParts).toEqual({ intelligence: { base: 15, bonuses: [ELF, IMPROVED] } });
  });

  // The save follows the score as it stands, with the modifier's steps at even scores.
  it.each([[17, 1, 1], [18, 1, 1], [17, 2, 1], [17, 1, -3]])('undone from %i +%i with the base typed by %i, the save is the score\'s', (from, by, typed) => {
    const saves = (n: number) => ({ intelligence: { proficient: true, bonus: score(n).modifier + 2 }, wisdom: { proficient: false, bonus: 1 } }) as unknown as FifthEditionCharacterData['savingThrows'];
    const before = at(3, { stats: { ...at(3).stats, intelligence: score(from) }, scoreParts: { intelligence: { base: from, bonuses: [] } }, savingThrows: saves(from) });
    const { sheet } = levelUp(before, choices({ asi: by === 2 ? { intelligence: 2 } : { intelligence: 1, wisdom: 1 } }));
    const now = sheet.stats.intelligence.score + typed;
    const undone = undoLastLevelUp(stored({ ...sheet, stats: { ...sheet.stats, intelligence: score(now) }, savingThrows: saves(now),
      scoreParts: { ...sheet.scoreParts, intelligence: { ...sheet.scoreParts!.intelligence!, base: from + typed } } }))!;
    expect(undone.sheet.stats.intelligence).toEqual(score(from + typed));
    expect(undone.sheet.savingThrows).toEqual(saves(from + typed));
    expect(undone.kept).toEqual([]);
  });

  it('undone at the level the proficiency bonus grew, the save loses that and the score\'s part alone', () => {
    const FIFTH: LibraryClass = { ...WIZARD, progression: { ...WIZARD.progression, levels: WIZARD.progression.levels.map((l, i) => (i === 4 ? { ...l, features: [ASI_FEATURE] } : l)) } };
    const save = (bonus: number) => ({ intelligence: { proficient: true, bonus } }) as unknown as FifthEditionCharacterData['savingThrows'];
    const { sheet } = levelUp(at(4, { scoreParts: PARTS, savingThrows: save(5) }), choices({ cls: FIFTH, asi: { intelligence: 1, wisdom: 1 } }));
    expect(sheet.savingThrows).toEqual(save(7));
    const undone = undoLastLevelUp(stored({ ...sheet, stats: { ...sheet.stats, intelligence: score(19) }, scoreParts: { ...sheet.scoreParts, intelligence: { ...sheet.scoreParts!.intelligence!, base: 16 } } }))!;
    expect(undone.sheet.stats.intelligence).toEqual(score(18));
    expect(undone.sheet.savingThrows).toEqual(save(6));
  });

  it('prepared and applied later is the same, and one prepared before the field is applied as it is', () => {
    const before = at(3, { scoreParts: PARTS });
    const entry = prepareLevelUp(before, choices({ asi: { intelligence: 2 } }));
    expect(applyLevelUp(before, stored(entry))).toEqual(stored(applyLevelUp(before, entry)));
    const older: LevelUpEntry = { ...entry, changes: entry.changes.filter((c) => !c.path.startsWith('scoreParts')) };
    expect(applyLevelUp(before, older)).toMatchObject({ stats: { intelligence: score(19) }, scoreParts: PARTS });
  });
});

describe('the builder', () => {
  const ELF_ROW = {
    id: 'elf', kind: 'species', name: 'Elf', source: 'srd', description: null, featureTexts: null,
    data: { abilityBonuses: [{ ability: 'dexterity', value: 2 }], speed: 30, languages: [], skills: [], proficiencies: [], traits: [], subspecies: [] },
  } as unknown as SpeciesRow;
  const HEARTY = { id: 'hearty', kind: 'feat', name: 'Hearty Supper', source: 'srd', description: '', featureTexts: null, data: { abilityBonus: { value: 1, from: ['constitution'] } } } as unknown as FeatRow;
  const state: BuilderState = {
    ...emptyBuilderState(), species: { name: 'Elf', id: 'elf' }, cls: { name: 'Wizard', level: 8, hitDie: 6 },
    base: { strength: 8, dexterity: 14, constitution: 13, intelligence: 15, wisdom: 12, charisma: 10 },
    abilityExtras: [{ ability: 'charisma', value: 1, source: 'House rule' }], extraFeats: [{ id: 'hearty', name: 'Hearty Supper' }],
    improvements: { 4: { mode: 'one', abilities: ['intelligence'], feat: null }, 8: { mode: 'feat', abilities: [], feat: { id: 'hearty', name: 'Hearty Supper' } } },
  };
  const built = buildCharacter(at(1, { spellcasting: undefined }), state, { cls: WIZARD, species: ELF_ROW, feats: [HEARTY] });

  it('writes what every score is made of, with totals as before', () => {
    expect(Object.fromEntries(Object.entries(built.stats).map(([a, s]) => [a, s.score]))).toEqual(finalScores(state, speciesNumbers(ELF_ROW, undefined), WIZARD.progression, [HEARTY]));
    expect(built.scoreParts).toEqual({
      strength: { base: 8, bonuses: [] }, wisdom: { base: 12, bonuses: [] },
      dexterity: { base: 14, bonuses: [{ kind: 'race', source: 'Elf', what: 'Ability Score Increase', amount: 2 }] },
      constitution: { base: 13, bonuses: [{ kind: 'feat', source: 'Hearty Supper', what: 'Feat', amount: 1 }, { kind: 'feat', source: 'Hearty Supper', what: 'Feat', amount: 1, level: 8 }] },
      intelligence: { base: 15, bonuses: [IMPROVED] },
      charisma: { base: 10, bonuses: [{ kind: 'own', source: 'House rule', amount: 1 }] },
    });
    for (const [a, { base, bonuses }] of Object.entries(built.scoreParts!)) expect(base + bonusSum(bonuses)).toBe(built.stats[a as keyof typeof built.stats].score);
  });

  it('an exported character read again has them', () => {
    const file = stored(exportCharacterToJSON({ name: 'Elowen', gameSystem: 'FIFTH_EDITION', data: built } as Character));
    expect((validateImportedCharacter(file).character!.data as FifthEditionCharacterData).scoreParts).toEqual(built.scoreParts);
  });
});
