/**
 * useCombatEventsSync with a stand-in server (Mistwarden, 2026-12-19): a full save round through the store as the
 * screens will drive it (request, prompt, save, event resolved, apply), the refetch after a rejoin (asked by
 * TableTurnPrompts, done here by hand), a fight's end, a campaign switch, and a reaction card resolved while
 * TableTurnPrompts is not mounted (the page's loading screen).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { allEvents, eventsAwaitingApply, eventsOfRound, openReactionCards, pendingSaves, useCombatEvents } from '@/stores/combatEventsStore';
import { NOTHING_BEFORE, useBeforeFight } from '@/stores/beforeFightStore';
import { useGameStore } from '@/stores/gameStore';
import { useHidden } from '@/components/sheet/tab-sheet/hiding';
import { useTableCards } from '@/stores/tableCardsStore';
import { useTargets } from '@/stores/targetStore';
import { useSheetView } from '@/components/sheet/useSheetView';
import type { CombatEventSent, CombatRequest, CombatSaveAnswer, CombatSavePrompt } from '@/utils/rules/effects/combatEvent';
import type { ReactionOffer } from '@/types/economy';

const handlers = new Map<string, (data: never) => void>();
const push = (event: string, data: unknown) => act(() => handlers.get(event)?.(data as never));

/** What the server holds and sends: one event at a time, and its prompt while the save waits. */
const server = {
  event: null as CombatEventSent | null,
  prompt: null as CombatSavePrompt | null,
  offer: null as ReactionOffer | null,
  requests: 0,
  send() {
    if (server.event) push('combat.event', server.event);
  },
};

const client = {
  onCombatEvent: vi.fn((cb: (e: CombatEventSent) => void) => handlers.set('combat.event', cb)),
  onCombatSavePrompt: vi.fn((cb: (p: CombatSavePrompt) => void) => handlers.set('combat.save.prompt', cb)),
  onReactionOffer: vi.fn((cb: (o: ReactionOffer) => void) => handlers.set('reaction.offer', cb)),
  onReactionResolved: vi.fn((cb: (r: { id: string }) => void) => handlers.set('reaction.resolved', cb)),
  ...Object.fromEntries(Object.entries({
    onCombatArea: 'combat.area', onCheckPrompt: 'check.prompt', onCheckAnswered: 'check.answered', onCheckOver: 'check.over', onCheckState: 'check.state', onRestOffer: 'rest.offer', onRestOver: 'rest.over', onEventPrompt: 'event.prompt', onEventPromptClosed: 'event.prompt.close',
    onStealthKept: 'stealth.kept', onRestNight: 'rest.night', onTravelPace: 'travel.pace', onStealthHiding: 'stealth.hiding', onStealthEnded: 'stealth.ended', onLairTurn: 'initiative.lair', onLegendaryActions: 'initiative.legendary', onCreatureState: 'token.creature.state', onTurnUndeadCard: 'undead.turn.card', onTurnUndeadClosed: 'undead.turn.closed', onUndeadTurned: 'undead.turned',
  }).map(([method, event]) => [method, (cb: (data: never) => void) => handlers.set(event, cb)])),
  on: vi.fn((event: string, cb: (data: never) => void) => handlers.set(event, cb)),
  off: vi.fn((event: string) => handlers.delete(event)),
  emitDiceHand: vi.fn((_ids: string[]) => undefined),
  emitReactionsRequestState: vi.fn(() => {
    server.requests += 1;
    // As handlers/economy.ts: the open cards, then the open prompts, then the open events.
    if (server.offer) push('reaction.offer', server.offer);
    if (server.prompt) push('combat.save.prompt', server.prompt);
    server.send();
  }),
  requestCombat: vi.fn(async (request: CombatRequest) => {
    const r = request as Extract<CombatRequest, { kind: 'save' }>;
    server.event = {
      id: 'e1', kind: 'save', stage: 'rolled', groupId: null, actor: { tokenId: 'orc', mapId: r.mapId, name: 'Orc' },
      targets: [{ creature: { tokenId: 'pc', mapId: r.mapId, name: 'Aldra' }, pending: true }],
      // A player is not sent the GM's DC on the event; their prompt carries it (their own save).
      against: { kind: 'dc', ability: r.ability! }, round: 3, turn: null, secret: false, createdAt: '2026-12-19T10:00:00.000Z',
    };
    server.prompt = { eventId: 'e1', tokenId: 'pc', mapId: r.mapId, name: 'Aldra', ability: r.ability!, dc: 15, by: 'Orc', spell: 'Fireball' };
    server.send();
    push('combat.save.prompt', server.prompt);
    return { ok: true as const, eventId: 'e1', groupId: null };
  }),
  answerSave: vi.fn(async (answer: CombatSaveAnswer) => {
    server.prompt = null;
    server.event = { ...server.event!, stage: 'resolved', targets: [{ creature: { tokenId: answer.tokenId, mapId: 'map-1', name: 'Aldra' }, roll: { rollId: 'r1', total: 9, face: 7 }, outcome: 'fail', damage: { applied: false } }] };
    server.send();
    return { ok: true as const };
  }),
  applyCombatEvent: vi.fn(async () => {
    server.event = { ...server.event!, stage: 'applied', targets: server.event!.targets.map((t) => ({ ...t, damage: { applied: true, amount: 21 } })) };
    server.send();
    return { ok: true as const };
  }),
};
let joinedEpoch = 1;
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: client, joinedEpoch }) }));

