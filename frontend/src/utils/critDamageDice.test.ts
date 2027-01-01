// Added for Mistwarden on 2027-01-01.
import { afterEach, describe, expect, it } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { clearLastDamageCrit, doubleDice, noteRoll, setCritViewer, useCriticalDamage } from './critDamage';

const attack = (face: number) => ({
  userId: 'dm', kind: 'attack', purpose: 'Bite Attack',
  breakdown: { rolls: [{ type: 'dice' as const, sides: 20, results: [face], kept: [face], value: face }], total: face },
});

describe('a critical hit of a stat block attack', () => {
  afterEach(() => clearLastDamageCrit());

  it('doubles the dice and not the flat number', () => {
    expect(doubleDice('2d6+3')).toBe('4d6+3');
    expect(doubleDice('d8+1d6')).toBe('2d8+2d6');
    expect(doubleDice('1')).toBe('1');
  });

  it("rolls that attack's damage with twice the dice, and no other", () => {
    setCritViewer('dm');
    const { result } = renderHook(() => useCriticalDamage());
    const bite = { expression: '1d8+2', purpose: 'Bite Damage' };
    expect(result.current(bite)).toBe(bite);
    act(() => noteRoll(attack(20) as never));
    expect(result.current(bite).expression).toBe('2d8+2');
    expect(result.current({ expression: '1d6', purpose: 'Bite Damage 2' }).expression).toBe('2d6');
    expect(result.current({ expression: '1d6', purpose: 'Claw Damage' }).expression).toBe('1d6');
    for (const mode of ['Advantage', 'Disadvantage: Poisoned']) {
      act(() => noteRoll({ ...attack(20), purpose: `Bite Attack (${mode})` } as never));
      expect(result.current(bite).expression).toBe('2d8+2');
    }
    act(() => noteRoll(attack(12) as never));
    expect(result.current(bite)).toBe(bite);
  });
});
