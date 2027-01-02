/**
 * What a table that stays open keeps of the scenes it has left: nothing that
 * grows. Callbacks made in one render share what that render holds, so two
 * that are made anew at different times can hold each other's older renders
 * in a chain without an end, and with them every scene shown before: its
 * walls, its tokens, its lights. A game evening's table grew by about a
 * megabyte with each change of scene that way.
 */

import v8 from 'node:v8';
import vm from 'node:vm';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';
import type { CampaignMap, Token } from '@/types';
import type { WallSegment } from '@/types/walls';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = { userRole: 'GM' as string, currentMap: null as unknown };
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  const raw = {
    on(event: string, fn: (data: unknown) => void) {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)!.add(fn);
      return raw;
    },
    off(event: string, fn: (data: unknown) => void) { handlers.get(event)?.delete(fn); return raw; },
    emit: () => raw,
  };
  return {
    state, handlers, raw,
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    snapshot: () => version,
    set(patch: Partial<typeof state>) { Object.assign(state, patch); version += 1; listeners.forEach((l) => l()); },
  };
});

vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', async (original) => ({ ...(await original<object>()), useLinkedSpells: () => ({ linked: [], loading: false }) }));
vi.mock('@/contexts/ToastContext', () => { const toast = { showToast: () => undefined }; return { useToast: () => toast }; });
vi.mock('@/contexts/AuthContext', () => { const auth = { user: { id: 'me', displayName: 'Me' } }; return { useAuth: () => auth }; });
vi.mock('@/contexts/CampaignContext', async () => {
  const { useSyncExternalStore } = await import('react');
  const mapActions = (await import('@/test/viewedMapContext')).mapActionsFor(() => h.state.currentMap, () => undefined);
  const noop = () => undefined;
  const campaign = { id: 'campaign-1', name: 'Test', spiritLayerEnabled: false, characters: [], status: 'ACTIVE', playersMayDraw: true, memberships: [] };
  const hp = {};
  return {
    useOptionalCampaign: () => undefined,
    useCampaign: () => {
      useSyncExternalStore(h.subscribe, h.snapshot);
      return {
        currentMap: h.state.currentMap, viewedMap: h.state.currentMap, setCurrentMap: noop, ...mapActions, userRole: h.state.userRole, campaign,
        updateCampaignSpiritLayer: noop, gmViewBothPlanes: false, playerSpiritVisible: false, setPlayerSpiritVisible: noop,
        activeVibeEffect: null, updateVibe: noop, characterHpCache: hp,
      };
    },
  };
});
vi.mock('@/contexts/WebSocketContext', () => {
  // Plain functions that keep nothing they are called with: a mock that records its calls would hold the scenes itself.
  const nothing = () => () => undefined;
  const listen = (event: string) => (cb: (data: unknown) => void) => { h.raw.on(event, cb); };
  const own: Record<string, unknown> = {
    getSocket: () => h.raw,
    off: (event: string, cb: (data: unknown) => void) => { h.raw.off(event, cb); },
    onDrawingsState: listen('drawings:state'),
    onAreasState: listen('areas:state'),
  };
  const client = new Proxy(own, { get: (target, prop: string) => target[prop] ?? nothing });
  const value = { socket: client, joinedEpoch: 1, status: 'connected', reconnectCount: 0 };
  return { useWebSocket: () => value, useOptionalWebSocket: () => value };
});
vi.mock('@/services/map.service', () => ({ default: { updateMap: async () => ({}), getMaps: async () => [], getMap: async () => undefined } }));
vi.mock('@/services/api', () => { const client = new Proxy({}, { get: () => async () => ({}) }); return { api: client, default: client }; });

import MapCanvas from '../MapCanvas';
import { useGameStore } from '@/stores/gameStore';

v8.setFlagsFromString('--expose_gc');
const collect = vm.runInNewContext('gc') as () => void;
// The page's own code is not compiled for WeakRef; Node has it.
interface Weak { deref(): object | undefined }
const weak = (it: object): Weak => new (globalThis as unknown as { WeakRef: new (it: object) => Weak }).WeakRef(it);

