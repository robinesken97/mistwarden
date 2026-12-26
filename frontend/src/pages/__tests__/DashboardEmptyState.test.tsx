/**
 * The dashboard of someone with no campaigns yet says what running one is,
 * naming the game master in full before the short form the rest of the app
 * uses.
 */

import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/hooks/queries', () => ({
  useCampaignsQuery: () => ({ data: [], isPending: false, error: null, refetch: vi.fn() }),
  useCharactersQuery: () => ({ data: [], isPending: false, error: null, refetch: vi.fn() }),
  usePendingInvitationsQuery: () => ({ data: [], isPending: false, error: null, refetch: vi.fn() }),
  queryKeys: { campaigns: ['campaigns'], characters: ['characters'], pendingInvitations: ['invitations'] },
}));
vi.mock('@tanstack/react-query', async (original) => ({ ...(await original<object>()), useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', displayName: 'Me', platformRole: 'USER' }, logout: vi.fn() }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ mascotUrl: '' }) }));
vi.mock('@/components/LeftCampaignNotes', () => ({ default: () => null }));
vi.mock('@/components/campaign/CampaignImportDialog', () => ({ default: () => null }));
vi.mock('@/components/CreateCampaignModal', () => ({ default: () => null }));

import Button from '@/components/ui/Button';
import DashboardPage from '../DashboardPage';

it('names the Dungeon Master in full where a newcomer first reads of the role', () => {
  render(<DashboardPage />);
  expect(screen.getByText(/its Dungeon Master \(DM\)/)).toBeTruthy();
});

it('offers each empty column its first step as a button, "Create campaign" once and alone in the primary colour', () => {
  render(<><Button variant="soft">Soft</Button><Button variant="soft-accent">Accent</Button><DashboardPage /></>);
  const look = (name: string) => screen.getByRole('button', { name }).className;
  // By name alone: the row of a list that has campaigns would be a second one, and of another look.
  expect(look('Create campaign')).toBe(look('Accent'));
  expect(look('Create character')).toBe(look('Soft'));
});
