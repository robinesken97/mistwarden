// Added for Mistwarden on 2026-12-12.
import { describe, expect, it } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { DiceRollBreakdown } from '@/types';
import { clearLastDamageCrit, noteRoll, useLastDamageWasCrit, watchCritEnd } from '../critDamage';
import { useGameStore } from '@/stores/gameStore';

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

  it('stays through a die rolled beside the attack (a feature\'s die added to it or taken off it), which is no attack of its own', () => {
    const { result } = renderHook(() => useLastDamageWasCrit());
    const die: DiceRollBreakdown = { expression: '1d8', rolls: [{ type: 'dice', notation: '1d8', count: 1, sides: 8, results: [5] }], total: 5, formula: '' };
    act(() => { noteRoll({ userId: 'a', kind: 'attack', breakdown: d20(20) }); noteRoll({ userId: 'a', kind: 'attack', breakdown: die }); noteRoll({ userId: 'b', kind: 'attack', breakdown: die }); noteRoll({ userId: 'a', kind: 'damage', breakdown: dmg }); });
    expect(result.current).toBe(true);
  });

  it('ends at the next hit point change of any token, or when the turn moves on', () => {
    const { result } = renderHook(() => useLastDamageWasCrit());
    const unsubscribe = watchCritEnd();
    const token = (current: number) => ({ id: 'ogre', hp: { current, max: 30, temp: 0 } }) as never;
    act(() => useGameStore.setState({ tokens: { ogre: token(30) }, combat: { active: true, round: 1, currentTokenId: 'ogre', combatants: [] } }));
    const crit = () => act(() => { noteRoll({ userId: 'gm', kind: 'attack', breakdown: d20(20) }); noteRoll({ userId: 'gm', kind: 'damage', breakdown: dmg }); });
    crit();
    expect(result.current).toBe(true);
    // Another creature's hit points: the GM applied this crit's damage elsewhere.
    act(() => useGameStore.setState({ tokens: { ogre: token(23) } }));
    expect(result.current).toBe(false);
    crit();
    // Unrelated store changes keep it.
    act(() => useGameStore.setState({ tokens: { ogre: token(23) } }));
    expect(result.current).toBe(true);
    act(() => useGameStore.setState((s) => ({ combat: { ...s.combat, currentTokenId: 'mira' } })));
    expect(result.current).toBe(false);
    crit();
    act(() => useGameStore.setState((s) => ({ combat: { ...s.combat, round: 2 } })));
    expect(result.current).toBe(false);
    unsubscribe();
  });
});
