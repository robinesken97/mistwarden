// Added for Mistwarden on 2026-12-12.
/** Preparing a spell through useSheetActions: fetched fresh, applied, saved with the version, and applied again on a conflict. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useSheetActions } from '../useSheetActions';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api: { getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter } }));

const score = { score: 10, modifier: 0 };
const spell = (name: string, over: Record<string, unknown> = {}) => ({ name, level: 1, prepared: false, ritual: false, concentration: false, ...over });
const many = (): FifthEditionCharacterData => {
  const data = sheet();
  return { ...data, spellcasting: { spells: Array.from({ length: 8 }, (_, i) => spell(`Spell ${i}`)) } } as unknown as FifthEditionCharacterData;
};
const sheet = (): FifthEditionCharacterData => ({
  characterName: 'Test', class: 'Wizard', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 20, current: 20, temporary: 0 }, classes: [{ name: 'Wizard', level: 3 }],
  spellcasting: { spells: [spell('Shield'), spell('Sleep'), spell('Fire Bolt', { level: 0 })] },
}) as unknown as FifthEditionCharacterData;
const character = (data: FifthEditionCharacterData) => ({ id: 'c1', userId: 'u', campaignId: 'camp', updatedAt: 'v1', data }) as unknown as Character;

function server(initial: FifthEditionCharacterData) {
  let stored = character(initial);
  let version = 1;
  mocks.getCharacter.mockImplementation(async () => ({ character: { ...stored, updatedAt: `v${version}` } }));
  mocks.updateCharacter.mockImplementation(async (_id: string, body: { data: FifthEditionCharacterData; updatedAt: string }) => {
    if (body.updatedAt !== `v${version}`) throw Object.assign(new Error('stale'), { response: { status: 409 } });
    version += 1;
    stored = { ...stored, data: body.data };
    return { character: { ...stored, updatedAt: `v${version}` } };
  });
  return { data: () => stored.data as FifthEditionCharacterData, bump: (data: FifthEditionCharacterData) => { stored = { ...stored, data }; version += 1; } };
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const setup = (initial: FifthEditionCharacterData = sheet()) => {
  const srv = server(initial);
  const hook = renderHook(() => {
    const [held, setCharacter] = useState(() => character(srv.data()));
    return useSheetActions({ character: held, setCharacter, canEdit: true, isGm: false, logLine: vi.fn(), ownsCharacter: true, campaign: { id: 'camp' } as never });
  });
  return { hook, srv };
};
const prepared = (srv: ReturnType<typeof server>) => srv.data().spellcasting?.spells?.map((s) => s.prepared);

beforeEach(() => { mocks.getCharacter.mockReset(); mocks.updateCharacter.mockReset(); });

describe('setPrepared', () => {
  it('saves the one spell, with the version it read', async () => {
    const { hook, srv } = setup();
    act(() => hook.result.current.sheetProps.live!.setPrepared(1, 'Sleep', true));
    await flush();
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(1);
    expect(mocks.updateCharacter.mock.calls[0][1].updatedAt).toBe('v1');
    expect(prepared(srv)).toEqual([false, true, false]);
  });

  it('applies the tap again to what is stored after a conflict, so both changes count and the tap is not undone', async () => {
    const { hook, srv } = setup();
    // Another client saves between the read and the write.
    mocks.updateCharacter.mockImplementationOnce(async () => {
      srv.bump({ ...sheet(), spellcasting: { spells: [spell('Shield', { prepared: true }), spell('Sleep'), spell('Fire Bolt', { level: 0 })] } as never });
      throw Object.assign(new Error('stale'), { response: { status: 409 } });
    });
    act(() => hook.result.current.sheetProps.live!.setPrepared(1, 'Sleep', true));
    await flush();
    expect(prepared(srv)).toEqual([true, true, false]);
  });

  it('writes nothing for a tap that finds the list changed, and never writes flags on its own', async () => {
    const { hook, srv } = setup();
    act(() => hook.result.current.sheetProps.live!.setPrepared(1, 'Shield', true));
    await flush();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(hook.result.current.sheetProblem).toMatch(/changed meanwhile/);
    expect(prepared(srv)).toEqual([false, false, false]);
  });

  it('keeps six taps made in a row, each applied to what the one before saved', async () => {
    const { hook, srv } = setup(many());
    act(() => { for (let i = 0; i < 6; i++) hook.result.current.sheetProps.live!.setPrepared(i, `Spell ${i}`, true); });
    await flush();
    await flush();
    expect(prepared(srv)).toEqual([true, true, true, true, true, true, false, false]);
  });

  it('keeps six rapid taps when another client saves in the middle, whose change is kept too', async () => {
    const { hook, srv } = setup(many());
    // The first save finds the sheet changed by someone else (their spell 7 is prepared) and is applied again.
    mocks.updateCharacter.mockImplementationOnce(async () => {
      const other = many();
      (other.spellcasting!.spells as Array<{ prepared: boolean }>)[7].prepared = true;
      srv.bump(other);
      throw Object.assign(new Error('stale'), { response: { status: 409 } });
    });
    act(() => { for (let i = 0; i < 6; i++) hook.result.current.sheetProps.live!.setPrepared(i, `Spell ${i}`, true); });
    await flush();
    await flush();
    await flush();
    expect(prepared(srv)).toEqual([true, true, true, true, true, true, false, true]);
  });
});
