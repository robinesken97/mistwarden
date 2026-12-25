// Added for Mistwarden on 2026-12-25.
/**
 * Optional features of a class row: offered at their level while the campaign's rule is on, added or in the place of a feature the
 * class has, and undone. The classes are invented; the SRD ranger's level-1 feature stands in where the rules act by class level.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { FeatureEntry } from '../featureEntries';
import { StaleLevelUpError, applyLevelUp, levelUp, optionalFeatureOffers, prepareLevelUp, undoLastLevelUp, type LevelUpChoices, type LibraryClass, type OptionalFeature } from '../levelUp';
import { buildCharacter, emptyBuilderState } from '../characterBuilder';
import { sheetModifiers } from '../rules/effects/evaluate';
import { sheetChoices } from '../rules/effects/choices';
import { ritualCastable } from '../rules/effects/castingOptions';
import { resyncFeatures } from '../rules/effects/resync';
import { wildShapeUnlimited } from '../rules/transform';

const OPTIONAL: OptionalFeature[] = [
  { name: 'Test Extra', level: 2 },
  { name: 'Test Swap', level: 2, replaces: 'Test Trick' },
  { name: 'Test Other Swap', level: 2, replaces: 'Test Trick' },
  { name: 'Test Late Swap', level: 3, replaces: 'Test Craft' },
];
const cls = (name: string, features: Record<number, string[]>, optionalFeatures = OPTIONAL): LibraryClass => ({
  name, source: 'custom', featureTexts: { 'Test Swap': 'In its place.' },
  progression: { hitDie: 8, savingThrows: [], casterKind: 'none', subclassLevel: 20, optionalFeatures, levels: Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] })) },
});
const TINKER = cls('Test Tinker', { 1: ['Test Trick', 'Test Tools'], 2: ['Test Habit'], 3: ['Test Craft', 'Test Trick (improved)'] });

const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });
const own = { kind: 'class', owner: 'Test Tinker', level: 1 } as const;
/** Level 1, with the player's own text and one of two uses spent on the feature to be replaced. */
const TRICK = { name: 'Test Trick', description: 'My own words.', uses: { max: 2, used: 1, recharge: 'long' }, origin: own };
const first = (over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData => ({
  characterName: 'Test', class: 'Test Tinker', level: 1, classes: [{ name: 'Test Tinker', level: 1 }], race: 'Human', proficiencyBonus: 2,
  stats: { strength: score(10), dexterity: score(10), constitution: score(10), intelligence: score(10), wisdom: score(10), charisma: score(10) },
  hp: { maximum: 8, current: 8, temporary: 0 },
  featuresAndTraits: [TRICK, { name: 'Test Tools', description: '', origin: own }] as never, ...over,
});
const choices = (over: Partial<LevelUpChoices> = {}): LevelUpChoices => ({ cls: TINKER, hp: 'average', optionalFeaturesOn: true, ...over });
const names = (s: FifthEditionCharacterData) => (s.featuresAndTraits ?? []).map((f) => (typeof f === 'string' ? f : f.name));

describe('the offers', () => {
  it('are those of the level, only while the rule is on', () => {
    expect(optionalFeatureOffers(first(), choices()).map((f) => f.name)).toEqual(['Test Extra', 'Test Swap', 'Test Other Swap']);
    expect(optionalFeatureOffers(first(), choices({ optionalFeaturesOn: false }))).toEqual([]);
    expect(optionalFeatureOffers(first(), { cls: TINKER })).toEqual([]);
  });

  it('leave out one the sheet has, and one whose replaced feature it lacks', () => {
    expect(optionalFeatureOffers(first({ featuresAndTraits: [{ name: 'Test Extra', description: '', origin: own }] as never }), choices())).toEqual([]);
  });

  it('count for nothing where they are not offered: a pick with the rule off changes nothing', () => {
    const off = levelUp(first(), choices({ optionalFeaturesOn: false, optionalFeatures: ['Test Extra', 'Test Swap'] }));
    expect(names(off.sheet)).toEqual(['Test Trick', 'Test Tools', 'Test Habit']);
    expect(off.entry.choices).not.toHaveProperty('optionalFeatures');
    // Not of this level.
    expect(names(levelUp(first(), choices({ optionalFeatures: ['Test Late Swap'] })).sheet)).toEqual(['Test Trick', 'Test Tools', 'Test Habit']);
  });
});

describe('a feature that takes the place of another', () => {
  const taken = levelUp(first(), choices({ optionalFeatures: ['Test Extra', 'Test Swap', 'Test Other Swap'] }));

  it('stands on the sheet with its text and origin, the replaced one is kept whole in the level-up record', () => {
    // Of two for one place the first counts.
    expect(names(taken.sheet)).toEqual(['Test Tools', 'Test Habit', 'Test Extra', 'Test Swap']);
    expect(taken.sheet.featuresAndTraits?.[3]).toMatchObject({ description: 'In its place.', replaces: 'Test Trick', origin: { kind: 'class', owner: 'Test Tinker', level: 2 } });
    expect(taken.entry.choices).toMatchObject({ optionalFeatures: ['Test Extra', 'Test Swap'] });
    expect(taken.entry.changes[0]).toEqual({ path: 'featuresAndTraits', removed: [{ index: 0, item: TRICK }] });
  });

  it('gives it back by undo, in its place, with its uses and the player\'s text', () => {
    const stored = JSON.parse(JSON.stringify(taken.sheet)) as FifthEditionCharacterData;
    const undone = undoLastLevelUp(stored)!;
    expect(undone.kept).toEqual([]);
    expect(undone.sheet).toEqual(first());
  });

  it('gives it back beside an entry the player has edited since', () => {
    const edited = { ...taken.sheet, featuresAndTraits: taken.sheet.featuresAndTraits!.map((f) => (typeof f === 'object' && f.name === 'Test Swap' ? { ...f, description: 'Mine.' } : f)) };
    const undone = undoLastLevelUp(edited)!;
    expect(names(undone.sheet)).toEqual(['Test Trick', 'Test Tools', 'Test Swap']);
    expect(undone.kept).toEqual(['featuresAndTraits']);
  });

  it('brings back the uses spent while a level-up waited, and is stale once the feature was rewritten', () => {
    const pending = prepareLevelUp(first(), choices({ optionalFeatures: ['Test Swap'] }));
    const spent = first({ featuresAndTraits: [{ ...TRICK, uses: { ...TRICK.uses, used: 2 } }, first().featuresAndTraits![1]] as never });
    expect(undoLastLevelUp(applyLevelUp(spent, pending))!.sheet.featuresAndTraits?.[0]).toMatchObject({ uses: { used: 2 } });
    const rewritten = first({ featuresAndTraits: [{ ...TRICK, description: 'New.' }, first().featuresAndTraits![1]] as never });
    expect(() => applyLevelUp(rewritten, pending)).toThrow(StaleLevelUpError);
  });

  it('is not given again at a later level nor by the resync, and stays with the rule off', () => {
    const three = levelUp(taken.sheet, choices({ optionalFeaturesOn: false })).sheet;
    expect(names(three)).toEqual(['Test Tools', 'Test Habit', 'Test Extra', 'Test Swap', 'Test Craft']);
    const library = { classes: [{ name: 'Test Tinker', features: [{ name: 'Test Trick', level: 1 }, { name: 'Test Swap', level: 2 }] }] };
    expect(names(resyncFeatures(three, [], library).sheet as FifthEditionCharacterData)).toEqual(names(three));
  });

  it('may replace one gained at the same level, which then never comes', () => {
    const two = levelUp(first(), choices()).sheet;
    const three = levelUp(two, choices({ optionalFeatures: ['Test Late Swap'] }));
    expect(names(three.sheet)).toEqual(['Test Trick', 'Test Tools', 'Test Habit', 'Test Trick (improved)', 'Test Late Swap']);
    expect(three.entry.changes.some((c) => c.removed)).toBe(false);
  });

  it('sees an option written as an entry of its own ("Name: option") as the feature, offered and replaced', () => {
    const styled = first({ featuresAndTraits: [{ name: 'Test Trick: Fast', description: '', origin: own }] as never });
    expect(optionalFeatureOffers(styled, choices()).map((f) => f.name)).toContain('Test Swap');
    expect(names(levelUp(styled, choices({ optionalFeatures: ['Test Swap'] })).sheet)).toEqual(['Test Habit', 'Test Swap']);
  });

  it('gives the cantrips its mapping lets it learn', () => {
    const mappings = [{ kind: 'class', owner: 'test tinker', name: 'test swap', mapping: { learn: { cantrips: ['Light'] } } }];
    const s = levelUp(first(), choices({ optionalFeatures: ['Test Swap'], mappings })).sheet;
    expect(s.spellcasting?.spells?.map((r) => r.name)).toEqual(['Light']);
  });

  it('takes the class\'s own of two entries of one name', () => {
    const other = { name: 'Test Trick', description: 'Another class\'s.', origin: { kind: 'class', owner: 'Fighter' } } as unknown as FeatureEntry;
    const s = levelUp(first({ featuresAndTraits: [other, { name: 'Test Trick' }, TRICK] as never }), choices({ optionalFeatures: ['Test Swap'] })).sheet;
    expect(s.featuresAndTraits?.slice(0, 2)).toEqual([other, { name: 'Test Trick' }]);
  });
});

describe('a replaced feature the rules know by class level', () => {
  const barbarian = cls('Barbarian', { 1: ['Rage', 'Unarmored Defense'], 5: ['Fast Movement'] }, [{ name: 'Test Pace', level: 5, replaces: 'Fast Movement' }]);
  const ranger = cls('Ranger', { 1: ['Favored Enemy'] }, [{ name: 'Test Quarry', level: 1, replaces: 'Favored Enemy' }]);
  const raised = (c: LibraryClass, level: number, optionalFeatures: string[]) => {
    let s = first({ class: '', level: 0, classes: [], featuresAndTraits: [], hp: { maximum: 0, current: 0, temporary: 0 } });
    for (let i = 0; i < level; i++) s = levelUp(s, choices({ cls: c, optionalFeatures })).sheet;
    return s;
  };

  it('gives its numbers no more', () => {
    const fast = (s: FifthEditionCharacterData) => sheetModifiers(s).filter((m) => m.effectName === 'Fast Movement').length;
    expect(fast(raised(barbarian, 5, []))).toBeGreaterThan(0);
    expect(fast(raised(barbarian, 5, ['Test Pace']))).toBe(0);
  });

  it('raises no score as its level is taken (Primal Champion)', () => {
    const champion = cls('Barbarian', { 20: ['Primal Champion'] }, [{ name: 'Test Peak', level: 20, replaces: 'Primal Champion' }]);
    const at19 = first({ class: 'Barbarian', level: 19, classes: [{ name: 'Barbarian', level: 19 }], featuresAndTraits: [], hp: { maximum: 100, current: 100, temporary: 0 } });
    const take = (optionalFeatures: string[]) => levelUp(at19, choices({ cls: champion, optionalFeatures })).sheet;
    expect(take([]).stats.strength.score).toBe(14);
    expect(take(['Test Peak']).stats).toEqual(at19.stats);
    // d8 average 5 and no more for Constitution.
    expect(take(['Test Peak']).hp?.maximum).toBe(105);
  });

  it('leaves Wild Shape its count without Archdruid, and a class its rituals only with the feature', () => {
    const instead = (owner: string, replaces: string) => [{ name: 'Test Other', replaces, origin: { kind: 'class', owner } }];
    const druid = (featuresAndTraits: unknown[]) => ({ classes: [{ name: 'Druid', level: 20 }], featuresAndTraits });
    expect([wildShapeUnlimited(druid([])), wildShapeUnlimited(druid(instead('Druid', 'Archdruid')))]).toEqual([true, false]);
    const wizard = (featuresAndTraits: unknown[]) => ({ classes: [{ name: 'Wizard', level: 1 }], featuresAndTraits });
    expect([ritualCastable(wizard([]), { ritual: true }), ritualCastable(wizard(instead('Wizard', 'Ritual Casting')), { ritual: true })]).toEqual([true, false]);
  });

  it('asks for its choice no more', () => {
    const asks = (s: FifthEditionCharacterData) => sheetChoices(s, []).some((c) => c.feature === 'class:ranger:favored enemy');
    expect(asks(raised(ranger, 1, []))).toBe(true);
    expect(asks(raised(ranger, 1, ['Test Quarry']))).toBe(false);
  });
});

it('the builder takes them at their levels while the rule is on', () => {
  const state = { ...emptyBuilderState(), cls: { name: 'Test Tinker', level: 3, hitDie: 8 }, optionalFeatures: ['Test Swap', 'Test Late Swap'] };
  const start = first({ featuresAndTraits: [] });
  expect(names(buildCharacter(start, state, { cls: TINKER, optionalFeaturesOn: true }))).toEqual(['Test Tools', 'Test Habit', 'Test Swap', 'Test Late Swap']);
  expect(names(buildCharacter(start, state, { cls: TINKER }))).toEqual(['Test Trick', 'Test Tools', 'Test Habit', 'Test Craft', 'Test Trick (improved)']);
});
