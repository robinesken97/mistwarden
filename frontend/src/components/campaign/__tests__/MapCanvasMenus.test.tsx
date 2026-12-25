/**
 * The two menus a right-click (or a long-press) opens on the map, the token
 * menu and the door menu, as each viewer is shown them: their items in order,
 * how each looks (the exact classes, named below), the rules, headings,
 * tooltips and waits, the Move to Map… submenu, and what each item does.
 * These pin the menus as they are, for the GM, a player and a spectator, on
 * every kind of token and door and in Player Preview, so a change to how
 * they are built shows as a change here.
 *
 * The stand-ins are those of MapCanvasKeyboard.test.tsx: the role, the
 * session's status, the members, the characters and the maps live in a store
 * the test changes, and the socket records what the page sends. Canvas
 * drawing is switched off, so the view starts at 100% with no pan and a
 * square is 50 pixels.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within, cleanup, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CampaignRole, TokenLayer, TokenType, type CampaignMap, type RosterMember, type Token } from '@/types';
import type { WallSegment } from '@/types/walls';
import { chooseOption } from '@/test/select';
import { contact, mouse } from '@/test/pointer';
import { openCharacterMenu } from '@/test/characterMenuRows';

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
    knock: vi.fn(),
    api: {
      getCharacter: vi.fn(),
      updateToken: vi.fn(),
      addToken: vi.fn(),
      saveTokenAsTemplate: vi.fn(),
      getCreature: vi.fn(),
      moveTokens: vi.fn(),
      deleteToken: vi.fn(),
      getCampaignCharacters: vi.fn(),
    } as Record<string, ReturnType<typeof vi.fn>>,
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
    emitInitiativeAdd: record('initiative.add'),
    emitInitiativeRoll: record('initiative.roll'),
    rollInitiativeGroup: (payload: unknown) => { h.sent.push(['initiative.rollGroup', payload]); return Promise.resolve({ ok: true, rolls: [] }); },
    emitMapPing: record('map.ping'),
    knockDoor: (payload: unknown) => h.knock(payload),
    emitCharacterTemporaryHp: record('character.hp.temporary'),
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
  };
});

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me', displayName: 'Me' } }),
}));

vi.mock('@/services/map.service', () => ({
  default: { updateMap: vi.fn(), getMaps: vi.fn().mockResolvedValue([]), getMap: vi.fn() },
}));

vi.mock('@/services/api', () => {
  const client = new Proxy({}, {
    get: (_target, prop: string) => h.api[prop] ?? vi.fn().mockResolvedValue({}),
  });
  return { api: client, default: client };
});

import MapCanvas from '../MapCanvas';
import CampaignRoster from '../CampaignRoster';
import { useOpenSheet } from '@/stores/openSheetStore';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';

function mapNamed(id: string, extra: Partial<CampaignMap> = {}): CampaignMap {
  return {
    id,
    campaignId: 'campaign-1',
    name: `Map ${id}`,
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
function token(id: string, name: string, x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name, imageUrl: '', characterId: null, position: { x, y }, size: { width: 1, height: 1 },
    layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null,
    hp: null, showHpBar: false, ...extra,
  } as unknown as Token;
}

const MEMBERS = {
  me: (role: string) => ({ userId: 'me', role, user: { displayName: 'Me' } }),
  alice: { userId: 'alice', role: 'PLAYER', user: { displayName: 'Alice' } },
};
const CHARACTERS = {
  mine: { id: 'char-mine', userId: 'me', name: 'Aldra' },
  alices: { id: 'char-alice', userId: 'alice', name: 'Brannoc' },
};

const goblin = (extra: Partial<Token> = {}) => token('tok-goblin', 'Goblin', 0, 19, extra);
/** A player's character on the map. */
const hero = (characterId: string, controlledBy: string, extra: Partial<Token> = {}) =>
  token('tok-hero', 'Hero', 2, 19, { type: TokenType.PLAYER, characterId, controlledBy, ...extra });

/** Square (x, y) on screen, at 100% and no pan. */
const at = (x: number, y: number) => ({ clientX: x * 50 + 10, clientY: (19 - y) * 50 + 10 });

function surface(): HTMLCanvasElement {
  const input = document.querySelector<HTMLCanvasElement>('canvas[class*="cursor-"]');
  if (!input) throw new Error('no input canvas');
  return input;
}

/** Tokens on the map on screen, as the page holds them once that map has loaded. */
function show(...tokens: Token[]) {
  act(() => { useGameStore.getState().setTokens(tokens, (h.state.currentMap as { id?: string } | null)?.id ?? null); });
}

function sentOf(event: string): unknown[] {
  return h.sent.filter(([e]) => e === event).map(([, p]) => p);
}

/** Right-click square (x, y). */
function rightClick(x: number, y: number) {
  fireEvent.contextMenu(surface(), at(x, y));
}

/** The menu open on the map, or null. */
function openMenu(): HTMLElement | null {
  const menus = document.querySelectorAll<HTMLElement>('div.fixed.z-50.glass-panel');
  if (menus.length > 1) throw new Error(`${menus.length} menus open`);
  return menus[0] ?? null;
}

function theMenu(): HTMLElement {
  const menu = openMenu();
  if (!menu) throw new Error('no menu open');
  return menu;
}

/** The click on a menu item, settled. */
async function choose(label: string | RegExp) {
  await act(async () => { fireEvent.click(screen.getByText(label)); });
}

/**
 * How each row looks, by its exact classes. A row with any other classes
 * fails the test: these are the menu's looks as they are.
 */
const ITEM = 'w-full px-4 py-2 pointer-coarse:min-h-11 text-left text-sm';
const LOOKS: Record<string, string> = {
  [`${ITEM} text-stone-gray hover:bg-moss-green/10 transition-colors`]: '',
  [`${ITEM} text-brand-ink hover:bg-moss-green/10 transition-colors`]: ' (brand)',
  [`${ITEM} text-brand-ink font-medium hover:bg-moss-green/10 transition-colors`]: ' (brand, bold)',
  [`${ITEM} text-accent-ink hover:bg-warm-amber/10 transition-colors`]: ' (accent)',
  [`${ITEM} text-accent-ink hover:bg-warm-amber/10 transition-colors flex items-center justify-between`]: ' (accent, opens a submenu)',
  [`${ITEM} text-spirit-ink hover:bg-spirit-purple/10 transition-colors disabled:opacity-50`]: ' (spirit, dims)',
  [`${ITEM} text-brand-ink hover:bg-moss-green/10 transition-colors disabled:opacity-50`]: ' (brand, dims)',
  [`${ITEM} text-danger-ink hover:bg-danger/10 transition-colors`]: ' (danger)',
};
const SEPARATOR = 'h-px bg-hairline my-1';
const SUBMENU = 'bg-parchment/80 border-t border-hairline px-2 py-1 space-y-0.5';
const SUBMENU_ITEM = 'w-full px-2 py-1.5 pointer-coarse:min-h-11 text-left text-xs text-charcoal hover:bg-moss-green/10 rounded-sm transition-colors';
const SUBMENU_WAIT = 'text-xs text-stone-gray px-2 py-1';
const DOOR_HEADING = 'px-4 py-1.5 text-xs font-semibold text-stone-gray border-b border-hairline select-none';
const DOOR_NOTE = 'px-4 py-2 text-sm text-stone-gray italic select-none';
const MENU = 'fixed z-50 glass-panel border border-float-edge shadow-lg py-1 flex flex-col w-max min-w-[160px] max-w-[18rem] pointer-coarse:max-h-[calc(100dvh-1rem)] pointer-coarse:overflow-y-auto pointer-coarse:overscroll-contain';
/** The token's menu: 288 px wide (frame t3), under a header naming the token. */
const TOKEN_MENU = 'fixed z-50 glass-panel border border-float-edge shadow-lg py-1 flex flex-col w-72 max-w-[calc(100vw-1rem)] pointer-coarse:max-h-[calc(100dvh-1rem)] pointer-coarse:overflow-y-auto pointer-coarse:overscroll-contain';
const TOKEN_HEADER = 'mb-1 flex shrink-0 items-center gap-3 border-b border-hairline px-4 pt-1 pb-2';
/** The token menu's header: its name, then its line (whose controller, its HP), if any. */
function tokenHeader(): string[] {
  const header = Array.from(theMenu().children).find((row) => row.className === TOKEN_HEADER);
  if (!header) throw new Error('no token header');
  return Array.from(header.querySelectorAll('p')).map((p) => p.textContent ?? '');
}

