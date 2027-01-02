/**
 * The wide arrangement on its own: the tab column and its panel, which folds
 * and remembers the choice; the Library tabs; the top bar's buttons and ⋯
 * list by role; the AI button; and the connection status, shown only while
 * not connected.
 */

import { createPortal } from 'react-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, cleanup, waitFor, act, renderHook } from '@testing-library/react';
import { TOUCH_ONLY } from '@/hooks/useMediaQuery';
import DesktopTable from '../DesktopTable';
import { BUILD_TOUR, FIGHT_TOUR, MAP_TOUR, PLAYER_TOUR, SIDE_TOUR } from '../tour/tourSteps';
import { holdNotices, useHeld } from '@/components/ui/noticeFold';
import { railWidth } from '../map/railLayout';
import { TableHosts } from '../tableHosts';
import { WIDE_PANEL_OPEN_QUERY } from '@/constants/layout';
import { useGameStore } from '@/stores/gameStore';
import { LIBRARY_KEY, NO_COVER, openLibrary, storedLibrary, useTableChrome } from '@/stores/tableChromeStore';
import type { Campaign, NowPlaying } from '@/types';
import { useOpenSheet } from '@/stores/openSheetStore';
import { PLACE_SPELL_AREA_EVENT } from '@/utils/spells';
import { cancelTargets, chooseTargets, clearTargetResult, useTargets, type TargetChoice } from '@/stores/targetStore';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { useBeforeFight } from '@/stores/beforeFightStore';
import { DOCK_PANEL_KEY, WIDE_PANEL_KEY } from '@/hooks/useWidePanel';

const state = vi.hoisted(() => ({
  role: 'GM' as string | null,
  status: 'connected',
  ai: false,
  leavePage: (() => undefined) as (to: string) => void,
  keyboard: 0,
  viewedMap: undefined as object | undefined,
  infoProps: [] as Array<{ onLeft?: unknown }>,
}));

const mocks = vi.hoisted(() => ({ startSession: vi.fn(), setActiveSession: vi.fn(), updateCampaignStatus: vi.fn(), showToast: vi.fn() }));

vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ userRole: state.role, viewedMap: state.viewedMap, campaign, setActiveSession: mocks.setActiveSession, updateCampaignStatus: mocks.updateCampaignStatus }) }));
vi.mock('@/services/api', () => { const api = { startSession: mocks.startSession, listMoods: async () => ({ moods: [] }) }; return { api, default: api }; });
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ status: state.status }) }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: { ai: { enabled: state.ai } } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: mocks.showToast }) }));
vi.mock('@/hooks/useKeyboardInset', () => ({ useKeyboardInset: () => state.keyboard }));
vi.mock('@/hooks/useLeaveGuard', () => ({ useLeavePage: () => state.leavePage }));
vi.mock('@/components/ConnectionStatus', () => ({ default: () => <div>Connection status</div> }));
vi.mock('@/components/campaign/CampaignInfo', () => ({
  default: (props: { onLeft?: unknown }) => { state.infoProps.push(props); return <div>Campaign info card</div>; },
}));
vi.mock('@/components/campaign/DisplaySettings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/campaign/DisplaySettings')>()),
  DisplaySettings: () => <div>Display settings</div>,
}));

const campaign = { id: 'campaign-1', name: 'Test', status: 'ACTIVE', ownerId: 'dm', memberships: [], characters: [] } as unknown as Campaign;

function stubWidth(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query === WIDE_PANEL_OPEN_QUERY,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

/** The sheet and its target bar, which stands in the table's place for it where there is one (sheet/target/TargetBar.tsx). */
function SheetPart() {
  const name = useTargets((s) => (s.choice ?? s.result)?.source.name);
  const slot = useTableChrome((s) => s.targetFootSlot);
  const bar = name && <div data-target-bar="" role="group" aria-label="Target" tabIndex={-1}>{name}<button type="button" onClick={cancelTargets}>Cancel the choice</button></div>;
  return <div data-testid="sheet-part">Sheet part{slot ? createPortal(bar, slot) : bar}</div>;
}

type Layout = 'wide' | 'phone' | 'tablet';
function renderTable({ isOwner = false, layout, status, gameSystem, name }: { isOwner?: boolean; layout?: Layout; status?: string; gameSystem?: string; name?: string } = {}) {
  const props = {
    onOpenTool: vi.fn(),
    onOpenShortcuts: vi.fn(),
    onLeft: vi.fn(),
  };
  const table = (as = layout) => (
    <TableHosts parts={{ map: <div>Map part</div>, session: <div>Session part</div>, sheet: <SheetPart />, party: <div>Party part</div> }}>
      <DesktopTable layout={as} campaign={{ ...campaign, ...(status && { status }), ...(gameSystem && { gameSystem }), ...(name && { name }) } as Campaign} isOwner={isOwner} {...props} />
    </TableHosts>
  );
  const { rerender } = render(table());
  return { ...props, turn: (as: Layout) => rerender(table(as)) };
}

const tab = (name: string) => screen.getByRole('tab', { name: new RegExp(`^${name}`) });
const selectedTabs = () => screen.getAllByRole('tab').filter((t) => t.getAttribute('aria-selected') === 'true');
const panel = () => document.getElementById('wide-panel')!;
const folded = () => panel().hasAttribute('inert') && panel().className.split(/\s+/).includes('w-0');
const openList = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  return screen.getByRole('group', { name });
};
/** A row press closes its list once the click is over (TopBarMenu). */
const listClosed = (name: string) => waitFor(() => expect(screen.queryByRole('group', { name })).toBeNull());
const rowNames = (list: HTMLElement) => within(list).getAllByRole('button').map((b) => b.textContent);

beforeEach(() => {
  state.role = 'GM';
  state.status = 'connected';
  state.ai = false;
  state.infoProps.length = 0;
  useAtmosphereStore.getState().reset();
  window.localStorage.clear();
  useGameStore.getState().clearGameState();
  useTableChrome.setState({ library: null, libraryTab: null, waiting: 0, atmosphere: false });
  useOpenSheet.setState({ asked: null, raised: 0, shown: null });
  stubWidth(false);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the Atmosphere card on the wide layout', () => {
  const button = () => screen.getByRole('button', { name: /no weather/ });
  const card = () => screen.queryByRole('dialog', { name: 'Atmosphere' });

  it('stands over an open panel, whose tab is not selected until the card closes', () => {
    renderTable();
    fireEvent.click(tab('Dice'));
    expect(useGameStore.getState().sessionShown).toBe(true);
    fireEvent.click(button());
    expect(card()).toBeInTheDocument();
    expect(selectedTabs()).toHaveLength(0);
    expect(panel()).toHaveAttribute('inert');
    // What comes into the covered log is unread, and dice fly to its tab.
    expect(useGameStore.getState().sessionShown).toBe(false);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(card()).toBeNull();
    expect(selectedTabs()).toEqual([tab('Dice')]);
    expect(panel()).not.toHaveAttribute('inert');
  });

  it.each(['Dice', 'Notes', 'Scenes', 'Library'])('gives way to %s in one press, never folding it', (name) => {
    renderTable();
    fireEvent.click(tab('Dice'));
    for (let twice = 0; twice < 2; twice += 1) {
      fireEvent.click(button());
      fireEvent.click(tab(name));
      expect(card()).toBeNull();
      expect(selectedTabs()).toEqual([tab(name)]);
      expect(tab(name)).toHaveFocus();
    }
  });

  it('closes by its button and by a press on the map beside it, and leaves a folded panel folded', () => {
    renderTable();
    fireEvent.click(button());
    fireEvent.click(button());
    expect(card()).toBeNull();
    fireEvent.click(button());
    fireEvent.click(card()!.previousElementSibling!);
    expect(card()).toBeNull();
    expect(folded()).toBe(true);
  });
});

