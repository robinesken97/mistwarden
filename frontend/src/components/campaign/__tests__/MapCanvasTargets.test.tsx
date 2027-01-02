// Added for Mistwarden on 2026-12-25.
/**
 * First the action, then the target (map/useTargetTool.ts): what a press, a finger and the keys do while targets are
 * chosen, and that nothing tells a player of a creature their screen does not show.
 *
 * The stand-ins are those of MapCanvasTokenPress.test.tsx.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TokenLayer, TokenType, type CampaignMap, type Token } from '@/types';
import { contact, mouse } from '@/test/pointer';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = {
    userRole: 'GM' as string,
    currentMap: null as unknown,
    status: 'ACTIVE' as string,
    memberships: [] as Array<{ userId: string; role: string; user: { displayName: string } }>,
    characters: [] as Array<{ id: string; userId: string; name: string; gameSystem?: string }>,
    maps: [] as Array<{ id: string; name: string }>,
    gameSystem: null as string | null,
    joinedEpoch: 1,
  };
  const sent: Array<[string, unknown]> = [];
  const handlers = new Map<string, Set<(data: never) => void>>();
  const raw = {
    on(event: string, fn: (data: never) => void) {
      handlers.set(event, (handlers.get(event) ?? new Set()).add(fn));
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
    sent,
    raw,
    handlers,
    getCharacter: vi.fn().mockResolvedValue({}),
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
    get characters() { return h.state.characters; },
    get status() { return h.state.status; },
    get memberships() { return h.state.memberships; },
    get maps() { return h.state.maps; },
    get gameSystem() { return h.state.gameSystem; },
  };
  return {
    useOptionalCampaign: () => ({ campaign }),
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
    emitMapPing: record('map.ping'),
  } as Record<string, unknown>, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return () => () => undefined;
    },
  });
  return {
    useOptionalWebSocket: () => null,
    useWebSocket: () => {
      useSyncExternalStore(h.subscribe, h.snapshot);
      return { socket: client, joinedEpoch: h.state.joinedEpoch, status: 'connected', reconnectCount: 0 };
    },
  };
});

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me', displayName: 'Me' } }),
}));

const looks = vi.hoisted(() => ({ last: null as null | { marks: ReadonlyMap<string, string>; rays: ReadonlyMap<string, number> | null } }));
vi.mock('../map/layers/drawTargets', async (importOriginal) => {
  const real = await importOriginal<typeof import('../map/layers/drawTargets')>();
  return { ...real, targetLook: (...args: Parameters<typeof real.targetLook>) => (looks.last = real.targetLook(...args)) };
});

vi.mock('@/services/map.service', () => ({
  default: { updateMap: vi.fn(), getMaps: vi.fn().mockResolvedValue([]), getMap: vi.fn() },
}));

vi.mock('@/services/api', () => {
  const client = new Proxy({}, {
    get: (_target, prop: string) => (prop === 'getCharacter' ? h.getCharacter : undefined) ?? vi.fn().mockResolvedValue({}),
  });
  return { api: client, default: client };
});

import MapCanvas from '../MapCanvas';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useGameStore } from '@/stores/gameStore';
import { useOpenSheet } from '@/stores/openSheetStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useStatBlockCards } from '../map/statCardSlots';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { cancelTargets, chooseTargets, pressTarget, useTargets, type Sent, type TargetChoice } from '@/stores/targetStore';

const MAP = {
  id: 'map-a', campaignId: 'campaign-1', name: 'Map A', imageUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, feetPerSquare: 5,
  tokens: [], wallSegments: [], lights: [], fogEnabled: false, lightingEnabled: false, globalIllumination: true, explorationEnabled: false,
} as unknown as CampaignMap;

const token = (id: string, name: string, x: number, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', characterId: null, position: { x, y: 10 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, hp: null, showHpBar: false, ...extra,
}) as unknown as Token;
const actor = token('pc', 'Aldra', 2, { type: TokenType.PLAYER, controlledBy: 'me' });
const wolf = token('wolf', 'Wolf', 3);
const bandit = token('bandit', 'Bandit', 8);

const at = (x: number, y = 10) => ({ clientX: x * 50 + 25, clientY: (19 - y) * 50 + 25 });
const surface = () => document.querySelector<HTMLCanvasElement>('canvas[class*="cursor-"]')!;
const show = (...tokens: Token[]) => act(() => { useGameStore.getState().setTokens(tokens, 'map-a'); });
const click = (x: number, y = 10) => { mouse.down(surface(), at(x, y)); mouse.up(surface(), at(x, y)); };
const key = (k: string) => fireEvent.keyDown(document.body, { key: k });
const state = () => useTargets.getState();
const send = vi.fn(async (): Promise<Sent> => ({ ok: true, eventIds: ['e1'] }));
const choose = (more: Partial<TargetChoice> = {}) => act(() => chooseTargets({
  mapId: 'map-a', actorTokenId: 'pc', secret: false, source: { key: 'sword', name: 'Longsword', symbol: null }, need: { kind: 'one' },
  reachFt: { near: 5 }, self: false, send, without: null, ...more,
}));
/** What the live region says of each creature the keys step over, until the first comes again. */
function stepped(): string[] {
  const said: string[] = [];
  act(() => screen.getByRole('application').focus());
  for (let i = 0; i < 9; i++) {
    key('.');
    const now = [...document.querySelectorAll('p[role="status"]')].map((p) => p.textContent).filter(Boolean).join(' ');
    if (!now || said.includes(now)) break;
    said.push(now);
  }
  return said;
}

