// Added for Mistwarden on 2026-12-06.
/**
 * The character builder's engine. Option data is SRD 5.1's, as the seeds read
 * it from Open5e (backend services/characterOptionSeed.ts, classSeed.ts);
 * only what a test needs is filled in.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { BackgroundRow, SpeciesRow } from '@/types/characterOptions';
import {
  POINT_BUY_BUDGET, abilityTotals, backgroundSkillOptions, backgroundSkillPicks, buildCharacter, emptyBuilderState, pointBuySpent, rollAbility, skillOrigins, speciesNumbers,
  type BuilderState,
} from '../characterBuilder';
import { levelUp, type LibraryClass, type LibrarySubclass } from '../levelUp';

const ELF: SpeciesRow = {
  id: 'elf', name: 'Elf', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, description: '',
  data: {
    size: 'Medium', speed: 30, darkvision: 60, abilityBonuses: [{ ability: 'dexterity', value: 2 }], skills: ['Perception'],
    languages: ['Common', 'Elvish'], proficiencies: [], traits: ['Darkvision', 'Keen Senses'],
    subspecies: [{ name: 'High Elf', abilityBonuses: [{ ability: 'intelligence', value: 1 }], skills: [], languages: [], languageChoices: 1, proficiencies: ['Longsword, shortsword, shortbow, and longbow'], traits: ['Cantrip'] }],
  },
  featureTexts: { 'Keen Senses': 'You have proficiency in the Perception skill.' },
};
const HALF_ELF: SpeciesRow = {
  ...ELF, id: 'half-elf', name: 'Half-Elf',
  data: { abilityBonuses: [{ ability: 'charisma', value: 2 }], abilityChoices: 2, skills: [], skillChoices: 2, languages: ['Common', 'Elvish'], languageChoices: 1, proficiencies: [], traits: [], subspecies: [] },
};
const ACOLYTE: BackgroundRow = {
  id: 'acolyte', name: 'Acolyte', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, description: '',
  data: { skills: ['Insight', 'Religion'], tools: [], languages: [], languageChoices: 2, equipment: ['A holy symbol', 'Vestments', 'A pouch containing 15 gp'], gold: 15, feature: 'Shelter of the Faithful' },
  featureTexts: { 'Shelter of the Faithful': 'As an acolyte, you command respect.' },
};
const levels = (features: Record<number, string[]>, extra: Record<number, object> = {}) =>
  Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [], ...(extra[i + 1] ?? {}) }));
const WIZARD: LibraryClass = {
  name: 'Wizard', source: 'srd',
  progression: {
    hitDie: 6, savingThrows: ['intelligence', 'wisdom'], casterKind: 'full', spellcastingAbility: 'intelligence', subclassLevel: 2,
    levels: levels({ 1: ['Spellcasting', 'Arcane Recovery'], 2: ['Arcane Tradition'] }, { 1: { cantripsKnown: 3 } }),
    skillChoices: { count: 2, from: ['Arcana', 'History', 'Insight', 'Investigation', 'Medicine', 'Religion'] },
    proficiencies: { weapons: 'Daggers, darts, slings, quarterstaffs, light crossbows' },
    startingEquipment: [['Quarterstaff', 'Dagger'], ['Component pouch', 'Arcane focus'], ['Spellbook']],
  },
  featureTexts: { 'Arcane Recovery': 'You have learned to regain some of your magical energy.' },
};
const EVOCATION: LibrarySubclass = { name: 'School of Evocation', source: 'srd', progression: { features: [{ level: 2, name: 'Sculpt Spells' }] }, featureTexts: {} };

// The server's blank 5E sheet, as far as the builder reads it.
const STARTER = {
  characterName: 'New Character', class: 'Fighter', level: 1, race: 'Human', proficiencyBonus: 2,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])),
  hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [{ class: 'Fighter', die: 'd10', maximum: 1, remaining: 1 }],
  currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [],
  spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: {} },
} as unknown as FifthEditionCharacterData;

const state = (over: Partial<BuilderState>): BuilderState => ({ ...emptyBuilderState(), ...over });

describe('ability scores', () => {
  it('costs a point buy as the SRD does, and refuses a score outside 8–15', () => {
    expect(pointBuySpent({ strength: 8, dexterity: 14, constitution: 13, intelligence: 15, wisdom: 12, charisma: 10 })).toBe(0 + 7 + 5 + 9 + 4 + 2);
    expect(pointBuySpent({ strength: 15, dexterity: 15, constitution: 15, intelligence: 8, wisdom: 8, charisma: 8 })).toBe(POINT_BUY_BUDGET);
    expect(pointBuySpent({ strength: 16, dexterity: 8, constitution: 8, intelligence: 8, wisdom: 8, charisma: 8 })).toBe(Infinity);
  });

  it('rolls 4d6 and drops the lowest', () => {
    const dice = [0.99, 0, 0.5, 0.2]; // 6, 1, 4, 2
    expect(rollAbility(() => dice.shift()!)).toBe(12);
  });

  it('adds the species, subspecies, placed +1s and extras; a custom origin replaces the species bonus', () => {
    const elf = speciesNumbers(ELF, 'High Elf');
    expect(abilityTotals(state({ abilityExtras: [{ ability: 'constitution', value: 1, source: 'A blessing' }] }), elf))
      .toMatchObject({ dexterity: 16, intelligence: 13, constitution: 14 });
    const halfElf = speciesNumbers(HALF_ELF, undefined);
    expect(abilityTotals(state({ speciesChoices: ['strength', 'wisdom', 'dexterity'] }), halfElf))
      .toMatchObject({ charisma: 10, strength: 16, wisdom: 11, dexterity: 14 });
    expect(abilityTotals(state({ customOrigin: { strength: 2, constitution: 1 } }), elf)).toMatchObject({ strength: 17, constitution: 14, dexterity: 14 });
  });

  it('keeps each skill with its first origin', () => {
    const origins = skillOrigins(state({ classSkills: ['Arcana', 'Insight'], extras: [{ name: 'Survival', kind: 'skill', source: 'Years outdoors' }] }), speciesNumbers(ELF, undefined), ACOLYTE);
    expect(Object.fromEntries(origins)).toEqual({ Insight: 'background', Religion: 'background', Perception: 'species', Arcana: 'class', Survival: 'extra' });
  });
});

// A background of our own whose skills are a choice, as a book's can be.
const LAMPLIGHTER: BackgroundRow = {
  ...ACOLYTE, id: 'lamplighter', name: 'Lamplighter',
  data: { skills: [], skillChoices: { count: 2, from: ['Arcana', 'Investigation', 'Perception', 'Survival'] }, tools: [], languages: [], equipment: [] },
};

describe("a background's skill choice", () => {
  const elf = speciesNumbers(ELF, undefined);

  it('offers its list, less what the character has and what the other select holds', () => {
    const picked = state({ backgroundSkills: ['Arcana', ''] });
    // The elf has Perception already; Arcana is in the first select.
    expect(backgroundSkillOptions(picked, elf, LAMPLIGHTER, 1)).toEqual(['Investigation', 'Survival']);
    expect(backgroundSkillOptions(picked, elf, LAMPLIGHTER, 0)).toEqual(['Arcana', 'Investigation', 'Survival']);
  });

  it('offers any skill without a list', () => {
    const any = { ...LAMPLIGHTER, data: { ...LAMPLIGHTER.data, skillChoices: { count: 1 } } };
    expect(backgroundSkillOptions(state({}), elf, any, 0)).toHaveLength(17);
  });

  it('marks the picks proficient with the background as their origin', () => {
    const origins = skillOrigins(state({ backgroundSkills: ['Survival', 'Arcana'] }), elf, LAMPLIGHTER);
    expect(Object.fromEntries(origins)).toEqual({ Survival: 'background', Arcana: 'background', Perception: 'species' });
  });

  it('never counts a pick twice, past its count, outside its list, or one the character has from elsewhere', () => {
    const picks = (backgroundSkills: string[], over: Partial<BuilderState> = {}) => backgroundSkillPicks(state({ backgroundSkills, ...over }), elf, LAMPLIGHTER);
    expect(picks(['Arcana', 'Arcana'])).toEqual(['Arcana']);
    expect(picks(['Arcana', 'Survival', 'Investigation'])).toEqual(['Arcana', 'Survival']);
    expect(picks(['Stealth', 'Perception'])).toEqual([]);
    // A class pick made after jumping back wins; the background's select is free again.
    expect(picks(['Arcana', 'Survival'], { classSkills: ['Arcana'] })).toEqual(['Survival']);
    expect(backgroundSkillPicks(state({ backgroundSkills: ['Arcana'] }), elf, ACOLYTE)).toEqual([]);
  });

  it('counts the uses of a known species trait', () => {
    const kin = { ...ELF, data: { ...ELF.data, traits: ['Darkvision', 'Relentless Endurance'] } };
    const sheet = buildCharacter(STARTER, state({ species: { name: 'Elf', id: 'elf' } }), { species: kin });
    expect(sheet.featuresAndTraits).toEqual([
      { name: 'Darkvision', description: '' },
      { name: 'Relentless Endurance', description: '', uses: { max: 1, used: 0, recharge: 'long' } },
    ]);
  });

  it('writes the picks to the sheet as proficient skills', () => {
    const sheet = buildCharacter(STARTER, state({ background: { name: 'Lamplighter', id: 'lamplighter' }, backgroundSkills: ['Investigation', 'Survival'] }), { background: LAMPLIGHTER });
    expect(sheet.skills).toMatchObject({ investigation: { proficient: true }, survival: { proficient: true }, arcana: { proficient: false } });
  });
});

describe('buildCharacter', () => {
  const choices = state({
    species: { name: 'Elf', id: 'elf', subspecies: 'High Elf' },
    cls: { name: 'Wizard', id: 'wizard', level: 1, hitDie: 6 },
    background: { name: 'Acolyte', id: 'acolyte' },
    base: { strength: 8, dexterity: 14, constitution: 13, intelligence: 15, wisdom: 12, charisma: 10 },
    classSkills: ['Arcana', 'History'],
    languages: ['Draconic', 'Dwarvish', 'Giant'],
    equipmentChoices: [1],
    items: [{ name: 'Rope', quantity: 1, libraryItemId: 'rope' }],
    spells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Magic Missile', level: 1, librarySpellId: 'mm' }],
    name: '  Ilsa  ',
  });

  it('writes a level 1 character as plain values, its class recorded for the level-up', () => {
    const sheet = buildCharacter(STARTER, choices, { species: ELF, background: ACOLYTE, cls: WIZARD, library: [WIZARD] });
    expect(sheet).toMatchObject({
      characterName: 'Ilsa', race: 'High Elf', background: 'Acolyte', class: 'Wizard', level: 1, classes: [{ name: 'Wizard', level: 1 }],
      proficiencyBonus: 2, speed: 30, darkvisionFeet: 60,
      stats: { dexterity: { score: 16, modifier: 3 }, intelligence: { score: 16, modifier: 3 } },
      // A d6 at its maximum plus Constitution +1.
      hp: { maximum: 7, current: 7 }, hitDice: [{ class: 'Wizard', die: 'd6', maximum: 1, remaining: 1 }],
      currency: { gp: 15 },
    });
    expect(sheet.levelUps).toBeUndefined();
    expect(sheet.savingThrows).toMatchObject({ intelligence: { proficient: true, bonus: 5 }, strength: { proficient: false, bonus: -1 } });
    expect(sheet.skills).toMatchObject({ arcana: { proficient: true, bonus: 5 }, insight: { proficient: true, bonus: 3 }, perception: { proficient: true, bonus: 3 }, stealth: { proficient: false, bonus: 3 } });
    expect(sheet.passivePerception).toBe(13);
    expect(sheet.initiative).toBe(3);
    expect(sheet.inventory?.map((i) => i.name)).toEqual(['Dagger', 'Component pouch', 'Spellbook', 'A holy symbol', 'Vestments', 'Rope']);
    expect(sheet.proficienciesAndLanguages).toEqual(expect.arrayContaining(['Daggers', 'Light crossbows', 'Longsword, shortsword, shortbow, and longbow', 'Common', 'Elvish', 'Draconic']));
    expect(sheet.featuresAndTraits).toEqual(expect.arrayContaining([
      { name: 'Keen Senses', description: 'You have proficiency in the Perception skill.' },
      { name: 'Shelter of the Faithful', description: 'As an acolyte, you command respect.' },
      expect.objectContaining({ name: 'Arcane Recovery' }),
    ]));
    expect(sheet.spellcasting).toMatchObject({ class: 'Wizard', ability: 'Intelligence', cantrips: ['Fire Bolt'], spells: [expect.objectContaining({ name: 'Magic Missile', librarySpellId: 'mm' })] });
    expect(sheet.spellcasting?.slots?.['1']).toEqual({ total: 2, expended: 0 });
  });

  it('builds a higher starting level through the level-up engine, and the next level-up builds on it', () => {
    const sheet = buildCharacter(STARTER, { ...choices, cls: { name: 'Wizard', id: 'wizard', level: 3, hitDie: 6, subclass: 'School of Evocation' } },
      { species: ELF, background: ACOLYTE, cls: WIZARD, subclass: EVOCATION, library: [WIZARD] });
    expect(sheet).toMatchObject({ level: 3, classes: [{ name: 'Wizard', level: 3, subclass: 'School of Evocation' }], hp: { maximum: 7 + 5 + 5 }, proficiencyBonus: 2, experiencePoints: 900 });
    expect(sheet.featuresAndTraits).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Sculpt Spells' })]));
    expect(levelUp(sheet, { cls: WIZARD, hp: 'average', library: [WIZARD] }).sheet).toMatchObject({ level: 4, classes: [{ name: 'Wizard', level: 4 }] });
  });

  it("writes a class, species and background of the player's own, and keeps an imported book's texts out of the sheet", () => {
    const imported: SpeciesRow = { ...ELF, source: 'custom:book' };
    const sheet = buildCharacter(STARTER, state({
      species: { name: 'Elf', id: 'elf' },
      cls: { name: 'Lamplighter', level: 2, hitDie: 8 },
      background: { name: 'Wick-trimmer' },
      base: { strength: 10, dexterity: 10, constitution: 14, intelligence: 10, wisdom: 10, charisma: 10 },
    }), { species: imported });
    expect(sheet).toMatchObject({ class: 'Lamplighter', level: 2, classes: [{ name: 'Lamplighter', level: 2 }], background: 'Wick-trimmer', hp: { maximum: 10 + 7 } });
    expect(sheet.featuresAndTraits).toContainEqual({ name: 'Keen Senses', description: 'See Elf in the character options.' });
  });

  it('leaves the class empty when the step was skipped', () => {
    const sheet = buildCharacter(STARTER, state({}), {});
    expect(sheet).toMatchObject({ class: '', level: 1, race: '', hitDice: [] });
    expect(sheet.classes).toBeUndefined();
  });
});
