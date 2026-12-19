// Added for Mistwarden on 2026-12-19.
// ============================================
// useCombatEventsSync: mirrors `combat.event`, `combat.save.prompt` and the
// reaction cards (`reaction.offer`, `reaction.resolved`) into
// stores/combatEventsStore, as useInitiativeSync mirrors `initiative.state`.
// Mount it ONCE on the table page, above its loading screen: a card resolved
// while the page loads is heard, so it never comes back stale.
//
// On the first join, after every rejoin (`joinedEpoch`), on a campaign switch
// and on unmount the store is emptied (it is a module singleton, as the game
// store is); TableTurnPrompts asks `reactions.request_state` once per join
// (where the contest listener is) and the server sends the open cards,
// contests, save prompts and events (and those of the fight's round) again.
// When a fight ends its events leave the store, so the next fight's rounds
// hold only their own.
// ============================================

import { useEffect } from 'react';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useGameStore } from '@/stores/gameStore';
import type { CombatEventSent, CombatSavePrompt } from '@/utils/rules/effects/combatEvent';
import type { ReactionOffer } from '@/types/economy';

export function useCombatEventsSync(campaignId: string | undefined) {
  const { socket, joinedEpoch } = useWebSocket();

  useEffect(() => {
    const store = useCombatEvents.getState;
    const event = (e: CombatEventSent) => store().eventArrived(e);
    const prompt = (p: CombatSavePrompt) => store().promptArrived(p);
    const offered = (o: ReactionOffer) => store().offerArrived(o);
    const resolved = ({ id }: { id: string }) => store().offerResolved(id);
    socket.onCombatEvent(event);
    socket.onCombatSavePrompt(prompt);
    socket.onReactionOffer(offered);
    socket.onReactionResolved(resolved);
    return () => {
      socket.off('combat.event', event);
      socket.off('combat.save.prompt', prompt);
      socket.off('reaction.offer', offered);
      socket.off('reaction.resolved', resolved);
    };
  }, [socket]);

  // Nothing of another join or campaign stays: emptied on each, and on leaving the table.
  useEffect(() => {
    useCombatEvents.getState().reset();
    return () => useCombatEvents.getState().reset();
  }, [joinedEpoch, campaignId]);

  const fighting = useGameStore((s) => s.combat.active);
  useEffect(() => {
    if (!fighting) useCombatEvents.getState().fightEnded();
  }, [fighting]);
}
