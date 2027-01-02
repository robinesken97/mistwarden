// Added for Mistwarden on 2026-12-06.
/**
 * The character builder's engine. Option data is SRD 5.1's, as the seeds read
 * it from Open5e (backend services/characterOptionSeed.ts, classSeed.ts);
 * only what a test needs is filled in.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { BackgroundRow, FeatRow, SpeciesRow } from '@/types/characterOptions';
import {
  POINT_BUY_BUDGET, abilityTotals, asiLevels, backgroundSkillOptions, backgroundSkillPicks, buildCharacter, chosenImprovements, emptyBuilderState, finalScores, pointBuySpent, rollAbility, scoreParts, skillOrigins, speciesNumbers, spellsByLevel,
  previewBuild, traitUnder, withClassFields,
  type BuilderState,
} from '../characterBuilder';
import { onePerName } from '../onePerName';
import { fifthEditionArmorClass, fifthEditionSpellSaveDC } from '../rules/fifthEdition';
import { withSpellAbility } from '../rules/spellAbility';
import { resyncFeatures } from '../rules/effects';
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
  spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: {} }, acMode: 'computed', baseSpeed: 30, speedMode: 'computed',
} as unknown as FifthEditionCharacterData;

const state = (over: Partial<BuilderState>): BuilderState => ({ ...emptyBuilderState(), method: 'standard', base: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 }, ...over });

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

  it('places flexible species bonuses as +2 and +1, or as +1 to three', () => {
    const folk = speciesNumbers({ ...ELF, name: 'Lamplit', data: { ...ELF.data, abilityBonuses: [], subspecies: [], flexibleAbilities: true } }, undefined);
    expect(folk.flexibleAbilities).toBe(true);
    expect(abilityTotals(state({ speciesChoices: ['wisdom', 'dexterity'] }), folk)).toMatchObject({ wisdom: 12, dexterity: 15, strength: 15 });
    expect(abilityTotals(state({ flexibleSplit: 'three', speciesChoices: ['wisdom', 'dexterity', 'charisma'] }), folk)).toMatchObject({ wisdom: 11, dexterity: 15, charisma: 9 });
    // A pick not made yet adds nothing.
    expect(abilityTotals(state({ speciesChoices: [] }), folk)).toMatchObject({ strength: 15, dexterity: 14 });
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

  it('never counts a pick twice, outside its list, or one the character has from elsewhere; one past its count stays', () => {
    const picks = (backgroundSkills: string[], over: Partial<BuilderState> = {}) => backgroundSkillPicks(state({ backgroundSkills, ...over }), elf, LAMPLIGHTER);
    expect(picks(['Arcana', 'Arcana'])).toEqual(['Arcana']);
    expect(picks(['Arcana', 'Survival', 'Investigation'])).toEqual(['Arcana', 'Survival', 'Investigation']);
    expect(picks(['Stealth', 'Perception'])).toEqual([]);
    // A class pick made after jumping back wins; the background's select is free again.
    expect(picks(['Arcana', 'Survival'], { classSkills: ['Arcana'] })).toEqual(['Survival']);
    expect(backgroundSkillPicks(state({ backgroundSkills: ['Arcana'] }), elf, ACOLYTE)).toEqual([]);
  });

  it('counts the uses of a known species trait', () => {
    const kin = { ...ELF, data: { ...ELF.data, traits: ['Darkvision', 'Relentless Endurance'] } };
    const sheet = buildCharacter(STARTER, state({ species: { name: 'Elf', id: 'elf' } }), { species: kin });
    expect(sheet.featuresAndTraits).toEqual([
      { name: 'Darkvision', description: '', origin: { kind: 'species', owner: 'Elf', source: 'srd' } },
      { name: 'Relentless Endurance', description: '', uses: { max: 1, used: 0, recharge: 'long' }, origin: { kind: 'species', owner: 'Elf', source: 'srd' }, blocksMode: { uses: 'computed' } },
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

  it('starts Armor Class and speed following the sheet, with the SRD armor and shield read by name and worn', () => {
    const plain = buildCharacter(STARTER, choices, { species: ELF, background: ACOLYTE, cls: WIZARD, library: [WIZARD] });
    expect(plain).toMatchObject({ acMode: 'computed', armorClass: 13, baseSpeed: 30, speedMode: 'computed' });
    const armored = { ...WIZARD, progression: { ...WIZARD.progression, startingEquipment: [['Chain mail'], ['Shield']] } };
    const fighter = buildCharacter(STARTER, choices, { species: ELF, background: ACOLYTE, cls: armored, library: [armored] });
    const rows = fighter.inventory ?? [];
    expect(rows.find((r) => r.name === 'Chain mail')).toMatchObject({ armor: { kind: 'heavy', base: 16, strengthReq: 13 }, equipped: true });
    expect(rows.find((r) => r.name === 'Shield')).toMatchObject({ armor: { kind: 'shield', base: 2 }, equipped: true });
    // 16 for the chain mail, no Dexterity, 2 for the shield.
    expect(fighter).toMatchObject({ acMode: 'computed', armorClass: 18 });
    expect(fifthEditionArmorClass(fighter)).toMatchObject({ mode: 'computed', value: 18, incomplete: false });
  });

  it('keeps a typed Armor Class where the gear holds armor the SRD table does not name', () => {
    const magic = { ...WIZARD, progression: { ...WIZARD.progression, startingEquipment: [['Armor (plate)']] } };
    const sheet = buildCharacter(STARTER, choices, { species: ELF, background: ACOLYTE, cls: magic, library: [magic] });
    expect(sheet.acMode).toBe('manual');
    expect(fifthEditionArmorClass(sheet).mode).toBe('manual');
  });

  it('writes a level 1 character as plain values, its class recorded for the level-up', () => {
    const sheet = buildCharacter(STARTER, choices, { species: ELF, background: ACOLYTE, cls: WIZARD, library: [WIZARD] });
    // Every feature names its origin, so a re-sync of the new sheet finds nothing to do.
    expect(resyncFeatures(sheet, [], {})).toMatchObject({ changes: [], unmapped: [] });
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
      { name: 'Keen Senses', description: 'You have proficiency in the Perception skill.', origin: { kind: 'species', owner: 'Elf', source: 'srd' } },
      { name: 'Shelter of the Faithful', description: 'As an acolyte, you command respect.', origin: { kind: 'background', owner: 'Acolyte', source: 'srd' } },
      expect.objectContaining({ name: 'Arcane Recovery' }),
    ]));
    expect(sheet.spellcasting).toMatchObject({ class: 'Wizard', ability: 'Intelligence', cantrips: [], spells: [expect.objectContaining({ name: 'Fire Bolt', level: 0, class: 'Wizard' }), expect.objectContaining({ name: 'Magic Missile', librarySpellId: 'mm' })] });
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
    expect(sheet.featuresAndTraits).toContainEqual({ name: 'Keen Senses', description: 'See Elf in the character options.', origin: { kind: 'species', owner: 'Elf', source: 'custom:book' } });
  });

  it('leaves the class empty when the step was skipped', () => {
    const sheet = buildCharacter(STARTER, state({}), {});
    expect(sheet).toMatchObject({ class: '', level: 1, race: '', hitDice: [] });
    expect(sheet.classes).toBeUndefined();
  });
});

describe('rows of the same species name', () => {
  // A book row that only adds a subspecies: no size, speed, bonuses or traits of its own.
  const ADD_ON: SpeciesRow = {
    ...ELF, id: 'elf-addon', source: 'custom:book', featureTexts: { 'Forest Hide': 'You can try to hide in light foliage.' },
    data: { abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [], subspecies: [
      { name: 'Wood Folk', abilityBonuses: [{ ability: 'wisdom', value: 1 }], skills: [], languages: [], proficiencies: [], traits: ['Forest Hide'] },
      { name: 'High Elf', abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [] },
    ] },
  };

  it('merges an add-on row into the base: one entry, the base numbers, the union of subspecies', () => {
    const rows = onePerName([ADD_ON, HALF_ELF, ELF]);
    expect(rows.map((r) => r.id)).toEqual(['elf', 'half-elf']);
    const elf = rows[0];
    expect(elf.data.speed).toBe(30);
    expect(elf.data.traits).toEqual(ELF.data.traits);
    expect(elf.data.subspecies.map((s) => s.name)).toEqual(['High Elf', 'Wood Folk']);
    // The merged-in subspecies keeps its own numbers on top of the base's.
    expect(speciesNumbers(elf, 'Wood Folk').abilityBonuses).toEqual([{ ability: 'dexterity', value: 2 }, { ability: 'wisdom', value: 1 }]);
    expect(speciesNumbers(elf, 'Wood Folk').traits).toEqual(['Darkvision', 'Keen Senses', 'Forest Hide']);
  });

  it('writes a merged-in subspecies trait with the text rule of its own row', () => {
    const elf = onePerName([ELF, ADD_ON])[0];
    const sheet = buildCharacter(STARTER, state({ species: { name: 'Elf', id: 'elf', subspecies: 'Wood Folk' } }), { species: elf });
    const trait = (n: string) => sheet.featuresAndTraits?.flatMap((f) => (typeof f === 'string' || f.name !== n ? [] : [f.description]))[0];
    expect(trait('Keen Senses')).toBe('You have proficiency in the Perception skill.');
    // An imported book's text is pointed to, not copied into the sheet.
    expect(trait('Forest Hide')).toBe('See Elf in the character options.');
    // Each origin names the book that says it; the SRD too.
    const origin = (n: string) => sheet.featuresAndTraits?.flatMap((f) => (typeof f === 'string' || f.name !== n ? [] : [f.origin]))[0];
    expect(origin('Keen Senses')).toEqual({ kind: 'species', owner: 'Elf', source: 'srd' });
    expect(origin('Forest Hide')).toEqual({ kind: 'species', owner: 'Wood Folk', source: 'custom:book' });
  });

  it('writes the SRD text out where the base is a book this player may not read', () => {
    const closed: SpeciesRow = { ...ELF, id: 'elf-book', source: 'custom:book', description: null, featureTexts: null, data: { ...ELF.data, traits: [...ELF.data.traits, 'Book Trait'], subspecies: [] } };
    const [elf] = onePerName([ELF, closed]);
    expect(elf.id).toBe('elf-book');
    const sheet = buildCharacter(STARTER, state({ species: { name: 'Elf', id: 'elf-book' } }), { species: elf });
    const text = (n: string) => sheet.featuresAndTraits?.flatMap((f) => (typeof f === 'string' || f.name !== n ? [] : [f.description]))[0];
    expect(text('Keen Senses')).toBe('You have proficiency in the Perception skill.');
    expect(text('Book Trait')).toBe('See Elf in the character options.');
  });

  it('joins an imported subrace entry whose subraces replace the base bonuses', () => {
    const joined: SpeciesRow = { ...ADD_ON, data: { ...ADD_ON.data, subspecies: [{ ...ADD_ON.data.subspecies[0], name: 'Test Line', replacesAbilityBonuses: true }] } };
    const [elf] = onePerName([joined, ELF]);
    expect(speciesNumbers(elf, 'Test Line')).toMatchObject({ speed: 30, abilityBonuses: [{ ability: 'wisdom', value: 1 }] });
  });

  it('limits the species skill choices to their list only where every choice has one', () => {
    const listed = { skillChoices: 1, skillsFrom: ['Arcana', 'Nature'] };
    const folk = (sub: object): SpeciesRow => ({ ...ELF, data: { ...ELF.data, ...listed, subspecies: [{ ...ELF.data.subspecies[0], name: 'Sub', ...sub }] } });
    expect(speciesNumbers(folk({}), undefined).skillsFrom).toEqual(['Arcana', 'Nature']);
    expect(speciesNumbers(folk({ skillChoices: 1, skillsFrom: ['History'] }), 'Sub')).toMatchObject({ skillChoices: 2, skillsFrom: ['Arcana', 'Nature', 'History'] });
    expect(speciesNumbers(folk({ skillChoices: 1 }), 'Sub').skillsFrom).toBeUndefined();
    expect(speciesNumbers(HALF_ELF, undefined).skillsFrom).toBeUndefined();
  });

  it('leaves single rows untouched', () => {
    expect(onePerName([ELF, HALF_ELF])).toEqual([ELF, HALF_ELF]);
  });

  it('shows a trait under its group without the group name again', () => {
    expect(traitUnder('Hill Dwarf', 'Hill Dwarf: Ability Score Increase')).toBe('Ability Score Increase');
    expect(traitUnder('Hill Dwarf', 'Dwarven Toughness')).toBe('Dwarven Toughness');
  });
});

describe('a class without the builder fields', () => {
  const description = [
    '#### Hit Points', '', '- **Hit Dice:** 1d8 per rogue level', '',
    '#### Proficiencies', '', '- **Armor:** Light armor', '- **Weapons:** Simple weapons, hand crossbows', "- **Tools:** Thieves' tools",
    '- **Saving Throws:** Dexterity, Intelligence', '- **Skills:** Choose four from Acrobatics, Athletics, Deception, and Sleight of Hand', '',
    '#### Equipment', '', 'You start with the following equipment:', '', '- (*a*) a rapier or (*b*) a shortsword', '- your choice of leather armor or padded armor', '- two daggers',
  ].join('\n');
  it('reads proficiencies, skill choice and starting equipment from its text', () => {
    const cls = withClassFields({ ...WIZARD, progression: { ...WIZARD.progression, proficiencies: undefined, skillChoices: undefined, startingEquipment: undefined }, description });
    expect(cls.progression.proficiencies).toEqual({ armor: 'Light armor', weapons: 'Simple weapons, hand crossbows', tools: "Thieves' tools" });
    expect(cls.progression.skillChoices).toEqual({ count: 4, from: ['Acrobatics', 'Athletics', 'Deception', 'Sleight of Hand'] });
    expect(cls.progression.startingEquipment).toEqual([['Rapier', 'Shortsword'], ['Leather armor', 'Padded armor'], ['Two daggers']]);
  });
});

describe('improvements and feats', () => {
  const ASI = ['Ability Score Improvement'];
  const FIGHTER: LibraryClass = {
    name: 'Fighter', source: 'srd', featureTexts: {},
    progression: { hitDie: 10, savingThrows: ['strength', 'constitution'], casterKind: 'none', subclassLevel: 3, levels: levels({ 4: ASI, 6: ASI, 8: ASI, 12: ASI }) },
  };
  const GRAPPLER: FeatRow = { id: 'grappler', name: 'Grappler', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, data: { prerequisite: 'Strength 13' }, description: 'You hold on.', featureTexts: {} };
  const LAMPS: FeatRow = { ...GRAPPLER, id: 'lamps', name: 'Lamp Keeper', source: 'custom:book', data: { uses: { max: 3, recharge: 'long' } }, description: 'A text of a book.' };
  const feats = [GRAPPLER, LAMPS];
  const fighter = (level: number, over: Partial<BuilderState> = {}) => state({ cls: { name: 'Fighter', id: 'f', level, hitDie: 10 }, ...over });
  const two = { mode: 'one' as const, abilities: ['constitution' as const], feat: null };
  const numbers = speciesNumbers(undefined, undefined);

  it('takes the slots from the class\'s progression, up to the level', () => {
    expect(asiLevels(FIGHTER.progression, 3)).toEqual([]);
    expect(asiLevels(FIGHTER.progression, 8)).toEqual([4, 6, 8]);
    expect(asiLevels(undefined, 8)).toEqual([]);
  });

  it('counts a filled slot only, and none the class and level do not have', () => {
    const s = fighter(8, { improvements: { 4: two, 6: { mode: 'two', abilities: ['strength', ''], feat: null }, 8: { mode: 'feat', abilities: [], feat: { name: ' ' } } } });
    expect(chosenImprovements(s, FIGHTER.progression)).toEqual([{ level: 4, asi: { constitution: 2 } }]);
    expect(buildCharacter(STARTER, s, { cls: FIGHTER }).stats.constitution.score).toBe(15);
    expect(chosenImprovements({ ...s, cls: { ...s.cls!, level: 3 } }, FIGHTER.progression)).toEqual([]);
    expect(buildCharacter(STARTER, { ...s, cls: { ...s.cls!, level: 3 } }, { cls: FIGHTER }).stats.constitution.score).toBe(13);
    expect(chosenImprovements(s, WIZARD.progression)).toEqual([]);
  });

  it('carries an improvement into hit points, saves, skills and initiative, capped at 20', () => {
    const s = fighter(8, {
      base: { strength: 15, dexterity: 13, constitution: 14, intelligence: 12, wisdom: 11, charisma: 19 },
      improvements: { 4: two, 6: { mode: 'two', abilities: ['dexterity', 'wisdom'], feat: null }, 8: { mode: 'one', abilities: ['charisma'], feat: null } },
    });
    const sheet = buildCharacter(STARTER, s, { cls: FIGHTER });
    // 10 + 3, then seven levels of 6 + 3: the Constitution of level 4 counts for every level.
    expect(sheet.hp).toMatchObject({ maximum: 76, current: 76 });
    expect(sheet.savingThrows!.constitution.bonus).toBe(3 + 3);
    expect((sheet.skills as unknown as Record<string, { bonus: number }>).stealth.bonus).toBe(2);
    expect(sheet.initiative).toBe(2);
    expect(sheet.passivePerception).toBe(11);
    expect(sheet.stats.charisma).toEqual({ score: 20, modifier: 5 });
    expect(scoreParts(s, numbers, FIGHTER.progression, feats)).toMatchObject({ strength: [], constitution: [{ from: 'level 4', value: 2 }], charisma: [{ from: 'level 8', value: 1 }] });
    expect(finalScores(s, numbers, FIGHTER.progression, feats)).toEqual(Object.fromEntries(Object.entries(sheet.stats).map(([a, v]) => [a, v.score])));
  });

  it('writes feats with their uses, an imported one\'s text as a pointer', () => {
    const s = fighter(4, {
      improvements: { 4: { mode: 'feat', abilities: [], feat: { id: 'lamps', name: 'Lamp Keeper' } } },
      extraFeats: [{ id: 'grappler', name: 'Grappler' }, null, { name: 'Candle Friend', description: 'Moths like you.' }],
    });
    const { featuresAndTraits } = buildCharacter(STARTER, s, { cls: FIGHTER, feats });
    expect(featuresAndTraits).toEqual([
      { name: 'Grappler', description: 'You hold on.', origin: { kind: 'feat', owner: 'Grappler', source: 'srd' } },
      { name: 'Candle Friend', description: 'Moths like you.', origin: { kind: 'feat', owner: 'Candle Friend' } },
      // The level-up's feat: a library feat's uses are the library's, so computed.
      { name: 'Lamp Keeper', description: 'See Lamp Keeper in the character options.', uses: { max: 3, used: 0, recharge: 'long' }, origin: { kind: 'feat', owner: 'Lamp Keeper', source: 'custom:book' }, blocksMode: { uses: 'computed' } },
    ]);
    // A class of the player's own has no slots, the extra feats stay.
    expect(buildCharacter(STARTER, { ...s, cls: { name: 'Tinker', level: 4, hitDie: 8 } }, { feats }).featuresAndTraits).toHaveLength(2);
  });

  describe('that raise a score', () => {
    const HEARTY: FeatRow = { ...GRAPPLER, id: 'hearty', name: 'Hearty Supper', data: { abilityBonus: { value: 1, from: ['constitution'] } } };
    const WHISTLER: FeatRow = { ...GRAPPLER, id: 'whistler', name: 'Whistler', data: { abilityBonus: { value: 1, from: ['dexterity', 'charisma'] } } };
    const rows = [HEARTY, WHISTLER];
    const hearty = { id: 'hearty', name: 'Hearty Supper' };
    const whistler = (ability?: 'dexterity' | 'charisma' | 'wisdom') => ({ id: 'whistler', name: 'Whistler', ability });
    const at = (level: number, feat: BuilderState['extraFeats'][number]): BuilderState['improvements'] => ({ [level]: { mode: 'feat', abilities: [], feat } });
    const VARIANT: SpeciesRow = {
      ...ELF, id: 'folk', name: 'Folk',
      data: {
        ...HALF_ELF.data, abilityChoices: undefined, skillChoices: undefined, abilityBonuses: [{ ability: 'strength', value: 1 }, { ability: 'charisma', value: 1 }],
        subspecies: [{ name: 'Odd Folk', replacesAbilityBonuses: true, abilityBonuses: [], abilityChoices: 2, skills: [], skillChoices: 1, languages: [], proficiencies: [], traits: [], featChoices: 1 }],
      },
    };
    /** The sheet, whose scores must be those the ability cards show. */
    const built = (s: BuilderState, species?: SpeciesRow) => {
      const sheet = buildCharacter(STARTER, s, { cls: FIGHTER, feats: rows, species });
      const scores = Object.fromEntries(Object.entries(sheet.stats).map(([a, v]) => [a, v.score]));
      expect(finalScores(s, speciesNumbers(species, s.species?.subspecies), FIGHTER.progression, rows)).toEqual(scores);
      const parts = scoreParts(s, speciesNumbers(species, s.species?.subspecies), FIGHTER.progression, rows);
      expect(Object.fromEntries(Object.entries(parts).map(([a, list]) => [a, list.reduce((sum, p) => sum + p.value, s.base[a as keyof typeof s.base])]))).toEqual(scores);
      return sheet;
    };

    it('count the pick, and none unpicked, outside the feat\'s abilities or of a feat gone', () => {
      expect(built(fighter(4, { improvements: at(4, whistler('dexterity')) })).stats.dexterity.score).toBe(15);
      expect(built(fighter(1, { extraFeats: [whistler('charisma')] })).stats.charisma.score).toBe(9);
      for (const stale of [whistler(), whistler('wisdom'), { ...whistler('dexterity'), id: 'gone', name: 'Gone' }]) {
        expect(built(fighter(4, { improvements: at(4, stale), extraFeats: [stale] })).stats).toMatchObject({ dexterity: { score: 14 }, wisdom: { score: 10 }, charisma: { score: 8 } });
      }
    });

    it('stop at 20 and never lower a higher score', () => {
      const base = { ...state({}).base, dexterity: 19, constitution: 22 };
      const s = built(fighter(8, { base, extraFeats: [hearty, whistler('dexterity')], improvements: { ...at(4, whistler('dexterity')), ...at(8, hearty) } })).stats;
      expect(s).toMatchObject({ dexterity: { score: 20, modifier: 5 }, constitution: { score: 22 } });
    });

    it('give hit points for every level with Constitution, and the save', () => {
      // 13 → 14 at level 4, or from the start: 10 + 2, then seven levels of 6 + 2.
      for (const over of [{ improvements: at(4, hearty) }, { extraFeats: [hearty] }]) {
        const sheet = built(fighter(8, over));
        expect(sheet.hp).toMatchObject({ maximum: 68, current: 68 });
        expect(sheet.savingThrows!.constitution.bonus).toBe(2 + 3);
      }
      // An own class's hit points too.
      expect(buildCharacter(STARTER, state({ cls: { name: 'Tinker', level: 1, hitDie: 8 }, extraFeats: [hearty] }), { feats: rows }).hp!.maximum).toBe(10);
    });

    it('come from a species too, whose subspecies may replace its ability bonuses; another species drops them', () => {
      expect(speciesNumbers(VARIANT, undefined)).toMatchObject({ abilityBonuses: VARIANT.data.abilityBonuses, abilityChoices: undefined, featChoices: undefined });
      expect(speciesNumbers(VARIANT, 'Odd Folk')).toMatchObject({ abilityBonuses: [], abilityChoices: 2, skillChoices: 1, featChoices: 1 });
      const s = fighter(1, { species: { name: 'Folk', subspecies: 'Odd Folk' }, speciesChoices: ['strength', 'wisdom'], speciesFeats: [hearty, whistler('dexterity')] });
      const sheet = built(s, VARIANT);
      expect(sheet.stats).toMatchObject({ strength: { score: 16 }, dexterity: { score: 14 }, constitution: { score: 14 }, wisdom: { score: 11 }, charisma: { score: 8 } });
      expect(sheet.featuresAndTraits).toContainEqual({ name: 'Hearty Supper', description: 'You hold on.', origin: { kind: 'feat', owner: 'Hearty Supper', source: 'srd' } });
      const elf = built({ ...s, species: { name: 'Elf' } }, ELF);
      expect(elf.stats.constitution.score).toBe(13);
      expect(elf.featuresAndTraits!.map((f) => (f as { name: string }).name)).not.toContain('Hearty Supper');
    });
  });
});

