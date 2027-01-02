// Added for Mistwarden on 2026-12-19.
// ============================================
// useCombatEventsSync: mirrors `combat.event`, `combat.save.prompt` and the
// reaction cards (`reaction.offer`, `reaction.resolved`) into
// stores/combatEventsStore, as useInitiativeSync mirrors `initiative.state`,
// and the table's other cards (checks the DM asks for, the DM's own rules, a
// lair's turn, legendary actions, Turn Undead) into stores/tableCardsStore,
// the Stealth totals this member rolled into tab-sheet/hiding.ts, and what
// counts before a fight (the DM's alone) into stores/beforeFightStore.
// Mount it ONCE on the table page, above its loading screen: a card resolved
// while the page loads is heard, so it never comes back stale.
//
// On the first join, after every rejoin (`joinedEpoch`), on a campaign switch,
// when the viewer begins or ends to stand in for a player (utils/standIns.ts)
// and on unmount the store is emptied (it is a module singleton, as the game
// store is); TableTurnPrompts asks `reactions.request_state` once per join
// (where the contest listener is) and the server sends the open cards,
// contests, save prompts and events (and those of the fight's round) again.
// When a fight ends its events leave the store, so the next fight's rounds
// hold only their own.
// ============================================

import { useContext, useEffect } from 'react';
import { AuthContext } from '@/contexts/AuthContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useTellHandDice } from '@/components/sheet/useSheetView';
import { forget, keep, useHidden } from '@/components/sheet/tab-sheet/hiding';
import { NOTHING_BEFORE, useBeforeFight } from '@/stores/beforeFightStore';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useTableCards } from '@/stores/tableCardsStore';
import { useGameStore } from '@/stores/gameStore';
import { clearTargetResult } from '@/stores/targetStore';
import type { CombatAreaMoment, CombatEventSent, CombatSavePrompt } from '@/utils/rules/effects/combatEvent';
import type { CreatureConcentration } from '@/types';
import type { ReactionOffer } from '@/types/economy';
import type { RestNightEvent, StealthHidingEvent, TravelPaceEvent } from '@/types/beforeFight';
import { heardStandIn, useStandIns, type StandInChanged } from '@/utils/standIns';
import type { CheckPrompt, CheckState, EventPromptCard, LairNotice, LegendaryNotice, RestOffer, UndeadTurnCard, UndeadTurned } from '@/types/tableCards';

/** How long the moment an area goes off is on the maps: its burst and a glance at its outline, all there is where no event follows it. */
export const AREA_MOMENT_MS = 1500;

