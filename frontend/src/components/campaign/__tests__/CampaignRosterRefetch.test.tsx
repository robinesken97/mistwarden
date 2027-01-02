/**
 * The roster keeps its list while it refetches, and shows the newest answer.
 *
 * Every refetch (a member joining, a character brought in, an edit saved
 * from the roster) blanked the list to "Loading roster." until the answer
 * came, which dropped a drag or hover in progress, and two refetches that
 * answered out of order left the older roster on screen.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, waitFor, fireEvent } from '@testing-library/react';
import { CampaignRole, GameSystem, type RosterMember } from '@/types';
import { useGameStore } from '@/stores/gameStore';

const getCampaignCharacters = vi.fn();
const handlers: Record<string, (data?: unknown) => void> = {};
const socket = {
  on: (event: string, fn: (data?: unknown) => void) => { handlers[event] = fn; },
  off: vi.fn(),
};

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'c1', memberships: [] }, currentMap: null, viewedMap: null, userRole: 'GM' }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm' } }) }));
vi.mock('@/services/api', () => {
  const client = { getCampaignCharacters: (...a: unknown[]) => getCampaignCharacters(...a) };
  return { api: client, default: client };
});

import CampaignRoster from '../CampaignRoster';

const member = (userId: string, userName: string, hp: number | null = null): RosterMember => ({
  userId, userName, userAvatar: null, role: userId === 'dm' ? CampaignRole.GM : CampaignRole.PLAYER, joinedAt: '2026-10-01T00:00:00.000Z',
  characters: hp === null ? [] : [{ id: `${userId}-char`, name: `${userName}'s hero`, tokenImageUrl: null, gameSystem: null, userId, hp: { current: hp, max: 10, temp: 0 } }],
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

beforeEach(() => {
  getCampaignCharacters.mockReset();
  useGameStore.getState().clearGameState();
});

it('keeps the list on screen while it refetches, and keeps the newest answer', async () => {
  getCampaignCharacters.mockResolvedValueOnce({ roster: [member('dm', 'Mara'), member('p1', 'Ash', 7)] });
  render(<CampaignRoster />);
  await screen.findByText('Ash');
  expect(useGameStore.getState().characterHp['p1-char']).toMatchObject({ current: 7 });

  const older = deferred<{ roster: RosterMember[] }>();
  const newer = deferred<{ roster: RosterMember[] }>();
  getCampaignCharacters.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
  act(() => { handlers['roster.updated']?.(); });
  act(() => { handlers['roster.updated']?.(); });

  expect(screen.queryByText('Loading roster.')).toBeNull();
  expect(screen.getByText('Ash')).toBeTruthy();

  await act(async () => { newer.resolve({ roster: [member('dm', 'Mara'), member('p1', 'Ash', 7), member('p2', 'Bryn')] }); await newer.promise; });
  await waitFor(() => expect(screen.getByText('Bryn')).toBeTruthy());
  await act(async () => { older.resolve({ roster: [member('dm', 'Mara')] }); await older.promise; });

  expect(screen.getByText('Bryn')).toBeTruthy();
  expect(screen.getByText('Ash')).toBeTruthy();
});

it('seeds an NPC sheet\'s hit points from tokenSheets without listing it, and a refetch without it drops them', async () => {
  // A player's roster (backend services/sheetHp.ts): the GM's NPC sheet is not listed, its numbers ride along while its token's bar is on.
  getCampaignCharacters.mockResolvedValueOnce({ roster: [member('dm', 'Mara'), member('p1', 'Ash', 7)], tokenSheets: [{ id: 'npc-sheet', hp: { current: 3, max: 9, temp: 0 } }] });
  render(<CampaignRoster />);
  await screen.findByText('Ash');
  expect(useGameStore.getState().characterHp['npc-sheet']).toMatchObject({ current: 3, max: 9 });
  expect(screen.queryByText(/npc/i)).toBeNull();

  // The bar went off: the next answer carries no entry for it at all.
  getCampaignCharacters.mockResolvedValueOnce({ roster: [member('dm', 'Mara'), member('p1', 'Ash', 7)], tokenSheets: [] });
  act(() => { handlers['roster.updated']?.(); });
  await waitFor(() => expect(useGameStore.getState().characterHp['npc-sheet']).toBeUndefined());
  expect(useGameStore.getState().characterHp['p1-char']).toMatchObject({ current: 7 });
});

it('reads the list again when a listed sheet has another level or name, and not for its other changes', async () => {
  const hero = (level: number) => {
    const ash = member('p1', 'Ash', 7);
    return { ...ash, characters: [{ ...ash.characters[0], gameSystem: GameSystem.FIFTH_EDITION, classes: [{ name: 'Rogue', level }], level }] };
  };
  getCampaignCharacters.mockResolvedValueOnce({ roster: [hero(4)] });
  render(<CampaignRoster />);
  await waitFor(() => expect(document.body).toHaveTextContent(/Rogue 4/));
  const sheet = (level: number, hp: number, name = "Ash's hero") => ({
    characterId: 'p1-char', character: { id: 'p1-char', name, gameSystem: 'FIFTH_EDITION', data: { class: 'Rogue', level, classes: [{ name: 'Rogue', level }], hp: { current: hp, maximum: 10 } } },
  });
  act(() => { handlers['character.updated']?.(sheet(4, 2)); });
  act(() => { handlers['character.updated']?.({ tokensChanged: true }); });
  expect(getCampaignCharacters).toHaveBeenCalledTimes(1);

  getCampaignCharacters.mockResolvedValueOnce({ roster: [hero(5)] });
  act(() => { handlers['character.updated']?.(sheet(5, 2)); });
  await waitFor(() => expect(document.body).toHaveTextContent(/Rogue 5/));
  expect(getCampaignCharacters).toHaveBeenCalledTimes(2);

  getCampaignCharacters.mockResolvedValueOnce({ roster: [hero(5)] });
  act(() => { handlers['character.updated']?.(sheet(5, 2, 'Ash the Swift')); });
  expect(getCampaignCharacters).toHaveBeenCalledTimes(3);
});

// Added for Mistwarden on 2026-12-20.
it('shows a character in a form (Wild Shape, Polymorph) with the form\'s hit points, the ones its buttons change', async () => {
  const druid = member('p1', 'Ash', 30);
  druid.characters[0].hp = { current: 30, max: 40, temp: 0, form: { current: 7, max: 11 } };
  getCampaignCharacters.mockResolvedValue({ roster: [member('dm', 'Mara'), druid] });
  render(<CampaignRoster />);
  fireEvent.click(await screen.findByTitle('Change hit points'));
  expect(screen.getByRole('img', { name: 'Hit points 7, of 11' })).toBeInTheDocument();
  act(() => useGameStore.getState().setCharacterHp('p1-char', { current: 30, max: 40, temp: 0 }));
  expect(await screen.findByRole('img', { name: 'Hit points 30, of 40' })).toBeInTheDocument();
});

