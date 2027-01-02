// Added for Mistwarden on 2026-12-14 (terrain mock 3 to 6).
/**
 * The DM's paint for difficult terrain lives in DM tools' Terrain tab now, not
 * in the Measure card: its switch arms the paint, a tap on a square marks it
 * and saves the map's list. The stand-ins are those of MapCanvasWallLightCaps.test.tsx;
 * canvas drawing is off, so screen pixel (x, y) is map pixel (x, y).
 */

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { CampaignMap } from '@/types';
import { mouse } from '@/test/pointer';
import { cellAt } from '@/utils/tokenCentre';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = { userRole: 'GM' as string, currentMap: null as unknown };
  const handlers = new Map<string, Set<(data: never) => void>>();
  const sent: Array<{ event: string; payload: unknown; answer?: (reply: unknown) => void }> = [];
  const raw = {
    on(event: string, fn: (data: never) => void) {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)!.add(fn);
      return raw;
    },
    off(event: string, fn: (data: never) => void) {
      handlers.get(event)?.delete(fn);
      return raw;
    },
    emit(event: string, payload: unknown, answer?: (reply: unknown) => void) {
      sent.push({ event, payload, answer });
      return raw;
    },
  };
  return {
    state,
    handlers,
    sent,
    raw,
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    snapshot: () => version,
    set(patch: Partial<typeof state>) {
      Object.assign(state, patch);
      version += 1;
      listeners.forEach((l) => l());
    },
  };
});

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', async () => {
  const { useSyncExternalStore } = await import('react');
  const mapActions = (await import('@/test/viewedMapContext')).mapActionsFor(() => h.state.currentMap, (map) => h.set({ currentMap: map }));
  const noop = () => undefined;
  const campaign = { id: 'campaign-1', name: 'Test', spiritLayerEnabled: false, memberships: [], characters: [] };
  return {
    useCampaign: () => {
      useSyncExternalStore(h.subscribe, h.snapshot);
      return {
        currentMap: h.state.currentMap,
        viewedMap: h.state.currentMap,
        setCurrentMap: noop,
        ...mapActions,
        userRole: h.state.userRole,
        campaign,
        updateCampaignSpiritLayer: noop,
        gmViewBothPlanes: false,
        playerSpiritVisible: false,
        setPlayerSpiritVisible: noop,
        activeVibeEffect: null,
        updateVibe: noop,
        characterHpCache: {},
      };
    },
  };
});

vi.mock('@/contexts/WebSocketContext', async () => {
  const { useSyncExternalStore } = await import('react');
  const client = new Proxy({ getSocket: () => h.raw } as Record<string, unknown>, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return () => () => undefined;
    },
  });
  const useWebSocket = () => {
    useSyncExternalStore(h.subscribe, h.snapshot);
    return { socket: client, joinedEpoch: 1, status: 'connected', reconnectCount: 0 };
  };
  return { useWebSocket, useOptionalWebSocket: useWebSocket };
});

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me', displayName: 'Me' } }),
}));

vi.mock('@/services/map.service', () => ({
  default: { updateMap: vi.fn().mockResolvedValue({}), getMaps: vi.fn().mockResolvedValue([]), getMap: vi.fn() },
}));

vi.mock('@/services/api', () => {
  const client = new Proxy({}, { get: () => vi.fn().mockResolvedValue({}) });
  return { api: client, default: client };
});

import MapCanvas from '../MapCanvas';
import mapService from '@/services/map.service';
import { openGmTab, switchOf } from '@/test/railCards';
import { useGameStore } from '@/stores/gameStore';

const map = (extra: Partial<CampaignMap> = {}): CampaignMap => ({
  id: 'map-a', campaignId: 'campaign-1', name: 'Map A', imageUrl: '/api/assets/maps/x',
  width: 20, height: 20, gridSize: 50, tokens: [], wallSegments: [], lights: [], difficultCells: [],
  fogEnabled: false, lightingEnabled: false, globalIllumination: true, explorationEnabled: false, ...extra,
}) as unknown as CampaignMap;
const surface = () => document.querySelector<HTMLCanvasElement>('canvas[class*="cursor-"]')!;

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});

beforeEach(() => {
  vi.mocked(mapService.updateMap).mockClear();
  h.sent.length = 0;
  h.handlers.clear();
  useGameStore.getState().setTokens([]);
  h.set({ userRole: 'GM', currentMap: map() });
});

describe('Paint difficult terrain', () => {
  it('is armed from the Terrain tab, marks the square tapped and saves the list', async () => {
    render(<MapCanvas />);
    openGmTab('Terrain');
    fireEvent.click(switchOf('Paint difficult terrain'));
    mouse.down(surface(), { clientX: 75, clientY: 75 }, 0);
    mouse.up(surface(), { clientX: 75, clientY: 75 }, 0);
    // Map pixel (75, 75): the second square from the left, the second from the top of 20 (y counts from the bottom).
    await waitFor(() => expect(mapService.updateMap).toHaveBeenCalledWith('campaign-1', 'map-a', { difficultCells: [{ x: 1, y: 18 }], opId: expect.any(String) }));
    expect(screen.getByText('1 square marked')).toBeInTheDocument();
  });

  it('is no longer in the Measure card', () => {
    render(<MapCanvas />);
    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));
    expect(screen.queryByRole('switch', { name: 'Paint difficult terrain' })).toBeNull();
  });

  it('paints hexes on a hex map, and sends none that is off it', async () => {
    h.set({ currentMap: map({ gridType: 'hexPointy', difficultCells: [{ x: 99, y: 99 }] } as Partial<CampaignMap>) });
    render(<MapCanvas />);
    openGmTab('Terrain');
    fireEvent.click(switchOf('Paint difficult terrain'));
    mouse.down(surface(), { clientX: 75, clientY: 75 }, 0);
    mouse.up(surface(), { clientX: 75, clientY: 75 }, 0);
    const hex = cellAt({ x: 75, y: 75 }, { width: 20, height: 20, gridSize: 50, gridType: 'hexPointy', gridOffsetX: 0, gridOffsetY: 0 });
    await waitFor(() => expect(mapService.updateMap).toHaveBeenCalledWith('campaign-1', 'map-a', { difficultCells: [hex], opId: expect.any(String) }));
  });
});
