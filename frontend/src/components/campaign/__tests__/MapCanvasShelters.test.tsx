// Added for Mistwarden on 2027-01-01.
/**
 * The areas no weather falls inside: Edit in the Atmosphere card takes up their tool on the map, a drag makes one of
 * whole squares, a tap on one takes it away, Clear all asks once, Escape puts the tool away. The weather is drawn for the
 * scene on screen alone, and not at all while it has none.
 *
 * The stand-ins are those of MapCanvasFogUndo.test.tsx: page pixel (x + 100, y + 50) is map pixel (x, y).
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { render, act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { CampaignMap } from '@/types';
import type { WallSegment } from '@/types/walls';
import { mouse } from '@/test/pointer';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = {
    userRole: 'GM' as string,
    currentMap: null as unknown,
  };
  const handlers = new Map<string, Set<(data: never) => void>>();
  const sent: Array<[string, unknown]> = [];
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
    emit(event: string, payload: unknown) {
      sent.push([event, payload]);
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
  const mapActions = (await import('@/test/viewedMapContext')).mapActionsFor(() => h.state.currentMap, () => undefined);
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
  const record = (event: string) => (payload: unknown) => { h.sent.push([event, payload]); };
  const client = new Proxy({
    getSocket: () => h.raw,
    emitTokenMoveStart: record('token.move.start'),
    emitTokenMove: record('token.move'),
    emitTokenMoveEnd: record('token.move.end'),
  } as Record<string, unknown>, {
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
  default: { updateMap: vi.fn(), getMaps: vi.fn().mockResolvedValue([]), getMap: vi.fn() },
}));

vi.mock('@/services/api', () => {
  const client = new Proxy({}, { get: () => vi.fn().mockResolvedValue({}) });
  return { api: client, default: client };
});

import MapCanvas from '../MapCanvas';
import mapService from '@/services/map.service';
import { useWeatherStore } from '@/stores/weatherStore';
import { EDIT_SHELTERS_EVENT } from '../map/tools/useShelterTool';
import { useGameStore } from '@/stores/gameStore';

const SIDE = 10;
const GRID = 50;
const MAP_ID = '7d0f6c1e-5b8a-4c39-9d8e-2f1a3b4c5d6e';

function smallMap(extra: Partial<CampaignMap> = {}): CampaignMap {
  return {
    id: MAP_ID, campaignId: 'campaign-1', name: 'Yard', imageUrl: '/api/assets/maps/x',
    width: SIDE, height: SIDE, gridSize: GRID, tokens: [], wallSegments: [], lights: [],
    fogEnabled: true, lightingEnabled: false, globalIllumination: true, explorationEnabled: false,
    ...extra,
  } as unknown as CampaignMap;
}

/** Page position of the middle of square (col, row). */
const square = (col: number, row: number) => ({ clientX: col * GRID + GRID / 2 + 100, clientY: row * GRID + GRID / 2 + 50 });
function surface(): HTMLCanvasElement {
  const input = document.querySelector<HTMLCanvasElement>('canvas[class*="cursor-"]');
  if (!input) throw new Error('no input canvas');
  return input;
}
function drag(from: { clientX: number; clientY: number }, to: { clientX: number; clientY: number }) {
  mouse.down(surface(), from, 0);
  mouse.move(surface(), to, 1);
  mouse.up(surface(), to, 0);
}
const originalDivRect = HTMLDivElement.prototype.getBoundingClientRect;
const originalCanvasRect = HTMLCanvasElement.prototype.getBoundingClientRect;
const rect = () => ({ left: 100, top: 50, right: 900, bottom: 650, width: 800, height: 600, x: 100, y: 50, toJSON: () => ({}) }) as DOMRect;

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true, writable: true });
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
  HTMLDivElement.prototype.getBoundingClientRect = rect;
  HTMLCanvasElement.prototype.getBoundingClientRect = rect;
});

afterAll(() => {
  HTMLDivElement.prototype.getBoundingClientRect = originalDivRect;
  HTMLCanvasElement.prototype.getBoundingClientRect = originalCanvasRect;
});

beforeEach(() => {
  h.sent.length = 0;
  h.handlers.clear();
  updateMap.mockReset().mockResolvedValue({} as never);
  useWeatherStore.setState({ scene: { mapId: MAP_ID, weather: { kind: 'rain', wind: 0.5, direction: 180, density: 0.5 }, sheltered: [{ id: 'hut', x: 300, y: 300, width: 100, height: 100 }] } });
  useGameStore.getState().setTokens([]);
  h.set({ userRole: 'GM', currentMap: smallMap() });
});

const updateMap = vi.mocked(mapService.updateMap);
const saved = () => updateMap.mock.calls.map(([, , change]) => change.shelteredAreas?.map(({ x, y, width, height }) => [x, y, width, height]));
const edit = () => act(() => { window.dispatchEvent(new Event(EDIT_SHELTERS_EVENT)); });
const title = () => screen.queryAllByText('Sheltered areas').length > 0;

it('draws an area of whole squares beside the ones there are', async () => {
  render(<MapCanvas />);
  expect(title()).toBe(false);
  edit();
  expect(title()).toBe(true);
  drag(square(0, 0), square(2, 1));
  // Shown at once, before the server has answered.
  expect(useWeatherStore.getState().scene?.sheltered).toHaveLength(2);
  await waitFor(() => expect(saved()).toEqual([[[300, 300, 100, 100], [0, 0, 150, 100]]]));
});

