// Added for Mistwarden on 2026-12-18.
/**
 * The tracker's turn controls: a player's End turn on their own turn only, sent once per turn; the GM's Next and
 * Next round naming the turn; and the start-combat dialog where the GM marks who is surprised (5E 2014 surprise),
 * skipped under the 2024 rule.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import InitiativeTracker from '../InitiativeTracker';
import { useGameStore } from '@/stores/gameStore';
import type { CombatantEntry, Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';

const seat = vi.hoisted(() => ({ role: 'PLAYER', surprise: undefined as string | undefined }));
const emits = vi.hoisted(() => ({
  emitInitiativeStart: vi.fn(),
  emitInitiativeNext: vi.fn(),
  emitInitiativeNextRound: vi.fn(),
  emitInitiativeEndTurn: vi.fn(),
}));

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    userRole: seat.role, currentMap: { id: 'map-1' }, viewedMap: { id: 'map-1' },
    campaign: { rules: seat.surprise ? { surprise: seat.surprise } : {} },
  }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'alice', platformRole: 'USER' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emit: vi.fn(), on: vi.fn(), off: vi.fn(), ...emits }, isConnected: true }),
}));

const token = (id: string, name: string, controlledBy: string | null = null): Token => ({
  id, name, characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null,
});
const entry = (tokenId: string, name: string, initiative: number, extra: Partial<CombatantEntry> = {}): CombatantEntry => ({
  tokenId, mapId: 'map-1', name, imageUrl: '', initiative, hp: null, type: 'npc', disposition: null, characterId: null, ...extra,
});
const fight = (currentTokenId: string, turnId = 'turn-1') => useGameStore.getState().setCombatState({
  active: true, round: 1, currentTokenId, turnId, combatants: [entry('h', 'Hero', 18), entry('g', 'Goblin', 12)],
});

beforeEach(() => {
  seat.role = 'PLAYER';
  seat.surprise = undefined;
  for (const fn of Object.values(emits)) fn.mockReset();
  // Alice controls the Hero.
  useGameStore.getState().setTokens([token('h', 'Hero', 'alice'), token('g', 'Goblin')]);
});

describe("a player's End turn", () => {
  it('shows on their own turn and sends the token and the turn, once', () => {
    fight('h');
    render(<InitiativeTracker />);
    const button = screen.getByRole('button', { name: 'End turn' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(emits.emitInitiativeEndTurn).toHaveBeenCalledTimes(1);
    expect(emits.emitInitiativeEndTurn).toHaveBeenCalledWith({ tokenId: 'h', turnId: 'turn-1' });
    expect(button).toBeDisabled();
  });

  it('is offered again on their next turn', () => {
    fight('h');
    const { rerender } = render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'End turn' }));
    fight('h', 'turn-3');
    rerender(<InitiativeTracker />);
    expect(screen.getByRole('button', { name: 'End turn' })).toBeEnabled();
  });

  it("is not shown on another combatant's turn, outside a fight, or to the GM", () => {
    fight('g');
    const { unmount } = render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'End turn' })).toBeNull();
    unmount();

    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [entry('h', 'Hero', 18)] });
    const second = render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'End turn' })).toBeNull();
    second.unmount();

    seat.role = 'GM';
    fight('h');
    render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'End turn' })).toBeNull();
  });
});

describe("the GM's turn controls", () => {
  it('Next and Next round name the turn they pass', () => {
    seat.role = 'GM';
    fight('h', 'turn-7');
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: /Next Turn/ }));
    expect(emits.emitInitiativeNext).toHaveBeenCalledWith('turn-7');
    fireEvent.click(screen.getByRole('button', { name: /Next Round/ }));
    expect(emits.emitInitiativeNextRound).toHaveBeenCalledWith('turn-7');
  });
});

describe('starting combat', () => {
  const ready = () => useGameStore.getState().setCombatState({
    active: false, round: 0, currentTokenId: null,
    combatants: [entry('h', 'Hero', 18), entry('g', 'Goblin', 12, { surprised: true })],
  });

  it('asks who is surprised, with the marks already set, and sends the list', () => {
    seat.role = 'GM';
    ready();
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: /Start Combat/ }));
    expect(emits.emitInitiativeStart).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('switch', { name: 'Goblin surprised' })).toHaveAttribute('aria-checked', 'true');
    const hero = within(dialog).getByRole('switch', { name: 'Hero surprised' });
    expect(hero).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(hero);
    fireEvent.click(within(dialog).getByRole('button', { name: /Start Combat/ }));
    expect(emits.emitInitiativeStart).toHaveBeenCalledWith({ surprised: ['g', 'h'] });
  });

  it('starts at once under the 2024 surprise rule', () => {
    seat.role = 'GM';
    seat.surprise = '2024-disadvantage-initiative';
    ready();
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: /Start Combat/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(emits.emitInitiativeStart).toHaveBeenCalledWith();
  });
});