let slot: HTMLElement;
beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});
/** The card of a placed area asks for the caster's spells. */
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

beforeEach(() => {
  h.sent.length = 0;
  send.mockClear();
  looks.last = null;
  slot = document.body.appendChild(document.createElement('div'));
  useTableChrome.setState({ asPlayerSlot: slot, noticeHeadSlot: null });
  useStatBlockCards.setState({ cards: [], head: null });
  useOpenSheet.setState({ asked: null });
  useTargets.setState({ choice: null, marks: [], area: null, sending: false, refusal: null, result: null, last: null, drawn: null, sent: {}, aside: [] });
  useCombatEvents.setState({ events: {} });
  useGameStore.getState().clearGameState();
  h.state.joinedEpoch = 1;
  useGameStore.getState().setTokens([]);
  useGameStore.getState().selectToken(null);
  seat('PLAYER');
});
afterEach(() => { useTableChrome.setState({ asPlayerSlot: null, noticeHeadSlot: null }); slot.remove(); });

function seat(userRole: string, map: Partial<CampaignMap> = {}) {
  h.set({
    userRole, currentMap: { ...MAP, ...map },
    memberships: [{ userId: 'me', role: userRole, user: { displayName: 'Me' } }, { userId: 'alice', role: 'PLAYER', user: { displayName: 'Alice' } }],
  });
}

