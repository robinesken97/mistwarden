/**
 * The tapped spell area's card on the map: Delete only where the member may erase the area (`mapAreas.mayErase`), and what Move's armed
 * look does to the card on the real MapCanvas. Same stand-ins as MapCanvasTouch.test.tsx, with the area events and the move ask answered.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import type { CampaignMap } from '@/types';
import type { MapArea } from '@/types/areas';
import { contact } from '@/test/pointer';
import { recordDrawing, nextFrame, pictures } from '@/test/recordingCanvas';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = {
    userRole: 'GM' as string,
    currentMap: null as unknown,
    status: 'ACTIVE' as string,
    playersMayDraw: false,
    memberships: [] as Array<{ userId: string; role: string; user: { displayName: string } }>,
    characters: [] as Array<{ id: string; userId: string; name: string }>,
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
    fireTrigger: vi.fn(),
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
  const campaign = {
    id: 'campaign-1', name: 'Test', spiritLayerEnabled: false,
    get status() { return h.state.status; },
    get playersMayDraw() { return h.state.playersMayDraw; },
    get memberships() { return h.state.memberships; },
    get characters() { return h.state.characters; },
  };
  return {
    // The token card's senses (tokenCard/SensesSlot) read the map's scale where a campaign is there; 5 ft here.
    useOptionalCampaign: () => undefined,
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
    onMapChanged: (cb: (data: never) => void) => { h.raw.on('map.changed', cb); },
    off: (event: string, cb: (data: never) => void) => { h.raw.off(event, cb); },
    emitTokenMoveStart: record('token.move.start'),
    emitTokenMove: record('token.move'),
    emitTokenMoveEnd: record('token.move.end'),
    emitMapPing: record('map.ping'),
    fireTrigger: (payload: unknown) => h.fireTrigger(payload),
    // Drawings are sent with an acknowledgement, which these give at once.
    addArea: (payload: unknown) => { h.sent.push(['area:add', payload]); return Promise.resolve({ ok: true }); },
    addDrawing: (payload: unknown) => { h.sent.push(['drawing:add', payload]); return Promise.resolve({ ok: true, id: 'drawing-1' }); },
    onAreasState: (cb: (data: never) => void) => { h.raw.on('areas:state', cb); },
    moveArea: (payload: unknown) => { h.sent.push(['area.move', payload]); return Promise.resolve({ ok: true, moved: false, reach: { feet: 30, cost: 'bonus' }, result: { to: { x: 0, y: 0 }, anchor: { x: 0, y: 0 }, movedFt: 15, rammed: null, stoppedBy: null } }); },
    removeDrawing: (payload: unknown) => { h.sent.push(['drawing:remove', payload]); return Promise.resolve({ ok: true }); },
  } as Record<string, unknown>, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return () => () => undefined;
    },
  });
  return {
    useWebSocket: () => {
      useSyncExternalStore(h.subscribe, h.snapshot);
      return { socket: client, joinedEpoch: 1, status: 'connected', reconnectCount: 0 };
    },
    useOptionalWebSocket: () => ({ socket: client }),
  };
});

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me', displayName: 'Me' } }),
}));

const punched = vi.hoisted(() => [] as CanvasRenderingContext2D[]);
vi.mock('../map/layers/drawFog', async (original) => {
  const real = await original<typeof import('../map/layers/drawFog')>();
  return { ...real, punchOutFog: (...args: Parameters<typeof real.punchOutFog>) => { punched.push(args[0]); real.punchOutFog(...args); } };
});

vi.mock('@/services/map.service', () => ({
  default: { updateMap: vi.fn().mockResolvedValue({}), getMaps: vi.fn().mockResolvedValue([]), getMap: vi.fn() },
}));

vi.mock('@/services/api', () => {
  const client = new Proxy({}, { get: () => vi.fn().mockResolvedValue({}) });
  return { api: client, default: client };
});

import MapCanvas from '../MapCanvas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { cancelTargets, chooseTargets } from '@/stores/targetStore';

function mapWith(): CampaignMap {
  return {
    id: 'map-a', campaignId: 'campaign-1', name: 'Map A', imageUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, feetPerSquare: 5,
    diagonalRule: 'flat', tokens: [], wallSegments: [], lights: [], fogEnabled: false, lightingEnabled: false, globalIllumination: true, explorationEnabled: false,
  } as unknown as CampaignMap;
}

/** A sphere of 20 ft (a 4-square circle) at map pixel (500, 500), placed by `authorId`. */
const area = (authorId: string): MapArea => ({
  id: 'area-1', authorId, audience: 'ALL', shape: 'sphere', anchorX: 500, anchorY: 500, angle: 0, sizeFt: 20, widthFt: null, exact: false, element: 'fire', animated: false,
  label: 'Flaming Sphere', spellId: null, followTokenId: null, remainingRounds: null, effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null,
  blocksSight: false, blocksMovement: false, difficultTerrain: false, movementCost: null, damageWhen: 'enter', concentrationOf: null, kind: 'area', triggerFiresOn: null,
  triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null,
  storedSpellLevel: null, glyphSlotLevel: null, createdAt: '2026-12-19T00:00:00.000Z',
} as MapArea);

