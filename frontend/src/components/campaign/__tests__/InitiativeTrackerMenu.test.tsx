// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
/**
 * A combatant's sheet and rolls, from the initiative tracker.
 *
 * Right-clicking a row offers what right-clicking the token on the map
 * offers about its character: View character sheet to any member, Roll... to
 * whoever may roll that character, and the GM a creature's Roll.... Double-
 * clicking a character's row opens its sheet. The name is a button, so the
 * menu opens from the keyboard too, and from a click or a tap on it: a
 * single click on the name used to do nothing, which left a touch screen
 * no way to the menu.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { contact } from '@/test/pointer';
import InitiativeTracker from '../InitiativeTracker';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useOpenSheet } from '@/stores/openSheetStore';
import { useBeforeFight } from '@/stores/beforeFightStore';
import { useGameStore } from '@/stores/gameStore';
import type { CombatantEntry, Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import { characterMenuRows, openCharacterMenu } from '@/test/characterMenuRows';
import { useStatBlockCards } from '../map/statCardSlots';

const seat = vi.hoisted(() => ({ role: 'PLAYER', gameSystem: 'FIFTH_EDITION' as string | null }));
const setEconomy = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
const stealth = vi.hoisted(() => ({ rollStealthGroup: vi.fn(async () => ({ ok: true, rolls: [], failed: [] })), clearStealth: vi.fn(async () => ({ ok: true })), askPartyStealth: vi.fn(), stopPartyStealth: vi.fn() }));

// It reads the server (EncounterLine.test.tsx).
vi.mock('../EncounterLine', () => ({ default: () => null }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    userRole: seat.role,
    currentMap: { id: 'map-1' },
    viewedMap: { id: 'map-1' },
    campaign: {
      id: 'camp-1',
      gameSystem: seat.gameSystem,
      characters: [{ id: 'char-alice', userId: 'alice' }, { id: 'char-bob', userId: 'bob' }],
      memberships: [{ userId: 'alice', role: seat.role }],
    },
  }),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'alice', platformRole: 'USER' } }),
}));

vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({
    socket: { emit: vi.fn(), on: vi.fn(), off: vi.fn(), emitInitiativeRoll: vi.fn(), emitHitDiceSpend: vi.fn(), setEconomy, ...stealth },
    isConnected: true,
  }),
}));

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));



// The pickers say what they were given: whose rolls, and where they stand,
// and a creature's by which system's rules.
vi.mock('@/components/campaign/CharacterRollPicker', () => ({
  default: ({ characterId, anchorX, anchorY }: { characterId: string; anchorX: number; anchorY: number }) =>
    <div data-testid="character-rolls">{`${characterId} at ${anchorX}, ${anchorY}`}</div>,
}));

vi.mock('@/components/campaign/NpcRollPicker', () => ({
  default: ({ token, gameSystem, anchorX, anchorY }: { token: { id: string }; gameSystem?: string | null; anchorX: number; anchorY: number }) =>
    <div data-testid="creature-rolls" data-game-system={String(gameSystem)}>{`${token.id} at ${anchorX}, ${anchorY}`}</div>,
}));

const token = (id: string, name: string, extra: Partial<Token> = {}): Token => ({
  id, name, characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null, obscured: false,
  ...extra,
});

/** A combatant, naming its token's character as the server does. */
const entry = (tokenId: string, name: string, type: CombatantEntry['type'], mapId = 'map-1', characterId: string | null = null): CombatantEntry => ({
  tokenId, mapId, name, imageUrl: '', initiative: 10, hp: null, type, disposition: null, characterId,
});

beforeEach(() => {
  useOpenSheet.setState({ asked: null });
  seat.role = 'PLAYER';
  seat.gameSystem = 'FIFTH_EDITION';
  useGameStore.getState().setTokens([
    token('pa', 'Alice', { type: TokenType.PLAYER, characterId: 'char-alice', controlledBy: 'alice' }),
    token('pb', 'Bob', { type: TokenType.PLAYER, characterId: 'char-bob', controlledBy: 'bob' }),
    token('g', 'Goblin'),
  ]);
  useGameStore.getState().setCombatState({
    active: false, round: 0, currentTokenId: null,
    combatants: [entry('pa', 'Alice', 'player', 'map-1', 'char-alice'), entry('pb', 'Bob', 'player', 'map-1', 'char-bob'), entry('g', 'Goblin', 'npc')],
  });
});

const menuItem = (name: string) => screen.queryByRole('button', { name });