export function useCombatEventsSync(campaignId: string | undefined) {
  const { socket, joinedEpoch } = useWebSocket();
  useTellHandDice(socket, joinedEpoch);

  useEffect(() => {
    const store = useCombatEvents.getState;
    const event = (e: CombatEventSent) => store().eventArrived(e);
    const prompt = (p: CombatSavePrompt) => store().promptArrived(p);
    const offered = (o: ReactionOffer) => store().offerArrived(o);
    const resolved = ({ id }: { id: string }) => store().offerResolved(id);
    const wentOff = (m: CombatAreaMoment) => {
      store().areaArrived(m);
      window.setTimeout(() => store().areaOver(m.eventId), AREA_MOMENT_MS);
    };
    socket.onCombatEvent(event);
    socket.onCombatArea(wentOff);
    socket.onCombatSavePrompt(prompt);
    socket.onReactionOffer(offered);
    socket.onReactionResolved(resolved);
    // The server deleted every attack of the campaign (a practice campaign put back): nothing of them stands on the table any more.
    const cleared = () => { store().reset(); clearTargetResult(); };
    socket.on('combat.cleared', cleared);
    const shown = ({ tokenId }: { tokenId: string }) => forget(tokenId);
    socket.onStealthKept(keep);
    socket.onStealthEnded(shown);
    return () => {
      socket.off('stealth.kept', keep);
      socket.off('stealth.ended', shown);
      socket.off('combat.event', event);
      socket.off('combat.cleared', cleared);
      socket.off('combat.area', wentOff);
      socket.off('combat.save.prompt', prompt);
      socket.off('reaction.offer', offered);
      socket.off('reaction.resolved', resolved);
    };
  }, [socket]);

  useEffect(() => {
    const night = (told: RestNightEvent) => useBeforeFight.setState(told);
    const pace = (told: TravelPaceEvent) => useBeforeFight.setState(told);
    const hiding = (told: StealthHidingEvent) => useBeforeFight.setState({ hiding: told });
    socket.onRestNight(night);
    socket.onTravelPace(pace);
    socket.onStealthHiding(hiding);
    return () => {
      socket.off('rest.night', night);
      socket.off('travel.pace', pace);
      socket.off('stealth.hiding', hiding);
    };
  }, [socket]);

  useEffect(() => {
    const cards = useTableCards.getState;
    const turnId = () => useGameStore.getState().combat.turnId;
    const asked = (p: CheckPrompt) => cards().checkAsked(p);
    const answered = (a: { requestId: string; creatureId: string }) => cards().checkAnswered(a.requestId, a.creatureId);
    const over = ({ requestId }: { requestId: string }) => cards().checkOver(requestId);
    const restOffered = (o: RestOffer) => cards().restOffered(o);
    const restOver = ({ offerId }: { offerId: string }) => cards().restOver(offerId);
    const request = (r: CheckState) => cards().requestArrived(r);
    const reminded = (c: EventPromptCard) => cards().eventArrived(c);
    const reminderClosed = ({ id }: { id: string }) => cards().eventClosed(id);
    // Both come after the `initiative.state` of the turn they belong to (backend services/initiative.ts).
    const lair = (n: LairNotice) => cards().lairArrived(n, turnId());
    const legendary = (n: LegendaryNotice) => cards().legendaryArrived(n, turnId());
    const creature = ({ mapId, tokenId, creature: view }: { mapId: string; tokenId: string; creature: unknown }) => {
      const left = (view as { legendary?: { left?: number | null } | null } | null)?.legendary?.left;
      if (typeof left === 'number') cards().legendaryLeft(tokenId, left);
      // The map brings it with the token; between two maps this is newer.
      const { concentration } = (view ?? {}) as { concentration?: CreatureConcentration | null };
      const { tokens, patchToken } = useGameStore.getState();
      if (concentration !== undefined) patchToken(tokenId, { creatureState: { ...tokens[tokenId]?.creatureState, concentration: concentration ?? undefined } }, mapId);
    };
    const turning = (c: UndeadTurnCard) => cards().turningArrived(c);
    const turningClosed = ({ id }: { id: string }) => cards().turningClosed(id);
    const turned = (t: UndeadTurned) => cards().turnedArrived(t);
    socket.onCheckPrompt(asked);
    socket.onCheckAnswered(answered);
    socket.onCheckOver(over);
    socket.onRestOffer(restOffered);
    socket.onRestOver(restOver);
    socket.onCheckState(request);
    socket.onEventPrompt(reminded);
    socket.onEventPromptClosed(reminderClosed);
    socket.onLairTurn(lair);
    socket.onLegendaryActions(legendary);
    socket.onCreatureState(creature);
    socket.onTurnUndeadCard(turning);
    socket.onTurnUndeadClosed(turningClosed);
    socket.onUndeadTurned(turned);
    return () => {
      socket.off('check.prompt', asked);
      socket.off('check.answered', answered);
      socket.off('check.over', over);
      socket.off('rest.offer', restOffered);
      socket.off('rest.over', restOver);
      socket.off('check.state', request);
      socket.off('event.prompt', reminded);
      socket.off('event.prompt.close', reminderClosed);
      socket.off('initiative.lair', lair);
      socket.off('initiative.legendary', legendary);
      socket.off('token.creature.state', creature);
      socket.off('undead.turn.card', turning);
      socket.off('undead.turn.closed', turningClosed);
      socket.off('undead.turned', turned);
    };
  }, [socket]);

  // A lair's turn and the legendary actions belong to the turn they came in. Undefined outside a fight.
  const turnNow = useGameStore((s) => (s.combat.active ? s.combat.turnId : undefined));
  useEffect(() => useTableCards.getState().turnIs(turnNow), [turnNow]);
  useEffect(() => {
    useTableCards.getState().reset(true);
    return () => useTableCards.getState().reset(true);
  }, [campaignId]);

  // Who plays which character, as the table names and ends a stand-in.
  const userId = useContext(AuthContext)?.user?.id;
  useEffect(() => {
    const roster = (data: StandInChanged) => heardStandIn(data, userId);
    socket.on('roster.updated', roster);
    return () => { socket.off('roster.updated', roster); };
  }, [socket, userId]);
  const standInChanges = useStandIns((s) => s.changes);

  // Nothing of another join or campaign stays: emptied on each, on leaving the table, and where the viewer begins or ends
  // to stand in for someone, whose cards come or go with it.
  useEffect(() => {
    useCombatEvents.getState().reset();
    useTableCards.getState().reset();
    useHidden.setState({}, true);
    return () => useCombatEvents.getState().reset();
  }, [joinedEpoch, campaignId, standInChanges]);

  useEffect(() => useBeforeFight.setState(NOTHING_BEFORE, true), [joinedEpoch, campaignId]);

  const fighting = useGameStore((s) => s.combat.active);
  useEffect(() => {
    if (!fighting) useCombatEvents.getState().fightEnded();
  }, [fighting]);
}
