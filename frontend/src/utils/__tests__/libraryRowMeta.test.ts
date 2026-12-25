// Added for Mistwarden on 2026-12-12.
import { describe, it, expect } from 'vitest';
import {
  ABILITY_SEPARATOR, CASTER_WORDS, classPrimary, featMeta, formatAbilities, prerequisiteText, separators, speciesSize, speciesSpecial,
} from '../libraryRowMeta';

describe('separators', () => {
  it('puts none in front of the first column', () => {
    expect(separators(['Medium', '30 ft', 'Darkvision'])).toEqual([false, true, true]);
  });

  it('puts none after the last value', () => {
    expect(separators(['Small', '25 ft', ''])).toEqual([false, true, false]);
    expect(separators(['Small', '', ''])).toEqual([false, false, false]);
  });

  it('puts none in front of an empty column', () => {
    expect(separators(['d8', '', 'Full caster'])).toEqual([false, false, true]);
    expect(separators(['', '', 'Full caster'])).toEqual([false, false, false]);
    expect(separators(['', '30 ft', 'Fly 50 ft'])).toEqual([false, false, true]);
  });

  it('has none for a single column or none', () => {
    expect(separators(['Requires STR 13'])).toEqual([false]);
    expect(separators([])).toEqual([]);
  });
});

describe('formatAbilities', () => {
  it('writes the codes round a thin-spaced middle dot', () => {
    expect(formatAbilities(['strength', 'charisma'])).toBe('STR · CHA');
    expect(ABILITY_SEPARATOR).toBe(' · ');
  });

  it('writes one ability alone, with no dot', () => {
    expect(formatAbilities(['wisdom'])).toBe('WIS');
  });

  it('writes each ability once, none for none', () => {
    expect(formatAbilities(['Dexterity', 'dexterity', 'wisdom'])).toBe('DEX · WIS');
    expect(formatAbilities([])).toBe('');
  });
});

describe('classPrimary', () => {
  const progression = { spellcastingAbility: undefined };
  it('knows the twelve SRD classes by name', () => {
    expect(classPrimary({ name: 'Paladin', source: 'srd', progression })).toBe('STR · CHA');
    expect(classPrimary({ name: 'wizard', source: 'srd', progression })).toBe('INT');
    expect(classPrimary({ name: 'Barbarian', source: 'srd', progression })).toBe('STR');
  });

  it('knows them by name from an imported book too', () => {
    expect(classPrimary({ name: 'Fighter', source: 'custom:tome', progression })).toBe(`STR${ABILITY_SEPARATOR}DEX`);
    expect(classPrimary({ name: 'Paladin', source: 'custom:tome', progression: { spellcastingAbility: 'wisdom' } })).toBe(`STR${ABILITY_SEPARATOR}CHA`);
  });

  it('falls back on the spellcasting ability for any other class, else leaves it empty', () => {
    expect(classPrimary({ name: 'Inventor', source: 'custom:tome', progression: { spellcastingAbility: 'intelligence' } })).toBe('INT');
    expect(classPrimary({ name: 'Brawler', source: 'custom', progression })).toBe('');
  });

  it('words the caster kinds', () => {
    expect(CASTER_WORDS).toEqual({ none: 'No spells', half: 'Half caster', 'half-up': 'Half caster, rounded up', full: 'Full caster', third: 'Third caster', pact: 'Pact magic' });
  });
});

describe('species', () => {
  it('shows the size as written, Medium for none', () => {
    expect(speciesSize('Small')).toBe('Small');
    expect(speciesSize('MEDIUM')).toBe('Medium');
    expect(speciesSize(undefined)).toBe('Medium');
    expect(speciesSize('')).toBe('Medium');
  });

  it('shows a movement from a trait’s text before a sense', () => {
    const traits = { traits: ['Darkvision', 'Flight'], darkvision: 60 };
    expect(speciesSpecial(traits, { Flight: 'You have a flying speed of 50 feet.' })).toBe('Fly 50 ft');
    expect(speciesSpecial({ traits: ['Amphibious'] }, { Amphibious: 'You have a swimming speed of 30 feet.' })).toBe('Swim 30 ft');
  });

  it('shows the first sense, else Darkvision from its range, else nothing', () => {
    expect(speciesSpecial({ traits: ['Keen Senses', 'Darkvision'] }, null)).toBe('Darkvision');
    expect(speciesSpecial({ traits: [], darkvision: 60 }, null)).toBe('Darkvision');
    expect(speciesSpecial({ traits: ['Lucky'] }, {})).toBe('');
  });
});

describe('feats', () => {
  it('reads a prerequisite as text', () => {
    expect(prerequisiteText('Strength 13 or higher')).toBe('Requires STR 13');
    expect(prerequisiteText('Proficiency with light armor')).toBe('Requires proficiency with light armor');
    expect(prerequisiteText('Dwarf')).toBe('Requires Dwarf');
    expect(prerequisiteText('Intelligence or Wisdom 13 or higher')).toBe('Requires INT or WIS 13');
    expect(prerequisiteText('Strength 13 or higher, Dexterity 13 or higher')).toBe('Requires STR 13, DEX 13');
    expect(prerequisiteText(undefined)).toBe('No prerequisite');
    expect(prerequisiteText('  ')).toBe('No prerequisite');
  });

  it('adds the score a half-feat raises', () => {
    expect(featMeta({ abilityBonus: { value: 1, from: ['intelligence', 'wisdom'] } })).toBe('No prerequisite · +1 INT or WIS');
    expect(featMeta({ prerequisite: 'Dexterity 13 or higher', abilityBonus: { value: 1, from: ['dexterity'] } })).toBe('Requires DEX 13 · +1 DEX');
    expect(featMeta({ prerequisite: 'Strength 13 or higher' })).toBe('Requires STR 13');
  });
});