function surface(): HTMLCanvasElement {
  const input = document.querySelector<HTMLCanvasElement>('canvas[class*="cursor-"]');
  if (!input) throw new Error('no input canvas');
  return input;
}

function fire(event: string, payload: unknown) {
  act(() => { h.handlers.get(event)?.forEach((fn) => (fn as (data: unknown) => void)(payload)); });
}

/** A finger's tap on the middle of the area. */
function tapArea(at = { clientX: 500, clientY: 500 }) {
  const finger = contact('touch', 1);
  finger.down(surface(), at);
  finger.up(surface(), at);
  finger.leave(surface());
}

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});

let asPlayerSlot: HTMLElement;
afterEach(() => {
  useTableChrome.setState({ asPlayerSlot: null });
  asPlayerSlot.remove();
});
beforeEach(() => {
  asPlayerSlot = document.body.appendChild(document.createElement('div'));
  useTableChrome.setState({ asPlayerSlot });
  h.handlers.clear();
  h.sent.length = 0;
  useGameStore.getState().setTokens([]);
});

/** The map, the area delivered as the server sends it, and a tap on it. */
function tapped(role: string, authorId: string) {
  h.set({ userRole: role, currentMap: mapWith(), status: 'ACTIVE', memberships: [], characters: [] });
  render(<MapCanvas />);
  fire('areas:state', { mapId: 'map-a', areas: [area(authorId)] });
  tapArea();
}

