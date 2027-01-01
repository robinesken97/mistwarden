/**
 * Which tracks the atmosphere panel offers for a playlist.
 *
 * The asset list a GM can see is wider than the set they may actually play:
 * it also holds audio scoped to other campaigns they belong to, which the
 * server refuses because a track belongs to the table it was uploaded for.
 * Offering one of those produced a button that silently did nothing, since a
 * refused set only reaches the console.
 *
 * Mistwarden: the tracks are picked in the New playlist dialog, which is
 * where this list lives now.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import AtmospherePanel from '../AtmospherePanel';
import type { Asset } from '@/types';
import { AssetType, AssetScope } from '@/types';

const campaign = { id: 'c1', name: 'The Table' };

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign,
    userRole: 'GM',
    currentVibe: null,
  }),
}));

// The server's config: YouTube off, so the Music section is the playlists alone (Mistwarden).
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
const emitAtmosphereControl = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emit: vi.fn(), emitAtmosphereControl }, isConnected: true }),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'dm', platformRole: 'USER' } }),
}));

vi.mock('@/services/api', () => {
  const client = { listAssets: vi.fn(), listPlaylists: vi.fn(), listOwnPlaylists: vi.fn(), listMoods: vi.fn() };
  return { default: client, api: client };
});

import api from '@/services/api';
const listAssets = api.listAssets as ReturnType<typeof vi.fn>;
const listPlaylists = api.listPlaylists as ReturnType<typeof vi.fn>;

/** The panel, with the New playlist dialog open. */
async function openPicker() {
  render(<AtmospherePanel isOpen onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /New playlist from your audio/ }));
  return screen.findByRole('dialog', { name: 'New playlist' });
}

function track(id: string, name: string, scope: AssetScope, extra: Partial<Asset> = {}): Asset {
  return {
    id,
    name,
    type: AssetType.AUDIO,
    scope,
    uploadedById: 'dm',
    campaignId: null,
    originalName: `${name}.mp3`,
    mimeType: 'audio/mpeg',
    fileSize: 1024,
    filename: '',
    description: null,
    tags: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  } as unknown as Asset;
}

beforeEach(() => {
  vi.clearAllMocks();
  listAssets.mockResolvedValue({ assets: [], pagination: { page: 1, limit: 25, total: 0 } });
  listPlaylists.mockResolvedValue({ playlists: [] });
  (api.listOwnPlaylists as ReturnType<typeof vi.fn>).mockResolvedValue({ playlists: [] });
  (api.listMoods as ReturnType<typeof vi.fn>).mockResolvedValue({ moods: [] });
});

describe('the audio a playlist can be made from', () => {
  it('offers the DM\'s own track, a global one, and this campaign\'s own', async () => {
    listAssets.mockResolvedValue({
      assets: [
        track('a1', 'My Rain', AssetScope.USER),
        track('a2', 'Shared Tavern', AssetScope.GLOBAL, { uploadedById: 'someone' }),
        track('a3', 'This Table', AssetScope.CAMPAIGN, { campaignId: 'c1' }),
      ],
      pagination: { page: 1, limit: 25, total: 3 },
    });
    await openPicker();

    expect(await screen.findByText('My Rain')).toBeInTheDocument();
    expect(screen.getByText('Shared Tavern')).toBeInTheDocument();
    expect(screen.getByText('This Table')).toBeInTheDocument();
  });

  // The panel fetched one page, the newest 50 tracks of every campaign the GM
  // is in, then kept this campaign's, so a track past them was not offered.
  it('offers a track from a later page of the library', async () => {
    const others = Array.from({ length: 50 }, (_, i) => track(`o${i}`, `Other ${i}`, AssetScope.CAMPAIGN, { campaignId: 'c2' }));
    listAssets.mockImplementation(async (params: { page?: number }) => (params.page === 2
      ? { assets: [track('a3', 'This Table', AssetScope.CAMPAIGN, { campaignId: 'c1' })], pagination: { page: 2, limit: 100, total: 51, totalPages: 2 } }
      : { assets: others, pagination: { page: 1, limit: 100, total: 51, totalPages: 2 } }));
    await openPicker();

    expect(await screen.findByText('This Table')).toBeInTheDocument();
  });

  it('does not offer a track scoped to another campaign, which the server refuses', async () => {
    listAssets.mockResolvedValue({
      assets: [
        track('a1', 'My Rain', AssetScope.USER),
        track('a4', 'Another Table', AssetScope.CAMPAIGN, { campaignId: 'c2' }),
      ],
      pagination: { page: 1, limit: 25, total: 2 },
    });
    await openPicker();

    expect(await screen.findByText('My Rain')).toBeInTheDocument();
    expect(screen.queryByText('Another Table')).toBeNull();
  });

  it('does not offer somebody else\'s personal track', async () => {
    listAssets.mockResolvedValue({
      assets: [track('a5', 'Their Recording', AssetScope.USER, { uploadedById: 'someone-else' })],
      pagination: { page: 1, limit: 25, total: 1 },
    });
    await openPicker();

    await waitFor(() => expect(listAssets).toHaveBeenCalled());
    expect(screen.queryByText('Their Recording')).toBeNull();
  });
});

