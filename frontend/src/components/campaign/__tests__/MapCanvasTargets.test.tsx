// Added for Mistwarden on 2026-12-25.
/**
 * First the action, then the target (map/useTargetTool.ts): what a press, a finger and the keys do while targets are
 * chosen, and that nothing tells a player of a creature their screen does not show.
 *
 * The stand-ins are those of MapCanvasTokenPress.test.tsx.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';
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
  return {
    useOptionalWebSocket: () => null,
    useWebSocket: () => {
      useSyncExternalStore(h.subscribe, h.snapshot);
      return { socket: client, joinedEpoch: 1, status: 'connected', reconnectCount: 0 };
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
import { useGameStore } from '@/stores/gameStore';
import { useOpenSheet } from '@/stores/openSheetStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useStatBlockCards } from '../map/statCardSlots';
import { cancelTargets, chooseTargets, useTargets, type Sent, type TargetChoice } from '@/stores/targetStore';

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
beforeEach(() => {
  h.sent.length = 0;
  send.mockClear();
  looks.last = null;
  slot = document.body.appendChild(document.createElement('div'));
  useTableChrome.setState({ asPlayerSlot: slot, noticeHeadSlot: null });
  useStatBlockCards.setState({ cards: [], head: null });
  useOpenSheet.setState({ asked: null });
  useTargets.setState({ choice: null, marks: [], area: null, sending: false, refusal: null, result: null, last: null, drawn: null });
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
    render(<MapCanvas />);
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

  it('a creature out of reach can be taken too', async () => {
    render(<MapCanvas />);
    show(actor, wolf, bandit);
    choose();
    expect([...looks.last!.marks]).toEqual([['wolf', 'can'], ['bandit', 'dim']]);
    click(8);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(['bandit'], undefined, {}));
  });

  it.each([{ kind: 'one' }, { kind: 'area', area: { shape: 'sphere', sizeFt: 10 } }] as const)('no details card lies over the map while $kind is chosen', (need) => {
    render(<MapCanvas />);
    show(actor, wolf);
    mouse.move(surface(), at(3));
    expect(screen.queryByText('Wolf')).not.toBeNull();
    choose({ need });
    mouse.move(surface(), at(3));
    expect(screen.queryByText('Wolf')).toBeNull();
  });

  it('empty ground and a drag that starts on a creature take nothing', () => {
    render(<MapCanvas />);
    show(actor, wolf);
    choose();
    click(6, 4);
    mouse.drag(surface(), at(3), at(7, 5));
    expect(send).not.toHaveBeenCalled();
    expect(state().choice).not.toBeNull();
    expect(h.sent.filter(([event]) => event.startsWith('token.move'))).toEqual([]);
  });

  it('several are marked by finger; Escape lets the marks go, then the choice', () => {
    render(<MapCanvas />);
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
    render(<MapCanvas />);
    show(actor, wolf);
    choose({ need: { kind: 'rays', count: 3 } });
    click(3);
    click(3);
    expect(looks.last!.rays).toEqual(new Map([['wolf', 2]]));
  });

  it('the keys step from the nearest on and Enter takes the one they stand on', async () => {
    render(<MapCanvas />);
    show(actor, bandit, wolf);
    choose();
    expect(stepped()).toEqual(['Wolf', 'Bandit, out of reach']);
    // Round again to the wolf.
    key('Enter');
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(['wolf'], undefined, {}));
  });

  it('leaving the map, its actor going and Player Preview each end the choice', () => {
    seat('GM');
    render(<MapCanvas />);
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
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Alice' }));
    expect(state().choice).toBeNull();
    const without = vi.fn();
    choose({ without });
    expect(without).toHaveBeenCalledOnce();
    expect(state().choice).toBeNull();
  });
});

describe('what a player may not know', () => {
  const fogged = { ...bandit, position: { x: 4, y: 10 } } as Token;
  /** On a map with fog it is lifted over the actor and the wolf only. */
  const lift = () => act(() => h.handlers.get('fog:cells')?.forEach((fn) => fn({ mapId: 'map-a', revealedCells: [182, 183] } as never)));
  /** Everything the choice tells: the keys' list, the marks, the bar's world. */
  const told = (...more: Token[]) => {
    render(<MapCanvas />);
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

  it('a fogged creature leaves everything as it is without it, and no list can mark it', async () => {
    const { pressTarget } = await import('@/stores/targetStore');
    seat('PLAYER', { fogEnabled: true });
    const without = told();
    expect(without.list).toEqual(['Wolf']);
    expect(told(fogged)).toEqual(without);
    render(<MapCanvas />);
    show(actor, wolf, fogged);
    lift();
    choose({ need: { kind: 'several', max: 3 } });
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

  it('an area with an unseen creature in it is sent and told as an empty one', async () => {
    const sent = async (...more: Token[]) => {
      send.mockClear();
      render(<MapCanvas />);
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
