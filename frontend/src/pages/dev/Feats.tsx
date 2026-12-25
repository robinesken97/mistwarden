// Added for Mistwarden on 2026-12-25.
// ============================================
// The feat step of the level-up and the builder over sample rows, for ui-check and pictures: a dev-only route
// (/dev/feats, App.tsx, never in a production build). The server is played from memory.
//   /dev/feats             the level-up wizard of a Fighter going from 3 to 4: "Feat" in the improvement step
//   /dev/feats?builder     the New character builder: a species with a feat (Human) and one with a cantrip to choose (High Elf)
// ============================================

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import api from '@/services/api';
import type { Character } from '@/types';
import type { ClassListRow } from '@/types/classes';
import type { CharacterOptionRow, CharacterOptions, FeatData, SpeciesData } from '@/types/characterOptions';
import LevelUpWizard from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import CharacterBuilder from '@/components/character/builder/CharacterBuilder';
import { SAMPLE_SPELLS } from './choicesSample';

const CAMPAIGN_ID = 'c1';
const row = <T,>(id: string, name: string, data: T, description = ''): CharacterOptionRow<T> => ({
  id, name, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, data, description, featureTexts: {},
});
const FEATS: Array<CharacterOptionRow<FeatData>> = [
  row('f-grappler', 'Grappler', { prerequisite: 'Strength 13 or higher' }, 'You have advantage on attack rolls against a creature you are grappling.'),
  row('f-nerves', 'Iron Nerves', { abilityBonus: { value: 1, from: ['constitution', 'wisdom'] }, uses: { max: 3, recharge: 'long' } }, 'You keep your head. Increase your Constitution or Wisdom by 1.'),
  row('f-study', 'Sample Study', { prerequisite: 'The ability to cast at least one spell' }, 'Your studies give you an edge.'),
  row('f-guard', 'Sample Guard', { prerequisite: 'Proficiency with heavy armor', abilityBonus: { value: 1, from: ['strength'] } }, 'Increase your Strength by 1.'),
  row('f-habit', 'Sample Habit', {}, 'A habit of this page.'),
  row('f-test', 'Test Feat', {}, 'A feat for this page. You can take this feat multiple times.'),
];
const species = (id: string, name: string, data: Partial<SpeciesData>): CharacterOptionRow<SpeciesData> =>
  row(id, name, { size: 'Medium', speed: 30, abilityBonuses: [], skills: [], languages: ['Common'], proficiencies: [], traits: [], subspecies: [], ...data } as SpeciesData);
const OPTIONS: CharacterOptions = {
  species: [
    species('s-human', 'Human', { featChoices: 1 }),
    species('s-elf', 'Elf', { abilityBonuses: [{ ability: 'dexterity', value: 2 }], subspecies: [{ name: 'High Elf', abilityBonuses: [{ ability: 'intelligence', value: 1 }], traits: ['Cantrip'] } as SpeciesData['subspecies'][number]] }),
  ],
  backgrounds: [],
  feats: FEATS,
};
const LEVELS = Array.from({ length: 20 }, (_, i) => ({ features: i === 0 ? ['Fighting Style', 'Second Wind'] : i === 3 ? ['Ability Score Improvement'] : [] }));
const FIGHTER: ClassListRow = {
  id: 'cl-fighter', name: 'Fighter', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '2026-01-01T00:00:00.000Z',
  progression: { hitDie: 10, savingThrows: ['strength', 'constitution'], casterKind: 'none', subclassLevel: 3, levels: LEVELS, proficiencies: { armor: 'All armor, shields', weapons: 'Simple weapons, martial weapons' } },
};
const STARTER = {
  characterName: 'New Character', class: 'Fighter', level: 1, race: 'Human', proficiencyBonus: 2,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])),
  hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
  inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [], spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: {} },
};
const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const BRANN = {
  id: 'char-brann', userId: 'u1', name: 'Brann', gameSystem: 'FIFTH_EDITION', campaignId: CAMPAIGN_ID, updatedAt: '1',
  data: {
    ...STARTER, characterName: 'Brann', level: 3, race: 'Dwarf', classes: [{ name: 'Fighter', level: 3 }],
    stats: { strength: score(12), dexterity: score(14), constitution: score(14), intelligence: score(10), wisdom: score(10), charisma: score(8) },
    proficienciesAndLanguages: ['All armor', 'Shields', 'Simple weapons', 'Martial weapons'],
    hp: { maximum: 28, current: 28, temporary: 0 }, hitDice: [{ class: 'Fighter', die: 'd10', maximum: 3, remaining: 3 }],
    featuresAndTraits: [{ name: 'Test Feat', source: 'srd', description: 'Taken before.', origin: { kind: 'feat', owner: 'Test Feat' } }, { name: 'Sample Habit', source: 'srd', description: 'Taken before.', origin: { kind: 'feat', owner: 'Sample Habit' } }],
  },
} as unknown as Character;

// Dev only: the API answered from memory, so the page needs no server or sign-in.
Object.assign(api, {
  listCampaignClasses: async () => ({ classes: [FIGHTER], subclasses: [] }),
  getCampaignClass: async () => ({ ...FIGHTER, description: '', subclasses: [], featureTexts: {} }),
  listCampaignCharacterOptions: async () => OPTIONS,
  listFeatureMappings: async () => [],
  listCampaignSpells: async () => SAMPLE_SPELLS,
  getCampaignSpell: async (_campaignId: string | null, spellId: string) => ({ ...SAMPLE_SPELLS.find((s) => s.id === spellId)!, description: 'A sample spell.' }),
  getStarterSheet: async () => ({ data: STARTER }),
  getCharacter: async () => ({ character: BRANN }),
  updateCharacter: async () => ({ message: 'ok', character: BRANN }),
});

const CLIENT = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const noop = () => {};
const BUILDER = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('builder');

export default function Feats() {
  return (
    <QueryClientProvider client={CLIENT}>
      {BUILDER ? <CharacterBuilder campaign={null} onClose={noop} onCreated={noop} /> : <LevelUpWizard character={BRANN} onClose={noop} onApplied={noop} />}
    </QueryClientProvider>
  );
}
