// Added for Mistwarden on 2026-12-26.
/** The Party tab's "Make DM": who is offered it, on whom, and what it sends. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { CampaignRole, type RosterMember } from '@/types';
import { characterMenuRows } from '@/test/characterMenuRows';

const h = vi.hoisted(() => ({
  seat: { role: 'GM', userId: 'dm' }, ownerId: 'dm', refreshCampaign: vi.fn(async () => {}),
  api: { getCampaignCharacters: vi.fn(), transferGM: vi.fn() },
}));
const PEOPLE = [['dm', 'Mara', 'GM'], ['p1', 'Ash', 'PLAYER'], ['p2', 'Bea', 'PLAYER'], ['s1', 'Kai', 'SPECTATOR']] as const;
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'c1', name: 'Lantern Road', ownerId: h.ownerId, memberships: PEOPLE.map(([userId, displayName, role]) => ({ userId, role, user: { id: userId, displayName } })) },
    currentMap: null, viewedMap: null, userRole: h.seat.role, refreshCampaign: h.refreshCampaign,
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: { on: vi.fn(), off: vi.fn() } }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: h.seat.userId } }) }));
vi.mock('@/services/api', () => ({ api: h.api, default: h.api }));
vi.mock('@/hooks/useTableRoll', () => ({ useTableRoll: () => vi.fn() }));
vi.mock('../../character/CharacterSheetEditorModal', () => ({ default: () => null }));

import CampaignRoster from '../CampaignRoster';

beforeEach(() => {
  vi.clearAllMocks();
  h.seat = { role: 'GM', userId: 'dm' };
  h.ownerId = 'dm';
  // Ash has a character, Bea and the spectator have none.
  h.api.getCampaignCharacters.mockResolvedValue({ roster: PEOPLE.map(([userId, userName, role]): RosterMember => ({
    userId, userName, userAvatar: null, role: role as CampaignRole, joinedAt: '2026-10-01T00:00:00.000Z',
    characters: userId === 'p1' ? [{ id: 'char', name: 'Hero', tokenImageUrl: null, gameSystem: null, userId, hp: null }] : [],
  })) });
  h.api.transferGM.mockResolvedValue({});
});
const heroMenu = async () => {
  fireEvent.contextMenu(await screen.findByText('Hero'), { clientX: 4, clientY: 6 });
  return characterMenuRows();
};

it("stands over the red entry in a character's menu, and in the menu of a member with none", async () => {
  render(<CampaignRoster />);
  expect((await heroMenu()).slice(-4)).toEqual(['---', '[crown] Make DM', '---', '[x] Remove from campaign (danger)']);
  fireEvent.click(screen.getByRole('button', { name: 'More for Kai' }));
  expect(characterMenuRows()).toEqual(['[crown] Make DM']);
  // The DM's own row has nothing to offer.
  expect(screen.queryByRole('button', { name: 'More for Mara' })).toBeNull();
});

it('asks what changes for both, then hands the seat over', async () => {
  render(<CampaignRoster />);
  fireEvent.click(await screen.findByRole('button', { name: 'More for Bea' }));
  fireEvent.click(screen.getByRole('button', { name: 'Make DM' }));
  const question = await screen.findByRole('dialog', { name: 'Hand over the Dungeon Master role' });
  expect(within(question).getByRole('list', { name: 'Roles' })).toHaveTextContent(/Bea.*PC.*to.*DM.*You.*DM.*to.*PC/);
  expect(h.api.transferGM).not.toHaveBeenCalled();
  fireEvent.click(within(question).getByRole('button', { name: 'Make them DM' }));
  await waitFor(() => expect(h.refreshCampaign).toHaveBeenCalled());
  expect(h.api.transferGM).toHaveBeenCalledWith('c1', 'p2');
  expect(await screen.findByText('Bea is now the Dungeon Master.')).toBeInTheDocument();
});

it('closes the question before the seat moves', async () => {
  h.api.transferGM.mockReturnValue(new Promise(() => {}));
  render(<CampaignRoster />);
  fireEvent.click(await screen.findByRole('button', { name: 'More for Bea' }));
  fireEvent.click(screen.getByRole('button', { name: 'Make DM' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Make them DM' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(h.api.transferGM).toHaveBeenCalledWith('c1', 'p2');
});

it('shows the refusal of the server', async () => {
  h.api.transferGM.mockRejectedValue({ response: { status: 403, data: { message: 'Only the DM, the campaign owner, or an admin can transfer the DM role' } } });
  render(<CampaignRoster />);
  fireEvent.click(await screen.findByRole('button', { name: 'More for Bea' }));
  fireEvent.click(screen.getByRole('button', { name: 'Make DM' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Make them DM' }));
  expect(await screen.findByText('Only the DM, the campaign owner, or an admin can transfer the DM role')).toBeInTheDocument();
});

it('is absent for a player, but for one who owns the campaign', async () => {
  h.seat = { role: 'PLAYER', userId: 'p2' };
  const { unmount } = render(<CampaignRoster />);
  expect(await heroMenu()).not.toContain('[crown] Make DM');
  // A member with no character has no menu then; a character's row always has its own.
  expect(screen.queryByRole('button', { name: 'More for Kai' })).toBeNull();
  unmount();
  h.ownerId = 'p2';
  render(<CampaignRoster />);
  expect((await heroMenu()).slice(-1)).toEqual(['[crown] Make DM']);
});
