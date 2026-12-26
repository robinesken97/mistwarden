// /dev/play/aldric: the real play page (/characters/:id/play) with the sample character, no login and no backend.
// /dev/play/readme: the same with the Aldric of the README's pictures.
import CharacterPlayPage from '@/pages/CharacterPlayPage';
import { AuthContext } from '@/contexts/AuthContext';
import { api } from '@/services/api';
import { paladin } from './sheet/aldric';
import { castSheet } from './themes/readmeScenes';
import type { SpellSummary } from '@/types/spells';

// The sample's stored data as the sheet's own page finds it: its owner's, in no campaign.
const OWN = { userId: 'dev', updatedAt: '2026-12-25T00:00:00.000Z' };
const ALDRIC = { ...paladin(38), id: 'aldric', ...OWN };
const README = { ...castSheet('Aldric'), id: 'readme', ...OWN };
api.getCharacter = async (id) => ({ character: id === 'readme' ? README : ALDRIC });
// The library, for the damage type under a cast's figure.
api.listCampaignSpells = async () => [{ id: 'fireball', name: 'Fireball', damage: '8d6 fire' } as SpellSummary];

export default function PlayDev() {
  return (
    <AuthContext.Provider value={{ user: { id: 'dev', displayName: 'Robin' } } as never}>
      <CharacterPlayPage />
    </AuthContext.Provider>
  );
}