describe('the tabs and their panel', () => {
  it('starts folded below 1,280 px wide, with no tab selected', () => {
    renderTable();
    expect(screen.getAllByRole('tab').map((t) => t.textContent))
      .toEqual(['Party', 'Initiative', 'Dice', 'Notes', 'Handouts', 'Scenes', 'Library', 'Session']);
    expect(selectedTabs()).toHaveLength(0);
    expect(folded()).toBe(true);
  });

  it('draws a line between the groups: party, play, reading, prep, the session', () => {
    renderTable();
    const before = (name: string) => tab(name).previousElementSibling?.getAttribute('role');
    expect(['Initiative', 'Notes', 'Scenes', 'Session'].map(before)).toEqual([null, null, null, null]);
    expect(['Dice', 'Handouts', 'Library'].map(before)).toEqual(['tab', 'tab', 'tab']);
  });

  it.each(['PLAYER', 'SPECTATOR'])('gives the Scenes and Session tabs to the DM only, not to %s', (role) => {
    state.role = role;
    renderTable();
    expect(screen.getAllByRole('tab').map((t) => t.textContent))
      .toEqual(['Party', 'Initiative', 'Dice', 'Notes', 'Handouts', 'Library']);
  });

  it('opens the Log for a player whose device remembers the Session tab, and keeps it for the DM', () => {
    useGameStore.getState().setSessionTab('session');
    renderTable();
    expect(useGameStore.getState().sessionTab).toBe('session');
    cleanup();
    state.role = 'PLAYER';
    renderTable();
    expect(useGameStore.getState().sessionTab).toBe('log');
  });

  it('opens the Scenes panel from its tab, shows it selected, and closes it on a second press', () => {
    renderTable();
    fireEvent.click(tab('Scenes'));
    // Library's Scenes panel, which the page draws in the panel slot (CampaignPage).
    expect(useTableChrome.getState().library).toBe('scenes');
    expect(selectedTabs()).toEqual([tab('Scenes')]);
    expect(panel()).toHaveAccessibleName('Scenes');

    fireEvent.click(tab('Scenes'));
    expect(useTableChrome.getState().library).toBeNull();
    expect(selectedTabs()).toHaveLength(0);
    expect(folded()).toBe(true);
    // Nothing about it is stored as the open tab.
    expect(useGameStore.getState().sessionTab).toBe('log');
  });

  it('starts open on the chosen tab from 1,280 px wide', () => {
    stubWidth(true);
    renderTable();
    expect(selectedTabs()).toEqual([tab('Dice')]);
    expect(folded()).toBe(false);
  });

  it('opens on a tab pressed, folds when it is pressed again, and shows Party in its own slot', () => {
    renderTable();
    fireEvent.click(tab('Dice'));
    expect(selectedTabs()).toEqual([tab('Dice')]);
    expect(folded()).toBe(false);
    expect(useGameStore.getState().sessionTab).toBe('log');
    expect(useGameStore.getState().sessionShown).toBe(true);

    fireEvent.click(tab('Dice'));
    expect(selectedTabs()).toHaveLength(0);
    expect(folded()).toBe(true);
    // Folded, what arrives in the log counts as unread.
    expect(useGameStore.getState().sessionShown).toBe(false);

    fireEvent.click(tab('Party'));
    expect(selectedTabs()).toEqual([tab('Party')]);
    const partySlot = screen.getByText('Party part').closest('[role="tabpanel"]')!;
    expect(partySlot.className.split(/\s+/)).not.toContain('invisible');
    expect(screen.getByText('Session part').closest('.absolute')!.className.split(/\s+/)).toContain('invisible');
    expect(useGameStore.getState().sessionShown).toBe(false);
    // The roster drops a number typed and never applied once the tab is off the screen: another tab, or folded.
    expect(useTableChrome.getState().partyShown).toBe(true);
    fireEvent.click(tab('Dice'));
    expect(useTableChrome.getState().partyShown).toBe(false);
    fireEvent.click(tab('Party'));
    fireEvent.click(tab('Party'));
    expect(useTableChrome.getState().partyShown).toBe(false);
  });

  it('folds on the panel’s Fold button, and keeps the choice for the next visit', () => {
    stubWidth(true);
    renderTable();
    fireEvent.click(screen.getByRole('button', { name: 'Fold panel' }));
    expect(folded()).toBe(true);

    cleanup();
    renderTable();
    expect(folded()).toBe(true);

    fireEvent.click(tab('Notes'));
    cleanup();
    stubWidth(false);
    renderTable();
    expect(selectedTabs()).toEqual([tab('Notes')]);
  });
});

describe('the character sheet', () => {
  const FIFTH = { gameSystem: 'FIFTH_EDITION' };
  const shown = () => useTableChrome.getState().sheetShown;
  const raise = () => act(() => useOpenSheet.setState((s) => ({ raised: s.raised + 1, shown: { name: 'Odo', player: true } })));

  it('is the first tab at a 5E table, for the DM and players alone', () => {
    const first = () => screen.getAllByRole('tab')[0].getAttribute('id');
    renderTable(FIFTH);
    expect(first()).toBe('session-tab-sheet');
    for (const [role, more] of [['SPECTATOR', FIFTH], ['PLAYER', { gameSystem: 'FLEXIBLE' }]] as const) {
      cleanup();
      state.role = role;
      renderTable(more);
      expect(first()).toBe('session-tab-party');
    }
    cleanup();
    renderTable(FIFTH);
    expect(first()).toBe('session-tab-sheet');
  });

  it('comes up when one is asked for, over a Library panel too', () => {
    renderTable(FIFTH);
    act(() => openLibrary('spells'));
    raise();
    expect(folded()).toBe(false);
    expect(selectedTabs().map((t) => t.id)).toEqual(['session-tab-sheet']);
    expect(shown()).toBe(true);
    fireEvent.click(tab('Party'));
    expect(shown()).toBe(false);
    raise();
    expect(shown()).toBe(true);
  });

  it.each(['tablet', 'phone'] as const)('comes up at the middle height on a %s, in front of what waits', (layout) => {
    renderTable({ ...FIFTH, layout });
    act(() => useTableChrome.setState({ waiting: 1 }));
    raise();
    expect(panel().dataset.dockSize).toBe('mid');
    expect(shown()).toBe(true);
  });

  it('stays shown as the tablet turns, and does not come up over a folded dock from Party', () => {
    const { turn } = renderTable(FIFTH);
    raise();
    turn('tablet');
    expect(shown()).toBe(true);
    cleanup();
    localStorage.clear();
    const party = renderTable(FIFTH);
    fireEvent.click(tab('Party'));
    party.turn('tablet');
    expect(shown()).toBe(false);
    expect(panel().dataset.dockSize).toBe('folded');
  });

  it('shows for a reader without the tab, and the Log comes back without a sheet', () => {
    state.role = 'SPECTATOR';
    renderTable(FIFTH);
    raise();
    expect(selectedTabs()).toHaveLength(0);
    expect(folded()).toBe(false);
    act(() => useOpenSheet.setState({ shown: null }));
    expect(selectedTabs()).toHaveLength(1);
  });

  it('stays beside the map while an area is placed, and folds where it lies on it', () => {
    renderTable(FIFTH);
    raise();
    act(() => { window.dispatchEvent(new CustomEvent(PLACE_SPELL_AREA_EVENT)); });
    expect(folded()).toBe(false);
    cleanup();
    renderTable({ ...FIFTH, layout: 'tablet' });
    raise();
    act(() => { window.dispatchEvent(new CustomEvent(PLACE_SPELL_AREA_EVENT)); });
    expect(panel().dataset.dockSize).toBe('folded');
    expect(shown()).toBe(false);
  });
});

