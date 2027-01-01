/**
 * The wide layout's map rail and the map's menus: what a screen reader calls
 * the buttons, their size for a finger, and how the rail fits a short map.
 * jsdom evaluates no media query and lays nothing out, so the size is checked
 * as the classes that set it, and the fit as the rail's columns and the
 * places the panels at the map's top are given from the boxes a browser
 * would measure.
 *
 * The stand-ins are those of MapCanvasTools.test.tsx: the role and current
 * map live in a store the test changes, and the socket records what the page
 * sends. Canvas drawing is switched off.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import type { CampaignMap, Token } from '@/types';
import type { WallSegment } from '@/types/walls';
import { mouse } from '@/test/pointer';

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = {
    userRole: 'GM' as string,
    spiritTool: true,
    currentMap: null as unknown,
    playerSpiritVisible: false as boolean,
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

// No QueryClientProvider here: no area in this file follows a character, so the card reads no library rows.
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', async (original) => ({ ...(await original<object>()), useLinkedSpells: () => ({ linked: [], loading: false }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', async () => {
  const { useSyncExternalStore } = await import('react');
  const mapActions = (await import('@/test/viewedMapContext')).mapActionsFor(() => h.state.currentMap, () => undefined);
  const noop = () => undefined;
  const campaign = {
    id: 'campaign-1', name: 'Test', spiritLayerEnabled: false, get spiritLayerTool() { return h.state.spiritTool; }, status: 'ACTIVE', memberships: [], characters: [],
    maps: [{ id: 'map-a', name: 'Map A' }, { id: 'map-b', name: 'Map B' }],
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
        playerSpiritVisible: h.state.playerSpiritVisible,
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

import { useTableChrome } from '@/stores/tableChromeStore';
import { PLACE_SPELL_AREA_EVENT } from '@/utils/spells';
import { GM_TOUR, pageDom, revealStep } from '../tour/tourSteps';
import MapCanvas from '../MapCanvas';
import mapService from '@/services/map.service';
import { choose, radio, switchOf, turn } from '@/test/railCards';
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
function token(id: string, name: string, x: number, y: number): Token {
  return {
    id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 },
    layer: 'token', visible: true, type: 'npc', conditions: [],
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

const classesOf = (el: Element) => el.className.split(/\s+/);

/** The buttons of the menu open now. */
const menuButtons = () => {
  const first = screen.getByText(/^(Edit|Open Door)$/);
  return Array.from(first.closest('.fixed')!.querySelectorAll('button'));
};

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});

beforeEach(() => {
  h.sent.length = 0;
  h.handlers.clear();
  useGameStore.getState().setTokens([]);
  h.set({ userRole: 'GM', spiritTool: true, currentMap: mapWith(), playerSpiritVisible: false });
});

/** The wide layout's rail on the map's right edge (map/MapRail.tsx). */
const rail = () => screen.getByRole('navigation', { name: 'Map tools' });
/** The rail's buttons, by their names, in the order they stand. */
const railNames = (el: HTMLElement = rail()) =>
  within(el).getAllByRole('button').filter((b) => b.closest('[data-rail-cell]')).map((b) => b.getAttribute('aria-label')).filter(Boolean);
/** Open the rail's popover behind the cell named `cell`. */
function openPopover(cell: string) {
  fireEvent.click(within(rail()).getByRole('button', { name: cell }));
  return screen.getByRole('group', { name: cell });
}

const openSpirit = () => {
  fireEvent.click(screen.getByRole('button', { name: 'DM tools' }));
  fireEvent.click(within(screen.getByRole('region', { name: 'DM tools' })).getByRole('tab', { name: 'Spirit' }));
  return screen.getByRole('region', { name: 'DM tools' });
};

describe('the spirit layer switch', () => {
  it.each([true, false])('on: %s, the DM tools have the Spirit tab', (tool) => {
    h.set({ spiritTool: tool });
    render(<MapCanvas />);
    fireEvent.click(screen.getByRole('button', { name: 'DM tools' }));
    const tab = within(screen.getByRole('region', { name: 'DM tools' })).queryByRole('tab', { name: 'Spirit' });
    expect(tab !== null).toBe(tool);
  });
});

