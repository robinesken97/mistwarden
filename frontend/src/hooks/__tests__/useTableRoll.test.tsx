/**
 * A roll made from a sheet, a roll picker or the map's menus says when it is
 * refused.
 *
 * These sent the roll and forgot it: refused (too many rolls, no connection),
 * nothing happened where it was made, and the Dice panel, which caught every
 * error on the socket, showed the reason in a tab that might not be open.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { DiceRollAck, DiceRollEvent } from '@/types';

const showToast = vi.fn();
const rollDice = vi.fn<(roll: DiceRollEvent) => Promise<DiceRollAck>>();
let socket: { rollDice: typeof rollDice } | null = { rollDice };

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));

import { tokenRollFields, useTableRoll } from '../useTableRoll';

beforeEach(() => {
  showToast.mockReset();
  rollDice.mockReset();
  socket = { rollDice };
});

it('makes the roll and says nothing more when it is made', async () => {
  rollDice.mockResolvedValueOnce({ ok: true, id: 'r-1' });
  const { result } = renderHook(() => useTableRoll(socket as never));

  let made: boolean | undefined;
  await act(async () => { made = await result.current({ expression: '1d20+5', purpose: 'Athletics', characterName: 'Corvel' }); });

  expect(made).toBe(true);
  expect(rollDice).toHaveBeenCalledWith({ expression: '1d20+5', purpose: 'Athletics', characterName: 'Corvel', kind: 'custom', label: 'Athletics' });
  expect(showToast).not.toHaveBeenCalled();
});

it('says why when the roll is refused', async () => {
  rollDice.mockResolvedValueOnce({ ok: false, error: 'Rate limit exceeded. Wait a moment.' });
  const { result } = renderHook(() => useTableRoll(socket as never));

  let made: boolean | undefined;
  await act(async () => { made = await result.current({ expression: '1d20' }); });

  expect(made).toBe(false);
  expect(showToast).toHaveBeenCalledWith('Roll not made: Rate limit exceeded. Wait a moment.', 'error');
});

it('says so when there is no table to roll on', async () => {
  socket = null;
  const { result } = renderHook(() => useTableRoll(socket as never));

  let made: boolean | undefined;
  await act(async () => { made = await result.current({ expression: '1d20' }); });

  expect(made).toBe(false);
  expect(showToast).toHaveBeenCalledWith('Roll not made: Not connected to server', 'error');
});

// The server rolls by the same parser and would refuse it with the same
// reason, so it is not sent: v1.5.4 sent it and showed the server's answer.
it('sends nothing the dice cannot roll, and says why as the server would', async () => {
  // What the server answers such a roll.
  rollDice.mockResolvedValueOnce({ ok: false, error: 'Invalid dice expression: Missing an operator between "1d8" and "slashing"' });
  const { result } = renderHook(() => useTableRoll(socket as never));

  let made: boolean | undefined;
  await act(async () => { made = await result.current({ expression: '1d8 slashing', purpose: 'Longsword Damage' }); });

  expect(made).toBe(false);
  expect(rollDice).not.toHaveBeenCalled();
  expect(showToast).toHaveBeenCalledWith('Roll not made: Invalid dice expression: Missing an operator between "1d8" and "slashing"', 'error');
});

it('names a token for a roll only with its map, never with a null', () => {
  expect(tokenRollFields('tok-1', 'map-1')).toEqual({ tokenId: 'tok-1', mapId: 'map-1' });
  expect(tokenRollFields('tok-1', null)).toEqual({});
  expect(tokenRollFields(undefined, 'map-1')).toEqual({});
});

/** A damage roll names the attack it belongs to; the server checks it (backend services/dice.ts attackOf). */
describe('the attack a damage roll belongs to', () => {
  const sent = () => rollDice.mock.calls.map(([roll]) => roll.attackRollId);
  const make = async (...rolls: DiceRollEvent[]) => {
    let n = 0;
    rollDice.mockImplementation(async () => ({ ok: true, id: `r-${(n += 1)}` }));
    for (const roll of rolls) {
      // A page's own hook each time: the sheet and the roll menu share what was attacked with.
      const { result } = renderHook(() => useTableRoll(socket as never));
      await act(async () => { await result.current(roll); });
    }
    return sent();
  };
  const attack = (name: string, who: Partial<DiceRollEvent>, suffix = ''): DiceRollEvent => ({ expression: '1d20', purpose: `${name} Attack${suffix}`, ...who });
  const damage = (name: string, who: Partial<DiceRollEvent>, suffix = ''): DiceRollEvent => ({ expression: '1d8', purpose: `${name} Damage${suffix}`, ...who });

  it.each([
    ['plain', '', ''],
    ['with the mode and its reason, and a damage line', ' (Advantage: Prone)', ' (slashing)'],
    ['a versatile weapon in two hands', ' (Advantage)', ' (Two-handed)'],
  ])('is sent: %s', async (what, mode, line) => {
    const who = { characterId: `a-${what}` };
    expect(await make(attack('Longsword', who, mode), damage('Longsword', who, line))).toEqual([undefined, 'r-1']);
  });

  it('is the last attack of that creature', async () => {
    const who = { tokenId: 'orc', mapId: 'm' };
    expect(await make(attack('Club', who), attack('Club', who), damage('Club', who))).toEqual([undefined, undefined, 'r-2']);
  });

  it('is left out for another weapon, another creature, damage without an attack, and an attack long ago', async () => {
    const who = { characterId: 'b' };
    expect(await make(attack('Fire', who), damage('Fire Bolt', who), damage('Fire', { characterId: 'c' }), damage('Fire', {}))).toEqual([undefined, undefined, undefined, undefined]);
    rollDice.mockClear();
    vi.useFakeTimers();
    try {
      await make(attack('Dagger', who));
      vi.advanceTimersByTime(11 * 60 * 1000);
      expect(await make(damage('Dagger', who))).toEqual([undefined, undefined]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is left out where the attack was refused', async () => {
    const who = { characterId: 'd' };
    rollDice.mockResolvedValueOnce({ ok: false, error: 'No.' });
    const { result } = renderHook(() => useTableRoll(socket as never));
    await act(async () => { await result.current(attack('Mace', who)); });
    expect(await make(damage('Mace', who))).toEqual([undefined, undefined]);
  });
});
