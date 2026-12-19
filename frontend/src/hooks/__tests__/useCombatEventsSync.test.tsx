/**
 * useCombatEventsSync with a stand-in server (Mistwarden, 2026-12-19): a full save round through the store as the
 * screens will drive it (request, prompt, save, event resolved, apply), the refetch after a rejoin (asked by
 * TableTurnPrompts, done here by hand), and a fight's end.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { eventsAwaitingApply, eventsOfRound, pendingSaves, useCombatEvents } from '@/stores/combatEventsStore';
import { useGameStore } from '@/stores/gameStore';
import type { CombatEventSent, CombatRequest, CombatSaveAnswer, CombatSavePrompt } from '@/utils/rules/effects/combatEvent';

const handlers = new Map<string, (data: never) => void>();
const push = (event: string, data: unknown) => act(() => handlers.get(event)?.(data as never));

/** What the server holds and sends: one event at a time, and its prompt while the save waits. */
const server = {
  event: null as CombatEventSent | null,
  prompt: null as CombatSavePrompt | null,
  requests: 0,
  send() {
    if (server.event) push('combat.event', server.event);
  },
};

const client = {
  onCombatEvent: vi.fn((cb: (e: CombatEventSent) => void) => handlers.set('combat.event', cb)),
  onCombatSavePrompt: vi.fn((cb: (p: CombatSavePrompt) => void) => handlers.set('combat.save.prompt', cb)),
  off: vi.fn((event: string) => handlers.delete(event)),
  emitReactionsRequestState: vi.fn(() => {
    server.requests += 1;
    // As handlers/economy.ts: the open events, then the open prompts.
    server.send();
    if (server.prompt) push('combat.save.prompt', server.prompt);
  }),
  requestCombat: vi.fn(async (request: CombatRequest) => {
    const r = request as Extract<CombatRequest, { kind: 'save' }>;
    server.event = {
      id: 'e1', kind: 'save', stage: 'rolled', groupId: null, actor: { tokenId: 'orc', mapId: r.mapId, name: 'Orc' },
      targets: [{ creature: { tokenId: 'pc', mapId: r.mapId, name: 'Aldra' }, pending: true }],
      // A player is not sent the GM's DC on the event; their prompt carries it (their own save).
      against: { kind: 'dc', ability: r.ability }, round: 3, turn: null, secret: false, createdAt: '2026-12-19T10:00:00.000Z',
    };
    server.prompt = { eventId: 'e1', tokenId: 'pc', mapId: r.mapId, name: 'Aldra', ability: r.ability, dc: 15, by: 'Orc', spell: 'Fireball' };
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
  server.requests = 0;
  joinedEpoch = 1;
  store().reset();
  useGameStore.getState().clearGameState();
});

describe('a save round', () => {
  it('goes request, prompt, save, resolved, apply through the store', async () => {
    renderHook(() => useCombatEventsSync());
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
    const { rerender } = renderHook(() => useCombatEventsSync());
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
    renderHook(() => useCombatEventsSync());
    act(() => useGameStore.getState().setCombatState({ ...useGameStore.getState().combat, active: true, round: 3 }));
    await act(() => client.requestCombat({ kind: 'save', mapId: 'map-1', actorTokenId: 'orc', targetTokenIds: ['pc'], ability: 'dex', dc: 15 }));
    act(() => store().eventArrived({ ...server.event!, id: 'done', stage: 'applied' }));
    act(() => useGameStore.getState().setCombatState({ ...useGameStore.getState().combat, active: false }));
    expect(eventsOfRound(store(), 3).map((e) => e.id)).toEqual(['e1']);
  });

  it('takes its listeners off through the client on unmount', () => {
    const { unmount } = renderHook(() => useCombatEventsSync());
    unmount();
    expect(client.off).toHaveBeenCalledWith('combat.event', expect.any(Function));
    expect(client.off).toHaveBeenCalledWith('combat.save.prompt', expect.any(Function));
  });
});