describe('the tapped area card on the map', () => {
  it('gives the GM Delete area for any area', () => {
    tapped('GM', 'someone-else');
    expect(screen.getByRole('dialog', { name: 'Spell area' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete area' })).toBeTruthy();
  });

  it('gives a player Delete area for their own area only', () => {
    tapped('PLAYER', 'me');
    expect(screen.getByRole('button', { name: 'Delete area' })).toBeTruthy();
  });

  it('opens no card for another\'s area that a player\'s fog covers, and theirs for their own', () => {
    const fogged = (authorId: string) => {
      h.set({ userRole: 'PLAYER', currentMap: { ...mapWith(), fogEnabled: true }, status: 'ACTIVE', memberships: [], characters: [] });
      const view = render(<MapCanvas />);
      fire('areas:state', { mapId: 'map-a', areas: [area(authorId)] });
      tapArea();
      const open = screen.queryByRole('dialog', { name: 'Spell area' }) !== null;
      view.unmount();
      return open;
    };
    expect(fogged('someone-else')).toBe(false);
    expect(fogged('me')).toBe(true);
  });

  it('gives a player no Delete area for another one', () => {
    tapped('PLAYER', 'someone-else');
    expect(screen.getByRole('dialog', { name: 'Spell area' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete area' })).toBeNull();
  });
});

describe('Move armed on the map', () => {
  it('shrinks the card to its head, Move and its line, and a second press while waiting sends nothing', async () => {
    tapped('GM', 'me');
    expect(screen.getByRole('button', { name: 'Delete area' })).toBeTruthy();
    const move = await screen.findByRole('button', { name: 'Move' });
    fireEvent.click(move);
    const armed = screen.getByRole('button', { name: 'Move' });
    expect(armed.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Delete area' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /Covers/ })).toBeNull();
    expect(screen.getByText('Tap or drag on the map to where it goes.')).toBeTruthy();
    fireEvent.click(armed);
    expect(screen.getByRole('button', { name: 'Move' }).getAttribute('aria-pressed')).toBe('true');
    expect(h.sent.filter(([e]) => e === 'area:move')).toEqual([]);
  });

  it('picks a square, says to press Move, sends the move to that square on the second press and grows back', async () => {
    tapped('GM', 'me');
    fireEvent.click(await screen.findByRole('button', { name: 'Move' }));
    tapArea({ clientX: 700, clientY: 500 });
    expect(await screen.findByText(/It moves 15 ft of 30\. Press Move to send it\./)).toBeTruthy();
    // The pick is only asked about (a preview); nothing is moved yet.
    expect(h.sent.filter(([e, p]) => e === 'area.move' && !(p as { preview?: boolean }).preview)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(h.sent.filter(([e, p]) => e === 'area.move' && !(p as { preview?: boolean }).preview)).toHaveLength(1));
    const [, sent] = h.sent.filter(([e, p]) => e === 'area.move' && !(p as { preview?: boolean }).preview)[0] as [string, { areaId: string; mapId: string; to: { x: number; y: number } }];
    expect(sent).toMatchObject({ mapId: 'map-a', areaId: 'area-1', to: { x: 700, y: 500 } });
    // Done: the card has its parts, Covers and Delete again.
    expect(await screen.findByRole('button', { name: 'Delete area' })).toBeTruthy();
    expect(screen.queryByText(/Press Move/)).toBeNull();
  });
});

describe('Set off on a tapped trigger', () => {
  const trigger = (patch: Partial<MapArea> = {}): MapArea => ({ ...area('me'), kind: 'trigger', triggerFiresOn: 'any', label: 'Glyph of Warding', ...patch });
  const creature = (id: string, type = 'npc') => ({
    id, name: 'Bandit', imageUrl: '', characterId: null, position: { x: 1, y: 18 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, type,
    conditions: [], rotation: 0, controlledBy: null, hp: null, showHpBar: false,
  });
  /** The creature's square on screen. */
  const onCreature = { clientX: 75, clientY: 75 };

  function open(role: string, token = creature('tok-bandit'), patch: Partial<MapArea> = {}) {
    h.fireTrigger.mockReset().mockResolvedValue({ ok: true, id: 'area-1' });
    h.set({ userRole: role, currentMap: mapWith(), status: 'ACTIVE', memberships: [], characters: [] });
    render(<MapCanvas />);
    act(() => { useGameStore.getState().setTokens([token] as never, 'map-a'); });
    fire('areas:state', { mapId: 'map-a', areas: [trigger(patch)] });
  }
  const setOff = async () => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Set off trigger' })); }); };
  const sentFire = (tokenId: string | null) => expect(h.fireTrigger).toHaveBeenCalledWith({ mapId: 'map-a', areaId: 'area-1', tokenId });

  it('sends no creature when none is selected', async () => {
    open('GM');
    tapArea();
    expect(screen.getByText('No creature selected, so nobody is named.')).toBeInTheDocument();
    await setOff();
    sentFire(null);
  });

  it('names the creature selected before the trigger was tapped', async () => {
    open('GM');
    tapArea(onCreature);
    tapArea();
    expect(screen.getByText('Bandit sets it off.')).toBeInTheDocument();
    await setOff();
    sentFire('tok-bandit');
  });

  it('names the creature tapped with the card open', async () => {
    open('GM');
    tapArea();
    tapArea(onCreature);
    await setOff();
    sentFire('tok-bandit');
  });

  it('forgets that creature once the trigger is tapped again', async () => {
    open('GM');
    tapArea(onCreature);
    tapArea();
    tapArea();
    await setOff();
    sentFire(null);
  });

  it('never names an object', async () => {
    open('GM', creature('tok-crate', 'object'));
    tapArea(onCreature);
    tapArea();
    await setOff();
    sentFire(null);
  });

  it('sends once on a double tap, and closes the card on the server\'s ok', async () => {
    open('GM', creature('tok-bandit'), { onceOnly: false });
    let answer!: (ack: unknown) => void;
    h.fireTrigger.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    tapArea();
    const button = screen.getByRole('button', { name: 'Set off trigger' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(h.fireTrigger).toHaveBeenCalledTimes(1);
    await act(async () => { answer({ ok: true, id: 'area-1' }); });
    expect(screen.queryByRole('button', { name: 'Set off trigger' })).toBeNull();
  });

  it('forgets that creature on Escape', async () => {
    open('GM');
    tapArea(onCreature);
    tapArea();
    fireEvent.keyDown(window, { key: 'Escape' });
    await setOff();
    sentFire(null);
  });

  it('forgets that creature once two are selected', async () => {
    open('GM');
    tapArea(onCreature);
    tapArea();
    act(() => { useGameStore.getState().selectTokens(['tok-bandit', 'tok-other']); });
    act(() => { useGameStore.getState().selectToken(null); });
    await setOff();
    sentFire(null);
  });

  it('says why the server refused', async () => {
    open('GM');
    h.fireTrigger.mockResolvedValue({ ok: false, error: 'That trigger is not on this map' });
    tapArea();
    await setOff();
    expect(screen.getByText('That trigger is not on this map')).toBeInTheDocument();
    await setOff();
    expect(h.fireTrigger).toHaveBeenCalledTimes(2);
  });

  it('is not a player\'s, on a trigger they are sent', () => {
    open('PLAYER', creature('tok-bandit'), { hiddenFromPlayers: false, authorId: 'me' });
    tapArea();
    expect(screen.queryByRole('button', { name: 'Set off trigger' })).toBeNull();
  });

  it('is not on an area that is no trigger', () => {
    tapped('GM', 'me');
    expect(screen.queryByRole('button', { name: 'Set off trigger' })).toBeNull();
  });

  it('ends when an action asks for its target: the next press moves nothing', async () => {
    h.set({ userRole: 'GM', currentMap: mapWith(), status: 'ACTIVE', memberships: [], characters: [] });
    render(<MapCanvas />);
    act(() => useGameStore.getState().setTokens([{ id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, conditions: [] }] as never, 'map-a'));
    fire('areas:state', { mapId: 'map-a', areas: [area('me')] });
    tapArea();
    fireEvent.click(await screen.findByRole('button', { name: 'Move' }));
    act(() => chooseTargets({
      mapId: 'map-a', actorTokenId: 'pc', secret: false, source: { key: 'sword', name: 'Longsword', symbol: null }, need: { kind: 'one' }, reachFt: null, self: false, without: null,
      send: async () => ({ ok: true, eventIds: [] }),
    }));
    expect(screen.queryByRole('button', { name: 'Move' })).toBeNull();
    h.sent.length = 0;
    tapArea({ clientX: 700, clientY: 500 });
    expect(h.sent.filter(([e]) => e === 'area.move')).toEqual([]);
    act(cancelTargets);
  });
});

describe('the Spell area tool for a player with no token and no sheet here', () => {
  it('offers From spell, the look and Place for everyone, on at first, and places for the table', async () => {
    h.set({ userRole: 'PLAYER', currentMap: mapWith(), status: 'ACTIVE', playersMayDraw: true, memberships: [], characters: [] });
    render(<QueryClientProvider client={new QueryClient()}><MapCanvas /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Spell area' }));

    expect(screen.getByText('It shows an area on the map and spends nothing.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /From spell/ })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Place for everyone' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Tokens inside' })).getByText('Damage'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Damage dice' }), { target: { value: '2d6' } });
    const pen = contact('pen', 1);
    await act(async () => { pen.down(surface(), { clientX: 300, clientY: 300 }); pen.up(surface(), { clientX: 300, clientY: 300 }); });
    expect(h.sent.find(([event]) => event === 'area:add')?.[1]).toMatchObject({ mapId: 'map-a', area: { audience: 'ALL', shape: 'sphere', effect: 'damage', damage: '2d6' } });
  });
});

describe('the areas a player\'s fog lies over, on the map', () => {
  recordDrawing();
  // jsdom measures nothing: a canvas of no size draws nothing.
  const sized = () => {
    const rect = () => ({ x: 0, y: 0, top: 0, left: 0, width: 1000, height: 1000, right: 1000, bottom: 1000, toJSON: () => ({}) });
    vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockImplementation(rect);
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(rect);
  };
  afterEach(() => { vi.restoreAllMocks(); });

  it('are punched clear of it in a buffer of their own, not on the map', async () => {
    sized();
    punched.length = 0;
    h.set({ userRole: 'PLAYER', currentMap: { ...mapWith(), fogEnabled: true }, status: 'ACTIVE', memberships: [], characters: [] });
    render(<MapCanvas />);
    fire('areas:state', { mapId: 'map-a', areas: [area('someone-else')] });
    // Nothing is drawn over a map whose picture is still on its way.
    act(() => { pictures.find((p) => p.src === '/api/assets/maps/x?size=4096')!.load(); });
    await nextFrame();
    expect(punched.length).toBeGreaterThan(0);
    // The buffer is no canvas of the page.
    expect(punched.every((ctx) => !ctx.canvas.isConnected)).toBe(true);
  });
});
