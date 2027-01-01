/**
 * The GM's own view (map/gmView.ts): Markers hides the GM's wall lines and
 * light icons, unless a wall or light tool is up; Lighting preview draws the
 * map as its lights fall, under the tokens, without a viewer, so nothing is
 * explored; the fog tint is its own switch. The View menu's switches send
 * nothing. A player's screen does none of it.
 *
 * The stand-ins are those of MapCanvasLayerFault.test.tsx.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import { render, act, fireEvent, screen, within } from '@testing-library/react';
import type { CampaignMap, Token } from '@/types';
import { recordDrawing, nextFrame, pictures } from '@/test/recordingCanvas';
import { gmMode, switchOf, turn } from '@/test/railCards';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = {
    userRole: 'GM' as string,
    currentMap: null as unknown,
    /** The GM has this map open to prepare while the table is on another. */
    preparing: false,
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
    // The token card's senses (tokenCard/SensesSlot) read the map's scale where a campaign is there; 5 ft here.
    useOptionalCampaign: () => undefined,
    useCampaign: () => {
      useSyncExternalStore(h.subscribe, h.snapshot);
      return {
        currentMap: h.state.preparing ? { id: 'map-table' } : h.state.currentMap,
        viewedMap: h.state.currentMap,
        isPreparing: h.state.preparing,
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
        activeAtmosphereEffect: null,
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
  default: { updateMap: vi.fn().mockResolvedValue({}), getMaps: vi.fn().mockResolvedValue([]), getMap: vi.fn() },
}));

vi.mock('@/services/api', () => {
  const client = new Proxy({}, { get: () => vi.fn().mockResolvedValue({}) });
  return { api: client, default: client };
});

vi.mock('../map/layers/drawWalls', async (original) => {
  const real = await original<typeof import('../map/layers/drawWalls')>();
  return { ...real, drawWalls: vi.fn(real.drawWalls) };
});
vi.mock('../map/layers/drawLights', async (original) => {
  const real = await original<typeof import('../map/layers/drawLights')>();
  return { ...real, drawLightIcons: vi.fn(real.drawLightIcons), drawDynamicLighting: vi.fn() };
});
vi.mock('../map/layers/drawTokens', async (original) => {
  const real = await original<typeof import('../map/layers/drawTokens')>();
  return { ...real, drawTokens: vi.fn(real.drawTokens) };
});
vi.mock('../map/layers/drawFog', async (original) => {
  const real = await original<typeof import('../map/layers/drawFog')>();
  return { ...real, drawFog: vi.fn(real.drawFog) };
});

import MapCanvas from '../MapCanvas';
import { drawWalls } from '../map/layers/drawWalls';
import { drawDynamicLighting, drawLightIcons } from '../map/layers/drawLights';
import { drawFog } from '../map/layers/drawFog';
import { drawTokens } from '../map/layers/drawTokens';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useGameStore } from '@/stores/gameStore';

/** A 20 by 20 map of 50 pixel squares: 1,000 by 1,000 map pixels. */
function mapWith(extra: Partial<CampaignMap> = {}): CampaignMap {
  return {
    id: 'map-a',
    campaignId: 'campaign-1',
    name: 'Map A',
    imageUrl: '/api/assets/maps/x',
    width: 20,
    height: 20,
    gridSize: 50,
    tokens: [],
    wallSegments: [],
    lights: [],
    fogEnabled: false,
    lightingEnabled: false,
    globalIllumination: true,
    explorationEnabled: false,
    ...extra,
  } as unknown as CampaignMap;
}

function token(id: string, name: string, x: number, y: number): Token {
  return {
    id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 },
    layer: 'token', visible: true, type: 'npc', conditions: [],
  } as unknown as Token;
}


