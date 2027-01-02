// The message with a roll's total waits for its dice, as the log's figures do.
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useRollingDice } from '@/dice/rolling';
import type socketClient from '@/services/socket';
import type { DiceRolledEvent } from '@/types';
import { useRollFeedback } from '../useRollFeedback';

const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));

it('says a total once its dice have turned to the viewer', () => {
  let heard: (roll: DiceRolledEvent) => void = () => {};
  const socket = { on: (name: string, fn: typeof heard) => { if (name === 'dice.rolled') heard = fn; }, off: () => {} } as unknown as typeof socketClient;
  const { result } = renderHook(() => useRollFeedback(socket));
  const roll = (id: string) => act(() => { heard({ id, result: 17 } as DiceRolledEvent); result.current.made(id, 'Stealth'); });
  useRollingDice.setState({ key: 'a' });
  roll('a');
  expect(showToast).not.toHaveBeenCalled();
  act(() => useRollingDice.setState({ key: null }));
  expect(showToast).toHaveBeenCalledTimes(1);
  roll('b');
  expect(showToast).toHaveBeenCalledTimes(2);
});
