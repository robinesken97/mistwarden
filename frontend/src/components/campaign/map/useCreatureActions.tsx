// Added for Mistwarden on 2026-12-25.
// ============================================
// What the token menu's rare actions on a creature do (tokenMenuItems.ts,
// creatureMenu.ts), apart from MapCanvas: what applies to a token, the
// requests, and the Affliction window. The server decides each; its refusal
// and what is left to the DM are said in a message, and what changed comes
// back as the order, the effects or the token itself.
// ============================================

import { useState, type ReactNode } from 'react';
import { api } from '@/services/api';
import type socketClient from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import type { Campaign, Token } from '@/types';
import type { WeaknessAck } from '@/types/creatureActions';
import { playedGameSystem } from '@/constants/game-systems';
import { apiErrorMessage } from '@/utils/errors';
import { asSentence } from '@/utils/format';
import { recklessEffect } from '@/utils/rules/effects/attacks';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import AfflictionDialog from '@/components/campaign/AfflictionDialog';
import { creatureMenuView, type CreatureMenuView } from './creatureMenu';
import type { TokenMenuActions } from './tokenMenuItems';

type Socket = Pick<typeof socketClient, 'rollInitiativeGroup' | 'setInLair' | 'markOutOfBreath' | 'setOffWeakness' | 'emitEffectApply' | 'emitEffectEnd'>;

/** What a weakness did, for the DM: the damage, what is left to do by hand, the end of the creature. */
export function weaknessWords(name: string, answer: Extract<WeaknessAck, { ok: true }>): string {
  const { damage, effectId, destroyed, note } = answer;
  return [
    destroyed && `${name} is destroyed.`,
    damage && (damage.byHand ? `${name} keeps no hit points here. Apply ${damage.amount} ${damage.type} damage by hand.` : `${name} takes ${damage.amount} ${damage.type} damage.`),
    effectId && `The effect is on ${name}.`,
    note && asSentence(note),
  ].filter(Boolean).join(' ');
}

export function useCreatureActions({ campaign, mapId, isGM, socket, selected, say }: {
  campaign: Pick<Campaign, 'id' | 'gameSystem' | 'characters'> | null | undefined;
  mapId: string | undefined;
  isGM: boolean;
  socket: Socket | null | undefined;
  /** The selected tokens the screen draws. */
  selected: () => Token[];
  say: (message: string, type: 'success' | 'error') => void;
}): { view: (token: Token) => CreatureMenuView | undefined; actions: Partial<TokenMenuActions>; dialog: ReactNode } {
  const [afflicting, setAfflicting] = useState<string[] | null>(null);

  const view = (token: Token) => {
    if (!isGM) return undefined;
    const { combat, effects } = useGameStore.getState();
    const system = (token.characterId && campaign?.characters?.find((c) => c.id === token.characterId)?.gameSystem) || campaign?.gameSystem;
    return creatureMenuView(token, { combat, effects, selected: selected(), fifthEdition: (playedGameSystem(system) ?? 'FIFTH_EDITION') === 'FIFTH_EDITION' });
  };

  const refused = (answer: { ok: boolean; error?: string }) => { if (!answer.ok && answer.error) say(asSentence(answer.error), 'error'); };

  const actions: Partial<TokenMenuActions> = {
    rollGroup: async (tokenIds) => { if (socket && mapId) refused(await socket.rollInitiativeGroup({ mapId, tokenIds })); },
    setInLair: async (token, inLair) => { if (socket) refused(await socket.setInLair({ tokenId: token.id, inLair, ...(mapId && { mapId }) })); },
    setReckless: async (token, { trait, effectId }) => {
      if (!socket) return;
      // A creature the players are not shown is not told of by its effect.
      if (effectId) await socket.emitEffectEnd(effectId);
      else refused(await socket.emitEffectApply({ targets: [{ tokenId: token.id }], clockTokenId: token.id, effect: recklessEffect(trait), ...(token.visible === false && { hidden: true }) }));
    },
    outOfBreath: async (token) => {
      if (!socket) return;
      const answer = await socket.markOutOfBreath(token.id);
      if (answer.ok) say(`${tokenDisplayName(token)} is out of breath. Rounds left: ${answer.rounds}.`, 'success');
      else refused(answer);
    },
    weakness: async (token, weakness) => {
      if (!socket || !mapId) return;
      const answer = await socket.setOffWeakness({ mapId, tokenId: token.id, weakness });
      if (answer.ok) say(weaknessWords(tokenDisplayName(token), answer), 'success');
      else refused(answer);
    },
    // Opened on one of several selected creatures, it takes them all.
    afflict: (token) => setAfflicting(view(token)?.groupIds ?? [token.id]),
    setHeight: async (token, feet) => {
      if (!campaign?.id || !mapId) return;
      try {
        await api.updateToken(campaign.id, mapId, token.id, { elevation: feet });
        useGameStore.getState().patchToken(token.id, { elevation: feet }, mapId);
      } catch (err) {
        say(apiErrorMessage(err) || 'Could not change the height.', 'error');
      }
    },
  };

  return { view, actions, dialog: isGM && afflicting ? <AfflictionDialog initialTargetIds={afflicting} onClose={() => setAfflicting(null)} /> : null };
}
