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
// What a turn hook says (`effect.hook`) is shown as a toast, for the DM with a
// button where there is one thing to do about it (tableNotices.ts), for its
// player too where it names an effect that may be over, and so are
// the server's other notices: a death that ends attunements, a curse, a
// question about an item.
// ============================================

import { findingsOf } from '@/components/campaign/checkPurposes';
import { useTableCards } from '@/stores/tableCardsStore';
import { createElement, useEffect, useRef, type ReactNode } from 'react';
import { ArrowDownToLine } from 'lucide-react';
import { useAskRoll } from '@/components/sheet/useAskRoll';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useToast } from '@/contexts/ToastContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useGameStore } from '@/stores/gameStore';
import type { EffectHookEvent, EffectsStateEvent } from '@/types/effects';
import type { CharacterDiedEvent, CurseNoticeEvent, CurseRevealedEvent, IdentifyAskedEvent } from '@/types/tableCards';
import { curseText, diedText, endAction, endsToast, SHEET_RAGE, hookAction, identifyText, revealedText, secretsText } from './tableNotices';

/** How long the page waits after the tokens change before it asks again, so a burst of changes asks once. */
const ASK_AGAIN_MS = 400;
/** How long a notice stands, and one with a button on it. */
const NOTICE_MS = 8000;
const NOTICE_WITH_BUTTON_MS = 30_000;

/** Answers the window a notice's button may open, for the page to draw. */
export function useEffectsSync(): ReactNode {
  const { socket, joinedEpoch } = useWebSocket();
  const { showToast, dismissToast } = useToast();
  const { total: askTotal, dialog: asking } = useAskRoll();
  const tokenIds = useGameStore((s) => s.tokenOrder.join('|'));
  const table = useOptionalCampaign();
  // Read as a notice comes, so a change of the settings puts no listener on anew.
  const dm = useRef({ isGm: false, automation: table?.campaign?.automation });
  useEffect(() => { dm.current = { isGm: table?.userRole === 'GM', automation: table?.campaign?.automation }; });

  /** The effects a notice offers to end: it goes from the screen with the effect, whoever ended it. */
  const offered = useRef(new Set<string>());

  useEffect(() => {
    const handleState = (event: EffectsStateEvent) => {
      useGameStore.getState().setEffects(event.effects);
      const inForce = new Set(event.effects.map((e) => e.id));
      for (const id of offered.current) {
        if (inForce.has(id)) continue;
        dismissToast(endsToast(id));
        offered.current.delete(id);
      }
    };
    const refused = (why: string) => { showToast(why, 'error'); };
    const handleHook = (event: EffectHookEvent) => {
      // A light about to go out, and the saves a creature owes: a card that waits, for whoever the server tells.
      if (event.burning || event.saves) return void useTableCards.getState().toldArrived(event);
      if (event.outcome && dm.current.isGm) {
        // An asked check has its own card (`check.state`).
        if (event.effect !== 'Search') return;
        if (findingsOf([event.outcome]).length > 0) return void useTableCards.getState().toldArrived(event);
      }
      const action = event.ends ? endAction(socket, { ...event, ends: event.ends }, refused) : dm.current.isGm ? hookAction(socket, event, dm.current.automation, refused, (dice) => askTotal(dice, 'Falling damage', { icon: createElement(ArrowDownToLine, { 'aria-hidden': true, className: 'size-5' }) })) : undefined;
      if (event.ends && event.ends !== SHEET_RAGE) offered.current.add(event.ends);
      if (action) showToast(event.text, 'info', NOTICE_WITH_BUTTON_MS, action);
      else showToast(event.text, 'info', NOTICE_MS);
    };
    const say = <T,>(words: (event: T) => string) => (event: T) => showToast(words(event), 'info', NOTICE_MS);
    const died = say<CharacterDiedEvent>(diedText);
    const curse = say<CurseNoticeEvent>(curseText);
    const revealed = say<CurseRevealedEvent>(revealedText);
    const identify = say<IdentifyAskedEvent>(identifyText);
    const secrets = say<{ characterId: string }>(secretsText);
    socket.onEffectsState(handleState);
    socket.onEffectHook(handleHook);
    socket.onCharacterDied(died);
    socket.onCurseNotice(curse);
    socket.onCurseRevealed(revealed);
    socket.onIdentifyAsked(identify);
    socket.onItemSecretsChanged(secrets);
    return () => {
      // Through the client, so the registry that survives a reconnect drops them too.
      socket.off('effects.state', handleState);
      socket.off('effect.hook', handleHook);
      socket.off('character.died', died);
      socket.off('item.curse.notice', curse);
      socket.off('item.curse.revealed', revealed);
      socket.off('item.identify.asked', identify);
      socket.off('item.secrets.changed', secrets);
    };
  }, [socket, showToast, dismissToast, askTotal]);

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

  return asking;
}
