/**
 * What a press on a token opens (Robin 23.12., F1 A; map/tokenPress.ts): a
 * creature its stat block for the GM, a character its sheet for the GM and
 * its own player, and the token card for everybody else. One row of `CELLS`
 * a cell of that table. After it, what opens nothing, and the phone, where
 * only the small head shows until it is pressed itself.
 *
 * The stand-ins are those of MapCanvasMenus.test.tsx.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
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

const MAP = {
  id: 'map-a', campaignId: 'campaign-1', name: 'Map A', imageUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50,
  tokens: [], wallSegments: [], lights: [], fogEnabled: false, lightingEnabled: true, globalIllumination: true, explorationEnabled: false,
} as unknown as CampaignMap;

const BITE = { name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.' };
const STAT_BLOCK = { ac: 13, speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, actions: [BITE] };

const token = (name: string, extra: Partial<Token>): Token => ({
  id: 'tok', name, imageUrl: '', characterId: null, position: { x: 2, y: 10 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null,
  hp: null, showHpBar: false, ...extra,
}) as unknown as Token;

/** The tokens of the table, as the GM holds them; `SENT` is the same one as a player is sent it (utils/tokenMask.ts). */
const wolf = token('Wolf', { statBlock: STAT_BLOCK });
const crate = token('Crate', {});
const alices = token('Brannoc', { type: TokenType.PLAYER, characterId: 'char-alice', controlledBy: 'alice' });
const mine = token('Aldra', { type: TokenType.PLAYER, characterId: 'char-mine', controlledBy: 'me' });
const lich = token('Lich', { characterId: 'char-npc' });
const SENT = {
  wolf: token('Wolf', {}),
  lich: token('Lich', {}),
  summon: token('Bear', { controlledBy: 'me', statActions: [{ kind: 'action', ...BITE }] }),
  masked: token('Unknown creature', { obscured: true }),
  nameless: token('', { nameHidden: true }),
};

const at = (x: number, y: number) => ({ clientX: x * 50 + 25, clientY: (19 - y) * 50 + 25 });
const ON = at(2, 10);
const surface = () => document.querySelector<HTMLCanvasElement>('canvas[class*="cursor-"]')!;
const show = (...tokens: Token[]) => act(() => { useGameStore.getState().setTokens(tokens, 'map-a'); });
const click = (extra: Record<string, unknown> = {}, where = ON) => { mouse.down(surface(), where, 0, extra); mouse.up(surface(), where); };
const tap = () => { const finger = contact('touch', 7); finger.down(surface(), ON); finger.up(surface(), ON); finger.leave(surface()); };

/** What stands open now: the block, the sheet asked for, the card of the selected token. */
function opened(): string[] {
  const out: string[] = [];
  if (useStatBlockCards.getState().cards.length) out.push('block');
  if (useOpenSheet.getState().asked && !useOpenSheet.getState().asked!.quiet) out.push('sheet');
  if (screen.queryByRole('button', { name: 'Close details' })) out.push('card');
  return out;
}

let slot: HTMLElement;
beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
  class RO { observe() {} unobserve() {} disconnect() {} }
  Object.defineProperty(window, 'ResizeObserver', { value: RO, configurable: true });
});
beforeEach(() => {
  h.sent.length = 0;
  h.getCharacter.mockClear();
  slot = document.body.appendChild(document.createElement('div'));
  useTableChrome.setState({ asPlayerSlot: slot, noticeHeadSlot: null });
  useStatBlockCards.setState({ cards: [], head: null });
  useOpenSheet.setState({ asked: null });
  useGameStore.getState().setTokens([]);
  useGameStore.getState().selectToken(null);
  seat('GM');
});
afterEach(() => { useTableChrome.setState({ asPlayerSlot: null, noticeHeadSlot: null }); slot.remove(); });

/** The viewer's seat. A player is sent the players' characters by name, never the GM's (backend services/sheetHp.ts). */
function seat(userRole: string) {
  h.set({
    userRole, currentMap: MAP, gameSystem: 'FIFTH_EDITION',
    memberships: [{ userId: 'me', role: userRole, user: { displayName: 'Me' } }, { userId: 'alice', role: 'PLAYER', user: { displayName: 'Alice' } }],
    characters: [
      { id: 'char-mine', userId: userRole === 'PLAYER' ? 'me' : 'ben', name: 'Aldra', gameSystem: 'FIFTH_EDITION' },
      { id: 'char-alice', userId: 'alice', name: 'Brannoc', gameSystem: 'FIFTH_EDITION' },
      ...(userRole === 'GM' ? [{ id: 'char-npc', userId: 'me', name: 'Lich', gameSystem: 'FIFTH_EDITION' }] : []),
    ],
  });
}

