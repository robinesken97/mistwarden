/**
 * What each map tool sends, and which tool a click goes to, driven through
 * MapCanvas: the GM's wall, light and fog tools, doors, the ruler and the AoE
 * template, and the right button. These describe the current behaviour, so
 * moving the input handling into per-tool modules can be shown to change
 * nothing. A test marked "as it is" pins something known to be wrong; the fix
 * changes that test on purpose.
 *
 * The stand-ins are those of MapCanvasInput.test.tsx and
 * MapCanvasEditing.test.tsx: the role and current map live in a store the
 * test changes, and the socket records what the page sends and delivers
 * server events to the listeners the page registered. Canvas drawing is
 * switched off, so the view starts at 100% with no pan: screen pixel (x, y)
 * is map pixel (x, y), and a square is 50 pixels.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { Profiler } from 'react';
import { render, screen, fireEvent, act, within, waitFor } from '@testing-library/react';
import { TokenType, type CampaignMap, type Token } from '@/types';
import type { LightSource, WallSegment } from '@/types/walls';
import { chooseOption } from '@/test/select';
import { mouse } from '@/test/pointer';
import { recordingContext } from '@/test/recordingCanvas';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = {
    userRole: 'GM' as string,
    currentMap: null as unknown,
    playerSpiritVisible: false as boolean,
  };
  const handlers = new Map<string, Set<(data: never) => void>>();
  const sent: Array<[string, unknown]> = [];
  const updateToken = vi.fn();
  const addToken = vi.fn();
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
    addToken,
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    snapshot: () => version,
    set(patch: Partial<typeof state>) {
      Object.assign(state, patch);
      version += 1;
      listeners.forEach((l) => l());
    },
  };
});

// No QueryClientProvider here: no area in this file follows a character, so the card reads no library rows.
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', async (original) => ({ ...(await original<object>()), useLinkedSpells: () => ({ linked: [], loading: false }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', async () => {
  const { useSyncExternalStore } = await import('react');
  const mapActions = (await import('@/test/viewedMapContext')).mapActionsFor(() => h.state.currentMap, (map) => h.set({ currentMap: map }));
  const noop = () => undefined;
  const setCurrentMap = (next: unknown) => {
    h.set({ currentMap: typeof next === 'function' ? (next as (p: unknown) => unknown)(h.state.currentMap) : next });
  };
  const campaign = { id: 'campaign-1', name: 'Test', spiritLayerEnabled: false, spiritLayerTool: true, memberships: [], characters: [] };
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
        playerSpiritVisible: h.state.playerSpiritVisible,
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
    onMapChanged: (cb: (data: never) => void) => { h.raw.on('map.changed', cb); },
    off: (event: string, cb: (data: never) => void) => { h.raw.off(event, cb); },
    onSpiritLayerToggled: (cb: (data: never) => void) => { h.raw.on('spirit_layer.toggled', cb); },
    emitTokenMoveStart: record('token.move.start'),
    emitTokenMove: record('token.move'),
    emitTokenMoveEnd: record('token.move.end'),
    addArea: (payload: unknown) => { h.sent.push(['area:add', payload]); return new Promise(() => undefined); },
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
  const client = new Proxy({}, {
    get: (_target, prop: string) =>
      prop === 'updateToken' ? h.updateToken : prop === 'addToken' ? h.addToken : vi.fn().mockResolvedValue({}),
  });
  return { api: client, default: client };
});

import { menuRow } from '@/test/tokenMenu';
import MapCanvas from '../MapCanvas';
import { gmCard, gmMode, openGmTab, pressMenu, pressMore, radio, switchOf, turn } from '@/test/railCards';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import mapService from '@/services/map.service';

const seg = (id: string, x1: number, y1: number, x2: number, y2: number, type: WallSegment['type'] = 'wall'): WallSegment =>
  ({ id, x1, y1, x2, y2, type });

/** A plain wall along y 100 from x 100 to 200, and another from 300 to 400. */
const WALL_A = seg('a1', 100, 100, 200, 100);
const WALL_B = seg('a2', 300, 100, 400, 100);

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
    wallSegments: [WALL_A, WALL_B],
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
    id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 },
    layer: 'token', visible: true, type: 'npc', conditions: [], ...extra,
  } as unknown as Token;
}

/** Map pixel (x, y), which at 100% and no pan is the same screen pixel. */
const px = (x: number, y: number) => ({ clientX: x, clientY: y });
/** The centre of square (x, y). */
const square = (x: number, y: number) => px(x * 50 + 25, (19 - y) * 50 + 25);

function surface(): HTMLCanvasElement {
  const input = document.querySelector<HTMLCanvasElement>('canvas[class*="cursor-"]');
  if (!input) throw new Error('no input canvas');
  return input;
}

const down = (p: { clientX: number; clientY: number }, extra: Record<string, unknown> = {}) =>
  mouse.down(surface(), p, 0, extra);
const move = (p: { clientX: number; clientY: number }, buttons = 1) =>
  mouse.move(surface(), p, buttons);
const up = (p: { clientX: number; clientY: number }, button = 0) =>
  mouse.up(surface(), p, button);
function click(p: { clientX: number; clientY: number }, extra: Record<string, unknown> = {}) {
  down(p, extra);
  up(p);
}
function drag(from: { clientX: number; clientY: number }, ...to: Array<{ clientX: number; clientY: number }>) {
  down(from);
  for (const p of to) move(p);
  up(to[to.length - 1] ?? from);
}

function sentOf(event: string): unknown[] {
  return h.sent.filter(([e]) => e === event).map(([, p]) => p);
}
const lastOf = (event: string): unknown => sentOf(event).slice(-1)[0];
/** The walls the last bulk replace sent, without their generated ids. */
function lastWalls(): Array<Omit<WallSegment, 'id'> & { id?: string }> {
  const sentNow = lastOf('walls:replace') as { segments: WallSegment[] } | undefined;
  if (!sentNow) throw new Error('no walls:replace was sent');
  return sentNow.segments.map((s) => (['a1', 'a2', 'd1'].includes(s.id) ? s : { ...s, id: undefined }));
}
const press = (key: string, opts: { ctrlKey?: boolean; shiftKey?: boolean } = {}) =>
  fireEvent.keyDown(document.body, { key, ...opts });

function fire(event: string, payload: unknown) {
  act(() => {
    h.handlers.get(event)?.forEach((fn) => (fn as (data: unknown) => void)(payload));
  });
}

function show(...tokens: Token[]) {
  act(() => { useGameStore.getState().setTokens(tokens); });
}

function wallTool(mode: string) {
  gmMode('Walls', mode);
}

const readout = () => document.querySelector('[data-pointed]')?.getAttribute('data-pointed') ?? null;
const rulerOn = () => screen.getByRole('button', { name: 'Measure' }).getAttribute('aria-pressed') === 'true';
const aoeOn = () => screen.getByRole('button', { name: 'Spell area' }).getAttribute('aria-pressed') === 'true';

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});

beforeEach(() => {
  h.sent.length = 0;
  h.handlers.clear();
  h.updateToken.mockReset().mockResolvedValue({});
  h.addToken.mockReset().mockResolvedValue({ token: token('tok-new', 'Aria', 2, 17) });
  useGameStore.getState().setTokens([]);
  h.set({ userRole: 'GM', currentMap: mapWith(), playerSpiritVisible: false });
});

const openSpirit = () => {
  fireEvent.click(screen.getByRole('button', { name: 'DM tools' }));
  fireEvent.click(within(screen.getByRole('region', { name: 'DM tools' })).getByRole('tab', { name: 'Spirit' }));
  return screen.getByRole('region', { name: 'DM tools' });
};