import { AuthContext } from '@/contexts/AuthContext';
import { useStandIns } from '@/utils/standIns';
import { AREA_MOMENT_MS, useCombatEventsSync } from '../useCombatEventsSync';

const store = () => useCombatEvents.getState();

beforeEach(() => {
  handlers.clear();
  server.event = null;
  server.prompt = null;
  server.offer = null;
  server.requests = 0;
  joinedEpoch = 1;
  store().reset();
  useGameStore.getState().clearGameState();
});

describe('a save round', () => {
  it('goes request, prompt, save, resolved, apply through the store', async () => {
    renderHook(() => useCombatEventsSync('c1'));
    // The hook does not ask itself: TableTurnPrompts does, once, where the reaction card listeners are.
    expect(server.requests).toBe(0);

    // The GM's Fireball: the player's creature waits.
    await act(() => client.requestCombat({ kind: 'save', mapId: 'map-1', actorTokenId: 'orc', targetTokenIds: ['pc'], ability: 'dex', dc: 15 }));
    expect(pendingSaves(store())).toEqual([server.prompt]);
    expect(eventsOfRound(store(), 3).map((e) => e.stage)).toEqual(['rolled']);
    expect(eventsOfRound(store(), 3)[0].against).toEqual({ kind: 'dc', ability: 'dex' });

    // The player rolls it: the prompt closes, the event waits for the GM.
    const prompt = pendingSaves(store())[0];
    const answered = await act(() => client.answerSave({ eventId: prompt.eventId, tokenId: prompt.tokenId, choice: 'roll' }));
    if (answered.ok) act(() => store().promptAnswered(prompt.eventId, prompt.tokenId));
    expect(pendingSaves(store())).toEqual([]);
    expect(eventsAwaitingApply(store()).map((e) => e.id)).toEqual(['e1']);
    expect(eventsAwaitingApply(store())[0].targets[0].damage?.amount).toBeUndefined();

    // The GM applies it.
    await act(() => client.applyCombatEvent());
    expect(eventsAwaitingApply(store())).toEqual([]);
    expect(eventsOfRound(store(), 3)[0]).toMatchObject({ stage: 'applied', targets: [{ outcome: 'fail', damage: { applied: true, amount: 21 } }] });
  });
});

