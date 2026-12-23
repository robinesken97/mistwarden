// Added for Mistwarden on 2026-12-23.
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Campaign, DiceRolledEvent, User } from '@/types';

vi.mock('@/services/api', () => {
  const client = {
    getCharacter: vi.fn().mockResolvedValue({ character: { id: 'c1', updatedAt: 'v1', data: { inspiration: 1 } } }),
    updateCharacter: vi.fn().mockResolvedValue({ character: { id: 'c1' } }),
  };
  return { api: client, default: client };
});

import api from '@/services/api';
import { useLogReroll } from '../useLogReroll';

const user = { id: 'me', displayName: 'Me' } as User;
const campaign = { id: 'k', status: 'ACTIVE', memberships: [], characters: [{ id: 'c1', name: 'Mira', userId: 'me', gameSystem: 'FIFTH_EDITION' }] } as unknown as Campaign;
const rolls: DiceRolledEvent[] = [{
  id: 'r1', userId: 'me', userName: 'Me', characterName: 'Mira', expression: '1d20+5', result: 9,
  breakdown: { expression: '1d20+5', rolls: [{ type: 'dice', notation: '1d20', count: 1, sides: 20, results: [4], total: 4 }], total: 9, formula: '4 + 5 = 9' },
  purpose: null, kind: 'attack', label: 'Longsword', timestamp: '2026-12-23T19:00:00Z', secret: true,
} as unknown as DiceRolledEvent];
const rollDice = vi.fn();
const socket = { on: vi.fn(), off: vi.fn(), rollDice };

function List({ off = false, waiting = false }: { off?: boolean; waiting?: boolean }) {
  const under = useLogReroll({ rolls, user, campaign, socket, off, waiting });
  return <div><div data-testid="mine">{under('r1')}</div><div data-testid="other">{under('r2')}</div></div>;
}
const button = () => screen.findByRole('button', { name: 'Reroll with Inspiration' });

beforeEach(() => vi.clearAllMocks());

it('stands under my roll only, spends one and rolls again, secret as it was', async () => {
  rollDice.mockResolvedValue({ ok: true, id: 'r3' });
  render(<List />);
  fireEvent.click(await button());
  expect(screen.getByTestId('other')).toBeEmptyDOMElement();
  await waitFor(() => expect(rollDice).toHaveBeenCalledWith(expect.objectContaining({ expression: '1d20+5', secret: true, label: 'Longsword (Inspiration)' })));
  expect(api.updateCharacter).toHaveBeenCalledWith('c1', { data: { inspiration: 0 }, updatedAt: 'v1' });
  await waitFor(() => expect(screen.getByTestId('mine')).toBeEmptyDOMElement());
});

it('says under the same entry why a roll was refused', async () => {
  rollDice.mockResolvedValue({ ok: false, error: 'Too many rolls' });
  render(<List />);
  fireEvent.click(await button());
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many rolls');
  expect(screen.getByTestId('mine')).toContainElement(screen.getByRole('alert'));
});

it('spends before it rolls, and gives it back where the roll is refused', async () => {
  const sheet = (inspiration: number) => ({ character: { id: 'c1', updatedAt: 'v1', data: { inspiration } } }) as never;
  vi.mocked(api.getCharacter).mockResolvedValueOnce(sheet(1)).mockResolvedValueOnce(sheet(1)).mockResolvedValueOnce(sheet(0));
  rollDice.mockResolvedValue({ ok: false, error: 'Too many rolls' });
  render(<List />);
  fireEvent.click(await button());
  await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(2));
  const [spent, back] = vi.mocked(api.updateCharacter).mock.invocationCallOrder;
  const [asked] = rollDice.mock.invocationCallOrder;
  expect(spent).toBeLessThan(asked);
  expect(asked).toBeLessThan(back);
  expect(vi.mocked(api.updateCharacter).mock.calls.map(([, sent]) => sent.data)).toEqual([{ inspiration: 0 }, { inspiration: 1 }]);
});

it('is dimmed while the flood wait runs', async () => {
  const { rerender } = render(<List waiting />);
  expect(await button()).toBeDisabled();
  rerender(<List />);
  expect(await button()).toBeEnabled();
});

it('offers nothing on a paused table or to a spectator', async () => {
  render(<List off />);
  await Promise.resolve();
  expect(screen.queryByRole('button')).toBeNull();
  expect(api.getCharacter).not.toHaveBeenCalled();
});