describe('a spell lesson of the species or a feat', () => {
  const CLERIC: LibraryClass = { name: 'Cleric', source: 'srd', progression: { hitDie: 8, savingThrows: [], casterKind: 'full', spellcastingAbility: 'wisdom', subclassLevel: 3, levels: levels({}) } };
  const cleric = (over: Partial<BuilderState>) => state({
    species: { name: 'Elf', id: 'elf' }, cls: { name: 'Cleric', id: 'c', level: 1, hitDie: 8 },
    base: { strength: 8, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 16, charisma: 10 }, ...over,
  });
  const fireBolt = { name: 'Fire Bolt', level: 0, librarySpellId: 'fb' };
  const rowOf = (sheet: FifthEditionCharacterData) => sheet.spellcasting!.spells!.find((r) => r.name === 'Fire Bolt')!;

  it("stores a species cantrip as the species', with its own ability and under no class", () => {
    const s = cleric({ species: { name: 'Elf', id: 'elf', subspecies: 'High Elf' }, lessons: { 'High Elf:Cantrip': { spells: [fireBolt] } } });
    const ctx = { species: ELF, cls: CLERIC, library: [CLERIC] };
    expect(previewBuild(s, ctx).lessons).toEqual([expect.objectContaining({ key: 'High Elf:Cantrip', from: 'species', ability: 'int', pick: { count: 1, level: 0, list: 'wizard' } })]);
    const row = rowOf(buildCharacter(STARTER, s, ctx));
    expect(row).toMatchObject({ ability: 'int', level: 0 });
    expect(row.class).toBeUndefined();
  });

  it("casts a feat's cantrip with the ability of the list it is from, not the character's class", () => {
    const mappings = [{ kind: 'feat', owner: '*', name: 'test spark', mapping: { learn: { pick: { count: 1, level: 0, lists: ['bard', 'wizard'] } } } }];
    const s = cleric({ extraFeats: [{ name: 'Test Spark' }], lessons: { 'Test Spark:Test Spark': { list: 'wizard', spells: [fireBolt] } } });
    const sheet = buildCharacter(STARTER, s, { species: ELF, cls: CLERIC, library: [CLERIC], mappings });
    expect(rowOf(sheet).ability).toBe('int');
    // Level 1, INT 12: 8 + 2 + 1. The Cleric's own, WIS 16: 8 + 2 + 3.
    expect(fifthEditionSpellSaveDC(withSpellAbility(sheet, rowOf(sheet)))).toBe(11);
    expect(fifthEditionSpellSaveDC(sheet)).toBe(13);
  });

  it("writes a domain's spells as the campaign's library holds them: its link and concentration", () => {
    const cls: LibraryClass = { ...CLERIC, progression: { ...CLERIC.progression, levels: levels({ 1: ['Domain Spells'] }) } };
    const mappings = [{ kind: 'class', owner: 'Cleric', name: 'domain spells', mapping: { alwaysSpells: [{ level: 1, spells: ['Bless'] }] } }];
    const spellLibrary = [{ id: 'bless-id', name: 'Bless', level: 1, concentration: true }];
    const sheet = buildCharacter(STARTER, cleric({}), { cls, library: [cls], mappings, spellLibrary });
    expect(sheet.spellcasting!.spells!.find((r) => r.name === 'Bless')).toMatchObject({ alwaysPrepared: true, librarySpellId: 'bless-id', concentration: true });
  });

  it('teaches twice for a feat taken twice', () => {
    const mappings = [{ kind: 'feat', owner: '*', name: 'test spark', mapping: { learn: { pick: { count: 1, level: 0, list: 'wizard' } } } }];
    const s = cleric({ extraFeats: [{ name: 'Test Spark' }, { name: 'Test Spark' }], lessons: { 'Test Spark:Test Spark': { spells: [fireBolt] }, 'Test Spark:Test Spark:2': { spells: [{ name: 'Mage Hand', level: 0 }] } } });
    const ctx = { species: ELF, cls: CLERIC, library: [CLERIC], mappings };
    expect(previewBuild(s, ctx).lessons.map((l) => l.key)).toEqual(['Test Spark:Test Spark', 'Test Spark:Test Spark:2']);
    expect(buildCharacter(STARTER, s, ctx).spellcasting!.spells!.map((r) => r.name)).toEqual(['Fire Bolt', 'Mage Hand']);
  });

  it("keeps the lesson's row where the class picked the same cantrip", () => {
    const s = cleric({ species: { name: 'Elf', id: 'elf', subspecies: 'High Elf' }, spells: [fireBolt], lessons: { 'High Elf:Cantrip': { spells: [fireBolt] } } });
    const rows = buildCharacter(STARTER, s, { species: ELF, cls: CLERIC, library: [CLERIC] }).spellcasting!.spells!.filter((r) => r.name === 'Fire Bolt');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ability: 'int' });
    expect(rows[0].class).toBeUndefined();
  });
});

