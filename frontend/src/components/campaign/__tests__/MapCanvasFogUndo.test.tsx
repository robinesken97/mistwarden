// Added for Mistwarden on 2026-12-06.
/**
 * The GM's fog undo and redo: a step is the squares one gesture changed on
 * this page, undo sends the opposite for those squares only and redo sends
 * them again, never the whole grid, so a change made meanwhile by the tools
 * or another device stands. The keys follow the armed tool: the fog tool's go
 * to the fog history, every other tool's to the walls'.
 *
 * The stand-ins are those of MapCanvasFogSends.test.tsx, on a 10 by 10 map
 * of 50-pixel squares. The view starts at 100% with no pan, so page pixel
 * (x + 100, y + 50) is map pixel (x, y).
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { render, act, fireEvent, within } from '@testing-library/react';
import type { CampaignMap } from '@/types';
import type { FogOperation } from '@/types/walls';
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

import MapCanvas from '../MapCanvas';
import { gmMode, gmCard, pressMenu, pressMore } from '@/test/railCards';
import { useGameStore } from '@/stores/gameStore';

const SIDE = 10;
const GRID = 50;
const CELLS = SIDE * SIDE;
const MAP_ID = '7d0f6c1e-5b8a-4c39-9d8e-2f1a3b4c5d6e';
const OTHER_MAP_ID = '0c9f3a1e-5b8a-4c39-9d8e-2f1a3b4c5d6f';

function smallMap(extra: Partial<CampaignMap> = {}): CampaignMap {
  return {
    id: MAP_ID, campaignId: 'campaign-1', name: 'Yard', imageUrl: '/api/assets/maps/x',
    width: SIDE, height: SIDE, gridSize: GRID, tokens: [], wallSegments: [], lights: [],
    fogEnabled: true, lightingEnabled: false, globalIllumination: true, explorationEnabled: false,
    ...extra,
  } as unknown as CampaignMap;
}

type Sent = { mapId: string; operation: FogOperation };
const fogSent = () => h.sent.filter(([e]) => e === 'fog:operation').map(([, p]) => p as Sent);
function fire(event: string, payload: unknown) {
  act(() => { h.handlers.get(event)?.forEach((fn) => (fn as (data: unknown) => void)(payload)); });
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
const ctrl = (key: string, shiftKey = false) => fireEvent.keyDown(document.body, { key, ctrlKey: true, shiftKey });
const fogButton = (name: string) => within(gmCard()).getByRole('button', { name });
/** The grid as the server sends it to the GM, with `revealed` squares open. */
function sendFog(revealed: number[], mapId = MAP_ID) {
  const cells = new Array<boolean>(CELLS).fill(false);
  for (const c of revealed) cells[c] = true;
  fire('fog:updated', { mapId, fogState: { fogCols: SIDE, fogRows: SIDE, cellPx: GRID, revealed: cells } });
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
  useGameStore.getState().setTokens([]);
  h.set({ userRole: 'GM', currentMap: smallMap() });
});

/** Open the map with squares 0 and 1 already revealed, and take up the fog tool. */
function shown(mode: 'Reveal' | 'Hide') {
  render(<MapCanvas />);
  sendFog([0, 1]);
  gmMode('Fog', mode);
}

describe('fog undo and redo', () => {
  it('takes back only the squares the box changed, and redoes them', () => {
    shown('Reveal');
    // Squares 0 to 3 of the top row; 0 and 1 were open already.
    drag(square(0, 0), square(3, 0));
    expect(fogSent().map((s) => s.operation)).toEqual([{ op: 'reveal', cells: [0, 1, 2, 3] }]);

    h.sent.length = 0;
    fireEvent.click(fogButton('Undo'));
    expect(fogSent()).toEqual([{ mapId: MAP_ID, operation: { op: 'hide', cells: [2, 3] } }]);

    h.sent.length = 0;
    fireEvent.click(fogButton('Redo'));
    expect(fogSent()).toEqual([{ mapId: MAP_ID, operation: { op: 'reveal', cells: [2, 3] } }]);
  });

  it('takes back Reveal all as the squares it opened, never hide_all', () => {
    shown('Reveal');
    // Behind More and asked twice.
    pressMore('Reveal all', gmCard());
    pressMenu('Press again to reveal all.');
    expect(fogSent().map((s) => s.operation)).toEqual([{ op: 'reveal_all' }]);

    h.sent.length = 0;
    ctrl('z');
    const ops = fogSent().map((s) => s.operation);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toEqual({ op: 'hide', cells: Array.from({ length: CELLS - 2 }, (_, i) => i + 2) });
  });

  it('sends the same squares after a change from elsewhere, leaving that change standing', () => {
    shown('Hide');
    drag(square(0, 0), square(1, 0));
    // Another device opens square 50 meanwhile.
    sendFog([50]);
    h.sent.length = 0;
    ctrl('z');
    expect(fogSent()).toEqual([{ mapId: MAP_ID, operation: { op: 'reveal', cells: [0, 1] } }]);
  });

  it('redoes with Ctrl+Shift+Z and Ctrl+Y, and ignores a held key', () => {
    shown('Reveal');
    drag(square(5, 5), square(5, 5));
    ctrl('z');
    h.sent.length = 0;
    ctrl('Z', true);
    expect(fogSent().map((s) => s.operation)).toEqual([{ op: 'reveal', cells: [55] }]);
    ctrl('z');
    h.sent.length = 0;
    ctrl('y');
    expect(fogSent().map((s) => s.operation)).toEqual([{ op: 'reveal', cells: [55] }]);
    h.sent.length = 0;
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, repeat: true });
    expect(fogSent()).toEqual([]);
  });

  // Campaign settings over the table make it inert: its keys stand aside.
  it('takes no key while the table is inert', () => {
    shown('Reveal');
    drag(square(5, 5), square(5, 5));
    const table = document.body.firstElementChild!;
    table.setAttribute('inert', '');
    h.sent.length = 0;
    ctrl('z');
    expect(fogSent()).toEqual([]);

    table.removeAttribute('inert');
    ctrl('z');
    expect(fogSent().map((s) => s.operation)).toEqual([{ op: 'hide', cells: [55] }]);
  });

  it('makes no step of a box that changed nothing', () => {
    shown('Reveal');
    drag(square(0, 0), square(1, 0));
    expect(fogButton('Undo')).toBeDisabled();
  });

  it('leaves the keys to the walls while the wall tool is armed', () => {
    shown('Reveal');
    drag(square(4, 4), square(4, 4));
    gmMode('Walls', 'Draw');
    h.sent.length = 0;
    ctrl('z');
    expect(fogSent()).toEqual([]);
  });

  it('forgets every step on a map switch', () => {
    shown('Reveal');
    drag(square(4, 4), square(4, 4));
    expect(fogButton('Undo')).toBeEnabled();
    act(() => h.set({ currentMap: smallMap({ id: OTHER_MAP_ID }) }));
    sendFog([], OTHER_MAP_ID);
    gmMode('Fog', 'Reveal');
    expect(fogButton('Undo')).toBeDisabled();
    h.sent.length = 0;
    ctrl('z');
    expect(fogSent()).toEqual([]);
  });
});