it('lets go of every attack once the server has deleted them: applied ones too, whose card says what was not set', async () => {
  renderHook(() => useCombatEventsSync('c1'));
  await act(() => client.requestCombat({ kind: 'save', mapId: 'map-1', actorTokenId: 'orc', targetTokenIds: ['pc'], ability: 'dex', dc: 15 }));
  push('combat.event', { ...server.event!, id: 'e2', stage: 'applied', awaitsForm: ['pc'] });
  push('reaction.offer', { id: 'o1', eventId: 'e1' });
  act(() => useTargets.setState({ result: { source: { key: 'k', name: 'Polymorph', symbol: null }, actorTokenId: 'orc', targets: [], eventIds: ['e2'] } }));
  push('combat.cleared', undefined);
  expect([allEvents(store()), pendingSaves(store()), openReactionCards(store()), useTargets.getState().result]).toEqual([[], [], [], null]);
});

describe('a rejoin', () => {
  it('empties the store and asks once; the server sends the open event and prompt again', async () => {
    const { rerender } = renderHook(() => useCombatEventsSync('c1'));
    await act(() => client.requestCombat({ kind: 'save', mapId: 'map-1', actorTokenId: 'orc', targetTokenIds: ['pc'], ability: 'dex', dc: 15 }));
    // Something stale from before the drop, which the server no longer holds open.
    act(() => store().promptArrived({ ...server.prompt!, eventId: 'gone' }));
    expect(pendingSaves(store())).toHaveLength(2);

    joinedEpoch = 2;
    rerender();
    expect(pendingSaves(store())).toEqual([]);
    // TableTurnPrompts' ask on the same rejoin.
    client.emitReactionsRequestState();
    expect(pendingSaves(store()).map((p) => p.eventId)).toEqual(['e1']);
    expect(eventsOfRound(store(), 3).map((e) => e.id)).toEqual(['e1']);
  });

  it('drops a fight\'s applied events when it ends, and keeps what still waits', async () => {
    renderHook(() => useCombatEventsSync('c1'));
    act(() => useGameStore.getState().setCombatState({ ...useGameStore.getState().combat, active: true, round: 3 }));
    await act(() => client.requestCombat({ kind: 'save', mapId: 'map-1', actorTokenId: 'orc', targetTokenIds: ['pc'], ability: 'dex', dc: 15 }));
    act(() => store().eventArrived({ ...server.event!, id: 'done', stage: 'applied' }));
    act(() => useGameStore.getState().setCombatState({ ...useGameStore.getState().combat, active: false }));
    expect(eventsOfRound(store(), 3).map((e) => e.id)).toEqual(['e1']);
  });

  it('takes its listeners off through the client on unmount, and leaves nothing in the store', async () => {
    const { unmount } = renderHook(() => useCombatEventsSync('c1'));
    await act(() => client.requestCombat({ kind: 'save', mapId: 'map-1', actorTokenId: 'orc', targetTokenIds: ['pc'], ability: 'dex', dc: 15 }));
    expect(allEvents(store())).toHaveLength(1);
    unmount();
    for (const event of ['combat.event', 'combat.save.prompt', 'reaction.offer', 'reaction.resolved']) expect(client.off).toHaveBeenCalledWith(event, expect.any(Function));
    expect(allEvents(store())).toEqual([]);
    expect(pendingSaves(store())).toEqual([]);
  });
});

const card: ReactionOffer = {
  id: 'card-1', kind: 'event', eventId: 'e1', reactorTokenId: 'pc', mapId: 'map-1', reactorName: 'Aldra', triggerTokenId: 'orc', triggerName: 'Orc',
  text: "Orc's attack hits you.", mode: 'suggest', expiresAt: null,
};

