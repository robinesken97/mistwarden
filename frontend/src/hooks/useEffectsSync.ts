// Added for Mistwarden on 2026-12-12.
// ============================================
// useEffectsSync — mirrors `effects.state` into the game store
//
// The server sends each member the effects they may see on every change, so
// this hook writes what arrives and never derives. Mount it once, high in the
// campaign tree, beside useInitiativeSync: the sheet and the token card both
// read the store.
//
// The state is asked for when the campaign is joined and after each rejoin
// (`joinedEpoch`), and again once the set of tokens the page is sent changes
// (a token comes into view, leaves it, is added or deleted), since which
// effects a player is sent follows which tokens they are. Moving a token
// changes no id, so a drag asks for nothing.
//
// What a turn hook says (`effect.hook`) is shown as a toast.
// ============================================

import { useEffect, useRef } from 'react';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useToast } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import type { EffectHookEvent, EffectsStateEvent } from '@/types/effects';

/** How long the page waits after the tokens change before it asks again, so a burst of changes asks once. */
const ASK_AGAIN_MS = 400;

export function useEffectsSync() {
  const { socket, joinedEpoch } = useWebSocket();
  const { showToast } = useToast();
  const tokenIds = useGameStore((s) => s.tokenOrder.join('|'));

  useEffect(() => {
    const handleState = (event: EffectsStateEvent) => {
      useGameStore.getState().setEffects(event.effects);
    };
    const handleHook = (event: EffectHookEvent) => showToast(event.text, 'info', 8000);
    socket.onEffectsState(handleState);
    socket.onEffectHook(handleHook);
    return () => {
      // Through the client, so the registry that survives a reconnect drops them too.
      socket.off('effects.state', handleState);
      socket.off('effect.hook', handleHook);
    };
  }, [socket, showToast]);

  const askedAfter = useRef(0);
  useEffect(() => {
    if (!joinedEpoch) return;
    // At once on the first join, a remount mid-fight and the catch-up after a rejoin; later, when the tokens change, after a pause.
    if (askedAfter.current !== joinedEpoch) {
      askedAfter.current = joinedEpoch;
      socket.emitEffectsRequestState();
      return;
    }
    const timer = setTimeout(() => socket.emitEffectsRequestState(), ASK_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [socket, joinedEpoch, tokenIds]);
}