describe('a press while targets are chosen', () => {
  it('takes the creature, and neither selects it nor opens or moves anything', async () => {
    seat('GM');
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    choose();
    click(3);
    await vi.waitFor(() => expect(state().result?.targets).toEqual(['wolf']));
    expect(send).toHaveBeenCalledWith(['wolf'], undefined, {});
    expect(useGameStore.getState().selectedTokenId).toBeNull();
    expect(useStatBlockCards.getState().cards).toEqual([]);
    expect(useOpenSheet.getState().asked).toBeNull();
    expect(h.sent.filter(([event]) => event.startsWith('token.move'))).toEqual([]);
  });

  it('opens no card under the pointer it leaves behind, until that has left the creature', async () => {
    render(<MapCanvas />, { wrapper });
    show(actor, wolf, bandit);
    choose();
    mouse.move(surface(), at(3));
    click(3);
    await vi.waitFor(() => expect(state().result).not.toBeNull());
    mouse.move(surface(), at(3));
    expect(screen.queryByText('Wolf')).toBeNull();
    mouse.move(surface(), at(8));
    expect(screen.queryByText('Bandit')).not.toBeNull();
    mouse.move(surface(), at(3));
    expect(screen.queryByText('Wolf')).not.toBeNull();
  });

  it.each(['PLAYER', 'GM'] as const)('%s: the card and the bar of a selected token do not come up with the tap that picks', async (role) => {
    seat(role);
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    click(2);
    expect(screen.queryByRole('toolbar', { name: 'Aldra actions' })).not.toBeNull();
    choose();
    const finger = contact('touch', 7);
    finger.down(surface(), at(3));
    finger.up(surface(), at(3));
    finger.leave(surface());
    await vi.waitFor(() => expect(state().result?.targets).toEqual(['wolf']));
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.queryByText('Aldra')).toBeNull();
    expect(screen.queryByText('Wolf')).toBeNull();
  });

  it('the card of a token looked at before stays away when it is picked', async () => {
    render(<MapCanvas />, { wrapper });
    show(actor, wolf, bandit);
    click(8);
    expect(screen.queryByText('Bandit')).not.toBeNull();
    choose();
    mouse.move(surface(), at(8));
    click(8);
    await vi.waitFor(() => expect(state().result).not.toBeNull());
    mouse.move(surface(), at(8));
    expect(screen.queryByText('Bandit')).toBeNull();
  });

  it('a creature out of reach can be taken too', async () => {
    render(<MapCanvas />, { wrapper });
    show(actor, wolf, bandit);
    choose();
    expect([...looks.last!.marks]).toEqual([['wolf', 'can'], ['bandit', 'dim']]);
    click(8);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(['bandit'], undefined, {}));
  });

  it.each([{ kind: 'one' }, { kind: 'area', area: { shape: 'sphere', sizeFt: 10 } }] as const)('no details card lies over the map while $kind is chosen', (need) => {
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    mouse.move(surface(), at(3));
    expect(screen.queryByText('Wolf')).not.toBeNull();
    choose({ need });
    mouse.move(surface(), at(3));
    expect(screen.queryByText('Wolf')).toBeNull();
  });

  it('empty ground and a drag that starts on a creature take nothing', () => {
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    choose();
    click(6, 4);
    mouse.drag(surface(), at(3), at(7, 5));
    expect(send).not.toHaveBeenCalled();
    expect(state().choice).not.toBeNull();
    expect(h.sent.filter(([event]) => event.startsWith('token.move'))).toEqual([]);
  });

  it('several are marked by finger; Escape lets the marks go, then the choice', () => {
    render(<MapCanvas />, { wrapper });
    show(actor, wolf, bandit);
    choose({ need: { kind: 'several', max: 3 } });
    for (const x of [3, 8]) { const f = contact('touch', 7); f.down(surface(), at(x)); f.up(surface(), at(x)); f.leave(surface()); }
    expect(state().marks).toEqual(['wolf', 'bandit']);
    key('Escape');
    expect(state().marks).toEqual([]);
    expect(state().choice).not.toBeNull();
    key('Escape');
    expect(state().choice).toBeNull();
  });

  it('a press adds a ray, the same creature again too', () => {
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    choose({ need: { kind: 'rays', count: 3 } });
    click(3);
    click(3);
    expect(looks.last!.rays).toEqual(new Map([['wolf', 2]]));
  });

  it('the keys step from the nearest on and Enter takes the one they stand on', async () => {
    render(<MapCanvas />, { wrapper });
    show(actor, bandit, wolf);
    choose();
    expect(stepped()).toEqual(['Wolf', 'Bandit, out of reach']);
    // Round again to the wolf.
    key('Enter');
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(['wolf'], undefined, {}));
  });

  it('leaving the map, its actor going and Player Preview each end the choice', () => {
    seat('GM');
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    choose();
    show(wolf);
    expect(state().choice).toBeNull();
    show(actor, wolf);
    choose();
    act(() => h.set({ currentMap: { ...MAP, id: 'map-b' } }));
    expect(state().choice).toBeNull();
    act(() => h.set({ currentMap: MAP }));
    show(actor, wolf);
    choose();
    fireEvent.click(within(slot).getByRole('button', { name: 'View' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Players' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Alice' }));
    expect(state().choice).toBeNull();
    const without = vi.fn();
    choose({ without });
    expect(without).toHaveBeenCalledOnce();
    expect(state().choice).toBeNull();
  });
});

/** A sword hit whose result stands in the bar. */
const RESULT = { source: { key: 'sword', name: 'Longsword', symbol: null }, actorTokenId: 'pc', targets: ['wolf'], eventIds: ['e1'] };
const FIREBALL = { need: { kind: 'area', area: { shape: 'sphere', sizeFt: 10 } } } as const;

