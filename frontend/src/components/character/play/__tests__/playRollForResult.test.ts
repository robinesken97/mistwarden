// Added for Mistwarden on 2026-12-12.
/** The play page rolls an attack for its result, so the sheet can tell a natural 20 and offer the critical hit's damage. */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePlayRolls } from '../usePlayRolls';

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

const options = { character: { id: 'char-1', name: 'Aldra' }, user: { id: 'user-1', displayName: 'Robin' }, campaignId: null, joined: false, paused: false };

describe('usePlayRolls rollForResult', () => {
  it('rolls here without a table and gives back the roll, its d20 readable', async () => {
    const { result } = renderHook(() => usePlayRolls(options));
    let answer: Awaited<ReturnType<typeof result.current.rollForResult>> | undefined;
    await act(async () => { answer = await result.current.rollForResult('1d20+5', 'Longsword Attack'); });
    expect(answer!.made).toBe(true);
    expect(answer!.result).toMatchObject({ expression: '1d20+5', purpose: 'Longsword Attack', kind: 'attack' });
    // One d20 kept: what critText reads to tell a natural 20.
    expect(answer!.result!.breakdown.rolls).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'dice', sides: 20 })]));
    expect(result.current.entries).toHaveLength(1);
  });

  it('refuses dice the parser cannot roll, as not made', async () => {
    const { result } = renderHook(() => usePlayRolls(options));
    let answer: Awaited<ReturnType<typeof result.current.rollForResult>> | undefined;
    await act(async () => { answer = await result.current.rollForResult('1d8 slashing', 'Longsword Damage'); });
    expect(answer).toEqual({ made: false, result: null });
  });
});