function describeButton(button: HTMLButtonElement, looks: Record<string, string>): string {
  const extra = Array.from(button.attributes).map((a) => a.name).filter((n) => !['class', 'title', 'disabled'].includes(n));
  if (extra.length > 0) throw new Error(`"${button.textContent}" carries ${extra.join(', ')}`);
  const look = looks[button.className];
  if (look === undefined) throw new Error(`"${button.textContent}" looks unlike any item: ${button.className}`);
  return `${button.textContent}${look}${button.title ? ` [${button.title}]` : ''}${button.disabled ? ' [disabled]' : ''}`;
}

/**
 * The open menu, a row a line: an item's label, how it looks, its tooltip
 * in square brackets and [disabled] when it cannot be pressed; a rule as
 * ---; the Move to Map… submenu's rows after it, each starting "›"; the
 * door menu's heading after #, and its line of text in quotes.
 */
function rows(): string[] {
  const out: string[] = [];
  for (const row of Array.from(theMenu().children)) {
    // The token's header names it; tokenHeader() reads it.
    if (row instanceof HTMLDivElement && row.className === TOKEN_HEADER) continue;
    if (row instanceof HTMLButtonElement) {
      out.push(describeButton(row, LOOKS));
    } else if (row instanceof HTMLDivElement && row.className === SEPARATOR) {
      out.push('---');
    } else if (row instanceof HTMLParagraphElement && row.className === DOOR_HEADING) {
      out.push(`# ${row.textContent}`);
    } else if (row instanceof HTMLParagraphElement && row.className === DOOR_NOTE) {
      out.push(`“${row.textContent}”`);
    } else if (row instanceof HTMLDivElement && row.className === '' && row.firstElementChild instanceof HTMLButtonElement) {
      const [opener, submenu, ...rest] = Array.from(row.children);
      if (rest.length > 0) throw new Error('more than a submenu under Move to Map…');
      out.push(describeButton(opener as HTMLButtonElement, LOOKS));
      if (!submenu) continue;
      if (submenu.className !== SUBMENU) throw new Error(`a submenu unlike today's: ${submenu.className}`);
      for (const choice of Array.from(submenu.children)) {
        if (choice instanceof HTMLButtonElement) out.push(`› ${describeButton(choice, { [SUBMENU_ITEM]: '' })}`);
        else if (choice instanceof HTMLParagraphElement && choice.className === SUBMENU_WAIT) out.push(`› (${choice.textContent})`);
        else throw new Error(`an unknown row in the submenu: ${choice.outerHTML}`);
      }
    } else if (row instanceof HTMLLabelElement && row.querySelector('select')) {
      const select = row.querySelector('select')!;
      out.push(`${row.firstElementChild?.textContent} [${select.selectedOptions[0]?.textContent}]`);
    } else {
      throw new Error(`an unknown row: ${row.outerHTML}`);
    }
  }
  return out;
}

const ROTATE = ['Rotate Left [Turn 45 degrees anticlockwise]', 'Rotate Right [Turn 45 degrees clockwise]'];
/** Teleport, for anyone who may move the token (p08). */
const TELEPORT = 'Teleport (accent)';
/** Push or pull, for the GM on any creature, for a player with a creature of theirs to push it from (D2). */
const PUSH = 'Push or pull...';
/** A player's Height on their own token. */
const HEIGHT = 'Height [On the ground]';
/** The GM's turns, Teleport, Push or pull, and Size after them. */
const GM_ROTATE = [...ROTATE, TELEPORT, PUSH, 'Size [1 × 1]'];
/** Offered with another token on the map to ride (map/mounts.ts). */
const MOUNT = 'Mount on…▶ (accent, opens a submenu)';
/** The GM's items after any Roll... of the creature's, for a creature on the material plane. */
const GM_ITEMS = [
  'Edit Token (brand, bold)',
  'Add to Initiative (accent)',
  'Affliction',
  'Duplicate Token',
  'Save as Template',
  'Hide from Players',
  'Obscure Identity',
  'Hide Name from Players',
  'Send to Spirit Realm (spirit, dims)',
  '---',
  'Move to Map…▶ (accent, opens a submenu)',
  '---',
  'Remove from Map (danger)',
];

/** A promise the test settles. */
function deferred() {
  let resolve: (value: unknown) => void = () => undefined;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});

beforeEach(() => {
  h.sent.length = 0;
  // A sheet never arrives, so neither the viewer nor the roll picker gets past loading.
  h.api.getCharacter.mockReset().mockReturnValue(new Promise(() => undefined));
  for (const name of ['updateToken', 'saveTokenAsTemplate', 'moveTokens', 'deleteToken']) h.api[name].mockReset().mockResolvedValue({});
  h.api.addToken.mockReset().mockImplementation((_c: string, _m: string, body: Partial<Token>) =>
    Promise.resolve({ token: { ...goblin(), ...body, id: 'tok-copy' } }));
  act(() => { useGameStore.getState().clearGameState(); });
  h.set({
    userRole: 'GM',
    status: 'ACTIVE',
    memberships: [MEMBERS.me('GM'), MEMBERS.alice],
    characters: [CHARACTERS.mine, CHARACTERS.alices],
    maps: [{ id: 'map-a', name: 'Map A' }, { id: 'map-b', name: 'Map B' }, { id: 'map-c', name: 'Map C' }],
    currentMap: mapNamed('map-a'),
    gameSystem: null,
  });
});