/** A token of Alice's, for whom the preview draws what it sees. */
const scout = { ...alices, id: 'tok-scout', name: 'Scout', characterId: null, position: { x: 4, y: 12 } } as Token;
/** Player Preview as Alice. */
function previewAlice() {
  fireEvent.click(within(slot).getByRole('button', { name: 'View' }));
  fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Players' }));
  fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Alice' }));
  fireEvent.keyDown(document.body, { key: 'Escape' });
}

const CELLS: Array<[what: string, who: string, seen: Token, opens: 'block' | 'sheet' | 'card']> = [
  ['a creature with a stat block', 'GM', wolf, 'block'],
  ['a creature with a stat block', 'preview', wolf, 'card'],
  ['a creature with a stat block', 'PLAYER', SENT.wolf, 'card'],
  ['a creature with a stat block', 'SPECTATOR', SENT.wolf, 'card'],
  ['a summon', 'its own PLAYER', SENT.summon, 'card'],
  ['a character', 'GM', alices, 'sheet'],
  ['a character', 'preview', alices, 'card'],
  ['a character', 'its own PLAYER', mine, 'sheet'],
  ['a character on a token somebody else controls', 'its own PLAYER', { ...mine, controlledBy: 'alice' }, 'sheet'],
  ['a character', 'PLAYER', alices, 'card'],
  ["somebody else's character on a token the player controls", 'its own PLAYER', { ...alices, controlledBy: 'me' }, 'sheet'],
  ['a character that left the campaign', 'GM', { ...alices, characterId: 'char-gone' }, 'card'],
  ['a character that left the campaign', 'its own PLAYER', { ...mine, characterId: 'char-gone' }, 'card'],
  ['a character', 'SPECTATOR', alices, 'card'],
  ['a creature with a sheet', 'GM', lich, 'sheet'],
  ['a creature with a sheet', 'preview', lich, 'card'],
  ['a creature with a sheet', 'PLAYER', SENT.lich, 'card'],
  ['a creature with a sheet', 'SPECTATOR', SENT.lich, 'card'],
  ['an object', 'GM', crate, 'card'],
  ['an object', 'its own PLAYER', { ...crate, controlledBy: 'me' }, 'card'],
  ['an object', 'PLAYER', crate, 'card'],
  ['an object', 'SPECTATOR', crate, 'card'],
  ['a hidden creature', 'GM', { ...wolf, visible: false }, 'block'],
  ['a hidden character', 'GM', { ...alices, visible: false }, 'sheet'],
  ['a masked creature', 'GM', { ...wolf, obscured: true }, 'block'],
  ['a masked creature', 'preview', { ...wolf, obscured: true }, 'card'],
  ['a masked character', 'its own PLAYER', { ...mine, obscured: true }, 'sheet'],
  ['a masked character', 'PLAYER', SENT.masked, 'card'],
  ['a masked character', 'SPECTATOR', SENT.masked, 'card'],
  ['a character with a hidden name', 'GM', { ...alices, nameHidden: true }, 'sheet'],
  ['a character with a hidden name', 'preview', { ...alices, nameHidden: true, controlledBy: null }, 'card'],
  ['a character with a hidden name', 'its own PLAYER', { ...mine, nameHidden: true }, 'sheet'],
  ['a character with a hidden name', 'PLAYER', SENT.nameless, 'card'],
  ['a character with a hidden name', 'SPECTATOR', SENT.nameless, 'card'],
];

