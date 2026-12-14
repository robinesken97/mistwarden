// Added for Mistwarden on 2026-12-14.
// ============================================
// The approved sense mock's DM editor (card 8) and token card (cards 4 and 5)
// with sample data, for ui-check at the five widths: /dev/tokens?senses
// (token card), /dev/tokens?senses=editor (the real token editor, its
// linked sheet answered here, no server) and ?senses=npc (the editor for a
// creature: hit points, stat block, disposition) and ?senses=place (the
// Token Manager's place form). Dev only, never in a production
// build. Odo is an invented name; Darkvision is SRD 5.1.
// ============================================

import { useEffect, useState } from 'react';
import { GameSystem, TokenDisposition, TokenLayer, TokenType, type Character, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { api } from '@/services/api';
import { useGameStore } from '@/stores/gameStore';
import { CampaignContext } from '@/contexts/CampaignContext';
import NpcQuickEditor from '@/components/campaign/NpcQuickEditor';
import TokenManager from '@/components/campaign/TokenManager';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';

const odo = {
  id: 'odo', name: 'Odo', imageUrl: '', position: { x: 5, y: 2 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.PLAYER, disposition: TokenDisposition.FRIENDLY, conditions: [], rotation: 0, controlledBy: null, characterId: 'odo-sheet',
  hp: { current: 31, max: 31, temp: 0 }, sightRadius: 8, blindsightRadius: 2, truesightRadius: 0, metadata: {},
} as unknown as Token;

const darkvisionSpell: EffectView = {
  id: 'dv', targetCharacterId: 'odo-sheet', remainingRounds: 4800, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name: 'Darkvision', source: { kind: 'spell', name: 'Darkvision' }, modifiers: [{ kind: 'sense', sense: 'darkvision', feet: 60 }] },
};

/** The linked sheet: darkvision 60 ft of its own, blindsight 10 ft from a feature. */
const sheet = {
  darkvisionFeet: 60,
  features: [{ name: 'Keen senses', effects: [{ name: 'Keen senses', source: { kind: 'feature', name: 'Keen senses' }, modifiers: [{ kind: 'sense', sense: 'blindsight', feet: 10 }] }] }],
};

const campaignValue = { campaign: { id: 'dev', gameSystem: GameSystem.FIFTH_EDITION, memberships: [], characters: [], maps: [] }, viewedMap: { id: 'map', feetPerSquare: 5 }, currentMap: { id: 'map', feetPerSquare: 5 } } as unknown as React.ContextType<typeof CampaignContext>;

/** A creature, for the editor's sections a character's token does not have. */
const wolf = { ...odo, id: 'wolf', name: 'Wolf', type: TokenType.NPC, disposition: TokenDisposition.HOSTILE, characterId: null, hp: { current: 11, max: 11, temp: 0 }, sightRadius: 0, blindsightRadius: 0 } as Token;

const noop = () => {};

export default function SensesSample({ variant }: { variant: 'card' | 'editor' | 'npc' | 'place' }) {
  const editor = variant === 'editor' || variant === 'npc';
  const edited = variant === 'npc' ? wolf : { ...odo, blindsightRadius: 0 };
  useState(() => {
    // shortcut: the dev page answers the sheet fetch itself; there is no server behind it.
    api.getCharacter = async () => ({ character: { id: 'odo-sheet', gameSystem: GameSystem.FIFTH_EDITION, data: sheet } as unknown as Character });
    useGameStore.setState({ tokens: { [edited.id]: editor ? edited : odo }, effects: editor ? [] : [darkvisionSpell] });
    return null;
  });
  // The place form opens behind "New token": opened here, so ui-check sees it.
  useEffect(() => {
    if (variant === 'place') Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('New token'))?.click();
  }, [variant]);
  return (
    <CampaignContext.Provider value={campaignValue}>
      <main className="min-h-page bg-canvas p-4 text-ink">
        <h1 className="mb-4 text-xl font-semibold">Sight and senses (dev)</h1>
        {variant === 'place' ? (
          <TokenManager isOpen onClose={noop} />
        ) : editor ? (
          <NpcQuickEditor token={edited} campaignId="dev" mapId="map" onClose={noop} onTokenUpdate={noop} />
        ) : (
          <div className="relative h-[40rem] max-w-[36rem] rounded-xl bg-[#14161b]">
            <TokenDetailsCard token={{ ...odo, sightRadius: 0 }} square={odo.position} hp={{ current: 31, max: 31, temp: 0 }} mayMove gmView onClose={noop} onEndEffect={noop} />
          </div>
        )}
      </main>
    </CampaignContext.Provider>
  );
}
