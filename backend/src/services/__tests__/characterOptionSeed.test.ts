// Added for Mistwarden on 2026-12-06.
/**
 * The SRD character-option seed reads a species', a background's and a
 * feat's numbers and names from their own words, as Open5e serves them
 * (fixtures/open5eSrdCharacterOptions.json).
 */

import fixture from './fixtures/open5eSrdCharacterOptions.json';
import { transformBackground, transformFeat, transformSpecies, traitsFrom, type Open5eRace } from '../characterOptionSeed';

const race = (name: string) => (fixture.races as Open5eRace[]).find((r) => r.name === name)!;

describe('transformSpecies', () => {
  it('reads a species with its SRD subspecies only', () => {
    const elf = transformSpecies(race('Elf'));
    expect(elf.data).toMatchObject({
      size: 'Medium', speed: 30, darkvision: 60,
      abilityBonuses: [{ ability: 'dexterity', value: 2 }],
      skills: ['Perception'],
      languages: ['Common', 'Elvish'],
      traits: ['Darkvision', 'Keen Senses', 'Fey Ancestry', 'Trance'],
    });
    expect(elf.data.subspecies).toHaveLength(1);
    expect(elf.data.subspecies[0]).toMatchObject({
      name: 'High Elf',
      abilityBonuses: [{ ability: 'intelligence', value: 1 }],
      languageChoices: 1,
      proficiencies: ['Longsword, shortsword, shortbow, and longbow'],
      traits: ['Elf Weapon Training', 'Cantrip', 'Extra Language'],
    });
    expect(elf.featureTexts['Keen Senses']).toBe('You have proficiency in the Perception skill.');
    expect(elf.featureTexts['High Elf']).toMatch(/^As a high elf/);
  });

  it("stores a subrace's own darkvision", () => {
    const elf = race('Elf');
    const deep = { ...elf.subraces![0], name: 'Deep Elf', traits: '**_Superior Darkvision._** Your darkvision has a radius of 120 feet.' };
    expect(transformSpecies({ ...elf, subraces: [deep] }).data.subspecies[0].darkvision).toBe(120);
  });

  it("places Open5e's \"Other\" bonuses as choices, and reads skill and language choices", () => {
    const halfElf = transformSpecies(race('Half-Elf')).data;
    expect(halfElf.abilityBonuses).toEqual([{ ability: 'charisma', value: 2 }]);
    expect(halfElf.abilityChoices).toBe(2);
    expect(halfElf.skillChoices).toBe(2);
    expect(halfElf.languages).toEqual(['Common', 'Elvish']);
    expect(halfElf.languageChoices).toBe(1);
  });

  it('reads a trait written in bold without italics (Draconic Ancestry)', () => {
    const dragonborn = transformSpecies(race('Dragonborn'));
    expect(dragonborn.data.traits).toEqual(['Draconic Ancestry', 'Breath Weapon', 'Damage Resistance']);
    expect(dragonborn.data.darkvision).toBeUndefined();
    expect(traitsFrom('**_A._** one\n\n**B** two')).toEqual([['A', 'one'], ['B', 'two']]);
  });
});

describe('transformBackground and transformFeat', () => {
  it('reads the background', () => {
    const acolyte = transformBackground(fixture.backgrounds[0]);
    expect(acolyte.data).toMatchObject({ skills: ['Insight', 'Religion'], tools: [], languages: [], languageChoices: 2, gold: 15, feature: 'Shelter of the Faithful' });
    expect(acolyte.data.equipment).toEqual([
      'A holy symbol (a gift to you when you entered the priesthood)', 'A prayer book or prayer wheel', '5 sticks of incense',
      'Vestments', 'A set of common clothes', 'A pouch containing 15 gp',
    ]);
    expect(acolyte.featureTexts['Shelter of the Faithful']).toMatch(/^As an acolyte/);
  });

  it('reads the feat, its benefits as a list', () => {
    const grappler = transformFeat(fixture.feats[0]);
    expect(grappler.data.prerequisite).toBe('Strength 13 or higher');
    expect(grappler.description).toMatch(/benefits:\n- You have advantage/);
  });
});