describe('a press on a token', () => {
  it.each(CELLS)('%s, by %s', (_what, who, seen, opens) => {
    seat(who === 'preview' ? 'GM' : who.replace('its own ', ''));
    render(<MapCanvas />);
    show(seen, ...(who === 'preview' ? [scout] : []));
    if (who === 'preview') previewAlice();
    click();
    expect(opened()).toEqual([opens]);
    if (opens === 'sheet') expect(useOpenSheet.getState().asked).toMatchObject({ characterId: seen.characterId, tokenId: 'tok', mapId: 'map-a' });
    // The other two read no sheet: a masked or nameless token's least of all.
    else expect(h.getCharacter).not.toHaveBeenCalled();
  });

  it('is not sent a hidden token, so there is nothing to press in Player Preview', () => {
    render(<MapCanvas />);
    show({ ...wolf, visible: false }, scout);
    previewAlice();
    click();
    expect(opened()).toEqual([]);
  });

  it('opens as well by a finger’s tap', () => {
    render(<MapCanvas />);
    show(wolf);
    tap();
    expect(opened()).toEqual(['block']);
  });

  it('shows a summon’s actions on its player’s card', () => {
    seat('PLAYER');
    render(<MapCanvas />);
    show(SENT.summon);
    click();
    expect(screen.getByText('Bite')).toBeInTheDocument();
  });

  it('shows neither the name nor the sheet’s line of a masked and of a nameless creature the GM previews', () => {
    render(<MapCanvas />);
    for (const secret of [{ obscured: true }, { nameHidden: true }]) {
      show({ ...alices, controlledBy: null, showHpBar: true, ...secret }, scout);
      if (!within(slot).queryByText('Alice')) previewAlice();
      click();
      expect(opened()).toEqual(['card']);
      expect(screen.queryByText('Brannoc')).toBeNull();
      click({}, at(12, 3));
    }
  });

  it('moves the map where a creature would lie under its own block, beside which its bar and its targets stand', () => {
    const rect = vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
    render(<MapCanvas />);
    show({ ...wolf, position: { x: 12, y: 10 } } as Token);
    click({}, at(12, 10));
    expect(opened()).toEqual(['block']);
    expect(useGameStore.getState().selectedTokenId).toBe('tok');
    // It no longer stands there: the same place is empty ground now, where a double click's second press lands and changes nothing.
    click({}, at(12, 10));
    expect(useGameStore.getState().selectedTokenId).toBe('tok');
    click({}, at(12, 3));
    expect(useGameStore.getState().selectedTokenId).toBeNull();
    rect.mockRestore();
  });

  it('leaves another creature alone that the moved map brought under a double click', () => {
    const rect = vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
    render(<MapCanvas />);
    const first = { ...wolf, position: { x: 12, y: 10 } } as Token;
    // Wherever the map goes, one of the row lies under the pointer then.
    const row = Array.from({ length: 12 }, (_, x) => ({ ...wolf, id: `row-${x}`, name: `Wolf ${x}`, position: { x, y: 10 } }) as Token);
    show(first, ...row);
    click({}, at(12, 10));
    expect(useGameStore.getState().selectedTokenId).toBe('tok');
    click({}, at(12, 10));
    expect(useGameStore.getState().selectedTokenId).toBe('tok');
    rect.mockRestore();
  });

  it('opens once for two quick clicks', () => {
    render(<MapCanvas />);
    show(wolf);
    const { open } = useStatBlockCards.getState();
    const opens = vi.fn(open);
    useStatBlockCards.setState({ open: opens });
    click();
    click();
    expect(opens).toHaveBeenCalledOnce();
    useStatBlockCards.setState({ open });
  });
});