const scene = (n: number) => {
  const tokens = [{ id: `t${n}`, name: `t${n}`, position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, conditions: [], metadata: {}, controlledBy: 'me' }] as unknown as Token[];
  const wallSegments = [{ id: `w${n}`, x1: 0, y1: 0, x2: 50, y2: 50, type: 'wall' }] as WallSegment[];
  const map = {
    id: `map-${n}`, campaignId: 'campaign-1', name: `Scene ${n}`, imageUrl: null, width: 20, height: 20, gridSize: 50, tokens, wallSegments,
    lights: [{ id: `l${n}`, x: 100, y: 100, brightRadius: 2, dimRadius: 4, color: '#ffffff', intensity: 1, enabled: true }],
    fogEnabled: true, lightingEnabled: true, globalIllumination: false, explorationEnabled: false,
  } as unknown as CampaignMap;
  const area = {
    id: `a${n}`, authorId: 'me', audience: 'ALL', shape: 'sphere', anchorX: 500, anchorY: 500, angle: 0, sizeFt: 20, widthFt: null, exact: false, element: 'dark', animated: false,
    label: 'Darkness', spellId: null, followTokenId: null, remainingRounds: null, effect: 'darkness', damage: null, damageType: null, saveAbility: null, saveDc: null,
    blocksSight: false, blocksMovement: false, difficultTerrain: true, movementCost: null, damageWhen: 'enter', kind: 'area', hiddenFromPlayers: false, createdAt: '2026-12-19T00:00:00.000Z',
  };
  return { map, tokens, area, drawing: { id: `d${n}`, authorId: 'them', audience: 'ALL', layer: 'MARKUP', kind: 'line', color: '#d94f3d', fillColor: null, width: 4, rotation: 0, sortKey: 0, points: [[11, 13], [123, 77]], text: null, createdAt: '2026-10-27T10:00:00.000Z' } };
};

beforeAll(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});
beforeEach(() => {
  h.handlers.clear();
  useGameStore.getState().clearGameState();
});

/** As the table changes scene: the map first, its tokens, its drawings and its spell areas each in a render of their own. */
async function show(n: number, held: Array<Record<'map' | 'walls' | 'tokens' | 'drawing' | 'area', Weak>>) {
  const s = scene(n);
  held.push({ map: weak(s.map), walls: weak(s.map.wallSegments!), tokens: weak(s.tokens[0]), drawing: weak(s.drawing), area: weak(s.area) });
  await act(async () => { h.set({ currentMap: s.map }); });
  await act(async () => { useGameStore.getState().setTokens(s.tokens, s.map.id); });
  await act(async () => { h.handlers.get('drawings:state')?.forEach((fn) => fn({ mapId: s.map.id, drawings: [s.drawing] })); });
  await act(async () => { h.handlers.get('areas:state')?.forEach((fn) => fn({ mapId: s.map.id, areas: [s.area] })); });
  // A token is put down, as it is on a scene in play.
  await act(async () => { useGameStore.getState().applyTokenMove(s.tokens[0].id, { x: 2, y: 2 }); });
}

describe.each(['GM', 'PLAYER'])('a table that goes through scene after scene (%s)', (role) => {
  it('lets go of the scenes it has left', async () => {
    const held: Parameters<typeof show>[1] = [];
    h.set({ userRole: role, currentMap: scene(0).map });
    const { container } = render(<MapCanvas />);
    for (let n = 1; n <= 12; n++) await show(n, held);
    for (let i = 0; i < 4; i++) { await new Promise((r) => { setTimeout(r, 30); }); collect(); }

    expect(container.querySelector('canvas')).not.toBeNull();
    // The scene on screen and the one or two React still has the work of; before, it was all twelve.
    const kept = (what: 'map' | 'walls' | 'tokens' | 'drawing' | 'area') => held.filter((s) => s[what].deref()).length;
    for (const what of ['map', 'walls', 'tokens', 'drawing', 'area'] as const) expect(kept(what), what).toBeLessThanOrEqual(3);
  });
});
