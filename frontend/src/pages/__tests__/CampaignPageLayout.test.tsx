/**
 * The campaign page's wide and tablet arrangements, and a change between them.
 *
 * From 1,024 px wide the page draws the top bar, a tab column, the panel of
 * the chosen tab and the map; below, on a tablet, the same top bar over the
 * map and a dock of the same tabs at its foot. A change across the width, a tablet turned or a
 * window resized, must find everything as it was: the map, the session
 * panels and the Party content mounted once,
 * no socket listener registered again, the open tab and the unread count, a
 * slide-over and the quick editor still open, the keyboard where it was, and
 * the log at its newest message.
 *
 * The parts are stand-ins that count their mounts, register one socket
 * listener each, keep a number in their own state and hold a list that
 * scrolls; the socket counts every listener registered. The arrangements are
 * the page's own. The Campaign Info card is the one piece of the Party
 * content that differs: no Party tab shows it; Invite Player heads it, and the
 * card is in ⋯ › Campaign info.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MessageType } from '@/types';
import type { ChatMessageBroadcast, Token } from '@/types';

const life = vi.hoisted(() => ({ mounts: {} as Record<string, number>, unmounts: {} as Record<string, number>, draws: {} as Record<string, number> }));

const sock = vi.hoisted(() => {
  const handlers = new Map<string, Set<(data: never) => void>>();
  const counts = { on: 0, off: 0 };
  const add = (event: string, fn: (data: never) => void) => {
    counts.on += 1;
    if (!handlers.has(event)) handlers.set(event, new Set());
    handlers.get(event)!.add(fn);
  };
  // Every `on…` method of the socket client registers, and `off` takes one away.
  const client = new Proxy({} as Record<string, unknown>, {
    get(_target, prop) {
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      if (prop === 'on') return add;
      // An `on…` method registers under its own name, and is taken off by its event's name.
      if (prop === 'off') return (_event: string, fn: (data: never) => void) => { counts.off += 1; handlers.forEach((set) => set.delete(fn)); };
      if (/^on[A-Z]/.test(prop)) return (fn: (data: never) => void) => add(prop, fn);
      return () => undefined;
    },
  });
  return { client, handlers, counts };
});

/** The screen's width, as the media query the page asks sees it. */
const screenWidth = vi.hoisted(() => {
  const listeners = new Set<EventListenerOrEventListenerObject>();
  const state = { compact: false };
  return {
    state,
    listeners,
    set(compact: boolean) {
      state.compact = compact;
      const change = new Event('change');
      listeners.forEach((l) => (typeof l === 'function' ? l(change) : l.handleEvent(change)));
    },
  };
});

/** A part: counts its mounts, registers one socket listener, and keeps a count of its presses. */
const standIn = vi.hoisted(() => (name: string) => async () => {
  const { useEffect, useState } = await import('react');
  const { useWebSocket } = await import('@/contexts/WebSocketContext');
  function StandIn() {
    life.draws[name] = (life.draws[name] ?? 0) + 1;
    const { socket } = useWebSocket();
    const [presses, setPresses] = useState(0);
    useEffect(() => {
      life.mounts[name] = (life.mounts[name] ?? 0) + 1;
      const listener = () => undefined;
      socket?.on(`${name}.event`, listener);
      return () => {
        life.unmounts[name] = (life.unmounts[name] ?? 0) + 1;
        socket?.off(`${name}.event`, listener);
      };
    }, [socket]);
    return (
      <>
        <button onClick={() => setPresses((n) => n + 1)}>{`${name} pressed ${presses}`}</button>
        <div data-list={name} />
      </>
    );
  }
  return { default: StandIn };
});

