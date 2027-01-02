// Added for Mistwarden on 2026-12-25.
// ============================================
// The table's open cards beside the combat events' (stores/combatEventsStore):
// the checks the DM asks for, the cards of the DM's own rules, a lair's turn,
// legendary actions, Turn Undead. Written by useCombatEventsSync, read by
// combat/TableCards.tsx.
//
// Each is kept by its id, so what `reactions.request_state` sends again takes
// the earlier one's place and never stands twice.
// ============================================

import { create } from 'zustand';
import type { EffectHookEvent } from '@/types/effects';
import type { CheckPrompt, CheckPurpose, CheckState, EventPromptCard, LairNotice, LegendaryNotice, RestOffer, UndeadTurnCard, UndeadTurned } from '@/types/tableCards';

/** What belongs to the turn it came in (`turnId`): it is over once another begins. */
export interface OfTurn<T> { notice: T; turnId: string | undefined }

/** A due save on the DM's card, and what has come of it so far. */
export type DueSave = NonNullable<EffectHookEvent['saves']>[number] & { total?: number | null; passed?: boolean; /** What it did, in the server's words. */ text?: string; /** The server cannot roll it. */ byHand?: true };
export type ToldEvent = Omit<EffectHookEvent, 'saves'> & { saves?: DueSave[] };

interface TableCardsState {
  /** The checks asked of this player's creatures, by `checkKey`. */
  checks: Record<string, CheckPrompt>;
  /** The DM's rest, open for this player's characters, by character. */
  rests: Record<string, RestOffer>;
  /** The DM's requests, by id: open, or ended with something rolled. */
  requests: Record<string, CheckState>;
  /**
   * What a request was for that went out without it, with the DM's own DC (AskCheckDialog), by request.
   * shortcut: this page alone knows it, until it is loaded anew. The result then offers nothing: show it on the map.
   */
  held: Record<string, CheckPurpose>;
  events: Record<string, EventPromptCard>;
  lair: OfTurn<LairNotice> | null;
  legendary: OfTurn<LegendaryNotice> | null;
  /** By `turningKey`. */
  turnings: Record<string, UndeadTurnCard>;
  turned: Array<UndeadTurned & { key: number }>;
  /** What `effect.hook` tells that is a card and no toast: what a search found, a light about to go out, the saves a creature owes, a fall that waits for the DM. By `toldKey`, so a later word of the same takes its place. */
  told: Record<string, ToldEvent>;
  /** Rolls a card has sent and shows itself: the DM's window for a secret roll would only cover it (SecretRollWindow). */
  ownRolls: number;
  checkAsked: (prompt: CheckPrompt) => void;
  checkAnswered: (requestId: string, creatureId: string) => void;
  /** Every prompt of the request goes. */
  checkOver: (requestId: string) => void;
  restOffered: (offer: RestOffer) => void;
  restOver: (offerId: string) => void;
  requestArrived: (state: CheckState) => void;
  requestClosed: (requestId: string) => void;
  purposeHeld: (requestId: string, purpose: CheckPurpose) => void;
  eventArrived: (card: EventPromptCard) => void;
  eventClosed: (id: string) => void;
  lairArrived: (notice: LairNotice, turnId: string | undefined) => void;
  lairClosed: () => void;
  legendaryArrived: (notice: LegendaryNotice, turnId: string | undefined) => void;
  /** A creature's own state came: what it has left now. */
  legendaryLeft: (tokenId: string, left: number) => void;
  legendaryClosed: () => void;
  turningArrived: (card: UndeadTurnCard) => void;
  turningClosed: (key: string) => void;
  turnedArrived: (told: UndeadTurned) => void;
  turnedClosed: (key: number) => void;
  toldArrived: (event: EffectHookEvent) => void;
  toldClosed: (key: string) => void;
  /** One due save rolled: the next of it has another id, and there is none where the affliction is over. */
  dueRolled: (key: string, effectId: string, next: Partial<DueSave>) => void;
  /** Another turn, or no fight: what belonged to the turn before is over. */
  turnIs: (turnId: string | undefined) => void;
  /** A (re)join: what the server sends again is dropped; `all` on a campaign switch or leaving the table. */
  reset: (all?: boolean) => void;
}

export const checkKey = (requestId: string, creatureId: string) => `${requestId}:${creatureId}`;
/** A card with nothing to answer has no id: its cleric's next takes its place. */
export const turningKey = (card: Pick<UndeadTurnCard, 'id' | 'clericTokenId'>) => card.id ?? `none:${card.clericTokenId}`;

export const toldKey = (event: EffectHookEvent) => `${event.effect}:${event.characterId ?? event.tokenId}${event.burning ? `:${event.burning.gear}` : ''}`;

/** What was rolled stays until the card is closed, and a save still owed is owed on top of the new ones. */
function stillOwed(before: readonly DueSave[], now: readonly DueSave[]): DueSave[] {
  const known = new Set(before.map((s) => s.effectId));
  return [...before.map((s) => { const more = now.find((n) => n.effectId === s.effectId); return more ? { ...s, ...more, count: s.count + more.count } : s; }), ...now.filter((n) => !known.has(n.effectId))];
}

