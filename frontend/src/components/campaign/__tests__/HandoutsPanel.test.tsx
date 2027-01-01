/** The Handouts panel on screen: what each role gets, and the folder head's menu. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import HandoutsPanel from '../HandoutsPanel';
import { useGameStore } from '@/stores/gameStore';

let role: 'GM' | 'PLAYER' | 'SPECTATOR' = 'GM';
const CAMPAIGN = {
  id: 'c1',
  memberships: [
    { userId: 'gm', role: 'GM', user: { displayName: 'Arlo' } },
    { userId: 'p1', role: 'PLAYER', user: { displayName: 'Jonas' } },
  ],
};
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: CAMPAIGN, userRole: role }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: role === 'GM' ? 'gm' : 'p1' } }) }));
const socket = { onGalleryChanged: () => undefined, onDocumentsChanged: () => undefined, off: () => undefined };
let joinedEpoch = 1;
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, joinedEpoch }) }));
vi.mock('@/services/api', () => {
  const client = Object.fromEntries(['listGallery', 'listCampaignDocuments', 'listNotes', 'getNote', 'updateGalleryPicture', 'getCampaignCharacterOverview'].map((name) => [name, vi.fn()]));
  return { api: client, default: client };
});

/** The names of the rows drawn, by their "..." button. */
const rowDraws: string[] = [];
vi.mock('../panelList', async (importOriginal) => {
  const real = await importOriginal<typeof import('../panelList')>();
  return { ...real, RowMore: (props: Parameters<typeof real.RowMore>[0]) => { rowDraws.push(props.name); return real.RowMore(props); } };
});

import api from '@/services/api';

const m = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

// Folder names that no player or spectator may read, sent to them anyway.
const SECRET = ['Secret Cult', 'Hidden Vault', 'Ambush'];
const PICTURE = { id: 'g1', assetId: 'a1', name: 'Crypt', folder: 'Secret Cult', shownToAll: true, shownTo: [], url: '/u', thumbnailUrl: '/t', updatedAt: '2026-12-03T00:00:00Z' };
const DOC = { id: 'd1', name: 'Letter', folder: 'Lore/Hidden Vault', hidden: false, shared: true, linkedAt: '2026-12-02T00:00:00Z' };
const LORE = { id: 'l1', title: 'Tale', kind: 'lore', folder: 'Ambush', shared: true, fromGm: true, updatedAt: '2026-11-30T00:00:00Z' };

beforeEach(() => {
  role = 'GM';
  joinedEpoch = 1;
  useGameStore.setState({ sessionTab: 'log', sessionShown: true });
  window.localStorage.clear();
  for (const fn of Object.values(api)) m(fn).mockReset().mockResolvedValue({});
  m(api.listGallery).mockResolvedValue({ pictures: [PICTURE], folders: ['Secret Cult'] });
  m(api.listCampaignDocuments).mockResolvedValue({ documents: [DOC] });
  m(api.listNotes).mockResolvedValue({ notes: [LORE], folders: ['Ambush'] });
  m(api.getNote).mockResolvedValue({ note: { ...LORE, content: 'Once upon a time.' } });
  m(api.getCampaignCharacterOverview).mockResolvedValue({ characters: [] });
});
afterEach(() => { vi.useRealTimers(); });

async function shown() {
  render(<QueryClientProvider client={new QueryClient()}><HandoutsPanel /></QueryClientProvider>);
  await screen.findByRole('button', { name: 'Open Crypt' });
}
const readable = () => SECRET.filter((name) => document.body.innerHTML.includes(name));

describe.each(['PLAYER', 'SPECTATOR'] as const)('a %s', (who) => {
  it('reads no folder name anywhere and gets no DM control', async () => {
    role = who;
    await shown();
    expect(readable()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^More for/ })).toBeNull();
    expect(screen.queryByLabelText(/^Who sees/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'One list without folders' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search handouts' }), { target: { value: 't' } });
    expect(readable()).toEqual([]);
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Open Crypt' }));
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open Tale' }));
    await screen.findByText('Once upon a time.');
    expect(readable()).toEqual([]);
  });
});