describe("the DM's token menu", () => {
  it('on a creature: the turns, its Roll..., then every DM item', () => {
    render(<MapCanvas />);
    show(goblin());
    rightClick(0, 19);

    expect(theMenu().className).toBe(TOKEN_MENU);
    expect(theMenu().getAttribute('style')).toBe('left: 10px; top: 10px; visibility: visible;');
    expect(tokenHeader()).toEqual(['Goblin']);
    expect(rows()).toEqual([...GM_ROTATE, 'Roll...', ...GM_ITEMS]);
  });

  it("on a player's character: the sheet and its Roll... first, and no creature's Roll...", () => {
    render(<MapCanvas />);
    show(hero('char-alice', 'alice'));
    rightClick(2, 19);

    expect(rows()).toEqual(['View Character Sheet', 'Roll...', ...GM_ROTATE, ...GM_ITEMS]);
  });

  it("on a creature with a character, a companion: the character's sheet and Roll... only", () => {
    render(<MapCanvas />);
    show(goblin({ characterId: 'char-alice' }));
    rightClick(0, 19);

    expect(rows()).toEqual(['View Character Sheet', 'Roll...', ...GM_ROTATE, ...GM_ITEMS]);
  });

  it("on a character that has left the campaign: no sheet, and the DM's own Roll... only for a creature", () => {
    render(<MapCanvas />);
    show(hero('char-gone', 'alice'), goblin({ characterId: 'char-gone' }));

    rightClick(2, 19);
    expect(rows()).toEqual([...GM_ROTATE, MOUNT, ...GM_ITEMS]);
    fireEvent.click(document.body);

    rightClick(0, 19);
    expect(rows()).toEqual([...GM_ROTATE, MOUNT, ...GM_ITEMS]);
  });

  it('on an object: no Roll... and no crossing to the spirit realm', () => {
    render(<MapCanvas />);
    show(goblin({ type: TokenType.OBJECT }));
    rightClick(0, 19);

    // An object is never pushed (D2), and has no afflictions.
    expect(rows()).toEqual([...GM_ROTATE.filter((r) => r !== PUSH), ...GM_ITEMS.filter((r) => r !== 'Affliction' && !r.startsWith('Send to Spirit Realm'))]);
  });

  it('on a token with no type: a creature without a character, a player with one', () => {
    render(<MapCanvas />);
    show(goblin({ type: undefined }), hero('char-alice', 'alice', { type: undefined }));

    rightClick(0, 19);
    expect(rows()).toEqual([...GM_ROTATE, MOUNT, 'Roll...', ...GM_ITEMS]);
    fireEvent.click(document.body);

    rightClick(2, 19);
    expect(rows()).toEqual(['View Character Sheet', 'Roll...', ...GM_ROTATE, MOUNT, ...GM_ITEMS]);
  });

  it('on a hidden, obscured token in the spirit realm: each switch offers the way back', () => {
    render(<MapCanvas />);
    show(goblin({ visible: false, obscured: true, layer: TokenLayer.SPIRIT }));
    rightClick(0, 19);

    expect(rows()).toEqual([
      ...GM_ROTATE,
      'Roll...',
      'Edit Token (brand, bold)',
      'Add to Initiative (accent)',
      'Affliction',
      'Duplicate Token',
      'Save as Template',
      'Reveal to Players',
      'Reveal Identity',
      'Hide Name from Players',
      'Return to Material Plane (brand, dims)',
      '---',
      'Move to Map…▶ (accent, opens a submenu)',
      '---',
      'Remove from Map (danger)',
    ]);
  });

  it('on one of several selected creatures: keeps them selected, and rolls initiative for them as a group', () => {
    render(<MapCanvas />);
    show(goblin(), hero('char-alice', 'alice'));
    act(() => { useGameStore.getState().selectTokens(['tok-goblin', 'tok-hero']); });
    rightClick(2, 19);
    expect(useGameStore.getState()).toMatchObject({ selectedTokenIds: ['tok-goblin', 'tok-hero'], selectedTokenId: 'tok-hero' });
    fireEvent.click(within(theMenu()).getByRole('button', { name: 'Roll initiative as group' }));
    expect(sentOf('initiative.rollGroup')).toEqual([{ mapId: 'map-a', tokenIds: ['tok-goblin', 'tok-hero'] }]);
  });

  it('on a token outside the selection: selects it alone, with no group to roll for', () => {
    render(<MapCanvas />);
    show(goblin(), hero('char-alice', 'alice'), token('tok-orc', 'Orc', 5, 19));
    act(() => { useGameStore.getState().selectTokens(['tok-goblin', 'tok-hero']); });
    rightClick(5, 19);
    expect(useGameStore.getState().selectedTokenIds).toEqual(['tok-orc']);
    expect(rows()).not.toContain('Roll initiative as group (accent)');
  });

  it('with no other map: no Move to Map…, and one rule above Remove from Map', () => {
    h.set({ maps: [{ id: 'map-a', name: 'Map A' }] });
    render(<MapCanvas />);
    show(goblin());
    rightClick(0, 19);

    expect(rows().slice(-3)).toEqual(['Send to Spirit Realm (spirit, dims)', '---', 'Remove from Map (danger)']);
  });

  it('while the session is paused, the same, the turns included', () => {
    h.set({ status: 'PAUSED' });
    render(<MapCanvas />);
    show(goblin());
    rightClick(0, 19);

    expect(rows()).toEqual([...GM_ROTATE, 'Roll...', ...GM_ITEMS]);
  });
});

/**
 * In Player Preview the GM still opens the GM's menu, on a token the preview
 * draws and on one it does not: the GM previewing is still the GM.
 */