describe('a campaign switch', () => {
  it('empties the store before the next campaign\'s join: nothing of the last one shows over it', async () => {
    const { rerender } = renderHook(({ id }) => useCombatEventsSync(id), { initialProps: { id: 'c1' } });
    await act(() => client.requestCombat({ kind: 'save', mapId: 'map-1', actorTokenId: 'orc', targetTokenIds: ['pc'], ability: 'dex', dc: 15 }));
    push('reaction.offer', card);
    expect(openReactionCards(store())).toHaveLength(1);

    // The campaign changes, the join not yet: emptied by the id alone.
    rerender({ id: 'c2' });
    expect(allEvents(store())).toEqual([]);
    expect(pendingSaves(store())).toEqual([]);
    expect(openReactionCards(store())).toEqual([]);

    // The provider drops the join (epoch 0) while the next campaign loads: emptied by the epoch alone.
    push('reaction.offer', card);
    expect(openReactionCards(store())).toHaveLength(1);
    joinedEpoch = 0;
    rerender({ id: 'c2' });
    expect(openReactionCards(store())).toEqual([]);
  });
});

describe('the table\'s other cards', () => {
  const cards = () => useTableCards.getState();
  const prompt = { requestId: 'q1', creatureId: 'pc', characterId: 'pc', tokenId: null, name: 'Aldra', check: { kind: 'save', ability: 'dex' }, label: 'Dexterity Save' };
  const turn = (turnId: string | undefined, active = true) => act(() => useGameStore.getState().setCombatState({ ...useGameStore.getState().combat, active, turnId }));

  it('keeps a check until it is answered or over, and once though it is sent again after a rejoin', () => {
    const { rerender } = renderHook(() => useCombatEventsSync('c1'));
    push('check.prompt', prompt);
    push('check.prompt', prompt);
    expect(Object.keys(cards().checks)).toEqual(['q1:pc']);
    joinedEpoch = 2;
    rerender();
    expect(cards().checks).toEqual({});
    push('check.prompt', prompt);
    push('check.answered', { requestId: 'q1', creatureId: 'pc' });
    expect(cards().checks).toEqual({});
    push('check.prompt', prompt);
    push('check.over', { requestId: 'q1', withdrawn: true });
    expect(cards().checks).toEqual({});
  });

  it('keeps one rest card a character, until it is over or another join', () => {
    const { rerender } = renderHook(() => useCombatEventsSync('c1'));
    push('rest.offer', { offerId: 'o1', characterId: 'pc', name: 'Brann', rest: 'short' });
    push('rest.offer', { offerId: 'o2', characterId: 'pc', name: 'Brann', rest: 'long' });
    expect(cards().rests).toMatchObject({ pc: { offerId: 'o2' } });
    push('rest.over', { offerId: 'o1', characterId: 'pc' });
    expect(Object.keys(cards().rests)).toEqual(['pc']);
    push('rest.over', { offerId: 'o2', characterId: 'pc' });
    expect(cards().rests).toEqual({});
    push('rest.offer', { offerId: 'o3', characterId: 'pc', name: 'Brann', rest: 'long' });
    joinedEpoch = 2;
    rerender();
    expect(cards().rests).toEqual({});
  });

  it('closes a reminder and a Turn Undead card as the server says', () => {
    renderHook(() => useCombatEventsSync('c1'));
    push('event.prompt', { id: 'p1', labels: ['Injury'], who: null });
    push('undead.turn.card', { id: 'u1', clericTokenId: 'cl', targets: [] });
    expect([Object.keys(cards().events), Object.keys(cards().turnings)]).toEqual([['p1'], ['u1']]);
    push('event.prompt.close', { id: 'p1' });
    push('undead.turn.closed', { id: 'u1', choice: 'skip' });
    expect([cards().events, cards().turnings]).toEqual([{}, {}]);
  });

  it('holds a lair and the legendary actions through a rejoin in the same turn, and ends them with the turn and the fight', () => {
    const { rerender } = renderHook(() => useCombatEventsSync('c1'));
    turn('t1');
    push('initiative.lair', { round: 2, held: true, lairs: [] });
    push('initiative.legendary', { creatures: [{ tokenId: 'wyrm', mapId: 'm1', name: 'Emberwyrm', left: 3 }] });
    push('token.creature.state', { mapId: 'm1', tokenId: 'wyrm', creature: { legendary: { left: 1 } } });
    joinedEpoch = 2;
    rerender();
    expect(cards().lair?.notice.round).toBe(2);
    expect(cards().legendary?.notice.creatures[0].left).toBe(1);
    turn('t2');
    expect([cards().lair, cards().legendary]).toEqual([null, null]);
    push('initiative.lair', { round: 3, held: false, lairs: [] });
    turn('t2', false);
    expect(cards().lair).toBeNull();
  });

  it('keeps what counts before a fight, and nothing of an earlier visit to the table', () => {
    const { rerender } = renderHook(() => useCombatEventsSync('c1'));
    push('rest.night', { night: null, canWatch: [{ characterId: 'a', name: 'Aria' }] });
    push('travel.pace', { pace: { pace: 'fast', passivePerceptionModifier: -5, canUseStealth: false } });
    push('stealth.hiding', { mapId: 'm1', hidden: [{ tokenId: 'g', total: 12 }] });
    expect(useBeforeFight.getState()).toMatchObject({ canWatch: [{ characterId: 'a' }], pace: { pace: 'fast' }, hiding: { hidden: [{ total: 12 }] } });
    joinedEpoch = 2;
    rerender();
    expect(useBeforeFight.getState()).toEqual(NOTHING_BEFORE);
  });

  it('puts a creature\'s concentration on its token, and takes it off again', () => {
    useGameStore.setState({ tokensMapId: 'm1', tokens: { mage: { id: 'mage', creatureState: { form: { name: 'bat', size: { width: 1, height: 1 } } } } as never } });
    renderHook(() => useCombatEventsSync('c1'));
    const state = () => useGameStore.getState().tokens.mage.creatureState;
    push('token.creature.state', { mapId: 'm1', tokenId: 'mage', creature: { legendary: null, concentration: { spell: 'Bless' } } });
    expect(state()).toMatchObject({ form: { name: 'bat' }, concentration: { spell: 'Bless' } });
    // One of another map is not this token's.
    push('token.creature.state', { mapId: 'm2', tokenId: 'mage', creature: { legendary: null, concentration: null } });
    expect(state()?.concentration).toBeDefined();
    push('token.creature.state', { mapId: 'm1', tokenId: 'mage', creature: { legendary: null, concentration: null } });
    expect(state()?.concentration).toBeUndefined();
    useGameStore.setState({ tokens: {}, tokensMapId: null });
  });

  it('empties everything on a campaign switch', () => {
    const { rerender } = renderHook(({ id }) => useCombatEventsSync(id), { initialProps: { id: 'c1' } });
    push('undead.turned', { mapId: 'm1', clericTokenId: 'cl', results: [] });
    expect(cards().turned).toHaveLength(1);
    rerender({ id: 'c2' });
    expect(cards().turned).toEqual([]);
  });
});

