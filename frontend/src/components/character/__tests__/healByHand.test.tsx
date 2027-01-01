// Added for Mistwarden on 2027-01-01.
/** A feature's healing with real dice is refused where the server refuses one it rolls itself. */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Character } from '@/types';
import { useSheetActions } from '../useSheetActions';

vi.mock('@/services/api', () => ({ api: { getCharacter: vi.fn(), updateCharacter: vi.fn() } }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/hooks/useFeatureMappings', () => ({
  useFeatureMappingsQuery: () => ({ data: [{ kind: 'feat', owner: '*', name: 'test mend', mapping: { healsTransformedOnly: true } }] }),
}));

const mend = { name: 'Test Mend', description: '', uses: { max: 1, used: 0, recharge: 'short' }, effects: [{ name: 'Test Mend', source: { kind: 'feature', name: 'Test Mend' }, modifiers: [{ kind: 'heal', dice: { count: 1, sides: 8 }, to: 'self', action: 'bonus' }] }] };
const form = (mind: 'own' | 'form') => ({ creatureId: 'rat', name: 'Rat', current: 1, maximum: 5, mind, source: { kind: 'feature', name: 'Test' } });

function ask(isGm: boolean, mind?: 'own' | 'form') {
  const askTotal = vi.fn(async () => null);
  const character = { id: 'c1', userId: 'u', campaignId: 'camp', updatedAt: 'v1', data: { featuresAndTraits: [mend], hp: { maximum: 20, current: 5, temporary: 0, ...(mind && { form: form(mind) }) } } } as unknown as Character;
  const calls: Record<string, unknown> = { isAtTable: () => true, viewForm: vi.fn().mockResolvedValue({ ok: false, error: 'none' }) };
  const socket = new Proxy(calls, { get: (t, k: string) => (t[k] ??= vi.fn()) }) as never;
  const { result } = renderHook(() => useSheetActions({ character, setCharacter: vi.fn(), canEdit: true, isGm, socket, askTotal, campaign: { id: 'camp' } as never }));
  act(() => result.current.sheetProps.live!.healByHand!(0, <span />));
  return { askTotal, problem: result.current.sheetProblem };
}

describe('healing by hand of a feature that heals only while transformed', () => {
  it('is refused to a player who is not transformed, and said', () => {
    const { askTotal, problem } = ask(false);
    expect(askTotal).not.toHaveBeenCalled();
    expect(problem).toBe('Test Mend is used only while transformed');
  });

  it('goes on for the DM with a warning, and in a form of its own mind without one', () => {
    expect(ask(true).askTotal).toHaveBeenCalled();
    const own = ask(false, 'own');
    expect(own.askTotal).toHaveBeenCalled();
    expect(own.problem).toBeNull();
  });

  it('is refused in a form that replaces the mind', () => {
    expect(ask(false, 'form').askTotal).not.toHaveBeenCalled();
  });
});