describe('while an action’s targets are chosen', () => {
  const FIFTH = { gameSystem: 'FIFTH_EDITION' };
  const choose = (more: Partial<TargetChoice> = {}) => act(() => chooseTargets({
    mapId: 'm', actorTokenId: 'pc', secret: false, source: { key: 'sword', name: 'Longsword', symbol: null }, need: { kind: 'one' }, reachFt: null, self: false,
    send: async () => ({ ok: true, eventIds: [] }), without: vi.fn(), ...more,
  }));
  const bar = () => screen.queryByRole('group', { name: 'Target' });
  const size = () => panel().dataset.dockSize;
  beforeEach(() => {
    useTargets.setState({ choice: null, marks: [], result: null, refusal: null, sending: false });
    useTableChrome.setState({ sheetShown: false });
  });

  it.each(['phone', 'tablet'] as const)('a %s’s panel folds, its bar stands over the tabs, and X opens the panel at its old size', (layout) => {
    renderTable({ ...FIFTH, layout });
    act(() => useOpenSheet.setState((s) => ({ raised: s.raised + 1, shown: { name: 'Odo', player: true } })));
    const before = size();
    choose();
    expect(size()).toBe('folded');
    expect(bar()).toHaveTextContent('Longsword');
    expect(panel()).not.toContainElement(bar());
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Cancel the choice' }));
    expect(size()).toBe(before);
    expect(bar()).toBeNull();
  });

  it('after the roll the panel stays folded until the result is put away', () => {
    renderTable({ layout: 'phone' });
    fireEvent.click(tab('Handouts'));
    choose();
    act(() => useTargets.setState({ choice: null, result: { source: { key: 'sword', name: 'Longsword', symbol: null }, actorTokenId: 'pc', targets: ['orc'], eventIds: ['e'] } }));
    expect(size()).toBe('folded');
    act(clearTargetResult);
    expect(size()).toBe('mid');
  });

  it('a panel opened by hand meanwhile keeps the bar at its foot, and one that was folded stays so', () => {
    renderTable({ layout: 'phone' });
    fireEvent.click(tab('Initiative'));
    choose();
    fireEvent.click(tab('Initiative'));
    expect(panel()).toContainElement(bar());
    fireEvent.click(tab('Initiative'));
    act(cancelTargets);
    expect(size()).toBe('folded');
  });

  it('beside the map the panel stays; the sheet carries the bar itself', () => {
    renderTable(FIFTH);
    fireEvent.click(tab('Initiative'));
    choose();
    expect(folded()).toBe(false);
    expect(panel()).toContainElement(bar());
    act(() => useOpenSheet.setState((s) => ({ raised: s.raised + 1, shown: { name: 'Odo', player: true } })));
    expect(screen.getByTestId('sheet-part')).toContainElement(bar());
  });

  it('gives the keyboard to the bar and back to the pressed row, once that can be reached', () => {
    renderTable({ layout: 'phone' });
    fireEvent.click(tab('Handouts'));
    const row = within(panel()).getByRole('button', { name: 'Fold panel' });
    act(() => row.focus());
    vi.spyOn(row, 'matches').mockImplementation((s) => s === ':focus-visible' || Element.prototype.matches.call(row, s));
    choose();
    expect(bar()).toHaveFocus();
    act(cancelTargets);
    expect(row).toHaveFocus();
  });
});

describe('the dock', () => {
  const dockSize = () => panel().dataset.dockSize;

  it('opens at rest on a phone when a tab is tapped, and folds on a second tap', () => {
    renderTable({ layout: 'phone' });
    expect(dockSize()).toBe('folded');
    fireEvent.click(tab('Handouts'));
    expect(dockSize()).toBe('mid');
    fireEvent.click(tab('Handouts'));
    expect(dockSize()).toBe('folded');
  });

  it('is a sheet with a grip on a phone, pulled up by key, and its X closes it', () => {
    renderTable({ layout: 'phone' });
    fireEvent.click(tab('Handouts'));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Panel height' }), { key: 'Enter' });
    expect(dockSize()).toBe('tall');
    fireEvent.click(screen.getByRole('button', { name: 'Fold panel' }));
    expect(dockSize()).toBe('folded');
  });

  it('folds the panel on a phone at the browser’s Back', async () => {
    // Earlier tests' own Back lands first, then an unmarked entry to come back to.
    await act(() => new Promise((done) => setTimeout(done, 50)));
    window.history.pushState(null, '');
    renderTable({ layout: 'phone' });
    fireEvent.click(tab('Handouts'));
    act(() => { window.history.back(); });
    await waitFor(() => expect(dockSize()).toBe('folded'));
  });

  // The shell has padded the notch already (index.css); a second time put the cards a notch too low.
  it('leaves the notch to the shell: the top cards and the paused banner add none of their own', () => {
    state.role = 'PLAYER';
    renderTable({ layout: 'phone', status: 'PAUSED' });
    const header = document.querySelector('header')!;
    const banner = document.querySelector('[data-table-card].absolute.top-17')!;
    expect(header).toHaveClass('top-2');
    expect(banner).not.toBeNull();
    for (const el of [header, banner]) expect(`${el.className} ${el.getAttribute('style') ?? ''}`).not.toContain('safe-area-inset-top');
    state.role = 'GM';
  });

  it('stands a phone’s sheet on the keyboard', () => {
    state.keyboard = 300;
    renderTable({ layout: 'phone' });
    fireEvent.click(tab('Handouts'));
    expect(panel().style.bottom).toContain('300px');
    state.keyboard = 0;
  });

  it('opens the tall sheet on a tablet without a saved size, 662 px', () => {
    renderTable({ layout: 'tablet' });
    fireEvent.click(tab('Handouts'));
    expect(dockSize()).toBe('tall');
    expect(panel().style.height).toBe('41.375rem');
  });

  it("keeps a tablet's sheet clear of the two columns of tools, on both sides so it stays centred", () => {
    renderTable({ layout: 'tablet' });
    fireEvent.click(tab('Handouts'));
    const beside = (2 * (8 + railWidth(2, 44) + 8)) / 16;
    expect(panel()).toHaveClass(`max-w-[min(30rem,calc(100%-${beside}rem))]`);
  });

  it('shows no session status while the connection is lost', () => {
    state.status = 'disconnected';
    renderTable({ layout: 'tablet' });
    expect(screen.queryByRole('img', { name: 'Live' })).toBeNull();
    expect(screen.queryByText('Live')).toBeNull();
    state.status = 'connected';
  });

  it('keeps the size the user saved when a tablet opens a tab', () => {
    localStorage.setItem('mistwarden.tableDock', JSON.stringify({ open: false, party: false, size: 'mid' }));
    renderTable({ layout: 'tablet' });
    fireEvent.click(tab('Handouts'));
    expect(dockSize()).toBe('mid');
    localStorage.removeItem('mistwarden.tableDock');
  });

  it("gives the Library sheet the dock's grip and size, a phone's too", () => {
    renderTable({ layout: 'tablet' });
    fireEvent.click(tab('Library'));
    const sheet = screen.getByRole('dialog', { name: 'Library' });
    expect(sheet.dataset.dockSize).toBe('tall');
    fireEvent.keyDown(within(sheet).getByRole('button', { name: 'Panel height' }), { key: 'Enter' });
    expect(sheet.dataset.dockSize).toBe('mid');
    // Its group carries the rule that keeps the grip off the rows once the head has slid away.
    expect(sheet).toHaveClass('group/panel');
    expect(within(sheet).getByRole('button', { name: 'Panel height' })).toHaveClass('pointer-coarse:group-has-data-collapsed/panel:h-6');
    cleanup();
    renderTable({ layout: 'phone' });
    act(() => openLibrary('spells'));
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Panel height' })).toBeInTheDocument();
  });
});

describe('a phone’s open panel while prompts wait', () => {
  afterEach(() => { act(() => { holdNotices(null); useTableChrome.setState({ waiting: 0 }); }); });
  const folded = () => screen.getByText('Session part').closest('[inert]') !== null;

  it('is its head alone, and a press on the head opens it again, still mounted', () => {
    renderTable({ layout: 'phone' });
    fireEvent.click(tab('Dice'));
    const body = screen.getByText('Session part');
    act(() => useTableChrome.setState({ waiting: 1 }));
    expect(folded()).toBe(true);
    fireEvent.click(screen.getByRole('heading', { name: 'Dice and chat' }));
    expect(folded()).toBe(false);
    expect(screen.getByText('Session part')).toBe(body);
  });

  it('keeps the room for its head until a closing one has gone, so no card drops under it', () => {
    let gone = () => {};
    Object.assign(HTMLElement.prototype, { animate: () => ({ playState: 'running', pause() {}, play() {}, cancel() {}, set onfinish(end: () => void) { gone = end; } }) });
    try {
      renderTable({ layout: 'phone' });
      fireEvent.click(tab('Dice'));
      act(() => useTableChrome.setState({ waiting: 1 }));
      expect(useTableChrome.getState().sheetHead).not.toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Fold panel' }));
      expect(useTableChrome.getState().sheetHead).not.toBeNull();
      act(() => gone());
      expect(useTableChrome.getState().sheetHead).toBeNull();
    } finally {
      delete (HTMLElement.prototype as { animate?: unknown }).animate;
    }
  });

  it('opens whole from its tab, and is marked so that typing in it keeps it open', () => {
    renderTable({ layout: 'phone' });
    act(() => useTableChrome.setState({ waiting: 1 }));
    fireEvent.click(tab('Dice'));
    expect(folded()).toBe(false);
    expect(panel()).toHaveAttribute('data-holds', 'sheet');
    // The tab pressed again folds it, as ever.
    fireEvent.click(tab('Dice'));
    expect(panel()).toHaveAttribute('inert');
  });

  it('counts nothing as read while the log is hidden behind its head', () => {
    renderTable({ layout: 'phone' });
    fireEvent.click(tab('Dice'));
    expect(useGameStore.getState().sessionShown).toBe(true);
    act(() => useTableChrome.setState({ waiting: 1 }));
    expect(useGameStore.getState().sessionShown).toBe(false);
    act(() => useGameStore.getState().countUnreadChat());
    expect(useGameStore.getState().unreadChat).toBe(1);
    fireEvent.click(screen.getByRole('heading', { name: 'Dice and chat' }));
    expect(useGameStore.getState().sessionShown).toBe(true);
    expect(useGameStore.getState().unreadChat).toBe(0);
  });

  it('opens from the tab of a folded panel, and folded again leaves the cards open', () => {
    renderTable({ layout: 'phone' });
    fireEvent.click(tab('Dice'));
    fireEvent.click(tab('Dice'));
    act(() => useTableChrome.setState({ waiting: 1 }));
    fireEvent.click(tab('Dice'));
    expect(folded()).toBe(false);
    expect(panel()).not.toHaveAttribute('inert');
    fireEvent.click(tab('Dice'));
    expect(panel()).toHaveAttribute('inert');
    // Nothing stands in front of the cards any more: the newest one opens again.
    expect(renderHook(() => useHeld()).result.current).toBeNull();
  });
});