describe("the rail's names", () => {
  // Each button shows only an icon; its name is its aria-label, and the
  // tooltip shows that name (on hover, focus or a finger's hold), so no
  // title doubles it.
  it('gives every button the name its tooltip shows', () => {
    vi.useFakeTimers();
    try {
      render(<MapCanvas />);
      fireEvent.click(within(rail()).getByRole('button', { name: 'Measure' }));

      // The Measure card beside its cell is not the rail's: its Close has a title of its own.
      const cells = within(rail()).getAllByRole('button').filter((b) => !b.closest('section') && b.closest('[data-rail-cell]'));
      expect(cells.map((b) => b.getAttribute('aria-label'))).toEqual([
        'Hide tools', 'Measure', 'Spell area', 'Ping', 'Draw', 'Laser pointer', 'Select tokens', 'Active effects', 'DM tools', 'Grid', 'Zoom out', 'Zoom in', 'Fit map',
      ]);
      for (const button of cells) {
        expect(button).not.toHaveAttribute('title');
        // Measure's name stays off its open card.
        if (button.getAttribute('aria-label') === 'Measure') continue;
        // A mouse resting on it shows its name after a moment.
        fireEvent.pointerOver(button, { pointerType: 'mouse' });
        act(() => { vi.advanceTimersByTime(400); });
        expect(screen.getByRole('tooltip')).toHaveTextContent(button.getAttribute('aria-label')!);
        fireEvent.pointerOut(button, { pointerType: 'mouse' });
        expect(screen.queryByRole('tooltip')).toBeNull();
      }

      const gridCard = openPopover('Grid');
      expect(within(gridCard).getAllByRole('switch').map((g) => g.getAttribute('aria-label'))).toEqual(['Grid', 'Place freely', 'Grid lines']);
      expect(within(gridCard).getAllByRole('radiogroup').map((g) => g.getAttribute('aria-label'))).toEqual(['Line color', 'Line width', 'Snap tokens']);
      fireEvent.keyDown(document, { key: 'Escape' });
      openSpirit();
      expect(switchOf('Spirit tokens')).toBeChecked();
    } finally {
      vi.useRealTimers();
    }
  });

  // On a touch screen a press held for half a second shows the name, and
  // the click that follows does nothing else.
  it('shows a name for a finger held on a button, and does nothing more', () => {
    vi.useFakeTimers();
    try {
      render(<MapCanvas />);
      const measure = within(rail()).getByRole('button', { name: 'Measure' });

      fireEvent.pointerDown(measure, { pointerType: 'touch' });
      act(() => { vi.advanceTimersByTime(500); });
      expect(screen.getByRole('tooltip')).toHaveTextContent('Measure');
      fireEvent.pointerUp(measure, { pointerType: 'touch' });
      fireEvent.click(measure);

      expect(measure).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(measure);
      expect(measure).toHaveAttribute('aria-pressed', 'true');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows what a control is set to now', () => {
    render(<MapCanvas />);
    const grid = openPopover('Grid');
    choose('Line color', 'Light', grid);
    // The scene's grid takes the colour, and a swatch keeps its popover open.
    expect(vi.mocked(mapService.updateMap)).toHaveBeenCalledWith(expect.anything(), 'map-a', { gridColor: '#ffffff' });
    expect(screen.getByRole('group', { name: 'Grid' })).toBe(grid);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Grid' })).toBeNull();

    openSpirit();
    const spirit = screen.getByRole('region', { name: 'DM tools' });
    turn('Spirit tokens', false, spirit);
    expect(switchOf('Spirit tokens', spirit)).not.toBeChecked();
  });

  // Toggle Grid is a row now, its state its pressed state; a press outside closes the popover.
  it('toggles the grid from its popover, which a press outside closes', () => {
    render(<MapCanvas />);
    const grid = openPopover('Grid');
    expect(within(rail()).getByRole('button', { name: 'Grid' })).toHaveAttribute('aria-expanded', 'true');
    turn('Grid', false, grid);

    expect(switchOf('Grid', grid)).not.toBeChecked();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('group', { name: 'Grid' })).toBeNull();
  });

  // Grid was drawn pressed whenever the grid showed, and its popover stayed
  // open beside another card: one thing at a time on the rail.
  it('draws Grid pressed only while its popover is open, and opens one rail popover at a time', () => {
    render(<MapCanvas />);
    const gridCell = () => within(rail()).getByRole('button', { name: 'Grid' });
    expect(gridCell().className).not.toContain('bg-brand/20');
    openPopover('Grid');
    fireEvent.click(within(rail()).getByRole('button', { name: 'Ping' }));
    expect(screen.queryByRole('group', { name: 'Grid' })).toBeNull();
    expect(within(rail()).getByRole('button', { name: 'Ping' })).toHaveAttribute('aria-pressed', 'true');

    openPopover('Grid');
    expect(within(rail()).getByRole('button', { name: 'Ping' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(within(rail()).getByRole('button', { name: 'Measure' }));
    expect(screen.queryByRole('group', { name: 'Grid' })).toBeNull();
    expect(gridCell()).toHaveAttribute('aria-expanded', 'false');
  });
});

describe("the rail's size", () => {
  // Its cells are 40 pixels with a mouse and 44 on a touch screen: classes,
  // as jsdom evaluates no media query; the popovers' rows are as tall.
  it('sizes every button for a finger', () => {
    render(<MapCanvas />);
    fireEvent.click(within(rail()).getByRole('button', { name: 'Measure' }));

    for (const button of within(rail()).getAllByRole('button')) {
      // The card's X is the dialogs' X (CLOSE_BUTTON): 44 px for every pointer.
      const classes = classesOf(button);
      expect(classes.includes('size-11') || (classes.includes('size-10') && classes.includes('pointer-coarse:size-11'))).toBe(true);
    }
    for (const row of within(openPopover('Grid')).getAllByRole('button')) {
      expect(classesOf(row)).toEqual(expect.arrayContaining(['min-h-10', 'pointer-coarse:min-h-11']));
    }
  });
});

// Its shape buttons were about 26 pixels tall and its presets about 22.
describe("the Spell area card's size", () => {
  it('sizes its buttons and its Snap segments for a finger', () => {
    render(<MapCanvas />);
    fireEvent.click(screen.getByRole('button', { name: 'Spell area' }));
    // A placement, so the card offers Clear placement.
    const canvas = document.querySelector('canvas[class*="cursor-"]')!;
    mouse.down(canvas, { clientX: 125, clientY: 125 });
    mouse.up(canvas, { clientX: 125, clientY: 125 });

    const card = screen.getByRole('region', { name: 'Spell area' });
    // The soft card button is 44 px for every pointer (Blocks-2, B21).
    expect(classesOf(within(card).getByRole('button', { name: 'Clear placement' }))).toContain('h-11');
    // The card's segments are 44 px at any pointer; the common sizes 40 in a 44 px track, beside the 44 px number box (round 7).
    for (const name of ['10', '15', '20', '30']) expect(classesOf(radio('Common sizes in feet', name, card))).toContain('h-10');
    for (const name of ['Grid', 'Off']) expect(classesOf(radio('Snap', name, card))).toContain('h-11');
  });
});

describe('Active effects', () => {
  // The GM's overview (approved token mock, card 6): a card beside its cell; a row's tap selects the token.
  it('opens beside its cell, lists the tokens with a state, and selects one by a tap', () => {
    render(<MapCanvas />);
    act(() => { useGameStore.getState().setTokens([{ ...token('tok-goblin', 'Goblin', 0, 19), conditions: ['Prone'] }, token('tok-crate', 'Crate', 2, 19)]); });
    fireEvent.click(within(rail()).getByRole('button', { name: 'Active effects' }));
    const card = screen.getByRole('region', { name: 'Active effects' });
    const row = within(card).getByRole('button', { name: 'Goblin: Prone. Show its details' });
    expect(within(card).queryByText('Crate')).toBeNull();
    fireEvent.click(row);
    expect(useGameStore.getState().selectedTokenIds).toEqual(['tok-goblin']);
    // A second press on its cell puts it away.
    fireEvent.click(within(rail()).getByRole('button', { name: 'Active effects' }));
    expect(screen.queryByRole('region', { name: 'Active effects' })).toBeNull();
  });
});

describe('the menus on a touch screen', () => {
  // Each item was 36 pixels tall.
  it("makes the token menu's items, and the maps it moves a token to, tall enough for a finger", () => {
    render(<MapCanvas />);
    act(() => { useGameStore.getState().setTokens([token('tok-goblin', 'Goblin', 0, 19)]); });

    fireEvent.contextMenu(surface(), square(0, 19));
    fireEvent.click(screen.getByText('Move to scene'));

    const items = menuButtons();
    expect(items.map((b) => b.textContent)).toContain('Map B');
    for (const item of items) expect(classesOf(item)).toContain('pointer-coarse:min-h-11');
  });

  // At 44 pixels an item, the GM's menu for a player's token runs to about
  // 600 pixels, more than a tablet in landscape shows; it went off the
  // bottom of the screen with no way to scroll to its last items. Only there:
  // a scrolling menu would cut the sides off a keyboard's focus ring, and a
  // mouse's menu of 36-pixel items fits.
  it('keeps the token menu and the door menu within the screen on a touch screen, scrolling inside', () => {
    const door: WallSegment = { id: 'd1', x1: 100, y1: 100, x2: 200, y2: 100, type: 'door-closed' };
    h.set({ currentMap: mapWith({ wallSegments: [door] }) });
    render(<MapCanvas />);
    act(() => { useGameStore.getState().setTokens([token('tok-goblin', 'Goblin', 0, 19)]); });
    const capped = ['pointer-coarse:max-h-[calc(100dvh-1rem)]', 'pointer-coarse:overflow-y-auto', 'pointer-coarse:overscroll-contain'];

    fireEvent.contextMenu(surface(), square(0, 19));
    expect(classesOf(screen.getByText('Edit').closest('.fixed')!)).toEqual(expect.arrayContaining(capped));

    fireEvent.click(document.body);
    fireEvent.contextMenu(surface(), px(150, 104));
    expect(classesOf(screen.getByText('Open Door').closest('.fixed')!)).toEqual(expect.arrayContaining(capped));
  });

  // Opening Move to scene made the menu taller where it already stood, so its
  // foot could pass the bottom of the screen.
  it('places the token menu again when Move to scene opens, so it stays on the screen', () => {
    render(<MapCanvas />);
    act(() => { useGameStore.getState().setTokens([token('tok-goblin', 'Goblin', 0, 9)]); });

    // Opened at y 525 on a window 768 tall, where it fits below the point.
    fireEvent.contextMenu(surface(), square(0, 9));
    const menu = screen.getByText('Edit').closest<HTMLElement>('.fixed')!;
    expect(menu.style.top).toBe('525px');

    // With the maps listed it is 400 tall, so it opens upward from the point.
    menu.getBoundingClientRect = () => ({ left: 25, top: 525, width: 200, height: 400, right: 225, bottom: 925, x: 25, y: 525, toJSON: () => ({}) }) as DOMRect;
    fireEvent.click(screen.getByText('Move to scene'));
    expect(menu.style.top).toBe('125px');
  });

  // A window lower than the menu, with a mouse: its last items could not be reached.
  it('lets the token menu scroll in a window too low for it, submenus opening inside it', () => {
    render(<MapCanvas />);
    act(() => { useGameStore.getState().setTokens([token('tok-goblin', 'Goblin', 0, 9)]); });
    const tall = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => box(0, 0, 200, window.innerHeight + 100));
    try {
      fireEvent.contextMenu(surface(), square(0, 9));
      const menu = screen.getByText('Edit').closest<HTMLElement>('.fixed')!;
      expect(classesOf(menu)).toEqual(expect.arrayContaining(['max-h-[calc(100dvh-1rem)]', 'overflow-y-auto']));
      expect(menu.style.top).toBe('8px');
      fireEvent.click(screen.getByText('Move to scene'));
      // In place under its row: a box beside it would be cut off by the scrolling menu.
      expect(screen.getByRole('group', { name: 'Move to scene' }).className).not.toContain('absolute');
    } finally {
      tall.mockRestore();
    }
  });

  it('measures anew when another token\'s menu takes the place of one that scrolled', () => {
    render(<MapCanvas />);
    act(() => { useGameStore.getState().setTokens([token('tok-goblin', 'Goblin', 0, 9), token('tok-wolf', 'Wolf', 3, 9)]); });
    const tall = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => box(0, 0, 200, window.innerHeight + 100));
    try {
      fireEvent.contextMenu(surface(), square(0, 9));
    } finally {
      tall.mockRestore();
    }
    const menu = () => screen.getByText('Edit').closest<HTMLElement>('.fixed')!;
    expect(classesOf(menu())).toContain('overflow-y-auto');
    fireEvent.contextMenu(surface(), square(3, 9));
    expect(classesOf(menu())).not.toContain('overflow-y-auto');
  });

  it("makes the door menu's items tall enough for a finger", () => {
    const door: WallSegment = { id: 'd1', x1: 100, y1: 100, x2: 200, y2: 100, type: 'door-closed' };
    h.set({ currentMap: mapWith({ wallSegments: [door] }) });
    render(<MapCanvas />);

    fireEvent.contextMenu(surface(), px(150, 104));

    const items = menuButtons();
    expect(items.map((b) => b.textContent)).toEqual(['Open Door', 'Lock Door', 'Lock and secret']);
    for (const item of items) expect(classesOf(item)).toContain('pointer-coarse:min-h-11');
  });
});

/** A box at `left, top` of `width` by `height`, as getBoundingClientRect gives it. */
const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

/** The map's box, `height` tall, as a browser reports it on a resize. */
function mapIsTall(height: number) {
  const container = rail().parentElement!;
  container.getBoundingClientRect = () => box(0, 0, 800, height);
  act(() => { window.dispatchEvent(new Event('resize')); });
}

/** A touch screen's pointer, as `(pointer: coarse)` answers it. */
function coarsePointer() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)', media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  }));
}

