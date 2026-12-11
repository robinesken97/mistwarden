// Added for Mistwarden on 2026-12-11.
/** Slice 2a through useSheetActions: a cast spends a slot on the sheet as stored and then logs, two clients saving at once both count, and XP gates the level-up. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useSheetActions } from '../useSheetActions';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api: { getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter } }));

const score = { score: 10, modifier: 0 };
const sheet = (over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData => ({
  characterName: 'Test', class: 'Wizard', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 20, current: 20, temporary: 0 },
  spellcasting: { slots: { '3': { total: 2, expended: 0 } } as never },
  ...over,
});
const character = (data: FifthEditionCharacterData, extra: Partial<Character> = {}) => ({ id: 'c1', userId: 'u', campaignId: 'camp', updatedAt: 'v1', data, ...extra }) as unknown as Character;

/** The server: stores what it is sent, answers 409 when the version it is sent is not the stored one. */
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

function setup(opts: { data?: FifthEditionCharacterData; isGm?: boolean; campaign?: Record<string, unknown>; hitDiceBySave?: boolean } = {}) {
  const logLine = vi.fn().mockResolvedValue(true);
  const srv = server(opts.data ?? sheet());
  const setCharacter = vi.fn();
  const hook = renderHook(() => useSheetActions({
    character: character(srv.data()), setCharacter, canEdit: true, isGm: opts.isGm ?? false, logLine, hitDiceBySave: opts.hitDiceBySave,
    campaign: { id: 'camp', ...opts.campaign } as never,
  }));
  return { hook, srv, logLine };
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

beforeEach(() => { mocks.getCharacter.mockReset(); mocks.updateCharacter.mockReset(); });

describe('casting through the sheet actions', () => {
  it('spends the slot, then logs the cast', async () => {
    const { hook, srv, logLine } = setup();
    act(() => hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }));
    await flush();
    expect(srv.data().spellcasting?.slots?.['3']?.expended).toBe(1);
    expect(logLine).toHaveBeenCalledWith('casts Fireball (3rd level)');
  });

  it('only logs when the slot is not to be spent (manual, or declined)', async () => {
    const { hook, srv, logLine } = setup();
    act(() => hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: false }));
    await flush();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(srv.data().spellcasting?.slots?.['3']?.expended).toBe(0);
    expect(logLine).toHaveBeenCalledWith('casts Fireball (3rd level)');
  });

  it('does not log a cast the sheet refuses: the slot was gone meanwhile', async () => {
    const { hook, logLine } = setup({ data: sheet({ spellcasting: { slots: { '3': { total: 2, expended: 2 } } as never } }) });
    act(() => hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }));
    await flush();
    expect(logLine).not.toHaveBeenCalled();
    expect(hook.result.current.sheetProblem).toMatch(/No level 3 spell slot/);
  });

  it('logs a cantrip and a ritual without touching the sheet', async () => {
    const { hook, logLine } = setup();
    act(() => hook.result.current.sheetProps.live!.cast({ name: 'Fire Bolt', spellLevel: 0, slotLevel: null, ritual: false, spend: false }));
    act(() => hook.result.current.sheetProps.live!.cast({ name: 'Detect Magic', spellLevel: 1, slotLevel: null, ritual: true, spend: false }));
    await flush();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(logLine.mock.calls).toEqual([['casts Fire Bolt'], ['casts Detect Magic (ritual)']]);
  });

  it('reads the mode from the campaign, auto without one', () => {
    expect(setup().hook.result.current.sheetProps.live!.slotsOnCast).toBe('auto');
    expect(setup({ campaign: { automation: { slotsOnCast: 'suggest' } } }).hook.result.current.sheetProps.live!.slotsOnCast).toBe('suggest');
    expect(setup({ campaign: { automation: { slotsOnCast: 'manual' } } }).hook.result.current.sheetProps.live!.slotsOnCast).toBe('manual');
  });
});

describe('two clients saving at once', () => {
  it('applies the change again to what is stored now when another client saved first', async () => {
    const { hook, srv } = setup();
    // Another client damages the character between this one's read and its write.
    mocks.getCharacter.mockImplementationOnce(async () => {
      const read = { character: { ...character(srv.data()), updatedAt: 'v1' } };
      srv.bump(sheet({ hp: { maximum: 20, current: 12, temporary: 0 } }));
      return read;
    });
    act(() => hook.result.current.sheetProps.live!.hitPoints('heal', 3));
    await flush();
    expect(srv.data().hp?.current).toBe(15);
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(2);
  });
});

