/**
 * The initiative tracker on a touch screen.
 *
 * A combatant's row has no buttons of its own beside its value: what was a
 * die and a bin there is in the row's menu (and the die stands where a missing
 * value would). jsdom evaluates no media query, so the classes are what is
 * checked.
 *
 * A combatant's menu opened by a right-click only, and the GM's drag to
 * reorder began anywhere on the row, which on an iPad starts the system's
 * own drag at about the time a long-press would open the menu. On a touch
 * screen a long-press on the row now opens the menu a right-click opens, and
 * the row drags by its grip only; with a mouse the whole row drags as
 * before. A touch screen is a stubbed `matchMedia` answering
 * `(pointer: coarse)`.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { contact } from '@/test/pointer';
import InitiativeTracker from '../InitiativeTracker';
import { useGameStore } from '@/stores/gameStore';
import type { CombatantEntry, Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';

const seat = vi.hoisted(() => ({ role: 'GM' }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ userRole: seat.role, currentMap: { id: 'map-a' }, viewedMap: { id: 'map-a' } }),
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'dm', platformRole: 'USER' } }),
}));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
const emitInitiativeReorder = vi.hoisted(() => vi.fn());
const emitInitiativeRemove = vi.hoisted(() => vi.fn());
const emitInitiativeRoll = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emit: vi.fn(), on: vi.fn(), off: vi.fn(), emitInitiativeReorder, emitInitiativeRemove, emitInitiativeRoll }, isConnected: true }),
}));
vi.mock('@/components/campaign/NpcRollPicker', () => ({
  default: ({ token }: { token: { id: string } }) => <div data-testid="creature-rolls">{token.id}</div>,
}));

const goblinToken: Token = {
  id: 'goblin', name: 'Goblin', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null, obscured: false,
};
const goblin: CombatantEntry = {
  tokenId: 'goblin', mapId: 'map-a', name: 'Goblin', imageUrl: '', initiative: 7, hp: null, type: 'npc', disposition: null, characterId: null,
};

const ogreToken: Token = { ...goblinToken, id: 'ogre', name: 'Ogre' };
const ogre: CombatantEntry = { ...goblin, tokenId: 'ogre', name: 'Ogre', initiative: 3 };

beforeEach(() => {
  seat.role = 'GM';
  emitInitiativeReorder.mockReset();
  emitInitiativeRemove.mockReset();
  emitInitiativeRoll.mockReset();
  useGameStore.getState().setTokens([goblinToken, ogreToken]);
  useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [goblin] });
});

const classesOf = (el: Element | null) => (el as HTMLElement).className.split(/\s+/);

it("makes the die that stands for a missing value big enough for a finger", () => {
  useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [{ ...goblin, initiative: null }] });
  render(<InitiativeTracker />);

  expect(classesOf(screen.getByRole('button', { name: 'Roll initiative for Goblin' }))).toContain('touch-target');
});

// The name, which opens the combatant's menu, was a line of text. Its 44 px overhang the line (touch-hit), so they do not push the hit points down.
it("makes a combatant's name tall enough for a finger", () => {
  render(<InitiativeTracker />);

  expect(classesOf(screen.getByRole('button', { name: 'Goblin' }))).toContain('touch-hit');
});

// The finger-controls rule of the phone's panel (index.css) gives every button 44 px of height, which would stand the name 44 px
// tall and push the hit points away from it: the name keeps its drawn height (min-h-0!), its 44 px are touch-hit's.
it("keeps the name's drawn height where the phone's panel gives every button 44 px", () => {
  render(<InitiativeTracker />);

  expect(classesOf(screen.getByRole('button', { name: 'Goblin' }))).toContain('min-h-0!');
});

it('gives the grip 44 px under a finger, and shows it to a mouse only while it has the keyboard', () => {
  const { unmount } = render(<InitiativeTracker />);
  expect(classesOf(screen.getByRole('button', { name: 'Move Goblin' }))).toEqual(expect.arrayContaining(['opacity-0', 'focus-visible:opacity-100']));
  unmount();
  onATouchScreen();
  render(<InitiativeTracker />);
  expect(classesOf(screen.getByRole('button', { name: 'Move Goblin' }))).toContain('size-11');
  vi.unstubAllGlobals();
});

/** A primary pointer that is a finger, as on a phone or a tablet. */
function onATouchScreen() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)', media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  }));
}