// What the contexts give is the same from one render to the next, as in the
// app, so an effect keyed on it runs again only when something remounts.
const page = vi.hoisted(() => ({
  user: { id: 'dm', displayName: 'GM' },
  campaign: {
    campaign: { id: 'campaign-1', name: 'Test', status: 'ACTIVE', ownerId: 'dm', memberships: [], characters: [] },
    currentMap: { id: 'map-1', name: 'Map', tokens: [] },
    viewedMap: { id: 'map-1', name: 'Map', tokens: [] },
    loading: false,
    error: null,
    userRole: 'GM',
    updateCampaignStatus: () => undefined,
    setActiveSession: vi.fn(),
    refreshCurrentMap: () => undefined,
    catchUpAfterReconnect: () => undefined,
  },
  navigate: () => undefined,
}));

vi.mock('react-router', () => ({ useLocation: () => ({ pathname: '/campaigns/c1', state: null }), useNavigate: () => page.navigate }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: page.user }) }));
vi.mock('@/contexts/ToastContext', () => { const toast = { showToast: () => undefined, dismissToast: () => undefined }; return { useToast: () => toast }; });
vi.mock('@/contexts/CampaignContext', () => ({
  CampaignProvider: ({ children }: { children?: ReactNode }) => <>{children}</>,
  useOptionalCampaign: () => null,
  useCampaign: () => page.campaign,
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  WebSocketProvider: ({ children }: { children?: ReactNode }) => <>{children}</>,
  useWebSocket: () => ({ socket: sock.client, joinedEpoch: 1, status: 'connected' }),
}));
vi.mock('@/hooks/useInitiativeSync', () => ({ useInitiativeSync: () => undefined }));
vi.mock('@/hooks/useCombatEventsSync', () => ({ useCombatEventsSync: () => undefined }));
vi.mock('@/hooks/useEffectsSync', () => ({ useEffectsSync: () => undefined }));
vi.mock('@/hooks/usePresenceSync', () => ({ usePresenceSync: () => undefined }));
vi.mock('@/hooks/useOnRejoin', () => ({ useOnRejoin: () => undefined }));
vi.mock('@/hooks/useAccessRevoked', () => ({ useAccessRevoked: () => undefined }));
// The bar asks the server's settings whether to offer AI writing help: here it does not.
vi.mock('@/hooks/queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/queries')>()),
  useServerConfigQuery: () => ({ data: { ai: { enabled: false } } }),
}));

vi.mock('@/components/campaign/MapCanvas', standIn('Map'));
vi.mock('@/components/campaign/log/LogPanel', standIn('Log'));
vi.mock('@/components/campaign/InitiativeTracker', standIn('Initiative'));
vi.mock('@/components/campaign/PersonalNotes', standIn('Notes'));
vi.mock('@/components/campaign/SessionControls', standIn('Controls'));
// Drawn by arrangement (the compact Party sheet, or Invite Player on the wide
// Party tab), so these are not parts held across a change and count nothing.
vi.mock('@/components/campaign/CampaignInfo', () => ({
  default: () => <div data-testid="campaign-info" />,
  InvitePlayerButton: () => <button type="button">Invite Player</button>,
}));
vi.mock('@/components/sheet/SheetHost', () => ({ default: () => null }));
vi.mock('@/components/campaign/CampaignRoster', standIn('Roster'));
// The Token Roster opens a token in the quick editor, as its Edit buttons do.
vi.mock('@/components/campaign/TokenRoster', async () => {
  const { useEffect } = await import('react');
  function TokenRoster({ onEditToken }: { onEditToken: (t: Token) => void }) {
    useEffect(() => {
      life.mounts.TokenRoster = (life.mounts.TokenRoster ?? 0) + 1;
      return () => { life.unmounts.TokenRoster = (life.unmounts.TokenRoster ?? 0) + 1; };
    }, []);
    return <button onClick={() => onEditToken({ id: 'tok-a', name: 'Goblin' } as unknown as Token)}>Edit Goblin</button>;
  }
  return { default: TokenRoster };
});
vi.mock('@/components/campaign/NpcQuickEditor', () => ({
  default: ({ token }: { token: Token }) => <div role="dialog" aria-label={`Quick edit ${token.name}`} />,
}));
vi.mock('@/components/campaign/MapManager', () => ({
  default: ({ isOpen }: { isOpen: boolean }) => {
    life.draws.Scenes = (life.draws.Scenes ?? 0) + 1;
    return isOpen ? <div role="dialog" aria-label="Scenes panel" /> : null;
  },
}));

