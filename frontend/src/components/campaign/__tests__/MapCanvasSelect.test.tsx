/**
 * The Select tool and a selection of several tokens, driven through
 * MapCanvas: the box (a mouse's drag, a finger's with the tool on), Shift-
 * click, a group carried by one of its tokens, the arrows and H on all of
 * them, and the tool taking its turn with the rail's others. The stand-ins
 * are MapCanvasKeyboard.test.tsx's: screen pixel (x, y) is map pixel (x, y),
 * and a square is 50 pixels.
 */

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { TokenLayer, TokenType, type CampaignMap, type Token } from '@/types';
import { mouse, contact } from '@/test/pointer';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = {
    userRole: 'GM' as string,
    currentMap: null as unknown,
    status: 'ACTIVE' as string,
    memberships: [] as Array<{ userId: string; role: string; user: { displayName: string } }>,
    characters: [] as Array<{ id: string; userId: string; name: string }>,
  };
  const handlers = new Map<string, Set<(data: never) => void>>();
  const sent: Array<[string, unknown]> = [];
  const updateToken = vi.fn();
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
    updateToken,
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
  const setCurrentMap = (next: unknown) => {
    h.set({ currentMap: typeof next === 'function' ? (next as (p: unknown) => unknown)(h.state.currentMap) : next });
  };
  const noop = () => undefined;
  const campaign = {
    id: 'campaign-1', name: 'Test', spiritLayerEnabled: false,
    get characters() { return h.state.characters; },
    get status() { return h.state.status; },
    get memberships() { return h.state.memberships; },
  };
  return {
    // The token card's senses (tokenCard/SensesSlot) read the map's scale where a campaign is there; 5 ft here.
    useOptionalCampaign: () => undefined,
    useCampaign: () => {
      useSyncExternalStore(h.subscribe, h.snapshot);
      return {
        currentMap: h.state.currentMap,
        viewedMap: h.state.currentMap,
        setCurrentMap,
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
    emitMapPing: record('map.ping'),
    onMapChanged: (cb: (data: never) => void) => { h.raw.on('map.changed', cb); },
    onTokenMoved: (cb: (data: never) => void) => { h.raw.on('token.moved', cb); },
    onServerRefusal: (cb: (data: never) => void) => { h.raw.on('error', cb); },
    onTokenMoveRefused: () => {},
    off: (event: string, cb: (data: never) => void) => { h.raw.off(event, cb); },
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
  const client = new Proxy({}, {
    get: (_target, prop: string) => (prop === 'updateToken' ? h.updateToken : vi.fn().mockResolvedValue({})),
  });
  return { api: client, default: client };
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MapCanvas from '../MapCanvas';
import { useGameStore } from '@/stores/gameStore';

const MAP = {
  id: 'map-a', campaignId: 'campaign-1', name: 'Map A', imageUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50,
  tokens: [], wallSegments: [], lights: [], fogEnabled: false, lightingEnabled: false, globalIllumination: true, explorationEnabled: false,
} as unknown as CampaignMap;

/** A one-square token; grid y counts up from the bottom row, 0, to the top, 19. */
function token(id: string, x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, imageUrl: '', characterId: null, position: { x, y }, size: { width: 1, height: 1 },
    layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, ...extra,
  } as unknown as Token;
}

/** The centre of square (x, y) on screen, at 100% and no pan. */
const at = (x: number, y: number) => ({ clientX: x * 50 + 25, clientY: (19 - y) * 50 + 25 });

function surface(): HTMLCanvasElement {
  const input = document.querySelector<HTMLCanvasElement>('canvas[class*="cursor-"]');
  if (!input) throw new Error('no input canvas');
  return input;
}

const sentOf = (event: string): unknown[] => h.sent.filter(([e]) => e === event).map(([, p]) => p);
const show = (...tokens: Token[]) => act(() => { useGameStore.getState().setTokens(tokens, 'map-a'); });
const selectedIds = () => [...useGameStore.getState().selectedTokenIds].sort();
const select = (...ids: string[]) => act(() => { useGameStore.getState().selectTokens(ids); });
const rail = () => screen.getByRole('navigation', { name: 'Map tools' });
const cell = (name: string) => within(rail()).getByRole('button', { name });
const theMap = () => screen.getByRole('application', { name: 'Map' });

function press(key: string, opts: { shiftKey?: boolean } = {}) {
  const map = theMap();
  if (document.activeElement !== map) map.focus();
  return fireEvent.keyDown(map, { key, ...opts });
}

function click(point: { clientX: number; clientY: number }, extra: Record<string, unknown> = {}) {
  mouse.down(surface(), point, 0, extra);
  mouse.up(surface(), point);
}

/** A finger pressed at `from`, moved through `to`, and lifted at the last point. */
function swipe(from: { clientX: number; clientY: number }, ...to: Array<{ clientX: number; clientY: number }>) {
  const finger = contact('touch', 7);
  finger.down(surface(), from);
  for (const p of to) finger.move(surface(), p);
  finger.up(surface(), to[to.length - 1] ?? from);
  finger.leave(surface());
}

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});

