import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { sheetCore } from '../model/core';
import { useSheetRoll } from '../useSheetRoll';
import { character } from './fixtures';

describe('useSheetRoll', () => {
  it('offers the critical damage after a natural 20 and spends it with the roll', async () => {
    const onRoll = vi.fn(async () => true);
    const onRollForResult = vi.fn(async () => ({ made: true, result: { result: 27, breakdown: { rolls: [{ type: 'dice', sides: 20, results: [20] }] } } as never }));
    const props = { character: character(), onRoll, onRollForResult };
    const core = sheetCore(props, []);
    const { result } = renderHook(() => useSheetRoll(props, core));
    await act(async () => { result.current.rollAttack('1d20+7', 'Longsword Attack'); });
    expect(result.current.critFor).toBe('Longsword');
    await act(async () => { result.current.roll('2d8+4', 'Longsword Damage (slashing, critical)'); });
    expect(result.current.critFor).toBeNull();
  });
});