const nothing = vi.hoisted(() => () => ({ default: () => null }));
// The banner over a map being prepared: none here, no map is.
vi.mock('@/components/campaign/PreparingBanner', nothing);
vi.mock('@/components/campaign/TokenManager', nothing);
vi.mock('@/components/campaign/SpiritLayerControls', nothing);
vi.mock('@/components/campaign/AtmospherePanel', nothing);
vi.mock('@/components/campaign/AtmospherePlayer', nothing);
vi.mock('@/components/campaign/TableRefusals', nothing);
vi.mock('@/components/campaign/combat/TableEncounters', nothing);
vi.mock('@/components/campaign/CreatureLibrary', nothing);
vi.mock('@/components/campaign/TokenTemplateLibrary', nothing);
vi.mock('@/components/campaign/CampaignSettingsLayer', nothing);
vi.mock('@/components/ConnectionStatus', nothing);
vi.mock('@/components/campaign/LeaveCampaign', nothing);

import CampaignPage from '../CampaignPage';
import { useGameStore } from '@/stores/gameStore';
import { COMPACT_LAYOUT_QUERY } from '@/constants/layout';

const PARTS = ['Map', 'Log', 'Initiative', 'Notes', 'Controls', 'Roster', 'TokenRoster'];

/**
 * A part's button, by its text: in a closed sheet it is hidden, and has no
 * accessible name.
 */
const part = (name: string) => {
  const button = screen.getByText(new RegExp(`^${name} pressed`)).closest('button');
  if (!button) throw new Error(`no part ${name}`);
  return button;
};
const heading = () => screen.queryByRole('heading', { level: 1, name: 'Test' });
/** The tablet's dock: its panel, open or folded. */
const dockPanel = () => document.querySelector<HTMLElement>('#wide-panel[data-dock-size]');
const dockSize = () => dockPanel()?.dataset.dockSize;
/** The wide arrangement's tab column. */
const wideTabs = () => screen.queryByRole('tablist', { name: 'Panels' });
/** The wide arrangement's panel beside the tab column. */
const widePanel = '#wide-panel';
const partyPanel = '#wide-panel [role="tabpanel"][aria-labelledby="session-tab-party"]';
const info = () => screen.queryByTestId('campaign-info');
/** Opens the Scenes tab (the GM's), which shows the Library's Scenes panel. */
const openScenes = () => fireEvent.click(screen.getByRole('tab', { name: /^Scenes/ }));
/** The screen turns, or the window is resized, across 1,024 px. */
const arrange = (compact: boolean) => act(() => screenWidth.set(compact));
const onSheetEntry = () => (window.history.state as Record<string, unknown> | null)?.mistwardenSheet === true;

/** The page, once the map's code has loaded. */
async function openPage() {
  render(<CampaignPage />);
  await screen.findByText(/^Map pressed/);
}

function chatFrom(userId: string): ChatMessageBroadcast {
  return { id: `m-${userId}`, userId, userName: userId, content: 'Hi', type: MessageType.PLAYER, timestamp: '2026-10-28T12:00:00.000Z' };
}
const chatArrives = (userId: string) =>
  act(() => sock.handlers.get('onChatMessage')?.forEach((fn) => (fn as (data: ChatMessageBroadcast) => void)(chatFrom(userId))));