/** The DM's menu on a creature that is alone in the order. */
const ALONE = ['Roll attack, check or save', 'Move up', 'Move down', 'Roll initiative', 'Remove from initiative'];

const menuLabels = () => [...document.querySelectorAll<HTMLElement>('div.fixed.z-50 button')].map((b) => b.textContent);
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const at = (clientX: number, clientY: number) => ({ clientX, clientY });
const rowOf = (name: string) => screen.getByText(name).closest('[draggable]') as HTMLElement;
const gripOf = (name: string) => screen.getByRole('button', { name: `Move ${name}` });

describe("a combatant's row, pressed and held by a finger", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens the menu a right-click opens, item for item', () => {
    render(<InitiativeTracker />);
    fireEvent.contextMenu(rowOf('Goblin'), at(40, 40));
    const byRightClick = menuLabels();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menuLabels()).toEqual([]);

    const finger = contact('touch', 1);
    finger.down(screen.getByText('Goblin'), at(40, 40));
    wait(500);
    finger.up(rowOf('Goblin'), at(40, 40));

    expect(byRightClick).toEqual(ALONE);
    expect(menuLabels()).toEqual(byRightClick);
  });

  it('keeps the menu open through the mousedown the lift may bring', () => {
    render(<InitiativeTracker />);
    const finger = contact('touch', 1);

    finger.down(rowOf('Goblin'), at(40, 40));
    wait(500);
    finger.up(rowOf('Goblin'), at(40, 40));
    fireEvent.mouseDown(rowOf('Goblin'));
    fireEvent.click(rowOf('Goblin'), { detail: 1 });

    expect(menuLabels()).toEqual(ALONE);
  });

  // A finger's long-press brings no mousedown, which is what closed the
  // first menu before a right-click opened the second.
  it('opens a second long-press on another row as a menu of its own, at that row, rolling for it', () => {
    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [goblin, ogre] });
    render(<InitiativeTracker />);
    const finger = contact('touch', 1);
    finger.down(rowOf('Goblin'), at(40, 40));
    wait(500);
    finger.up(rowOf('Goblin'), at(40, 40));
    wait(1500);

    const second = contact('touch', 2);
    second.down(rowOf('Ogre'), at(120, 200));
    wait(500);
    second.up(rowOf('Ogre'), at(120, 200));

    const menus = document.querySelectorAll<HTMLElement>('div.fixed.z-50');
    expect(menus).toHaveLength(1);
    expect({ left: menus[0]!.style.left, top: menus[0]!.style.top }).toEqual({ left: '120px', top: '200px' });
    fireEvent.click(screen.getByText('Roll attack, check or save'));
    expect(screen.getByTestId('creature-rolls')).toHaveTextContent('ogre');
  });

  it("opens one menu when Android's own long-press comes before the timer", () => {
    render(<InitiativeTracker />);
    const finger = contact('touch', 1);

    finger.down(rowOf('Goblin'), at(40, 40));
    wait(400);
    fireEvent.contextMenu(rowOf('Goblin'), at(40, 40));
    wait(600);

    expect(document.querySelectorAll('div.fixed.z-50')).toHaveLength(1);
  });

  it('opens nothing from the grip, which drags the row', () => {
    onATouchScreen();
    render(<InitiativeTracker />);
    const finger = contact('touch', 1);

    finger.down(gripOf('Goblin'), at(10, 40));
    wait(1000);

    expect(menuLabels()).toEqual([]);
  });

  it('leaves a value being edited to its input', () => {
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'Initiative for Goblin: 7. Edit' }));
    const finger = contact('touch', 1);

    finger.down(screen.getByRole('spinbutton', { name: 'Initiative for Goblin' }), at(200, 40));
    wait(1000);

    expect(menuLabels()).toEqual([]);
  });

  it('opens the menu on a tap on the name, as a click does', () => {
    render(<InitiativeTracker />);
    const finger = contact('touch', 1);
    const name = screen.getByRole('button', { name: 'Goblin' });

    finger.down(name, at(40, 40));
    finger.up(name, at(40, 40));
    fireEvent.click(name, { detail: 1 });

    expect(menuLabels()).toEqual(ALONE);
  });

  it('keeps the menu where a finger held the name, through the click the lift brings', () => {
    render(<InitiativeTracker />);
    const finger = contact('touch', 1);
    const name = screen.getByRole('button', { name: 'Goblin' });

    finger.down(name, at(40, 40));
    wait(500);
    finger.up(name, at(40, 40));
    fireEvent.mouseDown(name);
    fireEvent.click(name, { detail: 1 });

    const menu = document.querySelector<HTMLElement>('div.fixed.z-50');
    expect(menu?.style.left).toBe('40px');
  });

  it('selects no text and opens no callout on the row, but lets an input be typed in', () => {
    render(<InitiativeTracker />);

    expect(classesOf(rowOf('Goblin'))).toEqual(expect.arrayContaining(['select-none', '[-webkit-touch-callout:none]', '[&_input]:select-text']));
  });
});