describe('what lies over the map', () => {
  const cover = () => useTableChrome.getState().mapCover;
  // jsdom lays nothing out: the boxes of an iPad, the sheet from 400 and the tab card from 700 in a room 1000 high.
  const layOut = () => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-dock-size') ? 400 : this.getAttribute('role') === 'tablist' ? 700 : 8;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(52);
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'tablist' ? 8 : 94;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'tablist' ? 78 : 384;
    });
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(1000);
  };
  afterEach(() => { vi.restoreAllMocks(); });

  it('is the cards on a phone too: the top cards, and the sheet or the tab card from the foot', () => {
    layOut();
    renderTable({ layout: 'phone' });
    expect(cover()).toEqual({ ...NO_COVER, top: 60, bottom: 300 });
    fireEvent.click(tab('Handouts'));
    expect(cover()).toEqual({ ...NO_COVER, top: 60, bottom: 600 });
  });

  it('says how far down the window the map begins, under a line over the whole page', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 45, 390, 800));
    renderTable({ layout: 'phone' });
    expect(useTableChrome.getState().mapTop).toBe(45);
    cleanup();
    expect(useTableChrome.getState().mapTop).toBe(0);
  });

  it('leaves a notice the room right of the travel pace, and all of it once that is cleared', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.getAttribute('aria-label') === 'Travel pace' ? new DOMRect(480, 8, 300, 52) : this.nextElementSibling ? new DOMRect(8, 8, 470, 52) : new DOMRect(1200, 8, 200, 52);
    });
    state.role = 'GM';
    renderTable({ layout: 'wide' });
    expect(useTableChrome.getState().headerRoom).toEqual({ top: 8, left: 478, right: 1200 });
    act(() => useBeforeFight.setState({ pace: { pace: 'fast', passivePerceptionModifier: -5, canUseStealth: false } }));
    expect(useTableChrome.getState().headerRoom).toEqual({ top: 8, left: 780, right: 1200 });
    act(() => useBeforeFight.setState({ pace: null }));
    expect(useTableChrome.getState().headerRoom?.left).toBe(478);
  });

  it('does not count the copy of a cleared travel pace that still fades, also where the header is measured late', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    const late: (() => void)[] = [];
    vi.stubGlobal('ResizeObserver', class { constructor(report: () => void) { late.push(report); } observe() {} unobserve() {} disconnect() {} });
    HTMLElement.prototype.animate = () => ({ pause() {}, play() {}, cancel() {}, playState: 'running' }) as unknown as Animation;
    try {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return this.textContent?.includes('passive Perception') && this.matches('section') ? new DOMRect(480, 8, 300, 52) : this.matches('header > :first-child') ? new DOMRect(8, 8, 470, 52) : new DOMRect(1200, 8, 200, 52);
      });
      state.role = 'GM';
      renderTable({ layout: 'wide' });
      await act(async () => useBeforeFight.setState({ pace: { pace: 'fast', passivePerceptionModifier: -5, canUseStealth: false } }));
      await act(async () => useBeforeFight.setState({ pace: null }));
      expect(document.querySelector('header > [data-window-leaving]')).not.toBeNull();
      act(() => late.forEach((report) => report()));
      expect(useTableChrome.getState().headerRoom).toEqual({ top: 8, left: 478, right: 1200 });
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
      vi.unstubAllGlobals();
    }
  });

  it('is the cards on the iPad: the top cards, and the sheet or the tab card from the foot', () => {
    layOut();
    renderTable({ layout: 'tablet' });
    expect(cover()).toEqual({ ...NO_COVER, top: 60, bottom: 300 });
    fireEvent.click(tab('Handouts'));
    expect(cover()).toEqual({ ...NO_COVER, top: 60, bottom: 600 });
  });

  it('counts no bar over the tabs where a creature’s own stands in its block', () => {
    layOut();
    // The hidden card: only its empty slot in it.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.childElementCount === 1 && !this.firstElementChild!.childNodes.length ? 0 : 52;
    });
    useGameStore.setState({ tokens: { orc: { id: 'orc', name: 'Orc' } as never } });
    renderTable({ layout: 'tablet' });
    act(() => chooseTargets({ mapId: 'm', actorTokenId: 'orc', secret: false, source: { key: 'axe', name: 'Greataxe', symbol: null, sheet: 'orc' }, need: { kind: 'one' }, reachFt: null, self: false, send: async () => ({ ok: true, eventIds: [] }), without: vi.fn() }));
    expect(cover().bottom).toBe(300);
    act(cancelTargets);
  });

  it.each([
    ['SPECTATOR', 'The session is paused.'],
    ['PLAYER', 'The session is paused. Your tokens wait. You can still roll dice.'],
  ])('says to a %s what the pause stops for them, and no more', (role, words) => {
    state.role = role;
    renderTable({ status: 'PAUSED' });
    expect(screen.getByText(/^The session is paused/).textContent).toBe(words);
  });

  const NO_SESSION = { PLAYER: 'The DM has not started the session. Your tokens wait until then.', SPECTATOR: 'The DM has not started the session.', GM: 'No session is running. Players cannot move their tokens yet.' } as const;
  it.each(['PLAYER', 'SPECTATOR', 'GM'] as const)('says to a %s why nothing moves once the session has ended, with the button for the DM alone', (role) => {
    state.role = role;
    renderTable({ status: 'INACTIVE', layout: 'phone' });
    expect(screen.getByText(NO_SESSION[role])).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: 'Start session' })).toHaveLength(role === 'GM' ? 1 : 0);
  });

  it.each(['ACTIVE', 'PREPARATION'])('has no such banner while the status is %s', (status) => {
    renderTable({ status });
    expect(screen.queryByText(/No session is running/)).toBeNull();
  });

  it('starts the session from the banner, once for two presses, and says so', async () => {
    let answer: (value: unknown) => void = () => undefined;
    mocks.startSession.mockReset().mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    renderTable({ status: 'INACTIVE', layout: 'phone' });
    const start = screen.getByRole('button', { name: 'Start session' });
    fireEvent.click(start);
    fireEvent.click(start);
    expect(mocks.startSession).toHaveBeenCalledTimes(1);
    await act(async () => answer({ session: { id: 's2', sessionNumber: 2, startedAt: 'now' } }));
    expect(mocks.updateCampaignStatus).toHaveBeenCalledWith('ACTIVE');
    expect(mocks.showToast).toHaveBeenCalledWith('Session 2 started. Players can move their tokens.', 'success');
  });

  it('lets the DM put the banner away, and keeps Start session in the top bar', () => {
    renderTable({ status: 'INACTIVE' });
    expect(screen.getAllByRole('button', { name: 'Start session' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(/No session is running/)).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Start session' })).toHaveLength(1);
  });

  it('opens the Session tab from the DM’s Live, and never folds it', () => {
    renderTable();
    const live = screen.getByRole('button', { name: 'Live: open Session' });
    fireEvent.click(live);
    expect(selectedTabs()).toEqual([tab('Session')]);
    fireEvent.click(live);
    expect(selectedTabs()).toEqual([tab('Session')]);
  });

  it('holds the title card at its parts, and at the panel’s width only through a box inside it', () => {
    renderTable();
    const parts = document.querySelector<HTMLElement>('[data-title-parts]')!;
    const widths = (el: HTMLElement) => el.className.split(/\s+/).filter((c) => /^(min-)?w-/.test(c));
    // A second narrowest width on the card would fight `min-w-min`, which keeps its parts from running out of it beside the buttons.
    expect(widths(parts.parentElement!)).toEqual(['min-w-min']);
    expect(parts.parentElement).toHaveAttribute('data-table-card');
    expect(widths(parts)).toEqual(['min-w-[calc(28.1875rem-2px)]']);
    expect(parts).toContainElement(screen.getByRole('heading', { level: 1 }));
  });

  it('sets a name its card is too low for in smaller lines, and cuts only what those do not hold', () => {
    const tall = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get');
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(50);
    const look = () => ({ ...(screen.getByRole('heading', { level: 1 }).firstElementChild as HTMLElement).dataset });
    tall.mockReturnValue(31);
    renderTable();
    expect(look()).toEqual({});
    cleanup();
    tall.mockImplementation(function (this: HTMLElement) { return 'small' in this.dataset ? 42 : 51; });
    renderTable();
    expect(look()).toEqual({ small: '' });
    cleanup();
    tall.mockReturnValue(58);
    renderTable();
    expect(look()).toEqual({ small: '', cut: '' });
    vi.restoreAllMocks();
  });

  it('takes the scene’s conditions away whole, the longest first, before the name has a second line', () => {
    const shown = () => [...document.querySelectorAll<HTMLElement>('[data-scene-part]')].filter((p) => !p.hidden).map((p) => p.textContent);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return 'scenePart' in this.dataset ? this.textContent!.length : 0; });
    let room = 1;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => (shown().length > room ? 31 : 11));
    const real = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => new Proxy(real(el, pseudo), { get: (css, key) => (key === 'lineHeight' ? '20px' : Reflect.get(css, key, css)) }));
    state.viewedMap = { sceneConditions: [{ id: 'a', label: 'Heavy precipitation', effects: [] }, { id: 'b', label: 'Strong wind', effects: [] }] };
    renderTable();
    expect(shown()).toEqual(['Strong wind']);
    expect(screen.getByText('Scene: Heavy precipitation, Strong wind')).toBeInTheDocument();
    cleanup();
    room = 0;
    renderTable();
    expect(shown()).toEqual([]);
    cleanup();
    room = 2;
    renderTable();
    expect(shown()).toEqual(['Heavy precipitation', 'Strong wind']);
    state.viewedMap = undefined;
    vi.restoreAllMocks();
  });

  it('asks the buttons’ card whether it is squeezed, not a card fading out behind it', () => {
    const shown = () => [...document.querySelectorAll<HTMLElement>('[data-scene-part]')].filter((p) => !p.hidden).length;
    const measures: (() => void)[] = [];
    vi.stubGlobal('ResizeObserver', class { constructor(measure: () => void) { measures.push(measure); } observe() {} unobserve() {} disconnect() {} });
    // The buttons' card gets its room only once one of the two parts is gone.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return 'tableCard' in this.dataset && shown() > 1 ? 200 : 300; });
    state.viewedMap = { sceneConditions: [{ id: 'a', label: 'Heavy precipitation', effects: [] }, { id: 'b', label: 'Strong wind', effects: [] }] };
    renderTable();
    expect(shown()).toBe(1);
    screen.getByRole('heading', { level: 1 }).closest('header')!.append(Object.assign(document.createElement('div'), { inert: true }));
    act(() => measures.forEach((measure) => measure()));
    expect(shown()).toBe(1);
    state.viewedMap = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('breaks no word of the name on the wide bar, except one that would push the buttons off the page', () => {
    const breaks = () => screen.getByRole('heading', { level: 1 }).firstElementChild!.className.includes('[overflow-wrap:anywhere]');
    renderTable({ layout: 'wide', name: 'The Long Winter of Barrowmere' });
    expect(breaks()).toBe(false);
    cleanup();
    renderTable({ layout: 'wide', name: `The ${'winter'.repeat(8)}` });
    expect(breaks()).toBe(true);
  });

  it.each([['PREPARATION', /already/], ['INACTIVE', /once a session runs/]] as const)('says what holds for the players’ tokens while the status is %s', (status, words) => {
    renderTable({ status });
    expect(screen.getAllByRole('button', { name: 'Start session' }).some((b) => words.test(b.getAttribute('title') ?? ''))).toBe(true);
  });

  it('leaves the state a word for a player', () => {
    state.role = 'PLAYER';
    renderTable({ status: 'INACTIVE' });
    expect(screen.getByText('No session')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /session/i })).toBeNull();
  });

  it.each([['wide', 'Keyboard shortcuts'], ['tablet', 'Keyboard shortcuts']] as const)('has no keyboard shortcuts on a %s with only a touch screen', (layout, name) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === TOUCH_ONLY, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    renderTable({ layout });
    openList('More');
    expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('takes a player’s paused banner under the top cards, and gives the room back with it', () => {
    layOut();
    state.role = 'PLAYER';
    renderTable({ status: 'PAUSED' });
    // The cards end at 60; the banner is 52 tall and stands 8 under them.
    expect(cover().top).toBe(120);
    cleanup();
    expect(useTableChrome.getState().banner).toBe(0);
  });

  it('leaves the map’s box as it is when a panel opens on the wide layout', () => {
    layOut();
    renderTable();
    const map = () => document.querySelector('main')!;
    const before = { parent: map().parentElement, look: map().className };
    expect(before.look.split(' ')).toEqual(expect.arrayContaining(['absolute', 'inset-0']));
    expect(cover()).toEqual({ ...NO_COVER, top: 60, left: 86 });
    fireEvent.click(tab('Handouts'));
    expect(cover()).toEqual({ ...NO_COVER, top: 60, left: 478 });
    expect({ parent: map().parentElement, look: map().className }).toEqual(before);
  });
});