describe('the rail', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  // The tools, the GM's layers and the view, one column with a line between groups.
  it('stands its cells in one column on a tall map, in groups', () => {
    render(<MapCanvas />);
    mapIsTall(800);

    expect(rail()).toHaveAttribute('data-rail-columns', '1');
    expect(railNames()).toEqual(['Hide tools', 'Measure', 'Spell area', 'Ping', 'Draw', 'Laser pointer', 'Select tokens', 'Active effects', 'DM tools', 'Grid', 'Zoom out', 'Zoom in', 'Fit map']);
    // A line under the fold cell, before the GM's layers and before the view; no percent.
    const cells = Array.from(rail().querySelectorAll('[data-rail-item]')).map((item) => item.querySelector('button')?.getAttribute('aria-label') ?? '---');
    expect(cells).toEqual(['Hide tools', '---', 'Measure', 'Spell area', 'Ping', 'Draw', 'Laser pointer', 'Select tokens', '---', 'Active effects', 'DM tools', '---', 'Grid', 'Zoom out', 'Zoom in', 'Fit map']);
    expect(rail().textContent).not.toContain('%');
  });

  // The floating card's cells are 44 px for a mouse too: one column of 13 is 643 pixels, and
  // with 16 to spare it no longer fits a map 656 tall.
  it('goes to two columns on a short map, the tools inside', () => {
    render(<MapCanvas />);
    mapIsTall(656);

    expect(rail()).toHaveAttribute('data-rail-columns', '2');
    const [left, right] = Array.from(rail().querySelectorAll<HTMLElement>('[data-rail-col]'));
    expect(railNames(left)).toEqual(['Measure', 'Spell area', 'Ping', 'Draw', 'Laser pointer', 'Select tokens']);
    // The fold cell stands alone over both.
    expect(railNames(right)).toEqual(['Active effects', 'DM tools', 'Grid', 'Zoom out', 'Zoom in', 'Fit map']);

    mapIsTall(660);
    expect(rail()).toHaveAttribute('data-rail-columns', '1');
  });

  // This campaign does not let its players draw, so Draw is not offered.
  it('gives a player the view and the tools, and no layers of the DM', () => {
    h.set({ userRole: 'PLAYER' });
    render(<MapCanvas />);
    expect(railNames()).toEqual(['Hide tools', 'Measure', 'Spell area', 'Ping', 'Select tokens', 'Grid', 'Zoom out', 'Zoom in', 'Fit map']);
  });

  it('offers only the view with no map open', () => {
    h.set({ currentMap: null });
    render(<MapCanvas />);
    expect(railNames()).toEqual(['Hide tools', 'Grid', 'Zoom out', 'Zoom in', 'Fit map']);
  });

  it('folds to the top cell, and stays folded on this device', () => {
    const first = render(<MapCanvas />);
    const fold = within(rail()).getByRole('button', { name: 'Hide tools' });
    expect(fold).toHaveAttribute('aria-expanded', 'true');
    expect(fold).not.toHaveAttribute('data-on');
    fireEvent.click(fold);
    expect(railNames()).toEqual(['Show tools']);
    expect(within(rail()).getByRole('button', { name: 'Show tools' })).toHaveAttribute('aria-expanded', 'false');
    first.unmount();

    render(<MapCanvas />);
    expect(railNames()).toEqual(['Show tools']);
    fireEvent.click(within(rail()).getByRole('button', { name: 'Show tools' }));
    expect(railNames()).toContain('Fit map');
    expect(localStorage.getItem('mistwarden.railFolded')).toBe('0');
  });

  it('keeps a folded rail’s tool that is on, and what stands open', () => {
    render(<MapCanvas />);
    fireEvent.click(within(rail()).getByRole('button', { name: 'Laser pointer' }));
    fireEvent.click(within(rail()).getByRole('button', { name: 'Hide tools' }));
    expect(railNames()).toEqual(['Show tools', 'Laser pointer']);
    fireEvent.click(within(rail()).getByRole('button', { name: 'Laser pointer' }));
    expect(railNames()).toEqual(['Show tools']);

    fireEvent.click(within(rail()).getByRole('button', { name: 'Show tools' }));
    openPopover('Grid');
    const hide = within(rail()).getByRole('button', { name: 'Hide tools' });
    fireEvent.pointerDown(hide);
    fireEvent.click(hide);
    expect(railNames()).toEqual(['Show tools', 'Grid']);
    expect(screen.getByRole('group', { name: 'Grid' })).toBeInTheDocument();
  });

  // In two columns a folded rail is one, and the map's notices and cards keep clear of one.
  it('reserves one column while folded, a tool that is on under the fold cell', () => {
    render(<MapCanvas />);
    mapIsTall(656);
    const open = useTableChrome.getState().rail;
    fireEvent.click(within(rail()).getByRole('button', { name: 'Laser pointer' }));
    fireEvent.click(within(rail()).getByRole('button', { name: 'Hide tools' }));
    expect(rail()).toHaveAttribute('data-rail-columns', '1');
    expect(rail()).toHaveAttribute('data-shut');
    expect(railNames()).toEqual(['Show tools', 'Laser pointer']);
    expect(useTableChrome.getState().rail).toBeLessThan(open);
    // One 44 px cell, 4 of padding and the border each side.
    expect(useTableChrome.getState().rail).toBe(54);
  });

  it('shows the card a sheet opens on a folded rail, within reach', () => {
    localStorage.setItem('mistwarden.railFolded', '1');
    render(<MapCanvas />);
    act(() => { window.dispatchEvent(new CustomEvent(PLACE_SPELL_AREA_EVENT, { detail: { config: { shape: 'circle', radius: 20 }, element: 'fire', label: 'Burning Hands', spellId: null } })); });
    const card = screen.getByRole('region', { name: 'Spell area' });
    expect(card.closest('[inert]')).toBeNull();
    expect(rail()).toContainElement(card);
    expect(railNames()).toContain('Spell area');
  });

  it('is opened by the tour for a step that points at one of its cells', async () => {
    localStorage.setItem('mistwarden.railFolded', '1');
    render(<MapCanvas />);
    await act(() => revealStep(GM_TOUR.find((step) => step.id === 'grid')!, {
      ...pageDom, shown: (el) => !el.closest('[inert]'), press: (el) => { fireEvent.click(el); },
    }, () => false));
    expect(within(rail()).getByRole('button', { name: 'Grid' })).toBeInTheDocument();
    expect(within(rail()).getByRole('button', { name: 'Hide tools' })).toBeInTheDocument();
  });

  it('shows no hint while folded', () => {
    coarsePointer();
    localStorage.setItem('mistwarden.railFolded', '1');
    render(<MapCanvas />);
    expect(screen.queryByText('Press and hold for names.')).toBeNull();
  });

  const hint = () => screen.queryByText('Press and hold for names.');

  it('tells a touch screen to press and hold for names on its first three visits, each until it is closed', () => {
    coarsePointer();
    for (let visit = 1; visit <= 3; visit++) {
      const { unmount } = render(<MapCanvas />);
      expect(within(rail()).getByText('Press and hold for names.')).toBeInTheDocument();
      fireEvent.click(within(rail()).getByRole('button', { name: 'Close hint' }));
      expect(hint()).toBeNull();
      unmount();
    }
    render(<MapCanvas />);
    expect(hint()).toBeNull();
  });

  it('does not come back once a name has been held up', () => {
    coarsePointer();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { unmount } = render(<MapCanvas />);
      const cell = within(rail()).getByRole('button', { name: 'Measure' });
      fireEvent.pointerDown(cell, { pointerType: 'touch' });
      act(() => { vi.advanceTimersByTime(600); });
      expect(hint()).toBeNull();
      unmount();
      render(<MapCanvas />);
      expect(hint()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells a mouse nothing of the kind', () => {
    render(<MapCanvas />);
    expect(screen.queryByText('Press and hold for names.')).toBeNull();
  });
});

