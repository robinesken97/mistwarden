/**
 * While a token is carried, the map's lower left shows how far it has come from
 * its own square to where it would be put down, in feet and squares, as the
 * ruler measures (map/tokenHold.ts carriedDistance): beside the square under
 * the pointer, or above the details card when one shows there, and on the
 * compact layout in the dock at the map's foot.
 *
 * The stand-ins are those of MapCanvasMenus.test.tsx: the role, the session's
 * status and the map live in a store the test changes, and the socket records
 * what the page sends. Canvas drawing is switched off, so the view starts at
 * 100% with no pan and a square is 50 pixels.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within, waitFor } from '@testing-library/react';
import { TokenLayer, TokenType, type CampaignMap, type Token } from '@/types';
import { contact, mouse } from '@/test/pointer';
import { useTableChrome } from '@/stores/tableChromeStore';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = {
    userRole: 'GM' as string,
    currentMap: null as unknown, automation: undefined as object | undefined,
  };
  const sent: Array<[string, unknown]> = [];
  const raw = {
    on() { return raw; },
    off() { return raw; },
    emit(event: string, payload: unknown) {
      sent.push([event, payload]);
      return raw;
    },
  };
  return {
    state,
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
  const campaign = {
    get automation() { return h.state.automation; },
    id: 'campaign-1', name: 'Test', spiritLayerEnabled: false, status: 'ACTIVE',
    memberships: [{ userId: 'me', role: 'GM', user: { displayName: 'Me' } }, { userId: 'alice', role: 'PLAYER', user: { displayName: 'Alice' } }],
    characters: [], maps: [{ id: 'map-a', name: 'Map A' }],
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
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useGameStore } from '@/stores/gameStore';

function mapWith(extra: Partial<CampaignMap> = {}): CampaignMap {
  return {
    id: 'map-a',
    campaignId: 'campaign-1',
    name: 'Map A',
    imageUrl: '/api/assets/maps/x',
    width: 20,
    height: 20,
    gridSize: 50,
    feetPerSquare: 5,
    diagonalRule: 'flat',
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

/** A one-square token; grid y counts up from the bottom row, 0, to the top, 19. */
function token(id: string, name: string, x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name, imageUrl: '', characterId: null, position: { x, y }, size: { width: 1, height: 1 },
    layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null,
    hp: null, showHpBar: false, ...extra,
  } as unknown as Token;
}

const goblin = (extra: Partial<Token> = {}) => token('tok-goblin', 'Goblin', 0, 19, extra);

/** The centre of square (x, y), at 100% and no pan. */
const at = (x: number, y: number) => ({ clientX: x * 50 + 25, clientY: (19 - y) * 50 + 25 });

function surface(): HTMLCanvasElement {
  const input = document.querySelector<HTMLCanvasElement>('canvas[class*="cursor-"]');
  if (!input) throw new Error('no input canvas');
  return input;
}

function show(...tokens: Token[]) {
  act(() => { useGameStore.getState().setTokens(tokens, 'map-a'); });
}

const sentOf = (event: string) => h.sent.filter(([e]) => e === event).map(([, p]) => p);

/** A left click as the canvas sees it: down, then up, at one place. */
function click(point: { clientX: number; clientY: number }) {
  mouse.down(surface(), point);
  mouse.up(surface(), point);
}

/** What the readout says, its spaces as a page shows them, or null while none shows. */
/** The line, with the word a screen reader hears: the chip shows the way alone. */
const heldLine = (_: string, el: Element | null) => !!el?.matches('span.tabular-nums') && !!el.textContent?.startsWith('Carried ');
const carried = () => screen.queryByText(heldLine)?.textContent?.replace(/\s+/g, ' ') ?? null;

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});

// The top bar's slot MapCanvas puts As player in (DesktopTable's, in the app).
let asPlayerSlot: HTMLElement;
beforeEach(() => {
  asPlayerSlot = document.createElement('div');
  document.body.appendChild(asPlayerSlot);
  useTableChrome.setState({ asPlayerSlot });
  h.sent.length = 0;
  act(() => { useGameStore.getState().clearGameState(); });
  h.set({ userRole: 'GM', currentMap: mapWith() });
});
afterEach(() => {
  useTableChrome.setState({ mapmakerSlot: null, asPlayerSlot: null });
  asPlayerSlot.remove();
});

/** The wide layout's details card around `el`. */
const cardOf = (el: HTMLElement) => el.closest<HTMLElement>('.rounded-2xl')!;