describe('the DM', () => {
  const head = () => screen.getByRole('button', { name: /^Secret Cult/ });
  const menuOpen = () => screen.queryByRole('menuitem', { name: 'Add pictures here' });

  it('names a folder head with its count apart from the name', async () => {
    await shown();
    expect(screen.getByRole('button', { name: 'Secret Cult, 1 item' })).toBeTruthy();
  });

  it('opens a folder menu by the "..." on its head, for a finger that knows no right click, and a second press closes it', async () => {
    await shown();
    const more = screen.getByRole('button', { name: 'More for Secret Cult' });
    fireEvent.click(more);
    expect(menuOpen()).toBeTruthy();
    expect(head().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(more);
    expect(menuOpen()).toBeNull();
  });

  it('opens a folder menu by the "..." on its head, without folding it', async () => {
    await shown();
    fireEvent.click(screen.getByRole('button', { name: 'More for Secret Cult' }));
    expect(menuOpen()).toBeTruthy();
    expect(head().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'More for Crypt' })).toBeTruthy();
  });

  it('has lore under a filter of its own, apart from the documents', async () => {
    await shown();
    const rows = () => screen.getAllByRole('button', { name: /^Open / }).map((b) => b.getAttribute('aria-label'));
    fireEvent.click(screen.getByRole('radio', { name: 'Lore' }));
    expect(rows()).toEqual(['Open Tale']);
    fireEvent.click(screen.getByRole('radio', { name: 'Documents' }));
    expect(rows()).toEqual(['Open Letter']);
  });

  it('says in the editor who reads a lore note', async () => {
    const mine = { ...LORE, fromGm: false, shared: true };
    m(api.listNotes).mockResolvedValue({ notes: [mine], folders: [] });
    m(api.getNote).mockResolvedValue({ note: { ...mine, content: 'Once.' } });
    await shown();
    fireEvent.click(screen.getByRole('button', { name: 'Open Tale' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Everyone in the campaign can read this.')).toBeTruthy();
  });

  it.each([
    ['a right click', (el: HTMLElement) => fireEvent.contextMenu(el, { button: 2 })],
    ['the context menu key', (el: HTMLElement) => fireEvent.keyDown(el, { key: 'ContextMenu' })],
    ['Shift+F10', (el: HTMLElement) => fireEvent.keyDown(el, { key: 'F10', shiftKey: true })],
  ])('opens a folder menu by %s without folding it', async (_way, press) => {
    await shown();
    press(head());
    expect(menuOpen()).toBeTruthy();
    expect(head().getAttribute('aria-expanded')).toBe('true');
  });

  it('opens a folder menu by a long press, and the lift does not fold it', async () => {
    await shown();
    vi.useFakeTimers();
    const finger = { pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 10, button: 0 };
    fireEvent.pointerDown(head(), finger);
    act(() => { vi.advanceTimersByTime(800); });
    expect(menuOpen()).toBeTruthy();
    fireEvent.pointerUp(head(), finger);
    // The click a lifting finger brings: detail 1, as a pointer's is.
    fireEvent.click(head(), { detail: 1 });
    expect(head().getAttribute('aria-expanded')).toBe('true');
  });

  it('picks players in a dialog and sends nothing before Done', async () => {
    await shown();
    fireEvent.click(screen.getByRole('combobox', { name: 'Who sees Crypt: Everyone' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Players' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Show to Jonas' }));
    expect(api.updateGalleryPicture).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(api.updateGalleryPicture).toHaveBeenCalledWith('c1', 'g1', { shownToAll: false, shownTo: [] }));
  });

  it('offers a document the Rules folder while it is empty', async () => {
    await shown();
    fireEvent.click(screen.getByRole('button', { name: 'More for Letter' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to folder' }));
    expect(await screen.findByRole('button', { name: /Rules/ })).toBeInTheDocument();
  });
});

describe('the row menu', () => {
  const row = () => screen.getByRole('button', { name: 'Open Crypt' });
  const rename = () => screen.queryByRole('menuitem', { name: 'Rename' });

  it('closes on a press on the row it came from, not on its own "..." button', async () => {
    await shown();
    fireEvent.contextMenu(row(), { button: 2 });
    expect(rename()).toBeTruthy();
    fireEvent.pointerDown(row());
    expect(rename()).toBeNull();

    const more = screen.getByRole('button', { name: 'More for Crypt' });
    fireEvent.click(more);
    fireEvent.pointerDown(more);
    expect(rename()).toBeTruthy();
    fireEvent.click(more);
    expect(rename()).toBeNull();
  });

  it('gives the focus back to the element that had it, on Escape', async () => {
    await shown();
    row().focus();
    fireEvent.keyDown(row(), { key: 'F10', shiftKey: true });
    expect(document.activeElement).not.toBe(row());
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(rename()).toBeNull();
    expect(document.activeElement).toBe(row());
  });

  it('leaves a second DM\'s lore note with "Open" alone: no select, no move, no delete', async () => {
    await shown();
    expect(screen.queryByRole('combobox', { name: /^Who sees Tale/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More for Tale' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Open']);
  });
});

it('finds a name by its words in any order', async () => {
  m(api.listGallery).mockResolvedValue({ pictures: [PICTURE, { ...PICTURE, id: 'g2', name: 'Map of the Harbour' }], folders: ['Secret Cult'] });
  await shown();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search handouts' }), { target: { value: 'harbour map' } });
  expect(screen.getByRole('button', { name: 'Open Map of the Harbour' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Open Crypt' })).toBeNull();
});

it('tells a player since when they see each entry, and nothing where that is not known', async () => {
  role = 'PLAYER';
  m(api.listGallery).mockResolvedValue({ pictures: [{ ...PICTURE, shownAt: '2026-10-14T12:00:00Z' }, { ...PICTURE, id: 'g2', name: 'Old map', shownAt: null }] });
  m(api.listCampaignDocuments).mockResolvedValue({ documents: [{ ...DOC, shownAt: '2026-10-15T12:00:00Z' }] });
  m(api.listNotes).mockResolvedValue({ notes: [{ ...LORE, shownAt: '2026-10-16T12:00:00Z' }], folders: [] });
  await shown();
  const text = (name: string) => screen.getByRole('button', { name: `Open ${name}` }).parentElement!.textContent;
  expect(text('Crypt')).toMatch(/14 Oct/);
  expect(text('Letter')).toMatch(/15 Oct/);
  expect(text('Tale')).toMatch(/16 Oct/);
  expect(text('Old map')).toBe('Old mapPicture');
  expect(screen.getByText('Earlier')).toBeInTheDocument();
});

// Nothing tells a client that a lore note was shared or renamed, or an asset deleted.
it.each(['GM', 'PLAYER'] as const)('reads the lists again each time its tab comes on screen (%s)', async (who) => {
  role = who;
  await shown();
  const read = () => m(api.listGallery).mock.calls.length;
  const put = (state: Partial<ReturnType<typeof useGameStore.getState>>) => act(async () => { useGameStore.setState(state); });
  await put({ sessionTab: 'handouts' });
  expect(read()).toBe(2);
  await put({ sessionTab: 'log' });
  expect(read()).toBe(2);
  await put({ sessionTab: 'handouts', sessionShown: false });
  expect(read()).toBe(2);
  await put({ sessionShown: true });
  expect(read()).toBe(3);
});

it('reads the lists again after a reconnect, and a player meets no renamed folder', async () => {
  role = 'PLAYER';
  const client = new QueryClient();
  const panel = () => <QueryClientProvider client={client}><HandoutsPanel /></QueryClientProvider>;
  const view = render(panel());
  await screen.findByRole('button', { name: 'Open Crypt' });
  m(api.listGallery).mockResolvedValue({ pictures: [{ ...PICTURE, name: 'Cellar', folder: 'Renamed Cult' }], folders: ['Renamed Cult'] });
  m(api.listNotes).mockResolvedValue({ notes: [{ ...LORE, folder: 'Renamed Ambush' }], folders: ['Renamed Ambush'] });
  joinedEpoch = 2;
  view.rerender(panel());
  await screen.findByRole('button', { name: 'Open Cellar' });
  expect(document.body.innerHTML).not.toMatch(/Renamed|Secret Cult|Ambush/);
});

// The server dates a shared note for a player by the day it was shown, and an edit leaves that date.
it('reads the open lore note again after a reconnect, though the date in its row stays', async () => {
  role = 'PLAYER';
  const row = { ...LORE, updatedAt: '2026-10-16T12:00:00Z', shownAt: '2026-10-16T12:00:00Z' };
  m(api.listNotes).mockResolvedValue({ notes: [row], folders: ['Ambush'] });
  const client = new QueryClient();
  const panel = () => <QueryClientProvider client={client}><HandoutsPanel /></QueryClientProvider>;
  const view = render(panel());
  fireEvent.click(await screen.findByRole('button', { name: 'Open Tale' }));
  await screen.findByText('Once upon a time.');
  m(api.getNote).mockResolvedValue({ note: { ...row, content: 'The DM rewrote it.' } });
  joinedEpoch = 2;
  view.rerender(panel());
  expect(await screen.findByText('The DM rewrote it.')).toBeInTheDocument();
});

it('draws no row again for another visit that reads the same, and only the one that changed otherwise', async () => {
  await shown();
  await screen.findByRole('button', { name: 'Open Letter' });
  rowDraws.length = 0;
  const visit = async () => {
    await act(async () => { useGameStore.setState({ sessionTab: 'log' }); });
    await act(async () => { useGameStore.setState({ sessionTab: 'handouts' }); });
  };
  const reads = m(api.listGallery).mock.calls.length;
  m(api.listGallery).mockResolvedValue({ pictures: [{ ...PICTURE }], folders: ['Secret Cult'] });
  await visit();
  await waitFor(() => expect(m(api.listGallery).mock.calls.length).toBe(reads + 1));
  expect(rowDraws).toEqual([]);
  m(api.listGallery).mockResolvedValue({ pictures: [{ ...PICTURE, name: 'Crypt by night' }], folders: ['Secret Cult'] });
  await visit();
  await screen.findByRole('button', { name: 'Open Crypt by night' });
  expect(rowDraws).toEqual(['Crypt by night']);
});
