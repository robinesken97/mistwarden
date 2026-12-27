// Added for Mistwarden on 2026-12-05.
/**
 * The Scenes panel's folders and search: scenes grouped under their folders
 * in the order the server sends, a folder folding, Move up and Move down
 * for a scene and a folder, Move to folder…, and the search finding scenes
 * and templates in every folder, each with its folder.
 */

import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AxiosAdapter, AxiosInstance, AxiosResponse } from 'axios';
import MapManager from '../MapManager';
import { api } from '@/services/api';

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
const table = vi.hoisted(() => ({ live: null as string | null }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'campaign-1', name: 'The Hollow Crown', currentMapId: table.live },
    currentMap: null,
    viewedMap: null,
    isPreparing: false,
    updateMap: () => {},
    openToPrepare: () => Promise.resolve(true),
    backToTable: () => Promise.resolve(),
    mayChangeViewedMap: () => Promise.resolve(true),
    upsertCampaignMap: () => {},
    removeCampaignMap: () => {},
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/components/assets/AssetPicker', () => ({ default: () => null }));

const client = (api as unknown as { client: AxiosInstance }).client;
const map = (id: string, name: string, folder: string | null, isTemplate = false) =>
  ({ id, campaignId: 'campaign-1', name, imageUrl: '', width: 10, height: 10, gridSize: 50, tokens: [], folder, sortIndex: null, isTemplate });
// In the order the server sends them: the top level, then folder by folder.
const listed = [
  map('loose', 'Tavern', null),
  map('r2', 'Room 2', 'Act I/Arc C'),
  map('r10', 'Room 10', 'Act I/Arc C'),
  map('gate', 'Gatehouse', 'Act II'),
  map('tpl', 'Crypt template', 'Act II', true),
];
const folders = ['Act I', 'Act I/Arc C', 'Act II'];
const sent: { method?: string; url?: string; body: unknown }[] = [];
const network: AxiosAdapter = (config) => {
  const answer = (data: unknown) => Promise.resolve({ data, status: 200, statusText: '', headers: {}, config } as AxiosResponse);
  if (config.method !== 'get') sent.push({ method: config.method, url: config.url, body: JSON.parse(String(config.data ?? '{}')) });
  if (config.method === 'get' && config.url === '/api/campaigns/campaign-1/maps') return answer({ maps: listed, folders });
  if (config.url === '/api/campaigns/campaign-1/maps/folders') return answer({ folders: (JSON.parse(String(config.data)) as { folders: string[] }).folders });
  return answer({ map: listed[0] });
};

let browserAdapter: typeof client.defaults.adapter;
beforeEach(() => {
  table.live = null;
  sent.length = 0;
  window.localStorage.clear();
  browserAdapter = client.defaults.adapter;
  client.defaults.adapter = network;
});
afterEach(() => {
  client.defaults.adapter = browserAdapter;
});

const headings = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

it('groups the scenes under their folders, in the order sent, and folds a folder', async () => {
  render(<MapManager isOpen onClose={() => {}} />);
  await screen.findByText('Room 2');
  // Each folder under its path, in the order sent, then what stands in no folder; the live scene heads the list.
  expect(headings()).toEqual(['Act I2', 'Act I / Arc C2', 'Act II1', 'No folder1']);
  expect(screen.getByRole('button', { name: 'Act I / Arc C, 2 scenes' })).toHaveAttribute('aria-expanded', 'true');
  // Folding Act I hides Arc C and its scenes.
  fireEvent.click(screen.getByRole('button', { name: 'Act I, 2 scenes' }));
  expect(screen.queryByText('Room 2')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Act I \/ Arc C/ })).toBeNull();
  expect(screen.getByText('Gatehouse')).toBeInTheDocument();
});

it('moves a scene down in its folder and a folder up among its siblings', async () => {
  render(<MapManager isOpen onClose={() => {}} />);
  await screen.findByText('Room 2');
  fireEvent.click(screen.getByRole('button', { name: 'More for Room 2' }));
  const menu = screen.getByRole('menu', { name: 'More for Room 2' });
  expect(within(menu).getByRole('menuitem', { name: 'Move up (already first)' })).toBeDisabled();
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Move down' }));
  await waitFor(() => expect(sent).toContainEqual({ method: 'put', url: '/api/campaigns/campaign-1/maps/r2', body: { position: 1 } }));

  // A folder head has no "...": its menu opens by right click, a long press or the menu key.
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Act II, / }));
  fireEvent.click(within(screen.getByRole('menu', { name: 'More for folder Act II' })).getByRole('menuitem', { name: 'Move up' }));
  await waitFor(() => expect(sent).toContainEqual({ method: 'put', url: '/api/campaigns/campaign-1/maps/folders', body: { folders: ['Act II', 'Act I/Arc C', 'Act I'] } }));
});