describe("a combatant's right-click menu", () => {
  it("offers a player their own character's sheet and rolls", async () => {
    render(<InitiativeTracker />);

    fireEvent.contextMenu(screen.getByText('Alice'));
    expect(menuItem('View character sheet')).toBeInTheDocument();
    fireEvent.click(menuItem('Roll attack, check or save')!);

    expect(screen.getByTestId('character-rolls')).toHaveTextContent('char-alice');
  });

  it("opens the sheet of another player's character, with no rolls", async () => {
    render(<InitiativeTracker />);

    fireEvent.contextMenu(screen.getByText('Bob'));
    expect(menuItem('Roll attack, check or save')).not.toBeInTheDocument();
    fireEvent.click(menuItem('View character sheet')!);

    expect(useOpenSheet.getState().asked?.characterId).toBe('char-bob');
  });

  it("leaves a player's right-click on a creature to the browser", () => {
    render(<InitiativeTracker />);

    const unhandled = fireEvent.contextMenu(screen.getByText('Goblin'));

    expect(unhandled).toBe(true);
    expect(menuItem('Roll attack, check or save')).not.toBeInTheDocument();
  });

  it("offers the DM a creature's rolls", () => {
    seat.role = 'GM';
    render(<InitiativeTracker />);

    fireEvent.contextMenu(screen.getByText('Goblin'));
    expect(menuItem('View character sheet')).not.toBeInTheDocument();
    fireEvent.click(menuItem('Roll attack, check or save')!);

    expect(screen.getByTestId('creature-rolls')).toHaveTextContent('g');
  });

  // One with a character offers its sheet (InitiativeTrackerOtherMapSheet).
  it('offers nothing for a combatant on another map with no character', () => {
    useGameStore.getState().setCombatState({
      active: false, round: 0, currentTokenId: null,
      combatants: [entry('far', 'Carol', 'player', 'map-2')],
    });
    render(<InitiativeTracker />);

    const unhandled = fireEvent.contextMenu(screen.getByText('Carol'));

    expect(unhandled).toBe(true);
    expect(menuItem('View character sheet')).not.toBeInTheDocument();
  });
});