describe('with a mouse', () => {
  it('shows how far the carried token has come beside the square under the pointer, and goes as it is put down', () => {
    render(<MapCanvas />);
    show(goblin());
    mouse.move(surface(), at(0, 19));
    expect(carried()).toBeNull();

    mouse.down(surface(), at(0, 19));
    // A press alone carries nothing yet; the line shows once the drag has taken the token.
    expect(carried()).toBeNull();
    mouse.move(surface(), at(3, 17), 1);

    expect(carried()).toBe('Carried 15 ft (3 sq)');
    expect(screen.getByText('(3, 17)').parentElement).toBe(screen.getByText(heldLine).parentElement);

    mouse.up(surface(), at(3, 17));
    expect(sentOf('token.move.end')).toEqual([{ tokenId: 'tok-goblin', mapId: 'map-a', x: 3, y: 17 }]);
    expect(carried()).toBeNull();
  });

  it("measures by the map's Grid Scale and diagonal rule, as the ruler does", () => {
    h.set({ currentMap: mapWith({ feetPerSquare: 10, diagonalRule: 'alternating' }) });
    render(<MapCanvas />);
    show(goblin());
    mouse.down(surface(), at(0, 19));

    mouse.move(surface(), at(2, 17), 1);

    expect(carried()).toBe('Carried 30 ft (2 sq)');
  });

  // The card says who is already standing where the token would land.
  it("shows above the card of a token the pointer is over", () => {
    render(<MapCanvas />);
    show(goblin(), token('tok-wolf', 'Wolf', 4, 19));
    mouse.down(surface(), at(0, 19));

    mouse.move(surface(), at(4, 19), 1);

    const card = cardOf(screen.getByText('Wolf'));
    expect(within(card).getByText(heldLine)).toBeInTheDocument();
    expect(carried()).toBe('Carried 20 ft (4 sq)');
  });

  it('turns to the danger ink past the feet left on its own turn, as the server would refuse it, and never with the movement rule off', () => {
    const shade = (budgetFt: number | null, actingId = 'tok-goblin', automation?: object) => {
      h.set({ automation });
      const { unmount } = render(<MapCanvas />);
      show(goblin());
      act(() => useGameStore.setState({ combat: { active: true, round: 1, currentTokenId: actingId, combatants: [{ tokenId: 'tok-goblin', mapId: 'map-a', initiative: 1, economy: { action: false, bonus: false, reaction: false, movementFt: 20, budgetFt } }] } } as never));
      mouse.down(surface(), at(0, 19));
      mouse.move(surface(), at(3, 17), 1);
      const over = screen.getByText(heldLine).className.includes('text-danger-ink');
      mouse.up(surface(), at(3, 17));
      unmount();
      return over;
    };
    expect([shade(30), shade(35), shade(null), shade(30, 'tok-other'), shade(30, 'tok-goblin', { movement: 'manual' })]).toEqual([true, false, false, false, false]);
    h.set({ automation: undefined });
  });

  it('goes when the token is put back', () => {
    render(<MapCanvas />);
    show(goblin());
    mouse.down(surface(), at(0, 19));
    mouse.move(surface(), at(3, 19), 1);
    expect(carried()).toBe('Carried 15 ft (3 sq)');

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(carried()).toBeNull();
  });

  // In a preview the screen is the players'.
  it("shows nothing in Player Preview for a token the preview does not draw", async () => {
    h.set({ currentMap: mapWith({ fogEnabled: true }) });
    render(<MapCanvas />);
    show(goblin({ visible: false }), token('tok-alya', 'Alya', 10, 10, { type: TokenType.PLAYER, controlledBy: 'alice' }));
    mouse.down(surface(), at(0, 19));
    mouse.move(surface(), at(2, 19), 1);
    expect(carried()).toBe('Carried 10 ft (2 sq)');

    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    fireEvent.click(screen.getByRole('button', { name: 'Players' }));
    fireEvent.click(screen.getByRole('button', { name: 'Alice' }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'View' })).toBeNull());

    expect(carried()).toBeNull();
  });
});

