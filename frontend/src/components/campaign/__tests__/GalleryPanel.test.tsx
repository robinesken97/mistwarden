// Added for Mistwarden on 2026-11-27.
/**
 * The GM's Gallery as the Scenes panel (2026-12-14): folders in the server's
 * order that fold per device, Hidden | Everyone | Players on each picture,
 * Players opening a switch per player, and a folder's ⋯ moving and renaming
 * it. A player sees only the pictures shown to them.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import GalleryPanel, { galleryFoldedKey, nameList } from '../GalleryPanel';
import { galleryFolders, swapFolder } from '@/utils/handouts';
import type { GalleryPicture } from '@/types';
import { waitForDialogFocus } from '@/test/dialogFocus';

let role: 'GM' | 'PLAYER' = 'GM';
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: {
      id: 'c1',
      memberships: [
        { userId: 'gm', role: 'GM', characterIds: [], user: { id: 'gm', displayName: 'Robin' } },
        { userId: 'p1', role: 'PLAYER', characterIds: ['ch1'], user: { id: 'p1', displayName: 'Ada' } },
        { userId: 'p2', role: 'PLAYER', characterIds: [], user: { id: 'p2', displayName: 'Bo' } },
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
    orderGalleryFolders: vi.fn(),
    renameGalleryFolder: vi.fn(),
    getCampaignCharacterOverview: vi.fn(),
  },
}));

import api from '@/services/api';

const picture = (over: Partial<GalleryPicture> = {}): GalleryPicture => ({
  id: 'g1', assetId: 'a1', name: 'Crypt', folder: 'Act 1', shownToAll: false, shownTo: [],
  url: '/api/assets/maps/a1', thumbnailUrl: '/api/assets/maps/a1/thumbnail', updatedAt: '2026-11-27T00:00:00Z',
  ...over,
});

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.listGallery).mockReset();
  vi.mocked(api.updateGalleryPicture).mockReset().mockImplementation(async (_c, _id, body) => ({ picture: picture(body) }));
  vi.mocked(api.orderGalleryFolders).mockReset().mockImplementation(async (_c, folders) => ({ folders }));
  vi.mocked(api.renameGalleryFolder).mockReset().mockResolvedValue({ moved: 1, folders: ['Act 2'] });
  vi.mocked(api.getCampaignCharacterOverview).mockReset().mockResolvedValue({
    characters: [{ id: 'ch1', userId: 'p1', name: 'Nesk', data: { class: 'Wizard', level: 9 } } as never],
  });
  role = 'GM';
});

/** A picture's Hidden | Everyone | Players. */
const seen = (name: string) => screen.getByRole('radiogroup', { name: `Who sees ${name}` });

