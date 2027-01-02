// Added for Mistwarden on 2026-12-05.
/**
 * Pinned scenes in the Scenes panel: Pin and Unpin in a card's ⋯ and on the
 * tile's pin, stored on the server (PUT pinned), the tiles in pin order at
 * the top of the Scenes tab, Show making a pinned scene active, at most six,
 * and a pin made on another GM page shown live (map:pinned).
 */

import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AxiosAdapter, AxiosInstance, AxiosResponse } from 'axios';
import MapManager from '../MapManager';
import { api } from '@/services/api';
import { SCENE_VIEW_KEY } from '../MapManager';
import { optionalStorage } from '@/utils/optionalStorage';

const h = vi.hoisted(() => ({
  listeners: new Map<string, (data: unknown) => void>(),
}));

/** The map the table is on, as the campaign context says it. */
let tableOn = 'village';
vi.mock('framer-motion', () => {
  const MotionDiv = (props: Record<string, unknown>) => {
    const { children, ...rest } = props as { children?: unknown } & Record<string, unknown>;
    const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition|layout|whileHover|whileTap)$/.test(k)));
    return <div {...(plain as Record<string, unknown>)}>{children as never}</div>;
  };
  return {
    useDragControls: () => ({ start: () => {} }),
    useReducedMotionConfig: () => false,
    useIsPresent: () => true,
    motion: new Proxy({}, { get: () => MotionDiv }),
    AnimatePresence: ({ children }: { children?: unknown }) => <>{children as never}</>,
  };
});
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'campaign-1', name: 'Demo', currentMapId: tableOn },
    currentMap: { id: 'village', name: 'Village', tokens: [] },
    viewedMap: { id: 'village', name: 'Village', tokens: [] },
    isPreparing: false,
    updateMap: () => {},
    showTableMap: () => {},
    openToPrepare: () => Promise.resolve(true),
    backToTable: () => Promise.resolve(),
    mayChangeViewedMap: () => Promise.resolve(true),
    upsertCampaignMap: () => {},
    removeCampaignMap: () => {},
  }),
}));
vi.mock('@/contexts/LayoutContext', () => ({ useCompactLayout: () => false, useTableLayout: () => 'wide' }));
const socket = {
  on: (event: string, fn: (data: unknown) => void) => { h.listeners.set(event, fn); },
  off: (event: string) => { h.listeners.delete(event); },
};
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, joinedEpoch: 1 }) }));
vi.mock('@/components/assets/AssetPicker', () => ({ default: () => null }));

const client = (api as unknown as { client: AxiosInstance }).client;
interface Row { id: string; name: string; pinnedAt: string | null; isTemplate?: boolean; folder?: string | null; tokens: unknown[] }
const row = (id: string, name: string, pinnedAt: string | null = null): Row => ({ id, name, pinnedAt, tokens: [] });
let rows: Row[] = [];
const sent: { method?: string; url?: string; body: unknown }[] = [];
const network: AxiosAdapter = (config) => {
  const answer = (data: unknown, status = 200) => (status < 400
    ? Promise.resolve({ data, status, statusText: '', headers: {}, config } as AxiosResponse)
    : Promise.reject({ isAxiosError: true, response: { status, data } }));
  if (config.method === 'get' && config.url === '/api/campaigns/campaign-1/maps') {
    return answer({ maps: rows.map((r) => ({ campaignId: 'campaign-1', imageUrl: '', width: 10, height: 10, gridSize: 50, ...r })), folders: [...new Set(rows.flatMap((r) => r.folder ?? []))].sort() });
  }
  if (config.method === 'get') return answer({ map: { ...row('village', 'Village'), tokens: [{ id: 'hero', name: 'Hero' }] } });
  const body = JSON.parse(String(config.data ?? '{}')) as { pinned?: boolean };
  sent.push({ method: config.method, url: config.url, body });
  const id = config.url?.split('/').pop();
  if (config.method === 'put' && body.pinned !== undefined) {
    if (body.pinned && rows.filter((r) => r.pinnedAt).length >= 6) return answer({ message: 'At most 6 scenes can be pinned. Unpin one first.' }, 409);
    rows = rows.map((r) => (r.id === id ? { ...r, pinnedAt: body.pinned ? r.pinnedAt ?? `2026-12-05T12:0${sent.length}:00.000Z` : null } : r));
    return answer({ map: rows.find((r) => r.id === id) });
  }
  return answer({ message: 'ok' });
};

