// Added for Mistwarden on 2026-12-12.
/**
 * A subclass that casts where its class does not (a third caster), and the
 * spells a feature lets a level-up learn. Names here are the SRD's or plain
 * placeholders: a book's subclasses belong to an instance's data.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { ASI_FEATURE, learnOffers, levelUp, pickedLesson, withSubclassCasting, type CasterKind, type ClassProgression, type LibraryClass, type LevelUpChoices, type LibrarySubclass } from '../levelUp';
import { THIRD_CASTER_SPELL_SLOTS } from '../rules/fifthEdition';

const progression = (hitDie: number, casterKind: CasterKind, subclassLevel: number, features: Record<number, string[]> = {}, extra: Partial<ClassProgression> = {}): ClassProgression => ({
  hitDie, savingThrows: [], casterKind, subclassLevel,
  levels: Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] })),
  ...extra,
});

const FIGHTER: LibraryClass = { name: 'Fighter', source: 'srd', progression: progression(10, 'none', 3, { 4: [ASI_FEATURE] }) };
const WIZARD: LibraryClass = { name: 'Wizard', source: 'srd', progression: progression(6, 'full', 2, {}, { spellcastingAbility: 'intelligence' }) };
// A placeholder third caster: the counts per class level are the subclass's own table.
const ARCANE_FIGHTER: LibrarySubclass = {
  name: 'Arcane Fighter', source: 'custom:test',
  progression: {
    features: [{ level: 3, name: 'Spellcasting' }],
    spellcasting: {
      casterKind: 'third', spellcastingAbility: 'intelligence',
      levels: Array.from({ length: 20 }, (_, i) => (i < 2 ? {} : { cantripsKnown: i < 9 ? 2 : 3, spellsKnown: i + 1 })),
    },
  },
};

const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });
const sheet = (level: number, over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData => ({
  characterName: 'Test', class: 'Fighter', level, classes: [{ name: 'Fighter', level, ...(level >= 3 ? { subclass: 'Arcane Fighter' } : {}) }], race: 'Human', proficiencyBonus: 2,
  stats: { strength: score(16), dexterity: score(14), constitution: score(14), intelligence: score(14), wisdom: score(12), charisma: score(10) },
  savingThrows: {} as never, hp: { maximum: 30, current: 30, temporary: 0 },
  hitDice: [{ class: 'Fighter', die: 'd10', maximum: level, remaining: level }],
  featuresAndTraits: [],
  ...over,
});

const pickedSpellAbility = (...of: Parameters<typeof pickedLesson>) => pickedLesson(...of)?.ability;

describe('a subclass that casts (SUBC)', () => {
  it('leaves a class that casts alone, and a subclass without casting', () => {
    expect(withSubclassCasting(WIZARD, ARCANE_FIGHTER)).toBe(WIZARD);
    expect(withSubclassCasting(FIGHTER, { ...ARCANE_FIGHTER, progression: { features: [] } })).toBe(FIGHTER);
    expect(withSubclassCasting(FIGHTER, undefined)).toBe(FIGHTER);
  });

  it('gives a fighter slots, ability and spells known from the third-caster table when the subclass is chosen', () => {
    const { sheet: after } = levelUp(sheet(2), { cls: FIGHTER, subclass: ARCANE_FIGHTER, hp: 'average' });
    expect(after.classes).toEqual([{ name: 'Fighter', level: 3, subclass: 'Arcane Fighter' }]);
    expect(after.spellcasting?.slots?.['1']).toEqual({ total: THIRD_CASTER_SPELL_SLOTS[2][0], expended: 0 });
    expect(after.spellcasting?.slots?.['2']).toEqual({ total: 0, expended: 0 });
    expect(after.spellcasting).toMatchObject({ class: 'Fighter', ability: 'Intelligence' });
  });

  it('reads the subclass the sheet has on later levels, and the table follows the class level', () => {
    const third = levelUp(sheet(2), { cls: FIGHTER, subclass: ARCANE_FIGHTER, hp: 'average' }).sheet;
    const seventh = levelUp(sheet(6, { spellcasting: third.spellcasting }), { cls: FIGHTER, subclasses: [ARCANE_FIGHTER], hp: 'average' }).sheet;
    expect(seventh.spellcasting?.slots?.['1']?.total).toBe(THIRD_CASTER_SPELL_SLOTS[6][0]);
    expect(seventh.spellcasting?.slots?.['2']?.total).toBe(THIRD_CASTER_SPELL_SLOTS[6][1]);
    // Without the subclass row the class is a non-caster and the slots are left as they were.
    const without = levelUp(sheet(6, { spellcasting: third.spellcasting }), { cls: FIGHTER, hp: 'average' }).sheet;
    expect(without.spellcasting?.slots?.['2']).toEqual(third.spellcasting?.slots?.['2']);
  });

  it('shows the spell counts of the subclass table in the preview, and counts a third of the level beside another caster', () => {
    const preview = withSubclassCasting(FIGHTER, ARCANE_FIGHTER).progression.levels[6];
    expect(preview).toMatchObject({ cantripsKnown: 2, spellsKnown: 7 });
    const multi = sheet(9, { class: 'Fighter 6 / Wizard 3', classes: [{ name: 'Fighter', level: 6, subclass: 'Arcane Fighter' }, { name: 'Wizard', level: 3 }], hitDice: [{ class: 'Fighter', die: 'd10', maximum: 6, remaining: 6 }, { class: 'Wizard', die: 'd6', maximum: 3, remaining: 3 }] });
    const { sheet: after } = levelUp(multi, { cls: WIZARD, hp: 'average', library: [FIGHTER, WIZARD], subclasses: [ARCANE_FIGHTER] });
    // Multiclass table: wizard 4 + fighter 6 / 3 = 6.
    expect(after.spellcasting?.slots?.['3']?.total).toBe(3);
    expect(after.spellcasting?.slots?.['4']?.total).toBe(0);
    expect(levelUp(multi, { cls: WIZARD, hp: 'average', library: [FIGHTER, WIZARD] }).sheet.spellcasting?.slots?.['3']?.total).toBe(0);
  });
});

describe('spells a feature lets a level-up learn (CAN)', () => {
  const DRUID: LibraryClass = { name: 'Druid', source: 'srd', progression: progression(8, 'full', 2, {}, { spellcastingAbility: 'wisdom' }) };
  const LAND: LibrarySubclass = { name: 'Circle of the Land', source: 'srd', progression: { features: [{ level: 2, name: 'Bonus Cantrip' }, { level: 2, name: 'Natural Recovery' }] } };
  const druid = (level: number) => sheet(level, {
    class: 'Druid', classes: [{ name: 'Druid', level }], hitDice: [{ class: 'Druid', die: 'd8', maximum: level, remaining: level }],
    spellcasting: { class: 'Druid', ability: 'Wisdom', cantrips: ['Druidcraft'], slots: { '1': { total: 2, expended: 0 } } as never, spells: [] },
  });

  it('offers a pick from the SRD mapping when the feature is gained', () => {
    expect(learnOffers(druid(1), { cls: DRUID, subclass: LAND, hp: 'average' })).toEqual([{ feature: 'Bonus Cantrip', pick: { count: 1, level: 0, list: 'druid' } }]);
  });
  it('offers nothing on a level without such a feature, or for one already held', () => {
    const held = druid(2);
    held.classes = [{ name: 'Druid', level: 2, subclass: 'Circle of the Land' }];
    expect(learnOffers(held, { cls: DRUID, subclass: LAND, hp: 'average' })).toEqual([]);
    expect(learnOffers(druid(3), { cls: DRUID, hp: 'average' })).toEqual([]);
  });
  it('reads an instance mapping before the SRD table, and adds the cantrips it gives outright', () => {
    const mappings = [{ kind: 'subclass', owner: 'circle of the land', name: 'bonus cantrip', mapping: { learn: { cantrips: ['Guidance', 'Druidcraft'], pick: { count: 2, level: 1 } } } }];
    const choices = { cls: DRUID, subclass: LAND, hp: 'average' as const, mappings };
    expect(learnOffers(druid(1), choices)).toEqual([{ feature: 'Bonus Cantrip', cantrips: ['Guidance', 'Druidcraft'], pick: { count: 2, level: 1 } }]);
    // Druidcraft is known already, so only Guidance is added; a cantrip the player chose too is not added twice.
    const learned = (given: LevelUpChoices) => { const s = levelUp(druid(1), given).sheet.spellcasting; return [s?.cantrips, s?.spells?.map((r) => [r.name, r.level, r.class])]; };
    expect(learned(choices)).toEqual([['Druidcraft'], [['Guidance', 0, 'Druid']]]);
    expect(learned({ ...choices, spells: [{ name: 'guidance', level: 0 }] })).toEqual([['Druidcraft'], [['guidance', 0, 'Druid']]]);
  });
  it('keeps the ability of the class a feat takes its spells from, but not for a spell of the levelled class\'s own list', () => {
    const mappings = [{ kind: 'feat', owner: 'borrowed prayers', name: 'borrowed prayers', mapping: { learn: { pick: { count: 2, level: 0, list: 'cleric' } } } }];
    const offers = learnOffers(sheet(3), { cls: FIGHTER, hp: 'average', feat: { name: 'Borrowed Prayers' }, mappings });
    expect(offers).toMatchObject([{ feature: 'Borrowed Prayers', ability: 'wis' }]);
    expect(pickedSpellAbility(offers, { level: 0, classes: ['Cleric', 'Wizard'] })).toBe('wis');
    expect(pickedSpellAbility(offers, { level: 0, classes: ['Cleric', 'Wizard'] }, 'Wizard')).toBeUndefined();
    expect(pickedSpellAbility(offers, { level: 0, classes: ['Wizard'] })).toBeUndefined();
    expect(pickedSpellAbility(offers, { level: 1, classes: ['Cleric'] })).toBeUndefined();
    const rows = levelUp(sheet(3), { cls: FIGHTER, hp: 'average', spells: [{ name: 'Guidance', level: 0, ability: 'wis' }] }).sheet.spellcasting?.spells;
    expect(rows).toEqual([{ name: 'Guidance', level: 0, ability: 'wis', prepared: false, ritual: false, concentration: false }]);
  });
  it('writes the library\'s ability on the spells of a class the SRD does not name', () => {
    const learn = (cls: LibraryClass, subclasses?: LibrarySubclass[]) => levelUp(sheet(6, { classes: [{ name: cls.name, level: 6, subclass: subclasses?.[0]?.name }] }), { cls, subclasses, hp: 'average', spells: [{ name: 'Shield', level: 1 }] }).sheet.spellcasting?.spells?.[0];
    expect(learn(FIGHTER, [ARCANE_FIGHTER])).toMatchObject({ class: 'Fighter', ability: 'int' });
    expect(learn(WIZARD)).not.toHaveProperty('ability');
  });
  it('adds nothing for a feature with no learn, and the SRD pick is left to the player', () => {
    expect(levelUp(druid(1), { cls: DRUID, subclass: LAND, hp: 'average' }).sheet.spellcasting?.cantrips).toEqual(['Druidcraft']);
  });
});