beforeEach(() => {
  h.sent.length = 0;
  h.handlers.clear();
  h.updateToken.mockReset().mockResolvedValue({});
  act(() => { useGameStore.getState().clearGameState(); });
  h.set({ userRole: 'GM', status: 'ACTIVE', memberships: [], characters: [], currentMap: MAP });
});

describe('the Select tool', () => {
  it('selects the tokens whose centre a box dragged on empty ground holds, without panning', () => {
    render(<MapCanvas />);
    show(token('a', 0, 19), token('b', 1, 19), token('c', 4, 19));
    fireEvent.click(cell('Select tokens'));
    expect(cell('Select tokens')).toHaveAttribute('aria-pressed', 'true');

    mouse.drag(surface(), at(3, 17), { clientX: 2, clientY: 2 });

    expect(selectedIds()).toEqual(['a', 'b']);
    expect(sentOf('token.move.start')).toEqual([]);
    // The bar counts them.
    expect(screen.getByRole('toolbar', { name: '2 tokens actions' })).toHaveTextContent('2 tokens');
  });

  it('replaces the selection with a box, and adds to it with Shift', () => {
    render(<MapCanvas />);
    show(token('a', 0, 19), token('b', 4, 19));
    select('b');
    fireEvent.click(cell('Select tokens'));

    mouse.drag(surface(), at(2, 17), { clientX: 2, clientY: 2 });
    expect(selectedIds()).toEqual(['a']);

    select('b');
    mouse.drag(surface(), at(2, 17), { clientX: 2, clientY: 2 }, { shiftKey: true });
    expect(selectedIds()).toEqual(['a', 'b']);
  });

  it('draws a box with one finger while it is on; a finger pans the map while it is off', () => {
    render(<MapCanvas />);
    show(token('a', 0, 19), token('b', 1, 19));

    fireEvent.click(cell('Select tokens'));
    swipe(at(3, 17), at(2, 17), { clientX: 2, clientY: 2 });
    expect(selectedIds()).toEqual(['a', 'b']);

    fireEvent.click(cell('Select tokens'));
    select();
    swipe(at(3, 17), at(2, 17), { clientX: 2, clientY: 2 });
    expect(selectedIds()).toEqual([]);
    // The map moved under the finger instead: what was at its start is now where it lifted.
    mouse.move(surface(), { clientX: 2, clientY: 2 });
    expect(document.querySelector('[data-pointed="(3, 17)"]')).not.toBeNull();
  });

  it('is turned on and off by S, and let go by Escape', () => {
    render(<MapCanvas />);
    press('s');
    expect(cell('Select tokens')).toHaveAttribute('aria-pressed', 'true');
    press('s');
    expect(cell('Select tokens')).toHaveAttribute('aria-pressed', 'false');
    press('S');
    press('Escape');
    expect(cell('Select tokens')).toHaveAttribute('aria-pressed', 'false');
  });

  it('has every rail tool on a letter of its own, which its cell says', async () => {
    // Spell area's card reads the library's spells.
    render(<QueryClientProvider client={new QueryClient()}><MapCanvas /></QueryClientProvider>);
    const pressed = (name: string, attribute = 'aria-pressed') => cell(name).getAttribute(attribute) === 'true';
    press('m');
    expect(pressed('Measure')).toBe(true);
    press('a');
    expect(pressed('Spell area')).toBe(true);
    expect(pressed('Measure')).toBe(false);
    press('p');
    expect(pressed('Ping')).toBe(true);
    expect(pressed('Spell area')).toBe(false);
    press('d');
    expect(pressed('Draw')).toBe(true);
    press('l');
    expect(pressed('Laser pointer')).toBe(true);
    expect(pressed('Draw')).toBe(false);
    press('l');
    expect(pressed('Laser pointer')).toBe(false);
    press('g');
    expect(pressed('Grid', 'aria-expanded')).toBe(true);
    press('g');
    expect(pressed('Grid', 'aria-expanded')).toBe(false);
    press('e');
    expect(pressed('Active effects', 'aria-expanded')).toBe(true);
    press('t');
    expect(pressed('DM tools', 'aria-expanded')).toBe(true);
    expect(pressed('Active effects', 'aria-expanded')).toBe(false);
    press('t');
    expect(pressed('DM tools', 'aria-expanded')).toBe(false);

    // With a cell focused, as after a click on it, and with nothing focused; a held key acts once.
    cell('Measure').focus();
    fireEvent.keyDown(cell('Measure'), { key: 'm' });
    expect(pressed('Measure')).toBe(true);
    fireEvent.keyDown(cell('Measure'), { key: 'm', repeat: true });
    expect(pressed('Measure')).toBe(true);
    cell('Measure').blur();
    fireEvent.keyDown(document.body, { key: 'm' });
    expect(pressed('Measure')).toBe(false);

    expect(cell('Draw')).toHaveAttribute('aria-keyshortcuts', 'D');
    fireEvent.pointerEnter(cell('Draw'), { pointerType: 'mouse' });
    fireEvent.focus(cell('Draw'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Draw (D)');
  });

  it('is one tool at a time with the rail\'s others', () => {
    render(<MapCanvas />);
    fireEvent.click(cell('Select tokens'));
    fireEvent.click(cell('Ping'));
    expect(cell('Select tokens')).toHaveAttribute('aria-pressed', 'false');
    expect(cell('Ping')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(cell('Select tokens'));
    expect(cell('Ping')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(cell('Measure'));
    expect(cell('Select tokens')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(cell('Select tokens'));
    expect(cell('Measure')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(cell('Draw'));
    expect(cell('Select tokens')).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('a selection of several tokens', () => {
  // The View menu's Hidden tokens off (map/gmView.ts): a hidden token is not there to click.
  it('leaves out a hidden token while the DM has Hidden tokens off', () => {
    window.localStorage.setItem('mistwarden.gmHiddenTokens', 'off');
    try {
      render(<MapCanvas />);
      show(token('a', 0, 19), token('sneak', 1, 19, { visible: false }));
      click(at(1, 19));
      expect(selectedIds()).toEqual([]);
      click(at(0, 19));
      expect(selectedIds()).toEqual(['a']);
    } finally {
      window.localStorage.removeItem('mistwarden.gmHiddenTokens');
    }
  });

  it('is added to and taken from by Shift-click; a plain click selects one alone', () => {
    render(<MapCanvas />);
    show(token('a', 0, 19), token('b', 1, 19), token('c', 2, 19));
    click(at(0, 19));
    click(at(1, 19), { shiftKey: true });
    click(at(2, 19), { metaKey: true });
    expect(selectedIds()).toEqual(['a', 'b', 'c']);
    click(at(0, 19), { shiftKey: true });
    expect(selectedIds()).toEqual(['b', 'c']);
    click(at(2, 19));
    expect(selectedIds()).toEqual(['c']);
  });

  it('moves together when one is dragged, keeping their places, in one drop', () => {
    render(<MapCanvas />);
    show(token('a', 0, 19), token('b', 1, 18), token('c', 6, 6));
    select('a', 'b');

    mouse.drag(surface(), at(0, 19), at(3, 15));

    expect(sentOf('token.move.end')).toEqual([
      { tokenId: 'a', mapId: 'map-a', x: 3, y: 15, with: [{ tokenId: 'b', x: 4, y: 14 }] },
    ]);
    expect(selectedIds()).toEqual(['a', 'b']);
  });

  it('stops together at the map\'s edge', () => {
    render(<MapCanvas />);
    show(token('a', 0, 19), token('b', 2, 19));
    select('a', 'b');

    mouse.drag(surface(), at(0, 19), at(19, 19));

    expect(sentOf('token.move.end')).toEqual([
      { tokenId: 'a', mapId: 'map-a', x: 17, y: 19, with: [{ tokenId: 'b', x: 19, y: 19 }] },
    ]);
  });

  it('moves only the tokens a player controls', () => {
    h.set({ userRole: 'PLAYER' });
    render(<MapCanvas />);
    show(
      token('mine', 2, 10, { type: TokenType.PLAYER, controlledBy: 'me' }),
      token('pet', 3, 10, { controlledBy: 'me' }),
      token('npc', 4, 10),
    );
    select('mine', 'pet', 'npc');

    mouse.drag(surface(), at(2, 10), at(2, 8));

    expect(sentOf('token.move.end')).toEqual([
      { tokenId: 'mine', mapId: 'map-a', x: 2, y: 8, with: [{ tokenId: 'pet', x: 3, y: 8 }] },
    ]);
  });

  it('does not move at all for a player when one of them would land on another creature', () => {
    h.set({ userRole: 'PLAYER' });
    render(<MapCanvas />);
    show(
      token('mine', 2, 10, { type: TokenType.PLAYER, controlledBy: 'me' }),
      token('pet', 3, 10, { controlledBy: 'me' }),
      token('npc', 3, 8),
    );
    select('mine', 'pet');

    mouse.drag(surface(), at(2, 10), at(2, 8));

    expect(sentOf('token.move.end')).toEqual([]);
    expect(useGameStore.getState().tokens.mine.position).toEqual({ x: 2, y: 10 });
  });

  it('moves together by the arrow keys', () => {
    render(<MapCanvas />);
    show(token('a', 0, 19), token('b', 1, 18));
    select('a', 'b');

    press('ArrowRight');

    expect(sentOf('token.move.end')).toEqual([
      { tokenId: 'a', mapId: 'map-a', x: 1, y: 19, with: [{ tokenId: 'b', x: 2, y: 18 }] },
    ]);
  });

  it('is hidden from the players all at once by H, a hidden one left as it is', () => {
    render(<MapCanvas />);
    show(token('a', 0, 19), token('b', 1, 19), token('c', 2, 19, { visible: false }));
    select('a', 'b', 'c');

    press('h');

    expect(h.updateToken.mock.calls.map((c) => [c[2], c[3]])).toEqual([['a', { visible: false }], ['b', { visible: false }]]);
  });

  it('offers on its bar only Hide and Remove, and Remove asks once for all of them', () => {
    render(<MapCanvas />);
    show(token('a', 0, 19), token('b', 1, 19));
    select('a', 'b');

    const bar = screen.getByRole('toolbar', { name: '2 tokens actions' });
    expect(within(bar).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Hide from Players', 'Remove from Map']);
    fireEvent.click(within(bar).getByRole('button', { name: 'Remove from Map' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Remove 2 tokens from this scene?');
    expect(within(screen.getByRole('dialog')).getAllByRole('listitem')).toHaveLength(2);
  });
});

describe('a grappler that moves', () => {
  const grapple = { id: 'grip', sourceTokenId: 'a', targetTokenId: 'b', remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false, effect: { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [] } };
  const hold = () => act(() => { useGameStore.setState({ effects: [grapple] } as never); });
  const takeAlong = () => screen.getByRole('button', { name: 'Take along' });

  it('takes the grappled creature along, until its menu says not to', () => {
    render(<MapCanvas />);
    show(token('a', 0, 19), token('b', 1, 18));
    hold();
    select('a');
    press('ArrowRight');
    expect(sentOf('token.move.end')).toEqual([{ tokenId: 'a', mapId: 'map-a', x: 1, y: 19, drag: ['b'] }]);

    fireEvent.contextMenu(surface(), at(1, 19));
    expect(takeAlong()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(takeAlong());
    expect(takeAlong()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(document.body);
    press('ArrowRight');
    expect(sentOf('token.move.end').slice(-1)[0]).toEqual({ tokenId: 'a', mapId: 'map-a', x: 2, y: 19 });
  });

  it('sends one that is moved with it only once, and nothing for the creature held', () => {
    render(<MapCanvas />);
    show(token('a', 0, 19), token('b', 1, 18));
    hold();
    select('a', 'b');
    press('ArrowRight');
    expect(sentOf('token.move.end')).toEqual([{ tokenId: 'a', mapId: 'map-a', x: 1, y: 19, with: [{ tokenId: 'b', x: 2, y: 18 }] }]);
    select('b');
    press('ArrowLeft');
    expect(sentOf('token.move.end').slice(-1)[0]).not.toHaveProperty('drag');
  });
});

it("takes a scene's conditions over into the map as another DM saves them", () => {
  render(<MapCanvas />);
  const conditions = [{ id: 'rain', label: 'Rain', shown: true, effects: ['rangedDisadvantage'] }];
  act(() => { for (const heard of h.handlers.get('map:scene:updated') ?? []) heard({ mapId: 'map-a', sceneConditions: conditions } as never); });
  expect((h.state.currentMap as CampaignMap).sceneConditions).toEqual(conditions);
});
