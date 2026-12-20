/**
 * The roster's rows (Party tab): groups with their heads, one row per character, a person row for the GM and for a
 * player without a character, the system pill only where a character's system differs from the campaign's, and the
 * hit point control (the figure, the stepper only once the row is opened, typed damage and healing).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { CampaignRole, type RosterMember } from '@/types';
import { useGameStore } from '@/stores/gameStore';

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

describe('typing damage or healing into the field of a row', () => {
  const field = async () => {
    render(<CampaignRoster />);
    await screen.findByText('Aria');
    fireEvent.click(within(rowOf('Aria')).getByRole('button', { name: /type hit points of Aria/i }));
    return screen.getByLabelText(/^Hit points of Aria/) as HTMLInputElement;
  };
  const type = (input: HTMLInputElement, text: string, key = 'Enter') => {
    fireEvent.change(input, { target: { value: text } });
    if (key) fireEvent.keyDown(input, { key });
    if (key === 'Enter' || key === 'Escape') fireEvent.blur(input);
  };

  it('says what it takes in its name and its tooltip', async () => {
    const input = await field();
    expect(input).toHaveAccessibleName('Hit points of Aria, out of 31: 20 sets, -8 damages, +5 heals');
    expect(input.closest('label')).toHaveAttribute('title', '20 sets, -8 damages, +5 heals');
  });

  it('sets a number typed without a sign, as before', async () => {
    type(await field(), '20');
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledWith({ characterId: 'a', current: 20 });
  });

  // The server takes temporary hit points first and stops healing at the maximum (backend characterHpRules.integration.test.ts,
  // "takes damage from temporary hit points first" and "carries damage past the temporary hit points").
  it.each([['-8', -8], ['−8', -8], ['+5', 5]])('sends %s as the delta %i', async (typed, delta) => {
    type(await field(), typed);
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledTimes(1);
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledWith({ characterId: 'a', delta });
  });

  it.each([['−', -8], ['+', 8]] as const)('applies a number typed without a sign and then %s as that amount, and empties the field', async (sign, delta) => {
    const input = await field();
    fireEvent.change(input, { target: { value: '8' } });
    const button = screen.getByTitle(sign === '−' ? '−1 HP' : '+1 HP');
    // The press keeps the focus in the field (its default is prevented), so no blur commits the 8 as the new hit points first.
    expect(fireEvent.mouseDown(button)).toBe(false);
    fireEvent.click(button);

    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledTimes(1);
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledWith({ characterId: 'a', delta });
    expect(input.value).toBe('');
  });

  it('still commits after a press let go off the button', async () => {
    const input = await field();
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.pointerDown(screen.getByTitle('+1 HP'));
    fireEvent.mouseDown(screen.getByTitle('+1 HP'));
    type(input, '-8');
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledExactlyOnceWith({ characterId: 'a', delta: -8 });
  });

  it('commits what is typed when the chevron closes the row (an iPad sends no blur for the tap)', async () => {
    const input = await field();
    input.focus();
    fireEvent.change(input, { target: { value: '-8' } });
    fireEvent.click(screen.getByRole('button', { name: /close hit points of Aria/i }));
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledExactlyOnceWith({ characterId: 'a', delta: -8 });
    expect(screen.queryByLabelText(/^Hit points of Aria/)).toBeNull();
  });

  it('steps one point with nothing typed', async () => {
    await field();
    fireEvent.click(screen.getByTitle('−1 HP'));
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledWith({ characterId: 'a', delta: -1 });
  });

  it('keeps the typed text alone in the field, and brings back the maximum afterwards', async () => {
    const input = await field();
    const label = input.closest('label')!;
    expect(label.textContent).toContain('/ 31');
    fireEvent.change(input, { target: { value: '-8' } });
    expect(label.textContent).not.toContain('/ 31');
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.blur(input);
    expect(label.textContent).toContain('/ 31');
  });

  it('does nothing on Escape, on a lone sign and on 0', async () => {
    const input = await field();
    type(input, '-8', 'Escape');
    fireEvent.focus(input);
    type(input, '-');
    fireEvent.focus(input);
    type(input, '+');
    fireEvent.focus(input);
    type(input, '+0');
    fireEvent.focus(input);
    type(input, '-0');
    expect(socket.emitCharacterHpUpdate).not.toHaveBeenCalled();
  });
});
