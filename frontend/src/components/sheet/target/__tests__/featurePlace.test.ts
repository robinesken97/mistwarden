/** What the list of features asks of the table: the same as an attack is given, and nothing new when a token moves. */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import type { SheetCore } from '../../model/core';
import type { SheetProps } from '../../types';
import { useFeatureAim } from '../useFeatureAim';
import { useAimPlace } from '../useWeaponAim';

const h = vi.hoisted(() => ({ role: 'PLAYER' as string, viewedMap: { id: 'map-1', tokens: [] } as object | null, socket: { requestCombat: () => undefined } as object | undefined, automation: undefined as object | undefined }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => ({ userRole: h.role, viewedMap: h.viewedMap, campaign: { automation: h.automation, memberships: [], characters: [] } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket: h.socket }) }));

const token = (id: string, over: object = {}): Token => ({ id, name: id, position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, conditions: [], metadata: {}, ...over }) as unknown as Token;
const core = { data: {}, mods: { rolled: [], conditions: [] }, heavy: false } as unknown as SheetCore;
const props = (over: object = {}) => ({ character: { id: 'c1' }, ...over }) as unknown as SheetProps;
const tokens = (...list: Token[]) => act(() => useGameStore.getState().setTokens(list));

beforeEach(() => {
  Object.assign(h, { role: 'PLAYER', viewedMap: { id: 'map-1', tokens: [] }, socket: { requestCombat: () => undefined }, automation: undefined });
  useGameStore.getState().clearGameState();
});

describe('what a feature is given of the table', () => {
  it.each<[string, () => void, object?]>([
    ['a player with a token', () => tokens(token('orc'), token('hero', { characterId: 'c1' }))],
    ['the DM, its roll secret', () => { h.role = 'GM'; tokens(token('hero', { characterId: 'c1' })); }, { rollRules: { secret: true } }],
    ['two tokens, the one on the GM layer first', () => tokens(token('ghost', { characterId: 'c1', layer: 'gm' }), token('hero', { characterId: 'c1' }))],
    ['a rider drawn after its mount', () => tokens(token('a', { characterId: 'c1', mountedOn: 'b' }), token('b', { characterId: 'c1' }))],
    ['no token', () => tokens(token('orc'))],
    ['a spectator', () => { h.role = 'SPECTATOR'; tokens(token('hero', { characterId: 'c1' })); }],
    ['no map', () => { h.viewedMap = null; tokens(token('hero', { characterId: 'c1' })); }],
    ['no connection', () => { h.socket = undefined; tokens(token('hero', { characterId: 'c1' })); }],
    ['attacks settled by hand', () => { h.automation = { attacks: 'manual', effects: 'manual', saves: 'manual', damage: 'manual' }; tokens(token('hero', { characterId: 'c1' })); }],
    ['real dice', () => tokens(token('hero', { characterId: 'c1' })), { realDice: true }],
  ])('%s: as an attack has it', (_, arrange, over) => {
    arrange();
    const place = renderHook(() => useFeatureAim(props(over), core).place).result.current;
    const whole = renderHook(() => useAimPlace(props(over), core)).result.current;
    expect(place?.ctx ?? null).toEqual(whole?.ctx ?? null);
  });

  it('is the same while tokens move, and another once its token goes', () => {
    tokens(token('orc'), token('hero', { characterId: 'c1' }));
    let drawn = 0;
    const { result } = renderHook(() => { drawn += 1; return useFeatureAim(props(), core).place; });
    const before = result.current;
    expect(before?.ctx.actorTokenId).toBe('hero');
    act(() => useGameStore.getState().applyTokenMove('orc', { x: 3, y: 0 }));
    act(() => useGameStore.getState().applyTokenMove('hero', { x: 2, y: 0 }));
    expect(drawn).toBe(1);
    act(() => useGameStore.getState().removeToken('hero'));
    expect(result.current).toBeNull();
  });
});