beforeEach(() => {
  for (const key of Object.keys(life.mounts)) delete life.mounts[key];
  for (const key of Object.keys(life.unmounts)) delete life.unmounts[key];
  sock.handlers.clear();
  sock.counts.on = 0;
  sock.counts.off = 0;
  screenWidth.state.compact = false;
  screenWidth.listeners.clear();
  // The page's width query follows `screenWidth`; every other query is false.
  vi.stubGlobal('matchMedia', (query: string): MediaQueryList => ({
    get matches() { return query === COMPACT_LAYOUT_QUERY && screenWidth.state.compact; },
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => { if (query === COMPACT_LAYOUT_QUERY) screenWidth.listeners.add(listener); },
    removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => { screenWidth.listeners.delete(listener); },
    dispatchEvent: () => false,
  }));
  window.localStorage.clear();
  useGameStore.getState().clearGameState();
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await waitFor(() => expect(onSheetEntry()).toBe(false));
});

describe('the desktop arrangement, from 1,024 px wide', () => {
  it('draws the map, the session panels and the Party content beside its tabs, and no dock', async () => {
    await openPage();

    expect(wideTabs()).not.toBeNull();
    expect(part('Map').closest('main')).not.toBeNull();
    expect(part('Log').closest('#session-tabpanel-log')?.closest(widePanel)).not.toBeNull();
    expect(part('Roster').closest(partyPanel)).not.toBeNull();
    expect(screen.getByText('Edit Goblin').closest(partyPanel)).not.toBeNull();
    // Invite Player heads the wide Party tab; the Campaign Info card is in ⋯.
    expect(info()).toBeNull();
    expect(dockPanel()).toBeNull();
  });

  it('draws neither the map nor a panel nor the scenes anew for another tab, a Library panel or a window of the page', async () => {
    await openPage();
    // The libraries mount as the first of them opens.
    fireEvent.click(screen.getByRole('tab', { name: /^Library/ }));
    const before = { ...life.draws };
    for (const name of [/^Notes/, /^Initiative/, /^Library/, /^Party/, /^Dice/]) fireEvent.click(screen.getByRole('tab', { name }));
    fireEvent.click(screen.getByRole('button', { name: 'Music' }));
    expect(before.Map).toBeGreaterThan(0);
    expect(before.Scenes).toBeGreaterThan(0);
    expect(life.draws).toEqual(before);
  });

  it("asks whatever holds work on the page before the header's way to the dashboard, and stays on a no", async () => {
    const navigate = vi.spyOn(page, 'navigate');
    const { registerLeaveGuard } = await import('@/services/pageLeave');
    let allow = false;
    const remove = registerLeaveGuard(() => Promise.resolve(allow));
    try {
      await openPage();
      fireEvent.click(screen.getByRole('button', { name: 'Dashboard' }));
      await act(async () => { await Promise.resolve(); });
      expect(navigate).not.toHaveBeenCalled();
      allow = true;
      fireEvent.click(screen.getByRole('button', { name: 'Dashboard' }));
      await waitFor(() => expect(navigate).toHaveBeenCalledWith('/dashboard', { replace: false }));
    } finally {
      remove();
      navigate.mockRestore();
    }
  });

  // On a phone or a tablet the browser's toolbar comes and goes, and `100vh`
  // is the height with it gone, so the bottom of a page that tall sat under
  // the toolbar. The dynamic viewport height follows the toolbar. jsdom lays
  // nothing out, so the class is what can be checked here.
  it('is as tall as the screen shows, toolbar or not', async () => {
    await openPage();
    const page = document.querySelector('header')!.closest<HTMLElement>('[data-table-page]')!;
    // The shell around it is 100dvh (index.css); the page takes what the
    // signed-in banners leave of it, so it never scrolls under them.
    expect(page.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex-1', 'min-h-0']));
    expect(page.className.split(/\s+/)).not.toContain('h-screen');
    expect(page.className.split(/\s+/)).not.toContain('h-dvh');
  });

  // The Scenes tab is the GM's; Library and Handouts are everyone's. The
  // page decides by the stored role, whatever the label says.
  it.each([
    ['GM', 1],
    ['PLAYER', 0],
    ['SPECTATOR', 0],
  ] as const)('shows the Scenes tab to the stored role %s %d times', async (role, count) => {
    const before = page.campaign.userRole;
    page.campaign.userRole = role;
    try {
      await openPage();
      expect(screen.queryAllByRole('tab', { name: /^Scenes/ })).toHaveLength(count);
      expect(screen.getByRole('tab', { name: /^Library/ })).toBeTruthy();
      expect(screen.getByRole('tab', { name: /^Handouts/ })).toBeTruthy();
    } finally {
      page.campaign.userRole = before;
    }
  });
});

describe('the tablet arrangement, below 1,024 px', () => {
  it('draws the map between the top bar and a dock of the same tabs, folded, the session and Party content in its panel', async () => {
    screenWidth.state.compact = true;
    await openPage();

    expect(heading()).not.toBeNull();
    expect(wideTabs()).not.toBeNull();
    expect(wideTabs()).toHaveAttribute('aria-orientation', 'horizontal');
    expect(part('Map').closest('main')).not.toBeNull();
    expect(dockSize()).toBe('folded');
    expect(part('Log').closest('#wide-panel')).toBe(dockPanel());
    expect(part('Roster').closest('#wide-panel')).toBe(dockPanel());
    expect(info()).toBeNull();
    for (const name of PARTS) expect(life.mounts[name], name).toBe(1);
  });

  it('opens a tab at the tall sheet, folds it on a second press, and keeps the dock for the next visit', async () => {
    screenWidth.state.compact = true;
    await openPage();
    fireEvent.click(screen.getByRole('tab', { name: /^Notes/ }));
    expect(dockSize()).toBe('tall');
    expect(screen.getByRole('tab', { name: /^Notes/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: /^Notes/ }));
    expect(dockSize()).toBe('folded');
    expect(JSON.parse(window.localStorage.getItem('mistwarden.tableDock')!)).toMatchObject({ open: false, size: 'tall' });
  });

  // Continue anyway, which the browser remembered. The compact arrangement
  // takes its place; the remembered choice changes nothing and is not read.
  it('asks no one to continue, and reads no remembered choice', async () => {
    window.localStorage.setItem('cozyvtt.continueOnNarrowScreen', 'yes');
    const read = vi.spyOn(Storage.prototype, 'getItem');
    screenWidth.state.compact = true;
    await openPage();

    expect(screen.queryByText('Desktop Required')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue anyway' })).toBeNull();
    expect(read.mock.calls.map(([key]) => key)).not.toContain('cozyvtt.continueOnNarrowScreen');
    read.mockRestore();
  });

  it("opens the DM's Scenes from its tab in the dock, as on the wide layout", async () => {
    screenWidth.state.compact = true;
    await openPage();
    openScenes();
    expect(screen.getByRole('dialog', { name: 'Scenes panel' })).toBeTruthy();
  });
});

describe('a change of arrangement', () => {
  it('draws one arrangement at a time, mounts no part again and registers no socket listener again', async () => {
    await openPage();
    const map = part('Map');
    const before = { ...sock.counts };
    expect(Object.keys(life.mounts).sort()).toEqual([...PARTS].sort());

    arrange(true);
    expect(dockPanel()).not.toBeNull();
    expect(part('Map')).toBe(map);
    expect(map.closest('main')).not.toBeNull();
    expect(part('Log').closest('#wide-panel')).toBe(dockPanel());
    expect(part('Roster').closest('#wide-panel')).toBe(dockPanel());
    expect(info()).toBeNull();

    arrange(false);
    expect(dockPanel()).toBeNull();
    expect(wideTabs()).toHaveAttribute('aria-orientation', 'vertical');
    expect(map.closest('main')).not.toBeNull();
    expect(part('Log').closest(widePanel)).not.toBeNull();
    expect(part('Roster').closest(partyPanel)).not.toBeNull();
    expect(info()).toBeNull();

    arrange(true);
    arrange(false);
    expect(part('Map')).toBe(map);
    for (const name of PARTS) expect(life.mounts[name], name).toBe(1);
    expect(life.unmounts).toEqual({});
    expect(sock.counts).toEqual(before);
  });

  it('keeps what the parts hold, the open tab, the unread count, a slide-over and the quick editor', async () => {
    await openPage();
    fireEvent.click(part('Log'));
    fireEvent.click(part('Map'));
    fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
    chatArrives('mara');
    expect(screen.getByLabelText('1 unread messages')).toBeTruthy();
    openScenes();
    fireEvent.click(screen.getByText('Edit Goblin'));

    arrange(true);
    // The Scenes panel moves from the panel slot into the dock's sheet.
    expect(screen.getByRole('dialog', { name: 'Scenes' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Scenes panel' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Quick edit Goblin' })).toBeTruthy();
    expect(screen.getByLabelText('1 unread messages')).toBeTruthy();
    expect(part('Log').textContent).toBe('Log pressed 1');
    // The dock opens the panel the column had chosen.
    fireEvent.click(screen.getByRole('tab', { name: /^Notes/ }));
    expect(dockPanel()).toHaveAccessibleName('Notes');
    expect(dockSize()).toBe('tall');

    arrange(false);
    expect(part('Log').textContent).toBe('Log pressed 1');
    expect(part('Map').textContent).toBe('Map pressed 1');
    expect(screen.getByRole('tab', { name: /^Notes/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByLabelText('1 unread messages')).toBeTruthy();
    // A tab shows its own panel in place of the Library's.
    expect(screen.queryByRole('dialog', { name: 'Scenes panel' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Quick edit Goblin' })).toBeTruthy();
  });

  it('counts messages on the Log tab while the dock is folded, the log chosen, and the column reads them back', async () => {
    await openPage();
    expect(useGameStore.getState().sessionTab).toBe('log');
    arrange(true);
    chatArrives('mara');
    expect(screen.getByLabelText('1 unread messages')).toBeTruthy();

    // The wide panel starts folded below 1,280 px, so the count holds until
    // the Log tab shows the log.
    arrange(false);
    expect(screen.getByLabelText('1 unread messages')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Dice/ }));
    expect(useGameStore.getState().unreadChat).toBe(0);
  });

  it('leaves the keyboard on the part that had it', async () => {
    await openPage();
    part('Map').focus();

    arrange(true);
    expect(document.activeElement).toBe(part('Map'));
    arrange(false);
    expect(document.activeElement).toBe(part('Map'));
  });

  it("opens the dock when the keyboard was in the wide panel, so the control stays in sight", async () => {
    await openPage();
    // A folded panel is inert and holds no keyboard: open it on the log first.
    fireEvent.click(screen.getByRole('tab', { name: /^Dice/ }));
    part('Log').focus();

    arrange(true);

    expect(dockPanel()).toContainElement(part('Log'));
    expect(dockSize()).toBe('tall');
    expect(dockPanel()).not.toHaveAttribute('inert');
    expect(document.activeElement).toBe(part('Log'));
  });

  // At the browser floor no browser has moveBefore, and a move scrolls the
  // log to its oldest message; the new box is a different height too.
  it('keeps the log at its newest message', async () => {
    await openPage();
    const log = document.querySelector<HTMLElement>('[data-list="Log"]')!;
    Object.defineProperty(log, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => (log.closest('[data-sheet]') ? 100 : 200) });
    log.scrollTop = 800;

    arrange(true);
    expect(log.scrollHeight - log.scrollTop - log.clientHeight).toBeLessThanOrEqual(0);

    arrange(false);
    expect(log.scrollHeight - log.scrollTop - log.clientHeight).toBeLessThanOrEqual(0);
  });
});

describe('a session resumed or reopened', () => {
  it('reaches the page with its notes and the time it was closed', async () => {
    await openPage();
    const session = { sessionNumber: 3, startedAt: '2026-10-18T18:00:00.000Z', closedMs: 3_600_000, notes: 'The ford held.' };
    act(() => sock.handlers.get('onSessionResumed')?.forEach((fn) => (fn as (data: object) => void)({ sessionId: 's3', ...session })));
    expect(page.campaign.setActiveSession).toHaveBeenCalledWith({ id: 's3', ...session });
  });
});