describe('the menu from the keyboard', () => {
  it("opens from the combatant's name and takes the cursor", async () => {
    render(<InitiativeTracker />);

    // A keyboard press on a button is a click with no mouse button count.
    fireEvent.click(screen.getByRole('button', { name: 'Alice' }), { detail: 0 });

    await waitFor(() => expect(document.activeElement).toBe(menuItem('View character sheet')));
  });

  it('gives the cursor back to the name when closed with Escape', async () => {
    render(<InitiativeTracker />);
    const name = screen.getByRole('button', { name: 'Alice' });

    fireEvent.click(name, { detail: 0 });
    await waitFor(() => expect(document.activeElement).toBe(menuItem('View character sheet')));
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(menuItem('View character sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(name);
  });

});

describe('the menu from a click on the name', () => {
  it('opens on a single click, under the name, leaving the cursor where it was', () => {
    render(<InitiativeTracker />);

    fireEvent.click(screen.getByRole('button', { name: 'Alice' }), { detail: 1 });

    expect(menuItem('View character sheet')).toBeInTheDocument();
    expect(document.activeElement).not.toBe(menuItem('View character sheet'));
  });

  it('says so in its tooltip', () => {
    render(<InitiativeTracker />);

    expect(screen.getByRole('button', { name: 'Alice' })).toHaveAttribute('title', 'Click for the sheet and rolls.');
  });
});

// A touch screen has no right button: a finger held on the row opens the
// same menu, item for item, for a player as for the GM.
describe('the menu from a finger held on the row', () => {
  const labels = () => [...document.querySelectorAll<HTMLElement>('div.fixed.z-50 button')].map((b) => b.textContent);

  it.each([
    ['their own character', 'Alice', ['View character sheet', 'Roll attack, check or save', 'Roll initiative']],
    ["another player's character", 'Bob', ['View character sheet']],
  ])("is the right-click's for a player, on %s", (_what, name, items) => {
    render(<InitiativeTracker />);
    fireEvent.contextMenu(screen.getByText(name), { clientX: 40, clientY: 40 });
    const byRightClick = labels();
    fireEvent.keyDown(document, { key: 'Escape' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const finger = contact('touch', 1);
      finger.down(screen.getByText(name), { clientX: 40, clientY: 40 });
      act(() => { vi.advanceTimersByTime(500); });
      finger.up(screen.getByText(name), { clientX: 40, clientY: 40 });
    } finally {
      vi.useRealTimers();
    }

    expect(byRightClick).toEqual(items);
    expect(labels()).toEqual(byRightClick);
  });
});

// The menu as each viewer is shown it, item for item, with its icons and
// looks (test/characterMenuRows.ts), so a change to how it is built shows.
/** What the DM's menu ends with: the order's own actions (the one past the order's end is off), the removal last. */
const order = (off?: string) => [...['Move up', 'Move down'].map((move) => (move === off ? `${move} (off)` : move)), 'Roll initiative', 'Hide (Stealth)', '---', 'Remove from initiative (danger)'];

describe("a combatant's menu, as each viewer is shown it", () => {
  it.each([
    ['PLAYER', 'Alice', ['View character sheet', 'Roll attack, check or save', 'Roll initiative']],
    ['PLAYER', 'Bob', ['View character sheet']],
    ['GM', 'Alice', ['View character sheet', 'Roll attack, check or save', ...order('Move up')]],
    ['GM', 'Bob', ['View character sheet', 'Roll attack, check or save', ...order()]],
    ['GM', 'Goblin', ['Roll attack, check or save', ...order('Move down')]],
    ['SPECTATOR', 'Alice', ['View character sheet']],
  ])('for a %s on %s', (role, name, expected) => {
    seat.role = role;
    render(<InitiativeTracker />);
    fireEvent.contextMenu(screen.getByText(name), { clientX: 40, clientY: 60 });

    expect(characterMenuRows()).toEqual(expected);
    expect(openCharacterMenu()!.getAttribute('style')).toBe('left: 40px; top: 60px; visibility: visible;');
  });

  it.each([
    ['PLAYER', 'Goblin'],
    ['SPECTATOR', 'Goblin'],
  ])('offers a %s nothing on %s', (role, name) => {
    seat.role = role;
    render(<InitiativeTracker />);
    fireEvent.contextMenu(screen.getByText(name), { clientX: 40, clientY: 60 });

    expect(openCharacterMenu()).toBeNull();
  });

  it("offers the DM only the order's actions on an object", () => {
    seat.role = 'GM';
    useGameStore.getState().setTokens([token('chest', 'Chest', { type: TokenType.OBJECT })]);
    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [entry('chest', 'Chest', 'npc')] });
    render(<InitiativeTracker />);
    fireEvent.contextMenu(screen.getByText('Chest'), { clientX: 40, clientY: 60 });

    expect(openCharacterMenu()).toHaveTextContent('Remove from initiative');
    expect(openCharacterMenu()).not.toHaveTextContent('Roll attack');
  });

  it.each([
    ['PLAYER', 'Alice', 'character-rolls', 'char-alice at 40, 60'],
    ['GM', 'Goblin', 'creature-rolls', 'g at 40, 60'],
  ])("opens a %s's Roll... picker on %s where the menu was opened", (role, name, picker, given) => {
    seat.role = role;
    render(<InitiativeTracker />);
    fireEvent.contextMenu(screen.getByText(name), { clientX: 40, clientY: 60 });
    fireEvent.click(menuItem('Roll attack, check or save')!);

    expect(screen.getByTestId(picker)).toHaveTextContent(new RegExp(`^${given}$`));
  });

  // A stat block is read as 5E's when the campaign's system gives no other
  // rules: one with no system, or one the app no longer supports.
  it.each([
    ['no system', null],
    ['a system Mistwarden no longer supports', 'SOMETHING_ELSE'],
  ])("gives a creature's Roll... picker the 5E rules in a campaign with %s", (_case, gameSystem) => {
    seat.role = 'GM';
    seat.gameSystem = gameSystem;
    render(<InitiativeTracker />);
    fireEvent.contextMenu(screen.getByText('Goblin'), { clientX: 40, clientY: 60 });
    fireEvent.click(menuItem('Roll attack, check or save')!);

    expect(screen.getByTestId('creature-rolls')).toHaveAttribute('data-game-system', 'FIFTH_EDITION');
  });

  it.each([
    [false, 'Surprised', true],
    [true, 'Not surprised', false],
  ])('lets the DM mark surprise in a running fight (surprised: %s)', (surprised, label, next) => {
    seat.role = 'GM';
    useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'pa', combatants: [entry('pa', 'Alice', 'player'), { ...entry('g', 'Goblin', 'npc'), ...(surprised && { surprised: true as const }) }] });
    render(<InitiativeTracker />);
    fireEvent.contextMenu(screen.getByText('Goblin'));
    fireEvent.click(menuItem(label)!);

    expect(setEconomy).toHaveBeenCalledWith({ tokenId: 'g', patch: { surprised: next } });
  });

  it('rolls Stealth for the DM from the row, and ends the hiding there', () => {
    seat.role = 'GM';
    render(<InitiativeTracker />);
    fireEvent.contextMenu(screen.getByText('Goblin'));
    fireEvent.click(menuItem('Hide (Stealth)')!);
    expect(stealth.rollStealthGroup).toHaveBeenCalledWith(['g']);

    act(() => useBeforeFight.setState({ hiding: { mapId: 'map-1', hidden: [{ tokenId: 'g', total: 14 }] } }));
    fireEvent.contextMenu(screen.getAllByText('Goblin')[0]);
    fireEvent.click(menuItem('Stop hiding')!);
    expect(stealth.clearStealth).toHaveBeenCalledWith('g');
    act(() => useBeforeFight.setState(useBeforeFight.getInitialState()));
  });

  it.each([
    ['GM', false, 0, true],
    ['GM', true, 0, false],
    ['GM', true, 1, true],
    ['PLAYER', false, 1, false],
  ])('shows the %s who sneaks (a fight: %s, hiding: %i)', (role, active, hiding, shown) => {
    seat.role = role;
    useGameStore.getState().setCombatState({ active, round: active ? 1 : 0, currentTokenId: active ? 'pa' : null, combatants: [entry('pa', 'Alice', 'player', 'map-1', 'char-alice')] });
    useBeforeFight.setState({ hiding: { mapId: 'map-1', hidden: hiding ? [{ tokenId: 'pa', total: 17 }] : [] } });
    render(<InitiativeTracker />);

    expect(!!screen.queryByText('Sneaking')).toBe(shown);
    act(() => useBeforeFight.setState(useBeforeFight.getInitialState()));
  });

  it("offers a player no surprise", () => {
    useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'pa', combatants: [entry('pa', 'Alice', 'player', 'map-1', 'char-alice')] });
    render(<InitiativeTracker />);
    fireEvent.contextMenu(screen.getByText('Alice'));

    expect(menuItem('Surprised')).not.toBeInTheDocument();
  });

  it('opened near the lower edge ends over the name it belongs to', () => {
    const at = (top: number, height: number) => ({ left: 40, right: 240, width: 200, top, height, bottom: top + height, x: 40, y: top, toJSON: () => ({}) });
    const rects = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return this === openCharacterMenu() ? at(0, 300) : at(window.innerHeight - 60, 20); });
    render(<InitiativeTracker />);
    fireEvent.contextMenu(screen.getByText('Alice'));
    expect(openCharacterMenu()).toHaveStyle({ top: `${window.innerHeight - 360}px` });
    rects.mockRestore();
  });

  it('closes after an item, and on a press elsewhere', async () => {
    render(<InitiativeTracker />);
    fireEvent.contextMenu(screen.getByText('Alice'), { clientX: 40, clientY: 60 });
    fireEvent.click(menuItem('Roll attack, check or save')!);
    expect(openCharacterMenu()).toBeNull();
    expect(screen.getByTestId('character-rolls')).toHaveTextContent('char-alice');

    fireEvent.contextMenu(screen.getByText('Alice'), { clientX: 40, clientY: 60 });
    fireEvent.mouseDown(document.body);
    expect(openCharacterMenu()).toBeNull();
  });
});