describe('the token menu in Player Preview', () => {
  let slot: HTMLElement;
  beforeEach(() => {
    h.set({ currentMap: mapNamed('map-a', { lightingEnabled: true, globalIllumination: true }) });
    slot = document.body.appendChild(document.createElement('div'));
    useTableChrome.setState({ asPlayerSlot: slot });
  });
  afterEach(() => {
    useTableChrome.setState({ asPlayerSlot: null });
    slot.remove();
  });

  it("is the DM's, on a token the preview draws and on a hidden one", () => {
    render(<MapCanvas />);
    show(hero('char-alice', 'alice'), goblin({ visible: false, position: { x: 3, y: 10 } }));
    fireEvent.click(within(slot).getByRole('button', { name: 'View' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Alice' }));

    rightClick(2, 19);
    expect(rows()).toEqual(['View Character Sheet', 'Roll...', ...GM_ROTATE, MOUNT, ...GM_ITEMS]);
    fireEvent.click(document.body);

    rightClick(3, 10);
    expect(rows()).toEqual([...GM_ROTATE, MOUNT, 'Roll...', ...GM_ITEMS.map((r) => (r === 'Hide from Players' ? 'Reveal to Players' : r))]);
  });
});

describe("a player's token menu", () => {
  beforeEach(() => {
    h.set({ userRole: 'PLAYER', memberships: [MEMBERS.me('PLAYER'), MEMBERS.alice] });
  });

  it('on their own character: the sheet, its Roll..., the turns and Teleport', () => {
    render(<MapCanvas />);
    show(hero('char-mine', 'me'));
    rightClick(2, 19);

    expect(theMenu().className).toBe(TOKEN_MENU);
    expect(rows()).toEqual(['View Character Sheet', 'Roll...', ...ROTATE, TELEPORT, HEIGHT]);
  });

  it('sets the height of their own token, shown once the server has it', async () => {
    let answer: (value: unknown) => void = () => undefined;
    h.api.updateToken.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    render(<MapCanvas />);
    show(hero('char-mine', 'me'));
    rightClick(2, 19);
    chooseOption(within(theMenu()).getByRole('combobox', { name: 'Height' }), '30');
    expect(h.api.updateToken).toHaveBeenCalledWith('campaign-1', 'map-a', 'tok-hero', { elevation: 30 });
    expect(rows()).toContain(HEIGHT);
    await act(async () => { answer({}); });
    expect(rows()).toContain('Height [30 ft]');
  });

  it('on a token of their own with no character: the turns and Teleport', () => {
    render(<MapCanvas />);
    show(goblin({ controlledBy: 'me' }));
    rightClick(0, 19);

    expect(rows()).toEqual([...ROTATE, TELEPORT, HEIGHT]);
  });

  it("on another player's character: the sheet only", () => {
    render(<MapCanvas />);
    show(hero('char-alice', 'alice'));
    rightClick(2, 19);

    expect(rows()).toEqual(['View Character Sheet']);
  });

  it('on their own character on a token they do not control: the sheet and its Roll...', () => {
    render(<MapCanvas />);
    show(hero('char-mine', 'alice'));
    rightClick(2, 19);

    expect(rows()).toEqual(['View Character Sheet', 'Roll...']);
  });

  it('on a creature: no menu', () => {
    render(<MapCanvas />);
    show(goblin());
    rightClick(0, 19);

    expect(openMenu()).toBeNull();
  });

  it("on a token bound to the GM's NPC sheet, which the campaign does not list for them: no sheet, no menu", () => {
    // The server lists an NPC sheet only to whom may read it whole (backend services/sheetHp.ts).
    render(<MapCanvas />);
    show(goblin({ characterId: 'char-npc' }));
    rightClick(0, 19);

    expect(openMenu()).toBeNull();
  });

  it.each(['PAUSED', 'INACTIVE'])('while %s: no turns, and no menu on their own token with no character', (status) => {
    h.set({ status });
    render(<MapCanvas />);
    show(hero('char-mine', 'me'), goblin({ controlledBy: 'me' }));

    rightClick(2, 19);
    expect(rows()).toEqual(['View Character Sheet', 'Roll...']);
    fireEvent.click(document.body);

    rightClick(0, 19);
    expect(openMenu()).toBeNull();
  });
});

describe("a spectator's token menu", () => {
  beforeEach(() => {
    h.set({ userRole: 'SPECTATOR', memberships: [MEMBERS.me('SPECTATOR'), MEMBERS.alice] });
  });

  it('on a character, their own included: the sheet only', () => {
    render(<MapCanvas />);
    show(hero('char-alice', 'alice'), goblin({ type: TokenType.PLAYER, characterId: 'char-mine', controlledBy: 'me' }));

    rightClick(2, 19);
    expect(rows()).toEqual(['View Character Sheet']);
    fireEvent.click(document.body);

    rightClick(0, 19);
    expect(rows()).toEqual(['View Character Sheet']);
  });

  it('on a creature: no menu', () => {
    render(<MapCanvas />);
    show(goblin());
    rightClick(0, 19);

    expect(openMenu()).toBeNull();
  });
});

describe('Move to Map…', () => {
  it('opens the other maps under it in place, in the campaign’s order, and closes them again', () => {
    render(<MapCanvas />);
    show(goblin());
    rightClick(0, 19);
    const opener = screen.getByText('Move to Map…').parentElement!;
    expect(opener.innerHTML).toBe('<span>Move to Map…</span><span class="text-xs">▶</span>');

    fireEvent.click(opener);
    expect(rows().slice(-6)).toEqual(['---', 'Move to Map…▶ (accent, opens a submenu)', '› Map B', '› Map C', '---', 'Remove from Map (danger)']);

    fireEvent.click(opener);
    expect(rows()).toEqual([...GM_ROTATE, 'Roll...', ...GM_ITEMS]);
  });

  it("opens with its submenu shut on a right-click on another token while it is open", () => {
    render(<MapCanvas />);
    show(goblin(), token('tok-wolf', 'Wolf', 4, 19));
    rightClick(0, 19);
    fireEvent.click(screen.getByText('Move to Map…'));
    expect(rows()).toContain('› Map B');

    rightClick(4, 19);

    expect(rows()).toEqual([...GM_ROTATE, MOUNT, 'Roll...', ...GM_ITEMS]);
  });

  it('lists every map while the current one is not known to the campaign', () => {
    h.set({ currentMap: mapNamed('map-x') });
    render(<MapCanvas />);
    show(goblin());
    rightClick(0, 19);
    fireEvent.click(screen.getByText('Move to Map…'));

    expect(rows().filter((r) => r.startsWith('›'))).toEqual(['› Map A', '› Map B', '› Map C']);
  });

  it('moves the token, closing the menu, and says Moving… in the submenu while the move is on its way', async () => {
    const move = deferred();
    h.api.moveTokens.mockReturnValue(move.promise);
    render(<MapCanvas />);
    show(goblin(), token('tok-wolf', 'Wolf', 4, 19));
    rightClick(0, 19);
    fireEvent.click(screen.getByText('Move to Map…'));
    await choose('Map C');

    expect(h.api.moveTokens).toHaveBeenCalledWith('campaign-1', 'map-a', ['tok-goblin'], 'map-c');
    expect(openMenu()).toBeNull();

    // Any token's menu shows the wait, the moving token's and another's.
    for (const x of [0, 4]) {
      rightClick(x, 19);
      fireEvent.click(screen.getByText('Move to Map…'));
      expect(rows().slice(-5)).toEqual(['---', 'Move to Map…▶ (accent, opens a submenu)', '› (Moving…)', '---', 'Remove from Map (danger)']);
      fireEvent.click(document.body);
    }

    await act(async () => { move.resolve({}); });
    expect(useGameStore.getState().tokens['tok-goblin']).toBeUndefined();
    rightClick(4, 19);
    fireEvent.click(screen.getByText('Move to Map…'));
    expect(rows().filter((r) => r.startsWith('›'))).toEqual(['› Map B', '› Map C']);
  });
});

describe('crossing to the spirit realm', () => {
  it('shows Moving…, disabled, on any token’s menu while the crossing is on its way', async () => {
    const crossing = deferred();
    h.api.updateToken.mockReturnValue(crossing.promise);
    render(<MapCanvas />);
    show(goblin(), token('tok-wolf', 'Wolf', 4, 19, { layer: TokenLayer.SPIRIT }));
    rightClick(0, 19);
    await choose('Send to Spirit Realm');

    expect(h.api.updateToken).toHaveBeenCalledWith('campaign-1', 'map-a', 'tok-goblin', { layer: 'spirit' });
    expect(openMenu()).toBeNull();

    rightClick(0, 19);
    expect(rows()).toContain('Moving… (spirit, dims) [disabled]');
    fireEvent.click(document.body);
    rightClick(4, 19);
    expect(rows()).toContain('Moving… (brand, dims) [disabled]');
    fireEvent.click(document.body);

    await act(async () => { crossing.resolve({}); });
    rightClick(0, 19);
    expect(rows()).toContain('Return to Material Plane (brand, dims)');
  });
});

describe('what each item does', () => {
  /** Open the menu on `target`, choose `label`, and say whether the menu closed. */
  async function chooseOn(target: Token, label: string, onEditToken = vi.fn()) {
    render(<MapCanvas onEditToken={onEditToken} />);
    show(target);
    fireEvent.contextMenu(surface(), at(target.position.x, target.position.y));
    await choose(label);
    return { closed: openMenu() === null, onEditToken };
  }

  it('Teleport opens the Teleport card beside the rail for that token, and Escape puts it away (p08)', async () => {
    const { closed } = await chooseOn(goblin(), 'Teleport');
    expect(closed).toBe(true);
    const card = screen.getByRole('region', { name: 'Teleport' });
    expect(within(card).getByRole('button', { name: 'Spell: Misty Step' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Teleport Goblin' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Teleport' })).toBeNull();
  });

  it('Place creatures: the window, then a press on the map takes a square, which goes out with Done', async () => {
    const wolf = { id: 'wolf', name: 'Wolf', challengeRating: '1/4', creatureType: 'Medium beast', statBlock: { hpMax: 11 } };
    h.api.listCreatures = vi.fn().mockResolvedValue({ creatures: [wolf], total: 1, creatureKinds: ['Beast'] });
    h.api.placeSummons = vi.fn().mockResolvedValue({ message: '', tokenIds: ['new'] });
    h.api.getMap = vi.fn().mockResolvedValue({ map: { tokens: [] } });
    h.set({ gameSystem: 'FIFTH_EDITION' });
    render(<QueryClientProvider client={new QueryClient()}><MapCanvas /></QueryClientProvider>);
    show(hero('char-alice', 'alice'));
    fireEvent.contextMenu(surface(), at(2, 19));
    await choose('Place creatures');
    fireEvent.click(await screen.findByRole('button', { name: 'Place 8' }));

    const bar = screen.getByRole('region', { name: 'Place Wolf' });
    for (const square of [at(4, 17), at(4, 17), at(5, 17)]) {
      mouse.down(surface(), square);
      mouse.up(surface(), square);
    }
    expect(within(bar).getByRole('status')).toHaveTextContent('2 of 8 placed.');
    // Nobody else hears of the choice.
    expect(h.sent.map(([event]) => event).filter((event) => !event.endsWith(':request'))).toEqual([]);
    expect(h.api.placeSummons).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(within(bar).getByRole('button', { name: 'Done' })); });
    expect(h.api.placeSummons).toHaveBeenCalledWith('campaign-1', 'map-a', expect.objectContaining({ casterCharacterId: 'char-alice', casterTokenId: 'tok-hero', spell: 'Conjure Animals', slotLevel: 3, option: 3 }));
    expect(h.api.placeSummons.mock.calls[0][2].tokens.map((t: Token) => t.position)).toEqual([{ x: 4, y: 17 }, { x: 5, y: 17 }]);
    expect(screen.queryByRole('region', { name: 'Place Wolf' })).toBeNull();
  });

  it('Place creatures: Escape drops the choice and asks nothing; no player and no other system has it', async () => {
    h.api.listCreatures = vi.fn().mockResolvedValue({ creatures: [{ id: 'wolf', name: 'Wolf', challengeRating: '1/4', creatureType: 'beast', statBlock: {} }], total: 1, creatureKinds: ['Beast'] });
    h.api.placeSummons = vi.fn();
    h.set({ gameSystem: 'FIFTH_EDITION' });
    render(<QueryClientProvider client={new QueryClient()}><MapCanvas /></QueryClientProvider>);
    show(hero('char-alice', 'alice'), hero('char-mine', 'me', { id: 'tok-mine', position: { x: 6, y: 19 } }));
    fireEvent.contextMenu(surface(), at(2, 19));
    await choose('Place creatures');
    fireEvent.click(await screen.findByRole('button', { name: 'Place 8' }));
    mouse.down(surface(), at(4, 17));
    mouse.up(surface(), at(4, 17));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Place Wolf' })).toBeNull();
    expect(h.api.placeSummons).not.toHaveBeenCalled();

    act(() => h.set({ gameSystem: 'FANTASY_D20' }));
    rightClick(2, 19);
    expect(rows().join()).not.toMatch(/Place creatures/);
    fireEvent.click(document.body);
    act(() => h.set({ gameSystem: 'FIFTH_EDITION', userRole: 'PLAYER', memberships: [MEMBERS.me('PLAYER'), MEMBERS.alice] }));
    rightClick(6, 19);
    expect(rows().join()).toMatch(/Teleport/);
    expect(rows().join()).not.toMatch(/Place creatures/);
  });

  it('View Character Sheet asks for the sheet and closes the menu', async () => {
    const { closed } = await chooseOn(hero('char-alice', 'alice'), 'View Character Sheet');
    expect(useOpenSheet.getState().asked).toEqual({ characterId: 'char-alice', tokenId: 'tok-hero', mapId: 'map-a' });
    expect(closed).toBe(true);
  });

  it("a character's Roll... opens the character's roll picker and closes the menu", async () => {
    const { closed } = await chooseOn(hero('char-alice', 'alice'), 'Roll...');
    expect(screen.getByText('Loading rolls')).toBeInTheDocument();
    expect(h.api.getCharacter).toHaveBeenCalledWith('char-alice');
    expect(closed).toBe(true);
  });

  it("a creature's Roll... opens the creature's roll picker and closes the menu", async () => {
    const { closed } = await chooseOn(goblin(), 'Roll...');
    expect(screen.getByPlaceholderText('e.g. 2d6+3')).toBeInTheDocument();
    expect(closed).toBe(true);
  });

  it.each([
    ['takes the linked creature\'s description along', undefined, 'From the library.'],
    ['keeps the description typed on the token', 'Typed here.', 'Typed here.'],
  ])('Save as Template %s', async (_name, own, saved) => {
    h.api.getCreature.mockReset().mockResolvedValue({ statBlock: { description: 'From the library.' } });
    await chooseOn(goblin({ creatureTemplateId: 'creature-1', statBlock: { ac: 15, description: own } as Token['statBlock'] }), 'Save as Template');
    await waitFor(() => expect(h.api.saveTokenAsTemplate).toHaveBeenCalledWith('campaign-1', expect.objectContaining({ statBlock: expect.objectContaining({ ac: 15, description: saved }) })));
  });

  it('Size grows the token from its top-left corner and keeps the menu open', () => {
    render(<MapCanvas />);
    show(goblin());
    rightClick(0, 19);
    chooseOption(within(theMenu()).getByRole('combobox', { name: 'Size' }), '2');

    expect(h.api.updateToken).toHaveBeenCalledWith('campaign-1', 'map-a', 'tok-goblin', { size: { width: 2, height: 2 }, position: { x: 0, y: 18 } });
    expect(useGameStore.getState().tokens['tok-goblin']).toMatchObject({ size: { width: 2, height: 2 }, position: { x: 0, y: 18 } });
    expect(openMenu()).not.toBeNull();
    const size = within(theMenu()).getByRole<HTMLButtonElement>('combobox', { name: 'Size' });
    expect(size.value).toBe('2');
    chooseOption(size, '1');
    expect(h.api.updateToken).toHaveBeenLastCalledWith('campaign-1', 'map-a', 'tok-goblin', { size: { width: 1, height: 1 }, position: { x: 0, y: 19 } });
  });

  it("the corner handle on the DM's selected token resizes it; a player has none", () => {
    render(<MapCanvas />);
    show(goblin());
    act(() => { useGameStore.getState().selectToken('tok-goblin'); });
    const handle = screen.getByRole('button', { name: 'Resize Goblin' });

    fireEvent.pointerDown(handle, { pointerId: 7, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerMove(handle, { pointerId: 7, clientX: 160, clientY: 60 });
    fireEvent.pointerUp(handle, { pointerId: 7 });
    expect(h.api.updateToken).toHaveBeenCalledWith('campaign-1', 'map-a', 'tok-goblin', { size: { width: 3, height: 3 }, position: { x: 0, y: 17 } });

    cleanup();
    h.set({ userRole: 'PLAYER' });
    render(<MapCanvas />);
    show(goblin());
    act(() => { useGameStore.getState().selectToken('tok-goblin'); });
    expect(screen.queryByRole('button', { name: /^Resize/ })).toBeNull();
  });

  it.each([
    ['Rotate Left', 315],
    ['Rotate Right', 45],
  ])('%s turns the token and keeps the menu open', async (label, rotation) => {
    const { closed } = await chooseOn(goblin(), label);
    expect(h.api.updateToken).toHaveBeenCalledWith('campaign-1', 'map-a', 'tok-goblin', { rotation });
    expect(closed).toBe(false);
  });

  it('Edit Token hands the token to the page and closes the menu', async () => {
    const { closed, onEditToken } = await chooseOn(goblin(), 'Edit Token');
    expect(onEditToken).toHaveBeenCalledWith(expect.objectContaining({ id: 'tok-goblin' }));
    expect(closed).toBe(true);
  });

  it('Add to Initiative sends the token and closes the menu', async () => {
    const { closed } = await chooseOn(goblin(), 'Add to Initiative');
    expect(sentOf('initiative.add')).toEqual([{ tokenId: 'tok-goblin', mapId: 'map-a' }]);
    expect(closed).toBe(true);
  });

  it('Duplicate Token places a copy a square along and closes the menu', async () => {
    const { closed } = await chooseOn(goblin({ position: { x: 2, y: 10 } }), 'Duplicate Token');
    expect(h.api.addToken).toHaveBeenCalledWith('campaign-1', 'map-a', expect.objectContaining({
      position: { x: 3, y: 11 }, characterId: null, conditions: [],
    }));
    expect(useGameStore.getState().tokens['tok-copy']).toBeDefined();
    expect(closed).toBe(true);
  });

  it('Save as Template keeps the true size of a creature in another form', async () => {
    const form = { name: 'bear', size: { width: 1, height: 1 } };
    await chooseOn({ ...goblin({ size: { width: 2, height: 2 } }), creatureState: { form } } as Token, 'Save as Template');
    expect(h.api.saveTokenAsTemplate).toHaveBeenCalledWith('campaign-1', expect.objectContaining({ size: { width: 1, height: 1 } }));
  });

  it('Save as Template saves the token and closes the menu', async () => {
    const { closed } = await chooseOn(goblin(), 'Save as Template');
    expect(h.api.saveTokenAsTemplate).toHaveBeenCalledWith('campaign-1', expect.objectContaining({ name: 'Goblin', type: 'npc' }));
    expect(closed).toBe(true);
  });

  it.each([
    ['Hide from Players', {}, { visible: false }],
    ['Reveal to Players', { visible: false }, { visible: true }],
    ['Obscure Identity', {}, { obscured: true }],
    ['Reveal Identity', { obscured: true }, { obscured: false }],
    ['Hide Name from Players', {}, { nameHidden: true }],
    ['Show Name to Players', { nameHidden: true }, { nameHidden: false }],
    ['Send to Spirit Realm', {}, { layer: 'spirit' }],
    ['Return to Material Plane', { layer: TokenLayer.SPIRIT }, { layer: 'token' }],
  ])('%s changes the token and closes the menu', async (label, extra, patch) => {
    const { closed } = await chooseOn(goblin(extra), label);
    expect(h.api.updateToken).toHaveBeenCalledWith('campaign-1', 'map-a', 'tok-goblin', patch);
    expect(useGameStore.getState().tokens['tok-goblin']).toMatchObject(patch);
    expect(closed).toBe(true);
  });

  it('Move to Map… keeps the menu open, and a map closes it', async () => {
    const { closed } = await chooseOn(goblin(), 'Move to Map…');
    expect(closed).toBe(false);
    await choose('Map B');
    expect(h.api.moveTokens).toHaveBeenCalledWith('campaign-1', 'map-a', ['tok-goblin'], 'map-b');
    expect(openMenu()).toBeNull();
  });

  it('Remove from Map asks first and closes the menu', async () => {
    const { closed } = await chooseOn(goblin(), 'Remove from Map');
    expect(screen.getByText(/Remove “Goblin” from this map\?/)).toBeInTheDocument();
    expect(h.api.deleteToken).not.toHaveBeenCalled();
    expect(closed).toBe(true);
  });

  it("a player's own turn keeps the menu open, and the sheet closes it", async () => {
    h.set({ userRole: 'PLAYER', memberships: [MEMBERS.me('PLAYER')] });
    const { closed } = await chooseOn(hero('char-mine', 'me'), 'Rotate Right');
    expect(h.api.updateToken).toHaveBeenCalledWith('campaign-1', 'map-a', 'tok-hero', { rotation: 45 });
    expect(closed).toBe(false);

    await choose('View Character Sheet');
    expect(useOpenSheet.getState().asked?.characterId).toBe('char-mine');
    expect(openMenu()).toBeNull();
  });
});

// Each roll picker stands where the menu it came from was opened: at the
// pointer, or at the token for a menu Enter opened.
describe('where a roll picker from the token menu opens', () => {
  const pickerAround = (text: string) => screen.getByText(text).closest<HTMLElement>('div.fixed')!;
  const placeOf = (el: HTMLElement) => [el.style.left, el.style.top];

  it("opens a creature's picker at the pointer", async () => {
    render(<MapCanvas />);
    show(goblin({ position: { x: 3, y: 12 } }));
    rightClick(3, 12);
    await choose('Roll...');

    expect(placeOf(screen.getByPlaceholderText('e.g. 2d6+3').closest<HTMLElement>('div.fixed')!)).toEqual(['160px', '360px']);
  });

  // A stat block is read as 5E's when the campaign's system gives no other
  // rules, so the picker offers 5E's Roll mode: in a campaign with no system,
  // or one CozyVTT no longer supports.
  it.each([
    ['no system', null],
    ['a system Mistwarden no longer supports', 'SOMETHING_ELSE'],
  ])("gives a creature's picker the 5E rules in a campaign with %s", async (_case, gameSystem) => {
    h.set({ gameSystem });
    render(<MapCanvas />);
    show(goblin({ statBlock: { ac: 15, speed: '30 ft.', abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 } } }));
    rightClick(0, 19);
    await choose('Roll...');

    expect(screen.getByText('Roll mode')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'DEX +2' })).toBeInTheDocument();
  });

  it("opens a character's picker at the pointer", async () => {
    render(<MapCanvas />);
    show(hero('char-alice', 'alice', { position: { x: 5, y: 4 } }));
    rightClick(5, 4);
    await choose('Roll...');

    expect(placeOf(pickerAround('Loading rolls'))).toEqual(['260px', '760px']);
  });

  it('opens a picker at the token for a menu Enter opened', async () => {
    render(<MapCanvas />);
    show(goblin({ position: { x: 2, y: 18 } }));
    act(() => { useGameStore.getState().selectToken('tok-goblin'); });
    const map = screen.getByRole('application', { name: 'Map' });
    map.focus();
    await act(async () => { fireEvent.keyDown(map, { key: 'Enter' }); });
    await choose('Roll...');

    // The token's centre: x 2.5 squares, and 1.5 squares down from the top.
    expect(placeOf(screen.getByPlaceholderText('e.g. 2d6+3').closest<HTMLElement>('div.fixed')!)).toEqual(['125px', '75px']);
  });

  // A choice from a menu Enter opened gives the keys back to the map, and
  // another token's menu opened with Enter closes an open picker, as a
  // right-click's press or a long-press does.
  /** Select `id`, open its menu with Enter, and choose `label`. */
  async function chooseByKeyboard(id: string, label: string) {
    act(() => { useGameStore.getState().selectToken(id); });
    const map = screen.getByRole('application', { name: 'Map' });
    map.focus();
    await act(async () => { fireEvent.keyDown(map, { key: 'Enter' }); });
    await choose(label);
  }

  it("closes a creature's open picker as another token's menu opens", async () => {
    render(<MapCanvas onEditToken={vi.fn()} />);
    show(goblin({ position: { x: 2, y: 18 } }), token('tok-wolf', 'Wolf', 10, 5));
    await chooseByKeyboard('tok-goblin', 'Roll...');
    expect(placeOf(screen.getByPlaceholderText('e.g. 2d6+3').closest<HTMLElement>('div.fixed')!)).toEqual(['125px', '75px']);

    await chooseByKeyboard('tok-wolf', 'Edit Token');

    expect(screen.queryByPlaceholderText('e.g. 2d6+3')).toBeNull();
  });

  it("closes a character's open picker as another token's menu opens", async () => {
    render(<MapCanvas onEditToken={vi.fn()} />);
    show(hero('char-alice', 'alice', { position: { x: 2, y: 18 } }), token('tok-wolf', 'Wolf', 10, 5));
    await chooseByKeyboard('tok-hero', 'Roll...');
    expect(placeOf(pickerAround('Loading rolls'))).toEqual(['125px', '75px']);

    await chooseByKeyboard('tok-wolf', 'Hide from Players');

    expect(screen.queryByText('Loading rolls')).toBeNull();
  });
});

