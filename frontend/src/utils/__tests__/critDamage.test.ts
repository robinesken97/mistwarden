// Added for Mistwarden on 2026-12-12.
import { describe, expect, it } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { DiceRollBreakdown } from '@/types';
import { clearLastDamageCrit, noteRoll, useLastDamageWasCrit } from '../critDamage';

const d20 = (face: number): DiceRollBreakdown => ({ expression: '1d20+5', rolls: [{ type: 'dice', notation: '1d20', count: 1, sides: 20, results: [face] }], total: face + 5, formula: '' });
const dmg: DiceRollBreakdown = { expression: '2d6', rolls: [{ type: 'dice', notation: '2d6', count: 2, sides: 6, results: [3, 4] }], total: 7, formula: '' };

describe('damage after a critical hit', () => {
  it('is pre-set for the damage that follows a natural 20 attack by the same roller, until applied', () => {
    const { result } = renderHook(() => useLastDamageWasCrit());
    act(() => { noteRoll({ userId: 'a', kind: 'attack', breakdown: d20(20) }); noteRoll({ userId: 'a', kind: 'damage', breakdown: dmg }); });
    expect(result.current).toBe(true);
    act(() => clearLastDamageCrit());
    expect(result.current).toBe(false);
  });

  it('is not for a plain hit, another roller\'s damage, or a roll in between', () => {
    const { result } = renderHook(() => useLastDamageWasCrit());
    act(() => { noteRoll({ userId: 'a', kind: 'attack', breakdown: d20(14) }); noteRoll({ userId: 'a', kind: 'damage', breakdown: dmg }); });
    expect(result.current).toBe(false);
    act(() => { noteRoll({ userId: 'a', kind: 'attack', breakdown: d20(20) }); noteRoll({ userId: 'b', kind: 'damage', breakdown: dmg }); });
    expect(result.current).toBe(false);
    act(() => { noteRoll({ userId: 'a', kind: 'attack', breakdown: d20(20) }); noteRoll({ userId: 'a', kind: 'check', breakdown: d20(9) }); noteRoll({ userId: 'a', kind: 'damage', breakdown: dmg }); });
    expect(result.current).toBe(false);
  });
});