describe('the wall draw tool', () => {
  it('sends a wall for each click after the first, snapped to the grid', () => {
    render(<MapCanvas />);
    wallTool('Draw');

    click(px(102, 98));
    expect(sentOf('wall:add')).toEqual([]);
    click(px(248, 252));
    click(px(248, 402));

    expect(sentOf('wall:add').map((p) => (p as { segment: WallSegment }).segment)).toEqual([
      expect.objectContaining({ x1: 100, y1: 100, x2: 250, y2: 250, type: 'wall' }),
      expect.objectContaining({ x1: 250, y1: 250, x2: 250, y2: 400, type: 'wall' }),
    ]);
  });

  it('ends the line on a double-click, so the next click starts a new one', () => {
    render(<MapCanvas />);
    wallTool('Draw');

    click(px(100, 300));
    click(px(200, 300));
    click(px(200, 300));
    click(px(400, 400));

    expect(sentOf('wall:add')).toHaveLength(1);
  });

  // The third click of a quick three counted as one more second click, and
  // ended a line already ended.
  it('starts a new line at a quick third click on the corner a double-click ended on', () => {
    render(<MapCanvas />);
    wallTool('Draw');

    click(px(100, 300));
    click(px(200, 300));
    click(px(200, 300));
    click(px(200, 300));
    click(px(400, 400));

    expect(sentOf('wall:add').map((p) => (p as { segment: WallSegment }).segment)).toEqual([
      expect.objectContaining({ x1: 100, y1: 300, x2: 200, y2: 300 }),
      expect.objectContaining({ x1: 200, y1: 300, x2: 400, y2: 400 }),
    ]);
  });

  // A pointer event's own click count is always 0; the page counts them.
  it('takes a second click more than 4 pixels from the first as a click of its own', () => {
    render(<MapCanvas />);
    wallTool('Draw');

    click(px(100, 300));
    click(px(200, 300));
    click(px(205, 300));

    expect(sentOf('wall:add')).toHaveLength(2);
  });

  it('takes a second click more than half a second after the first as a click of its own', () => {
    render(<MapCanvas />);
    wallTool('Draw');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      click(px(100, 300));
      click(px(200, 300));
      vi.setSystemTime(Date.now() + 501);
      click(px(200, 300));
    } finally {
      vi.useRealTimers();
    }

    expect(sentOf('wall:add')).toHaveLength(2);
  });

  it('drops a half-drawn line on the first Escape and puts the tool away on the second', () => {
    render(<MapCanvas />);
    wallTool('Draw');

    click(px(100, 300));
    press('Escape');
    click(px(200, 300));
    expect(sentOf('wall:add')).toEqual([]);

    press('Escape');
    press('Escape');
    click(px(300, 300));
    click(px(400, 300));
    expect(sentOf('wall:add')).toEqual([]);
  });

  // A line begun in Draw outlived the tool, unseen, since only Draw draws
  // it: the next Escape, Ctrl+Z or Undo let go of it and did nothing to see,
  // and Draw chosen again carried on from its point.
  it('drops a half-drawn line when another wall tool is chosen, so the first Escape there clears the selection', () => {
    render(<MapCanvas />);
    wallTool('Draw');
    click(px(100, 300));
    fireEvent.click(radio('Tool', 'Select', gmCard()));

    click(px(150, 100));
    press('Escape');
    press('Delete');

    expect(sentOf('walls:replace')).toEqual([]);
  });

  it('starts a new line when Draw is chosen again, after another wall tool or a light tool', () => {
    render(<MapCanvas />);
    wallTool('Draw');
    click(px(100, 300));
    fireEvent.click(radio('Tool', 'Select', gmCard()));
    fireEvent.click(radio('Tool', 'Draw', gmCard()));
    click(px(200, 300));
    expect(sentOf('wall:add')).toEqual([]);

    gmMode('Lights', 'Place');
    gmMode('Walls', 'Draw');
    click(px(300, 300));
    expect(sentOf('wall:add')).toEqual([]);
  });

  it("leaves the panel's Undo off in another tool when there is nothing to undo", () => {
    render(<MapCanvas />);
    wallTool('Draw');
    click(px(100, 300));
    fireEvent.click(radio('Tool', 'Select', gmCard()));

    expect(within(gmCard()).getByRole('button', { name: 'Undo' })).toBeDisabled();
  });

  it('turns a door drawn along a wall into a section of that wall', () => {
    render(<MapCanvas />);
    gmMode('Walls', 'Draw');
    chooseOption(screen.getByRole('combobox', { name: 'New walls' }), 'door-closed');

    click(px(100, 100));
    click(px(150, 100));

    expect(sentOf('wall:remove')).toEqual([expect.objectContaining({ mapId: 'map-a', segmentId: 'a1' })]);
    expect(sentOf('wall:add').map((p) => (p as { segment: WallSegment }).segment)).toEqual([
      expect.objectContaining({ x1: 100, y1: 100, x2: 150, y2: 100, type: 'door-closed' }),
      expect.objectContaining({ x1: 150, y1: 100, x2: 200, y2: 100, type: 'wall' }),
    ]);
  });
});

describe('the polygon tool', () => {
  it('sends the closed shape as one replace on a double-click', () => {
    render(<MapCanvas />);
    wallTool('Polygon');

    click(px(500, 500));
    click(px(700, 500));
    click(px(700, 700));
    click(px(700, 700));

    expect(lastWalls()).toEqual([
      WALL_A, WALL_B,
      { x1: 500, y1: 500, x2: 700, y2: 500, type: 'wall' },
      { x1: 700, y1: 500, x2: 700, y2: 700, type: 'wall' },
      { x1: 700, y1: 700, x2: 500, y2: 500, type: 'wall' },
    ]);
  });

  // A double-click on a shape of one or two corners closed it, and so threw
  // it away, as Done, which waits for three, never does.
  it('keeps a shape of under three corners through a double-click, adding no corner', () => {
    render(<MapCanvas />);
    wallTool('Polygon');

    click(px(500, 500));
    click(px(700, 500));
    click(px(700, 500));
    click(px(700, 700));
    click(px(700, 700));

    expect(lastWalls().slice(2)).toEqual([
      { x1: 500, y1: 500, x2: 700, y2: 500, type: 'wall' },
      { x1: 700, y1: 500, x2: 700, y2: 700, type: 'wall' },
      { x1: 700, y1: 700, x2: 500, y2: 500, type: 'wall' },
    ]);
  });

  it('closes the shape on a click beside its first corner', () => {
    render(<MapCanvas />);
    wallTool('Polygon');

    click(px(500, 500));
    click(px(700, 500));
    click(px(700, 700));
    click(px(505, 505));

    expect(lastWalls()).toHaveLength(5);
  });

  it('takes back the last corner on Ctrl+Z, and the whole shape on Escape', () => {
    render(<MapCanvas />);
    wallTool('Polygon');

    click(px(500, 500));
    click(px(700, 500));
    click(px(900, 500));
    press('z', { ctrlKey: true });
    click(px(700, 700));
    click(px(700, 700));
    expect(lastWalls().slice(2)).toEqual([
      { x1: 500, y1: 500, x2: 700, y2: 500, type: 'wall' },
      { x1: 700, y1: 500, x2: 700, y2: 700, type: 'wall' },
      { x1: 700, y1: 700, x2: 500, y2: 500, type: 'wall' },
    ]);

    h.sent.length = 0;
    click(px(100, 500));
    click(px(300, 500));
    click(px(300, 700));
    press('Escape');
    click(px(300, 700));
    expect(sentOf('walls:replace')).toEqual([]);
  });
});

describe('the polygon tool on a page where the map does not start at the corner', () => {
  // In the app the canvas sits beside the sidebar and under the header. The
  // close compared the pointer's page position with the corner's canvas
  // position, so it never closed anywhere but the page's top-left.
  const original = HTMLDivElement.prototype.getBoundingClientRect;
  beforeEach(() => {
    HTMLDivElement.prototype.getBoundingClientRect = () =>
      ({ left: 100, top: 50, right: 1100, bottom: 1050, width: 1000, height: 1000, x: 100, y: 50, toJSON: () => ({}) }) as DOMRect;
  });
  afterEach(() => {
    HTMLDivElement.prototype.getBoundingClientRect = original;
  });
  const onPage = (x: number, y: number) => px(x + 100, y + 50);

  it('closes the shape on a click beside its first corner', () => {
    render(<MapCanvas />);
    wallTool('Polygon');

    click(onPage(500, 500));
    click(onPage(700, 500));
    click(onPage(700, 700));
    click(onPage(505, 505));

    expect(lastWalls().slice(2)).toEqual([
      { x1: 500, y1: 500, x2: 700, y2: 500, type: 'wall' },
      { x1: 700, y1: 500, x2: 700, y2: 700, type: 'wall' },
      { x1: 700, y1: 700, x2: 500, y2: 500, type: 'wall' },
    ]);
  });
});

describe('the split tool', () => {
  it('cuts a wall in two where it is clicked', () => {
    render(<MapCanvas />);
    wallTool('Split');

    click(px(140, 103));

    expect(sentOf('wall:remove')).toEqual([expect.objectContaining({ segmentId: 'a1' })]);
    expect(sentOf('wall:add').map((p) => (p as { segment: WallSegment }).segment)).toEqual([
      expect.objectContaining({ x1: 100, y1: 100, x2: 140, y2: 100, type: 'wall' }),
      expect.objectContaining({ x1: 140, y1: 100, x2: 200, y2: 100, type: 'wall' }),
    ]);
  });

  it('does not cut within 10 pixels of an end', () => {
    render(<MapCanvas />);
    wallTool('Split');

    click(px(195, 100));

    expect(sentOf('wall:remove')).toEqual([]);
  });
});

