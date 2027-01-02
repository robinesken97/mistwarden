// Added for Mistwarden on 2027-01-01.
/** The strip of an encounter over a page that joins before its map is there, and after the connection was away. The real TableEncounters and the real asking. */
import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { EncounterSpottedEvent } from '@/types/encounters';

const event: EncounterSpottedEvent = {
  encounterId: 'e1', mapId: 'map-1', surprise: { surprised: [], unknown: [] }, surpriseWhy: [],
  pairs: [{ creature: { tokenId: 'wolf', name: 'Wolf', hidden: false }, character: { tokenId: 'aria', name: 'Aria' }, creatureSees: true, characterSees: true, distanceFt: 30, isNew: true }],
};
/** What the server has open, sent to whoever listens as the state is asked for. */
const server = vi.hoisted(() => ({ open: null as unknown, told: null as ((data: unknown) => void) | null }));
const socket = vi.hoisted(() => new Proxy({}, {
  get: (_, name) => ({
    onEncounterSpotted: (cb: (data: unknown) => void) => { server.told = cb; },
    emitInitiativeRequestState: () => { if (server.open) server.told?.(server.open); },
    compareStealth: async () => ({ ok: true, hidden: [] }),
  } as Record<string | symbol, unknown>)[name] ?? (() => undefined),
}));
const page = vi.hoisted(() => ({ loaded: false, epoch: 1 }));

vi.mock('react-router', () => ({ useLocation: () => ({ pathname: '/campaigns/c1', state: null }), useNavigate: () => vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm', displayName: 'GM' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined, dismissToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  CampaignProvider: ({ children }: { children?: unknown }) => <>{children as never}</>,
  useOptionalCampaign: () => null,
  useCampaign: () => ({
    campaign: page.loaded ? { id: 'campaign-1', name: 'Test', status: 'ACTIVE', ownerId: 'dm', memberships: [], characters: [] } : null,
    currentMap: { id: 'map-1', name: 'Map', tokens: [] }, viewedMap: { id: 'map-1', name: 'Map', tokens: [] }, loading: !page.loaded, error: null, userRole: 'GM',
    updateCampaignStatus: vi.fn(), setActiveSession: vi.fn(), refreshCurrentMap: vi.fn(), catchUpAfterReconnect: vi.fn(),
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  WebSocketProvider: ({ children }: { children?: unknown }) => <>{children as never}</>,
  useWebSocket: () => ({ socket, joinedEpoch: page.epoch, status: 'connected' }),
}));
vi.mock('@/hooks/useCombatEventsSync', () => ({ useCombatEventsSync: () => undefined }));
vi.mock('@/hooks/useEffectsSync', () => ({ useEffectsSync: () => undefined }));
vi.mock('@/hooks/useOnRejoin', () => ({ useOnRejoin: () => undefined }));
vi.mock('@/hooks/useAccessRevoked', () => ({ useAccessRevoked: () => vi.fn() }));
vi.mock('@/hooks/queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/queries')>()),
  useServerConfigQuery: () => ({ data: { ai: { enabled: false } } }),
}));
const nothing = vi.hoisted(() => () => ({ default: () => null }));
vi.mock('@/components/campaign/CampaignInfo', () => ({ default: () => null, InvitePlayerButton: () => null }));
vi.mock('@/components/sheet/SheetHost', nothing);
vi.mock('@/components/campaign/CampaignRoster', nothing);
vi.mock('@/components/campaign/MapManager', nothing);
vi.mock('@/components/campaign/TokenManager', nothing);
vi.mock('@/components/campaign/SpiritLayerControls', nothing);
vi.mock('@/components/campaign/AtmospherePanel', nothing);
vi.mock('@/components/campaign/AtmospherePlayer', nothing);
vi.mock('@/components/campaign/TableRefusals', nothing);
vi.mock('@/components/campaign/CreatureLibrary', nothing);
vi.mock('@/components/campaign/TokenTemplateLibrary', nothing);
vi.mock('@/components/campaign/CampaignSettingsLayer', nothing);
vi.mock('@/components/campaign/SessionPanels', nothing);
vi.mock('@/components/ConnectionStatus', nothing);
vi.mock('@/components/campaign/MapCanvas', nothing);
vi.mock('@/components/campaign/TokenRoster', nothing);
vi.mock('@/components/campaign/NpcQuickEditor', nothing);

import CampaignPage from '../CampaignPage';

beforeEach(() => { page.loaded = false; page.epoch = 1; server.open = event; server.told = null; });
const shown = () => screen.queryByRole('button', { name: 'Look' });
const settle = () => act(async () => undefined);

it('shows an encounter that was open before the page had loaded its map', async () => {
  const { rerender } = render(<CampaignPage />);
  await settle();
  expect(shown()).toBeNull();
  page.loaded = true;
  rerender(<CampaignPage />);
  await settle();
  expect(shown()).toBeTruthy();
});

it('is gone after a reconnect where the encounter closed meanwhile, and stands where it did not', async () => {
  page.loaded = true;
  const { rerender } = render(<CampaignPage />);
  await settle();
  page.epoch = 2;
  rerender(<CampaignPage />);
  await settle();
  expect(shown()).toBeTruthy();
  server.open = null;
  page.epoch = 3;
  rerender(<CampaignPage />);
  await settle();
  expect(shown()).toBeNull();
});