describe('the panel header', () => {
  /** The panel's header: its heading, the line under it, and the icon tile's svg. */
  const header = () => {
    const heading = within(panel()).getByRole('heading', { level: 2 });
    const row = heading.closest('.shrink-0')!;
    return { title: heading.textContent, subtitle: row.querySelector('p')?.textContent, icon: row.querySelector('[aria-hidden="true"] > svg') };
  };

  it('keeps a phone’s head close under its handle, the line under its title with it', () => {
    renderTable({ layout: 'phone' });
    fireEvent.click(tab('Handouts'));
    expect(header()).toMatchObject({ title: 'Handouts', subtitle: 'What you show your players' });
    expect(within(panel()).getByRole('heading', { level: 2 }).closest('.shrink-0')).toHaveClass('pt-1');
    expect(screen.getByRole('button', { name: 'Panel height' })).toHaveClass('h-11', '-mb-8', 'pt-1.5');
  });

  it('gives Handouts and Log the tall header: the tab’s icon in a hidden tile, the title as the heading, a line under it', () => {
    renderTable();
    fireEvent.click(tab('Handouts'));
    expect(header()).toMatchObject({ title: 'Handouts', subtitle: 'What you show your players' });
    expect(header().icon).toHaveClass('lucide-images');
    fireEvent.click(tab('Dice'));
    expect(header()).toMatchObject({ title: 'Dice and chat', subtitle: 'Rolls and messages' });
    expect(header().icon).toHaveClass('lucide-dices');
  });

  it("words a player's Handouts from their side", () => {
    state.role = 'PLAYER';
    renderTable();
    fireEvent.click(tab('Handouts'));
    expect(header()).toMatchObject({ title: 'Handouts', subtitle: 'What the DM shows you' });
  });
});