describe('spells', () => {
  const spells = [{ name: 'Sleep', level: 1 }, { name: 'Light', level: 0 }, { name: 'Web', level: 2 }, { name: 'Alarm', level: 1 }];

  it('groups by level, alphabetical inside', () => {
    expect(spellsByLevel(spells).map((g) => [g.level, g.spells.map((s) => s.name)])).toEqual([[0, ['Light']], [1, ['Alarm', 'Sleep']], [2, ['Web']]]);
  });

  it('keeps a description of the player\'s own, with and without a library class', () => {
    const s = state({ cls: { name: 'Wizard', id: 'w', level: 1, hitDie: 6 }, spells: [{ name: 'Light', level: 0 }, { name: 'Glimmer', level: 0, description: 'Faint.' }, { name: 'Kettle', level: 1, description: 'Boils.' }] });
    for (const sheet of [buildCharacter(STARTER, s, { cls: WIZARD }), buildCharacter(STARTER, s, {})]) {
      // A cantrip of a class is a row with the class; without one it stays a name.
      const light = sheet.spellcasting!.spells!.some((r) => r.class) ? [expect.objectContaining({ name: 'Light', level: 0, class: 'Wizard' })] : [];
      expect(sheet.spellcasting!.cantrips).toEqual(light.length ? [] : ['Light']);
      expect(sheet.spellcasting!.spells).toEqual([...light, expect.objectContaining({ name: 'Glimmer', level: 0, description: 'Faint.' }), expect.objectContaining({ name: 'Kettle', level: 1, description: 'Boils.' })]);
    }
  });
});