describe('what else is up while targets are chosen', () => {
  it('a creature chosen after an area leaves the Spell area tool away', () => {
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    choose({ ...FIREBALL, source: { key: 'fireball', name: 'Fireball', symbol: null } });
    choose();
    const tool = () => screen.getByRole('button', { name: 'Spell area' });
    expect(tool()).toHaveAttribute('aria-pressed', 'false');
    act(cancelTargets);
    expect(tool()).toHaveAttribute('aria-pressed', 'false');
  });

  it('a press on a door places the area and leaves the door shut', async () => {
    seat('GM', { wallSegments: [{ id: 'd1', x1: 400, y1: 500, x2: 500, y2: 500, type: 'door-closed' }] } as unknown as Partial<CampaignMap>);
    render(<MapCanvas />, { wrapper });
    show(actor);
    choose(FIREBALL);
    const door = { clientX: 450, clientY: 500 };
    mouse.move(surface(), door);
    mouse.down(surface(), door);
    mouse.up(surface(), door);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith([], expect.objectContaining({ shape: 'sphere', sizeFt: 10 }), {}));
    expect(h.sent.filter(([event]) => event === 'wall:update')).toEqual([]);
  });

  const menu = () => document.querySelector('div.fixed.z-50.rounded-xl');
  /** A click opens a tick after the button is up. */
  const tick = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 0); }));
  const rightClick = async (x: number, point = at(x)) => {
    mouse.down(surface(), point, 2);
    fireEvent.contextMenu(surface(), point);
    mouse.up(surface(), point, 2);
    await tick();
  };

  it('a right click takes nothing and opens the menu as ever', async () => {
    seat('GM');
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    choose();
    await rightClick(3);
    expect(send).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
    expect(state().choice).not.toBeNull();
  });

  it('a player with no menu for a creature gets its card by right click', async () => {
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    choose();
    await rightClick(3);
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Close details' })).not.toBeNull();
    expect(screen.queryByText('Wolf')).not.toBeNull();
    expect(state().choice).not.toBeNull();
  });

  it('a long press opens it too, and the finger let go takes nothing', () => {
    seat('GM');
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    choose();
    vi.useFakeTimers();
    const finger = contact('touch', 3);
    finger.down(surface(), at(3));
    act(() => { vi.advanceTimersByTime(700); });
    vi.useRealTimers();
    expect(menu()).not.toBeNull();
    finger.up(surface(), at(3));
    expect(send).not.toHaveBeenCalled();
    expect(state().choice).not.toBeNull();
  });

  it.each([['empty map', 5], ['a creature', 3]])('a right drag that starts on %s pans and opens nothing', async (_where, x) => {
    seat('GM');
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    choose();
    const to = { ...at(x), clientX: at(x).clientX + 100 };
    mouse.down(surface(), at(x), 2);
    fireEvent.contextMenu(surface(), at(x));
    mouse.move(surface(), to, 2);
    mouse.up(surface(), to, 2);
    await tick();
    expect(menu()).toBeNull();
    // Two squares further right the wolf is now.
    click(5);
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    expect((send.mock.calls[0] as unknown[])[0]).toEqual(['wolf']);
  });

  it('a right click on a door opens no door menu while targets are chosen', async () => {
    seat('GM', { wallSegments: [{ id: 'd1', x1: 400, y1: 500, x2: 500, y2: 500, type: 'door-closed' }] } as unknown as Partial<CampaignMap>);
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    const door = { clientX: 450, clientY: 500 };
    await rightClick(0, door);
    expect(menu()).not.toBeNull();
    cleanup();
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    choose();
    await rightClick(0, door);
    expect(menu()).toBeNull();
  });

  // Android sends its own contextmenu for a finger held still.
  it('a long press on empty map pings nothing, by the browser\'s own menu event neither', () => {
    seat('GM');
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    choose();
    vi.useFakeTimers();
    const finger = contact('touch', 3);
    finger.down(surface(), at(5));
    fireEvent.contextMenu(surface(), at(5));
    act(() => { vi.advanceTimersByTime(700); });
    vi.useRealTimers();
    finger.up(surface(), at(5));
    expect(h.sent.filter(([event]) => event === 'map.ping')).toEqual([]);
    expect(menu()).toBeNull();
  });

  it('two fingers that pinch take nothing, wherever they stand', () => {
    render(<MapCanvas />, { wrapper });
    show(actor, wolf, bandit);
    choose();
    const [one, two] = [contact('touch', 1), contact('touch', 2, false)];
    one.down(surface(), at(3));
    two.down(surface(), at(8));
    two.move(surface(), at(10));
    two.up(surface(), at(10));
    one.up(surface(), at(3));
    expect(send).not.toHaveBeenCalled();
    expect(state().choice).not.toBeNull();
  });
});