describe('the erase tool', () => {
  it('removes every wall the stroke passes over, in one replace', () => {
    render(<MapCanvas />);
    wallTool('Erase');

    drag(px(150, 110), px(250, 110), px(350, 110));

    expect(lastWalls()).toEqual([]);
    expect(sentOf('walls:replace')).toHaveLength(1);
  });

  it('sends nothing for a stroke that touches no wall', () => {
    render(<MapCanvas />);
    wallTool('Erase');

    drag(px(150, 500), px(350, 500));

    expect(sentOf('walls:replace')).toEqual([]);
  });
});

describe('the brush tool', () => {
  it('turns a stroke into walls, simplified, in one replace', () => {
    render(<MapCanvas />);
    wallTool('Brush');

    drag(px(100, 300), px(150, 300), px(200, 300), px(250, 300), px(300, 300));

    expect(lastWalls().slice(2)).toEqual([{ x1: 100, y1: 300, x2: 300, y2: 300, type: 'wall' }]);
  });
});

describe('the wall select tool', () => {
  it('moves a wall dragged from its middle, in one replace', () => {
    render(<MapCanvas />);
    wallTool('Select');

    drag(px(150, 100), px(150, 120), px(150, 150));

    expect(lastWalls()).toEqual([{ ...WALL_A, y1: 150, y2: 150 }, WALL_B]);
    expect(sentOf('walls:replace')).toHaveLength(1);
  });

  it('moves the end of every wall that shares a dragged corner', () => {
    h.set({ currentMap: mapWith({ wallSegments: [WALL_A, seg('a3', 200, 100, 200, 300)] }) });
    render(<MapCanvas />);
    wallTool('Select');

    drag(px(200, 100), px(220, 100), px(250, 100));

    expect(lastWalls()).toEqual([
      { ...WALL_A, x2: 250 },
      { id: 'a3', x1: 250, y1: 100, x2: 200, y2: 300, type: 'wall' },
    ].map((s) => (s.id === 'a3' ? { ...s, id: undefined } : s)));
  });

  it('selects what a box touches, and Delete removes it', () => {
    render(<MapCanvas />);
    wallTool('Select');

    drag(px(250, 50), px(350, 120), px(450, 150));
    press('Delete');

    expect(lastWalls()).toEqual([WALL_A]);
  });

  it('adds to the selection with Shift, and nudges it with the arrow keys', () => {
    render(<MapCanvas />);
    wallTool('Select');

    click(px(150, 100));
    click(px(350, 100), { shiftKey: true });
    press('ArrowDown');

    expect(lastWalls()).toEqual([{ ...WALL_A, y1: 101, y2: 101 }, { ...WALL_B, y1: 101, y2: 101 }]);
  });

  it('drops the selection on the first Escape and keeps the tool', () => {
    render(<MapCanvas />);
    wallTool('Select');

    click(px(150, 100));
    press('Escape');
    press('Delete');
    expect(sentOf('walls:replace')).toEqual([]);

    press('a', { ctrlKey: true });
    press('Delete');
    expect(lastWalls()).toEqual([]);
  });
});

