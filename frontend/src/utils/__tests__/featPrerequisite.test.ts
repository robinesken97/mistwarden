// Added for Mistwarden on 2026-12-25.
import { describe, expect, it } from 'vitest';
import type { FeatRow } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { featStanding, prerequisiteMet } from '../featPrerequisite';
import { buildCharacter, emptyBuilderState } from '../characterBuilder';

const sheet = (data: Record<string, unknown> = {}): FifthEditionCharacterData => ({
  race: 'High Elf', stats: { strength: { score: 12, modifier: 1 }, dexterity: { score: 14, modifier: 2 } }, featuresAndTraits: [], ...data,
} as unknown as FifthEditionCharacterData);
const SPECIES = ['Elf', 'High Elf', 'Half-Elf', 'Dwarf'];
const feat = (name: string, prerequisite?: string, description: string | null = 'Text.'): FeatRow => ({
  id: 'f', name, source: 'custom', gameSystem: 'FIFTH_EDITION', campaignId: null, featureTexts: null, description, data: { prerequisite },
});

describe('prerequisiteMet', () => {
  it('reads an ability score, one of several too', () => {
    expect(prerequisiteMet('Strength 13 or higher', sheet(), SPECIES)).toBe(false);
    expect(prerequisiteMet('Strength or Dexterity 13 or higher.', sheet(), SPECIES)).toBe(true);
    // What an item gives counts, as on the sheet (the stone's +2).
    const stone = { inventory: [{ name: 'Ioun Stone of Strength', quantity: 1, equipped: true, attuned: true, requiresAttunement: true }] };
    expect(prerequisiteMet('Strength 13 or higher', sheet(stone), SPECIES)).toBe(true);
  });

  it('reads proficiencies and spellcasting', () => {
    const armed = sheet({ proficiencies: { armor: 'Light armor, medium armor', weapons: 'Simple weapons, martial weapons', tools: '', languages: '' } });
    expect(prerequisiteMet('Proficiency with medium armor', armed, SPECIES)).toBe(true);
    expect(prerequisiteMet('Proficiency with heavy armor', armed, SPECIES)).toBe(false);
    expect(prerequisiteMet('Proficiency with a martial weapon', armed, SPECIES)).toBe(true);
    expect(prerequisiteMet('The ability to cast at least one spell', armed, SPECIES)).toBe(false);
    expect(prerequisiteMet('The ability to cast at least one spell', sheet({ spellcasting: { cantrips: ['Light'] } }), SPECIES)).toBe(true);
  });

  it('reads species the library knows, and nothing else', () => {
    expect(prerequisiteMet('Elf', sheet(), SPECIES)).toBe(true);
    expect(prerequisiteMet('Dwarf or Half-Elf', sheet(), SPECIES)).toBe(false);
    expect(prerequisiteMet('Elf', sheet({ race: 'Half-Elf' }), SPECIES)).toBe(false);
    expect(prerequisiteMet('A heart of stone', sheet(), SPECIES)).toBeUndefined();
  });
});

it('reads the armor a Fighter 1 of the builder has', () => {
  // The SRD Fighter's proficiencies, as the class import reads them.
  const cls = { name: 'Fighter', source: 'srd', description: null, progression: { hitDie: 10, savingThrows: ['strength', 'constitution'] as const, casterKind: 'none' as const, subclassLevel: 3,
    levels: Array.from({ length: 20 }, () => ({ features: [] })), proficiencies: { armor: 'All armor, shields', weapons: 'Simple weapons, martial weapons' } } };
  const sheet = buildCharacter({ proficienciesAndLanguages: [], featuresAndTraits: [], inventory: [], hp: { maximum: 10, current: 10, temporary: 0 } } as unknown as FifthEditionCharacterData, { ...emptyBuilderState(), cls: { name: 'Fighter', level: 1 } } as never, { cls: cls as never, library: [cls as never] });
  expect(prerequisiteMet('Proficiency with heavy armor', sheet, [])).toBe(true);
});

describe('featStanding', () => {
  const taken = sheet({ featuresAndTraits: [{ name: 'Test Feat', source: 'srd', origin: { kind: 'feat', owner: 'Test Feat' } }] });

  it('marks a feat taken before, choosable again only where its text says so', () => {
    expect(featStanding(feat('Test Feat'), taken, SPECIES)).toMatchObject({ taken: true, blocked: true });
    expect(featStanding(feat('Test Feat', undefined, 'You can take this feat multiple times.'), taken, SPECIES)).toMatchObject({ taken: true, blocked: false });
    expect(featStanding(feat('Test Feat', undefined, null), taken, SPECIES)).toMatchObject({ taken: true, blocked: false });
    // The slot's own pick is no earlier one.
    expect(featStanding(feat('Test Feat'), taken, SPECIES, 'Test Feat')).toMatchObject({ taken: false, blocked: false });
  });

  it('warns of a missing prerequisite without blocking', () => {
    expect(featStanding(feat('Grappler', 'Strength 13 or higher'), sheet(), SPECIES)).toEqual({ unmet: true, taken: false, blocked: false });
  });
});
