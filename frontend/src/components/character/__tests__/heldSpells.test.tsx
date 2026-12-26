// Added for Mistwarden on 2026-12-26.
/** A spell held until it goes off, as the sheet's cast ends it (useSheetActions endHeld), and who may pass a long casting over. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import type { Character } from '@/types';
import type { TurnEconomy } from '@/types/economy';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import { useGameStore } from '@/stores/gameStore';
import { useSheetActions } from '../useSheetActions';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api: mocks }));

const data = {
  characterName: 'Test', level: 9, proficiencyBonus: 4, stats: {}, hp: { maximum: 20, current: 20, temporary: 0 },
  concentration: { spell: 'Slow Rite', librarySpellId: 'lib-rite', holding: 'casting' },
  spellcasting: { slots: { '1': { total: 4, expended: 0 } } },
} as unknown as FifthEditionCharacterData;

function setup({ economy = {}, gm = false, automation, turn = 't' }: { economy?: Partial<TurnEconomy>; gm?: boolean; automation?: Record<string, string>; turn?: string } = {}) {
  let stored = { id: 'c1', userId: 'u', campaignId: 'camp', updatedAt: 'v1', gameSystem: 'FIFTH_EDITION', data } as unknown as Character;
  const opened = stored;
  const lines: string[] = [];
  mocks.getCharacter.mockImplementation(async () => ({ character: stored }));
  mocks.updateCharacter.mockImplementation(async (_id: string, body: { data: FifthEditionCharacterData }) => { stored = { ...stored, data: body.data } as unknown as Character; return { character: stored }; });
  useGameStore.setState((s) => ({ combat: { ...s.combat, active: true, currentTokenId: turn, combatants: [{ tokenId: 't', characterId: 'c1', economy: { action: false, bonus: false, reaction: false, movementFt: 0, ...economy } }] as never } }));
  const setEconomy = vi.fn(async () => ({ ok: true }));
  const socket = { setEconomy, emitEffectApply: vi.fn(async () => ({ ok: true, applied: [], pending: [] })), emitDeathSaveProposalsRequest: vi.fn(), on: vi.fn(), off: vi.fn() };
  const hook = renderHook(() => {
    const [held, setCharacter] = useState(opened);
    return useSheetActions({ character: held, setCharacter, canEdit: true, isGm: gm, ownsCharacter: true, campaign: { id: 'camp', automation } as never, logLine: async (text) => { lines.push(text); return true; }, rollTotal: async () => 7, socket: socket as never });
  });
  const live = () => hook.result.current.sheetProps.live!;
  const cast = (over: Partial<CastRequest> = {}) => act(async () => { await live().cast({ id: 'lib-rite', name: 'My Rite', spellLevel: 1, slotLevel: 1, ritual: false, spend: true, ...over }); });
  return { live, cast, setEconomy, lines };
}
const casting = (more: object = {}) => ({ casting: { spell: { id: 'lib-rite', name: 'Slow Rite', slotLevel: 1, ...more }, rounds: 10, done: 10, at: 1 } });

beforeEach(() => { vi.clearAllMocks(); useGameStore.getState().clearGameState(); });

describe('a held spell the sheet names otherwise', () => {
  it('is held no more once its long casting is cast, and no concentration is said to have ended', async () => {
    const { cast, setEconomy, lines } = setup({ economy: casting() });
    await cast({ concentration: { spell: 'My Rite', librarySpellId: 'lib-rite' } });
    expect(setEconomy).toHaveBeenCalledWith({ tokenId: 't', patch: { casting: null } });
    expect(lines.filter((line) => line.includes('ends concentration'))).toEqual([]);
  });

  it('is held no more once it is let go', async () => {
    const { cast, setEconomy } = setup({ economy: { readied: { trigger: 'x', released: true, spell: { id: 'lib-rite', name: 'Slow Rite', slotLevel: 1 } } } });
    await cast({ spend: false });
    expect(setEconomy).toHaveBeenCalledWith({ tokenId: 't', patch: { readied: null } });
  });

  it('stays where another spell is cast, or the ritual was begun', async () => {
    const other = setup({ economy: casting() });
    await other.cast({ id: 'lib-other', name: 'Slow Rite' });
    expect(other.setEconomy).not.toHaveBeenCalled();
    const ritual = setup({ economy: casting({ ritual: true }) });
    await ritual.cast();
    expect(ritual.setEconomy).not.toHaveBeenCalled();
  });
});

describe('a long casting passed over', () => {
  it('is for the DM and on Suggest, on another creature\'s turn too, and not for a player on Auto', () => {
    const auto = { standardActions: 'auto' };
    expect(setup({ automation: auto }).live()).not.toHaveProperty('castAnyway');
    expect(setup({ automation: auto }).live().castLong).toBeDefined();
    expect(setup({ automation: auto, gm: true }).live().castAnyway).toEqual({ ownTurn: true });
    expect(setup().live().castAnyway).toEqual({ ownTurn: true });
    expect(setup({ turn: 'other' }).live().castAnyway).toEqual({ ownTurn: false });
  });
});