describe("the DM's drag to reorder", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('starts anywhere on the row with a mouse, as before', () => {
    render(<InitiativeTracker />);

    expect(rowOf('Goblin')).toHaveAttribute('draggable', 'true');
  });

  it('starts from the grip only on a touch screen, which is as big as a finger', () => {
    onATouchScreen();
    render(<InitiativeTracker />);

    expect(rowOf('Goblin')).toHaveAttribute('draggable', 'false');
    expect(gripOf('Goblin')).toHaveAttribute('draggable', 'true');
    expect(classesOf(gripOf('Goblin'))).toEqual(expect.arrayContaining(['size-11', 'inline-flex', 'items-center', 'justify-center']));
  });

  it('keeps the picture from starting a drag of its own on a touch screen only', () => {
    useGameStore.getState().setCombatState({
      active: false, round: 0, currentTokenId: null,
      combatants: [{ ...goblin, imageUrl: '/api/assets/tokens/goblin' }],
    });
    const { unmount } = render(<InitiativeTracker />);
    expect(screen.getByAltText('Goblin')).not.toHaveAttribute('draggable');
    unmount();

    onATouchScreen();
    render(<InitiativeTracker />);
    expect(screen.getByAltText('Goblin')).toHaveAttribute('draggable', 'false');
  });

  it('moves the row dropped from its grip, with the row as the picture under the finger', () => {
    onATouchScreen();
    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [goblin, ogre] });
    render(<InitiativeTracker />);
    const setDragImage = vi.fn();

    fireEvent.dragStart(gripOf('Ogre'), { dataTransfer: { setData: vi.fn(), setDragImage, effectAllowed: 'none' } });
    fireEvent.dragOver(rowOf('Goblin'));
    fireEvent.drop(rowOf('Goblin'));

    expect(emitInitiativeReorder).toHaveBeenCalledWith({ orderedTokenIds: ['ogre', 'goblin'] });
    expect(setDragImage).toHaveBeenCalledWith(rowOf('Ogre'), expect.any(Number), expect.any(Number));
  });
});