describe("a combatant's menu on the compact layout", () => {
  it('is an action sheet named by the combatant, with the same items', () => {
    render(<LayoutProvider compact><InitiativeTracker /></LayoutProvider>);
    fireEvent.contextMenu(screen.getByText('Alice'));

    const sheet = screen.getByRole('dialog', { name: 'Alice' });
    expect(within(sheet).getAllByRole('button').map((b) => b.textContent)).toEqual([...['View character sheet', 'Roll attack, check or save', 'Roll initiative'], '']);
    expect(openCharacterMenu()).toBeNull();
  });
});

describe("a creature's name with a stat block", () => {
  const block = { ac: 13, speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 } };
  beforeEach(() => {
    useStatBlockCards.setState({ cards: [], slots: 1 });
    useGameStore.getState().setTokens([token('g', 'Goblin', { statBlock: block } as Partial<Token>)]);
    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [entry('g', 'Goblin', 'npc')] });
  });

  it('opens its stat block card for the DM from the menu, its rolls beside it', () => {
    seat.role = 'GM';
    render(<InitiativeTracker />);

    fireEvent.click(screen.getByRole('button', { name: 'Goblin' }));
    fireEvent.click(menuItem('Stat block')!);
    expect(useStatBlockCards.getState().cards.map((c) => c.tokenId)).toEqual(['g']);
    fireEvent.contextMenu(screen.getByText('Goblin'));
    expect(menuItem('Roll attack, check or save')).toBeInTheDocument();
  });

  it('is plain text for a player', () => {
    render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'Goblin' })).toBeNull();
    expect(useStatBlockCards.getState().cards).toEqual([]);
  });
});