describe('the Library tabs', () => {
  it('opens Tokens first for the DM, then the panel last shown, and closes on a second press', () => {
    renderTable();
    fireEvent.click(tab('Library'));
    expect(useTableChrome.getState().library).toBe('tokens');
    expect(selectedTabs()).toEqual([tab('Library')]);
    expect(panel()).toHaveAccessibleName('Library');

    // A sub-tab (LibraryTabs) chose Token Templates, which sits under Tokens.
    act(() => useTableChrome.setState({ library: 'templates', libraryTab: 'templates' }));
    expect(selectedTabs()).toEqual([tab('Library')]);
    fireEvent.click(tab('Library'));
    expect(useTableChrome.getState().library).toBeNull();
    fireEvent.click(tab('Library'));
    expect(useTableChrome.getState().library).toBe('templates');
  });

  it("opens a player's Library on the Spells, whatever a DM chose on this device before", () => {
    state.role = 'PLAYER';
    useTableChrome.setState({ libraryTab: 'creatures' });
    renderTable();
    fireEvent.click(tab('Library'));
    expect(useTableChrome.getState().library).toBe('spells');
  });

  it("shows a player the Spells when this device last showed a DM's Creatures, after a reload", () => {
    state.role = 'PLAYER';
    window.localStorage.setItem(LIBRARY_KEY, JSON.stringify({ library: 'creatures', libraryTab: 'creatures' }));
    useTableChrome.setState(storedLibrary());
    renderTable();
    expect(useTableChrome.getState()).toMatchObject({ library: 'spells', libraryTab: 'spells' });
    expect(tab('Library')).toHaveAttribute('aria-selected', 'true');
  });

  it('takes a Library tab back out of the way when a session tab is pressed', () => {
    state.role = 'PLAYER';
    renderTable();
    fireEvent.click(tab('Library'));
    expect(selectedTabs()).toEqual([tab('Library')]);
    // Not stored as the open tab: a reload opens the session panel that was.
    expect(useGameStore.getState().sessionTab).toBe('log');

    fireEvent.click(tab('Dice'));
    expect(useTableChrome.getState().library).toBeNull();
    expect(selectedTabs()).toEqual([tab('Dice')]);
  });

  // The Documents panel of an earlier visit is Handouts now, for both roles, with the panel folded or not.
  it.each([['GM', true], ['GM', false], ['PLAYER', true], ['PLAYER', false]] as const)('opens Handouts for a %s whose device last showed Documents (panel folded: %s)', (role, isFolded) => {
    state.role = role;
    window.localStorage.setItem('mistwarden.widePanel', JSON.stringify({ open: !isFolded, party: false }));
    window.localStorage.setItem(LIBRARY_KEY, JSON.stringify({ library: 'documents', libraryTab: null }));
    useTableChrome.setState(storedLibrary());
    renderTable();
    expect(useTableChrome.getState().library).toBeNull();
    expect(useGameStore.getState().sessionTab).toBe('handouts');
    expect(selectedTabs()).toEqual([tab('Handouts')]);
    expect(folded()).toBe(false);
  });

  it("gives a player on a phone the Library as a tab, and no tiles in ⋯", () => {
    state.role = 'PLAYER';
    renderTable({ layout: 'phone' });
    expect(screen.getAllByRole('tab').map((t) => t.textContent))
      .toEqual(['Party', 'Initiative', 'Dice', 'Notes', 'Handouts', 'Library']);
    expect(within(openList('More')).queryByRole('button', { name: 'Spells' })).toBeNull();
  });

  it('moves along the column with the arrows, opening a Library tab as it reaches it', () => {
    renderTable();
    fireEvent.click(tab('Handouts'));
    fireEvent.keyDown(tab('Handouts'), { key: 'ArrowDown' });
    expect(useTableChrome.getState().library).toBe('scenes');
    expect(document.activeElement).toBe(tab('Scenes'));
  });
});