describe('an area going off', () => {
  afterEach(() => void vi.useRealTimers());
  const area = { eventId: 'e1', area: { mapId: 'm', shape: 'sphere', anchorX: 1, anchorY: 1, sizeFt: 20 }, secret: false };

  it('is there for its moment, then gone, and a reset takes it along', () => {
    vi.useFakeTimers();
    renderHook(() => useCombatEventsSync('c1'));
    push('combat.area', area);
    expect(store().moments.e1).toMatchObject({ ...area, at: Date.now() });
    act(() => void vi.advanceTimersByTime(AREA_MOMENT_MS));
    expect(store().moments).toEqual({});
    push('combat.area', area);
    store().reset();
    expect(store().moments).toEqual({});
  });
});

describe('hiding', () => {
  it('that an attack or a spell ended goes from the sheet, whether or not one is open; another token\'s stays', () => {
    renderHook(() => useCombatEventsSync('c1'));
    useHidden.setState({ pc: { mapId: 'm', total: 17 }, cat: { mapId: 'm', total: 9 } }, true);
    push('stealth.ended', { tokenId: 'pc' });
    expect(useHidden.getState()).toEqual({ cat: { mapId: 'm', total: 9 } });
    useHidden.setState({}, true);
  });

  it('kept by the server is on the sheet of any page of its roller, and nothing of an earlier visit to the table stays', () => {
    useHidden.setState({ cat: { mapId: 'm', total: 9 } }, true);
    renderHook(() => useCombatEventsSync('c1'));
    expect(useHidden.getState()).toEqual({});
    push('stealth.kept', { tokenId: 'pc', mapId: 'm', total: 14 });
    push('stealth.kept', { tokenId: 'pc', mapId: 'm', total: 18 });
    expect(useHidden.getState()).toEqual({ pc: { mapId: 'm', total: 18 } });
    useHidden.setState({}, true);
  });
});