describe("a variant's traits and a background's feat", () => {
  const variant: SpeciesRow = {
    ...HALF_ELF,
    data: { ...HALF_ELF.data, traits: ['Fey Ancestry', 'Skill Versatility'], subspecies: [
      { name: 'Variant Half-Elf', abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: ['Half-Elf Variant'], replacesTraits: ['Skill Versatility'] },
    ] },
  };

  it('puts the variant trait in the place of the one it names, with its skill picks', () => {
    expect(speciesNumbers(variant, 'Variant Half-Elf')).toMatchObject({ traits: ['Fey Ancestry', 'Half-Elf Variant'], skillChoices: undefined });
    expect(speciesNumbers(variant, undefined)).toMatchObject({ traits: ['Fey Ancestry', 'Skill Versatility'], skillChoices: 2 });
    const sheet = buildCharacter(STARTER, state({ species: { name: 'Half-Elf', id: 'half-elf', subspecies: 'Variant Half-Elf' } }), { species: variant });
    expect(sheet.featuresAndTraits).toMatchObject([
      { name: 'Fey Ancestry', origin: { kind: 'species', owner: 'Half-Elf' } },
      { name: 'Half-Elf Variant', origin: { kind: 'species', owner: 'Variant Half-Elf' } },
    ]);
  });

  it("takes the species' sight where the variant gives up Darkvision, and keeps the variant's own", () => {
    const trading = (over: object): SpeciesRow => ({ ...ELF, data: { ...ELF.data, subspecies: [{ name: 'Variant Elf', abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [], ...over }] } });
    expect(speciesNumbers(trading({ replacesTraits: ['Darkvision'] }), 'Variant Elf').darkvision).toBeUndefined();
    expect(speciesNumbers(trading({ replacesTraits: ['Darkvision'], darkvision: 120 }), 'Variant Elf').darkvision).toBe(120);
    expect(speciesNumbers(trading({ replacesTraits: ['Keen Senses'] }), 'Variant Elf').darkvision).toBe(60);
  });

  it('gives the feat the background names, once', () => {
    const background: BackgroundRow = { ...ACOLYTE, data: { ...ACOLYTE.data, feature: undefined, feat: 'Reed Initiate' } };
    const feats = (over: Partial<BuilderState>) => buildCharacter(STARTER, state({ background: { name: 'Acolyte', id: 'acolyte' }, ...over }), { background })
      .featuresAndTraits!.map((f) => (typeof f === 'string' ? f : f.name));
    expect(feats({})).toEqual(['Reed Initiate']);
    expect(feats({ extraFeats: [{ name: 'reed initiate' }] })).toEqual(['reed initiate']);
  });
});