describe("the Walls panel's buttons, which do what a key or a double-click does", () => {
  // Each is named by what it shows, so a voice command that says the word
  // finds it; the longer wording is its tooltip.
  const button = (name: string) => screen.queryByRole('button', { name });

  it('Done finishes a line as a double-click does, and shows only while one is being drawn', () => {
    render(<MapCanvas />);
    wallTool('Draw');
    expect(button('Done')).toBeNull();

    click(px(100, 300));
    click(px(200, 300));
    fireEvent.click(button('Done')!);
    expect(button('Done')).toBeNull();
    click(px(400, 400));

    expect(sentOf('wall:add')).toHaveLength(1);
  });

  // On a short tablet the tool stack is capped and scrolls, and Done came
  // in under the mode buttons, out of sight until the stack was scrolled.
  it('brings Done, and Cancel with it, into view in the stack as they appear, and only then', () => {
    const intoView = vi.fn();
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: intoView, configurable: true, writable: true });
    try {
      render(<MapCanvas />);
      wallTool('Draw');
      click(px(100, 300));
      expect(intoView.mock.contexts).toEqual([button('Done')!.closest('[data-buttons]')!.parentElement]);
      expect(intoView).toHaveBeenLastCalledWith({ block: 'nearest' });
      click(px(200, 300));
      expect(intoView).toHaveBeenCalledTimes(1);

      fireEvent.click(radio('Tool', 'Polygon', gmCard()));
      click(px(500, 500));
      expect(intoView).toHaveBeenCalledTimes(2);
      expect(intoView.mock.contexts[1]).toBe(button('Cancel')!.closest('[data-buttons]')!.parentElement);
      click(px(700, 500));
      expect(intoView).toHaveBeenCalledTimes(2);
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('Done closes a polygon as a double-click does, once it has three corners', () => {
    render(<MapCanvas />);
    wallTool('Polygon');

    click(px(500, 500));
    click(px(700, 500));
    expect(button('Done')).toBeDisabled();
    click(px(700, 700));
    fireEvent.click(button('Done')!);

    expect(lastWalls()).toEqual([
      WALL_A, WALL_B,
      { x1: 500, y1: 500, x2: 700, y2: 500, type: 'wall' },
      { x1: 700, y1: 500, x2: 700, y2: 700, type: 'wall' },
      { x1: 700, y1: 700, x2: 500, y2: 500, type: 'wall' },
    ]);
  });

  it('Cancel drops a polygon as Escape does, and keeps the tool', () => {
    render(<MapCanvas />);
    wallTool('Polygon');

    click(px(100, 500));
    click(px(300, 500));
    click(px(300, 700));
    fireEvent.click(button('Cancel')!);
    expect(button('Cancel')).toBeNull();
    expect(sentOf('walls:replace')).toEqual([]);

    click(px(500, 500));
    click(px(700, 500));
    click(px(700, 700));
    fireEvent.click(button('Done')!);
    expect(lastWalls().slice(2)).toEqual([
      { x1: 500, y1: 500, x2: 700, y2: 500, type: 'wall' },
      { x1: 700, y1: 500, x2: 700, y2: 700, type: 'wall' },
      { x1: 700, y1: 700, x2: 500, y2: 500, type: 'wall' },
    ]);
  });

  it('Undo takes back the last corner first, as Ctrl+Z does', () => {
    render(<MapCanvas />);
    wallTool('Polygon');

    click(px(500, 500));
    click(px(700, 500));
    click(px(900, 500));
    fireEvent.click(within(gmCard()).getByRole('button', { name: 'Undo' }));
    click(px(700, 700));
    click(px(700, 700));

    expect(lastWalls().slice(2)).toEqual([
      { x1: 500, y1: 500, x2: 700, y2: 500, type: 'wall' },
      { x1: 700, y1: 500, x2: 700, y2: 700, type: 'wall' },
      { x1: 700, y1: 700, x2: 500, y2: 500, type: 'wall' },
    ]);
  });

  it('Undo drops a half-drawn line, then undoes the last edit, as Ctrl+Z does', () => {
    render(<MapCanvas />);
    wallTool('Draw');
    expect(within(gmCard()).getByRole('button', { name: 'Undo' })).toBeDisabled();

    click(px(100, 300));
    fireEvent.click(within(gmCard()).getByRole('button', { name: 'Undo' }));
    click(px(200, 300));
    expect(sentOf('wall:add')).toEqual([]);

    click(px(300, 300));
    fireEvent.click(button('Done')!);
    expect(sentOf('wall:add')).toHaveLength(1);
    fireEvent.click(within(gmCard()).getByRole('button', { name: 'Undo' }));
    expect(lastWalls()).toEqual([WALL_A, WALL_B]);
  });

  it('Delete removes a selection of mixed types, as the Delete key does, and says how many', () => {
    h.set({ currentMap: mapWith({ wallSegments: [WALL_A, seg('d1', 300, 100, 400, 100, 'door-closed')] }) });
    render(<MapCanvas />);
    wallTool('Select');

    press('a', { ctrlKey: true });
    const del = screen.getByRole('button', { name: 'Delete 2 segments' });
    expect(del).toHaveTextContent('Delete 2 segments');
    fireEvent.click(del);

    expect(lastWalls()).toEqual([]);
  });

  it('Add to selection adds a clicked wall as Shift does, and keeps the selection through a box', () => {
    render(<MapCanvas />);
    wallTool('Select');

    click(px(150, 100));
    turn('Add to selection', true);
    click(px(350, 100));
    press('ArrowDown');
    expect(lastWalls()).toEqual([{ ...WALL_A, y1: 101, y2: 101 }, { ...WALL_B, y1: 101, y2: 101 }]);

    press('Escape');
    click(px(150, 101));
    drag(px(250, 50), px(350, 120), px(450, 150));
    press('Delete');
    expect(lastWalls()).toEqual([]);
  });

  it('Add to selection takes a clicked wall back out, as Shift does', () => {
    render(<MapCanvas />);
    wallTool('Select');

    click(px(150, 100));
    turn('Add to selection', true);
    click(px(350, 100));
    click(px(150, 100));
    press('Delete');

    expect(lastWalls()).toEqual([WALL_A]);
  });
});

describe('the light tools', () => {
  const lamp: LightSource = { id: 'l1', x: 250, y: 250, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };

  it('places a light with the panel settings where the map is clicked', () => {
    render(<MapCanvas />);
    gmMode('Lights', 'Place');

    click(px(260, 240));

    expect(sentOf('light:add')).toEqual([expect.objectContaining({
      mapId: 'map-a',
      light: expect.objectContaining({ x: 260, y: 240, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true }),
    })]);
  });

  it('moves a light dragged with the select tool, sending it once on release', () => {
    h.set({ currentMap: mapWith({ lights: [lamp] }) });
    render(<MapCanvas />);
    gmMode('Lights', 'Select');

    drag(px(255, 250), px(280, 280), px(300, 310));

    expect(sentOf('light:update')).toEqual([expect.objectContaining({
      light: expect.objectContaining({ id: 'l1', x: 300, y: 310 }),
    })]);
  });

  it('takes a light’s move and its placing back with Undo, one by one, and does them again', () => {
    h.set({ currentMap: mapWith({ lights: [lamp] }) });
    render(<MapCanvas />);
    gmMode('Lights', 'Select');
    const undo = () => within(gmCard()).getByRole('button', { name: 'Undo' });
    expect(undo()).toBeDisabled();
    drag(px(255, 250), px(280, 280), px(300, 310));
    gmMode('Lights', 'Place');
    click(px(600, 600));

    const placed = (sentOf('light:add')[0] as { light: LightSource }).light;
    const moves = () => sentOf('light:update').map((p) => { const { light } = p as { light: LightSource }; return [light.id, light.x, light.y]; });
    const moved = moves().length;
    fireEvent.click(undo());
    expect(sentOf('light:remove')).toEqual([expect.objectContaining({ lightId: placed.id })]);
    fireEvent.click(undo());
    expect(moves().slice(moved)).toEqual([[lamp.id, 250, 250]]);
    expect(undo()).toBeDisabled();
    fireEvent.click(within(gmCard()).getByRole('button', { name: 'Redo' }));
    expect(moves().slice(moved + 1)).toEqual([[lamp.id, 300, 310]]);
    expect(sentOf('lights:replace')).toEqual([]);
  });

  // Undo put a light back with the squares of the old scale.
  it.each([['scale', { feetPerSquare: 10 }], ['grid size', { gridSize: 100 }], ['picture size', { pictureWidth: 4321 }]])('has no light and no wall to undo once the %s of the map changed', (_what, change) => {
    h.set({ currentMap: mapWith({ lights: [lamp] }) });
    render(<MapCanvas />);
    wallTool('Select');
    press('a', { ctrlKey: true });
    press('Delete');
    gmMode('Lights', 'Place');
    click(px(600, 600));
    const undo = () => within(gmCard()).getByRole('button', { name: 'Undo' });
    expect(undo()).toBeEnabled();
    act(() => h.set({ currentMap: { ...(h.state.currentMap as object), ...change } }));
    expect(undo()).toBeDisabled();
    openGmTab('Walls');
    expect(undo()).toBeDisabled();
  });

  // Ctrl+Z with a light tool up took back a wall, out of sight behind the tab.
  it('undoes the light on Ctrl+Z, and no wall', () => {
    h.set({ currentMap: mapWith({ lights: [lamp] }) });
    render(<MapCanvas />);
    wallTool('Select');
    press('a', { ctrlKey: true });
    press('Delete');
    const walls = sentOf('walls:replace').length;
    gmMode('Lights', 'Place');
    click(px(600, 600));
    press('z', { ctrlKey: true });
    expect(sentOf('light:remove')).toEqual([expect.objectContaining({ lightId: (sentOf('light:add')[0] as { light: LightSource }).light.id })]);
    expect(sentOf('walls:replace')).toHaveLength(walls);
  });

  // With the tab open and no tool armed it still took back a wall.
  it('undoes Clear all on Ctrl+Z with the Lights tab open and no tool armed, and nothing on a tab without a history', () => {
    h.set({ currentMap: mapWith({ lights: [lamp] }) });
    render(<MapCanvas />);
    wallTool('Select');
    press('a', { ctrlKey: true });
    press('Delete');
    const walls = sentOf('walls:replace').length;
    openGmTab('Lights');
    pressMore('Clear all (1)', gmCard());
    pressMenu('Press again to clear all lights.');
    press('z', { ctrlKey: true });
    expect(sentOf('lights:replace').map((p) => (p as { lights: LightSource[] }).lights)).toEqual([[]]);
    expect(sentOf('light:add')).toEqual([expect.objectContaining({ light: lamp })]);

    openGmTab('Terrain');
    press('z', { ctrlKey: true });
    expect(sentOf('light:add')).toHaveLength(1);
    expect(sentOf('walls:replace')).toHaveLength(walls);

    openGmTab('Walls');
    press('z', { ctrlKey: true });
    expect(sentOf('walls:replace')).toHaveLength(walls + 1);
  });

  // The keyboard listener was not registered again when the light tool was
  // chosen, so Escape read the tool as it had been before: none.
  it('puts the tool away on Escape', () => {
    render(<MapCanvas />);
    gmMode('Lights', 'Place');

    press('Escape');
    click(px(260, 240));

    expect(sentOf('light:add')).toEqual([]);
  });

  // The keyboard listener is added once and reads the tools at each key
  // press, so no tool change can leave it reading an older one.
  it('adds its keyboard listener once, however the tools change', () => {
    const added = vi.spyOn(window, 'addEventListener');
    const keyListeners = () => added.mock.calls.filter(([type]) => type === 'keydown').length;
    render(<MapCanvas />);
    const atMount = keyListeners();

    wallTool('Draw');
    click(px(100, 300));
    gmMode('Lights', 'Place');
    press('Escape');

    expect(keyListeners()).toBe(atMount);
    added.mockRestore();
  });
});

describe('the fog box tools', () => {
  const fogState = { fogCols: 20, fogRows: 20, cellPx: 50, revealed: new Array(400).fill(false) };

  function fogTool(mode: 'Reveal' | 'Hide') {
    h.set({ currentMap: mapWith({ fogEnabled: true }) });
    render(<MapCanvas />);
    fire('fog:updated', { mapId: 'map-a', fogState });
    gmMode('Fog', mode);
  }

  it('reveals every square the box covers, in one operation', () => {
    fogTool('Reveal');

    drag(px(60, 60), px(120, 90), px(160, 110));

    expect(sentOf('fog:operation')).toEqual([{
      mapId: 'map-a',
      operation: { op: 'reveal', cells: expect.arrayContaining([21, 22, 23, 41, 42, 43]) },
    }]);
    expect((sentOf('fog:operation')[0] as { operation: { cells: number[] } }).operation.cells).toHaveLength(6);
  });

  it('hides with the hide box', () => {
    fogTool('Hide');

    drag(px(60, 60), px(70, 70));

    expect(sentOf('fog:operation')).toEqual([{ mapId: 'map-a', operation: { op: 'hide', cells: [21] } }]);
  });

  // The right button pans under the wall and light tools; under a fog box tool
  // the move went to the box, so the map stayed where it was.
  it('pans with the right button, sending nothing', () => {
    fogTool('Reveal');

    mouse.down(surface(), { clientX: 500, clientY: 500 }, 2);
    mouse.move(surface(), { clientX: 550, clientY: 500 }, 2);
    mouse.up(surface(), { clientX: 550, clientY: 500 }, 2);

    mouse.move(surface(), { clientX: 60, clientY: 10 }, 0);
    expect(readout()).toBe('(0, 19)');
    expect(sentOf('fog:operation')).toEqual([]);
  });

  // Two buttons held at once send one pointerdown and one pointerup; the
  // second button's press and release arrive as moves.
  it('drops a box when the right button is pressed during it, and pans instead', () => {
    fogTool('Reveal');

    down(px(60, 60));
    move(px(160, 110));
    mouse.chord(surface(), px(160, 110), 2, 3);
    move(px(210, 110), 3);
    mouse.chord(surface(), px(210, 110), 2, 1);
    up(px(210, 110));

    mouse.move(surface(), { clientX: 60, clientY: 10 }, 0);
    expect(readout()).toBe('(0, 19)');
    expect(sentOf('fog:operation')).toEqual([]);
  });

  it('abandons a box when the browser cancels the pointer', () => {
    fogTool('Reveal');

    down(px(60, 60));
    move(px(160, 110));
    mouse.cancel(surface());
    up(px(160, 110));

    expect(sentOf('fog:operation')).toEqual([]);
  });

  it('abandons a box on Escape', () => {
    fogTool('Reveal');

    down(px(60, 60));
    move(px(160, 110));
    press('Escape');
    up(px(160, 110));

    expect(sentOf('fog:operation')).toEqual([]);
  });
});

describe('doors with no tool up', () => {
  const door = seg('d1', 100, 100, 200, 100, 'door-closed');

  it('open on a click for the DM', () => {
    h.set({ currentMap: mapWith({ wallSegments: [door] }) });
    render(<MapCanvas />);

    click(px(150, 104));

    expect(sentOf('wall:update')).toEqual([expect.objectContaining({ segment: { ...door, type: 'door-open' } })]);
  });

  // A tap on a locked door only said so; what can be done about it was behind a hold.
  it('open their menu when locked, which stays through the press’s own click, and stay shut', () => {
    h.set({ currentMap: mapWith({ wallSegments: [{ ...door, type: 'door-locked' }] }) });
    render(<MapCanvas />);

    click(px(150, 104));
    fireEvent.click(surface(), px(150, 104));

    expect(screen.getByText('Unlock Door')).toBeInTheDocument();
    expect(sentOf('wall:update')).toEqual([]);

    fireEvent.click(surface(), px(400, 400));
    expect(screen.queryByText('Unlock Door')).toBeNull();
  });

  it('lead the DM from the menu to the Walls tab with this door chosen', () => {
    h.set({ currentMap: mapWith({ wallSegments: [{ ...door, type: 'door-locked' }] }) });
    render(<MapCanvas />);

    click(px(150, 104));
    fireEvent.click(screen.getByText('Lock and secret'));

    expect(within(gmCard()).getByRole('combobox', { name: 'Lock DC' })).toBeInTheDocument();
    expect(within(gmCard()).getByRole('switch', { name: 'Secret' })).toBeInTheDocument();
  });

  describe('for a player, who is sent a locked door as a closed one', () => {
    const tapAs = (role: string) => {
      h.set({ userRole: role, currentMap: mapWith({ wallSegments: [door] }) });
      render(<MapCanvas />);
      click(px(150, 104));
    };

    it('ask to open it, and open the menu with what they may try once the server says it is locked', () => {
      tapAs('PLAYER');
      expect(sentOf('wall:update')).toHaveLength(1);
      expect(screen.queryByText('Force it')).toBeNull();

      fire('error', { message: 'That door is locked' });
      fire('wall:updated', { mapId: 'map-a', segment: door });
      expect(screen.getByText('Force it')).toBeInTheDocument();
      expect(screen.getByText('Pick the lock')).toBeInTheDocument();
      // The state they were sent, no more.
      expect(screen.getByText('Closed Door')).toBeInTheDocument();
    });

    it('open no menu on any other refusal, nor on a later word about another door once this one opened', () => {
      tapAs('PLAYER');
      fire('error', { message: 'You cannot see that door' });
      expect(screen.queryByText('Force it')).toBeNull();

      fire('wall:updated', { mapId: 'map-a', segment: { ...door, type: 'door-open' } });
      fire('error', { message: 'That door is locked' });
      expect(screen.queryByText('Force it')).toBeNull();
    });
  });

  it('take the click before the ruler does', () => {
    h.set({ currentMap: mapWith({ wallSegments: [door] }) });
    render(<MapCanvas />);
    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));

    click(px(150, 104));

    expect(sentOf('wall:update')).toHaveLength(1);
  });

  it('are not toggled while a wall tool is up', () => {
    h.set({ currentMap: mapWith({ wallSegments: [door] }) });
    render(<MapCanvas />);
    wallTool('Select');

    click(px(150, 104));

    expect(sentOf('wall:update')).toEqual([]);
  });

  it('open the door menu on a right-click', () => {
    h.set({ currentMap: mapWith({ wallSegments: [door] }) });
    render(<MapCanvas />);

    fireEvent.contextMenu(surface(), px(150, 104));

    expect(screen.getByText('Lock Door')).toBeInTheDocument();
  });
});