// The order moved by a drag, which a touch screen may not do, or by the
// grip's arrow keys, which a tablet may have none of: the row's menu, which a
// long-press (or the row's ... button) opens, moves it too. The arrow buttons
// that were a second line under every row are gone.
describe("the GM's row actions on a touch screen", () => {
  const trollToken: Token = { ...goblinToken, id: 'troll', name: 'Troll' };
  const troll: CombatantEntry = { ...goblin, tokenId: 'troll', name: 'Troll', initiative: 1 };
  beforeEach(() => {
    useGameStore.getState().setTokens([goblinToken, ogreToken, trollToken]);
    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [goblin, ogre, troll] });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  const openMenu = (name: string) => fireEvent.contextMenu(rowOf(name), at(40, 40));
  const item = (label: string) => screen.getByRole('button', { name: label });

  it('have no arrow buttons, and keep the grip for the keys and the drag', () => {
    onATouchScreen();
    render(<InitiativeTracker />);

    expect(screen.queryByRole('button', { name: /^Move .* (up|down)$/ })).toBeNull();
    expect(gripOf('Ogre')).toHaveAttribute('draggable', 'true');
  });

  it("move a combatant one place from the menu, as the grip's arrow keys do, and say where it went", () => {
    const { unmount } = render(<InitiativeTracker />);
    fireEvent.keyDown(gripOf('Goblin'), { key: 'ArrowDown' });
    const byKey = emitInitiativeReorder.mock.calls.slice();
    const saidByKey = screen.getByRole('status').textContent;
    unmount();
    emitInitiativeReorder.mockReset();
    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [goblin, ogre, troll] });

    onATouchScreen();
    render(<InitiativeTracker />);
    openMenu('Goblin');
    fireEvent.click(item('Move down'));

    expect(byKey).toEqual([[{ orderedTokenIds: ['ogre', 'goblin', 'troll'] }]]);
    expect(emitInitiativeReorder.mock.calls).toEqual(byKey);
    expect(screen.getByRole('status')).toHaveTextContent(saidByKey ?? 'missing');
    expect(menuLabels()).toEqual([]);
  });

  it('move one up, and keep the cursor on the row it moved, at its grip', () => {
    onATouchScreen();
    render(<InitiativeTracker />);

    openMenu('Troll');
    fireEvent.click(item('Move up'));

    expect(emitInitiativeReorder).toHaveBeenCalledWith({ orderedTokenIds: ['goblin', 'troll', 'ogre'] });
    expect(document.activeElement).toBe(gripOf('Troll'));
  });

  it('go no further than the ends: Move up is off on the first row and Move down on the last', () => {
    onATouchScreen();
    render(<InitiativeTracker />);

    openMenu('Goblin');
    expect(item('Move up')).toBeDisabled();
    expect(item('Move down')).toBeEnabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    openMenu('Troll');
    expect(item('Move down')).toBeDisabled();
    expect(item('Move up')).toBeEnabled();
  });

  it('hold the roll and the bin too, the bin last and in the danger colour', () => {
    onATouchScreen();
    render(<InitiativeTracker />);

    openMenu('Ogre');

    expect(menuLabels()).toEqual(['Roll attack, check or save', 'Move up', 'Move down', 'Roll initiative', 'Remove from initiative']);
    expect(classesOf(item('Remove from initiative'))).toContain('text-danger-ink');
  });

  it('send the roll and the removal the die and the bin send', () => {
    onATouchScreen();
    render(<InitiativeTracker />);

    openMenu('Ogre');
    fireEvent.click(item('Roll initiative'));
    openMenu('Ogre');
    fireEvent.click(item('Remove from initiative'));

    expect(emitInitiativeRoll).toHaveBeenCalledWith(expect.objectContaining({ tokenId: 'ogre' }));
    expect(emitInitiativeRemove).toHaveBeenCalledWith({ tokenId: 'ogre' });
  });

  it('are not there for a player: no grip, no arrows, no menu', () => {
    onATouchScreen();
    seat.role = 'PLAYER';
    render(<InitiativeTracker />);

    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();
    expect(document.querySelector('.row-acts')).toBeNull();
    openMenu('Ogre');
    expect(menuLabels()).toEqual([]);
  });
});