describe('the top bar buttons', () => {
  it("gives the DM Music, Settings and Shortcuts in the bar on the wide layout, and none of them in ⋯", () => {
    const props = renderTable();
    fireEvent.click(screen.getByRole('button', { name: 'Music' }));
    expect(props.onOpenTool).toHaveBeenCalledWith('atmosphere');
    fireEvent.click(screen.getByRole('button', { name: 'Campaign settings' }));
    expect(props.onOpenTool).toHaveBeenCalledWith('settings');
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
    expect(props.onOpenShortcuts).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Library' })).toBeNull();
  });

  it('names the table\'s track in the pill, with its level while it plays, and is the note alone while nothing plays', () => {
    renderTable();
    const pill = screen.getByRole('button', { name: 'Music' });
    expect(pill.textContent).toBe('');
    expect(pill).toHaveAttribute('title', 'Music');
    expect(screen.queryByTestId('atmosphere-level')).toBeNull();

    const track: NowPlaying = {
      version: 1, assetId: 'track-1', title: 'Rain at night', source: 'playlist', videoId: null, playlistId: 'p', playlistName: 'P', trackId: 't1',
      order: ['t1'], trackIndex: 0, shuffle: false, nextAssetId: null, startedAt: Date.now(), pausedAt: null, duration: null,
      volume: 0.6, loop: false, crossfadeSeconds: 4, setBy: 'gm', mood: null, queue: [], fromQueue: false, resume: null, playersMayQueue: false,
    };
    act(() => useAtmosphereStore.getState().setNowPlaying(track, Date.now()));
    expect(pill.textContent).toBe('Rain at night');
    expect(screen.getByTestId('atmosphere-level')).toBeTruthy();

    // Paused: the name stays, the level goes.
    act(() => useAtmosphereStore.getState().setNowPlaying({ ...track, version: 2, pausedAt: Date.now() }, Date.now()));
    expect(pill.textContent).toBe('Rain at night');
    expect(screen.queryByTestId('atmosphere-level')).toBeNull();
  });

  // What stands in the bar's card, in order: a line as `|`.
  const card = () => [...document.querySelector('header')!.lastElementChild!.querySelectorAll('[data-bar-line], button')]
    .map((el) => el.getAttribute('aria-label') ?? '|').join(' ');

  it.each([
    ['GM', 'wide', 'Undo | Music | Keyboard shortcuts Campaign settings | More'],
    ['GM', 'tablet', 'Undo | Music | Campaign settings | More'],
    ['PLAYER', 'wide', 'Undo | Music | Keyboard shortcuts | More'],
    ['PLAYER', 'tablet', 'Undo | Music | More'],
    ['GM', 'phone', 'Undo More'],
    ['PLAYER', 'phone', 'Undo More'],
  ] as const)('parts the bar\'s groups with lines, none beside an empty one (%s, %s)', (role, layout, expected) => {
    state.role = role;
    renderTable({ layout });
    expect(card()).toBe(expected);
  });

  // The map draws the view button into its slot, and jsdom draws no ::before: the line is the slot's.
  it.each([['wide', true], ['tablet', true], ['phone', false]] as const)('brings the view button its line, only when it is there (%s)', (layout, line) => {
    renderTable({ layout });
    const slot = useTableChrome.getState().asPlayerSlot!;
    expect(slot.matches(':empty')).toBe(true);
    expect(slot.className.includes('[&:not(:empty)]:before:w-px')).toBe(line);
    const note = screen.queryByRole('button', { name: 'Music' });
    if (note) expect(note.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const after = screen.queryByRole('button', { name: 'Campaign settings' });
    if (after) expect(slot.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // A player reads the time of day; the line beside the name is the group's ::before, so one at most.
  it('gives a player the time of day as text, and no line of its own beside the group', () => {
    state.role = 'PLAYER';
    render(<DesktopTable layout="wide" campaign={{ ...campaign, currentVibe: 'dusk' } as Campaign} isOwner={false} onOpenTool={vi.fn()} onOpenShortcuts={vi.fn()} onLeft={vi.fn()} />);
    const group = document.querySelector('[data-table-state]')!;
    expect(group).toHaveTextContent('Dusk');
    expect(group.querySelector('button')).toBeNull();
    expect(group.className).toContain('[&:not(:empty)]:before:w-px');
    expect(group.previousElementSibling?.tagName).toBe('H1');
  });

  it('gives a player Shortcuts alone', () => {
    state.role = 'PLAYER';
    renderTable();
    expect(screen.getByRole('button', { name: 'Keyboard shortcuts' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Campaign settings' })).toBeNull();
  });
});

describe('the ⋯ list', () => {
  // Keyboard shortcuts is a button in the wide layout's bar.
  const rows = (guide: string) => ['Tour', guide, 'Display on this device', 'Campaign info', 'Profile'];
  const everyone = rows('Player guide');

  it("gives the DM only everyone's rows on the wide layout, where the DM's are in the bar", () => {
    renderTable();
    expect(rowNames(openList('More'))).toEqual(rows('DM guide'));
  });

  it.each([['GM', 'DM guide', 'GM_GUIDE.md'], ['PLAYER', 'Player guide', 'PLAYER_GUIDE.md']])('opens a %s the %s in a tab of its own', (role, label, file) => {
    state.role = role;
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderTable();
    fireEvent.click(within(openList('More')).getByRole('button', { name: label }));
    expect(open).toHaveBeenCalledWith(expect.stringContaining(`/docs/${file}`), '_blank', 'noopener,noreferrer');
    open.mockRestore();
  });

  it('opens the profile, which leads back to this table', () => {
    const left = vi.fn();
    state.leavePage = left;
    renderTable();
    fireEvent.click(within(openList('More')).getByRole('button', { name: 'Profile' }));
    expect(left).toHaveBeenCalledWith('/profile', { table: '/campaigns/campaign-1' });
    state.leavePage = () => undefined;
  });

  it.each(['PLAYER', 'SPECTATOR'] as const)("gives a %s Members and color, everyone's rows and Leave campaign after them, which asks first", async (role) => {
    state.role = role;
    renderTable();
    expect(rowNames(openList('More'))).toEqual(['Members and color', ...everyone, 'Leave campaign']);
    fireEvent.click(screen.getByRole('button', { name: 'Leave campaign' }));
    await listClosed('More');
    // The question outlives the menu that asked it.
    const ask = screen.getByRole('dialog', { name: 'Leave Test?' });
    expect(within(ask).getByRole('button', { name: 'Leave campaign' })).toBeTruthy();
  });

  it('gives an owner who is not running the table Owner Settings first', () => {
    state.role = 'PLAYER';
    const props = renderTable({ isOwner: true });
    // Never Leave campaign: the server refuses the owner, as it does the DM.
    expect(rowNames(openList('More'))).toEqual(['Owner settings', ...everyone]);
    fireEvent.click(screen.getByRole('button', { name: 'Owner settings' }));
    expect(props.onOpenTool).toHaveBeenCalledWith('settings');
  });

  it('opens Campaign info in a window, handing it the end-of-table handler', async () => {
    const props = renderTable();
    fireEvent.click(within(openList('More')).getByRole('button', { name: 'Campaign info' }));
    await listClosed('More');
    expect(within(screen.getByRole('dialog', { name: 'Campaign info' })).getByText('Campaign info card')).toBeTruthy();
    expect(state.infoProps.every((p) => p.onLeft === props.onLeft)).toBe(true);
  });

  it('shows Display on this device in the list’s place, with a way back, and stays open', () => {
    renderTable();
    fireEvent.click(within(openList('More')).getByRole('button', { name: 'Display on this device' }));
    const list = screen.getByRole('group', { name: 'More' });
    expect(within(list).getByText('Display settings')).toBeTruthy();
    expect(within(list).queryByRole('button', { name: 'Tour' })).toBeNull();

    fireEvent.click(within(list).getByRole('button', { name: 'Display on this device' }));
    expect(rowNames(screen.getByRole('group', { name: 'More' }))).toContain('Tour');
  });
});

describe('the AI button', () => {
  it.each([
    ['GM', true, 1],
    ['GM', false, 0],
    ['PLAYER', true, 0],
  ] as const)('is offered to %s with AI enabled %s: %d', (role, ai, count) => {
    state.role = role;
    state.ai = ai;
    renderTable();
    expect(screen.queryAllByRole('button', { name: 'AI writing help' })).toHaveLength(count);
  });

  it('opens the AI writing card under its button, closed again by Escape', () => {
    state.ai = true;
    renderTable();
    const button = screen.getByRole('button', { name: 'AI writing help' });
    expect(screen.queryByRole('button', { name: 'Generate' })).toBeNull();
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Generate' })).toBeNull();
  });
});

describe('the top bar', () => {
  it.each([
    ['connected', false],
    ['connecting', true],
    ['disconnected', true],
  ] as const)('shows the connection status while %s: %s', (status, shown) => {
    state.status = status;
    renderTable();
    expect(screen.queryByText('Connection status') !== null).toBe(shown);
  });

  // It is the only way to the moods and the weather, so no width hides it.
  it.each([['PLAYER'], ['GM']])('keeps the time of day on a phone for a %s', (role) => {
    state.role = role;
    render(
      <TableHosts parts={{ map: <div />, session: <div />, party: <div /> }}>
        <DesktopTable layout="phone" campaign={{ ...campaign, currentVibe: 'dusk' } as Campaign} isOwner={false} onOpenTool={vi.fn()} onOpenShortcuts={vi.fn()} onLeft={vi.fn()} />
      </TableHosts>,
    );
    const time = role === 'GM' ? screen.getByRole('button', { name: 'Dusk, no weather.' }) : screen.getByText('Dusk, no weather.');
    expect(time.closest('[class*=":hidden"]')).toBeNull();
  });

  it('asks the page to leave for the dashboard', () => {
    const leave = vi.fn();
    state.leavePage = leave;
    renderTable();
    fireEvent.click(screen.getByRole('button', { name: 'Dashboard' }));
    expect(leave).toHaveBeenCalledWith('/dashboard');
  });
});

describe('the tour’s anchors', () => {
  const sources = import.meta.glob<string>(['../**/*.tsx', '!../**/__tests__/**'], { query: '?raw', import: 'default', eager: true });
  const written = Object.values(sources).join('\n');
  // What the page's own parts carry, which the table only places (mocked here), by how their source names it.
  const PARTS: Record<string, RegExp> = {
    map: /data-tour="map"/, grid: /tour="grid"/, measure: /tour="measure"/, aoe: /tour="aoe"/, 'gm-tools': /tour="gm-tools"/, fog: /tour: .*'fog'/, walls: /tour: 'walls'/, lights: /tour: .*'lights'/,
    'as-player': /tour="as-player"/, 'token-roster': /data-tour="token-roster"/, 'start-session': /data-tour="start-session"/,
    'panel-log': /data-tour="panel-log"/, 'panel-initiative': /data-tour="panel-initiative"/, 'panel-handouts': /data-tour="panel-handouts"/, 'panel-session': /data-tour="panel-session"/,
  };
  const inDom = () => Array.from(document.querySelectorAll('[data-tour]')).flatMap((el) => el.getAttribute('data-tour')!.split(' '));

  it('writes every anchor of the page’s parts', () => {
    for (const [anchor, source] of Object.entries(PARTS)) expect(written, anchor).toMatch(source);
  });

  it.each(['wide', 'tablet', 'phone', 'phone-landscape'] as const)('has a target for every step of every tour in the %s layout', (layout) => {
    for (const [role, tour] of [['GM', MAP_TOUR], ['GM', BUILD_TOUR], ['GM', FIGHT_TOUR], ['GM', SIDE_TOUR], ['PLAYER', PLAYER_TOUR]] as const) {
      state.role = role;
      stubWidth(layout === 'wide');
      renderTable({ gameSystem: 'FIFTH_EDITION', layout: layout === 'wide' ? undefined : layout as 'phone' });
      const found = new Set([...Object.keys(PARTS), ...inDom()]);
      fireEvent.click(screen.getByRole('button', { name: 'More' }));
      inDom().forEach((anchor) => found.add(anchor));
      // The Library tab's own Tokens tab, drawn inside the panel it opens.
      if (found.has('tab-library') && /tour: 'tool-tokens'/.test(written)) found.add('tool-tokens');
      for (const step of tour.filter((s) => s.targets.length > 0)) {
        expect(step.targets.some((anchor) => found.has(anchor)), `${role} ${step.id}: ${step.targets.join(', ')}`).toBe(true);
      }
      cleanup();
    }
  });

  it.each(['tablet', 'phone', 'phone-landscape'] as const)('lets the tour fold an open panel on a %s, and not beside the map', (layout) => {
    renderTable({ gameSystem: 'FIFTH_EDITION', layout: layout as 'phone' });
    fireEvent.click(tab('Dice'));
    expect(inDom()).toContain('fold-panel');
    cleanup();
    stubWidth(true);
    renderTable({ gameSystem: 'FIFTH_EDITION' });
    expect(inDom()).not.toContain('fold-panel');
  });
});

describe('the panels come and go with a movement', () => {
  // jsdom has no Web Animations: each call is held here and ended by hand.
  type Run = { el: Element; frames: Keyframe[]; cancelled: boolean; playState: string; onfinish: (() => void) | null; cancel: () => void; pause: () => void; play: () => void };
  const runs: Run[] = [];
  const of = (el: Element) => runs.filter((r) => r.el === el);
  const last = (el: Element) => of(el)[of(el).length - 1];
  const finish = (el: Element) => act(() => last(el).onfinish!());
  const cover = () => useTableChrome.getState().mapCover;
  const reducedMotion = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener: () => {}, removeEventListener: () => {} }));
  beforeEach(() => {
    runs.length = 0;
    Object.assign(HTMLElement.prototype, {
      animate(this: Element, frames: Keyframe[]) {
        const run: Run = { el: this, frames, cancelled: false, playState: 'running', onfinish: null, cancel() { this.cancelled = true; this.playState = 'idle'; }, pause() { this.playState = 'paused'; }, play() { this.playState = 'running'; } };
        runs.push(run);
        return run;
      },
    });
  });
  afterEach(() => {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
    vi.restoreAllMocks();
  });
  const shown = () => panel().className.split(/\s+/).includes('w-96');

  it('keeps the closing card, out of reach, with its Library panel in it until it has gone', () => {
    renderTable();
    fireEvent.click(tab('Dice'));
    fireEvent.click(tab('Library'));
    const slot = panel().firstElementChild!;
    fireEvent.click(tab('Library'));
    expect(shown()).toBe(true);
    expect(panel()).toHaveAttribute('inert');
    expect(panel().firstElementChild).toBe(slot);
    // The page's libraries (CampaignPage) go on drawing what was there.
    expect(useTableChrome.getState()).toMatchObject({ library: null, libraryLeaving: 'tokens' });
    expect(last(panel()).frames[1]).toMatchObject({ opacity: 0.01 });
    finish(panel());
    expect(folded()).toBe(true);
    expect(panel().firstElementChild).not.toBe(slot);
    expect(useTableChrome.getState().libraryLeaving).toBeNull();
  });

  it('drops the Library panel at once where the card stays with the panel under it', () => {
    renderTable();
    fireEvent.click(tab('Dice'));
    fireEvent.click(tab('Library'));
    fireEvent.click(tab('Dice'));
    expect(shown()).toBe(true);
    expect(useTableChrome.getState().libraryLeaving).toBeNull();
  });

  it('starts an opening movement only once what appears has been painted', async () => {
    renderTable();
    fireEvent.click(tab('Dice'));
    const opening = last(panel());
    expect(opening.playState).toBe('paused');
    await waitFor(() => expect(opening.playState).toBe('running'));
  });

  it('turns round mid-way from where it stands', () => {
    renderTable();
    fireEvent.click(tab('Dice'));
    fireEvent.click(tab('Dice'));
    const closing = last(panel());
    panel().style.opacity = '0.4';
    fireEvent.click(tab('Dice'));
    expect(closing.cancelled).toBe(true);
    expect(last(panel()).frames[0]).toMatchObject({ opacity: '0.4' });
    expect(last(panel()).frames[1]).toMatchObject({ opacity: 1, transform: 'none' });
    expect(shown()).toBe(true);
    expect(panel()).not.toHaveAttribute('inert');
  });

  it('opens and closes at once for who asks for less motion', () => {
    reducedMotion();
    renderTable();
    fireEvent.click(tab('Dice'));
    expect(shown()).toBe(true);
    fireEvent.click(tab('Dice'));
    expect(folded()).toBe(true);
    expect(runs).toHaveLength(0);
  });

  it('fades what the card shows from one tab to the next, without moving the card', () => {
    renderTable();
    fireEvent.click(tab('Dice'));
    runs.length = 0;
    fireEvent.click(tab('Party'));
    expect(of(panel())).toHaveLength(0);
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs) expect(run.frames).toEqual([{ opacity: 0.4 }, { opacity: 1 }]);
  });

  it('changes the map’s cover once a press: at once as the panel comes, when it is gone as it goes', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return this.id === 'wide-panel' ? 94 : 8; });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.id === 'wide-panel' ? (this.classList.contains('w-96') ? 384 : 0) : 78; });
    renderTable();
    const covers: number[] = [];
    const off = useTableChrome.subscribe((s, was) => { if (s.mapCover !== was.mapCover) covers.push(s.mapCover.left); });
    fireEvent.click(tab('Dice'));
    fireEvent.click(tab('Dice'));
    expect(covers).toEqual([478]);
    finish(panel());
    off();
    expect(covers).toEqual([478, 86]);
    expect(cover().left).toBe(86);
  });

  it('keeps a tablet’s sheet in sight while it goes down', () => {
    renderTable({ layout: 'tablet' });
    fireEvent.click(tab('Dice'));
    fireEvent.click(tab('Dice'));
    expect(panel()).toHaveAttribute('inert');
    expect(panel()).not.toHaveClass('invisible');
    finish(panel());
    expect(panel()).toHaveClass('invisible');
  });

  it('keeps the Library sheet and its dimming until they have gone', () => {
    renderTable({ layout: 'tablet' });
    fireEvent.click(tab('Library'));
    const sheet = screen.getByRole('dialog', { name: 'Library' });
    fireEvent.click(tab('Library'));
    expect(sheet).toBeInTheDocument();
    expect(sheet.closest('[inert]')).toBeTruthy();
    expect(useTableChrome.getState().libraryLeaving).toBe('tokens');
    finish(sheet);
    expect(sheet).not.toBeInTheDocument();
    expect(useTableChrome.getState().libraryLeaving).toBeNull();
  });

  const saved = (wideOpen: boolean, dockOpen: boolean, part = 'session') => {
    window.localStorage.setItem(WIDE_PANEL_KEY, JSON.stringify({ open: wideOpen, part }));
    window.localStorage.setItem(DOCK_PANEL_KEY, JSON.stringify({ open: dockOpen, part, size: 'tall' }));
  };
  const inSight = () => (panel().hasAttribute('data-dock-size') ? !panel().classList.contains('invisible') : panel().classList.contains('w-96'));

  it.each([
    ['tablet', 'wide', false, true],
    ['tablet', 'wide', true, false],
    ['tablet', 'wide', true, true],
    ['wide', 'tablet', true, false],
    ['wide', 'tablet', false, true],
    ['wide', 'tablet', true, true],
  ] as const)('turned from %s to %s (beside the map open: %s, dock open: %s) the panel stands as it is there, at once', (from, to, wideOpen, dockOpen) => {
    saved(wideOpen, dockOpen);
    const { turn } = renderTable({ layout: from });
    turn(to);
    expect(runs).toHaveLength(0);
    const open = to === 'wide' ? wideOpen : dockOpen;
    expect(inSight()).toBe(open);
    expect(panel().hasAttribute('inert')).toBe(!open);
  });

  it.each([['wide', 'tablet'], ['tablet', 'wide']] as const)('turned from %s to %s in the middle of a movement it ends it', (from, to) => {
    saved(false, false);
    const { turn } = renderTable({ layout: from });
    fireEvent.click(tab('Dice'));
    fireEvent.click(tab('Dice'));
    const closing = last(panel());
    runs.length = 0;
    turn(to);
    expect(closing.cancelled).toBe(true);
    expect(runs).toHaveLength(0);
    expect(inSight()).toBe(false);
  });

  it('keeps a sheet that shows without a movement as the tablet turns to a folded panel', () => {
    saved(false, true, 'sheet');
    const { turn } = renderTable({ layout: 'tablet', gameSystem: 'FIFTH_EDITION' });
    turn('wide');
    expect(inSight()).toBe(true);
    expect(runs).toHaveLength(0);
  });

  it('drops the Library sheet at once as the tablet turns, and brings it back at once', () => {
    saved(true, true);
    const { turn } = renderTable({ layout: 'tablet' });
    fireEvent.click(tab('Library'));
    runs.length = 0;
    turn('wide');
    expect(screen.queryByRole('dialog')).toBeNull();
    turn('tablet');
    expect(screen.getByRole('dialog', { name: 'Library' })).toBeInTheDocument();
    expect(runs).toHaveLength(0);
  });
});