describe('the ruler and the AoE template', () => {
  it('are never on together', () => {
    render(<MapCanvas />);

    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));
    expect(rulerOn()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Spell area' }));
    expect(aoeOn()).toBe(true);
    expect(rulerOn()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));
    expect(aoeOn()).toBe(false);
  });

  it('turn the ruler off when a player drags their token', () => {
    h.set({ userRole: 'PLAYER' });
    render(<MapCanvas />);
    show(token('tok-mine', 'Aldra', 0, 19, { type: TokenType.PLAYER, controlledBy: 'me' }));
    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));

    down(square(0, 19));
    move(square(2, 19));

    expect(sentOf('token.move.start')).toHaveLength(1);
    expect(rulerOn()).toBe(false);
  });

  it("take the DM's click with the ruler up, so no token is picked up", () => {
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));
    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));

    click(square(0, 19));

    expect(sentOf('token.move.start')).toEqual([]);
  });

  it('place a DM\'s trigger on the one square clicked, whatever the template was, after the card was put away (p10)', () => {
    render(<MapCanvas />);
    fireEvent.click(screen.getByRole('button', { name: 'Spell area' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Trap' }));
    // Put away and taken out again: still a trigger.
    fireEvent.click(screen.getByRole('button', { name: 'Spell area' }));
    fireEvent.click(screen.getByRole('button', { name: 'Spell area' }));
    expect(screen.getByRole('radio', { name: 'Trap' })).toHaveAttribute('aria-checked', 'true');

    click(square(3, 19), { altKey: true });

    const sent = sentOf('area:add') as Array<{ area: Record<string, unknown> }>;
    expect(sent).toHaveLength(1);
    expect(sent[0].area).toMatchObject({ kind: 'trigger', shape: 'cube', sizeFt: 5, exact: false, audience: 'ALL', effect: 'none', hiddenFromPlayers: true, onceOnly: true });
  });

  it('take the click with the AoE template up, before a held token is put down', () => {
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));
    click(square(0, 19));
    fireEvent.click(screen.getByRole('button', { name: 'Spell area' }));

    click(square(3, 19));

    expect(sentOf('token.move.end')).toEqual([]);
  });

});

describe('the right button', () => {
  it('pans while a DM tool is up', () => {
    render(<MapCanvas />);
    wallTool('Draw');

    mouse.down(surface(), { clientX: 500, clientY: 500 }, 2);
    mouse.move(surface(), { clientX: 550, clientY: 500 }, 2);
    mouse.up(surface(), { clientX: 550, clientY: 500 }, 2);

    mouse.move(surface(), { clientX: 60, clientY: 10 }, 0);
    expect(readout()).toBe('(0, 19)');
  });

  it('stops panning when it is let go, even with the left button let go last', () => {
    render(<MapCanvas />);
    wallTool('Select');

    mouse.down(surface(), { clientX: 500, clientY: 500 }, 2);
    mouse.chord(surface(), { clientX: 500, clientY: 500 }, 0, 3);
    mouse.chord(surface(), { clientX: 500, clientY: 500 }, 2, 1);
    mouse.up(surface(), { clientX: 500, clientY: 500 }, 0);
    mouse.move(surface(), px(150, 102), 0);

    expect(surface().className).toContain('cursor-pointer');
  });

  it('opens no token menu while a wall tool is up', () => {
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));
    wallTool('Draw');

    fireEvent.contextMenu(surface(), square(0, 19));

    expect(screen.queryByText('Remove from Map')).not.toBeInTheDocument();
  });

  // A pan with the right button ended in the token menu.
  it('opens no token menu while the fog tool is up', () => {
    h.set({ currentMap: mapWith({ fogEnabled: true }) });
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));
    fire('fog:updated', { mapId: 'map-a', fogState: { fogCols: 20, fogRows: 20, cellPx: 50, revealed: new Array(400).fill(false) } });
    gmMode('Fog', 'Reveal');

    fireEvent.contextMenu(surface(), square(0, 19));

    expect(screen.queryByText('Remove from Map')).not.toBeInTheDocument();
  });

  it('opens no token or door menu while the light tool is up', () => {
    h.set({ currentMap: mapWith({ wallSegments: [seg('d1', 100, 100, 200, 100, 'door-closed')] }) });
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));
    gmMode('Lights', 'Place');

    fireEvent.contextMenu(surface(), square(0, 19));
    fireEvent.contextMenu(surface(), px(150, 104));

    expect(screen.queryByText('Remove from Map')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Lock/)).not.toBeInTheDocument();
  });
});

