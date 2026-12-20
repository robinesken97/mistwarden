/**
 * The campaign roster on a touch screen.
 *
 * A character's hit points are a field to type them into, between a −1 and a
 * +1 button, each 44 pixels for a finger; on a touch screen the characters
 * lose their indent to leave the row room. jsdom evaluates no media query,
 * so the classes are what is checked.
 *
 * A character's menu opened by a right-click only, and the GM's drag of a
 * character onto the map began anywhere on its row, which on an iPad starts
 * the system's own drag at about the time a long-press would open the menu.
 * On a touch screen a long-press on the row now opens the menu a right-click
 * opens, a tap still opens the sheet, and the GM drags a character by a grip
 * at the row's start; with a mouse the row drags as before and has no grip.
 * A touch screen is a stubbed `matchMedia` answering `(pointer: coarse)`.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CampaignRole, type RosterMember } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { contact } from '@/test/pointer';

const getCampaignCharacters = vi.fn();
const getCharacter = vi.fn();
const assignCharacterToCampaign = vi.fn();
const socket = { on: vi.fn(), off: vi.fn(), emitCharacterHpUpdate: vi.fn() };
const seat = vi.hoisted(() => ({ role: 'GM', userId: 'dm' }));

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'c1', memberships: [{ userId: seat.userId, role: seat.role }] },
    currentMap: { id: 'map-1', width: 20, height: 20 },
    viewedMap: { id: 'map-1', width: 20, height: 20 },
    userRole: seat.role,
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: seat.userId } }) }));
vi.mock('@/services/api', () => {
  const client = {
    getCampaignCharacters: (...a: unknown[]) => getCampaignCharacters(...a),
    getCharacter: (...a: unknown[]) => getCharacter(...a),
    assignCharacterToCampaign: (...a: unknown[]) => assignCharacterToCampaign(...a),
  };
  return { api: client, default: client };
});
vi.mock('../../character/CharacterSheetViewerModal', () => ({
  default: ({ character }: { character: { id: string } }) => <div role="dialog" aria-label={`Sheet of ${character.id}`} />,
}));

import CampaignRoster from '../CampaignRoster';

const member = (userId: string, userName: string, hp: number | null = null): RosterMember => ({
  userId, userName, userAvatar: null, role: userId === 'dm' ? CampaignRole.GM : CampaignRole.PLAYER, joinedAt: '2026-10-01T00:00:00.000Z',
  characters: hp === null ? [] : [{ id: `${userId}-char`, name: `${userName}'s hero`, tokenImageUrl: null, gameSystem: null, userId, hp: { current: hp, max: 10, temp: 0 } }],
});

beforeEach(() => {
  seat.role = 'GM';
  seat.userId = 'dm';
  getCampaignCharacters.mockReset().mockResolvedValue({ roster: [member('dm', 'Mara'), member('p1', 'Ash', 7)] });
  getCharacter.mockReset().mockImplementation(async (id: string) => ({ character: { id } }));
  assignCharacterToCampaign.mockReset().mockResolvedValue({});
  socket.emitCharacterHpUpdate.mockReset();
  useGameStore.getState().clearGameState();
});

const classesOf = (el: Element | null) => (el as HTMLElement).className.split(/\s+/);

/** The stepper stands in the opened row: the chevron opens it. */
const openHitPoints = () => fireEvent.click(screen.getByTitle('Change hit points'));
const FIELD = /^Hit points of Ash's hero, out of 10/;

it('makes the hit point buttons and the field big enough for a finger', async () => {
  render(<CampaignRoster />);
  await screen.findByText("Ash's hero");
  openHitPoints();

  for (const name of ['−1 HP', '+1 HP']) {
    expect(classesOf(screen.getByTitle(name))).toContain('touch-target');
  }
  // 16 pixels on a touch screen, so focusing the field does not zoom the page on an iPad.
  expect(classesOf(screen.getByLabelText(FIELD))).toContain('pointer-coarse:text-base');
});

it('sets the hit points typed into the field, clamped to the maximum, and keeps them on Escape', async () => {
  render(<CampaignRoster />);
  await screen.findByText("Ash's hero");
  openHitPoints();
  const field = screen.getByLabelText(FIELD) as HTMLInputElement;
  expect(field.value).toBe('7');

  fireEvent.focus(field);
  expect(field.value).toBe('');
  expect(field.placeholder).toBe('7');
  fireEvent.change(field, { target: { value: '3' } });
  fireEvent.keyDown(field, { key: 'Escape' });
  fireEvent.blur(field);
  expect(socket.emitCharacterHpUpdate).not.toHaveBeenCalled();
  expect(field.value).toBe('7');

  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: '15' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  fireEvent.blur(field);
  expect(socket.emitCharacterHpUpdate).toHaveBeenCalledWith({ characterId: 'p1-char', current: 10 });
});

