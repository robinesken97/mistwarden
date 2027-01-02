/**
 * The table's Log tab (Mistwarden, 2026-12-23): the stream, the foot and the head's actions joined. What the
 * parts do is tested with each of them; here: one listener for every message of the server, none left behind,
 * and each role's head.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import DesktopTable from '@/components/campaign/DesktopTable';
import { CombatSavePrompts } from '@/components/campaign/combat/CombatPrompts';
import { TableHosts } from '@/components/campaign/tableHosts';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { CampaignRole, type Campaign, type DiceRolledEvent } from '@/types';
import LogPanel from '../LogPanel';

vi.mock('../../AskCheckDialog', () => ({ default: () => <p>The check window</p> }));
vi.mock('../../StealthWindow', () => ({ default: () => <p>The Stealth window</p> }));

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
vi.mock('@/hooks/useLeaveGuard', () => ({ useLeavePage: () => () => undefined, useLeaveGuard: () => undefined }));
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

  it('opens no window for a roll of the DM\'s that some players are sent too', async () => {
    table.role = CampaignRole.GM;
    render(<LogPanel />);
    await act(async () => {});
    const arrives = (more: object) => act(async () => { listeners.get('dice.rolled')!.forEach((fn) => fn({ ...roll, userId: me.id, secret: true, ...more } as never)); });
    await arrives({ toMembers: true });
    expect(screen.queryByRole('dialog', { name: 'Secret roll' })).toBeNull();
    await arrives({ id: 'r-2' });
    expect(screen.getByRole('dialog', { name: 'Secret roll' })).toBeInTheDocument();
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

  it('keeps its boxes, what is typed and the focus when the layout turns compact, where the foot then scrolls', async () => {
    table.role = CampaignRole.PLAYER;
    const panel = (compact: boolean) => <LayoutProvider compact={compact}><LogPanel /></LayoutProvider>;
    const { container, rerender } = render(panel(false));
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Write a roll' }));
    const box = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
    const [dice, message] = [box('Dice expression'), box('Chat message')];
    fireEvent.change(dice, { target: { value: '2d6+' } });
    fireEvent.change(message, { target: { value: 'half a sentence' } });
    message.focus();
    const foot = container.firstElementChild!.lastElementChild!;
    expect(foot.className).not.toContain('overflow-y-auto');

    rerender(panel(true));

    expect([box('Dice expression'), box('Chat message')]).toEqual([dice, message]);
    expect([dice.value, message.value]).toEqual(['2d6+', 'half a sentence']);
    expect(document.activeElement).toBe(message);
    expect(foot.className).toContain('overflow-y-auto');
  });

  it.each([CampaignRole.GM, CampaignRole.PLAYER])('asks for checks and compares Stealth from here, for the DM of a 5E campaign alone (%s)', async (role) => {
    table.role = role;
    Object.assign(campaign, { gameSystem: 'FIFTH_EDITION' });
    render(<LogPanel />);
    await act(async () => {});
    const dm = role === CampaignRole.GM;
    expect(!!screen.queryByRole('button', { name: 'Ask for a check' })).toBe(dm);
    if (dm) {
      fireEvent.click(screen.getByRole('button', { name: 'Ask for a check' }));
      expect(screen.getByText('The check window')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'More' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Compare Stealth' }));
      expect(screen.getByText('The Stealth window')).toBeInTheDocument();
    }
    Object.assign(campaign, { gameSystem: undefined });
  });

  it('leaves the head alone while another tab has it', async () => {
    table.role = CampaignRole.GM;
    useTableChrome.setState({ panelHeader: { tab: 'notes', el: head } });
    render(<LogPanel />);
    await act(async () => {});
    expect(head).toBeEmptyDOMElement();
  });
});

it('keeps a half-built roll when a save card arrives at a phone\'s table and takes the sheet down to its head', async () => {
  table.role = CampaignRole.PLAYER;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {} }));
  useGameStore.setState({ sessionTab: 'initiative' });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <LayoutProvider compact layout="phone">
          <TableHosts parts={{ map: <div />, session: <LogPanel />, party: <div /> }}>
            <DesktopTable layout="phone" campaign={campaign as unknown as Campaign} isOwner={false} onOpenTool={vi.fn()} onOpenShortcuts={vi.fn()} onLeft={vi.fn()} />
          </TableHosts>
          <TableNoticeHost />
          <CombatSavePrompts socket={{ answerSave: vi.fn(), resolveCombatEvent: vi.fn(), applyCombatEvent: vi.fn(), undoCombatEvent: vi.fn() }} automation={{}} />
        </LayoutProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  await act(async () => {});
  fireEvent.click(screen.getByRole('tab', { name: /^Dice/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Write a roll' }));
  const dice = screen.getByRole<HTMLInputElement>('textbox', { name: 'Dice expression' });
  dice.focus();
  fireEvent.change(dice, { target: { value: '2d6+' } });
  fireEvent.click(screen.getByRole('button', { name: 'Secret rolls' }));
  act(() => (document.activeElement as HTMLElement).blur());
  const dock = document.getElementById('wide-panel')!;
  expect(dock.querySelector('[inert]')).toBeNull();

  act(() => useCombatEvents.getState().promptArrived({ eventId: 'e1', tokenId: 'orc', mapId: 'm1', name: 'Grak', ability: 'dex', dc: 15, by: 'Maren', spell: 'Fireball' }));
  expect(screen.getByRole('region', { name: 'Saving throw' })).toBeInTheDocument();
  expect(dock.querySelector('[inert]')).toContainElement(dice);

  // A press on the head brings the sheet back.
  fireEvent.click(dock);
  expect(dock.querySelector('[inert]')).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Dice expression' })).toBe(dice);
  expect(dice.value).toBe('2d6+');
  expect(screen.getByRole('button', { name: 'Secret rolls' })).toHaveAttribute('aria-pressed', 'true');
  window.localStorage.clear();

  useCombatEvents.getState().reset();
  vi.unstubAllGlobals();
});
