// Added for Mistwarden on 2026-12-19.
// ============================================
// The fight's combat events as this member is sent them (services/socket.ts
// onCombatEvent, onCombatArea, onCombatSavePrompt, onReactionOffer), for the screens that
// show them: the save prompt, the event log, the reaction cards, the GM's
// apply. Written by useCombatEventsSync (its listeners); read through the
// selectors below.
//
// What arrives is kept as the server projected it (services/combatEventView.ts):
// a value the server withholds is never worked out here. An event is replaced
// whole each time it comes again (same id), unless it is behind the one kept.
// ============================================

import { create } from 'zustand';
import { optionalSessionStorage } from '@/utils/optionalStorage';
import { COMBAT_EVENT_STAGES } from '@/utils/rules/effects/combatEvent';
import type { CombatAreaMoment, CombatEventSent, CombatSavePrompt, CombatTargetSent } from '@/utils/rules/effects/combatEvent';
import type { ReactionOffer } from '@/types/economy';

/** shortcut: the newest MAX_EVENTS events are kept, older ones dropped; page through the history if a screen ever needs more. */
export const MAX_EVENTS = 200;

export interface CombatEventsState {
  /** By id, as last sent; one with an area with when that first came (Date.now()). */
  events: Record<string, CombatEventSent & { at?: number }>;
  /** The open save prompts, by `promptKey`. */
  prompts: Record<string, CombatSavePrompt>;
  /** The open reaction cards (`reaction.offer`), by id. */
  offers: Record<string, ReactionOffer>;
  /** The areas going off right now (`combat.area`), by event id, with when they came (Date.now()). */
  moments: Record<string, CombatAreaMoment & { at: number }>;
  /** The GM's cards put aside with Later, by `cardKey`. */
  later: ReadonlySet<string>;
  setLater: (later: ReadonlySet<string>) => void;
  /** The events whose "not set" card this tab closed: an applied event comes again after a reload while its round runs. */
  closed: readonly string[];
  close: (id: string) => void;
  /** The applied event whose card the DM opened from the log: it stands open until it is closed, however old. */
  undoAsked: string | null;
  askUndo: (event: CombatEventSent) => void;
  eventArrived: (event: CombatEventSent) => void;
  promptArrived: (prompt: CombatSavePrompt) => void;
  /** This member's own answer was taken (an ok `combat.save` ack): the prompt closes before the event comes again. */
  /** `at`: which of a hit's saves (CombatSavePrompt). */
  promptAnswered: (eventId: string, tokenId: string, at?: number) => void;
  offerArrived: (offer: ReactionOffer) => void;
  offerResolved: (id: string) => void;
  areaArrived: (moment: CombatAreaMoment) => void;
  areaOver: (eventId: string) => void;
  /** A (re)join, a campaign switch, leaving the table: what was open is dropped, `reactions.request_state` sends what is open now. */
  reset: () => void;
  /** The fight ended: its applied events leave (a next fight counts its rounds from 1 again); what still waits stays. */
  fightEnded: () => void;
}

export const promptKey = (eventId: string, tokenId: string) => `${eventId}:${tokenId}`;

/** A GM's card of an event, by stage: a result opens though its waiting card was put away. */
export const cardKey = (event: CombatEventSent) => `${event.id}:${event.stage}`;

/** A target's token id; null for a masked one (a creature the viewer is not sent). */
export const targetTokenId = (target: CombatTargetSent): string | null => ('tokenId' in target.creature ? target.creature.tokenId : null);

const stillPending = (event: CombatEventSent, tokenId: string) => !event.unanswered && event.targets.some((t) => targetTokenId(t) === tokenId && t.pending === true);

/** A hit whose follow-up asks its target for a save: it waits at `rolled` with the damage known. */
const asksAfterHit = (event: CombatEventSent) => event.against?.kind === 'ac' && event.targets.some((t) => t.pending);

/**
 * An event only moves forward (rolled, awaitingReaction, resolved, applied): one at an earlier stage than the kept one is
 * an old copy (a reload's re-send read before a live change landed) and is dropped. One step back is live: a hit whose
 * first reaction window closed waits for its damage (`awaitsDamage`, stage `rolled` again); once the damage is rolled it is old too.
 * So is a hit that asks its target for a save before what follows it (asksAfterHit).
 * shortcut: the payload carries no version, so an old copy at the SAME stage still replaces the kept one (a save answered
 * meanwhile reads as open until the event comes again); send the stored row's updatedAt with the event if a screen needs it.
 */
export const behind = (event: CombatEventSent, kept: CombatEventSent | undefined) =>
  !!kept && COMBAT_EVENT_STAGES.indexOf(event.stage) < COMBAT_EVENT_STAGES.indexOf(kept.stage)
  && !(kept.stage === 'awaitingReaction' && ((event.awaitsDamage && !kept.damage) || asksAfterHit(event)));

/** `events` with `event` put in, the oldest dropped past MAX_EVENTS, never `kept`. */
function withEvent(events: CombatEventsState['events'], event: CombatEventSent, kept?: string | null): CombatEventsState['events'] {
  const next = { ...events, [event.id]: event.area ? { ...event, at: events[event.id]?.at ?? Date.now() } : event };
  const ids = Object.keys(next).filter((id) => id !== kept);
  if (ids.length <= MAX_EVENTS) return next;
  const oldest = ids.sort((a, b) => next[a].createdAt.localeCompare(next[b].createdAt)).slice(0, ids.length - MAX_EVENTS);
  for (const id of oldest) delete next[id];
  return next;
}