/** A wall, a door and a light, on a lit map that remembers explored ground. */
const MARKED: Partial<CampaignMap> = {
  wallSegments: [
    { id: 'w1', x1: 100, y1: 100, x2: 300, y2: 100, type: 'wall' },
    { id: 'd1', x1: 300, y1: 100, x2: 350, y2: 100, type: 'door-closed' },
  ],
  lights: [{ id: 'l1', x: 500, y: 500, brightRadius: 2, dimRadius: 4, color: '#ffcc66', enabled: true }],
  lightingEnabled: true,
  explorationEnabled: true,
} as unknown as Partial<CampaignMap>;

/** The container's size, as the layout gives it. */
const container = { width: 800, height: 600 };

class StillResizeObserver {
  observe() { return undefined; }
  unobserve() { return undefined; }
  disconnect() { return undefined; }
}

function stillMatchMedia(query: string): MediaQueryList {
  return {
    matches: false, media: query, onchange: null,
    addEventListener: () => undefined, removeEventListener: () => undefined,
    addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false,
  } as unknown as MediaQueryList;
}

const originalDivRect = HTMLDivElement.prototype.getBoundingClientRect;
const originalCanvasRect = HTMLCanvasElement.prototype.getBoundingClientRect;
const rect = () =>
  ({ left: 100, top: 50, right: 100 + container.width, bottom: 50 + container.height, width: container.width, height: container.height, x: 100, y: 50, toJSON: () => ({}) }) as DOMRect;

beforeAll(() => {
  Object.defineProperty(window, 'ResizeObserver', { value: StillResizeObserver, configurable: true });
  Object.defineProperty(window, 'matchMedia', { value: stillMatchMedia, configurable: true, writable: true });
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true, writable: true });
  HTMLDivElement.prototype.getBoundingClientRect = rect;
  HTMLCanvasElement.prototype.getBoundingClientRect = rect;
});

afterAll(() => {
  HTMLDivElement.prototype.getBoundingClientRect = originalDivRect;
  HTMLCanvasElement.prototype.getBoundingClientRect = originalCanvasRect;
});

recordDrawing();

beforeEach(() => {
  window.localStorage.clear();
  h.sent.length = 0;
  h.handlers.clear();
  useGameStore.getState().setTokens([]);
  h.set({ userRole: 'GM', currentMap: mapWith(MARKED), preparing: false });
});

afterEach(() => {
  vi.mocked(drawWalls).mockClear();
  vi.mocked(drawLightIcons).mockClear();
  vi.mocked(drawDynamicLighting).mockClear();
  vi.mocked(drawFog).mockClear();
  vi.mocked(drawTokens).mockClear();
});

const rail = () => screen.getByRole('navigation', { name: 'Map tools' });
function openGrid() {
  fireEvent.click(within(rail()).getByRole('button', { name: 'Grid' }));
  return screen.getByRole('group', { name: 'Grid' });
}
/** Open the top bar's View menu (the eye), which the map portals into the bar's place. */
let slot: HTMLElement;
beforeEach(() => {
  slot = document.body.appendChild(document.createElement('div'));
  useTableChrome.setState({ asPlayerSlot: slot });
});
afterEach(() => {
  useTableChrome.setState({ asPlayerSlot: null });
  slot.remove();
});
function openView() {
  fireEvent.click(within(slot).getByRole('button', { name: 'View' }));
  return screen.getByRole('group', { name: 'View' });
}
const last = <T,>(calls: T[]): T => calls[calls.length - 1];
const lastWalls = () => last(vi.mocked(drawWalls).mock.calls)[1];

async function shown(...tokens: Token[]) {
  render(<MapCanvas />);
  act(() => { useGameStore.getState().setTokens(tokens); });
  pictures.find((p) => p.src === '/api/assets/maps/x?size=4096')!.load();
  await nextFrame();
}

