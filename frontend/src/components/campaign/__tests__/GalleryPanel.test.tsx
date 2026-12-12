// Added for Mistwarden on 2026-11-27.
/**
 * The GM shows a gallery picture to everyone or to chosen players, and a
 * player's pill with Everyone on takes that player out of everyone.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GalleryPanel from '../GalleryPanel';
import type { GalleryPicture } from '@/types';

let role: 'GM' | 'PLAYER' = 'GM';
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: {
      id: 'c1',
      memberships: [
        { userId: 'gm', role: 'GM', user: { id: 'gm', displayName: 'Robin' } },
        { userId: 'p1', role: 'PLAYER', user: { id: 'p1', displayName: 'Ada' } },
        { userId: 'p2', role: 'PLAYER', user: { id: 'p2', displayName: 'Bo' } },
      ],
    },
    userRole: role,
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/services/api', () => ({
  default: {
    listGallery: vi.fn(),
    updateGalleryPicture: vi.fn(),
    addGalleryPicture: vi.fn(),
    removeGalleryPicture: vi.fn(),
    uploadAsset: vi.fn(),
  },
}));

import api from '@/services/api';

const picture = (over: Partial<GalleryPicture> = {}): GalleryPicture => ({
  id: 'g1', assetId: 'a1', name: 'The crypt', folder: 'Act 1', shownToAll: false, shownTo: [],
  url: '/api/assets/maps/a1', thumbnailUrl: '/api/assets/maps/a1/thumbnail', updatedAt: '2026-11-27T00:00:00Z',
  ...over,
});

beforeEach(() => {
  vi.mocked(api.listGallery).mockReset();
  vi.mocked(api.updateGalleryPicture).mockReset().mockImplementation(async (_c, _id, body) => ({ picture: picture(body) }));
  role = 'GM';
});

/** The picture's one status pill: Hidden, Everyone or "2 players"; it opens the choice of who sees it. */
const openChoice = (name: string, status: string) => fireEvent.click(screen.getByRole('button', { name: `Who sees ${name}, ${status}` }));

describe('GalleryPanel for the GM', () => {
  it('files pictures under their folder and shows one to a chosen player', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture()] });
    render(<GalleryPanel />);
    expect(await screen.findByText('Act 1')).toBeInTheDocument();
    openChoice('The crypt', 'Hidden');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ada' }));
    await waitFor(() => expect(api.updateGalleryPicture).toHaveBeenCalledWith('c1', 'g1', { shownToAll: false, shownTo: ['p1'] }));
  });

  it('says who sees a picture in one pill: Hidden, Everyone or a count of players', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [
      picture({ id: 'g1', name: 'Hidden one' }),
      picture({ id: 'g2', name: 'For all', shownToAll: true }),
      picture({ id: 'g3', name: 'For one', shownTo: ['p1'] }),
      picture({ id: 'g4', name: 'For two', shownTo: ['p1', 'p2'] }),
    ] });
    render(<GalleryPanel />);
    expect(await screen.findByRole('button', { name: 'Who sees Hidden one, Hidden' })).toHaveTextContent('Hidden');
    expect(screen.getByRole('button', { name: 'Who sees For all, Everyone' })).toHaveClass('bg-brand/15');
    expect(screen.getByRole('button', { name: 'Who sees For one, 1 player' })).toHaveTextContent('1 player');
    expect(screen.getByRole('button', { name: 'Who sees For two, 2 players' })).toHaveTextContent('2 players');
    // No second row saying the same thing twice, no row of player pills.
    expect(screen.queryByText('Show to')).toBeNull();
    expect(screen.queryByText(/Hidden from players|Shown to/)).toBeNull();
    expect(screen.getByText('Ada, Bo')).toBeInTheDocument();
  });

  it('keeps Edit, Move and Remove in one menu', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture()] });
    render(<GalleryPanel />);
    await screen.findByText('Act 1');
    expect(screen.queryByRole('button', { name: 'Rename The crypt' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More for The crypt' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Rename', 'Move to folder', 'Remove']);
  });

  it('takes a player out of everyone when Everyone is on', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture({ shownToAll: true })] });
    render(<GalleryPanel />);
    await screen.findByText('Act 1');
    openChoice('The crypt', 'Everyone');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bo' }));
    await waitFor(() => expect(api.updateGalleryPicture).toHaveBeenCalledWith('c1', 'g1', { shownToAll: false, shownTo: ['p1'] }));
  });

  it('turns Everyone on and clears the chosen players, the menu staying open for the next choice', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture({ shownTo: ['p2'] })] });
    render(<GalleryPanel />);
    await screen.findByText('Act 1');
    openChoice('The crypt', '1 player');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Everyone' }));
    await waitFor(() => expect(api.updateGalleryPicture).toHaveBeenCalledWith('c1', 'g1', { shownToAll: true, shownTo: [] }));
    expect(screen.getByRole('menu', { name: /Who sees The crypt/ })).toBeInTheDocument();
  });
});

describe('GalleryPanel for a player', () => {
  it('lists the pictures shown to them, without the GM controls', async () => {
    role = 'PLAYER';
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture({ folder: undefined, shownTo: undefined, shownToAll: undefined })] });
    render(<GalleryPanel />);
    expect(await screen.findByText('The crypt')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Who sees/ })).toBeNull();
    expect(screen.queryByText('Add')).toBeNull();
  });
});