describe('what opens nothing', () => {
  beforeEach(() => {
    render(<MapCanvas />);
    show(wolf);
  });

  it('a drag and its put-down', () => {
    mouse.drag(surface(), ON, at(5, 10));
    expect(h.sent.map(([event]) => event)).toContain('token.move.end');
    expect(opened()).toEqual([]);
  });

  it('a pan that starts on a token one may not move', () => {
    seatAnew('PLAYER');
    show(mine, { ...mine, id: 'tok-2', controlledBy: 'alice', position: { x: 6, y: 10 } });
    mouse.drag(surface(), at(6, 10), at(9, 10));
    expect(opened()).not.toContain('sheet');
    // The same token by a press that stays.
    mouse.down(surface(), at(9, 10));
    expect(opened()).not.toContain('sheet');
    mouse.up(surface(), at(9, 10));
    expect(opened()).toEqual(['sheet']);
  });

  it.each(['shiftKey', 'metaKey', 'ctrlKey'])('a click with %s, which adds to the selection', (key) => {
    click({ [key]: true });
    expect(useGameStore.getState().selectedTokenIds).toEqual(['tok']);
    expect(opened()).toEqual([]);
  });

  it('a click and a box with the Select tool on', () => {
    fireEvent.click(screen.getByRole('button', { name: /^Select/ }));
    click();
    mouse.drag(surface(), at(0, 12), at(5, 8));
    expect(useGameStore.getState().selectedTokenIds).toEqual(['tok']);
    expect(opened()).toEqual([]);
  });

  it('a right click', () => {
    mouse.down(surface(), ON, 2);
    fireEvent.contextMenu(surface(), ON);
    mouse.up(surface(), ON, 2);
    expect(opened()).toEqual([]);
    expect(screen.getByText('Stat block')).toBeInTheDocument();
  });

  it('a left button let go after the right one opened the menu', () => {
    mouse.down(surface(), ON);
    mouse.chord(surface(), ON, 2, 3);
    fireEvent.contextMenu(surface(), ON);
    mouse.up(surface(), ON);
    expect(opened()).toEqual([]);
  });

  it('a long press', () => {
    vi.useFakeTimers();
    try {
      const finger = contact('touch', 3);
      finger.down(surface(), ON);
      act(() => { vi.advanceTimersByTime(1200); });
      expect(screen.getByText('Stat block')).toBeInTheDocument();
      finger.up(surface(), ON);
      expect(opened()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the arrow keys, and stepping through the tokens by , and .', () => {
    act(() => { useGameStore.getState().selectToken('tok'); });
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    fireEvent.keyDown(document.body, { key: '.' });
    fireEvent.keyDown(document.body, { key: ',' });
    expect(opened()).toEqual([]);
  });

  it('a press while another tool is on', () => {
    fireEvent.click(screen.getByRole('button', { name: /^Measure/ }));
    click();
    expect(opened()).toEqual([]);
  });
});

/** Another seat under the map that is already drawn. */
const seatAnew = (role: string) => act(() => { seat(role); });

describe('the menu', () => {
  it('opens the block of a creature, for the keyboard', () => {
    render(<MapCanvas />);
    show(wolf);
    fireEvent.contextMenu(surface(), ON);
    fireEvent.click(screen.getByText('Stat block'));
    expect(opened()).toEqual(['block']);
  });

  it('opens Apply effect for a creature whose card a press no longer shows', async () => {
    render(<MapCanvas />);
    show(wolf);
    fireEvent.contextMenu(surface(), ON);
    await act(async () => { fireEvent.click(screen.getByText('Apply effect')); });
    expect(await screen.findByRole('dialog', { name: 'Apply effect' })).toBeInTheDocument();
  });
});

describe('on a phone', () => {
  let heads: HTMLElement;
  beforeEach(() => {
    heads = document.body.appendChild(document.createElement('div'));
    useTableChrome.setState({ noticeHeadSlot: heads });
  });
  afterEach(() => heads.remove());
  const phone = () => render(<LayoutProvider compact layout="phone"><MapCanvas /></LayoutProvider>);

  it('shows a creature’s small head alone, and its block by a press on that', () => {
    phone();
    show(wolf);
    tap();
    expect(within(heads).getByRole('region', { name: 'Wolf stat block' })).toBeInTheDocument();
    expect(opened()).toEqual([]);
    fireEvent.click(within(heads).getByRole('button', { name: 'Show the whole head of Wolf' }));
    expect(opened()).toEqual(['block']);
    expect(within(heads).queryByRole('region')).toBeNull();
  });

  it.each(['GM', 'PLAYER'])('shows a character’s small head to the %s, and its sheet by a press on that', (role) => {
    seat(role);
    phone();
    show(mine);
    tap();
    expect(within(heads).getByRole('region', { name: 'Aldra' })).toBeInTheDocument();
    expect(opened()).toEqual([]);
    fireEvent.click(within(heads).getByRole('button', { name: 'Show the whole head of Aldra' }));
    expect(opened()).toEqual(['sheet']);
  });

  it('puts the next head in its place, and none where the card shows', () => {
    phone();
    show(wolf, { ...crate, id: 'tok-crate', position: { x: 8, y: 10 } });
    tap();
    expect(within(heads).getAllByRole('region')).toHaveLength(1);
    const finger = contact('touch', 8);
    finger.down(surface(), at(8, 10));
    finger.up(surface(), at(8, 10));
    expect(within(heads).queryByRole('region')).toBeNull();
    expect(opened()).toEqual(['card']);
  });
});