it('moves a scene to a folder typed in Move to folder…', async () => {
  render(<MapManager isOpen onClose={() => {}} />);
  await screen.findByText('Tavern');
  fireEvent.click(screen.getByRole('button', { name: 'More for Tavern' }));
  fireEvent.click(within(screen.getByRole('menu', { name: 'More for Tavern' })).getByRole('menuitem', { name: 'Move to folder' }));
  const dialog = await screen.findByRole('dialog', { name: 'Move to folder' });
  expect(within(dialog).getByRole('button', { name: 'No folder' })).toHaveAttribute('aria-pressed', 'false');
  fireEvent.change(within(dialog).getByLabelText('Folder'), { target: { value: ' Act III / Inns ' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
  await waitFor(() => expect(sent).toContainEqual({ method: 'put', url: '/api/campaigns/campaign-1/maps/loose', body: { folder: 'Act III/Inns' } }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Move to folder' })).toBeNull());
});

it('searches the tab shown, scenes or templates, in every folder by name, showing each hit\'s folder', async () => {
  render(<MapManager isOpen onClose={() => {}} />);
  await screen.findByText('Room 2');
  fireEvent.click(screen.getByRole('button', { name: 'Act I, 2 scenes' }));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search scenes' }), { target: { value: 'room 1' } });
  const results = screen.getByRole('region', { name: /^Results/ });
  expect(within(results).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Results1']);
  expect(within(results).getByText('Act I/Arc C')).toBeInTheDocument();
  // A template is not a scene: the Scenes tab does not find it.
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search scenes' }), { target: { value: 'crypt' } });
  expect(screen.queryByText('Crypt template')).toBeNull();
  // The Templates tab does, and keeps the words typed.
  fireEvent.click(screen.getByRole('tab', { name: /^Templates/ }));
  expect(screen.getByRole('searchbox', { name: 'Search templates' })).toHaveValue('crypt');
  expect(within(screen.getByRole('region', { name: /^Results/ })).getByText('Crypt template')).toBeInTheDocument();
  expect(screen.getByText('Act II')).toBeInTheDocument();
});

const openTemplates = () => fireEvent.click(screen.getByRole('tab', { name: /^Templates/ }));
const more = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: `More for ${name}` }));
  return within(screen.getByRole('menu', { name: `More for ${name}` }));
};

it('shows a template whose folder no scene uses, under that folder and its parent', async () => {
  listed.push(map('trap', 'Pit template', 'Traps/Deep', true));
  render(<MapManager isOpen onClose={() => {}} />);
  await screen.findByText('Room 2');
  openTemplates();
  expect(screen.getByText('Pit template')).toBeInTheDocument();
  expect(headings()).toEqual(['Act II1', 'Traps1', 'Traps / Deep1']);
  // It has no place in the scenes' folder order.
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Traps, / }));
  expect(screen.getByRole('menuitem', { name: 'Move down (already last)' })).toBeDisabled();
  listed.pop();
});

it('names the live scene in the flat list, and counts a folder by the rows it opens onto', async () => {
  table.live = 'r2';
  render(<MapManager isOpen onClose={() => {}} />);
  await screen.findByText('Room 10');
  expect(screen.getByRole('button', { name: 'Act I / Arc C, 1 scene' })).toBeInTheDocument();
  expect(screen.queryByText('Live', { selector: '.row-line-tag' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'All scenes in one list' }));
  expect(screen.getByText('Live', { selector: '.row-line-tag' })).toBeInTheDocument();
});

it('moves a scene past its drawn neighbour, not past the live scene that stands apart', async () => {
  table.live = 'r2';
  listed.splice(3, 0, map('r12', 'Room 12', 'Act I/Arc C'));
  render(<MapManager isOpen onClose={() => {}} />);
  await screen.findByText('Room 12');
  expect(more('Room 10').getByRole('menuitem', { name: 'Move up (already first)' })).toBeDisabled();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Move down' }));
  // Room 12 stands third in the whole folder.
  await waitFor(() => expect(sent).toContainEqual({ method: 'put', url: '/api/campaigns/campaign-1/maps/r10', body: { position: 2 } }));
  listed.splice(3, 1);
});

it('keeps New scene on the Templates tab and folds its folders apart from the scenes\'', async () => {
  render(<MapManager isOpen onClose={() => {}} />);
  await screen.findByText('Gatehouse');
  fireEvent.click(screen.getByRole('button', { name: 'Act II, 1 scene' }));
  openTemplates();
  expect(screen.getByRole('button', { name: 'New scene' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Act II, 1 template' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Crypt template')).toBeInTheDocument();
});
