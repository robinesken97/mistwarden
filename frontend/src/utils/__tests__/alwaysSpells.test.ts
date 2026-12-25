// Added for Mistwarden on 2026-12-13.
/**
 * Always-prepared spells (a mapping's `alwaysSpells`): the level-up adds a
 * feature's domain or oath spells as rows marked always prepared, up to the
 * class's level, outside the prepared maximum, and undo takes them away.
 * Class data is SRD 5.1's; only the rows a test needs are filled in.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData, FifthEditionSpell } from '@/types/game-systems/fifthEdition';
import { alwaysPreparedSpells, levelUp, undoLastLevelUp, type ClassProgression, type LibraryClass, type LibrarySubclass } from '../levelUp';
import { pickChoice } from '../rules/effects';
import { fifthEditionPreparedMax } from '../rules/fifthEdition';

const levels = (features: Record<number, string[]>) => Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] }));
const progression = (casterKind: ClassProgression['casterKind'], subclassLevel: number, features: Record<number, string[]>): ClassProgression => ({
  hitDie: 8, savingThrows: [], casterKind, subclassLevel, levels: levels(features), spellcastingAbility: 'wisdom',
});
const CLERIC: LibraryClass = { name: 'Cleric', source: 'srd', progression: progression('full', 1, { 1: ['Spellcasting', 'Divine Domain'], 2: ['Channel Divinity'] }) };
const LIFE: LibrarySubclass = { name: 'Life Domain', source: 'srd', progression: { features: [{ level: 1, name: 'Domain Spells' }, { level: 1, name: 'Disciple of Life' }] } };
const WIZARD: LibraryClass = { name: 'Wizard', source: 'srd', progression: progression('full', 2, { 1: ['Spellcasting'] }) };

const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });
function sheet(over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData {
  return {
    characterName: 'Test', class: 'Cleric', level: 1, classes: [{ name: 'Cleric', level: 1, subclass: 'Life Domain' }], race: 'Human', proficiencyBonus: 2,
    stats: { strength: score(10), dexterity: score(10), constitution: score(12), intelligence: score(10), wisdom: score(16), charisma: score(10) },
    savingThrows: {
      strength: { proficient: false, bonus: 0 }, dexterity: { proficient: false, bonus: 0 }, constitution: { proficient: false, bonus: 1 },
      intelligence: { proficient: false, bonus: 0 }, wisdom: { proficient: true, bonus: 5 }, charisma: { proficient: true, bonus: 2 },
    },
    hp: { maximum: 9, current: 9, temporary: 0 },
    hitDice: [{ class: 'Cleric', die: 'd8', maximum: 1, remaining: 1 }],
    featuresAndTraits: [
      { name: 'Spellcasting', description: '', origin: { kind: 'class', owner: 'Cleric', level: 1 } },
      { name: 'Domain Spells', description: '', origin: { kind: 'subclass', owner: 'Life Domain', level: 1 } },
    ] as never,
    spellcasting: {
      class: 'Cleric', ability: 'Wisdom', spellSaveDC: 13, spellAttackBonus: 5, cantrips: ['Guidance'],
      slots: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), { total: i === 0 ? 2 : 0, expended: 0 }])) as never,
      spells: [
        { name: 'Bless', level: 1, prepared: false, alwaysPrepared: true, ritual: false, concentration: true, class: 'Cleric' },
        { name: 'Cure Wounds', level: 1, prepared: false, alwaysPrepared: true, ritual: false, concentration: false, class: 'Cleric' },
      ],
    },
    ...over,
  };
}

const rows = (data: FifthEditionCharacterData) => (data.spellcasting?.spells ?? []) as FifthEditionSpell[];
const named = (data: FifthEditionCharacterData, name: string) => rows(data).find((s) => s.name === name);

describe('always-prepared spells', () => {
  it('gives a cleric taking Life Domain its 1st-level domain spells as always-prepared rows', () => {
    // A wizard multiclassing into Cleric chooses the domain at Cleric 1.
    const wizard = sheet({
      class: 'Wizard', classes: [{ name: 'Wizard', level: 1 }], hitDice: [{ class: 'Wizard', die: 'd6', maximum: 1, remaining: 1 }],
      featuresAndTraits: [], spellcasting: { class: 'Wizard', ability: 'Intelligence', cantrips: [], spells: [] },
    });
    const { sheet: after } = levelUp(wizard, { cls: CLERIC, subclass: LIFE, hp: 'average', library: [WIZARD] });
    expect(rows(after).filter((s) => s.alwaysPrepared).map((s) => s.name)).toEqual(['Bless', 'Cure Wounds']);
    expect(named(after, 'Bless')).toMatchObject({ level: 1, prepared: false, alwaysPrepared: true, class: 'Cleric' });
  });

  it('adds the next group as the class reaches its level, at the level its table casts, and none twice', () => {
    const three = levelUp(levelUp(sheet(), { cls: CLERIC, hp: 'average' }).sheet, { cls: CLERIC, hp: 'average' }).sheet;
    expect(rows(three).map((s) => s.name)).toEqual(['Bless', 'Cure Wounds', 'Lesser Restoration', 'Spiritual Weapon']);
    expect(named(three, 'Spiritual Weapon')).toMatchObject({ level: 2, alwaysPrepared: true });
  });

  it('reads the level, ritual and concentration from the library where it has the spell', () => {
    const two = levelUp(sheet(), { cls: CLERIC, hp: 'average' }).sheet;
    const library = [{ id: 'sp-1', name: 'Spiritual Weapon', level: 2, ritual: false, concentration: false }, { id: 'sp-2', name: 'Lesser Restoration', level: 2, ritual: false, concentration: false }];
    const three = levelUp(two, { cls: CLERIC, hp: 'average', spellLibrary: library }).sheet;
    expect(named(three, 'Spiritual Weapon')).toMatchObject({ librarySpellId: 'sp-1', level: 2 });
  });

  it('does not count toward the prepared maximum', () => {
    const three = levelUp(levelUp(sheet(), { cls: CLERIC, hp: 'average' }).sheet, { cls: CLERIC, hp: 'average' }).sheet;
    expect(fifthEditionPreparedMax(three).byClass).toEqual([{ name: 'Cleric', max: 6, prepared: 0 }]);
  });

  it('takes them away again on undo', () => {
    const two = levelUp(sheet(), { cls: CLERIC, hp: 'average' }).sheet;
    const three = levelUp(two, { cls: CLERIC, hp: 'average' }).sheet;
    expect(undoLastLevelUp(three)!.sheet).toEqual(two);
    expect(rows(undoLastLevelUp(three)!.sheet).map((s) => s.name)).toEqual(['Bless', 'Cure Wounds']);
  });

  const spell = (name: string, over: Partial<FifthEditionSpell> = {}): FifthEditionSpell => ({ name, level: 2, prepared: true, ritual: false, concentration: false, ...over });
  const twoWith = (...more: FifthEditionSpell[]) => {
    const two = levelUp(sheet(), { cls: CLERIC, hp: 'average' }).sheet;
    return { ...two, spellcasting: { ...two.spellcasting, spells: [...rows(two), ...more] } } as FifthEditionCharacterData;
  };

  it("marks the cleric's own row where it has the spell, off the count, and undo takes back only that", () => {
    const two = twoWith(spell('Lesser Restoration', { class: 'Cleric' }));
    const three = levelUp(two, { cls: CLERIC, hp: 'average' }).sheet;
    expect(rows(three).map((s) => [s.name, s.alwaysPrepared])).toEqual([['Bless', true], ['Cure Wounds', true], ['Lesser Restoration', true], ['Spiritual Weapon', true]]);
    expect(fifthEditionPreparedMax(three).byClass).toMatchObject([{ prepared: 0 }]);
    expect(undoLastLevelUp(three)!.sheet).toEqual(two);
  });

  it('marks a spell the player picks at the same level-up', () => {
    const three = levelUp(twoWith(), { cls: CLERIC, hp: 'average', spells: [{ name: 'Spiritual Weapon', level: 2 }] }).sheet;
    expect(rows(three).filter((s) => s.name === 'Spiritual Weapon')).toEqual([expect.objectContaining({ class: 'Cleric', alwaysPrepared: true })]);
  });

  it("adds the cleric's own row beside another class's", () => {
    const two = { ...twoWith(spell('Lesser Restoration', { class: 'Bard' })) };
    const both = { ...two, level: 3, classes: [...two.classes!, { name: 'Bard', level: 1 }] } as FifthEditionCharacterData;
    const next = levelUp(both, { cls: CLERIC, hp: 'average', library: [{ ...WIZARD, name: 'Bard' }] }).sheet;
    expect(rows(next).filter((s) => s.name === 'Lesser Restoration').map((s) => [s.class, !!s.alwaysPrepared])).toEqual([['Bard', false], ['Cleric', true]]);
  });

  it('undo never touches another spell that has moved into the marked row\'s place', () => {
    const three = levelUp(twoWith(spell('Lesser Restoration', { class: 'Cleric' })), { cls: CLERIC, hp: 'average' }).sheet;
    const moved = { ...three, spellcasting: { ...three.spellcasting, spells: rows(three).filter((s) => s.name !== 'Bless') } } as FifthEditionCharacterData;
    const undone = undoLastLevelUp(moved)!;
    expect(named(undone.sheet, 'Cure Wounds')).toEqual(named(three, 'Cure Wounds'));
    expect(undone.kept).toContain('spellcasting.spells.2');
  });

  it("a land picked after a level-up gives that level's spells back with it", () => {
    const DRUID: LibraryClass = { name: 'Druid', source: 'srd', progression: progression('full', 2, { 1: ['Spellcasting'] }) };
    const four = sheet({
      class: 'Druid', level: 4, classes: [{ name: 'Druid', level: 4, subclass: 'Circle of the Land' }], hitDice: [{ class: 'Druid', die: 'd8', maximum: 4, remaining: 4 }],
      featuresAndTraits: [{ name: 'Circle Spells', description: '', origin: { kind: 'subclass', owner: 'Circle of the Land', level: 3 } }] as never,
      spellcasting: { class: 'Druid', ability: 'Wisdom', cantrips: [], spells: [spell('Call Lightning', { level: 3 })] },
    });
    const five = levelUp(four, { cls: DRUID, hp: 'average' }).sheet;
    const picked = pickChoice(five, [], { feature: 'subclass:circle of the land:circle spells', option: 'Forest' });
    expect(picked.ok).toBe(true);
    const forest = (picked as unknown as { sheet: FifthEditionCharacterData }).sheet;
    expect(rows(forest).map((s) => [s.name, !!s.alwaysPrepared])).toEqual([['Call Lightning', true], ['Barkskin', true], ['Spider Climb', true], ['Plant Growth', true]]);
    expect(rows(undoLastLevelUp(forest)!.sheet)).toEqual([spell('Call Lightning', { level: 3 }), expect.objectContaining({ name: 'Barkskin' }), expect.objectContaining({ name: 'Spider Climb' })]);
  });

  it("reads the instance's mapping first, and only the levelled class's features", () => {
    const mappings = [{ kind: 'subclass' as const, owner: 'life domain', name: 'domain spells', mapping: { alwaysSpells: [{ level: 1, spells: ['Sanctuary'] }] } }];
    const features = sheet().featuresAndTraits!;
    expect(alwaysPreparedSpells(features, { name: 'Cleric', subclass: 'Life Domain', level: 5, casterKind: 'full' }, mappings).map((s) => s.name)).toEqual(['Sanctuary']);
    expect(alwaysPreparedSpells(features, { name: 'Wizard', level: 5, casterKind: 'full' }, [])).toEqual([]);
  });

  it("gives a paladin's oath spells by the half caster's table", () => {
    const oath = [{ name: 'Oath Spells', origin: { kind: 'subclass', owner: 'Oath of Devotion', level: 3 } }];
    const spells = alwaysPreparedSpells(oath, { name: 'Paladin', subclass: 'Oath of Devotion', level: 5, casterKind: 'half' }, []);
    expect(spells.map((s) => [s.name, s.level])).toEqual([['Protection from Evil and Good', 1], ['Sanctuary', 1], ['Lesser Restoration', 2], ['Zone of Truth', 2]]);
  });
});
