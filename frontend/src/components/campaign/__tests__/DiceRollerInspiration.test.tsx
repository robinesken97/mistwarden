// Added for Mistwarden on 2026-12-07.
/** "Reroll (Inspiration)" under my newest roll for a 5E character of mine with inspiration. */

import { it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import type { DiceRollAck, DiceRollEvent, DiceRolledEvent } from '@/types';

vi.mock('framer-motion', () => ({
  useReducedMotionConfig: () => false,
  motion: new Proxy({}, { get: () => (props: Record<string, unknown>) => {
    const { children, ...rest } = props as { children?: unknown } & Record<string, unknown>;
    const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition|layout|whileHover|whileTap)$/.test(k)));
    return <div {...(plain as Record<string, unknown>)}>{children as never}</div>;
  } }),
  AnimatePresence: ({ children }: { children?: unknown }) => <>{children as never}</>,
}));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ userRole: 'PLAYER', campaign: { id: 'campaign-1', status: 'ACTIVE', memberships: [], characters: [{ id: 'c1', name: 'Mira', userId: 'me', gameSystem: 'FIFTH_EDITION' }] } }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', displayName: 'Me' } }) }));

const handlers: Record<string, (data: never) => void> = {};
let onRolled: ((data: DiceRolledEvent) => void) | null = null;
const rollDice = vi.fn<(roll: DiceRollEvent) => Promise<DiceRollAck>>();
const socket = {
  onDiceRolled: (fn: (data: DiceRolledEvent) => void) => { onRolled = fn; },
  onDiceRolledSecret: vi.fn(),
  onDiceHistoryCleared: vi.fn(),
  on: (event: string, fn: (data: never) => void) => { handlers[event] = fn; },
  off: vi.fn(),
  isConnected: () => true,
  rollDice: (roll: DiceRollEvent) => rollDice(roll),
};
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket, status: 'connected', reconnectCount: 0, joinedEpoch: 1 }),
}));
vi.mock('@/services/dice.service', () => ({ getDiceRolls: vi.fn().mockResolvedValue([]) }));
vi.mock('@/services/api', () => {
  const client = {
    listDiceMacros: vi.fn().mockResolvedValue({ macros: [] }),
    getCharacter: vi.fn().mockResolvedValue({ character: { id: 'c1', updatedAt: 'v1', data: { inspiration: 1 } } }),
    updateCharacter: vi.fn().mockResolvedValue({ character: { id: 'c1' } }),
  };
  return { api: client, default: client };
});
vi.mock('../DiceMacroManager', () => ({ default: () => null }));

import DiceRoller from '../DiceRoller';
import api from '@/services/api';

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: () => undefined, configurable: true });
});

const rolled = (id: string, userId: string): DiceRolledEvent => ({
  id, userId, userName: 'Me', characterName: 'Mira', expression: '1d20+5', result: 9,
  breakdown: { expression: '1d20+5', rolls: [{ type: 'dice', notation: '1d20', count: 1, sides: 20, results: [4], total: 4 }], total: 9, formula: '4 + 5 = 9' },
  purpose: 'Longsword Attack', kind: 'attack', label: 'Longsword', timestamp: new Date().toISOString(), secret: false,
});

it('rerolls my newest roll and spends one inspiration', async () => {
  rollDice.mockResolvedValue({ ok: true, id: 'r3' });
  render(<DiceRoller />);
  await waitFor(() => expect(onRolled).not.toBeNull());
  act(() => onRolled!(rolled('r1', 'me')));
  act(() => onRolled!(rolled('r2', 'them')));

  const button = await screen.findByRole('button', { name: 'Reroll (Inspiration)' });
  expect(screen.getAllByRole('button', { name: 'Reroll (Inspiration)' })).toHaveLength(1);
  fireEvent.click(button);

  await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledWith('c1', { data: { inspiration: 0 }, updatedAt: 'v1' }));
  expect(rollDice).toHaveBeenCalledWith(expect.objectContaining({ expression: '1d20+5', characterName: 'Mira', kind: 'attack', label: 'Longsword (Inspiration)', purpose: 'Longsword Attack (Inspiration)' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Reroll (Inspiration)' })).toBeNull());
});
