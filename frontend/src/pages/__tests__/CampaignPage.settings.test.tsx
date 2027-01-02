// Added for Mistwarden on 2026-12-11.
/**
 * Campaign settings open over the table at /campaigns/:id/settings: the table
 * under them, with its socket, map and music, stays mounted, and Escape or
 * Back closes them, also when the page was reached by its address.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { useEffect } from 'react';

const anySocket = vi.hoisted(() => new Proxy({}, { get: () => () => undefined }));
// How often the music and the socket provider were mounted.
const mounts = vi.hoisted(() => ({ music: 0, socket: 0 }));

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'p1', displayName: 'Mara' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined, dismissToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  CampaignProvider: ({ children }: { children?: unknown }) => <>{children as never}</>,
  useOptionalCampaign: () => null,
  useCampaign: () => ({
    campaign: { id: 'campaign-1', name: 'Test', status: 'ACTIVE', ownerId: 'p1', memberships: [], characters: [] },
    currentMap: { id: 'map-1', name: 'Map', tokens: [] },
    viewedMap: { id: 'map-1', name: 'Map', tokens: [] },
    loading: false,
    error: null,
    userRole: 'PLAYER',
    updateCampaignStatus: vi.fn(),
    setActiveSession: vi.fn(),
    refreshCurrentMap: vi.fn(),
    catchUpAfterReconnect: vi.fn(),
  }),
}));
vi.mock('@/contexts/WebSocketContext', async () => {
  const { useEffect: onMount } = await import('react');
  return {
    WebSocketProvider: ({ children }: { children?: unknown }) => {
      onMount(() => { mounts.socket += 1; }, []);
      return <>{children as never}</>;
    },
    useWebSocket: () => ({ socket: anySocket, joinedEpoch: 1, status: 'connected' }),
  };
});
vi.mock('@/hooks/useInitiativeSync', () => ({ useInitiativeSync: () => undefined }));
vi.mock('@/hooks/useCombatEventsSync', () => ({ useCombatEventsSync: () => undefined }));
vi.mock('@/hooks/useEffectsSync', () => ({ useEffectsSync: () => undefined }));
vi.mock('@/hooks/useOnRejoin', () => ({ useOnRejoin: () => undefined }));
vi.mock('@/hooks/useAccessRevoked', () => ({ useAccessRevoked: () => undefined }));
vi.mock('@/hooks/queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/queries')>()),
  useServerConfigQuery: () => ({ data: { ai: { enabled: false } } }),
}));

const nothing = vi.hoisted(() => () => ({ default: () => null }));
vi.mock('@/components/campaign/PreparingBanner', nothing);
vi.mock('@/components/campaign/CampaignInfo', () => ({ default: () => null, InvitePlayerButton: () => null }));
vi.mock('@/components/sheet/SheetHost', () => ({ default: () => null }));
vi.mock('@/components/campaign/CampaignRoster', nothing);
vi.mock('@/components/campaign/TableRefusals', nothing);
vi.mock('@/components/campaign/combat/TableEncounters', nothing);
vi.mock('@/components/campaign/SessionPanels', nothing);
vi.mock('@/components/campaign/LeaveCampaign', nothing);
vi.mock('@/components/ConnectionStatus', nothing);
vi.mock('@/components/campaign/MapCanvas', () => ({ default: () => <div>The map</div> }));
vi.mock('@/components/campaign/AtmospherePlayer', async () => {
  const { useEffect: onMount } = await import('react');
  return { default: () => { onMount(() => { mounts.music += 1; }, []); return null; } };
});
// The settings themselves are tested beside them.
vi.mock('@/components/campaign/CampaignSettings', () => ({
  default: ({ onClose }: { onClose: () => void }) => <div><h1>Settings</h1><button type="button" onClick={onClose}>Back</button></div>,
}));

import CampaignPage from '../CampaignPage';

let path = '';
function Where() {
  const location = useLocation();
  useEffect(() => { path = location.pathname; });
  return null;
}

function show(at: string) {
  mounts.music = 0;
  mounts.socket = 0;
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes><Route path="/campaigns/:id/*" element={<><CampaignPage /><Where /></>} /></Routes>
    </MemoryRouter>,
  );
}

const table = () => document.querySelector('[data-table-page]');

describe('Campaign settings over the table', () => {
  it('opens over the table and closes on Escape, the table mounted throughout', async () => {
    show('/campaigns/campaign-1');
    expect(await screen.findByText('The map')).toBeInTheDocument();
    expect(mounts).toEqual({ music: 1, socket: 1 });

    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('button', { name: /Owner settings/ }));

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(path).toBe('/campaigns/campaign-1/settings');
    expect(table()).toHaveAttribute('inert');
    expect(screen.getByText('The map')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Settings' })).toBeNull());
    expect(path).toBe('/campaigns/campaign-1');
    expect(table()).not.toHaveAttribute('inert');
    expect(mounts).toEqual({ music: 1, socket: 1 });
  });

  it('opens from its address, and Back shows the table already under it', async () => {
    show('/campaigns/campaign-1/settings');
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByText('The map')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    await waitFor(() => expect(path).toBe('/campaigns/campaign-1'));
    expect(screen.queryByRole('heading', { name: 'Settings' })).toBeNull();
    expect(mounts).toEqual({ music: 1, socket: 1 });
  });
});