describe('the spirit layer label', () => {
  // The band spans the map's width at its top; the strip of it beside the
  // label is the map's: a click, a tap, a long-press or the wheel there
  // reaches the map.
  it('lets the map take what lands in the band beside it', () => {
    h.set({ userRole: 'PLAYER', playerSpiritVisible: true });
    render(<MapCanvas />);

    const label = screen.getByText('Spirit layer').closest('.animate-pulse-soft')!;
    expect(classesOf(label.parentElement!)).toContain('pointer-events-none');
    expect(classesOf(label)).toContain('pointer-events-auto');
  });

  // The label sat over the toolbar's right end, Ping under it; it stands at
  // the map's top left now, and the rail on the right edge, apart from it.
  it('stands at the map’s top left, clear of the rail', () => {
    h.set({ userRole: 'PLAYER', playerSpiritVisible: true });
    render(<MapCanvas />);

    const label = screen.getByText('Spirit layer').closest('.animate-pulse-soft')!;
    expect(classesOf(label.parentElement!)).toEqual(expect.arrayContaining(['top-2', 'left-2']));
    expect(classesOf(label)).not.toContain('ml-auto');
    expect(label.parentElement).not.toContainElement(rail());
  });
});

describe('what sits at the map’s top', () => {
  const observed: ResizeObserverCallback[] = [];
  class RecordingResizeObserver {
    constructor(callback: ResizeObserverCallback) { observed.push(callback); }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const realObserver = window.ResizeObserver;

  beforeEach(() => {
    observed.length = 0;
    Object.defineProperty(window, 'ResizeObserver', { value: RecordingResizeObserver, configurable: true });
  });
  afterEach(() => {
    Object.defineProperty(window, 'ResizeObserver', { value: realObserver, configurable: true });
    vi.unstubAllGlobals();
  });

  /**
   * The boxes a browser would give a map 800 wide and `height` tall at the
   * page's top left corner; then a resize.
   */
  function layOut(height = 800) {
    const container = rail().parentElement!;
    container.getBoundingClientRect = () => box(0, 0, 800, height);
    act(() => {
      window.dispatchEvent(new Event('resize'));
      for (const callback of observed) callback([], {} as ResizeObserver);
    });
  }

  const showGmTools = () => fireEvent.click(within(rail()).getByRole('button', { name: 'DM tools' }));

  // No toolbar on the map's top: the GM tools card starts 8 pixels under it,
  // left of the rail, 8 from the rail's edge.
  it('starts the DM tools card at the map’s top, beside the rail', () => {
    render(<MapCanvas />);
    showGmTools();
    const card = screen.getByRole('region', { name: 'DM tools' });
    const area = card.closest<HTMLElement>('[data-rail-area]')!;
    const column = card.parentElement!.parentElement!.parentElement!;
    const cell = column.parentElement!;
    area.getBoundingClientRect = () => box(0, 0, 792, 800);
    rail().getBoundingClientRect = () => box(742, 300, 50, 400);
    cell.getBoundingClientRect = () => box(747, 650, 40, 40);
    layOut();

    // 8 under the map's top, from the cell it opens from.
    expect(column.style.top).toBe('-642px');
    // Its right edge 8 left of the rail's left edge, from the cell's right: 787 - 742 + 8.
    expect(column.style.right).toBe('53px');
  });

  // A touch screen's 44-pixel cells make the rail taller; on a short map it takes two columns.
  it('puts the rail in two columns on a short touch screen, the DM tools card open', () => {
    coarsePointer();
    render(<MapCanvas />);
    showGmTools();
    layOut(800);
    expect(rail()).toHaveAttribute('data-rail-columns', '1');

    layOut(500);
    expect(rail()).toHaveAttribute('data-rail-columns', '2');
    expect(screen.getByRole('region', { name: 'DM tools' })).toBeInTheDocument();
  });
});