it('has no indent for the characters: one row per character, the same left line as the group head', async () => {
  render(<CampaignRoster />);
  const row = (await screen.findByText("Ash's hero")).closest('.row');

  expect(row).toBeTruthy();
  expect(document.querySelector('.ml-9')).toBeNull();
});

/** A primary pointer that is a finger, as on a phone or a tablet. */
function onATouchScreen() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)', media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  }));
}

/** The labels of the character menu that is open, in order. */
const menuLabels = () => [...document.querySelectorAll<HTMLElement>('div.fixed.z-50 button')].map((b) => b.textContent);
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const at = (clientX: number, clientY: number) => ({ clientX, clientY });

describe("a character's row, pressed and held by a finger", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** The roster, loaded; then the clock is the test's. */
  async function shown(name: string) {
    render(<CampaignRoster />);
    const row = await screen.findByText(name);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    return row;
  }

  /** The menu a right-click opens at the point, closed again with Escape. */
  function rightClickMenu(row: Element) {
    fireEvent.contextMenu(row, at(40, 40));
    const labels = menuLabels();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menuLabels()).toEqual([]);
    return labels;
  }

  function longPress(row: Element) {
    const finger = contact('touch', 1);
    finger.down(row, at(40, 40));
    wait(500);
    finger.up(row, at(40, 40));
  }

  it.each([
    ['the DM, on a player\'s character', 'GM', 'dm', "Ash's hero", ['View Character Sheet', 'Roll...', 'Edit Character Sheet', 'Add to Map', 'Remove from Campaign']],
    ['a player, on their own character', 'PLAYER', 'p1', "Ash's hero", ['View Character Sheet', 'Roll...', 'Edit Character Sheet', 'Remove from Campaign']],
    ["a player, on another player's character", 'PLAYER', 'p1', "Bo's hero", ['View Character Sheet']],
  ])('opens the menu a right-click opens, item for item, for %s', async (_who, role, userId, name, items) => {
    seat.role = role;
    seat.userId = userId;
    // Bo's character keeps no hit points, so the roster shows one row of them.
    const bo = member('p2', 'Bo', 4);
    bo.characters[0]!.hp = { current: 0, max: 0, temp: 0 };
    getCampaignCharacters.mockResolvedValue({ roster: [member('dm', 'Mara'), member('p1', 'Ash', 7), bo] });
    const row = await shown(name);
    const byRightClick = rightClickMenu(row);

    longPress(row);

    expect(menuLabels()).toEqual(byRightClick);
    expect(menuLabels()).toEqual(items);
  });

  it('opens the sheet on a tap, as a click does', async () => {
    const row = await shown("Ash's hero");
    const finger = contact('touch', 1);

    finger.down(row, at(40, 40));
    finger.up(row, at(40, 40));
    fireEvent.click(row, { detail: 1 });

    expect(getCharacter).toHaveBeenCalledWith('p1-char');
  });

  it('does not also open the sheet, nor close the menu, when the lift brings a mousedown and a click', async () => {
    const row = await shown("Ash's hero");

    longPress(row);
    fireEvent.mouseDown(row);
    fireEvent.click(row, { detail: 1 });

    expect(getCharacter).not.toHaveBeenCalled();
    expect(menuLabels()).toContain('View Character Sheet');
  });

  it("opens one menu when Android's own long-press comes before the timer", async () => {
    const row = await shown("Ash's hero");
    const finger = contact('touch', 1);

    finger.down(row, at(40, 40));
    wait(400);
    fireEvent.contextMenu(row, at(40, 40));
    wait(600);
    finger.up(row, at(40, 40));

    expect(document.querySelectorAll('div.fixed.z-50')).toHaveLength(1);
    expect(getCharacter).not.toHaveBeenCalled();
  });

  it('opens nothing when the finger slides, as it does to scroll the roster', async () => {
    const row = await shown("Ash's hero");
    const finger = contact('touch', 1);

    finger.down(row, at(40, 40));
    finger.move(row, at(40, 60));
    wait(1000);

    expect(menuLabels()).toEqual([]);
  });

  // A finger's long-press brings no mousedown, which is what closed the
  // first menu before a right-click opened the second: the open menu took
  // the second row's items and kept the first row's place.
  it('opens a second long-press on another row as a menu of its own, at that row, acting on it', async () => {
    const bo = member('p2', 'Bo', 4);
    bo.characters[0]!.hp = { current: 0, max: 0, temp: 0 };
    getCampaignCharacters.mockResolvedValue({ roster: [member('dm', 'Mara'), member('p1', 'Ash', 7), bo] });
    const ash = await shown("Ash's hero");
    const finger = contact('touch', 1);
    finger.down(ash, at(40, 40));
    wait(500);
    finger.up(ash, at(40, 40));
    wait(1500);

    const second = contact('touch', 2);
    second.down(screen.getByText("Bo's hero"), at(120, 200));
    wait(500);
    second.up(screen.getByText("Bo's hero"), at(120, 200));

    const menus = document.querySelectorAll<HTMLElement>('div.fixed.z-50');
    expect(menus).toHaveLength(1);
    expect({ left: menus[0]!.style.left, top: menus[0]!.style.top }).toEqual({ left: '120px', top: '200px' });
    expect(menuLabels()).toEqual(['View Character Sheet', 'Roll...', 'Edit Character Sheet', 'Add to Map', 'Remove from Campaign']);
    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: /Remove from Campaign/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(assignCharacterToCampaign).toHaveBeenCalledWith('p2-char', null));
  });

  it('selects no text and opens no callout on the row', async () => {
    const row = await shown("Ash's hero");

    expect(classesOf(row.closest('[draggable]'))).toEqual(expect.arrayContaining(['select-none', '[-webkit-touch-callout:none]']));
  });
});