describe('Markers', () => {
  it('are hidden by default: no wall lines but the doors, and no light icons', async () => {
    await shown();
    expect(lastWalls()).toMatchObject({ isGM: true, showMarkers: false });
    expect(drawLightIcons).not.toHaveBeenCalled();
  });

  it('turned on, show every wall line and the light icons', async () => {
    window.localStorage.setItem('mistwarden.gmMarkers', 'on');
    await shown();
    expect(lastWalls()).toMatchObject({ isGM: true, showMarkers: true });
    expect(drawLightIcons).toHaveBeenCalled();
  });

  it('show anyway while a wall tool is up, which must show what it edits', async () => {
    await shown();
    gmMode('Walls', 'Select');
    await nextFrame();
    expect(lastWalls()).toMatchObject({ showMarkers: true, showEndpoints: true });
  });

  it('show anyway while a light tool is up', async () => {
    await shown();
    expect(drawLightIcons).not.toHaveBeenCalled();
    gmMode('Lights', 'Select');
    await nextFrame();
    expect(drawLightIcons).toHaveBeenCalled();
  });

  it('turn on and off from the View menu and with W, on this device', async () => {
    await shown();
    turn('Markers', true, openView());
    await nextFrame();
    expect(window.localStorage.getItem('mistwarden.gmMarkers')).toBe('on');
    expect(lastWalls()).toMatchObject({ showMarkers: true });
    fireEvent.keyDown(document, { key: 'Escape' });
    // As after a click on the map: its focus stop has the keyboard.
    const map = screen.getByRole('application', { name: 'Map' });
    map.focus();
    fireEvent.keyDown(map, { key: 'w' });
    await nextFrame();
    expect(window.localStorage.getItem('mistwarden.gmMarkers')).toBe('off');
    expect(lastWalls()).toMatchObject({ showMarkers: false });
  });
});

