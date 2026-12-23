/**
 * The table's Log tab (Mistwarden, 2026-12-23): the stream, the foot and the head's actions joined. What the
 * parts do is tested with each of them; here: one listener for every message of the server, none left behind,
 * and each role's head.
 */

import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { CampaignRole, type DiceRolledEvent } from '@/types';
import LogPanel from '../LogPanel';

type Listener = (data: never) => void;
const listeners = new Map<string, Set<Listener>>();
const listen = (name: string) => (fn: Listener) => { listeners.set(name, (listeners.get(name) ?? new Set()).add(fn)); };
const EVENTS = ['dice.rolled', 'dice.rolled.secret', 'combat.event', 'dice.historyCleared', 'chat.message', 'chat.system'];
const socket = {
  onDiceRolled: listen('dice.rolled'),
  onDiceRolledSecret: listen('dice.rolled.secret'),
  onCombatEvent: listen('combat.event'),
  onDiceHistoryCleared: listen('dice.historyCleared'),
  onChatMessage: listen('chat.message'),
  onChatSystem: listen('chat.system'),
  off: (name: string, fn: Listener) => { listeners.get(name)?.delete(fn); },
};
const counts = () => EVENTS.map((name) => listeners.get(name)?.size ?? 0);
// A roll is heard twice on purpose: by the list and by the window that shows your own secret result.
const MOUNTED = [2, 1, 1, 1, 1, 1];

const table = vi.hoisted(() => ({ role: 'PLAYER', history: [] as unknown[], rings: 0 }));
// Every row draws one ring, so the rings drawn count the rows drawn.
vi.mock('../parts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../parts')>();
  return { ...real, LogRing: (props: Parameters<typeof real.LogRing>[0]) => { table.rings += 1; return real.LogRing(props); } };
});
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, status: 'connected', joinedEpoch: 1 }) }));
const me = { id: 'me', displayName: 'Dana' };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: me }) }));
const campaign = { id: 'c-1', status: 'ACTIVE', memberships: [], characters: [] };
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign, userRole: table.role }) }));
vi.mock('@/services/api', () => {
  const api = new Proxy({}, {
    get: (_target, key) => async () => (key === 'getCampaignLog' ? { items: table.history, pagination: { limit: 50, hasMore: false, nextCursor: null } } : { macros: [] }),
  });
  return { api, default: api };
});

const roll: DiceRolledEvent = {
  id: 'r-1', userId: 'them', userName: 'Wilhelma', characterName: 'Brann', expression: '1d20', result: 11, purpose: 'Perception',
  breakdown: { expression: '1d20', rolls: [], total: 11, formula: '11' } as unknown as DiceRolledEvent['breakdown'], timestamp: new Date().toISOString(), secret: false,
};

let head: HTMLElement;
beforeEach(() => {
  listeners.clear();
  head = document.body.appendChild(document.createElement('div'));
  useTableChrome.setState({ panelHeader: { tab: 'log', el: head } });
  useGameStore.getState().setSessionTab('log');
});
afterEach(() => {
  useTableChrome.setState({ panelHeader: null });
  head.remove();
});

describe('LogPanel', () => {
  it.each([CampaignRole.GM, CampaignRole.PLAYER, CampaignRole.SPECTATOR])('listens once for each message and lets go when it leaves (%s)', async (role) => {
    table.role = role;
    const { unmount } = render(<LogPanel />);
    await act(async () => {});
    expect(counts()).toEqual(MOUNTED);

    await act(async () => { listeners.get('dice.rolled')!.forEach((fn) => fn(roll as never)); });
    expect(screen.getAllByText('Perception')).toHaveLength(1);
    expect(counts()).toEqual(MOUNTED);
    // The clearings are the DM's alone.
    expect(!!screen.queryByRole('button', { name: 'More' })).toBe(role === CampaignRole.GM);

    unmount();
    expect(counts()).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('shows the result of your own secret roll in one window', async () => {
    table.role = CampaignRole.PLAYER;
    render(<LogPanel />);
    await act(async () => {});
    await act(async () => { listeners.get('dice.rolled')!.forEach((fn) => fn({ ...roll, userId: me.id, secret: true } as never)); });
    expect(screen.getAllByRole('dialog', { name: 'Secret roll' })).toHaveLength(1);
  });

  // The list at its newest holds 400 (held.ts): one under, so that the arrival drops none.
  it('draws only the new entry when one arrives in a full list', async () => {
    table.history = Array.from({ length: 399 }, (_, i) => ({ kind: 'roll', roll: { ...roll, id: `old-${i}`, timestamp: new Date(Date.now() - (399 - i) * 60_000).toISOString() } }));
    render(<LogPanel />);
    await act(async () => {});
    expect(table.rings).toBeGreaterThanOrEqual(399);
    table.rings = 0;
    await act(async () => { listeners.get('dice.rolled')!.forEach((fn) => fn({ ...roll, id: 'new', userId: 'other', characterName: 'Odo', timestamp: new Date().toISOString() } as never)); });
    await waitFor(() => expect(screen.getByText('Odo')).toBeInTheDocument());
    // The new row and, where it opens a turn of its own, that turn's head.
    expect(table.rings).toBeGreaterThan(0);
    expect(table.rings).toBeLessThanOrEqual(2);
    table.history = [];
  }, 30_000);

  it('leaves the head alone while another tab has it', async () => {
    table.role = CampaignRole.GM;
    useTableChrome.setState({ panelHeader: { tab: 'notes', el: head } });
    render(<LogPanel />);
    await act(async () => {});
    expect(head).toBeEmptyDOMElement();
  });
});
