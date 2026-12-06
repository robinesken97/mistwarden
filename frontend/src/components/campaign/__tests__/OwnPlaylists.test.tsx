// Added for Mistwarden on 2026-12-05.
/**
 * The Dashboard's own playlists: the same editor as a campaign's, offering
 * the user's own audio and the server's, never a campaign's (it would play
 * in no other campaign) nor someone else's; saved through /api/playlists.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { OwnPlaylists } from '../AtmosphereMusic';
import type { Asset } from '@/types';
import { AssetType, AssetScope } from '@/types';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/services/api', () => {
  const client = { listAssets: vi.fn(), listOwnPlaylists: vi.fn(), createOwnPlaylist: vi.fn(), deleteOwnPlaylist: vi.fn() };
  return { default: client, api: client };
});

import api from '@/services/api';
const mocked = api as unknown as Record<'listAssets' | 'listOwnPlaylists' | 'createOwnPlaylist' | 'deleteOwnPlaylist', ReturnType<typeof vi.fn>>;

const audio = (id: string, name: string, scope: AssetScope, extra: Partial<Asset> = {}): Asset => ({
  id, name, type: AssetType.AUDIO, scope, uploadedById: 'me', campaignId: null, filename: `${id}.mp3`, originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg', fileSize: 1, filePath: `/x/${id}.mp3`, url: `/x/${id}.mp3`, tags: [], createdAt: '', updatedAt: '', ...extra,
} as Asset);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('Audio', class {
    preload = '';
    private onError: (() => void) | null = null;
    addEventListener(type: string, cb: () => void) { if (type === 'error') this.onError = cb; }
    removeAttribute() {}
    load() {}
    set src(_v: string) { queueMicrotask(() => this.onError?.()); }
  });
  mocked.listOwnPlaylists.mockResolvedValue({ playlists: [{ id: 'p1', name: 'Night road', shuffle: false, tracks: [] }] });
  mocked.createOwnPlaylist.mockResolvedValue({ playlist: { id: 'p2' } });
  mocked.listAssets.mockResolvedValue({
    assets: [
      audio('a1', 'My Rain', AssetScope.USER),
      audio('a2', 'Server Wind', AssetScope.GLOBAL, { uploadedById: null }),
      audio('a3', 'One Table', AssetScope.CAMPAIGN, { campaignId: 'c1' }),
      audio('a4', 'Their Lute', AssetScope.USER, { uploadedById: 'someone' }),
    ],
    pagination: { page: 1, limit: 100, total: 4 },
  });
});

describe('the Dashboard\'s own playlists', () => {
  it('lists them, and makes one from the user\'s own audio and the server\'s only', async () => {
    render(<OwnPlaylists userId="me" />);
    expect(await screen.findByText('Night road')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Play / })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /New playlist from your audio/ }));
    const dialog = await screen.findByRole('dialog', { name: 'New playlist' });
    await within(dialog).findByText('My Rain');
    expect(within(dialog).getByText('Server Wind')).toBeInTheDocument();
    expect(within(dialog).queryByText('One Table')).toBeNull();
    expect(within(dialog).queryByText('Their Lute')).toBeNull();

    fireEvent.change(within(dialog).getByRole('textbox', { name: /Name/ }), { target: { value: 'Rain road' } });
    fireEvent.click(within(dialog).getByText('Server Wind'));
    fireEvent.click(within(dialog).getByText('My Rain'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(mocked.createOwnPlaylist).toHaveBeenCalledWith({
      name: 'Rain road', tracks: [{ assetId: 'a2', durationSeconds: null }, { assetId: 'a1', durationSeconds: null }],
    }));
    await waitFor(() => expect(mocked.listOwnPlaylists).toHaveBeenCalledTimes(2));
  });
});
