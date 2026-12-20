/**
 * The roster's rows (Party tab): groups with their heads, one row per character, a person row for the GM and for a
 * player without a character, the system pill only where a character's system differs from the campaign's, and the
 * hit point control (the figure, the stepper only once the row is opened, typed damage and healing).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { CampaignRole, type RosterMember } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';

const getCampaignCharacters = vi.fn();
const socket = { on: vi.fn(), off: vi.fn(), emitCharacterHpUpdate: vi.fn() };
const room = vi.hoisted(() => ({ gameSystem: 'FIFTH_EDITION' as string | null }));

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'c1', gameSystem: room.gameSystem, memberships: [] }, currentMap: null, viewedMap: null, userRole: 'GM' }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm' } }) }));
vi.mock('@/services/api', () => {
  const client = { getCampaignCharacters: (...a: unknown[]) => getCampaignCharacters(...a) };
  return { api: client, default: client };
});

import CampaignRoster from '../CampaignRoster';

const person = (userId: string, userName: string, role: CampaignRole, characters: RosterMember['characters'] = []): RosterMember => ({
  userId, userName, userAvatar: null, role, joinedAt: '2026-10-01T00:00:00.000Z', characters,
});
const hero = (id: string, name: string, userId: string, gameSystem: string | null, hp: { current: number; max: number; temp: number } | null) =>
  ({ id, name, tokenImageUrl: null, gameSystem, userId, hp }) as RosterMember['characters'][number];

const ROSTER = [
  person('dm', 'Mara', CampaignRole.GM),
  person('p1', 'Ash', CampaignRole.PLAYER, [
    hero('a', 'Aria', 'p1', 'FIFTH_EDITION', { current: 27, max: 31, temp: 0 }),
    hero('b', 'Borin', 'p1', 'FANTASY_D20', { current: 38, max: 44, temp: 5 }),
  ]),
  person('p2', 'Bo', CampaignRole.PLAYER),
  person('s1', 'Kai', CampaignRole.SPECTATOR),
];

beforeEach(() => {
  room.gameSystem = 'FIFTH_EDITION';
  getCampaignCharacters.mockReset().mockResolvedValue({ roster: ROSTER });
  socket.emitCharacterHpUpdate.mockReset();
  useGameStore.getState().clearGameState();
});

const rowOf = (name: string) => screen.getByText((_, el) => !!el?.classList.contains('row-title') && new RegExp(`^${name}(?![a-z])`).test(el.textContent ?? '')).closest('.row') as HTMLElement;

describe('the groups', () => {
  it('heads the DM, the players with their count (people, not characters) and the spectators; a player without a character is one row', async () => {
    render(<CampaignRoster />);
    await screen.findByText('Aria');

    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Dungeon Master', 'Players2', 'Spectators1']);
    expect(within(rowOf('Bo')).getByText('No character yet')).toBeInTheDocument();
    expect(within(rowOf('Kai')).getByText('Not in session')).toBeInTheDocument();
  });
});

describe('the system pill', () => {
  it("shows only where the character's system differs from the campaign's", async () => {
    render(<CampaignRoster />);
    await screen.findByText('Aria');

    expect(within(rowOf('Aria')).queryByText('5E')).toBeNull();
    expect(within(rowOf('Borin')).queryByText('5E')).toBeNull();
    expect(within(rowOf('Borin')).getByText(/d20/i)).toBeInTheDocument();
  });
});

describe('the hit points of a row', () => {
  it('shows the figure with its two targets, the stepper only after the row is opened', async () => {
    render(<CampaignRoster />);
    await screen.findByText('Aria');
    const figure = within(rowOf('Aria')).getByRole('button', { name: /type hit points of Aria/i });
    const chevron = within(rowOf('Aria')).getByRole('button', { name: /change hit points of Aria/i });

    // Two buttons of their own: a press on one is no press on the other.
    expect(figure).not.toBe(chevron);
    expect(figure.contains(chevron)).toBe(false);
    expect(chevron).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTitle('+1 HP')).toBeNull();
    expect(within(rowOf('Aria')).getAllByRole('img', { name: /^Hit points/ })).toHaveLength(1);

    fireEvent.click(chevron);
    expect(within(rowOf('Aria')).getByRole('button', { name: /close hit points of Aria/i })).toHaveAttribute('aria-expanded', 'true');
    // The figure has moved into the stepper: it shows once.
    expect(within(rowOf('Aria')).queryByRole('img', { name: /^Hit points/ })).toBeNull();
    fireEvent.click(screen.getByTitle('+1 HP'));
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledWith({ characterId: 'a', delta: 1 });
  });

  it('writes the temporary hit points between the current figure and the maximum', async () => {
    render(<CampaignRoster />);
    await screen.findByText('Borin');

    expect(within(rowOf('Borin')).getByRole('img', { name: 'Hit points 38, 5 temporary, of 44' }).textContent?.replace(/\s+/g, ' ').trim()).toBe('38 +5 / 44');
  });
});

describe('opening a row to type', () => {
  it('puts the caret into the field in the tap on the figure (the keyboard of a finger comes up only then)', async () => {
    render(<CampaignRoster />);
    await screen.findByText('Aria');
    fireEvent.click(within(rowOf('Aria')).getByRole('button', { name: /type hit points of Aria/i }));

    expect(screen.getByLabelText(/^Hit points of Aria/)).toHaveFocus();
  });

  it('opens by the chevron without the keyboard', async () => {
    render(<CampaignRoster />);
    await screen.findByText('Aria');
    fireEvent.click(within(rowOf('Aria')).getByRole('button', { name: /change hit points of Aria/i }));

    expect(screen.getByLabelText(/^Hit points of Aria/)).not.toHaveFocus();
  });
});

describe('damage and healing in the field of a row', () => {
  const field = async () => {
    render(<CampaignRoster />);
    await screen.findByText('Aria');
    fireEvent.click(within(rowOf('Aria')).getByRole('button', { name: /type hit points of Aria/i }));
    return screen.getByLabelText(/^Hit points of Aria/) as HTMLInputElement;
  };
  const button = (word: string) => screen.getByRole('button', { name: new RegExp(`^${word} .*Aria$`) });

  // The server takes temporary hit points first and stops healing at the maximum (backend characterHpRules.integration.test.ts,
  // "takes damage from temporary hit points first" and "carries damage past the temporary hit points").
  it.each([['Damage', { delta: -8 }], ['Heal', { delta: 8 }], ['Set', { current: 8 }]])('applies a typed 8 by %s, and by nothing else', async (word, sent) => {
    const input = await field();
    expect(button(word)).toBeDisabled();
    fireEvent.change(input, { target: { value: '8' } });
    expect(input.closest('label')!.textContent).not.toContain('/ 31');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(socket.emitCharacterHpUpdate).not.toHaveBeenCalled();
    expect(input.value).toBe('8');

    // The press keeps the focus, and a finger's keyboard, in the field.
    expect(fireEvent.mouseDown(button(word))).toBe(false);
    fireEvent.click(button(word));
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledExactlyOnceWith({ characterId: 'a', ...sent });
    expect(button(word)).toBeDisabled();
    expect(input.closest('label')!.textContent).toContain('/ 31');
  });

  it('takes digits only; 0 is no damage and no healing, and the points as they are need no Set', async () => {
    const input = await field();
    fireEvent.change(input, { target: { value: '-x0' } });
    expect(input.value).toBe('0');
    expect(button('Damage')).toBeDisabled();
    expect(button('Heal')).toBeDisabled();
    expect(button('Set')).toBeEnabled();
    fireEvent.change(input, { target: { value: '27' } });
    expect(button('Set')).toBeDisabled();
    expect(button('Damage')).toBeEnabled();
  });

  it('steps one point by − and +, also while a number is typed', async () => {
    const input = await field();
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.click(screen.getByTitle('−1 HP'));
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledExactlyOnceWith({ characterId: 'a', delta: -1 });
    expect(input.value).toBe('8');
  });

  it('drops a number never applied when the row closes, and when the Party tab does', async () => {
    const input = await field();
    const open = () => fireEvent.click(screen.getByRole('button', { name: /change hit points of Aria/i }));
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: /close hit points of Aria/i }));
    open();
    expect(screen.getByLabelText(/^Hit points of Aria/)).toHaveValue('27');

    fireEvent.change(screen.getByLabelText(/^Hit points of Aria/), { target: { value: '8' } });
    act(() => useTableChrome.setState({ partyShown: false }));
    act(() => useTableChrome.setState({ partyShown: true }));
    open();
    expect(screen.getByLabelText(/^Hit points of Aria/)).toHaveValue('27');
    expect(socket.emitCharacterHpUpdate).not.toHaveBeenCalled();
  });

  it('drops the typed number on Escape', async () => {
    const input = await field();
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.blur(input);
    expect(input.closest('label')!.textContent).toContain('/ 31');
    expect(socket.emitCharacterHpUpdate).not.toHaveBeenCalled();
  });
});
