/** A campaign that could not be loaded, as with bad Wi-Fi, is asked for again from the page that says so. */

import { it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const page = vi.hoisted(() => ({ retryLoad: vi.fn(), navigate: vi.fn() }));
vi.mock('react-router', () => ({ useNavigate: () => page.navigate, useLocation: () => ({ pathname: '/campaigns/c1', state: null }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'p1', displayName: 'Mara' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  CampaignProvider: ({ children }: { children?: unknown }) => <>{children as never}</>,
  useOptionalCampaign: () => null,
  useCampaign: () => ({ campaign: null, viewedMap: null, loading: false, error: 'Failed to load campaign.', userRole: null, retryLoad: page.retryLoad }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  WebSocketProvider: ({ children }: { children?: unknown }) => <>{children as never}</>,
  useWebSocket: () => ({ socket: null, joinedEpoch: 0, status: 'disconnected' }),
}));
vi.mock('@/hooks/useInitiativeSync', () => ({ useInitiativeSync: () => undefined }));
vi.mock('@/hooks/useCombatEventsSync', () => ({ useCombatEventsSync: () => undefined }));
vi.mock('@/hooks/useEffectsSync', () => ({ useEffectsSync: () => undefined }));
vi.mock('@/hooks/useOnRejoin', () => ({ useOnRejoin: () => undefined }));
vi.mock('@/hooks/useAccessRevoked', () => ({ useAccessRevoked: () => undefined }));
vi.mock('@/components/campaign/useStandInMenu', () => ({ useStandInMenu: () => ({}) }));

import CampaignPage from '../CampaignPage';

it('offers Try again beside the way back', () => {
  render(<CampaignPage />);
  expect(screen.getByRole('alert')).toHaveTextContent('Failed to load campaign.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(page.retryLoad).toHaveBeenCalledTimes(1);
  expect(page.navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Back to Dashboard' }));
  expect(page.navigate).toHaveBeenCalledWith('/dashboard');
});
