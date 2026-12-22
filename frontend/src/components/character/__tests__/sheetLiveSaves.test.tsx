// Added for Mistwarden on 2026-12-11.
/** Slice 2a through useSheetActions: a cast spends a slot on the sheet as stored and then logs, two clients saving at once both count, and XP gates the level-up. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useSheetActions } from '../useSheetActions';
import { castsThisTurn, dispelCastLeft, forgetCasts } from '@/utils/spellTurn';
import { useGameStore } from '@/stores/gameStore';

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

function setup(opts: { data?: FifthEditionCharacterData; isGm?: boolean; campaign?: Record<string, unknown>; hitDiceBySave?: boolean; rollTotal?: (expression: string, purpose: string) => Promise<number | null> } = {}) {
  const logLine = vi.fn().mockResolvedValue(true);
  const srv = server(opts.data ?? sheet());
  const setCharacter = vi.fn();
  const hook = renderHook(() => useSheetActions({
    character: character(srv.data()), setCharacter, canEdit: true, isGm: opts.isGm ?? false, logLine, hitDiceBySave: opts.hitDiceBySave, rollTotal: opts.rollTotal,
    campaign: { id: 'camp', ...opts.campaign } as never,
  }));
  return { hook, srv, logLine };
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

beforeEach(() => { mocks.getCharacter.mockReset(); mocks.updateCharacter.mockReset(); });

describe('casting through the sheet actions', () => {
  it('spends the slot, then logs the cast', async () => {
    const { hook, srv, logLine } = setup();
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }); });
    await flush();
    expect(srv.data().spellcasting?.slots?.['3']?.expended).toBe(1);
    expect(logLine).toHaveBeenCalledWith('casts Fireball (3rd level)');
  });

  it('only logs when the slot is not to be spent (manual, or declined)', async () => {
    const { hook, srv, logLine } = setup();
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: false }); });
    await flush();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(srv.data().spellcasting?.slots?.['3']?.expended).toBe(0);
    expect(logLine).toHaveBeenCalledWith('casts Fireball (3rd level)');
  });

  it('does not log a cast the sheet refuses: the slot was gone meanwhile', async () => {
    const { hook, logLine } = setup({ data: sheet({ spellcasting: { slots: { '3': { total: 2, expended: 2 } } as never } }) });
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }); });
    await flush();
    expect(logLine).not.toHaveBeenCalled();
    expect(hook.result.current.sheetProblem).toMatch(/No level 3 spell slot/);
  });

  it('Blessed Healer: heals the caster by its terms, in a line of its own, only when the heal is said to go to another creature', async () => {
    const heal = { expression: '2d8+3+4', purpose: 'Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4)', terms: [], selfTerms: [{ label: 'Blessed Healer', amount: 4 }] };
    const { hook, srv, logLine } = setup({ data: sheet({ hp: { maximum: 20, current: 10, temporary: 0 } }), rollTotal: async () => 18 });
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Cure Wounds', spellLevel: 1, slotLevel: 2, ritual: false, spend: false, heal }); });
    await flush();
    expect(srv.data().hp?.current).toBe(10);
    expect(logLine.mock.calls).toEqual([['casts Cure Wounds (2nd level) · heals 2d8+3+4 = 18']]);
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Cure Wounds', spellLevel: 1, slotLevel: 2, ritual: false, spend: false, heal: { ...heal, healsOther: true } }); });
    await flush();
    expect(srv.data().hp?.current).toBe(14);
    expect(logLine).toHaveBeenLastCalledWith('regains 4 HP (Blessed Healer)');
  });

  it('neither rolls nor logs a heal the server rolled, and still gives the caster Blessed Healer\'s own', async () => {
    const heal = { expression: '2d8+7', purpose: 'Cure Wounds Healing', terms: [], selfTerms: [{ label: 'Blessed Healer', amount: 4 }], healsOther: true, onServer: true };
    const rollTotal = vi.fn(async () => 18);
    const { hook, srv, logLine } = setup({ data: sheet({ hp: { maximum: 20, current: 10, temporary: 0 } }), rollTotal });
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Cure Wounds', spellLevel: 1, slotLevel: 2, ritual: false, spend: false, heal, onServer: true }); });
    await flush();
    expect(rollTotal).not.toHaveBeenCalled();
    expect(srv.data().hp?.current).toBe(14);
    expect(logLine.mock.calls).toEqual([['casts Cure Wounds (2nd level)'], ['regains 4 HP (Blessed Healer)']]);
  });

  it('logs a cantrip and a ritual without touching the sheet', async () => {
    const { hook, logLine } = setup();
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fire Bolt', spellLevel: 0, slotLevel: null, ritual: false, spend: false }); });
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Detect Magic', spellLevel: 1, slotLevel: null, ritual: true, spend: false }); });
    await flush();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(logLine.mock.calls).toEqual([['casts Fire Bolt'], ['casts Detect Magic (ritual, 10 minutes longer)']]);
  });

  it('Metamagic: spends its sorcery points with the slot and names the option; too few refuse the cast', async () => {
    const font = (used: number) => [{ name: 'Font of Magic', description: '', pool: { max: 5, used, recharge: 'long' as const } }];
    const { hook, srv, logLine } = setup({ data: sheet({ featuresAndTraits: font(0) as never }) });
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, metamagic: ['Twinned Spell'] }); });
    await flush();
    expect(srv.data().spellcasting?.slots?.['3']?.expended).toBe(1);
    expect((srv.data().featuresAndTraits as Array<{ pool: { used: number } }>)[0].pool.used).toBe(3);
    expect(logLine).toHaveBeenCalledWith('casts Fireball (3rd level, Twinned Spell)');
    const short = setup({ data: sheet({ featuresAndTraits: font(4) as never }) });
    act(() => { void short.hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, metamagic: ['Heightened Spell'] }); });
    await flush();
    expect(short.logLine).not.toHaveBeenCalled();
    expect(short.srv.data().spellcasting?.slots?.['3']?.expended).toBe(0);
    expect(short.hook.result.current.sheetProblem).toMatch(/1 left, and this costs 3/);
  });

  it('a cast refused for too few sorcery points is not counted on the turn', async () => {
    forgetCasts();
    const before = useGameStore.getState().combat;
    useGameStore.setState({ combat: { ...before, active: true, round: 1, currentTokenId: 'tok', combatants: [{ tokenId: 'tok', name: 'Test', characterId: 'c1' }] } } as never);
    try {
      const { hook } = setup({ data: sheet({ featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 5, recharge: 'long' } }] as never }) });
      act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, metamagic: ['Quickened Spell'], cost: 'bonus' }); });
      await flush();
      expect(castsThisTurn('c1', '1:tok')).toEqual([]);
      act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }); });
      await flush();
      expect(castsThisTurn('c1', '1:tok')).toHaveLength(1);
    } finally {
      useGameStore.setState({ combat: before });
    }
  });

  it('Overchannel counts its use in the same change as its damage: a damage that cannot be saved counts nothing', async () => {
    const { hook, srv } = setup({ data: sheet({ hp: { maximum: 60, current: 60, temporary: 0 }, overchannelUsed: 1 }), rollTotal: async () => 20 });
    // The cast's own change saves; the next one (the use and its damage) is refused by the server.
    mocks.updateCharacter.mockImplementationOnce(mocks.updateCharacter.getMockImplementation()!).mockRejectedValueOnce(new Error('down'));
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, overchannel: true, damage: { expression: '8d6', purpose: 'Fireball damage' } }); });
    await flush();
    expect(srv.data().overchannelUsed).toBe(1);
    expect(srv.data().hp?.current).toBe(60);
    expect(hook.result.current.sheetProblem).toBe('down');
  });

  it('Metamagic and Overchannel by hand (the slot not spent): nothing is spent or counted, the line names them', async () => {
    const { hook, srv, logLine } = setup({ data: sheet({ featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 5, recharge: 'long' } }] as never }) });
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: false, metamagic: ['Heightened Spell'], overchannel: true }); });
    await flush();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(srv.data().overchannelUsed).toBeUndefined();
    expect(logLine).toHaveBeenCalledWith('casts Fireball (3rd level, Heightened Spell, Overchannel)');
  });

  it('Overchannel: the damage at its most; from the second use the caster takes necrotic damage no resistance reduces', async () => {
    const rolls: string[] = [];
    const { hook, srv, logLine } = setup({ data: sheet({ hp: { maximum: 60, current: 60, temporary: 0 } }), rollTotal: async (expression) => { rolls.push(expression); return expression === '48' ? 48 : 20; } });
    const cast = () => hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, overchannel: true, damage: { expression: '8d6', purpose: 'Fireball damage' } });
    act(() => { void cast(); });
    await flush();
    expect(rolls).toEqual(['48']);
    expect(srv.data().overchannelUsed).toBe(1);
    expect(srv.data().hp?.current).toBe(60);
    expect(logLine).toHaveBeenLastCalledWith('casts Fireball (3rd level, Overchannel) · 48 = 48');
    act(() => { void cast(); });
    await flush();
    expect(rolls).toEqual(['48', '48', '6d12']);
    expect(srv.data().overchannelUsed).toBe(2);
    expect(srv.data().hp?.current).toBe(40);
    expect(logLine).toHaveBeenLastCalledWith('uses Overchannel (takes 20 necrotic damage) · 6d12 = 20');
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
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }); });
    await flush();
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(2);
    expect(logLine).toHaveBeenCalledTimes(1);
  });

  it('says so after the last retry, and logs nothing', async () => {
    const { hook, logLine } = setup();
    mocks.updateCharacter.mockImplementation(async () => { throw Object.assign(new Error('stale'), { response: { status: 409 } }); });
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }); });
    await flush();
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(6);
    expect(hook.result.current.sheetProblem).toMatch(/kept changing meanwhile/);
    expect(logLine).not.toHaveBeenCalled();
  });

  it('says when the chat line could not be posted', async () => {
    const { hook, logLine } = setup();
    logLine.mockResolvedValue(false);
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fire Bolt', spellLevel: 0, slotLevel: null, ritual: false, spend: false }); });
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
  it('is open to the DM at any XP, and to the owner in a milestone campaign', () => {
    expect(levelUp(true, 0, 'xp').disabled).toBe(false);
    expect(levelUp(false, 0, 'milestone').disabled).toBe(false);
  });
  it('still waits for the DM when approval is required', () => {
    expect(levelUp(false, 2700, 'xp', { requireLevelUpApproval: true })).toMatchObject({ disabled: true, hint: 'Waiting for your DM' });
  });
  it('gives only the DM the XP award', () => {
    expect(setup({ isGm: true }).hook.result.current.sheetProps.live!.awardXp).toBeTypeOf('function');
    expect(setup({ isGm: false }).hook.result.current.sheetProps.live!.awardXp).toBeUndefined();
  });
});

describe('spending a hit die by a saved change (the play page off the table)', () => {
  const pools = (current = 4) => sheet({ hp: { current, maximum: 10, temporary: 0 }, hitDice: [{ class: 'Wizard', die: 'd6', maximum: 3, remaining: 1 }] } as Partial<FifthEditionCharacterData>);
  const roll = { expression: 'd6+0', purpose: 'Spend a Hit Die (Wizard)' };

  it('rolls the die on the page, then takes it and heals its total, and refuses when none is left', async () => {
    const rollTotal = vi.fn().mockResolvedValue(5);
    const { hook, srv } = setup({ data: pools(), hitDiceBySave: true, rollTotal });
    act(() => { void hook.result.current.sheetProps.onSpendHitDie!(0, roll); });
    await flush();
    expect(rollTotal).toHaveBeenCalledWith('d6+0', 'Spend a Hit Die (Wizard)');
    expect(srv.data().hitDice?.[0].remaining).toBe(0);
    expect(srv.data().hp?.current).toBe(9);
    act(() => { void hook.result.current.sheetProps.onSpendHitDie!(0, roll); });
    await flush();
    expect(srv.data().hitDice?.[0].remaining).toBe(0);
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(1);
  });

  it('heals no further than the maximum', async () => {
    const { hook, srv } = setup({ data: pools(8), hitDiceBySave: true, rollTotal: vi.fn().mockResolvedValue(6) });
    act(() => { void hook.result.current.sheetProps.onSpendHitDie!(0, roll); });
    await flush();
    expect(srv.data().hp?.current).toBe(10);
  });

  it('keeps the die when the roll is not made', async () => {
    const { hook, srv } = setup({ data: pools(), hitDiceBySave: true, rollTotal: vi.fn().mockResolvedValue(null) });
    act(() => { void hook.result.current.sheetProps.onSpendHitDie!(0, roll); });
    await flush();
    expect(srv.data().hitDice?.[0].remaining).toBe(1);
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
  });

  it('is the table\'s spend wherever there is one, the play page at its table included', () => {
    const spend = vi.fn();
    for (const hitDiceBySave of [false, true]) {
      const hook = renderHook(() => useSheetActions({ character: character(pools()), setCharacter: vi.fn(), canEdit: true, isGm: false, spendHitDie: spend, hitDiceBySave, rollTotal: vi.fn() }));
      hook.result.current.sheetProps.onSpendHitDie!(0, roll);
    }
    expect(spend).toHaveBeenCalledTimes(2);
    expect(spend).toHaveBeenCalledWith(0, roll);
  });
});

describe('logic audit 2026-12-14: one charge per cast, and counts from two devices', () => {
  it('a Dispel Magic cast from the list with its slot spent is noted for the effect row\'s Dispel; another spell is not', async () => {
    forgetCasts();
    const { hook } = setup();
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }); });
    await flush();
    expect(dispelCastLeft('c1')).toBeNull();
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Dispel Magic', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }); });
    await flush();
    expect(dispelCastLeft('c1')).toBe(3);
  });

  it('a feature use set on this device counts on top of one another device made meanwhile', async () => {
    const shown = sheet({ featuresAndTraits: [{ name: 'Second Wind', description: '', uses: { max: 3, used: 0, recharge: 'short' } }] as never });
    const { hook, srv } = setup({ data: shown });
    // Another device spent one; this one still shows 0 used and taps to 1.
    srv.bump(sheet({ featuresAndTraits: [{ name: 'Second Wind', description: '', uses: { max: 3, used: 1, recharge: 'short' } }] as never }));
    act(() => hook.result.current.sheetProps.onSetFeatureUses!(0, 'Second Wind', 1));
    await flush();
    expect((srv.data().featuresAndTraits as Array<{ uses?: { used: number } }>)[0].uses?.used).toBe(2);
  });

  it('item charges set on this device count on top of a spend made meanwhile on another', async () => {
    const wand = (used: number) => sheet({ inventory: [{ name: 'Wand of Fire', quantity: 1, charges: { max: 7, used, recharge: 'dawn' } }] as never });
    const { hook, srv } = setup({ data: wand(0) });
    srv.bump(wand(2));
    act(() => hook.result.current.sheetProps.live!.setCharges(0, 'Wand of Fire', 1));
    await flush();
    expect(srv.data().inventory?.[0].charges?.used).toBe(3);
  });
});
