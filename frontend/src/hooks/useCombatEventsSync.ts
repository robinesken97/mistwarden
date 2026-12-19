// Added for Mistwarden on 2026-12-19.
// ============================================
// useCombatEventsSync: mirrors `combat.event` and `combat.save.prompt` into
// stores/combatEventsStore, as useInitiativeSync mirrors `initiative.state`.
// Mount it ONCE on the table page.
//
// On the first join and after every rejoin (`joinedEpoch`) the store is
// emptied and `reactions.request_state` asked for once: the server sends the
// open reaction cards and contests (TableTurnPrompts' listeners), the open
// events and those of the fight's round, and the open save prompts again.
// ============================================

import { useEffect } from 'react';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useCombatEvents } from '@/stores/combatEventsStore';
import type { CombatEventSent, CombatSavePrompt } from '@/utils/rules/effects/combatEvent';

export function useCombatEventsSync() {
  const { socket, joinedEpoch } = useWebSocket();

  useEffect(() => {
    const event = (e: CombatEventSent) => useCombatEvents.getState().eventArrived(e);
    const prompt = (p: CombatSavePrompt) => useCombatEvents.getState().promptArrived(p);
    socket.onCombatEvent(event);
    socket.onCombatSavePrompt(prompt);
    return () => {
      socket.off('combat.event', event);
      socket.off('combat.save.prompt', prompt);
    };
  }, [socket]);

  useEffect(() => {
    if (!joinedEpoch) return;
    useCombatEvents.getState().reset();
    socket.emitReactionsRequestState();
  }, [socket, joinedEpoch]);
}
