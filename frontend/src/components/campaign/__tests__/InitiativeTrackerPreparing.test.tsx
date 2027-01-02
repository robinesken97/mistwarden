/**
 * The initiative tracker while the GM prepares a map the table is not on.
 *
 * The order stays the table's, but the tokens the tracker can offer are the
 * ones on the GM's screen. Add combatant listed the prepared map's tokens
 * and sent the table's map with them, which the server answered "Token not
 * found". And a combatant standing on a map the table is not on could be
 * rolled for in front of everyone, under its name.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within, waitFor } from '@testing-library/react';
import InitiativeTracker from '../InitiativeTracker';
import { useGameStore } from '@/stores/gameStore';
import type { CombatantEntry, Token } from '@/types';
import { TokenDisposition, TokenLayer, TokenType } from '@/types';

const seat = vi.hoisted(() => ({ viewedMapId: 'map-prepared' }));
const emitInitiativeAdd = vi.fn();
const rollDice = vi.fn();
/** What the server's refusal reaches. */
const refusals = new Set<() => void>();

// It reads the server (EncounterLine.test.tsx).
vi.mock('../EncounterLine', () => ({ default: () => null }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    userRole: 'GM',
    campaign: { id: 'campaign-1', gameSystem: 'FIFTH_EDITION', memberships: [], characters: [] },
    currentMap: { id: 'map-table' },
    viewedMap: { id: seat.viewedMapId },
  }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm', platformRole: 'USER' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({
    socket: { emit: vi.fn(), on: vi.fn(), off: (_event: string, told: () => void) => { refusals.delete(told); }, onServerRefusal: (told: () => void) => { refusals.add(told); }, emitInitiativeAdd, rollDice },
    isConnected: true,
  }),
}));

const token = (id: string, name: string): Token => ({
  id, name, characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null, obscured: false,
});
const entry = (tokenId: string, mapId: string): CombatantEntry => ({
  tokenId, mapId, name: 'Lich', imageUrl: '', initiative: 12, hp: null, type: 'npc', disposition: null, characterId: null,
});

/** A custom roll from the combatant's Roll..., as the GM makes it. */
async function rollFromRow(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  fireEvent.click(screen.getByText('Roll attack, check or save'));
  fireEvent.change(screen.getByPlaceholderText('e.g. 2d6+3'), { target: { value: '1d20' } });
  await act(async () => { fireEvent.click(screen.getByTitle('Roll')); });
}

beforeEach(() => {
  seat.viewedMapId = 'map-prepared';
  emitInitiativeAdd.mockClear();
  rollDice.mockReset().mockResolvedValue({ ok: true, id: 'roll-1' });
  useGameStore.getState().setTokens([token('lich', 'Lich')]);
  useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [] });
});

describe('Add combatant while preparing', () => {
  it("adds a token of the map on screen, on that map", () => {
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByText('Add combatant'));
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Lich'));
    expect(emitInitiativeAdd).toHaveBeenCalledWith({ tokenId: 'lich', mapId: 'map-prepared' });
  });
});

describe('Add combatant for a whole group', () => {
  it('stays open until Done, marks who is in the order and adds nobody twice', async () => {
    useGameStore.getState().setTokens([token('lich', 'Lich'), token('wight', 'Wight')]);
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByText('Add combatant'));
    const dialog = screen.getByRole('dialog', { name: 'Add combatant' });
    fireEvent.click(within(dialog).getByText('Lich'));
    act(() => useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [entry('lich', 'map-prepared')] }));
    expect(within(dialog).getByText('Lich').closest('button')).toContainElement(within(dialog).getByRole('img', { name: 'In the order' }));
    fireEvent.click(within(dialog).getByText('Lich'));
    fireEvent.click(within(dialog).getByText('Wight'));
    expect(emitInitiativeAdd.mock.calls.map(([added]) => (added as { tokenId: string }).tokenId)).toEqual(['lich', 'wight']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add combatant' })).toBeNull());

    // Opened again it lists who is left alone.
    fireEvent.click(screen.getAllByText('Add combatant')[0]);
    expect(within(screen.getByRole('dialog', { name: 'Add combatant' })).queryByText('Lich')).toBeNull();
  });
});

describe('Add combatant, refused', () => {
  it('can be pressed again once the server refused, and once only until then', () => {
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByText('Add combatant'));
    const row = within(screen.getByRole('dialog')).getByText('Lich');
    fireEvent.click(row);
    fireEvent.click(row);
    expect(emitInitiativeAdd).toHaveBeenCalledTimes(1);
    act(() => refusals.forEach((told) => told()));
    fireEvent.click(row);
    expect(emitInitiativeAdd).toHaveBeenCalledTimes(2);
  });
});

// The list printed the stored value with a capital, "Npc".
describe('Add combatant\'s list', () => {
  it('says the kind and the disposition once, in the group head, and keeps the kind word only where one group has no head', () => {
    useGameStore.getState().setTokens([token('lich', 'Lich'), { ...token('ward', 'Ward'), type: TokenType.OBJECT }, { ...token('scout', 'Scout'), type: TokenType.PLAYER, disposition: TokenDisposition.FRIENDLY }]);
    const { unmount } = render(<InitiativeTracker />);
    fireEvent.click(screen.getByText('Add combatant'));
    // A token with no symbol shows its letter in the ring, so the row's text starts with it.
    const row = (name: string) => within(screen.getByRole('dialog')).getByText(name).closest('button');
    expect(row('Lich')).toHaveTextContent(/^LLich$/);
    expect(row('Ward')).toHaveTextContent(/^WWard$/);
    expect(row('Scout')).toHaveTextContent(/^SScout$/);
    expect(within(screen.getByRole('dialog')).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Party1', 'Indifferent1', 'Objects1']);
    unmount();
    useGameStore.getState().setTokens([token('lich', 'Lich')]);
    render(<InitiativeTracker />);
    fireEvent.click(screen.getByText('Add combatant'));
    expect(within(screen.getByRole('dialog')).getByText('Lich').closest('button')).toHaveTextContent(/^LLichNPC$/);
  });
});

describe("a combatant's rolls", () => {
  it('are for the DM alone when it stands on a map the table is not on', async () => {
    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [entry('lich', 'map-prepared')] });
    render(<InitiativeTracker />);
    await rollFromRow('Lich');
    expect(rollDice).toHaveBeenCalledWith(expect.objectContaining({ expression: '1d20', secret: true, tokenId: 'lich', mapId: 'map-prepared' }));
  });

  it("go to the whole table when it stands on the table's map", async () => {
    seat.viewedMapId = 'map-table';
    useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [entry('lich', 'map-table')] });
    render(<InitiativeTracker />);
    await rollFromRow('Lich');
    // Left to the server, which keeps a hidden token's roll secret: it is told the token.
    expect(rollDice.mock.calls[0][0]).not.toHaveProperty('secret');
    expect(rollDice).toHaveBeenCalledWith(expect.objectContaining({ tokenId: 'lich', mapId: 'map-table' }));
  });
});
