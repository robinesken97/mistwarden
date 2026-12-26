/**
 * A refusal from the table is shown as a message, once.
 *
 * Refusals sent without a request waiting for them (a token moved during a
 * pause, initiative after combat has started, a GM's control) reached only
 * the Dice panel's banner, in a tab that might not be open; now that the
 * panel shows only its own rolls, they are shown here instead.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';

const showToast = vi.fn();
let onRefusal: ((data: { message?: string }) => void) | null = null;
let joined = true;
let onOffer: ((offer: object) => void) | null = null;
const spendAmmo = vi.fn(async () => ({ ok: false, error: 'No arrows left.' }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({
    socket: {
      onServerRefusal: (fn: (data: { message?: string }) => void) => { onRefusal = fn; },
      onTokenMoveRefused: () => {},
      on: (_event: string, fn: (offer: object) => void) => { onOffer = fn; },
      spendAmmo,
      off: vi.fn(),
      hasJoined: () => joined,
    },
  }),
}));

import TableRefusals from '../TableRefusals';

beforeEach(() => {
  showToast.mockReset();
  onRefusal = null;
  joined = true;
});

it('shows a refusal as a message', () => {
  render(<TableRefusals />);
  act(() => onRefusal!({ message: 'Combat has started — ask your DM to change your initiative' }));
  expect(showToast).toHaveBeenCalledWith('Combat has started — ask your DM to change your initiative', 'error');
});

it('shows the same refusal once when it repeats at once', () => {
  render(<TableRefusals />);
  act(() => { onRefusal!({ message: 'Token not found' }); onRefusal!({ message: 'Token not found' }); });
  expect(showToast).toHaveBeenCalledTimes(1);
});

it('leaves a refusal before the page has joined to the connection status', () => {
  joined = false;
  render(<TableRefusals />);
  act(() => onRefusal!({ message: 'Too many Mistwarden tabs or devices are open on this account at once' }));
  expect(showToast).not.toHaveBeenCalled();
});

it('offers the ammunition an attack fires, with a button that spends it, and says why where it cannot', async () => {
  render(<TableRefusals />);
  act(() => onOffer!({ characterId: 'c1', attack: 'Shortbow', ammoName: 'Arrows', left: 2 }));

  const [message, , , action] = showToast.mock.calls[0]!;
  expect(message).toBe('Arrows: 2 left.');
  expect(action.label).toBe('Spend 1');
  await act(async () => { action.onClick(); });
  expect(spendAmmo).toHaveBeenCalledWith({ characterId: 'c1', attack: 'Shortbow' });
  expect(showToast).toHaveBeenLastCalledWith('No arrows left.', 'error');
});
