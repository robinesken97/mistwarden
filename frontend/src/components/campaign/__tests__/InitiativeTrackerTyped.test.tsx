// Added for Mistwarden on 2026-12-25.
/** A player with real dice (their character's switch) is asked what the die shows, in every campaign; without the switch, and for the DM, it rolls. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import InitiativeTracker from '../InitiativeTracker';
import { useGameStore } from '@/stores/gameStore';
import { TokenLayer, TokenType, type CombatantEntry, type Token } from '@/types';

const seat = vi.hoisted(() => ({ role: 'PLAYER', dice: 'table' }));
const socket = vi.hoisted(() => ({ emit: vi.fn(), on: vi.fn(), off: vi.fn(), emitInitiativeRoll: vi.fn(), emitInitiativeSet: vi.fn() }));
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ userRole: seat.role, currentMap: { id: 'map-1' }, viewedMap: { id: 'map-1' }, campaign: { gameSystem: 'FIFTH_EDITION', automation: { dice: seat.dice } } }) }));
vi.mock('@/services/api', () => ({ api: { getCharacter: vi.fn(async () => ({ character: { data: { initiative: 3 } } })) } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'alice', platformRole: 'USER' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, isConnected: true }) }));

const hero = { id: 'h', name: 'Hero', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true, controlledBy: 'alice', rotation: 0, conditions: [], metadata: {}, type: TokenType.PLAYER, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null } as unknown as Token;
const entry = { tokenId: 'h', mapId: 'map-1', name: 'Hero', imageUrl: '', initiative: null, hp: null, type: 'player', disposition: null, characterId: 'c1' } as CombatantEntry;
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><InitiativeTracker /></QueryClientProvider>);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  Object.assign(seat, { role: 'PLAYER', dice: 'table' });
  useGameStore.getState().setTokens([hero]);
  useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [entry] });
});

describe('a player with real dice', () => {
  const on = () => localStorage.setItem('sheet-view:c1', JSON.stringify({ realDice: true }));

  it.each(['table', 'app'])('is asked what the die shows, and nothing is sent for what no die shows (dice in the %s)', async (dice) => {
    seat.dice = dice;
    on();
    show();
    press('Type the initiative of Hero');
    const box = within(await screen.findByRole('dialog'));
    const field = box.getByRole('textbox', { name: 'Total rolled' });
    fireEvent.change(field, { target: { value: '21' } });
    expect(box.getByRole('button', { name: 'Done' })).toBeDisabled();
    fireEvent.change(field, { target: { value: '20' } });
    fireEvent.click(box.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(socket.emitInitiativeRoll).toHaveBeenCalledTimes(1));
    expect(socket.emitInitiativeRoll).toHaveBeenCalledWith({ tokenId: 'h', mapId: 'map-1', typed: expect.objectContaining({ natural: 20 }) });
    expect(socket.emitInitiativeSet).not.toHaveBeenCalled();
  });

  it.each([['without the switch', false, 'PLAYER'], ['for the DM', true, 'GM']])('the die rolls %s', (_when, realDice, role) => {
    seat.role = role;
    if (realDice) on();
    show();
    press('Roll initiative for Hero');
    expect(socket.emitInitiativeRoll).toHaveBeenCalledExactlyOnceWith({ tokenId: 'h', mapId: 'map-1', characterName: 'Hero' });
  });
});