it('takes an area away with a tap on it, and all of them with a second press', async () => {
  render(<MapCanvas />);
  edit();
  drag(square(6, 6), square(6, 6));
  await waitFor(() => expect(saved()).toEqual([[]]));
  act(() => useWeatherStore.setState((s) => ({ scene: s.scene && { ...s.scene, sheltered: [{ id: 'a', x: 0, y: 0, width: 50, height: 50 }] } })));
  fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
  expect(useWeatherStore.getState().scene?.sheltered).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm?' }));
  await waitFor(() => expect(saved()).toEqual([[], []]));
});

it('is put away by Escape and is a player\'s never', () => {
  const { unmount } = render(<MapCanvas />);
  edit();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(title()).toBe(false);
  unmount();
  h.set({ userRole: 'PLAYER' });
  render(<MapCanvas />);
  edit();
  drag(square(0, 0), square(2, 1));
  expect(updateMap).not.toHaveBeenCalled();
});

describe('From walls', () => {
  const house = (x: number): WallSegment[] => [[x, 50, x + 100, 50], [x + 100, 50, x + 100, 150], [x + 100, 150, x, 150], [x, 150, x, 50]]
    .map(([x1, y1, x2, y2], i) => ({ id: `${x}-${i}`, x1, y1, x2, y2, type: i === 0 ? 'door-open' : 'wall' }));
  const button = () => screen.getByRole('button', { name: 'From walls' });
  const open = (wallSegments: WallSegment[]) => {
    h.set({ currentMap: smallMap({ wallSegments }) });
    render(<MapCanvas />);
    edit();
  };
  const HUT = [300, 300, 100, 100];

  it('adds every closed room, says so, and takes that one press back', async () => {
    open([...house(50), ...house(250)]);
    fireEvent.click(button());
    expect(await screen.findByText('2 areas added.')).toBeInTheDocument();
    await waitFor(() => expect(saved()).toEqual([[HUT, [50, 50, 100, 100], [250, 50, 100, 100]]]));
    // An area tapped away since stays away.
    drag(square(1, 1), square(1, 1));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(saved().slice(1)).toEqual([[HUT, [250, 50, 100, 100]], [HUT]]));
    expect(screen.queryByText('2 areas added.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('adds nothing twice, and nothing where no room is closed', async () => {
    open(house(300).map((w) => ({ ...w, y1: w.y1 + 250, y2: w.y2 + 250 })));
    fireEvent.click(button());
    expect(await screen.findByText('Every closed room is sheltered already.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    cleanup();
    open(house(50).slice(1));
    fireEvent.click(button());
    expect(await screen.findByText('No closed rooms found.')).toBeInTheDocument();
    expect(updateMap).not.toHaveBeenCalled();
  });

  it('keeps the Undo of a press when the next one adds nothing', async () => {
    open([...house(50), ...house(250)]);
    fireEvent.click(button());
    await screen.findByText('2 areas added.');
    fireEvent.click(button());
    expect(await screen.findByText('Every closed room is sheltered already.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(saved().slice(-1)[0]).toEqual([HUT]));
  });

  it('names a room behind a secret door and adds it with a press of its own', async () => {
    open([...house(50), ...house(250).map((w, i) => (i === 0 ? { ...w, type: 'door-closed' as const, secret: true as const } : w))]);
    expect(screen.getByText(/^From walls adds an area for every room/)).toBeInTheDocument();
    fireEvent.click(button());
    expect(screen.getByRole('button', { name: 'Finding rooms' })).toBeDisabled();
    expect(await screen.findByText('1 area added. 1 room behind secret doors left out.')).toBeInTheDocument();
    await waitFor(() => expect(saved()).toEqual([[HUT, [50, 50, 100, 100]]]));
    fireEvent.click(screen.getByRole('button', { name: 'Add the room' }));
    await waitFor(() => expect(saved().slice(-1)[0]).toEqual([HUT, [50, 50, 100, 100], [250, 50, 100, 100]]));
    expect(screen.queryByRole('button', { name: 'Add the room' })).toBeNull();
  });

  it('says what players see of the dry ground where there is neither fog nor light', () => {
    open([]);
    expect(screen.queryByText(/they see where it stays dry/)).toBeNull();
    cleanup();
    h.set({ currentMap: smallMap({ fogEnabled: false }) });
    render(<MapCanvas />);
    edit();
    expect(screen.getByText(/they see where it stays dry/)).toBeInTheDocument();
  });

  it('is off without walls, and says why', () => {
    open([]);
    expect(button()).toBeDisabled();
    expect(screen.getByText('This map has no walls to find rooms by.')).toBeInTheDocument();
  });

  it.each(['PLAYER', 'SPECTATOR'])('is not there for a %s', (userRole) => {
    h.set({ userRole });
    open(house(50));
    expect(screen.queryByRole('button', { name: 'From walls' })).toBeNull();
  });
});

describe('the drawn weather', () => {
  const layer = () => document.querySelector('[data-weather]');
  it('is the scene\'s own, and nothing while there is none', () => {
    render(<MapCanvas />);
    expect(layer()).toHaveAttribute('data-weather', 'rain');
    act(() => useWeatherStore.setState((s) => ({ scene: s.scene && { ...s.scene, weather: { ...s.scene.weather, kind: 'none' } } })));
    expect(layer()).toBeNull();
    act(() => useWeatherStore.setState((s) => ({ scene: s.scene && { ...s.scene, mapId: 'another', weather: { ...s.scene.weather, kind: 'snow' } } })));
    expect(layer()).toBeNull();
  });
});