describe('GalleryPanel for the DM', () => {
  it('lists the pictures in no folder first, then the folders in the server order', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({
      pictures: [picture({ id: 'g1', name: 'Portrait', folder: 'Act 1' }), picture({ id: 'g2', name: 'Letter', folder: 'Act 2' }), picture({ id: 'g3', name: 'Loose', folder: '' })],
      folders: ['Act 2', 'Act 1'],
    });
    render(<GalleryPanel />);
    await screen.findByText('Portrait');
    const order = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(order).toEqual(['Loose', 'Letter', 'Portrait']);
    expect(screen.getByRole('button', { name: 'Act 2, 1 picture' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('3');
  });

  it('shows a picture to everyone or hides it with one press', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture()], folders: ['Act 1'] });
    render(<GalleryPanel />);
    await screen.findByText('Crypt');
    expect(within(seen('Crypt')).getByRole('radio', { name: 'Hidden' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(seen('Crypt')).getByRole('radio', { name: 'Everyone' }));
    await waitFor(() => expect(api.updateGalleryPicture).toHaveBeenCalledWith('c1', 'g1', { shownToAll: true, shownTo: [] }));
    fireEvent.click(within(seen('Crypt')).getByRole('radio', { name: 'Hidden' }));
    await waitFor(() => expect(api.updateGalleryPicture).toHaveBeenLastCalledWith('c1', 'g1', { shownToAll: false, shownTo: [] }));
  });

  it('names the chosen players under the picture, and Players opens a switch per player sent on Done', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture({ shownTo: ['p1', 'p2'] })], folders: ['Act 1'] });
    render(<GalleryPanel />);
    expect(await screen.findByText('Ada and Bo')).toBeInTheDocument();
    expect(within(seen('Crypt')).getByRole('radio', { name: 'Players' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(seen('Crypt')).getByRole('radio', { name: 'Players' }));
    const dialog = await screen.findByRole('dialog', { name: 'Who sees it' });
    expect(await within(dialog).findByText('Wizard 9')).toBeInTheDocument();
    expect(within(dialog).getByText('No character')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Show to Bo' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(api.updateGalleryPicture).toHaveBeenCalledWith('c1', 'g1', { shownToAll: false, shownTo: ['p1'] }));
  });

  it('sends nothing when the player choice is cancelled, and starts with everyone on for a picture shown to all', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture({ shownToAll: true })], folders: ['Act 1'] });
    render(<GalleryPanel />);
    await screen.findByText('Crypt');
    fireEvent.click(within(seen('Crypt')).getByRole('radio', { name: 'Players' }));
    const dialog = await screen.findByRole('dialog', { name: 'Who sees it' });
    expect(within(dialog).getByRole('switch', { name: 'Show to Ada' })).toHaveAttribute('aria-checked', 'true');
    expect(within(dialog).getByRole('switch', { name: 'Show to Bo' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.updateGalleryPicture).not.toHaveBeenCalled();
  });

  it('keeps the player choice open with the refusal when the server says no', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture()], folders: ['Act 1'] });
    vi.mocked(api.updateGalleryPicture).mockRejectedValue({ response: { data: { message: 'A picture can only be shown to players of this campaign' } } });
    render(<GalleryPanel />);
    await screen.findByText('Crypt');
    fireEvent.click(within(seen('Crypt')).getByRole('radio', { name: 'Players' }));
    const dialog = await screen.findByRole('dialog', { name: 'Who sees it' });
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Show to Ada' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(await within(dialog).findByText(/could not be changed|only be shown/)).toBeInTheDocument();
    expect(within(dialog).getByRole('switch', { name: 'Show to Ada' })).toHaveAttribute('aria-checked', 'true');
  });

  it('keeps Rename, Move to folder and Remove in the picture menu', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture()], folders: ['Act 1'] });
    render(<GalleryPanel />);
    await screen.findByText('Crypt');
    fireEvent.click(screen.getByRole('button', { name: 'More for Crypt' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Rename…', 'Move to folder…', 'Remove…']);
  });

  it('moves and renames a folder from its menu', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture({ id: 'g1', folder: 'Act 1' }), picture({ id: 'g2', name: 'Letter', folder: 'Act 2' })], folders: ['Act 1', 'Act 2'] });
    render(<GalleryPanel />);
    await screen.findByText('Crypt');
    fireEvent.click(screen.getByRole('button', { name: 'More for folder Act 1' }));
    expect(screen.getByRole('menuitem', { name: /Move up/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move down' }));
    await waitFor(() => expect(api.orderGalleryFolders).toHaveBeenCalledWith('c1', ['Act 2', 'Act 1']));

    fireEvent.click(screen.getByRole('button', { name: 'More for folder Act 2' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename folder' });
    // The name, not the X: typing at once and Enter used to close the dialog.
    await waitForDialogFocus(dialog);
    expect(within(dialog).getByLabelText('Name')).toHaveFocus();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'Act 3' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(api.renameGalleryFolder).toHaveBeenCalledWith('c1', 'Act 2', 'Act 3'));
  });

  it('folds a folder and keeps it folded on this device', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture()], folders: ['Act 1'] });
    const { unmount } = render(<GalleryPanel />);
    await screen.findByText('Crypt');
    fireEvent.click(screen.getByRole('button', { name: 'Act 1, 1 picture' }));
    expect(screen.queryByText('Crypt')).toBeNull();
    expect(JSON.parse(localStorage.getItem(galleryFoldedKey('c1')) ?? '[]')).toEqual(['Act 1']);
    unmount();
    render(<GalleryPanel />);
    expect(await screen.findByRole('button', { name: 'Act 1, 1 picture' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('searches every folder and counts the hits', async () => {
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture({ id: 'g1', name: 'Crypt map' }), picture({ id: 'g2', name: 'Letter', folder: 'Act 2' })], folders: ['Act 1', 'Act 2'] });
    render(<GalleryPanel />);
    await screen.findByText('Crypt map');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search pictures' }), { target: { value: 'crypt' } });
    expect(screen.getByRole('status')).toHaveTextContent('1');
    expect(screen.queryByText('Letter')).toBeNull();
    expect(screen.queryByRole('button', { name: /Act 1,/ })).toBeNull();
  });
});

describe('GalleryPanel for a player', () => {
  it('lists the pictures shown to them, without the DM controls', async () => {
    role = 'PLAYER';
    vi.mocked(api.listGallery).mockResolvedValue({ pictures: [picture({ folder: undefined, shownTo: undefined, shownToAll: undefined })] });
    render(<GalleryPanel />);
    expect(await screen.findByText('Crypt')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add pictures' })).toBeNull();
  });
});

describe('gallery folder helpers', () => {
  it('orders folders as the server does and puts an unknown one last', () => {
    const pics = [picture({ folder: 'B' }), picture({ folder: 'A' }), picture({ folder: 'C' }), picture({ folder: '' })];
    expect(galleryFolders(pics, ['C', 'A'])).toEqual(['C', 'A', 'B']);
    expect(galleryFolders(pics, undefined)).toEqual(['A', 'B', 'C']);
  });

  it('swaps a folder with its neighbour, a "/" in a name nesting nothing', () => {
    expect(swapFolder(['A/1', 'B'], 'A/1', 1)).toEqual(['B', 'A/1']);
    expect(swapFolder(['A', 'B'], 'A', -1)).toBeNull();
  });

  it('writes names as a list', () => {
    expect(nameList(['Ada'])).toBe('Ada');
    expect(nameList(['Ada', 'Bo', 'Cy'])).toBe('Ada, Bo and Cy');
  });
});
