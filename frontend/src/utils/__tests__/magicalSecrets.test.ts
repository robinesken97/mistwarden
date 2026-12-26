// Added for Mistwarden on 2026-12-25.
/** Magical Secrets (bard 10, College of Lore 6): what the level-up offers, and that a spell of another class is a bard spell from then on. */
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { fifthEditionSpellSaveDC, spellIsToPrepare } from '@/utils/rules/fifthEdition';
import { castingClasses, isSpellOfClass, withSpellAbility } from '@/utils/rules/spellAbility';
import { learnOffers, levelUp, offerLine, pickedLesson, type LibraryClass, type LibrarySubclass } from '../levelUp';
import { buildCharacter, emptyBuilderState, previewBuild, type BuilderState } from '../characterBuilder';
import srd from '@/test/srdClasses.json';

const classes = srd as unknown as LibraryClass[];
const BARD = classes.find((c) => c.name === 'Bard')!;
const CLERIC = classes.find((c) => c.name === 'Cleric')!;
const LORE: LibrarySubclass = { name: 'College of Lore', className: 'Bard', source: 'srd', progression: { features: [{ level: 3, name: 'Cutting Words' }, { level: 6, name: 'Additional Magical Secrets' }] } };
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const bard = (level: number, more: object = {}) => ({
  characterName: 'Vela', race: 'Human', class: 'Bard', level, classes: [{ name: 'Bard', level, subclass: 'College of Lore' }], proficiencyBonus: 3, hp: { current: 30, maximum: 30, temporary: 0 },
  hitDice: [{ class: 'Bard', die: 'd8', maximum: level, remaining: level }], featuresAndTraits: [],
  stats: { strength: stat(10), dexterity: stat(14), constitution: stat(12), intelligence: stat(8), wisdom: stat(12), charisma: stat(18) },
  spellcasting: { class: 'Bard', ability: 'Charisma', spells: [] }, ...more,
}) as unknown as FifthEditionCharacterData;
const choices = { cls: BARD, subclasses: [LORE], hp: 'average' as const };
const fireball = { name: 'Fireball', level: 3 };

describe('Magical Secrets at a level-up', () => {
  it('offers two spells of any class, of a level the bard can cast then', () => {
    expect(learnOffers(bard(9), choices)).toEqual([{ feature: 'Magical Secrets', pick: { count: 2, level: 5, withinKnown: true } }]);
    expect(learnOffers(bard(5), choices)).toEqual([{ feature: 'Additional Magical Secrets', pick: { count: 2, level: 3, onTop: true } }]);
    expect(learnOffers(bard(8), choices)).toEqual([]);
    expect(offerLine('Magical Secrets', { count: 2, level: 5, withinKnown: true })).toBe('Magical Secrets: add 2 spells up to level 5, counted in the spells known');
    expect(offerLine('Additional Magical Secrets', { count: 2, level: 3, onTop: true })).toBe('Additional Magical Secrets: add 2 spells up to level 3, on top of the spells known');
  });

  it('gives a bard of another college nothing at 6th, and the bard\'s own two at 10th', () => {
    const other: LibrarySubclass = { name: 'College of Songs', className: 'Bard', source: 'custom', progression: { features: [{ level: 3, name: 'Opening Verse' }] } };
    const of = (level: number) => learnOffers(bard(level, { classes: [{ name: 'Bard', level, subclass: other.name }] }), { ...choices, subclasses: [other] }).map((o) => o.feature);
    expect(of(5)).toEqual([]);
    expect(of(9)).toEqual(['Magical Secrets']);
  });

  it('counts the bard\'s own table, not the slots of another class beside it', () => {
    const both = bard(12, { class: 'Bard 5 / Cleric 7', classes: [{ name: 'Bard', level: 5, subclass: 'College of Lore' }, { name: 'Cleric', level: 7 }] });
    expect(learnOffers(both, { ...choices, library: [BARD, CLERIC] })[0].pick).toEqual({ count: 2, level: 3, onTop: true });
  });

  it('takes a spell off the bard list for the lesson, two of them at most', () => {
    const offers = learnOffers(bard(9), choices);
    const spell = { level: 3, classes: ['Sorcerer', 'Wizard'] };
    expect(pickedLesson(offers, spell, 'Bard')).toEqual({ feature: 'Magical Secrets', room: true });
    expect(pickedLesson(offers, spell, 'Bard', [{ lesson: 'Magical Secrets' }, { lesson: 'Magical Secrets' }])).toMatchObject({ room: false });
    expect(pickedLesson(offers, { ...spell, level: 6 }, 'Bard')).toBeUndefined();
  });

  it('writes a bard spell: Charisma, the bard\'s DC, and nothing to prepare, also beside a class that prepares', () => {
    const { sheet } = levelUp(bard(9), { ...choices, spells: [fireball] });
    const row = sheet.spellcasting!.spells!.find((s) => s.name === 'Fireball')!;
    expect(row).toMatchObject({ level: 3, class: 'Bard' });
    // 8 + 4 + 4.
    expect(fifthEditionSpellSaveDC(withSpellAbility(sheet, row, ['Sorcerer', 'Wizard']))).toBe(16);
    const both = bard(12, { class: 'Bard 9 / Cleric 3', classes: [{ name: 'Bard', level: 9, subclass: 'College of Lore' }, { name: 'Cleric', level: 3 }], proficiencyBonus: 5 });
    const { sheet: mixed } = levelUp(both, { ...choices, library: [BARD, CLERIC], spells: [{ name: 'Flame Strike', level: 5 }] });
    const strike = mixed.spellcasting!.spells!.find((s) => s.name === 'Flame Strike')!;
    expect(castingClasses(mixed).map((c) => c.name)).toEqual(['Bard', 'Cleric']);
    // On the cleric list, and still the bard's.
    expect(isSpellOfClass(mixed, strike, 'Bard', ['Cleric'])).toBe(true);
    expect(withSpellAbility(mixed, strike, ['Cleric']).spellcasting!.ability).toBe('Charisma');
    expect(spellIsToPrepare(mixed, 'Bard', ['Cleric'])).toBe(false);
  });
});

