/**
 * useCombatEventsSync with a stand-in server (Mistwarden, 2026-12-19): a full save round through the store as the
 * screens will drive it (request, prompt, save, event resolved, apply), the refetch after a rejoin (asked by
 * TableTurnPrompts, done here by hand), a fight's end, a campaign switch, and a reaction card resolved while
 * TableTurnPrompts is not mounted (the page's loading screen).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { allEvents, eventsAwaitingApply, eventsOfRound, openReactionCards, pendingSaves, useCombatEvents } from '@/stores/combatEventsStore';
import { useGameStore } from '@/stores/gameStore';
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
  off: vi.fn((event: string) => handlers.delete(event)),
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

import { useCombatEventsSync } from '../useCombatEventsSync';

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
