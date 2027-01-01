// /dev/play/aldric: the real play page (/characters/:id/play) with the sample character, no login and no backend.
// /dev/play/readme: the same with the Corvin of the README's pictures.
// /dev/play/wizard-7 | fighter-5 | fighter-11 | everyone: the print page's samples (a wizard, two fighters without spells, thirteen classes).
// &fight puts a sample in a fight on its turn, so that the actions stand with their buttons.
import CharacterPlayPage from '@/pages/CharacterPlayPage';
import { AuthContext } from '@/contexts/AuthContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { api } from '@/services/api';
import { useGameStore } from '@/stores/gameStore';
import { paladin } from './sheet/aldric';
import { castSheet } from './themes/readmeScenes';
import { CHARACTERS } from './PrintDev';
import { SRD_LIST } from './printSpellTexts';

// The sample's stored data as the sheet's own page finds it: its owner's, in no campaign.
const OWN = { userId: 'dev', updatedAt: '2026-12-25T00:00:00.000Z' };
const ALDRIC = { ...paladin(38), id: 'aldric', ...OWN };
const README = { ...castSheet('Corvin'), id: 'readme', ...OWN };
const SAMPLES = ['wizard-7', 'fighter-5', 'fighter-11', 'everyone'];
// Unhurt but for a scratch: the print page's samples start at 0 hit points, which here would be dying.
const sample = (id: string) => {
  const found = CHARACTERS[id]!;
  const hp = (found.data as { hp: { maximum: number } }).hp;
  return { ...found, ...OWN, campaignId: null, data: { ...(found.data as object), hp: { ...hp, current: hp.maximum - 5, temporary: 0 } } } as typeof found;
};
api.getCharacter = async (id) => ({ character: SAMPLES.includes(id) ? sample(id) : id === 'readme' ? README : ALDRIC });
api.listCampaignCharacterOptions = async () => ({ species: [], backgrounds: [], feats: [] });
// The library, for the damage type under a cast's figure.
api.listCampaignSpells = async () => SRD_LIST.map((spell) => (spell.name === 'Fireball' ? { ...spell, damage: '8d6 fire' } : spell));

const FIGHT = new URLSearchParams(window.location.search).has('fight');
// No server: the socket only has to be there for the turn's buttons to stand, and whatever is asked of it does nothing.
const SOCKET = { socket: new Proxy({}, { get: (_, key) => (key === 'isConnected' ? () => true : () => {}) }), status: 'connected' } as never;
if (FIGHT) {
  useGameStore.getState().setCombatState({
    active: true, round: 1, currentTokenId: SAMPLES[0]!,
    combatants: SAMPLES.map((id) => ({ tokenId: id, mapId: 'map', name: id, imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: null, characterId: id, economy: { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: 30 } })),
  });
}

export default function PlayDev() {
  const page = <CharacterPlayPage />;
  return (
    <AuthContext.Provider value={{ user: { id: 'dev', displayName: 'Robin' } } as never}>
      {FIGHT ? <WebSocketContext.Provider value={SOCKET}>{page}</WebSocketContext.Provider> : page}
    </AuthContext.Provider>
  );
}
