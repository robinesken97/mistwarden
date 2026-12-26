/**
 * The roster's rows (Party tab): groups with their heads, one row per character, a person row for the GM and for a
 * player without a character, the system pill only where a character's system differs from the campaign's, and the
 * hit point control (the figure that opens the one hit point row, typed damage and healing).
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

describe('a character\'s classes', () => {
  it('stand with level and symbol behind the player\'s name', async () => {
    const roster = [person('p1', 'Ash', CampaignRole.PLAYER, [{ ...hero('a', 'Aria', 'p1', 'FIFTH_EDITION', { current: 27, max: 31, temp: 0 }), classes: [{ name: 'Wizard', level: 5 }] }])];
    getCampaignCharacters.mockResolvedValue({ roster });
    render(<CampaignRoster />);
    await screen.findByText('Aria');
    expect(rowOf('Aria').textContent).toMatch(/Wizard\s5/);
    expect(rowOf('Aria').querySelector('.text-brand-ink, [class*="text-brand-ink"]')).toBeTruthy();
  });
});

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
  it('shows the figure as one button that opens the hit point row', async () => {
    render(<CampaignRoster />);
    await screen.findByText('Aria');
    const figure = within(rowOf('Aria')).getByRole('button', { name: /change hit points of Aria/i });
    expect(figure).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Damage' })).toBeNull();

    fireEvent.click(figure);
    expect(within(rowOf('Aria')).getByRole('button', { name: /close hit points of Aria/i })).toHaveAttribute('aria-expanded', 'true');
    // The figure stays where it is, and the caret is in the box in the same tap (a finger's keyboard comes up only then).
    expect(within(rowOf('Aria')).getAllByRole('img', { name: /^Hit points/ })).toHaveLength(1);
    expect(screen.getByLabelText('Hit points of Aria')).toHaveFocus();
  });

  it('writes the temporary hit points under the current figure and the maximum', async () => {
    render(<CampaignRoster />);
    await screen.findByText('Borin');

    const figure = within(rowOf('Borin')).getByRole('img', { name: 'Hit points 38, 5 temporary, of 44' });
    expect(figure.textContent?.replace(/\s+/g, '')).toBe('38/44+5');
  });
});

describe('a dead character', () => {
  it('is said as "Dead" beside its name, a dying one as "Down"', async () => {
    getCampaignCharacters.mockResolvedValue({ roster: [person('p1', 'Ash', CampaignRole.PLAYER, [
      hero('a', 'Aria', 'p1', 'FIFTH_EDITION', { current: 0, max: 31, temp: 0, dead: true } as never),
      hero('b', 'Borin', 'p1', 'FIFTH_EDITION', { current: 0, max: 44, temp: 0 }),
    ])] });
    render(<CampaignRoster />);
    await screen.findByText('Aria');
    expect(within(rowOf('Aria')).getByText('Dead')).toBeInTheDocument();
    expect(within(rowOf('Aria')).queryByText('Down')).toBeNull();
    expect(within(rowOf('Borin')).getByText('Down')).toBeInTheDocument();
  });
});

describe('damage and healing in the field of a row', () => {
  const field = async () => {
    render(<CampaignRoster />);
    await screen.findByText('Aria');
    fireEvent.click(within(rowOf('Aria')).getByRole('button', { name: /change hit points of Aria/i }));
    return screen.getByLabelText('Hit points of Aria') as HTMLInputElement;
  };
  const button = (word: string) => screen.getByRole('button', { name: word });
  const menu = () => fireEvent.click(button('More for the hit points'));

  // The server takes temporary hit points first and stops healing at the maximum (backend characterHpRules.integration.test.ts,
  // "takes damage from temporary hit points first" and "carries damage past the temporary hit points").
  it.each([['Damage', -8], ['Heal', 8]])('applies a typed 8 by %s, and by nothing else', async (word, delta) => {
    const input = await field();
    fireEvent.click(button(word));
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.blur(input);
    expect(socket.emitCharacterHpUpdate).not.toHaveBeenCalled();

    fireEvent.click(button(word));
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledExactlyOnceWith({ characterId: 'a', delta });
    expect(input.value).toBe('');
  });

  it('takes digits only, Enter is damage, and "..." halves it or sets the hit points', async () => {
    const input = await field();
    fireEvent.change(input, { target: { value: '-x9' } });
    expect(input.value).toBe('9');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(socket.emitCharacterHpUpdate).toHaveBeenLastCalledWith({ characterId: 'a', delta: -9 });

    fireEvent.change(input, { target: { value: '9' } });
    menu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Half damage 4' }));
    expect(socket.emitCharacterHpUpdate).toHaveBeenLastCalledWith({ characterId: 'a', delta: -4 });

    fireEvent.change(input, { target: { value: '12' } });
    menu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Set hit points' }));
    expect(socket.emitCharacterHpUpdate).toHaveBeenLastCalledWith({ characterId: 'a', current: 12 });
  });

  it('drops a number never applied when the row closes, and when the Party tab does', async () => {
    const input = await field();
    const open = () => fireEvent.click(screen.getByRole('button', { name: /change hit points of Aria/i }));
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: /close hit points of Aria/i }));
    open();
    expect(screen.getByLabelText('Hit points of Aria')).toHaveValue('');

    fireEvent.change(screen.getByLabelText('Hit points of Aria'), { target: { value: '8' } });
    act(() => useTableChrome.setState({ partyShown: false }));
    act(() => useTableChrome.setState({ partyShown: true }));
    open();
    expect(screen.getByLabelText('Hit points of Aria')).toHaveValue('');
    expect(socket.emitCharacterHpUpdate).not.toHaveBeenCalled();
  });
});