const without = <T,>(record: Record<string, T>, drop: (value: T, key: string) => boolean): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([key, value]) => !drop(value, key)));

const SENT_AGAIN = { checks: {}, rests: {}, requests: {}, events: {}, turnings: {} };
let turnedCount = 0;

/** A roll whose result the card shows; its `dice.rolled` comes before the answer. */
export async function shownOnCard<T>(answer: Promise<T>): Promise<T> {
  const count = (by: number) => useTableCards.setState((s) => ({ ownRolls: s.ownRolls + by }));
  count(1);
  try { return await answer; } finally { count(-1); }
}

export const useTableCards = create<TableCardsState>((set) => ({
  ...SENT_AGAIN,
  held: {},
  lair: null,
  legendary: null,
  turned: [],
  told: {},
  ownRolls: 0,
  checkAsked: (prompt) => set((s) => ({ checks: { ...s.checks, [checkKey(prompt.requestId, prompt.creatureId)]: prompt } })),
  checkAnswered: (requestId, creatureId) => set((s) => ({ checks: without(s.checks, (_, key) => key === checkKey(requestId, creatureId)) })),
  checkOver: (requestId) => set((s) => ({ checks: without(s.checks, (c) => c.requestId === requestId) })),
  restOffered: (offer) => set((s) => ({ rests: { ...s.rests, [offer.characterId]: offer } })),
  restOver: (offerId) => set((s) => ({ rests: without(s.rests, (o) => o.offerId === offerId) })),
  requestArrived: (state) => set((s) => {
    const others = without(s.requests, (r) => r.requestId === state.requestId);
    // Withdrawn, or ended with nothing rolled: there is nothing to read.
    if (state.status !== 'open' && (state.status === 'withdrawn' || state.creatures.every((c) => !c.result))) return { requests: others };
    return { requests: { ...s.requests, [state.requestId]: state } };
  }),
  requestClosed: (requestId) => set((s) => ({ requests: without(s.requests, (r) => r.requestId === requestId) })),
  purposeHeld: (requestId, purpose) => set((s) => ({ held: { ...s.held, [requestId]: purpose } })),
  eventArrived: (card) => set((s) => ({ events: { ...s.events, [card.id]: card } })),
  eventClosed: (id) => set((s) => ({ events: without(s.events, (c) => c.id === id) })),
  lairArrived: (notice, turnId) => set({ lair: { notice, turnId } }),
  lairClosed: () => set({ lair: null }),
  legendaryArrived: (notice, turnId) => set({ legendary: { notice, turnId } }),
  legendaryLeft: (tokenId, left) => set((s) => {
    if (!s.legendary?.notice.creatures.some((c) => c.tokenId === tokenId)) return s;
    const creatures = s.legendary.notice.creatures.map((c) => (c.tokenId === tokenId ? { ...c, left } : c));
    return { legendary: { ...s.legendary, notice: { creatures } } };
  }),
  legendaryClosed: () => set({ legendary: null }),
  turningArrived: (card) => set((s) => ({ turnings: { ...without(s.turnings, (c) => c.id === null && c.clericTokenId === card.clericTokenId), [turningKey(card)]: card } })),
  turningClosed: (key) => set((s) => ({ turnings: without(s.turnings, (_, k) => k === key) })),
  turnedArrived: (told) => set((s) => ({ turned: [...s.turned, { ...told, key: ++turnedCount }] })),
  turnedClosed: (key) => set((s) => ({ turned: s.turned.filter((t) => t.key !== key) })),
  toldArrived: (event) => set((s) => {
    const key = toldKey(event);
    const before = s.told[key]?.saves;
    return { told: { ...without(s.told, (_, k) => k === key), [key]: event.saves && before ? { ...event, saves: stillOwed(before, event.saves) } : event } };
  }),
  dueRolled: (key, effectId, next) => set((s) => {
    const held = s.told[key];
    return held?.saves ? { told: { ...s.told, [key]: { ...held, saves: held.saves.map((d) => (d.effectId === effectId ? { ...d, ...next } : d)) } } } : s;
  }),
  toldClosed: (key) => set((s) => ({ told: without(s.told, (_, k) => k === key) })),
  turnIs: (turnId) => set((s) => {
    const over = (held: OfTurn<unknown> | null) => held !== null && (turnId === undefined || held.turnId !== turnId);
    if (!over(s.lair) && !over(s.legendary)) return s;
    return { ...(over(s.lair) && { lair: null }), ...(over(s.legendary) && { legendary: null }) };
  }),
  // The lair, the legendary actions and the results are not sent again, so a rejoin keeps them: the turn ends the first two.
  reset: (all = false) => set(all ? { ...SENT_AGAIN, held: {}, lair: null, legendary: null, turned: [], told: {} } : SENT_AGAIN),
}));