describe('a save that is refused and applied again', () => {
  it('runs the cast line once even when the slot save is retried', async () => {
    const { hook, srv, logLine } = setup();
    mocks.getCharacter.mockImplementationOnce(async () => {
      const read = { character: { ...character(srv.data()), updatedAt: 'v1' } };
      srv.bump(sheet({ hp: { maximum: 20, current: 12, temporary: 0 } }));
      return read;
    });
    act(() => hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }));
    await flush();
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(2);
    expect(logLine).toHaveBeenCalledTimes(1);
  });

  it('says so after the last retry, and logs nothing', async () => {
    const { hook, logLine } = setup();
    mocks.updateCharacter.mockImplementation(async () => { throw Object.assign(new Error('stale'), { response: { status: 409 } }); });
    act(() => hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }));
    await flush();
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(6);
    expect(hook.result.current.sheetProblem).toMatch(/kept changing meanwhile/);
    expect(logLine).not.toHaveBeenCalled();
  });

  it('says when the chat line could not be posted', async () => {
    const { hook, logLine } = setup();
    logLine.mockResolvedValue(false);
    act(() => hook.result.current.sheetProps.live!.cast({ name: 'Fire Bolt', spellLevel: 0, slotLevel: null, ritual: false, spend: false }));
    await flush();
    expect(hook.result.current.sheetProblem).toMatch(/could not be posted to the chat/);
  });
});

describe('leveling by XP', () => {
  const xpSheet = (xp: number) => sheet({ level: 3, experiencePoints: xp });
  const levelUp = (isGm: boolean, xp: number, advancement: string, extra: Record<string, unknown> = {}) => {
    const { hook } = setup({ data: xpSheet(xp), isGm, campaign: { advancement, ...extra } });
    return { disabled: hook.result.current.sheetProps.levelUpDisabled, hint: hook.result.current.sheetProps.levelUpHint, onLevelUp: hook.result.current.sheetProps.onLevelUp };
  };
  it('waits for the XP of the next level for the owner', () => {
    expect(levelUp(false, 2699, 'xp')).toMatchObject({ disabled: true, hint: 'Needs 2,700 XP' });
    expect(levelUp(false, 2700, 'xp')).toMatchObject({ disabled: false, hint: undefined });
  });
  it('is open to the GM at any XP, and to the owner in a milestone campaign', () => {
    expect(levelUp(true, 0, 'xp').disabled).toBe(false);
    expect(levelUp(false, 0, 'milestone').disabled).toBe(false);
  });
  it('still waits for the GM when approval is required', () => {
    expect(levelUp(false, 2700, 'xp', { requireLevelUpApproval: true })).toMatchObject({ disabled: true, hint: 'Waiting for your GM' });
  });
  it('gives only the GM the XP award', () => {
    expect(setup({ isGm: true }).hook.result.current.sheetProps.live!.awardXp).toBeTypeOf('function');
    expect(setup({ isGm: false }).hook.result.current.sheetProps.live!.awardXp).toBeUndefined();
  });
});

describe('spending a hit die by a saved change (the play page)', () => {
  const pools = () => sheet({ hitDice: [{ class: 'Wizard', die: 'd6', maximum: 3, remaining: 1 }] });

  it('takes one die from the sheet as stored now, and refuses when none is left', async () => {
    const { hook, srv } = setup({ data: pools(), hitDiceBySave: true });
    act(() => hook.result.current.sheetProps.onSpendHitDie!(0));
    await flush();
    expect(srv.data().hitDice?.[0].remaining).toBe(0);
    act(() => hook.result.current.sheetProps.onSpendHitDie!(0));
    await flush();
    expect(srv.data().hitDice?.[0].remaining).toBe(0);
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(1);
  });

  it('is the table\'s socket emit otherwise', () => {
    const spend = vi.fn();
    const hook = renderHook(() => useSheetActions({ character: character(pools()), setCharacter: vi.fn(), canEdit: true, isGm: false, spendHitDie: spend }));
    hook.result.current.sheetProps.onSpendHitDie!(0);
    expect(spend).toHaveBeenCalledWith(0);
  });
});
