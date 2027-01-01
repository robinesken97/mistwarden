/**
 * The dashboard's invitations name the campaign's GM.
 *
 * Each card said "GM:" and the campaign's owner, who no longer runs the game
 * once it has been handed over. It now names the member who is the GM.
 */

import { it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CampaignStatus, InvitationStatus, type CampaignInvitation } from '@/types';

const invitation: CampaignInvitation = {
  id: 'inv-1', campaignId: 'camp-1', userId: 'me', status: InvitationStatus.PENDING,
  createdAt: '2026-10-18T00:00:00.000Z', expiresAt: null,
  campaign: {
    id: 'camp-1', name: 'Handed over', description: null, gameSystem: null, status: CampaignStatus.ACTIVE,
    owner: { displayName: 'Olwen the Owner' }, gm: { displayName: 'Dara the DM' },
  },
};

vi.mock('@/hooks/queries', () => ({
  useCampaignsQuery: () => ({ data: [], isPending: false, error: null, refetch: vi.fn() }),
  useCharactersQuery: () => ({ data: [], isPending: false, error: null, refetch: vi.fn() }),
  usePendingInvitationsQuery: () => ({ data: [invitation], isPending: false, error: null, refetch: vi.fn() }),
  queryKeys: { campaigns: ['campaigns'], characters: ['characters'], pendingInvitations: ['invitations'] },
}));
vi.mock('@tanstack/react-query', async (original) => ({ ...(await original<object>()), useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('react-router', () => ({ useNavigate: () => navigate }));
vi.mock('@/components/campaign/InvitationModal', () => ({
  default: ({ onAccept }: { onAccept: (create: boolean) => void }) => <><button onClick={() => onAccept(false)}>Accept</button><button onClick={() => onAccept(true)}>Accept and create</button></>,
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', displayName: 'Me', platformRole: 'USER' }, logout: vi.fn() }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ mascotUrl: '' }) }));
vi.mock('@/components/LeftCampaignNotes', () => ({ default: () => null }));
vi.mock('@/components/campaign/CampaignImportDialog', () => ({ default: () => null }));
vi.mock('@/components/CreateCampaignModal', () => ({ default: () => null }));

import DashboardPage from '../DashboardPage';

it('names the member who runs the campaign as its DM', () => {
  render(<DashboardPage />);
  expect(screen.getByText(/DM: Dara the DM/)).toBeTruthy();
  expect(screen.queryByText(/Olwen the Owner/)).toBeNull();
});

it('opens the campaign once accepted, or a new character for it', () => {
  render(<DashboardPage />);
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  press('View the invitation to Handed over');
  press('Accept');
  expect(navigate).toHaveBeenLastCalledWith('/campaigns/camp-1');
  press('View the invitation to Handed over');
  press('Accept and create');
  expect(navigate).toHaveBeenLastCalledWith('/characters', { state: { create: true, table: 'camp-1' } });
});

it('lights the invitation and not "Create campaign"', () => {
  render(<DashboardPage />);
  const lit = (name: string) => screen.getByRole('button', { name }).className.includes('bg-accent');
  expect([lit('View the invitation to Handed over'), lit('Create campaign')]).toEqual([true, false]);
});