describe('Lighting preview', () => {
  const terrain = () => document.querySelectorAll('canvas')[0];

  it('is off by default: the DM sees the fog tint and no darkness', async () => {
    h.set({ currentMap: mapWith({ ...MARKED, fogEnabled: true }) });
    await shown(token('tok-a', 'A', 5, 5));
    expect(drawDynamicLighting).not.toHaveBeenCalled();
    expect(vi.mocked(drawFog).mock.calls.some(([, state]) => state.isGM)).toBe(true);
  });

  // Mistwarden: the fog tint is its own switch (the View menu), over the preview too.
  it('draws the map as its lights fall, under the tokens, through no viewer, with the fog tint only as its own switch says, and explores nothing', async () => {
    h.set({ currentMap: mapWith({ ...MARKED, fogEnabled: true }) });
    await shown(token('tok-a', 'A', 5, 5));
    turn('Lighting preview', true, openView());
    await nextFrame();
    expect(window.localStorage.getItem('mistwarden.gmLightingPreview')).toBe('on');
    const [ctx, state] = last(vi.mocked(drawDynamicLighting).mock.calls);
    // On the terrain layer, so the token layer above it is drawn over the dark.
    expect(ctx.canvas).toBe(terrain());
    expect(state.myTokens).toEqual([]);
    expect(state.tokenVision).toEqual([]);
    expect(state.explored).toBeNull();
    expect(state.gmPreview).toBe(true);
    expect(state.tokenSight).toHaveLength(1);
    expect(state.tokenSight[0].poly.points).toEqual([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }, { x: 0, y: 1000 }]);
    expect(state.enabledLights.map((l) => l.id)).toEqual(['l1']);
    vi.mocked(drawFog).mockClear();
    act(() => { useGameStore.getState().setTokens([token('tok-a', 'A', 6, 5)]); });
    await nextFrame();
    expect(vi.mocked(drawFog).mock.calls.some(([, s]) => s.isGM)).toBe(true);
    vi.mocked(drawFog).mockClear();
    act(() => { window.localStorage.setItem('mistwarden.gmFogTint', 'off'); window.dispatchEvent(new Event('mistwarden:gmview')); });
    act(() => { useGameStore.getState().setTokens([token('tok-a', 'A', 5, 5)]); });
    await nextFrame();
    expect(vi.mocked(drawFog).mock.calls.some(([, s]) => s.isGM)).toBe(false);
    expect(h.sent.filter(([event]) => event === 'exploration:reveal')).toEqual([]);
  });

  it('does nothing on a map without lighting, though turned on here: the fog tint is back', async () => {
    window.localStorage.setItem('mistwarden.gmLightingPreview', 'on');
    h.set({ currentMap: mapWith({ ...MARKED, lightingEnabled: false, fogEnabled: true }) });
    await shown(token('tok-a', 'A', 5, 5));
    expect(drawDynamicLighting).not.toHaveBeenCalled();
    expect(vi.mocked(drawFog).mock.calls.some(([, state]) => state.isGM)).toBe(true);
  });

  // A player is sent a carried light only with its token: visible, on the
  // material plane. The preview counts those, with no viewer to see them.
  it('counts the lights tokens carry, but not one on a hidden token', async () => {
    window.localStorage.setItem('mistwarden.gmLightingPreview', 'on');
    const torch = { brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };
    const bearer = { ...token('bearer', 'Bearer', 2, 2), light: torch } as Token;
    const hidden = { ...token('sneak', 'Sneak', 9, 9), light: torch, visible: false } as Token;
    await shown(bearer, hidden);
    const [, state] = last(vi.mocked(drawDynamicLighting).mock.calls);
    expect(state.gmPreview).toBe(true);
    expect(state.enabledLights.map((l) => l.id)).toEqual(['l1', 'carried:bearer']);
    expect(state.lightVision).toHaveLength(2);
  });

  // Open to prepare: Player Preview is off there, these two are not.
  it('and Markers work on a map open to prepare', async () => {
    h.set({ preparing: true });
    await shown(token('tok-a', 'A', 5, 5));
    const view = openView();
    turn('Lighting preview', true, view);
    turn('Markers', true, view);
    await nextFrame();
    const [ctx, state] = last(vi.mocked(drawDynamicLighting).mock.calls);
    expect(ctx.canvas).toBe(terrain());
    expect(state).toMatchObject({ myTokens: [], gmPreview: true, explored: null });
    expect(lastWalls()).toMatchObject({ isGM: true, showMarkers: true });
    expect(drawLightIcons).toHaveBeenCalled();
    expect(h.sent.filter(([event]) => event === 'exploration:reveal')).toEqual([]);
  });

  it('is offered only on a lit map', async () => {
    h.set({ currentMap: mapWith({ ...MARKED, lightingEnabled: false }) });
    await shown();
    const view = openView();
    expect(switchOf('Markers', view)).toBeInTheDocument();
    expect(within(view).queryByRole('switch', { name: 'Lighting preview' })).toBeNull();
  });

  // Neither is about the grid.
  it('and Markers are not on the Grid card', async () => {
    await shown();
    const grid = openGrid();
    expect(switchOf('Grid', grid)).toBeInTheDocument();
    for (const name of ['Markers', 'Lighting preview']) expect(within(grid).queryByRole('switch', { name })).toBeNull();
  });

  // Flames are made from the lights handed to drawDynamicLighting alone, so one left out here makes none.
  it.each([
    ['a wall hides: none, so no flame', [{ id: 'w1', x1: 500, y1: 0, x2: 500, y2: 1000, type: 'wall' }], ['carried:tok-me']],
    ['they see: it shines', [], ['carried:tok-me', 'carried:sneak']],
  ])('hands a player the light of a bearer %s', async (_, walls, lights) => {
    h.set({ userRole: 'PLAYER', currentMap: mapWith({ lightingEnabled: true, globalIllumination: false, wallSegments: walls as unknown as CampaignMap['wallSegments'] }) });
    const torch = { brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };
    const mine = { ...token('tok-me', 'Me', 5, 5), controlledBy: 'me', light: torch } as Token;
    const sneak = { ...token('sneak', 'Sneak', 15, 5), light: torch } as Token;
    await shown(mine, sneak);
    const [, state] = last(vi.mocked(drawDynamicLighting).mock.calls);
    expect(state.enabledLights.map((l) => l.id)).toEqual(lights);
  });

  it('changes nothing on a player\'s screen, nor do Markers', async () => {
    window.localStorage.setItem('mistwarden.gmLightingPreview', 'on');
    window.localStorage.setItem('mistwarden.gmMarkers', 'on');
    h.set({ userRole: 'PLAYER' });
    const mine = { ...token('tok-me', 'Me', 5, 5), controlledBy: 'me' } as Token;
    await shown(mine);
    const grid = openGrid();
    expect(within(grid).queryByRole('switch', { name: 'Markers' })).toBeNull();
    expect(within(grid).queryByRole('switch', { name: 'Lighting preview' })).toBeNull();
    const [ctx, state] = last(vi.mocked(drawDynamicLighting).mock.calls);
    expect(ctx.canvas).not.toBe(terrain());
    expect(state.myTokens.map((t) => t.id)).toEqual(['tok-me']);
    expect(state.gmPreview).toBeUndefined();
    expect(lastWalls()).toMatchObject({ isGM: false });
  });
});