describe('Magical Secrets for a bard built at a higher level', () => {
  const base = { strength: 8, dexterity: 14, constitution: 12, intelligence: 10, wisdom: 12, charisma: 16 };
  const built = (level: number, more: object = {}) => ({ ...emptyBuilderState(), name: 'Vela', cls: { name: 'Bard', id: 'b', level, hitDie: 8, subclass: 'College of Lore' }, base, ...more }) as BuilderState;
  const ctx = { cls: BARD, subclass: LORE, library: [BARD] };
  const offers = (level: number) => previewBuild(built(level), ctx).lessons.map((l) => [l.key, l.pick]);

  it('offers the college\'s two from 6th level and the bard\'s two from 10th, each up to the level it came with', () => {
    const lore = ['College of Lore:Additional Magical Secrets', { count: 2, level: 3, onTop: true }];
    const own = (key: string, level: number) => [`Bard:Magical Secrets${key}`, { count: 2, level, withinKnown: true }];
    expect(offers(5)).toEqual([]);
    expect(offers(6)).toEqual([lore]);
    expect(offers(10)).toEqual([lore, own('', 5)]);
    expect(offers(18)).toEqual([lore, own('', 5), own(':2', 7), own(':3', 9)]);
  });

  it('writes the spells picked as the bard\'s, beside the class\'s own', () => {
    const lessons = { 'College of Lore:Additional Magical Secrets': { spells: [fireball] }, 'Bard:Magical Secrets': { spells: [{ name: 'Flame Strike', level: 5 }] } };
    const sheet = buildCharacter({ featuresAndTraits: [], stats: {} } as never, built(10, { spells: [{ name: 'Sleep', level: 1 }], lessons }), ctx);
    expect(sheet.spellcasting!.spells!.map((s) => [s.name, s.level, s.class])).toEqual([['Sleep', 1, 'Bard'], ['Fireball', 3, 'Bard'], ['Flame Strike', 5, 'Bard']]);
    // A bard of 6th level has the college's two only.
    expect(buildCharacter({ featuresAndTraits: [], stats: {} } as never, built(6, { lessons }), ctx).spellcasting!.spells!.map((s) => s.name)).toEqual(['Fireball']);
  });
});