describe('switching tools', () => {
  it('puts the wall tool away when the light tool is chosen', () => {
    render(<MapCanvas />);
    wallTool('Draw');
    gmMode('Lights', 'Place');

    click(px(100, 300));
    click(px(200, 300));

    expect(sentOf('wall:add')).toEqual([]);
    expect(sentOf('light:add')).toHaveLength(2);
  });

  // It kept the half-drawn wall, unseen, and Draw chosen again joined it.
  it('drops a half-drawn wall when the fog tool is chosen, so Draw again starts a new line', () => {
    h.set({ currentMap: mapWith({ fogEnabled: true }) });
    render(<MapCanvas />);
    fire('fog:updated', { mapId: 'map-a', fogState: { fogCols: 20, fogRows: 20, cellPx: 50, revealed: new Array(400).fill(false) } });
    wallTool('Draw');
    click(px(100, 300));

    gmMode('Fog', 'Reveal');
    gmMode('Walls', 'Draw');
    click(px(200, 300));

    expect(sentOf('wall:add')).toEqual([]);
  });
});

describe("the DM's spirit token button", () => {
  it('says what a click will do', () => {
    render(<MapCanvas />);
    openSpirit();
    expect(switchOf('Spirit tokens')).toBeChecked();

    turn('Spirit tokens', false);

    // The card stays open, so the new state shows at once.
    expect(within(screen.getByRole('region', { name: 'DM tools' })).getByRole('switch', { name: 'Spirit tokens' })).not.toBeChecked();
  });
});

describe('Preview Player View', () => {
  // The top bar's places for As player and Mapmaker (DesktopTable), which the map portals into.
  let asPlayerSlot: HTMLElement;
  let mapmakerSlot: HTMLElement;
  beforeEach(() => {
    asPlayerSlot = document.body.appendChild(document.createElement('div'));
    mapmakerSlot = document.body.appendChild(document.createElement('div'));
    useTableChrome.setState({ asPlayerSlot, mapmakerSlot });
  });
  afterEach(() => {
    useTableChrome.setState({ asPlayerSlot: null, mapmakerSlot: null });
    asPlayerSlot.remove();
    mapmakerSlot.remove();
  });
  const asPlayerButton = () => within(asPlayerSlot).queryByRole('button', { name: 'View' });
  const asPlayerList = () => screen.getByRole('group', { name: 'View' });
  /** The list closes a moment after a row's press (TopBarMenu). */
  const listClosed = () => waitFor(() => expect(screen.queryByRole('group', { name: 'View' })).toBeNull());
  const openTokens = () => fireEvent.click(within(asPlayerList()).getByRole('button', { name: 'Tokens' }));
  /** Open As player, press the row named `row`, and wait for the list to close. */
  async function asPlayer(row: string) {
    fireEvent.click(asPlayerButton()!);
    if (row === 'Goblin') openTokens();
    fireEvent.click(within(asPlayerList()).getByRole('button', { name: row }));
    await listClosed();
  }
  /** The preview as the goblin, the one choice, which the old Preview button started with. */
  async function startPreview() {
    await asPlayer('Goblin');
    // The preview is on: Goblin is the one previewed, and the way back is offered.
    fireEvent.click(asPlayerButton()!);
    expect(within(asPlayerList()).getByRole('button', { name: 'Nobody (DM view)' })).toBeInTheDocument();
    openTokens();
    expect(within(asPlayerList()).getByRole('button', { name: 'Goblin' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(asPlayerButton()!);
  }

  // Mistwarden: on every map, as the View menu holds the GM's own view's switches too.
  it('is offered to the DM on every map, and not to a player', () => {
    h.set({ currentMap: mapWith({ fogEnabled: true }) });
    const { unmount } = render(<MapCanvas />);
    expect(asPlayerButton()).toBeInTheDocument();
    unmount();

    h.set({ currentMap: mapWith() });
    const plain = render(<MapCanvas />);
    expect(asPlayerButton()).toBeInTheDocument();
    plain.unmount();

    h.set({ userRole: 'PLAYER', currentMap: mapWith({ fogEnabled: true, lightingEnabled: true }) });
    render(<MapCanvas />);
    expect(asPlayerButton()).toBeNull();
  });

  it('is not offered while Mapmaker is on', async () => {
    // Mapmaker paints on a canvas of its own, which jsdom does not give.
    const contexts = new Map<HTMLCanvasElement, CanvasRenderingContext2D>();
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value(this: HTMLCanvasElement) {
        if (!contexts.has(this)) contexts.set(this, recordingContext(this).ctx);
        return contexts.get(this);
      },
    });
    try {
      // A map with no picture offers Mapmaker.
      h.set({ currentMap: mapWith({ fogEnabled: true, imageUrl: '' }) });
      render(<MapCanvas />);
      expect(asPlayerButton()).toBeInTheDocument();
      fireEvent.click(await within(mapmakerSlot).findByRole('button', { name: 'Mapmaker' }));
      // Paint opens once it has looked for a kept draft.
      await waitFor(() => expect(within(mapmakerSlot).getByRole('button', { name: 'Mapmaker' })).toHaveAttribute('aria-pressed', 'true'));
      expect(asPlayerButton()).toBeNull();
    } finally {
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
    }
  });

  // So a voice command for the words on a button finds it.
  it('is named by the words it shows, with the preview off and on', async () => {
    h.set({ currentMap: mapWith({ fogEnabled: true }) });
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));

    fireEvent.click(asPlayerButton()!);
    expect(asPlayerButton()).toHaveAttribute('aria-expanded', 'true');
    // Each choice is named by its words alone; its line of help describes it.
    const choices = within(asPlayerList()).getAllByRole('button', { pressed: false }).concat(within(asPlayerList()).getAllByRole('button', { pressed: true }))
      .filter((b) => b.hasAttribute('data-menu-row'));
    expect(choices.map((b) => b.getAttribute('aria-label')).sort()).toEqual(['Follow my selection', 'Nobody (DM view)']);
    expect(within(asPlayerList()).getByRole('button', { name: 'Tokens' })).toHaveAccessibleDescription('Through one token’s eyes.');
    expect(within(asPlayerList()).getByRole('button', { name: 'Follow my selection' })).toHaveAccessibleDescription('Look through whichever token you select.');
    expect(within(asPlayerList()).getByRole('button', { name: 'Nobody (DM view)' })).toHaveAttribute('aria-pressed', 'true');
    openTokens();
    fireEvent.click(within(asPlayerList()).getByRole('button', { name: 'Goblin' }));
    // A row starts the preview and closes the list.
    await listClosed();

    fireEvent.click(asPlayerButton()!);
    // The one looked through is named on its group's row.
    expect(within(asPlayerList()).getByRole('button', { name: 'Tokens' })).toHaveAccessibleDescription('Goblin');
    openTokens();
    expect(within(asPlayerList()).getByRole('button', { name: 'Goblin' })).toHaveAttribute('aria-pressed', 'true');
    // Back to the whole list, which stays open.
    fireEvent.click(within(asPlayerList()).getByRole('button', { name: 'Tokens' }));
    fireEvent.click(within(asPlayerList()).getByRole('button', { name: 'Nobody (DM view)' }));
    await listClosed();

    fireEvent.click(asPlayerButton()!);
    expect(within(asPlayerList()).getByRole('button', { name: 'Nobody (DM view)' })).toHaveAttribute('aria-pressed', 'true');
    openTokens();
    expect(within(asPlayerList()).getByRole('button', { name: 'Goblin' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('can still be ended after fog and lighting are both turned off', async () => {
    h.set({ currentMap: mapWith({ fogEnabled: true }) });
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));
    await startPreview();

    openGmTab('Fog');
    turn('Fog', false);

    await asPlayer('Nobody (DM view)');
    expect(asPlayerButton()).not.toHaveAttribute('aria-pressed');
    expect(asPlayerButton()).toHaveClass('size-11');
    expect(asPlayerButton()).not.toHaveClass('bg-brand/20!');
  });

  it('still places a light, so the DM sees its effect as the player does', async () => {
    h.set({ currentMap: mapWith({ lightingEnabled: true }) });
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));
    gmMode('Lights', 'Place');
    await startPreview();

    click(px(400, 400));

    expect(sentOf('light:add')).toHaveLength(1);
  });

  it('does not select or drag a light, since the light markers are hidden', async () => {
    const lamp: LightSource = { id: 'l1', x: 250, y: 250, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };
    h.set({ currentMap: mapWith({ lightingEnabled: true, lights: [lamp] }) });
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));
    gmMode('Lights', 'Select');
    await startPreview();

    drag(px(255, 250), px(280, 280), px(300, 310));

    expect(sentOf('light:update')).toEqual([]);
  });
});

