// Added for Mistwarden on 2026-12-12.
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { EffectView } from '@/types/effects';
import { useGameStore, useEffectsOfCharacter, useEffectsOfToken } from '../gameStore';

const row = (id: string, target: { targetCharacterId?: string; targetTokenId?: string }): EffectView => ({
  id, ...target, remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name: id, source: { kind: 'spell', name: id }, modifiers: [] },
});

beforeEach(() => useGameStore.getState().clearGameState());

describe('the table effects in the store', () => {
  it('replaces the list whole, and clears it with the rest of the session', () => {
    useGameStore.getState().setEffects([row('a', { targetTokenId: 't1' })]);
    expect(useGameStore.getState().effects).toHaveLength(1);
    useGameStore.getState().setEffects([]);
    expect(useGameStore.getState().effects).toEqual([]);
    useGameStore.getState().setEffects([row('a', { targetTokenId: 't1' })]);
    useGameStore.getState().clearGameState();
    expect(useGameStore.getState().effects).toEqual([]);
  });

  it('reads the effects of a character, and none for no character', () => {
    useGameStore.getState().setEffects([row('a', { targetCharacterId: 'c1' }), row('b', { targetCharacterId: 'c2' }), row('c', { targetTokenId: 't1' })]);
    expect(renderHook(() => useEffectsOfCharacter('c1')).result.current.map((e) => e.id)).toEqual(['a']);
    expect(renderHook(() => useEffectsOfCharacter(null)).result.current).toEqual([]);
  });

  it('reads the effects of what a token stands for: its character, or itself where it has none', () => {
    useGameStore.getState().setEffects([row('a', { targetCharacterId: 'c1' }), row('c', { targetTokenId: 't1' }), row('d', { targetTokenId: 't2' })]);
    expect(renderHook(() => useEffectsOfToken({ id: 't9', characterId: 'c1' })).result.current.map((e) => e.id)).toEqual(['a']);
    expect(renderHook(() => useEffectsOfToken({ id: 't1', characterId: null })).result.current.map((e) => e.id)).toEqual(['c']);
    expect(renderHook(() => useEffectsOfToken(null)).result.current).toEqual([]);
  });
});
