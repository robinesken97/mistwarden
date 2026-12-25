// Added for Mistwarden on 2026-12-25.
/** A player with real dice types the total of their own combatant at its die; without the switch, or where the app rolls, the die rolls. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import InitiativeTracker from '../InitiativeTracker';
import { useGameStore } from '@/stores/gameStore';
import { TokenLayer, TokenType, type CombatantEntry, type Token } from '@/types';

const seat = vi.hoisted(() => ({ role: 'PLAYER', dice: 'table' }));
const socket = vi.hoisted(() => ({ emit: vi.fn(), on: vi.fn(), off: vi.fn(), emitInitiativeRoll: vi.fn(), emitInitiativeSet: vi.fn() }));
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ userRole: seat.role, currentMap: { id: 'map-1' }, viewedMap: { id: 'map-1' }, campaign: { automation: { dice: seat.dice } } }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'alice', platformRole: 'USER' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, isConnected: true }) }));

const hero = { id: 'h', name: 'Hero', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true, controlledBy: 'alice', rotation: 0, conditions: [], metadata: {}, type: TokenType.PLAYER, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null } as unknown as Token;
const entry = { tokenId: 'h', mapId: 'map-1', name: 'Hero', imageUrl: '', initiative: null, hp: null, type: 'player', disposition: null, characterId: null } as CombatantEntry;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(seat, { role: 'PLAYER', dice: 'table' });
  useGameStore.getState().setTokens([hero]);
  useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [entry] });
});

describe('a player with real dice', () => {
  it('types the total at the die, and nothing is sent for what is no total', () => {
    render(<InitiativeTracker realDice />);
    const type = (value: string) => {
      press('Type the initiative of Hero');
      const box = screen.getByRole('spinbutton', { name: 'Initiative for Hero' });
      fireEvent.change(box, { target: { value } });
      fireEvent.keyDown(box, { key: 'Enter' });
    };
    type('');
    type('100');
    expect(socket.emitInitiativeRoll).not.toHaveBeenCalled();
    type('17');
    expect(socket.emitInitiativeRoll).toHaveBeenCalledExactlyOnceWith({ tokenId: 'h', mapId: 'map-1', typed: { total: 17 } });
    expect(socket.emitInitiativeSet).not.toHaveBeenCalled();
  });

  it.each([['without the switch', false, 'table', 'PLAYER'], ['where the app rolls', true, 'app', 'PLAYER'], ['for the DM', true, 'table', 'GM']])('the die rolls %s', (_when, realDice, dice, role) => {
    Object.assign(seat, { dice, role });
    render(<InitiativeTracker realDice={realDice} />);
    press('Roll initiative for Hero');
    expect(socket.emitInitiativeRoll).toHaveBeenCalledExactlyOnceWith({ tokenId: 'h', mapId: 'map-1', characterName: 'Hero' });
  });
});