describe("the token menu's Hide, Obscure and Spirit layer actions", () => {
  const refused = (message?: string) => Object.assign(new Error('refused'), { response: { status: 409, data: message ? { message } : {} } });

  it.each([
    ['Hide from Players', {}],
    ['Obscure Identity', {}],
    ['Spirit layer', {}],
    ['Spirit layer', { layer: 'spirit' }],
  ] as const)('say why when %s is refused', async (item, extra) => {
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19, extra as Partial<Token>));
    h.updateToken.mockRejectedValue(refused('The map is being changed by someone else'));

    fireEvent.contextMenu(surface(), square(0, 19));
    fireEvent.click(menuRow(item));

    expect(await screen.findByText('The map is being changed by someone else.')).toBeInTheDocument();
  });

  it('say so in plain words when the server gives no reason', async () => {
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));
    h.updateToken.mockRejectedValue(refused());

    fireEvent.contextMenu(surface(), square(0, 19));
    fireEvent.click(menuRow('Hide from Players'));

    expect(await screen.findByText('Could not hide the token from players.')).toBeInTheDocument();
  });
});

describe('a character dropped from the roster', () => {
  const drag = JSON.stringify({ type: 'character-token', characterId: 'char-1', name: 'Aria', imageUrl: '', userId: 'player-1' });
  const drop = () => {
    const container = surface().parentElement!.parentElement!;
    fireEvent.drop(container, { clientX: 125, clientY: 125, dataTransfer: { getData: () => drag } });
  };

  it('says why when the map refuses it', async () => {
    render(<MapCanvas />);
    h.addToken.mockRejectedValue(Object.assign(new Error('refused'), { response: { status: 400, data: { message: 'This map already has the most tokens it can hold' } } }));

    drop();

    expect(await screen.findByText('This map already has the most tokens it can hold.')).toBeInTheDocument();
  });

  it('says so in plain words when the server gives no reason', async () => {
    render(<MapCanvas />);
    h.addToken.mockRejectedValue(new Error('network down'));

    drop();

    expect(await screen.findByText('Could not place Aria on the map.')).toBeInTheDocument();
  });
});

describe("a player's right-click on a token", () => {
  // The token menu's box, drawn whether or not anything in it applies.
  const tokenMenu = () => document.querySelector('.fixed.z-50.rounded-xl');

  it('opens nothing for a creature, where the menu would offer them nothing', () => {
    h.set({ userRole: 'PLAYER' });
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19), token('tok-crate', 'Crate', 2, 19, { type: TokenType.OBJECT }));

    fireEvent.contextMenu(surface(), square(0, 19));
    expect(tokenMenu()).toBeNull();
    fireEvent.contextMenu(surface(), square(2, 19));
    expect(tokenMenu()).toBeNull();
  });

  it('still opens the menu for the DM', () => {
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));

    fireEvent.contextMenu(surface(), square(0, 19));

    expect(tokenMenu()).not.toBeNull();
  });
});

// A spectator made a player again can drag their token at once. A spectator's
// press on it, which takes nothing, drags the map, so the token is found
// where the map now draws it.
describe('a spectator made a player again', () => {
  it('carries their own token from where the map draws it', () => {
    h.set({ userRole: 'PLAYER' });
    render(<MapCanvas />);
    show(token('tok-mine', 'Aldra', 5, 10, { type: TokenType.PLAYER, controlledBy: 'me' }));

    act(() => h.set({ userRole: 'SPECTATOR' }));
    drag(square(5, 10), px(275, 525), px(275, 625));
    expect(sentOf('token.move.start')).toEqual([]);

    act(() => h.set({ userRole: 'PLAYER' }));
    // Where it stood on screen before the drag is now three squares above it.
    drag(square(5, 10), square(6, 10));
    expect(sentOf('token.move.start')).toEqual([]);
    // That drag panned the map a square right, so the token is now drawn at (6, 7).
    drag(square(6, 7), square(8, 7));
    expect(sentOf('token.move.start')).toEqual([{ tokenId: 'tok-mine', mapId: 'map-a' }]);
  });
});

describe('letting go of the mouse outside the map', () => {
  const releaseOutside = (button = 0) => mouse.up(document.body, px(1200, 300), button);

  it('finishes an erase stroke', () => {
    render(<MapCanvas />);
    wallTool('Erase');

    down(px(150, 110));
    move(px(350, 110));
    mouse.leave(surface(), 1);
    releaseOutside();

    expect(lastWalls()).toEqual([]);
    h.sent.length = 0;
    mouse.move(surface(), px(150, 110), 0);
    expect(sentOf('walls:replace')).toEqual([]);
  });

  it('finishes a brush stroke', () => {
    render(<MapCanvas />);
    wallTool('Brush');

    down(px(100, 300));
    move(px(200, 300));
    move(px(300, 300));
    mouse.leave(surface(), 1);
    releaseOutside();

    expect(lastWalls().slice(2)).toEqual([{ x1: 100, y1: 300, x2: 300, y2: 300, type: 'wall' }]);
  });

  // The mouse is never captured: a pan stops at the map's edge, as it
  // always has, and does not start again when the pointer comes back.
  it('stops a pan at the edge of the map', () => {
    const capture = vi.spyOn(Element.prototype, 'setPointerCapture');
    try {
      render(<MapCanvas />);

      down({ clientX: 500, clientY: 500 });
      move({ clientX: 550, clientY: 500 });
      mouse.leave(surface(), 1);
      move({ clientX: 600, clientY: 500 });
      releaseOutside();

      mouse.move(surface(), { clientX: 60, clientY: 10 }, 0);
      expect(readout()).toBe('(0, 19)');
      expect(capture).not.toHaveBeenCalled();
    } finally {
      capture.mockRestore();
    }
  });

  // A right-button pan left on blocked the select tool's hover, so a wall
  // under the pointer no longer showed it could be picked.
  it('ends a right-button pan', () => {
    render(<MapCanvas />);
    wallTool('Select');

    mouse.down(surface(), { clientX: 500, clientY: 500 }, 2);
    mouse.leave(surface(), 2);
    releaseOutside(2);
    mouse.move(surface(), px(150, 102), 0);

    expect(surface().className).toContain('cursor-pointer');
  });

  it('ends a right-button pan when the right button is let go out there before the left', () => {
    render(<MapCanvas />);
    wallTool('Select');

    mouse.down(surface(), { clientX: 500, clientY: 500 }, 2);
    mouse.chord(surface(), { clientX: 500, clientY: 500 }, 0, 3);
    mouse.leave(surface(), 3);
    mouse.chord(document.body, px(1200, 300), 2, 1);
    releaseOutside(0);
    mouse.move(surface(), px(150, 102), 0);

    expect(surface().className).toContain('cursor-pointer');
  });
});

describe('switching maps', () => {
  const mapB = () => ({ ...mapWith({ wallSegments: [seg('b1', 100, 500, 200, 500)] }), id: 'map-b', name: 'Map B' }) as unknown as CampaignMap;
  const switchMap = () => act(() => { h.set({ currentMap: mapB() }); });

  it('puts a carried token back on the map it came from', () => {
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));
    down(square(0, 19));
    move(square(3, 19));

    switchMap();

    expect(lastOf('token.move')).toEqual({ tokenId: 'tok-goblin', mapId: 'map-a', x: 0, y: 19 });
    up(square(5, 10));
    expect(sentOf('token.move.end')).toEqual([]);
  });

  it('drops a half-drawn wall', () => {
    render(<MapCanvas />);
    wallTool('Draw');
    click(px(100, 300));

    switchMap();
    click(px(200, 300));

    expect(sentOf('wall:add')).toEqual([]);
  });

  it('drops the corners of a half-drawn polygon', () => {
    render(<MapCanvas />);
    wallTool('Polygon');
    click(px(500, 500));
    click(px(700, 500));

    switchMap();
    click(px(700, 700));
    click(px(700, 700));

    expect(sentOf('walls:replace')).toEqual([]);
  });

  it('drops the wall selection', () => {
    render(<MapCanvas />);
    wallTool('Select');
    press('a', { ctrlKey: true });

    switchMap();
    press('Delete');

    expect(sentOf('walls:replace')).toEqual([]);
  });
});

describe('Escape with a token carried', () => {
  it('puts the token back where it was picked up', () => {
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 0, 19));
    down(square(0, 19));
    move(square(3, 19));

    press('Escape');

    expect(lastOf('token.move')).toEqual({ tokenId: 'tok-goblin', mapId: 'map-a', x: 0, y: 19 });
    up(square(5, 19));
    expect(sentOf('token.move.end')).toEqual([]);
  });
});

