// Added for Mistwarden on 2026-12-25.
// /dev/sheet-editor: the 5E sheet editor in its window, with a filled sample sheet, for pictures and ui-check.
// ?theme=<id> &campaign (a campaign id, for the library buttons) &empty (a sheet with nothing in its lists) &standin (as the character's stand-in has it).

import CharacterSheetEditorModal from '@/components/character/CharacterSheetEditorModal';
import { AuthContext } from '@/contexts/AuthContext';
import type { Character } from '@/types';
import { applyThemeColors, getThemeById } from '@/themes';
import { useStandIns } from '@/utils/standIns';
import api from '@/services/api';
import { paladin, sheet } from './sheet/aldric';

// The sheet's samples answer everything they do not name with nothing.
Object.assign(api, { listCampaignCharacterOptions: async () => ({ species: [], backgrounds: [], feats: [] }) });

const Q = new URLSearchParams(window.location.search);
const theme = getThemeById(Q.get('theme') ?? '');
if (theme) applyThemeColors(theme.colors);

const FULL = paladin(38, {
  characterName: 'Elowen Vance', race: 'High Elf', background: 'Sage', alignment: 'Neutral Good', experiencePoints: 6500,
  initiativeBonus: 1, passivePerceptionBonus: 0, speed: 30, darkvisionFeet: 60,
  hp: { current: 38, maximum: 44, temporary: 5 }, hitDice: [{ class: 'Paladin', die: 'd10', maximum: 5, remaining: 3 }],
  deathSaves: { successes: 1, failures: 0 }, exhaustionLevel: 0,
  customSkills: [{ name: "Thieves' Tools", ability: 'dexterity', proficient: true, expertise: false, otherBonus: 0 }],
  attacks: [{ name: 'Longsword', attackBonus: 7, damageRoll: '1d8+4', damageType: 'slashing', range: 5, properties: ['versatile'] }],
  currency: { cp: 12, sp: 30, ep: 0, gp: 145, pp: 2 },
  proficiencies: { armor: 'All armor, shields', weapons: 'Simple, martial', tools: "Thieves' Tools", languages: 'Common, Elvish' },
  featuresAndTraits: [
    { name: 'Divine Sense', description: 'Know where celestials, fiends and undead are within 60 feet.', uses: { max: 4, used: 1, recharge: 'long' } },
    { name: 'Lay on Hands', description: 'A pool of healing power.' },
  ],
  additionalFeaturesAndTraits: 'Keeps a diary of every oath sworn.',
  spellcasting: {
    class: 'Paladin', ability: 'charisma', cantrips: ['Light'],
    slots: { '1': { total: 4, expended: 1 }, '2': { total: 2, expended: 0 } },
    spells: [
      { name: 'Bless', level: 1, prepared: true, concentration: true },
      { name: 'Shield of Faith', level: 1, prepared: false, concentration: true, description: 'A shimmering field surrounds a creature.' },
      { name: 'Aid', level: 2, prepared: true },
    ],
  },
  inventory: [
    { name: 'Longsword', quantity: 1, equipped: true, weight: 3 },
    { name: 'Chain Mail', quantity: 1, equipped: true, weight: 55 },
    { name: 'Potion of Healing', quantity: 2, weight: 0.5 },
  ],
  appearance: { age: '112', height: "5'7\"", weight: '130 lbs', eyes: 'Grey', skin: 'Pale', hair: 'Silver' },
  personality: { traits: 'Quiet and watchful.', ideals: 'Mercy.', bonds: 'Her old teacher.', flaws: 'Too trusting.' },
  backstory: 'Raised in a mountain library, she left to guard the roads.',
  alliesAndOrganizations: { name: 'The Riverside Guild', description: 'Couriers who trade news.' },
  treasure: 'A silver locket.',
});
const character = {
  ...(Q.has('empty') ? sheet('Tobin', 'Rogue', 1, [10, 16, 12, 13, 11, 14], [1, 3], { hp: { current: 9, maximum: 9, temporary: 0 } }) : FULL),
  name: 'Elowen Vance',
  campaignId: Q.has('campaign') ? 'dev' : null,
} as Character;
if (Q.has('standin')) useStandIns.setState({ held: { [character.id]: { ownerId: 'owner', userId: 'dev', until: 'manual' } } });

export default function SheetEditorDev() {
  return (
    <AuthContext.Provider value={{ user: { id: 'dev' } } as never}>
      <div className="min-h-page bg-paper">
        <CharacterSheetEditorModal character={character} onClose={() => {}} />
      </div>
    </AuthContext.Provider>
  );
}
