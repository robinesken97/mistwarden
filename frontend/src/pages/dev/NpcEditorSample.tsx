// Added for Mistwarden on 2026-12-25.
// ============================================
// The approved token editor sketch (zeigen-npc-2, board 11-npc-editor-2) with
// its sample data, the real NpcQuickEditor, no server: /dev/tokens?senses=npc
// with &sketch for the first view, or &sketch=obscured | maren | light | nohp |
// full | former | pick | picture for the board's other states. &press=A;B presses
// the buttons named A, then B (folds, windows); "=text" types into the focused
// field. Dev only; the names are invented.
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
  pick: { token: { conditions: ['Frightened'] } },
  picture: { token: { imageUrl: '00000000-0000-4000-8000-000000000001' } },
};

/** The picture window's nine sample pictures, each a plain gradient. */
const TINTS = ['#7a4a3a', '#3f5d52', '#4a4a78', '#6d5a2e', '#5b3a5f', '#2f5668', '#74423f', '#45603a', '#585858'];
const pictureId = (i: number) => `00000000-0000-4000-8000-00000000000${i + 1}`;
const tint = (id: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${TINTS[Number(id.slice(-1)) - 1] ?? TINTS[0]}"/></svg>`)}`;

const member = (userId: string, displayName: string, role = 'PLAYER') => ({ userId, role, user: { displayName } });
const campaignValue = {
  campaign: { id: 'dev', gameSystem: GameSystem.FIFTH_EDITION, characters: [], maps: [], memberships: [member('jonas', 'Jonas'), member('mira', 'Mira'), member('tomasz', 'Tomasz'), member('lukas', 'Lukas'), member('aren', 'Aren', 'SPECTATOR')] },
  viewedMap: { id: 'map', feetPerSquare: 5 }, currentMap: { id: 'map', feetPerSquare: 5 },
} as unknown as React.ContextType<typeof CampaignContext>;

const noop = () => {};
const wait = () => new Promise((resolve) => setTimeout(resolve, 150));
/** A button by its name: the accessible label, the title or the first words. */
const button = (name: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
  .find((b) => [b.getAttribute('aria-label'), b.title, b.textContent].some((said) => said?.startsWith(name)));

/** Types into the focused field, or the open window's, as a person would, so React sees it. */
const type = (text: string) => {
  const active = document.activeElement;
  const field = active instanceof HTMLInputElement ? active : document.querySelector<HTMLInputElement>('[aria-modal="true"] input:not([type="file"])');
  if (!field) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

export default function NpcEditorSample({ state, press }: { state: string; press: string | null }) {
  const shown = STATES[state] ?? STATES.top;
  const edited = { ...holt, ...shown.token } as Token;
  useState(() => {
    // shortcut: the dev page answers the editor's requests itself; there is no server behind it.
    api.getCharacter = async () => ({ character: { id: 'maren-sheet', gameSystem: GameSystem.FIFTH_EDITION, data: { darkvisionFeet: 60 } } as unknown as Character });
    api.getCreature = (async () => ({ id: 'bandit', name: state === 'picture' ? 'Bandit (Harbour Watch)' : 'Bandit', statBlock: holt.statBlock })) as unknown as typeof api.getCreature;
    api.listAssets = (async () => ({ assets: TINTS.map((_, i) => ({ id: pictureId(i), name: `Picture ${i + 1}` })), pagination: { page: 1, totalPages: 1 } })) as unknown as typeof api.listAssets;
    api.getAssetThumbnailUrl = tint;
    api.getAssetFramings = (async () => ({ framings: {} })) as unknown as typeof api.getAssetFramings;
    api.listCreatures = (async () => ({ creatures: [] })) as unknown as typeof api.listCreatures;
    api.updateCreature = (async () => { throw Object.assign(new Error('SRD'), { response: { status: 403 } }); }) as typeof api.updateCreature;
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
        if (gone) return;
        if (name.startsWith('=')) type(name.slice(1));
        else {
          // A press of the pointer, so the window it opens shows no focus ring, as after a real click.
          const pressed = button(name);
          pressed?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          pressed?.click();
        }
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