let browserAdapter: typeof client.defaults.adapter;
beforeEach(() => {
  rows = [
    row('village', 'Village'),
    row('crypt', 'Crypt', '2026-12-05T11:00:00.000Z'),
    row('tower', 'Tower', '2026-12-05T10:00:00.000Z'),
    row('mill', 'Mill'),
    { ...row('ambush', 'Ambush'), isTemplate: true },
  ];
  sent.length = 0;
  tableOn = 'village';
  h.listeners.clear();
  browserAdapter = client.defaults.adapter;
  client.defaults.adapter = network;
});
afterEach(() => {
  client.defaults.adapter = browserAdapter;
});

const pinned = () => screen.queryByRole('region', { name: /^Pinned/ });
const tileNames = () => within(pinned()!).getAllByRole('button', { name: /^More for / }).map((b) => b.getAttribute('aria-label')!.slice('More for '.length));
const card = async (name: string) => (await screen.findAllByText(name, { selector: '.row *' })).slice(-1)[0].closest('.row') as HTMLElement;
const menuRow = async (name: string, rowName: string) => {
  fireEvent.click(within(await card(name)).getByRole('button', { name: `More for ${name}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: rowName }));
};

it('shows the pinned scenes first, in the order they were pinned, each card still in the list', async () => {
  render(<MapManager isOpen onClose={() => {}} />);
  await card('Crypt');
  expect(tileNames()).toEqual(['Tower', 'Crypt']);
  // The tile's name is not a heading: each scene has one card.
  expect(screen.getAllByText('Crypt', { selector: '.row *' })).toHaveLength(2);
});

it('pins from the ⋯ menu and unpins from the tile\'s pin, stored on the server', async () => {
  render(<MapManager isOpen onClose={() => {}} />);
  await menuRow('Mill', 'Pin');
  await waitFor(() => expect(tileNames()).toEqual(['Tower', 'Crypt', 'Mill']));
  expect(sent).toEqual([{ method: 'put', url: '/api/campaigns/campaign-1/maps/mill', body: { pinned: true } }]);

  fireEvent.click(within(pinned()!).getByRole('button', { name: 'More for Tower' }));
  await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin' })); });
  await waitFor(() => expect(tileNames()).toEqual(['Crypt', 'Mill']));
  expect(sent[1]).toEqual({ method: 'put', url: '/api/campaigns/campaign-1/maps/tower', body: { pinned: false } });

  await menuRow('Crypt', 'Unpin');
  await menuRow('Mill', 'Unpin');
  await waitFor(() => expect(pinned()).toBeNull());
  expect(screen.queryByRole('button', { name: /^No folder, / })).toBeNull();
});

it('Show makes a pinned scene active, asking about the table\'s tokens in one dialog', async () => {
  render(<MapManager isOpen onClose={() => {}} />);
  await card('Crypt');
  await act(async () => { fireEvent.click(within(pinned()!).getByRole('button', { name: 'Show to players: Crypt' })); });
  expect(await screen.findByRole('dialog', { name: 'Show to players' })).toHaveTextContent('Select which to transfer to Crypt');
  // Asked once, though the scene has a tile and a row.
  expect(screen.getAllByRole('dialog', { name: 'Show to players' })).toHaveLength(1);
});

it('keeps one token question when the pinned scene becomes active while it is open', async () => {
  const { rerender } = render(<MapManager isOpen onClose={() => {}} />);
  await card('Crypt');
  await act(async () => { fireEvent.click(within(pinned()!).getByRole('button', { name: 'Show to players: Crypt' })); });
  const dialog = await screen.findByRole('dialog', { name: 'Show to players' });
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /Hero/ }));
  // Crypt goes from Pinned to Live under the open question.
  tableOn = rows[1].id;
  rerender(<MapManager isOpen onClose={() => {}} />);
  expect(screen.getAllByRole('dialog', { name: 'Show to players' })).toHaveLength(1);
  expect(screen.getByRole('checkbox', { name: /Hero/ })).toBeChecked();
});

it('keeps the live scene under Live, not among the pins', async () => {
  rows[0].pinnedAt = '2026-12-05T09:00:00.000Z';
  render(<MapManager isOpen onClose={() => {}} />);
  await card('Crypt');
  expect(within(screen.getByRole('region', { name: /^Live/ })).getByText('Village')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Show Village' })).toBeNull();
});

it('offers no seventh pin', async () => {
  rows = [...rows, row('a', 'A', '2026-12-05T01:00:00.000Z'), row('b', 'B', '2026-12-05T02:00:00.000Z'), row('c', 'C', '2026-12-05T03:00:00.000Z'), row('d', 'D', '2026-12-05T04:00:00.000Z')];
  render(<MapManager isOpen onClose={() => {}} />);
  fireEvent.click(within(await card('Mill')).getByRole('button', { name: 'More for Mill' }));
  expect(screen.getByRole('menuitem', { name: 'Pin (6 pinned already)' })).toBeDisabled();
});

it('shows a pin made on another DM page as it is told', async () => {
  render(<MapManager isOpen onClose={() => {}} />);
  await card('Mill');
  act(() => h.listeners.get('map:pinned')?.({ mapId: 'mill', pinnedAt: '2026-12-05T13:00:00.000Z' }));
  expect(tileNames()).toEqual(['Tower', 'Crypt', 'Mill']);
  act(() => h.listeners.get('map:pinned')?.({ mapId: 'tower', pinnedAt: null }));
  expect(tileNames()).toEqual(['Crypt', 'Mill']);
});

it('keeps the pins to the Scenes tab, and out of a search', async () => {
  render(<MapManager isOpen onClose={() => {}} />);
  await card('Crypt');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search scenes' }), { target: { value: 'cr' } });
  expect(pinned()).toBeNull();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search scenes' }), { target: { value: '' } });
  fireEvent.click(screen.getByRole('tab', { name: /^Templates/ }));
  expect(pinned()).toBeNull();
  // A template's ⋯ has no Pin.
  fireEvent.click(within(await card('Ambush')).getByRole('button', { name: 'More for Ambush' }));
  expect(screen.queryByRole('menuitem', { name: /^Pin/ })).toBeNull();
});

// The view: the folders, or one list of every scene by name (kept per device).
it('names the scenes in no folder No folder, and only where some scene is in none', async () => {
  rows = [row('village', 'Village'), row('hall', 'Hall'), { ...row('cave', 'Cave'), folder: 'Act 2' }, { ...row('inn', 'Inn'), folder: 'Act 1' }];
  const { unmount } = render(<MapManager isOpen onClose={() => {}} />);
  await card('Village');
  expect(screen.getByRole('button', { name: /^No folder, / })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Act 1, / })).toBeInTheDocument();
  unmount();

  rows = [{ ...row('cave', 'Cave'), folder: 'Act 2' }, { ...row('inn', 'Inn'), folder: 'Act 1' }];
  render(<MapManager isOpen onClose={() => {}} />);
  await card('Inn');
  expect(screen.queryByRole('button', { name: /^No folder, / })).toBeNull();
});

it('shows every scene once by name in All scenes, without folders or moving, and keeps the choice on this device', async () => {
  optionalStorage.removeItem(SCENE_VIEW_KEY);
  rows = [row('village', 'Village'), { ...row('map10', 'Map 10'), folder: 'Act 2' }, { ...row('map2', 'Map 2'), folder: 'Act 1' }, { ...row('crypt', 'Crypt', '2026-12-05T11:00:00.000Z'), folder: 'Act 1' }];
  const { unmount } = render(<MapManager isOpen onClose={() => {}} />);
  await card('Village');
  const toggle = screen.getByRole('button', { name: 'All scenes in one list' });
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(toggle).toHaveAttribute('title');

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(optionalStorage.getItem(SCENE_VIEW_KEY)).toBe('all');
  expect(screen.queryByRole('button', { name: /^Act 1, / })).toBeNull();
  expect(screen.queryByRole('button', { name: /^No folder, / })).toBeNull();
  expect(screen.getByRole('region', { name: /^All scenes/ })).toBeInTheDocument();
  for (const name of ['Crypt', 'Map 2', 'Map 10', 'Village']) expect(screen.getAllByText(name, { selector: '.row *' })).toHaveLength(1);
  const order = ['Crypt', 'Map 2', 'Map 10', 'Village'].map((name) => screen.getByText(name, { selector: '.row *' }));
  for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The active scene keeps its badge.
  // The live scene has no group of its own in the one list: its row offers no Show to players.
  expect(within(await card('Village')).queryByRole('button', { name: 'Open to prepare' })).toBeNull();

  fireEvent.click(within(await card('Map 2')).getByRole('button', { name: 'More for Map 2' }));
  expect(screen.queryByRole('menuitem', { name: /Move/ })).toBeNull();
  expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  unmount();

  // The next visit opens on the list.
  render(<MapManager isOpen onClose={() => {}} />);
  await card('Village');
  expect(screen.getByRole('button', { name: 'All scenes in one list' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'All scenes in one list' }));
  expect(optionalStorage.getItem(SCENE_VIEW_KEY)).toBe('folders');
  expect(screen.getByRole('button', { name: /^Act 1, / })).toBeInTheDocument();
});

it('still searches in All scenes', async () => {
  optionalStorage.setItem(SCENE_VIEW_KEY, 'all');
  rows = [row('village', 'Village'), { ...row('cave', 'Cave'), folder: 'Act 2' }];
  render(<MapManager isOpen onClose={() => {}} />);
  await card('Village');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search scenes' }), { target: { value: 'cav' } });
  await waitFor(() => expect(screen.queryByText('Village', { selector: '.row *' })).toBeNull());
  expect(screen.getByText('Cave', { selector: '.row *' })).toBeInTheDocument();
  optionalStorage.removeItem(SCENE_VIEW_KEY);
});

// Moving the players to a scene was "Set active" in a menu, and "Show" on pinned scenes alone.
it('has Show to players on every scene but the one the players are on, and under the same name in its menu', async () => {
  render(<MapManager isOpen onClose={() => {}} />);
  await card('Mill');
  const shows = screen.getAllByRole('button', { name: /^Show to players: / }).map((b) => b.getAttribute('aria-label'));
  expect(new Set(shows)).toEqual(new Set(['Show to players: Tower', 'Show to players: Crypt', 'Show to players: Mill']));

  fireEvent.click(within(await card('Mill')).getByRole('button', { name: 'More for Mill' }));
  expect(screen.getByRole('menuitem', { name: 'Show to players' })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: 'Set active' })).toBeNull();
});

it('shows the scenes it had when it opens again, then what changed meanwhile', async () => {
  rows = [row('village', 'Village'), row('mill', 'Mill'), row('crypt', 'Crypt')];
  const { rerender } = render(<MapManager isOpen onClose={() => {}} />);
  await screen.findByText('Mill');
  rerender(<MapManager isOpen={false} onClose={() => {}} />);
  rows = [row('village', 'Village'), row('mill', 'Old mill')];
  rerender(<MapManager isOpen onClose={() => {}} />);
  expect(screen.queryByText('Loading scenes.')).toBeNull();
  expect(screen.getByText('Mill')).toBeInTheDocument();
  await screen.findByText('Old mill');
  expect(screen.queryByText('Crypt')).toBeNull();
  expect(screen.queryByText('Mill')).toBeNull();
});
