// Added for Mistwarden on 2027-01-02.
/** SRD 5.1 species and backgrounds as the library's rows have them (backend services/characterOptionSeed.ts), and the SRD's classes, for tests of what an origin gives. */
import srdClasses from './srdClasses.json';
import type { BackgroundRow, SpeciesData, SpeciesRow } from '@/types/characterOptions';
import type { LibraryClass, LibrarySubclass } from '@/utils/levelUp';

const row = { source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, description: '', featureTexts: {} };
const none = { abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [] };
type Sub = Partial<SpeciesData['subspecies'][number]> & { name: string };
const species = (name: string, data: Partial<Omit<SpeciesData, 'subspecies'>>, subs: Sub[] = []): SpeciesRow => ({
  ...row, id: name.toLowerCase(), name, data: { size: 'Medium', speed: 30, ...none, ...data, subspecies: subs.map((s) => ({ ...none, ...s })) },
});

export const SRD_SPECIES: SpeciesRow[] = [
  species('Dwarf', {
    speed: 25, darkvision: 60, abilityBonuses: [{ ability: 'constitution', value: 2 }], languages: ['Common', 'Dwarvish'],
    traits: ['Darkvision', 'Dwarven Resilience', 'Dwarven Combat Training', 'Tool Proficiency', 'Stonecunning'],
  }, [{ name: 'Hill Dwarf', abilityBonuses: [{ ability: 'wisdom', value: 1 }], traits: ['Dwarven Toughness'] }]),
  species('Elf', {
    darkvision: 60, abilityBonuses: [{ ability: 'dexterity', value: 2 }], skills: ['Perception'], languages: ['Common', 'Elvish'], traits: ['Darkvision', 'Keen Senses', 'Fey Ancestry', 'Trance'],
  }, [{ name: 'High Elf', abilityBonuses: [{ ability: 'intelligence', value: 1 }], languageChoices: 1, traits: ['Elf Weapon Training', 'Cantrip'] }]),
  species('Halfling', { size: 'Small', speed: 25, abilityBonuses: [{ ability: 'dexterity', value: 2 }], languages: ['Common', 'Halfling'], traits: ['Lucky', 'Brave', 'Halfling Nimbleness'] },
    [{ name: 'Lightfoot', abilityBonuses: [{ ability: 'charisma', value: 1 }], traits: ['Naturally Stealthy'] }]),
  species('Human', { abilityBonuses: (['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const).map((ability) => ({ ability, value: 1 })), languages: ['Common'], languageChoices: 1 }),
  species('Half-Elf', { darkvision: 60, abilityBonuses: [{ ability: 'charisma', value: 2 }], abilityChoices: 2, skillChoices: 2, languages: ['Common', 'Elvish'], languageChoices: 1, traits: ['Darkvision', 'Fey Ancestry', 'Skill Versatility'] }),
  species('Half-Orc', { darkvision: 60, abilityBonuses: [{ ability: 'strength', value: 2 }, { ability: 'constitution', value: 1 }], skills: ['Intimidation'], languages: ['Common', 'Orc'], traits: ['Darkvision', 'Menacing', 'Relentless Endurance', 'Savage Attacks'] }),
  species('Tiefling', { darkvision: 60, abilityBonuses: [{ ability: 'intelligence', value: 1 }, { ability: 'charisma', value: 2 }], languages: ['Common', 'Infernal'], traits: ['Darkvision', 'Hellish Resistance', 'Infernal Legacy'] }),
  species('Dragonborn', { abilityBonuses: [{ ability: 'strength', value: 2 }, { ability: 'charisma', value: 1 }], languages: ['Common', 'Draconic'], traits: ['Draconic Ancestry', 'Breath Weapon', 'Damage Resistance'] }),
];

const background = (name: string, data: Partial<BackgroundRow['data']>): BackgroundRow => ({ ...row, id: name.toLowerCase(), name, data: { skills: [], tools: [], languages: [], equipment: [], ...data } });
export const SRD_BACKGROUNDS: BackgroundRow[] = [
  background('Acolyte', { skills: ['Insight', 'Religion'], languageChoices: 2, equipment: ['A holy symbol', 'Vestments', 'A pouch containing 15 gp'], gold: 15, feature: 'Shelter of the Faithful' }),
  // One of the campaign's own: the SRD has the one.
  background('Scout', { skills: ['Perception', 'Survival'], tools: ["Navigator's tools"], languages: ['Goblin'], equipment: ['Spyglass'], feature: 'Known Paths' }),
];

/** SRD 5.1, the classes' starting equipment, as far as the tests read it. */
const EQUIPMENT: Record<string, string[][]> = {
  Fighter: [['Chain mail', 'Leather, longbow, and 20 arrows'], ['A martial weapon and a shield', 'Two martial weapons'], ['A light crossbow and 20 bolts', 'Two handaxes'], ["A dungeoneer's pack", "An explorer's pack"]],
  Wizard: [['Quarterstaff', 'Dagger'], ['Component pouch', 'Arcane focus'], ["Scholar's pack", "Explorer's pack"], ['Spellbook']],
};
type Row = { name: string; source: string; progression: unknown; subclasses: Array<{ name: string; source: string; progression: unknown }> };
export const SRD_CLASSES = (srdClasses as unknown as Row[]).map(({ subclasses: _subs, ...c }) => ({
  ...c, id: c.name.toLowerCase(), featureTexts: {}, progression: { ...(c.progression as object), ...(EQUIPMENT[c.name] && { startingEquipment: EQUIPMENT[c.name] }) },
})) as unknown as LibraryClass[];
export const SRD_SUBCLASSES = (srdClasses as unknown as Row[]).flatMap((c) => c.subclasses.map((s) => ({ ...s, id: s.name.toLowerCase(), className: c.name, featureTexts: {} }))) as unknown as LibrarySubclass[];