const CLOSED_KEY = 'mistwarden.combat.notSetClosed';
const readClosed = (): string[] => { try { const list: unknown = JSON.parse(optionalSessionStorage.getItem(CLOSED_KEY) ?? '[]'); return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []; } catch { return []; } };

export const useCombatEvents = create<CombatEventsState>((set) => ({
  events: {},
  prompts: {},
  offers: {},
  moments: {},
  later: new Set(),
  setLater: (later) => set({ later }),
  closed: readClosed(),
  close: (id) => set((s) => {
    const closed = [...s.closed, id].slice(-50);
    optionalSessionStorage.setItem(CLOSED_KEY, JSON.stringify(closed));
    return { closed, ...(s.undoAsked === id && { undoAsked: null }) };
  }),
  undoAsked: null,
  askUndo: (event) => set((s) => {
    const closed = s.closed.filter((id) => id !== event.id);
    optionalSessionStorage.setItem(CLOSED_KEY, JSON.stringify(closed));
    return { closed, undoAsked: event.id, events: withEvent(s.events, event, event.id) };
  }),
  eventArrived: (event) => set((s) => {
    if (behind(event, s.events[event.id])) return s;
    // A prompt of this event closes once the event says its target no longer waits.
    const prompts = Object.fromEntries(Object.entries(s.prompts).filter(([, p]) => p.eventId !== event.id || stillPending(event, p.tokenId)));
    return { events: withEvent(s.events, event, s.undoAsked), prompts };
  }),
  promptArrived: (prompt) => set((s) => {
    // A prompt that comes after its event already said the save is answered (a late resend) stays closed.
    const event = s.events[prompt.eventId];
    if (event && !stillPending(event, prompt.tokenId)) return s;
    return { prompts: { ...s.prompts, [promptKey(prompt.eventId, prompt.tokenId)]: prompt } };
  }),
  promptAnswered: (eventId, tokenId, at) => set((s) => {
    const prompts = { ...s.prompts };
    // The next save of the same hit may be here before the answer to this one.
    if (prompts[promptKey(eventId, tokenId)]?.at === at) delete prompts[promptKey(eventId, tokenId)];
    return { prompts };
  }),
  offerArrived: (offer) => set((s) => ({ offers: { ...s.offers, [offer.id]: offer } })),
  offerResolved: (id) => set((s) => {
    const offers = { ...s.offers };
    delete offers[id];
    return { offers };
  }),
  areaArrived: (moment) => set((s) => ({ moments: { ...s.moments, [moment.eventId]: { ...moment, at: Date.now() } } })),
  areaOver: (eventId) => set((s) => {
    const moments = { ...s.moments };
    delete moments[eventId];
    return { moments };
  }),
  // `later` stays: a card the DM put aside must not come back with every reconnect, and its ids are never used again.
  reset: () => set({ events: {}, prompts: {}, offers: {}, moments: {}, undoAsked: null }),
  fightEnded: () => set((s) => ({ events: Object.fromEntries(Object.entries(s.events).filter(([id, e]) => e.round === null || e.stage !== 'applied' || id === s.undoAsked)) })),
}));

type Slice = Pick<CombatEventsState, 'events' | 'prompts' | 'offers'>;
const byCreated = (a: { createdAt: string }, b: { createdAt: string }) => a.createdAt.localeCompare(b.createdAt);

// ── Selectors (pure: a component reads the record it needs from the store and passes it in, so a list is not rebuilt on every store change) ──

/** The saves this member is asked to answer: their own creatures' (every one for a GM), as the server sent them. */
export const pendingSaves = (s: Slice): CombatSavePrompt[] => Object.values(s.prompts);

/** Every event kept, oldest first. */
export const allEvents = (s: Slice): CombatEventSent[] => Object.values(s.events).sort(byCreated);

/** The events of a fight's round (gameStore `combat.round`), oldest first; null: those made outside a fight. */
export const eventsOfRound = (s: Slice, round: number | null): CombatEventSent[] => allEvents(s).filter((e) => e.round === round);

/** The reaction cards open for this member (the server sends a card to the reactor's player and the GMs). */
export const openReactionCards = (s: Slice): ReactionOffer[] => Object.values(s.offers);

/** The reaction cards of one event's reaction window. */
export const reactionCardsOf = (s: Slice, eventId: string): ReactionOffer[] => openReactionCards(s).filter((o) => o.eventId === eventId);

/**
 * GM: the events resolved and not applied, oldest first: they wait for the GM's `combat.apply` (a player's event, or the
 * campaign's effects automation not on auto). A player is sent the stage too, so it reads the same for them: not applied yet.
 */
export const eventsAwaitingApply = (s: Slice): CombatEventSent[] => allEvents(s).filter((e) => e.stage === 'resolved' && !e.unanswered);

/** The events still waiting for a save or a reaction (`rolled`, `awaitingReaction`): the DM's Roll the rest and go on. */
export const eventsInProgress = (s: Slice): CombatEventSent[] => allEvents(s).filter((e) => (e.stage === 'rolled' || e.stage === 'awaitingReaction') && !e.unanswered);
