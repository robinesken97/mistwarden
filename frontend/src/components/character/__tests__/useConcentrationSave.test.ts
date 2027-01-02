import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { concentrationSaveRoll, useConcentrationSave } from '../useConcentrationSave';
import type { FifthEditionCharacterData, FifthEditionConcentration } from '@/types/game-systems/fifthEdition';

const web = (startedAt: string): FifthEditionConcentration => ({ spell: 'Web', startedAt });

describe('concentrationSaveRoll (real dice, off the table)', () => {
  const sheet = (disadvantage?: true) => ({
    stats: { constitution: { score: 10, modifier: 0 } }, concentration: { ...web('a'), pendingSaves: [{ dc: 10, damage: 4, ...(disadvantage && { disadvantage }) }] },
    featuresAndTraits: [{ name: 'Test Focus', description: '', effects: [{ name: 'Test Focus', source: { kind: 'feature', name: 'Test Focus' }, modifiers: [{ kind: 'roll', on: { kind: 'save', ability: 'con' }, mode: 'adv', when: ['toConcentrate'] }] }] }],
  }) as unknown as FifthEditionCharacterData;
  const d20 = (...args: Parameters<typeof concentrationSaveRoll>) => concentrationSaveRoll(...args).expression.split('+')[0];

  it('counts what a feature gives, and what the damage takes', () => {
    expect(d20(sheet(), 'normal', 'FIFTH_EDITION')).toBe('2d20kh1');
    expect(d20(sheet(true), 'normal', 'FIFTH_EDITION')).toBe('1d20');
    expect(d20(sheet(true), 'advantage', 'FIFTH_EDITION')).toBe('1d20');
    expect(d20(sheet(true), 'normal', 'FIFTH_EDITION', { automation: { conditionsOnRolls: 'manual' } })).toBe('2d20kl1');
    expect(d20(sheet(), 'normal', 'FIFTH_EDITION', { automation: { conditionsOnRolls: 'suggest' } })).toBe('1d20');
  });
});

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

  it('shows the failed save the sheet offers, after a reload too, and keeps the spell on the server', () => {
    const socket = { on: () => {}, off: () => {}, emitConcentrationRoll: () => {}, emitConcentrationDismiss: vi.fn() };
    const offered = { ...web('a'), pendingSaves: [{ dc: 10, damage: 10, total: 3 }, { dc: 11, damage: 22 }] };
    const { result } = renderHook(() => useConcentrationSave({ socket: socket as never, characterId: 'c1', concentration: offered, mayRoll: true, ownsCharacter: true, mode: 'suggest' }));
    expect(result.current.check).toEqual({ spell: 'Web', dc: 10, damage: 10, result: { total: 3, passed: false }, offer: true });
    expect(result.current.roll).toBeUndefined(); // the offer is answered before the next save
    result.current.dismiss();
    expect(socket.emitConcentrationDismiss).toHaveBeenCalledWith({ characterId: 'c1', offer: true });
  });

  it('keeps no failed result of its own where the spell stays: the sheet offers it', () => {
    let said: (event: unknown) => void = () => {};
    const socket = { on: (_: string, listener: typeof said) => { said = listener; }, off: () => {}, emitConcentrationRoll: () => {}, emitConcentrationDismiss: () => {} };
    const { result } = renderHook(() => useConcentrationSave({ socket: socket as never, characterId: 'c1', concentration: web('a'), mayRoll: true, ownsCharacter: false, mode: 'suggest' }));
    act(() => said({ characterId: 'c1', dc: 10, damage: 10, spell: 'Web', total: 3, passed: false, ended: false }));
    expect(result.current.check).toBeNull();
  });

  it('rolls an owed save by itself once the sheet shows, and not while it is put aside', () => {
    const socket = { on: () => {}, off: () => {}, emitConcentrationRoll: vi.fn(), emitConcentrationDismiss: () => {} };
    let open = false;
    const listeners = new Set<() => void>();
    const shown = { now: () => open, on: (changed: () => void) => { listeners.add(changed); return () => { listeners.delete(changed); }; } };
    const owed = { ...web('a'), pendingSaves: [{ dc: 10, damage: 10 }] };
    const { unmount } = renderHook(() => useConcentrationSave({ socket: socket as never, characterId: 'c1', concentration: owed, mayRoll: true, ownsCharacter: true, shown, mode: 'auto' }));
    expect(socket.emitConcentrationRoll).not.toHaveBeenCalled();
    open = true;
    listeners.forEach((changed) => changed());
    expect(socket.emitConcentrationRoll).toHaveBeenCalledOnce();
    // Away and back again: the same save is asked for once.
    listeners.forEach((changed) => changed());
    expect(socket.emitConcentrationRoll).toHaveBeenCalledOnce();
    unmount();
    expect(listeners.size).toBe(0);
  });
});
