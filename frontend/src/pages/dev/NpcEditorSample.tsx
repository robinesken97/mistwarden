// Added for Mistwarden on 2026-12-25.
// ============================================
// The approved token editor sketch (zeigen-npc-2, board 11-npc-editor-2) with
// its sample data, the real NpcQuickEditor, no server: /dev/tokens?senses=npc
// with &sketch for the first view, or &sketch=obscured | maren | light | nohp |
// full | former for the board's other states. &press=A;B presses the buttons
// named A, then B (folds, windows). Dev only; the names are invented.
// ============================================

import { useEffect, useState } from 'react';
import { GameSystem, TokenDisposition, TokenLayer, TokenType, type Character, type Token } from '@/types';
import { api } from '@/services/api';
import { useGameStore } from '@/stores/gameStore';
import { CampaignContext } from '@/contexts/CampaignContext';
import NpcQuickEditor from '@/components/campaign/NpcQuickEditor';
import { TOKEN_LIMITS } from '@/constants/tokenLimits';

const holt = {
  id: 'holt', name: 'Sergeant Holt', imageUrl: '', position: { x: 5, y: 2 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, disposition: TokenDisposition.HOSTILE, characterId: null, controlledBy: null, rotation: 0, metadata: {},
  hp: { current: 7, max: 11, temp: 0 }, showHpBar: false, conditions: ['Poisoned', 'Frightened'], hiddenConditions: ['Frightened'],
  sightRadius: 12, elevation: 0, initiative: null, notes: '', obscured: false,
  creatureTemplateId: 'bandit', statBlock: { ac: 16, speed: '30 ft.', abilities: { str: 13, dex: 12, con: 12, int: 10, wis: 11, cha: 10 }, challengeRating: '1/8' },
} as unknown as Token;

const STATES: Record<string, { token: Partial<Token>; press?: string[] }> = {
  top: { token: {} },
  obscured: { token: { obscured: true, revealedTo: ['jonas'], notes: 'Holds the gate after dusk. Carries the key to the fish store.' } },
  maren: { token: { name: 'Maren', type: TokenType.PLAYER, characterId: 'maren-sheet', hp: null, statBlock: undefined, creatureTemplateId: undefined, sightRadius: 6, conditions: [] }, press: ['Senses'] },
  light: { token: { visible: false, controlledBy: 'tomasz', light: { enabled: true, brightRadius: 4, dimRadius: 8, color: '#ffcc66' } }, press: ['Light and facing', 'Token', 'Sergeant Holt'] },
  nohp: { token: { hp: null, statBlock: undefined, creatureTemplateId: undefined, disposition: TokenDisposition.NEUTRAL, conditions: [] } },
  full: { token: { conditions: Array.from({ length: TOKEN_LIMITS.maxConditions }, (_, i) => (i === 0 ? 'Poisoned' : `Mark ${i}`)), hiddenConditions: [] } },
  former: { token: { controlledBy: 'aren' }, press: ['Token'] },
};

const member = (userId: string, displayName: string, role = 'PLAYER') => ({ userId, role, user: { displayName } });
const campaignValue = {
  campaign: { id: 'dev', gameSystem: GameSystem.FIFTH_EDITION, characters: [], maps: [], memberships: [member('jonas', 'Jonas'), member('mira', 'Mira'), member('tomasz', 'Tomasz'), member('lukas', 'Lukas'), member('aren', 'Aren', 'SPECTATOR')] },
  viewedMap: { id: 'map', feetPerSquare: 5 }, currentMap: { id: 'map', feetPerSquare: 5 },
} as unknown as React.ContextType<typeof CampaignContext>;

const noop = () => {};
const wait = () => new Promise((resolve) => setTimeout(resolve, 150));
/** A button by its name: the accessible label, the title or the first words. */
const button = (name: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-token-editor] button'))
  .find((b) => [b.getAttribute('aria-label'), b.title, b.textContent].some((said) => said?.startsWith(name)));

export default function NpcEditorSample({ state, press }: { state: string; press: string | null }) {
  const shown = STATES[state] ?? STATES.top;
  const edited = { ...holt, ...shown.token } as Token;
  useState(() => {
    // shortcut: the dev page answers the editor's requests itself; there is no server behind it.
    api.getCharacter = async () => ({ character: { id: 'maren-sheet', gameSystem: GameSystem.FIFTH_EDITION, data: { darkvisionFeet: 60 } } as unknown as Character });
    api.getCreature = (async () => ({ id: 'bandit', name: 'Bandit', statBlock: holt.statBlock })) as unknown as typeof api.getCreature;
    api.updateToken = (async (_c: string, _m: string, id: string, { hpChange: _hp, ...changes }: Record<string, unknown>) =>
      ({ token: { ...useGameStore.getState().tokens[id], ...changes } })) as unknown as typeof api.updateToken;
    useGameStore.setState({ tokens: { [edited.id]: edited }, effects: [] });
    return null;
  });
  useEffect(() => {
    const names = press ? press.split(';') : shown.press ?? [];
    let gone = false;
    void (async () => {
      for (const name of names) {
        await wait();
        if (!gone) button(name)?.click();
      }
    })();
    return () => { gone = true; };
  }, [press, shown.press]);
  return (
    <CampaignContext.Provider value={campaignValue}>
      <main className="min-h-page bg-canvas text-ink">
        <NpcQuickEditor token={edited} campaignId="dev" mapId="map" onClose={noop} onTokenUpdate={noop} />
      </main>
    </CampaignContext.Provider>
  );
}