describe('what ends a result', () => {
  const turn = (id: string) => act(() => useGameStore.setState({ combat: { active: true, round: 1, currentTokenId: id, combatants: [] } } as never));
  it.each<[string, () => void]>([
    ['the turn passing', () => turn('wolf')],
    ['the table joined again after a lost connection', () => act(() => h.set({ joinedEpoch: 2 }))],
    ['Player Preview', () => {
      fireEvent.click(within(slot).getByRole('button', { name: 'View' }));
      fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Players' }));
      fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Alice' }));
    }],
  ])('%s, but not a hit that still waits for its damage', (_, happens) => {
    for (const open of [false, true]) {
      h.state.joinedEpoch = 1;
      seat('GM');
      render(<MapCanvas />, { wrapper });
      show(actor, wolf);
      turn('pc');
      useCombatEvents.setState({ events: { e1: { id: 'e1', awaitsDamage: open, damageQuestion: open ? {} : undefined } } } as never);
      act(() => useTargets.setState({ result: RESULT }));
      happens();
      expect(state().result).toEqual(open ? RESULT : null);
      cleanup();
    }
  });
});

describe('what a player may not know', () => {
  const fogged = { ...bandit, position: { x: 4, y: 10 } } as Token;
  /** On a map with fog it is lifted over the actor and the wolf only. */
  const lift = () => act(() => h.handlers.get('fog:cells')?.forEach((fn) => fn({ mapId: 'map-a', revealedCells: [182, 183] } as never)));
  /** Everything the choice tells: the keys' list, the marks, the bar's world. */
  const told = (...more: Token[]) => {
    render(<MapCanvas />, { wrapper });
    show(actor, wolf, ...more);
    lift();
    choose({ need: { kind: 'several', max: 3 } });
    const list = stepped();
    click(4);
    const out = { list, marks: [...looks.last!.marks], picked: state().marks, text: document.body.textContent };
    act(cancelTargets);
    cleanup();
    return out;
  };

  it('a creature that goes under the fog leaves everything as it is without it, and no list can mark it', () => {
    seat('PLAYER', { fogEnabled: true });
    render(<MapCanvas />, { wrapper });
    show(actor, wolf, fogged);
    lift();
    choose({ need: { kind: 'several', max: 3 } });
    act(() => pressTarget('bandit'));
    expect(state().marks).toEqual(['bandit']);
    // The server takes it from the page with the squares (backend services/fogChange.ts).
    act(() => h.handlers.get('fog:cells')?.forEach((fn) => fn({ mapId: 'map-a', revealedCells: [182, 183], tokens: { appeared: [], gone: ['bandit'] } } as never)));
    expect(stepped()).toEqual(['Wolf']);
    expect(state().marks).toEqual([]);
    act(() => pressTarget('bandit'));
    expect(state().marks).toEqual([]);
  });

  it('an invisible creature leaves everything as it is without it', () => {
    const without = told();
    expect(told({ ...fogged, visible: false } as Token)).toEqual(without);
  });

  it('a masked creature is "Unknown creature", with no distance beyond the reach', () => {
    // As the server sends it (backend utils/tokenMask.ts): its own name never comes.
    const { list } = told({ ...fogged, name: '', obscured: true } as Token);
    expect(list).toEqual(['Wolf', 'Unknown creature, out of reach']);
  });

  it('a creature whose name is hidden is said without one', () => {
    const { list } = told({ ...fogged, name: '', nameHidden: true } as Token);
    expect(list).toEqual(['Wolf', 'Unknown creature, out of reach']);
  });

  it('so does a creature that is hidden', () => {
    seat('PLAYER');
    render(<MapCanvas />, { wrapper });
    show(actor, wolf);
    act(() => useGameStore.getState().selectToken('wolf'));
    show(actor, { ...wolf, visible: false } as Token);
    expect(useGameStore.getState().selectedTokenId).toBeNull();
  });

  it('an area with an unseen creature in it is sent and told as an empty one', async () => {
    const sent = async (...more: Token[]) => {
      send.mockClear();
      render(<MapCanvas />, { wrapper });
      show(actor, ...more);
      choose({ need: { kind: 'area', area: { shape: 'sphere', sizeFt: 10 } } });
      mouse.move(surface(), at(8));
      click(8);
      await vi.waitFor(() => expect(send).toHaveBeenCalled());
      const out = { calls: send.mock.calls, text: document.body.textContent, looks: looks.last };
      cleanup();
      return structuredClone(out);
    };
    expect(await sent({ ...bandit, visible: false } as Token)).toEqual(await sent());
  });
});