describe('the Music panel as a dialog', () => {
  it('is announced by name, and Escape and its Close button close it', async () => {
    const onClose = vi.fn();
    render(<AtmospherePanel isOpen onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Music' });
    await waitFor(() => expect(listPlaylists).toHaveBeenCalled());
    // Music alone: the moods and the weather are in the top bar's card (TimeOfDayMenu).
    expect(within(dialog).queryByRole('heading', { name: /Moods|Weather/ })).toBeNull();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('the playlists', () => {
  it('makes a playlist from the tracks picked, in the order set', async () => {
    // A file whose length cannot be read, as on an iPad: saved without one.
    vi.stubGlobal('Audio', class {
      preload = '';
      private onError: (() => void) | null = null;
      addEventListener(type: string, cb: () => void) { if (type === 'error') this.onError = cb; }
      removeAttribute() {}
      load() {}
      set src(_v: string) { queueMicrotask(() => this.onError?.()); }
    });
    const createPlaylist = vi.fn().mockResolvedValue({ playlist: { id: 'p1' } });
    (api as unknown as Record<string, unknown>).createPlaylist = createPlaylist;
    listAssets.mockResolvedValue({
      assets: [track('a1', 'Rain', AssetScope.USER), track('a2', 'Wind', AssetScope.USER)],
      pagination: { page: 1, limit: 25, total: 2 },
    });
    const dialog = await openPicker();

    fireEvent.change(within(dialog).getByRole('textbox', { name: /Name/ }), { target: { value: '  Crypt ' } });
    fireEvent.click(await within(dialog).findByText('Rain'));
    fireEvent.click(within(dialog).getByText('Wind'));
    fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Move Wind' }), { key: 'ArrowUp' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(createPlaylist).toHaveBeenCalledWith('c1', {
      name: 'Crypt',
      tracks: [{ assetId: 'a2', durationSeconds: null }, { assetId: 'a1', durationSeconds: null }],
    }));
    vi.unstubAllGlobals();
  });
});

// Mistwarden: the GM's own playlists, kept in the Dashboard, play here too.
describe('the DM\'s own playlists', () => {
  const list = (id: string, name: string) => ({ id, name, shuffle: false, tracks: [{ id: `${id}-t`, assetId: 'a1', name: 'Rain', durationSeconds: 120 }] });

  it('are listed apart from the campaign\'s, as theirs in every campaign, and play for the table', async () => {
    listPlaylists.mockResolvedValue({ playlists: [list('c-pl', 'Crypt')] });
    (api.listOwnPlaylists as ReturnType<typeof vi.fn>).mockResolvedValue({ playlists: [list('own-pl', 'Night road')] });
    render(<AtmospherePanel isOpen onClose={vi.fn()} />);

    const yours = await screen.findByRole('region', { name: 'Yours, in every campaign' });
    expect(yours).toHaveTextContent('Night road');
    expect(yours).not.toHaveTextContent('Crypt');
    expect(screen.getByRole('button', { name: 'Play Crypt' })).toBeInTheDocument();

    fireEvent.click(within(yours).getByRole('button', { name: 'Play Night road' }));
    expect(emitAtmosphereControl).toHaveBeenCalledWith({ action: 'play', playlistId: 'own-pl' });
  });

  it('leave no group behind when the DM has none', async () => {
    render(<AtmospherePanel isOpen onClose={vi.fn()} />);
    await waitFor(() => expect(api.listOwnPlaylists).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'Yours, in every campaign' })).toBeNull();
  });
});