describe('a reaction card', () => {
  it('resolved while TableTurnPrompts is not mounted (the page loads) does not come back when it asks again', () => {
    // Only the hook is mounted, as on the page's loading screen: it hears the card and its end.
    renderHook(() => useCombatEventsSync('c1'));
    server.offer = card;
    push('reaction.offer', card);
    expect(openReactionCards(store()).map((o) => o.id)).toEqual(['card-1']);
    server.offer = null;
    push('reaction.resolved', { id: 'card-1', choice: 'skip', by: 'timeout' });
    expect(openReactionCards(store())).toEqual([]);
    // TableTurnPrompts mounts again and asks: the server holds no card, none comes back.
    client.emitReactionsRequestState();
    expect(openReactionCards(store())).toEqual([]);
  });
});

describe('a stand-in for a player who is away', () => {
  const as = (id: string) => ({ children }: { children: ReactNode }) => <AuthContext.Provider value={{ user: { id } } as never}>{children}</AuthContext.Provider>;
  const prompt: CombatSavePrompt = { eventId: 'e1', tokenId: 'pc', mapId: 'map-1', name: 'Aldra', ability: 'dex', dc: 15, by: 'Orc', spell: 'Fireball' };
  const said = (standIn: unknown) => push('roster.updated', { action: 'character.standIn', campaignId: 'c1', characterId: 'aldra', userId: 'mara', standIn });
  beforeEach(() => useStandIns.setState({ held: {}, changes: 0 }));

  it('keeps no open card of the character when it ends', () => {
    renderHook(() => useCombatEventsSync('c1'), { wrapper: as('tomas') });
    said({ userId: 'tomas', until: 'session' });
    push('combat.save.prompt', prompt);
    expect(pendingSaves(store())).toHaveLength(1);
    said(null);
    expect(pendingSaves(store())).toEqual([]);
    expect(useStandIns.getState().held).toEqual({});
  });

  it('leaves the cards of everyone else alone', () => {
    renderHook(() => useCombatEventsSync('c1'), { wrapper: as('ben') });
    push('combat.save.prompt', prompt);
    said({ userId: 'tomas', until: 'session' });
    expect(pendingSaves(store())).toHaveLength(1);
  });
});

it('tells the server on each join, and with each change, whose dice are thrown by hand here', () => {
  localStorage.setItem('sheet-view:pc', JSON.stringify({ realDice: true }));
  localStorage.setItem('sheet-view:other', JSON.stringify({ oneColumn: true }));
  client.emitDiceHand.mockClear();
  const { result } = renderHook(() => { useCombatEventsSync('c1'); return useSheetView('other'); });
  expect(client.emitDiceHand).toHaveBeenLastCalledWith(['pc']);
  act(() => result.current.set({ realDice: true }));
  expect(client.emitDiceHand.mock.lastCall![0].sort()).toEqual(['other', 'pc']);
  localStorage.clear();
});