describe('an upright phone\'s target bar, which comes up over the map\'s foot', () => {
  const original = HTMLDivElement.prototype.getBoundingClientRect;
  beforeEach(() => {
    HTMLDivElement.prototype.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 400, bottom: 800, width: 400, height: 800, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  });
  afterEach(() => {
    HTMLDivElement.prototype.getBoundingClientRect = original;
    useTableChrome.setState({ notices: 0 });
  });
  const open = (layout: 'phone' | 'tablet' = 'phone') => {
    render(<LayoutProvider compact layout={layout}><MapCanvas /></LayoutProvider>, { wrapper });
    // Their centres are at y 675: in sight, and under a bar that reaches 300 up.
    show(token('pc', 'Aldra', 2, { position: { x: 2, y: 6 }, type: TokenType.PLAYER, controlledBy: 'me' }), token('wolf', 'Wolf', 3, { position: { x: 3, y: 6 } }));
    choose();
  };
  const notices = (up: number) => act(() => { useTableChrome.setState({ notices: up }); });
  const pressAt = (clientY: number) => { mouse.down(surface(), { clientX: 175, clientY }); mouse.up(surface(), { clientX: 175, clientY }); };

  it('brings the acting creature and its neighbour back into sight over it', async () => {
    open();
    notices(300);
    // Two squares over the bar's edge at 500.
    pressAt(400);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(['wolf'], undefined, {}));
  });

  it('puts a map that fits the free room into the middle of it, below the top bar', async () => {
    const cover = useTableChrome.getState().mapCover;
    act(() => { useTableChrome.setState({ mapCover: { ...cover, top: 60 } }); });
    render(<LayoutProvider compact layout="phone"><MapCanvas /></LayoutProvider>, { wrapper });
    show(token('pc', 'Aldra', 2, { position: { x: 2, y: 9 }, type: TokenType.PLAYER, controlledBy: 'me' }), token('wolf', 'Wolf', 3, { position: { x: 3, y: 9 } }));
    for (let i = 0; i < 12; i++) fireEvent.wheel(surface(), { ctrlKey: true, deltaY: 100, clientX: 200, clientY: 400 });
    choose();
    notices(300);
    // 1000 px of map at 0.36 between 60 and 500: from 20, 100 on. The wolf is at 175, 525 of it.
    const wolf = { clientX: 20 + 175 * 0.36, clientY: 100 + 525 * 0.36 };
    mouse.down(surface(), wolf);
    mouse.up(surface(), wolf);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(['wolf'], undefined, {}));
    act(() => { useTableChrome.setState({ mapCover: cover }); });
  });

  it('does not move the map under the finger when a notice grows while a target is chosen', async () => {
    open();
    notices(300);
    const now = performance.now();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(now + 2000);
    notices(480);
    clock.mockRestore();
    pressAt(400);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(['wolf'], undefined, {}));
  });

  it('leaves the view alone on a tablet, whatever comes up over its foot', async () => {
    const cover = useTableChrome.getState().mapCover;
    open('tablet');
    act(() => { useTableChrome.setState({ mapCover: { ...cover, bottom: 300 } }); });
    pressAt(675);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(['wolf'], undefined, {}));
    act(() => { useTableChrome.setState({ mapCover: cover }); });
  });

  it('leaves the view alone once the attack is sent', async () => {
    open();
    act(() => { useTargets.setState({ sending: true }); });
    notices(300);
    act(() => { useTargets.setState({ sending: false }); });
    pressAt(675);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(['wolf'], undefined, {}));
  });
});
