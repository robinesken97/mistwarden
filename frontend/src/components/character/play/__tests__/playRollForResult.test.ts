// Added for Mistwarden on 2026-12-12.
/** The play page rolls an attack for its result, so the sheet can tell a natural 20 and offer the critical hit's damage. */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePlayRolls } from '../usePlayRolls';
import { damageByType } from '@/utils/rules/effects';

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

  it('keeps what the bonus is made of in its own log, where it is known', async () => {
    const termsOf = (expression: string) => (expression === '1d20+5' ? { terms: [{ label: 'Wisdom', amount: 5, kind: 'ability' as const, key: 'wisdom' }] } : {});
    const { result } = renderHook(() => usePlayRolls({ ...options, termsOf }));
    await act(async () => { await result.current.roll('1d20+5', 'Wisdom Save'); await result.current.roll('1d20+6', 'Wisdom Save'); });
    const terms = (expression: string) => result.current.entries.flatMap((e) => (e.kind === 'roll' && e.roll.expression === expression && e.roll.purpose === 'Wisdom Save' ? [e.roll.terms?.[0].label ?? null] : []));
    expect(terms('1d20+5')).toEqual(['Wisdom']);
    expect(terms('1d20+6')).toEqual([null]);
  });

  it('refuses dice the parser cannot roll, as not made', async () => {
    const { result } = renderHook(() => usePlayRolls(options));
    let answer: Awaited<ReturnType<typeof result.current.rollForResult>> | undefined;
    await act(async () => { answer = await result.current.rollForResult('1d8 slashing', 'Longsword Damage'); });
    expect(answer).toEqual({ made: false, result: null });
  });
});

describe('a damage roll made here (paused, or without a table)', () => {
  const parts = [{ expression: '1d8+4', type: 'piercing' as const }, { expression: '1d4', type: 'radiant' as const }];
  const PURPOSE = 'Longbow Damage (piercing, radiant, Divine Favor +1d4)';

  it('keeps its typed parts as the server does, from a click and from a cast', async () => {
    const { result } = renderHook(() => usePlayRolls({ ...options, campaignId: 'camp-1', paused: true }));
    await act(async () => { await result.current.roll('1d8+4+1d4', PURPOSE, parts); });
    await act(async () => { await result.current.rollTotal('1d8+4+1d4', PURPOSE, parts); });
    expect(result.current.entries).toHaveLength(2);
    for (const entry of result.current.entries) {
      const roll = entry.kind === 'roll' ? entry.roll : null;
      const typed = damageByType(roll!)!;
      expect(typed.map((p) => p.type)).toEqual(['piercing', 'radiant']);
      expect(typed[0].amount + typed[1].amount).toBe(roll!.result);
    }
  });

  it('drops parts that are not the expression', async () => {
    const { result } = renderHook(() => usePlayRolls(options));
    await act(async () => { await result.current.roll('1d8+4+1d4', PURPOSE, parts.slice(1)); });
    const [entry] = result.current.entries;
    expect(entry.kind === 'roll' && entry.roll.breakdown).not.toHaveProperty('parts');
  });
});