describe('the door menu', () => {
  const door = (type: WallSegment['type']): WallSegment => ({ id: 'd1', x1: 100, y1: 100, x2: 200, y2: 100, type });
  /** The map with the door on it, shown. */
  function renderWithDoor(type: WallSegment['type']) {
    h.set({ currentMap: mapNamed('map-a', { wallSegments: [door(type)] }) });
    render(<MapCanvas />);
  }
  /** Right-click just below the middle of the door, which no token stands on. */
  const rightClickDoor = () => fireEvent.contextMenu(surface(), { clientX: 150, clientY: 104 });
  const sentDoors = () => sentOf('wall:update').map((p) => (p as { segment: WallSegment }).segment.type);

  it("shows the DM a closed door's state, Open Door and Lock Door, at the point", () => {
    renderWithDoor('door-closed');
    rightClickDoor();

    expect(theMenu().className).toBe(MENU);
    expect(theMenu().getAttribute('style')).toBe('left: 150px; top: 104px; visibility: visible;');
    expect(rows()).toEqual(['# 🚪 Closed Door', 'Open Door (brand)', 'Lock Door']);
  });

  it.each([
    ['door-open', ['# 🚪 Open Door', 'Close Door (brand)', 'Lock Door']],
    ['door-locked', ['# 🔒 Locked Door', 'Unlock Door (brand)', 'Knock (brand)']],
  ] as const)("shows the DM a door that is %s its state and what it may become", (type, expected) => {
    renderWithDoor(type);
    rightClickDoor();

    expect(rows()).toEqual(expected);
  });

  it.each([
    ['door-closed', ['# 🚪 Closed Door', 'Open Door (brand)']],
    ['door-open', ['# 🚪 Open Door', 'Close Door (brand)']],
    ['door-locked', ['# 🔒 Locked Door', '“This door is locked.”']],
  ] as const)('shows a player a door that is %s with nothing to lock or unlock', (type, expected) => {
    h.set({ userRole: 'PLAYER', memberships: [MEMBERS.me('PLAYER')] });
    renderWithDoor(type);
    rightClickDoor();

    expect(rows()).toEqual(expected);
  });

  it('shows a spectator no door menu', () => {
    h.set({ userRole: 'SPECTATOR', memberships: [MEMBERS.me('SPECTATOR')] });
    renderWithDoor('door-closed');
    rightClickDoor();

    expect(openMenu()).toBeNull();
  });

  it.each([
    ['door-closed', 'Open Door', 'door-open'],
    ['door-open', 'Close Door', 'door-closed'],
    ['door-closed', 'Lock Door', 'door-locked'],
    ['door-open', 'Lock Door', 'door-locked'],
    ['door-locked', 'Unlock Door', 'door-closed'],
  ] as const)("on a door that is %s, the DM's %s sends the change and closes the menu", (type, label, sent) => {
    renderWithDoor(type);
    rightClickDoor();
    fireEvent.click(screen.getByText(label));

    expect(sentDoors()).toEqual([sent]);
    expect(openMenu()).toBeNull();
  });

  it.each([
    [{ ok: true, suppressed: false }, 'The door is unlocked.'],
    [{ ok: true, suppressed: true }, 'The door is unlocked and its Arcane Lock is suppressed for 10 minutes.'],
    [{ ok: false, error: 'That door is not locked' }, 'That door is not locked'],
  ])("the DM's Knock asks the server and says the answer: %o", async (ack, words) => {
    h.knock.mockReset().mockResolvedValue(ack);
    renderWithDoor('door-locked');
    rightClickDoor();
    await choose('Knock');

    expect(h.knock).toHaveBeenCalledWith({ mapId: 'map-a', doorId: door('door-locked').id });
    expect(screen.getByText(words)).toBeInTheDocument();
    expect(sentDoors()).toEqual([]);
    expect(openMenu()).toBeNull();
  });

  it("sends a player's Open Door and closes the menu", () => {
    h.set({ userRole: 'PLAYER', memberships: [MEMBERS.me('PLAYER')] });
    renderWithDoor('door-closed');
    rightClickDoor();
    fireEvent.click(screen.getByText('Open Door'));

    expect(sentDoors()).toEqual(['door-open']);
    expect(openMenu()).toBeNull();
  });

  it("leaves a locked door's line of text inert, the menu open", () => {
    h.set({ userRole: 'PLAYER', memberships: [MEMBERS.me('PLAYER')] });
    renderWithDoor('door-locked');
    rightClickDoor();
    fireEvent.click(screen.getByText('This door is locked.'));

    expect(sentDoors()).toEqual([]);
    expect(openMenu()).not.toBeNull();
  });

  it('closes on a click elsewhere', () => {
    renderWithDoor('door-closed');
    rightClickDoor();
    fireEvent.click(document.body);

    expect(openMenu()).toBeNull();
  });

  // The screen is jsdom's, 1,024 by 768; the menu measures 180 by 120.
  describe('near the edge of the screen', () => {
    const original = HTMLDivElement.prototype.getBoundingClientRect;
    beforeEach(() => {
      HTMLDivElement.prototype.getBoundingClientRect = function (this: HTMLDivElement) {
        if (this.parentElement !== document.body || this.className !== MENU) return original.call(this);
        return { left: 0, top: 0, right: 180, bottom: 120, width: 180, height: 120, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      };
    });
    afterEach(() => { HTMLDivElement.prototype.getBoundingClientRect = original; });

    it('flips to the left of and above the point, as the token menu does, to stay on the screen', () => {
      h.set({ currentMap: mapNamed('map-a', { wallSegments: [{ id: 'd1', x1: 900, y1: 700, x2: 1000, y2: 700, type: 'door-closed' }] }) });
      render(<MapCanvas />);
      fireEvent.contextMenu(surface(), { clientX: 950, clientY: 704 });

      expect(rows()).toEqual(['# 🚪 Closed Door', 'Open Door (brand)', 'Lock Door']);
      expect(theMenu().getAttribute('style')).toBe('left: 770px; top: 584px; visibility: visible;');
    });

    it('stays at the point where it fits', () => {
      renderWithDoor('door-closed');
      rightClickDoor();

      expect(theMenu().getAttribute('style')).toBe('left: 150px; top: 104px; visibility: visible;');
    });
  });
});

// The page draws the map in a column of its panel group, and the panel
// library takes a press in a divider's strip whenever the pressed element is
// inside the group ([data-group]), whatever is drawn over the divider. A menu
// that ran over the divider beside the map lost the presses on its items.
describe('where the menus are drawn', () => {
  it('draws the token menu on the body, outside the panel group', () => {
    render(<div data-group><MapCanvas /></div>);
    show(goblin());
    rightClick(0, 19);

    expect(theMenu().closest('[data-group]')).toBeNull();
    expect(theMenu().parentElement).toBe(document.body);
  });

  it('draws the door menu on the body, outside the panel group', () => {
    h.set({ currentMap: mapNamed('map-a', { wallSegments: [{ id: 'd1', x1: 100, y1: 100, x2: 200, y2: 100, type: 'door-closed' }] }) });
    render(<div data-group><MapCanvas /></div>);
    fireEvent.contextMenu(surface(), { clientX: 150, clientY: 104 });

    expect(rows()).toEqual(['# 🚪 Closed Door', 'Open Door (brand)', 'Lock Door']);
    expect(theMenu().closest('[data-group]')).toBeNull();
    expect(theMenu().parentElement).toBe(document.body);
  });
});

// A right-click or a long-press sends no click, so the click in the window
// that closes the map's menus never came when one opened a menu elsewhere.
describe('when a menu opens beside the map', () => {
  const alice: RosterMember = {
    userId: 'alice', userName: 'Alice', userAvatar: null, role: CampaignRole.PLAYER, joinedAt: '2026-10-01T00:00:00.000Z',
    characters: [{ id: 'char-alice', name: 'Brannoc', tokenImageUrl: null, gameSystem: null, userId: 'alice', hp: { current: 7, max: 10, temp: 0 } }],
  };
  const point = { clientX: 40, clientY: 60 };

  beforeEach(() => {
    h.api.getCampaignCharacters.mockReset().mockResolvedValue({ roster: [alice] });
  });
  afterEach(() => { vi.useRealTimers(); });

  it("closes the token menu as a right-click opens a roster character's menu", async () => {
    render(<><MapCanvas /><CampaignRoster /></>);
    show(goblin());
    const row = await screen.findByText('Brannoc');
    rightClick(0, 19);
    expect(openMenu()).not.toBeNull();

    // A right-click as a browser sends it: the press, its release and the context menu.
    mouse.down(row, point, 2);
    fireEvent.mouseDown(row, { ...point, button: 2 });
    mouse.up(row, point, 2);
    fireEvent.mouseUp(row, { ...point, button: 2 });
    fireEvent.contextMenu(row, point);

    expect(openCharacterMenu()).not.toBeNull();
    expect(openMenu()).toBeNull();
  });

  it("closes the door menu as a long-press opens a roster character's menu", async () => {
    h.set({ currentMap: mapNamed('map-a', { wallSegments: [{ id: 'd1', x1: 100, y1: 100, x2: 200, y2: 100, type: 'door-closed' }] }) });
    render(<><MapCanvas /><CampaignRoster /></>);
    const row = await screen.findByText('Brannoc');
    fireEvent.contextMenu(surface(), { clientX: 150, clientY: 104 });
    expect(rows()).toEqual(['# 🚪 Closed Door', 'Open Door (brand)', 'Lock Door']);

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const finger = contact('touch', 1);
    finger.down(row, point);
    act(() => { vi.advanceTimersByTime(500); });
    finger.up(row, point);

    expect(openCharacterMenu()).not.toBeNull();
    expect(openMenu()).toBeNull();
  });

  // A Roll... picker, opened from either menu, closes the same way.
  it("closes a roster character's Roll... picker as a long-press opens the token menu", async () => {
    render(<><MapCanvas /><CampaignRoster /></>);
    show(goblin());
    const row = await screen.findByText('Brannoc');
    fireEvent.contextMenu(row, point);
    await choose('Roll');
    expect(screen.getByText('Loading rolls')).toBeInTheDocument();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const finger = contact('touch', 1);
    finger.down(surface(), at(0, 19));
    act(() => { vi.advanceTimersByTime(500); });
    finger.up(surface(), at(0, 19));

    expect(rows()).toEqual([...GM_ROTATE, 'Roll...', ...GM_ITEMS]);
    expect(screen.queryByText('Loading rolls')).toBeNull();
  });

  it("closes the token menu's Roll... picker as a long-press opens a roster character's menu", async () => {
    render(<><MapCanvas /><CampaignRoster /></>);
    show(goblin());
    const row = await screen.findByText('Brannoc');
    rightClick(0, 19);
    await choose('Roll...');
    expect(screen.getByText('Roll for Goblin')).toBeInTheDocument();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const finger = contact('touch', 1);
    finger.down(row, point);
    act(() => { vi.advanceTimersByTime(500); });
    finger.up(row, point);

    expect(openCharacterMenu()).not.toBeNull();
    expect(screen.queryByText('Roll for Goblin')).toBeNull();
  });

  // The other way round: a long-press on the map brings no mousedown, which
  // is what closes the roster's menu.
  it("closes a roster character's menu as a long-press opens the token menu", async () => {
    render(<><MapCanvas /><CampaignRoster /></>);
    show(goblin());
    const row = await screen.findByText('Brannoc');
    fireEvent.contextMenu(row, point);
    expect(openCharacterMenu()).not.toBeNull();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const finger = contact('touch', 1);
    finger.down(surface(), at(0, 19));
    act(() => { vi.advanceTimersByTime(500); });
    finger.up(surface(), at(0, 19));

    expect(rows()).toEqual([...GM_ROTATE, 'Roll...', ...GM_ITEMS]);
    expect(openCharacterMenu()).toBeNull();
  });
});

// The menu holds the token or the door it was opened on, and its items act
// on the map on screen: after a switch they would send the old map's token
// with the new map's id.
describe('when the map on screen changes', () => {
  it('closes the token menu', () => {
    render(<MapCanvas />);
    show(goblin());
    rightClick(0, 19);
    expect(openMenu()).not.toBeNull();

    act(() => { h.set({ currentMap: mapNamed('map-b') }); });

    expect(openMenu()).toBeNull();
  });

  it('closes the door menu', () => {
    h.set({ currentMap: mapNamed('map-a', { wallSegments: [{ id: 'd1', x1: 100, y1: 100, x2: 200, y2: 100, type: 'door-closed' }] }) });
    render(<MapCanvas />);
    fireEvent.contextMenu(surface(), { clientX: 150, clientY: 104 });
    expect(rows()).toEqual(['# 🚪 Closed Door', 'Open Door (brand)', 'Lock Door']);

    act(() => { h.set({ currentMap: mapNamed('map-b') }); });

    expect(openMenu()).toBeNull();
  });

  // Its Roll Initiative would send the old map's token with the new map's id.
  it("closes a character's Roll... picker opened from the token menu, and nothing is sent", async () => {
    h.api.getCharacter.mockReset().mockResolvedValue({ character: { id: 'char-alice', name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: {} } });
    render(<MapCanvas />);
    show(hero('char-alice', 'alice'));
    act(() => {
      useGameStore.getState().setCombatState({
        active: false, round: 0, currentTokenId: null,
        combatants: [{ tokenId: 'tok-hero', mapId: 'map-a', name: 'Hero', imageUrl: '', initiative: null, hp: null, type: 'player', disposition: null, characterId: null }],
      });
    });
    rightClick(2, 19);
    await choose('Roll...');
    expect(await screen.findByRole('button', { name: /Roll Initiative/ })).toBeInTheDocument();

    act(() => { h.set({ currentMap: mapNamed('map-b') }); });

    expect(screen.queryByRole('button', { name: /Roll Initiative/ })).toBeNull();
    expect(screen.queryByText(/^Roll for /)).toBeNull();
    expect(sentOf('initiative.roll')).toEqual([]);
  });

  // It draws nothing while its token is off the map on screen, and came back
  // with the token on a return to the map.
  it("closes a creature's Roll... picker opened from the token menu, so a return to the map does not bring it back", async () => {
    render(<MapCanvas />);
    show(goblin());
    rightClick(0, 19);
    await choose('Roll...');
    expect(screen.getByText('Roll for Goblin')).toBeInTheDocument();

    act(() => { h.set({ currentMap: mapNamed('map-b') }); });
    show();
    act(() => { h.set({ currentMap: mapNamed('map-a') }); });
    show(goblin());

    expect(screen.queryByText('Roll for Goblin')).toBeNull();
  });
});

// Temporary HP... grants a creature's to its token, through the token
// update route, and a character's to its sheet, over the socket. The rule
// for a second grant is the dialog's (TemporaryHpDialog.test.tsx).
describe('Temporary HP...', () => {
  const box = () => screen.getByLabelText(/^Temporary hit points for /);
  async function grant(amount: string) {
    fireEvent.change(box(), { target: { value: amount } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Grant' })); });
  }

  it("gives a creature the DM grants them to its token's hit points", async () => {
    h.set({ gameSystem: 'FIFTH_EDITION' });
    render(<MapCanvas />);
    show(goblin({ hp: { current: 7, max: 7, temp: 0 } }));
    // The server sets the temporary hit points on those stored (F13): 3 damage landed meanwhile stays.
    h.api.updateToken.mockResolvedValueOnce({ message: 'ok', token: { hp: { current: 4, max: 7, temp: 5 } } });
    rightClick(0, 19);
    await choose('Temporary HP...');
    await grant('5');

    expect(h.api.updateToken).toHaveBeenCalledWith('campaign-1', 'map-a', 'tok-goblin', { hpChange: { temp: 5 } });
    expect(useGameStore.getState().tokens['tok-goblin']?.hp).toEqual({ current: 4, max: 7, temp: 5 });
  });

  it('asks a creature with some whether to keep them or take the new ones', async () => {
    h.set({ gameSystem: 'FANTASY_D20' });
    render(<MapCanvas />);
    show(goblin({ hp: { current: 7, max: 7, temp: 4 } }));
    rightClick(0, 19);
    await choose('Temporary HP...');
    await grant('9');
    expect(h.api.updateToken).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Take 9' })); });

    expect(h.api.updateToken).toHaveBeenCalledWith('campaign-1', 'map-a', 'tok-goblin', { hpChange: { temp: 9 } });
  });

  it("gives a player's own character them on its sheet, from its token", async () => {
    h.set({
      userRole: 'PLAYER',
      memberships: [MEMBERS.me('PLAYER'), MEMBERS.alice],
      characters: [{ ...CHARACTERS.mine, gameSystem: 'FIFTH_EDITION' }, { ...CHARACTERS.alices, gameSystem: 'FIFTH_EDITION' }],
      gameSystem: 'FIFTH_EDITION',
    });
    act(() => { useGameStore.getState().setCharacterHp('char-mine', { current: 12, max: 12, temp: 0 }); });
    render(<MapCanvas />);
    show(hero('char-mine', 'me'));
    rightClick(2, 19);
    await choose('Temporary HP...');
    await grant('6');

    expect(sentOf('character.hp.temporary')).toEqual([{ characterId: 'char-mine', temporary: 6 }]);
    expect(h.api.updateToken).not.toHaveBeenCalled();
  });

  it("is not offered on another player's character, nor in Horror d100", async () => {
    h.set({
      userRole: 'PLAYER',
      memberships: [MEMBERS.me('PLAYER'), MEMBERS.alice],
      characters: [{ ...CHARACTERS.alices, gameSystem: 'FIFTH_EDITION' }],
      gameSystem: 'FIFTH_EDITION',
    });
    act(() => { useGameStore.getState().setCharacterHp('char-alice', { current: 12, max: 12, temp: 0 }); });
    render(<MapCanvas />);
    show(hero('char-alice', 'alice'));
    rightClick(2, 19);
    expect(screen.queryByText('Temporary HP...')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });

    h.set({ userRole: 'GM', memberships: [MEMBERS.me('GM')], gameSystem: 'HORROR_D100' });
    show(goblin({ hp: { current: 7, max: 7, temp: 0 } }));
    rightClick(0, 19);
    expect(screen.queryByText('Temporary HP...')).toBeNull();
  });
});