describe("the DM's drag of a character onto the map", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const grip = () => document.querySelector<HTMLElement>('[data-drag-grip]');

  it('starts anywhere on the row with a mouse, which has no grip', async () => {
    render(<CampaignRoster />);
    const row = (await screen.findByText("Ash's hero")).closest('[draggable]');

    expect(row).toHaveAttribute('draggable', 'true');
    expect(grip()).not.toBeInTheDocument();
  });

  it('starts from the grip only on a touch screen, and the grip opens no menu by holding', async () => {
    onATouchScreen();
    render(<CampaignRoster />);
    const row = (await screen.findByText("Ash's hero")).closest('[draggable]');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    expect(row).toHaveAttribute('draggable', 'false');
    expect(grip()).toHaveAttribute('draggable', 'true');
    expect(grip()).toHaveAttribute('title', "Drag Ash's hero onto the map");
    expect(classesOf(grip())).toEqual(expect.arrayContaining(['h-11', 'w-[1.875rem]']));

    const finger = contact('touch', 1);
    finger.down(grip()!, at(10, 40));
    wait(1000);
    expect(menuLabels()).toEqual([]);

    const setData = vi.fn();
    fireEvent.dragStart(grip()!, { dataTransfer: { setData, setDragImage: vi.fn(), effectAllowed: 'none' } });
    expect(setData).toHaveBeenCalledWith('text/plain', expect.stringContaining('p1-char'));
  });

  // The grip stands in the padding left of the ring: it takes no width of
  // the row, so every ring and every text of the card keeps its two lines.
  it('leaves the name room on a touch screen: a grip that takes little of the row', async () => {
    onATouchScreen();
    render(<CampaignRoster />);
    await screen.findByText("Ash's hero");

    expect(classesOf(grip())).toEqual(expect.arrayContaining(['absolute', '-left-[1.875rem]', 'h-11', 'w-[1.875rem]']));
    expect(document.querySelector('.row-details-grip, .row-grip')).toBeNull();
  });

  // A picture is a drag of its own to a browser, which on an iPad lifts it
  // at about the time a long-press would open the menu.
  it("keeps the character's picture from starting a drag of its own on a touch screen only", async () => {
    const pictured = [{ ...member('p1', 'Ash', 7), characters: [{ ...member('p1', 'Ash', 7).characters[0]!, tokenImageUrl: '/api/assets/tokens/ash' }] }];
    getCampaignCharacters.mockResolvedValue({ roster: pictured });
    const { unmount } = render(<CampaignRoster />);
    expect(await screen.findByAltText("Ash's hero")).not.toHaveAttribute('draggable');
    unmount();

    onATouchScreen();
    render(<CampaignRoster />);
    expect(await screen.findByAltText("Ash's hero")).toHaveAttribute('draggable', 'false');
  });

  it("gives a player's row no grip and no drag on a touch screen", async () => {
    onATouchScreen();
    seat.role = 'PLAYER';
    seat.userId = 'p1';
    render(<CampaignRoster />);
    const row = (await screen.findByText("Ash's hero")).parentElement;

    expect(row).not.toHaveAttribute('draggable', 'true');
    expect(grip()).not.toBeInTheDocument();
  });
});
