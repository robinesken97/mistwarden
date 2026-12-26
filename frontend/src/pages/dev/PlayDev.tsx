// /dev/play/aldric: the real play page (/characters/:id/play) with the sample character, no login and no backend.
// /dev/play/readme: the same with the Aldric of the README's pictures.
// /dev/play/wizard-7 | fighter-5 | fighter-11 | everyone: the print page's samples (a wizard, two fighters without spells, thirteen classes).
import CharacterPlayPage from '@/pages/CharacterPlayPage';
import { AuthContext } from '@/contexts/AuthContext';
import { api } from '@/services/api';
import { paladin } from './sheet/aldric';
import { castSheet } from './themes/readmeScenes';
import { CHARACTERS } from './PrintDev';
import { SRD_LIST } from './printSpellTexts';

// The sample's stored data as the sheet's own page finds it: its owner's, in no campaign.
const OWN = { userId: 'dev', updatedAt: '2026-12-25T00:00:00.000Z' };
const ALDRIC = { ...paladin(38), id: 'aldric', ...OWN };
const README = { ...castSheet('Aldric'), id: 'readme', ...OWN };
const SAMPLES = ['wizard-7', 'fighter-5', 'fighter-11', 'everyone'];
// Unhurt but for a scratch: the print page's samples start at 0 hit points, which here would be dying.
const sample = (id: string) => {
  const found = CHARACTERS[id]!;
  const hp = (found.data as { hp: { maximum: number } }).hp;
  return { ...found, ...OWN, campaignId: null, data: { ...(found.data as object), hp: { ...hp, current: hp.maximum - 5, temporary: 0 } } } as typeof found;
};
api.getCharacter = async (id) => ({ character: SAMPLES.includes(id) ? sample(id) : id === 'readme' ? README : ALDRIC });
// The library, for the damage type under a cast's figure.
api.listCampaignSpells = async () => SRD_LIST.map((spell) => (spell.name === 'Fireball' ? { ...spell, damage: '8d6 fire' } : spell));

export default function PlayDev() {
  return (
    <AuthContext.Provider value={{ user: { id: 'dev', displayName: 'Robin' } } as never}>
      <CharacterPlayPage />
    </AuthContext.Provider>
  );
}