describe('the View menu\'s switches', () => {
  const eye = () => within(slot).getByRole('button', { name: 'View' });
  const dot = () => within(slot).queryByTestId('menu-dot');
  const list = () => screen.getByRole('group', { name: 'View' });
  const drawnIds = () => last(vi.mocked(drawTokens).mock.calls)[1].tokens.map((t: Token) => t.id);

  it('send nothing to anyone, explore nothing, and keep the list open', async () => {
    h.set({ currentMap: mapWith({ ...MARKED, fogEnabled: true }) });
    await shown(token('tok-a', 'A', 5, 5));
    const before = h.sent.length;
    fireEvent.click(eye());
    for (const [name, on] of [['Fog tint', false], ['Lighting preview', true], ['Hidden tokens', false], ['Markers', true],
      ['Fog tint', true], ['Lighting preview', false], ['Hidden tokens', true], ['Markers', false]] as const) {
      turn(name, on, list());
      await nextFrame();
    }
    expect(list()).toBeInTheDocument();
    expect(h.sent.slice(before)).toEqual([]);
  });

  it('Hidden tokens off take hidden tokens from the drawing and the selection, and mark the eye', async () => {
    const hidden = { ...token('sneak', 'Sneak', 9, 9), visible: false } as Token;
    await shown(token('tok-a', 'A', 5, 5), hidden);
    expect(drawnIds()).toEqual(['tok-a', 'sneak']);
    expect(dot()).toBeNull();
    act(() => { useGameStore.getState().selectTokens(['tok-a', 'sneak']); });
    fireEvent.click(eye());
    turn('Hidden tokens', false, list());
    await nextFrame();
    expect(window.localStorage.getItem('mistwarden.gmHiddenTokens')).toBe('off');
    expect(drawnIds()).toEqual(['tok-a']);
    expect([...useGameStore.getState().selectedTokenIds]).toEqual(['tok-a']);
    expect(dot()).not.toBeNull();
    turn('Hidden tokens', true, list());
    await nextFrame();
    expect(drawnIds()).toEqual(['tok-a', 'sneak']);
    expect(dot()).toBeNull();
  });

  it('Fog tint off takes the tint from the DM\'s fog, and marks the eye', async () => {
    h.set({ currentMap: mapWith({ ...MARKED, fogEnabled: true }) });
    await shown(token('tok-a', 'A', 5, 5));
    expect(vi.mocked(drawFog).mock.calls.some(([, s]) => s.isGM)).toBe(true);
    fireEvent.click(eye());
    turn('Fog tint', false, list());
    vi.mocked(drawFog).mockClear();
    act(() => { useGameStore.getState().setTokens([token('tok-a', 'A', 6, 5)]); });
    await nextFrame();
    expect(vi.mocked(drawFog).mock.calls.some(([, s]) => s.isGM)).toBe(false);
    expect(dot()).not.toBeNull();
  });
});
