/**
 * The campaign page hands Leave Campaign the handler that ends its table.
 *
 * The tab that leaves is told by the server's answer and by its socket's
 * notice, in either order, and says it once only because both reach the one
 * handler useAccessRevoked returns. The Campaign Info panel is given that
 * handler, in the compact layout's Party sheet and in the wide layout's
 * ⋯ › Campaign info window; a page that gave it anything else would say
 * nothing on the answer until the socket's notice came, or say it twice.
 */

import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { COMPACT_LAYOUT_QUERY } from '@/constants/layout';

// The page subscribes to many socket events; each method is a harmless stub.
const anySocket = vi.hoisted(() => new Proxy({}, { get: () => () => undefined }));

vi.mock('react-router', () => ({ useLocation: () => ({ pathname: '/campaigns/c1', state: null }), useNavigate: () => vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm', displayName: 'GM' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined, dismissToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  CampaignProvider: ({ children }: { children?: unknown }) => <>{children as never}</>,
  useOptionalCampaign: () => null,
  useCampaign: () => ({
    campaign: { id: 'campaign-1', name: 'Test', status: 'ACTIVE', ownerId: 'dm', memberships: [], characters: [] },
    currentMap: { id: 'map-1', name: 'Map', tokens: [] },
    viewedMap: { id: 'map-1', name: 'Map', tokens: [] },
    loading: false,
    error: null,
    userRole: 'GM',
    updateCampaignStatus: vi.fn(),
    setActiveSession: vi.fn(),
    refreshCurrentMap: vi.fn(),
    catchUpAfterReconnect: vi.fn(),
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  WebSocketProvider: ({ children }: { children?: unknown }) => <>{children as never}</>,
  useWebSocket: () => ({ socket: anySocket, joinedEpoch: 1, status: 'connected' }),
}));
vi.mock('@/hooks/useInitiativeSync', () => ({ useInitiativeSync: () => undefined }));
vi.mock('@/hooks/useCombatEventsSync', () => ({ useCombatEventsSync: () => undefined }));
vi.mock('@/hooks/useEffectsSync', () => ({ useEffectsSync: () => undefined }));
vi.mock('@/hooks/useOnRejoin', () => ({ useOnRejoin: () => undefined }));
// The page's handler for the end of its table, as useAccessRevoked returns it.
const endTable = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useAccessRevoked', () => ({ useAccessRevoked: () => endTable }));
// The bar asks the server's settings whether to offer AI writing help: here it does not.
vi.mock('@/hooks/queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/queries')>()),
  useServerConfigQuery: () => ({ data: { ai: { enabled: false } } }),
}));

const nothing = vi.hoisted(() => () => ({ default: () => null }));
// The banner over a map being prepared: none here, no map is.
vi.mock('@/components/campaign/PreparingBanner', nothing);
const infoProps = vi.hoisted(() => [] as Array<{ onLeft?: unknown }>);
vi.mock('@/components/campaign/CampaignInfo', () => ({
  default: (props: { onLeft?: unknown }) => { infoProps.push(props); return null; },
  InvitePlayerButton: () => null,
}));
vi.mock('@/components/sheet/SheetHost', () => ({ default: () => null }));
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

/** The screen is narrower than the wide layout, or not. */
function screenIs(compact: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: compact && query === COMPACT_LAYOUT_QUERY,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

beforeEach(() => { infoProps.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); });

it("gives the Campaign Info window the page's own end-of-table handler on the compact layout", () => {
  screenIs(true);
  render(<CampaignPage />);
  // No Party tab holds the card on any layout; ⋯ › Campaign info opens it.
  expect(infoProps).toHaveLength(0);

  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('button', { name: 'Campaign info' }));

  expect(infoProps.length).toBeGreaterThan(0);
  expect(infoProps.every((props) => props.onLeft === endTable)).toBe(true);
});

it("gives the Campaign Info window the page's own end-of-table handler on the wide layout", () => {
  screenIs(false);
  render(<CampaignPage />);
  // The Party tab has no Campaign Info card there; ⋯ › Campaign info opens it.
  expect(infoProps).toHaveLength(0);

  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('button', { name: 'Campaign info' }));

  expect(infoProps.length).toBeGreaterThan(0);
  expect(infoProps.every((props) => props.onLeft === endTable)).toBe(true);
});
