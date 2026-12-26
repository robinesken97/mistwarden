import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useConcentrationSave } from '../useConcentrationSave';
import type { FifthEditionConcentration } from '@/types/game-systems/fifthEdition';

const web = (startedAt: string): FifthEditionConcentration => ({ spell: 'Web', startedAt });

describe('useConcentrationSave', () => {
  it('drops the result of a save once a new concentration starts', () => {
    let said: (event: unknown) => void = () => {};
    const socket = { on: (_: string, listener: typeof said) => { said = listener; }, off: () => {}, emitConcentrationRoll: () => {}, emitConcentrationDismiss: () => {} };
    const { result, rerender } = renderHook(
      ({ concentration }: { concentration: FifthEditionConcentration | null }) =>
        useConcentrationSave({ socket: socket as never, characterId: 'c1', concentration, mayRoll: true, ownsCharacter: false, mode: 'suggest' }),
      { initialProps: { concentration: web('a') as FifthEditionConcentration | null } },
    );
    act(() => said({ characterId: 'c1', dc: 10, damage: 10, spell: 'Web', total: 3, passed: false }));
    expect(result.current.check?.result).toEqual({ total: 3, passed: false });
    rerender({ concentration: null }); // ended: how it went still shows
    expect(result.current.check?.result).toBeDefined();
    rerender({ concentration: web('b') });
    expect(result.current.check).toBeNull();
    rerender({ concentration: null }); // the new one over: the old result stays gone
    expect(result.current.check).toBeNull();
  });
});