// A pen carries a token while its tip slides on the glass, as a mouse with its button held does.
describe('with a stylus', () => {
  it('shows how far a pen sliding on the glass has carried the token', () => {
    render(<MapCanvas />);
    show(goblin());
    const pen = contact('pen', 1);
    pen.down(surface(), at(0, 19));

    pen.move(surface(), at(3, 19));

    expect(carried()).toBe('Carried 15 ft (3 sq)');
  });

  it('shows nothing after a tap, which only selects the token', () => {
    render(<MapCanvas />);
    show(goblin());
    const pen = contact('pen', 1);
    pen.down(surface(), at(0, 19));
    pen.up(surface(), at(0, 19));

    fireEvent.pointerMove(surface(), { pointerType: 'pen', pointerId: 1, isPrimary: true, ...at(3, 19), button: -1, buttons: 0 });

    expect(carried()).toBeNull();
    expect(sentOf('token.move.start')).toEqual([]);
  });
});

// A switch of map puts the carried token back, and the readout goes with it.
describe('when the map on screen changes', () => {
  it('goes', () => {
    render(<MapCanvas />);
    show(goblin());
    mouse.down(surface(), at(0, 19));
    mouse.move(surface(), at(3, 19), 1);
    expect(carried()).toBe('Carried 15 ft (3 sq)');

    act(() => { h.set({ currentMap: mapWith({ id: 'map-b', feetPerSquare: 10 }) }); });

    expect(carried()).toBeNull();
  });
});

describe('from the keyboard', () => {
  // An arrow ends a carry one square over from where the token stood.
  it('goes when an arrow puts the carried token down', () => {
    render(<MapCanvas />);
    show(goblin({ position: { x: 2, y: 10 } }));
    click(at(2, 10));
    mouse.down(surface(), at(2, 10));
    mouse.move(surface(), at(5, 10), 1);
    expect(carried()).toBe('Carried 15 ft (3 sq)');
    const map = screen.getByRole('application', { name: 'Map' });
    map.focus();

    fireEvent.keyDown(map, { key: 'ArrowRight' });

    expect(sentOf('token.move.end')).toEqual([{ tokenId: 'tok-goblin', mapId: 'map-a', x: 3, y: 10 }]);
    expect(carried()).toBeNull();
  });
});

describe('with a finger', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('shows how far a drag has carried the token, and goes as the finger lifts', () => {
    render(<MapCanvas />);
    show(goblin());
    const finger = contact('touch', 1);
    finger.down(surface(), at(0, 19));
    finger.move(surface(), at(1, 19));
    finger.move(surface(), at(3, 19));

    expect(carried()).toBe('Carried 15 ft (3 sq)');

    finger.up(surface(), at(3, 19));
    finger.leave(surface());
    expect(sentOf('token.move.end')).toEqual([{ tokenId: 'tok-goblin', mapId: 'map-a', x: 3, y: 19 }]);
    expect(carried()).toBeNull();
  });

  // A tap only selects; its card shows where the pointer's square would, and nothing is carried.
  it('shows nothing on the selected token’s card after a tap, which only selects it', () => {
    render(<MapCanvas />);
    show(goblin());
    const finger = contact('touch', 1);
    finger.down(surface(), at(0, 19));
    finger.up(surface(), at(0, 19));
    finger.leave(surface());

    const card = cardOf(screen.getByRole('button', { name: 'Close details' }));
    expect(within(card).getByText('Goblin')).toBeInTheDocument();
    expect(within(card).queryByText(heldLine)).toBeNull();
    expect(sentOf('token.move.start')).toEqual([]);
  });
});

describe('on the compact layout', () => {
  const compactMap = () => (
    <LayoutProvider compact>
      <MapCanvas />
    </LayoutProvider>
  );
  const dock = () => document.querySelector<HTMLElement>('[data-map-dock]')!;

  it('shows in the dock at the foot of the map while a finger carries the token', () => {
    render(compactMap());
    show(goblin());
    const finger = contact('touch', 1);
    finger.down(surface(), at(0, 19));
    finger.move(surface(), at(1, 19));
    finger.move(surface(), at(2, 18));

    expect(within(dock()).getByText(heldLine)).toBeInTheDocument();
    expect(carried()).toBe('Carried 10 ft (2 sq)');
  });

  it('shows nothing with the selected token’s card after a tap, which only selects it', () => {
    render(compactMap());
    show(goblin());
    const finger = contact('touch', 1);
    finger.down(surface(), at(0, 19));
    finger.up(surface(), at(0, 19));
    finger.leave(surface());

    expect(screen.getAllByText('Goblin').length).toBeGreaterThan(0);
    expect(screen.queryByText(heldLine)).toBeNull();
  });
});
