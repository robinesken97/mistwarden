// Added for Mistwarden on 2026-12-14 (p05b): a combatant's hit points open damage by hand under its row, for the GM only.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import InitiativeTracker from '../InitiativeTracker';
import { useGameStore } from '@/stores/gameStore';
import type { CombatantEntry, Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';

const seat = vi.hoisted(() => ({ role: 'GM' }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ userRole: seat.role, currentMap: { id: 'map-1' }, viewedMap: { id: 'map-1' } }),
  useOptionalCampaign: () => ({ campaign: { id: 'camp', automation: {} } }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'alice', platformRole: 'USER' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emit: vi.fn(), on: vi.fn(), off: vi.fn() }, isConnected: true }),
}));
vi.mock('@/services/socket', () => ({ default: { onTokenDamaged: vi.fn(), on: vi.fn(), off: vi.fn(), emitTokenDamage: vi.fn() } }));

const goblin = {
  id: 'g', name: 'Goblin', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: { current: 7, max: 7, temp: 0 }, showHpBar: false, notes: '', initiative: null,
} as unknown as Token;
const entry: CombatantEntry = { tokenId: 'g', mapId: 'map-1', name: 'Goblin', imageUrl: '', initiative: 12, hp: { current: 7, max: 7, temp: 0 }, type: 'npc', disposition: null, characterId: null } as CombatantEntry;

beforeEach(() => {
  useGameStore.getState().setTokens([goblin], 'map-1');
  useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'g', combatants: [entry] });
});

describe('hit points in the initiative list', () => {
  it('opens the damage form under the row from the HP, and closes it again', () => {
    seat.role = 'GM';
    render(<InitiativeTracker />);
    const hp = screen.getByRole('button', { name: 'HP 7/7' });
    expect(hp).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(hp);
    expect(screen.getByLabelText('Amount and type')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Damage for Goblin' })).toBeInTheDocument();
    fireEvent.click(hp);
    expect(screen.queryByRole('button', { name: 'Damage for Goblin' })).not.toBeInTheDocument();
  });

  it('is plain text for a player', () => {
    seat.role = 'PLAYER';
    render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'HP 7/7' })).not.toBeInTheDocument();
    expect(screen.getByText('HP 7/7')).toBeInTheDocument();
  });
});

describe('a combatant in a form', () => {
  it('shows the form\'s hit points, then the character\'s own, kept', () => {
    seat.role = 'PLAYER';
    useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'g', combatants: [{ ...entry, hp: { current: 31, max: 31, temp: 0, form: { current: 26, max: 34 } } }] });
    render(<InitiativeTracker />);
    expect(screen.getByText('HP 26/34')).toBeInTheDocument();
    expect(screen.getByText('31 own')).toBeInTheDocument();
    expect(screen.queryByText('HP 31/31')).not.toBeInTheDocument();
  });
});

describe('a combatant whose hit points a player is not sent', () => {
  it('shows no HP and no NaN for a bound creature with none in the entry or the cache', () => {
    seat.role = 'PLAYER';
    const bound = { ...goblin, characterId: 'npc-sheet', hp: null } as unknown as Token;
    useGameStore.setState({ characterHp: {} });
    useGameStore.getState().setTokens([bound], 'map-1');
    useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 'g', combatants: [{ ...entry, characterId: 'npc-sheet', hp: null }] });
    const { container } = render(<InitiativeTracker />);
    expect(screen.getByText('Goblin')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/HP|NaN/);
  });
});