describe("a player's door under manual fog", () => {
  // The door's middle is (150, 100): the squares beside it are cells 23 and 43.
  const door = seg('d1', 100, 100, 200, 100, 'door-closed');
  function asPlayer(revealed: number[]) {
    h.set({ userRole: 'PLAYER', currentMap: mapWith({ fogEnabled: true, wallSegments: [door] }) });
    render(<MapCanvas />);
    fire('fog:cells', { mapId: 'map-a', revealedCells: revealed, fogCols: 20, fogRows: 20, cellPx: 50 });
  }

  it('opens one beside a revealed square', () => {
    asPlayer([23]);
    click(px(150, 104));
    expect(sentOf('wall:update')).toHaveLength(1);
  });

  it('leaves one wholly under fog alone, as the server would refuse it', () => {
    asPlayer([0]);
    click(px(150, 104));
    expect(sentOf('wall:update')).toEqual([]);
  });
});

describe('a press on a token beside a door', () => {
  // Square (2, 17) runs from x 100 to 150 and y 100 to 150; the door is its
  // left edge. The door's reach is 12 screen pixels, which at the zoom that
  // fits a map to the screen covers most of a square.
  const door = seg('d1', 100, 100, 100, 150, 'door-closed');

  it('selects the token on a click, leaving the door', () => {
    h.set({ currentMap: mapWith({ wallSegments: [door] }) });
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 2, 17));

    click(px(105, 125));

    expect(useGameStore.getState().selectedTokenId).toBe('tok-goblin');
    expect(sentOf('token.move.start')).toEqual([]);
    expect(sentOf('wall:update')).toEqual([]);
  });

  it('carries the token on a drag, leaving the door', () => {
    h.set({ currentMap: mapWith({ wallSegments: [door] }) });
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 2, 17));

    drag(px(105, 125), square(4, 17));

    expect(sentOf('token.move.start')).toHaveLength(1);
    expect(sentOf('token.move.end')).toEqual([expect.objectContaining({ tokenId: 'tok-goblin', x: 4, y: 17 })]);
    expect(sentOf('wall:update')).toEqual([]);
  });

  it('puts a carried token down there, leaving the door', () => {
    h.set({ currentMap: mapWith({ wallSegments: [door] }) });
    render(<MapCanvas />);
    show(token('tok-goblin', 'Goblin', 5, 17));

    drag(square(5, 17), px(105, 125));

    expect(sentOf('token.move.end')).toEqual([expect.objectContaining({ tokenId: 'tok-goblin', x: 2, y: 17 })]);
    expect(sentOf('wall:update')).toEqual([]);
  });

  it('still opens the door from an empty square', () => {
    h.set({ currentMap: mapWith({ wallSegments: [door] }) });
    render(<MapCanvas />);

    click(px(105, 125));

    expect(sentOf('wall:update')).toHaveLength(1);
  });
});

describe("a player's door toggle during the DM's wall drag", () => {
  const door = seg('d1', 500, 500, 600, 500, 'door-closed');
  const opened = { ...door, type: 'door-open' as const };

  it('survives the drop of a moved selection', () => {
    h.set({ currentMap: mapWith({ wallSegments: [WALL_A, door] }) });
    render(<MapCanvas />);
    wallTool('Select');

    down(px(150, 100));
    move(px(150, 120));
    fire('wall:updated', { mapId: 'map-a', segment: opened });
    move(px(150, 150));
    up(px(150, 150));

    expect(lastWalls()).toEqual([{ ...WALL_A, y1: 150, y2: 150 }, opened]);
  });

  // The toggle arrived after the GM's last pointer move, and the GM let go
  // without moving again: the drop took the walls as drawn, where the toggle
  // had put the door back where it started.
  it('moves with the selection when it lands after the last move', () => {
    h.set({ currentMap: mapWith({ wallSegments: [WALL_A, door] }) });
    render(<MapCanvas />);
    wallTool('Select');
    drag(px(50, 50), px(650, 550));

    down(px(150, 100));
    move(px(150, 150));
    fire('wall:updated', { mapId: 'map-a', segment: opened });
    up(px(150, 150));

    expect(lastWalls()).toEqual([{ ...WALL_A, y1: 150, y2: 150 }, { ...opened, y1: 550, y2: 550 }]);
  });

  it('keeps a dragged door endpoint where it was dropped when it lands after the last move', () => {
    h.set({ currentMap: mapWith({ wallSegments: [WALL_A, door] }) });
    render(<MapCanvas />);
    wallTool('Select');

    down(px(600, 500));
    move(px(650, 500));
    fire('wall:updated', { mapId: 'map-a', segment: opened });
    up(px(650, 500));

    expect(lastWalls()).toEqual([WALL_A, { ...opened, x2: 650 }]);
  });

  it("survives the undo of an endpoint drag", () => {
    h.set({ currentMap: mapWith({ wallSegments: [WALL_A, door] }) });
    render(<MapCanvas />);
    wallTool('Select');

    down(px(200, 100));
    move(px(220, 100));
    fire('wall:updated', { mapId: 'map-a', segment: opened });
    move(px(250, 100));
    up(px(250, 100));
    press('z', { ctrlKey: true });

    expect(lastWalls()).toEqual([WALL_A, opened]);
  });
});

describe('the spirit crossing sound', () => {
  it('closes its audio context when the map goes away', () => {
    const close = vi.fn().mockResolvedValue(undefined);
    class FakeAudioContext {
      state = 'running';
      close = close;
      resume() {}
      createOscillator(): never { throw new Error('no audio here'); }
    }
    vi.stubGlobal('AudioContext', FakeAudioContext);
    try {
      const { unmount } = render(<MapCanvas />);
      fire('spirit_layer.toggled', { campaignId: 'campaign-1', visible: true });

      unmount();

      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('moving the pointer', () => {
  // Each move stored the square under the pointer as a new object, so the
  // whole canvas re-rendered for every pixel of movement, and each render
  // put the wheel listener on again.
  it('renders again only when the pointer reaches another square', () => {
    let commits = 0;
    render(<Profiler id="map" onRender={() => { commits += 1; }}><MapCanvas /></Profiler>);
    mouse.move(surface(), px(110, 110), 0);
    // React may render once more right after a state change before it can
    // skip an update that leaves the state as it is; a second move settles it.
    mouse.move(surface(), px(111, 110), 0);
    const before = commits;

    for (const x of [112, 115, 120, 130, 140]) mouse.move(surface(), px(x, 110), 0);

    expect(commits).toBe(before);
  });

  it('puts the wheel listener on once', () => {
    const attach = vi.spyOn(HTMLCanvasElement.prototype, 'addEventListener');
    try {
      render(<MapCanvas />);
      for (const x of [60, 160, 260, 360]) mouse.move(surface(), px(x, 110), 0);
      expect(attach.mock.calls.filter(([type]) => type === 'wheel')).toHaveLength(1);
    } finally {
      attach.mockRestore();
    }
  });
});

// A refused Global Illumination change put the switch back and said nothing,
// so the GM could not tell it had been refused, or why.
describe('the Global Illumination switch', () => {
  it('says why a change was refused, and shows the switch as the map has it', async () => {
    h.set({ currentMap: mapWith({ lightingEnabled: true, globalIllumination: true }) });
    vi.mocked(mapService.updateMap).mockRejectedValueOnce({ response: { status: 429, data: { message: 'Too many requests, please slow down' } } });
    render(<MapCanvas />);
    openGmTab('Lights');
    await act(async () => { turn('Global light', false); });

    expect(await screen.findByText('Too many requests, please slow down.')).toBeTruthy();
    expect(switchOf('Global light')).toBeChecked();
  });
});

// The badge was a 20% tint over the map, so its words were lost over a
// light or busy picture.
describe('the Spirit layer badge', () => {
  it('sits on an opaque backing, in its own colours', () => {
    h.set({ userRole: 'PLAYER', playerSpiritVisible: true });
    render(<MapCanvas />);

    const words = screen.getByText('Spirit layer');
    const tint = words.parentElement as HTMLElement;
    const backing = tint.parentElement as HTMLElement;
    expect(backing.className.split(/\s+/)).toContain('bg-parchment');
    // Over the map, in the band it shares with the toolbar.
    expect((backing.parentElement as HTMLElement).className.split(/\s+/)).toContain('absolute');
    expect(tint.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-spirit-purple/20', 'border-spirit-purple/40']));
    expect(words.className.split(/\s+/)).toContain('text-spirit-ink');
  });
});
