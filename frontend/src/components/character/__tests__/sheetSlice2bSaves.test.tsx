// Added for Mistwarden on 2026-12-11.
/** Slice 2b through useSheetActions: concentration in its three modes, a cast's damage in the log line, a CON save after damage, charges, potions, Arcane Recovery. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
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
  spellcasting: { slots: { '1': { total: 4, expended: 3 }, '2': { total: 3, expended: 2 }, '3': { total: 3, expended: 0 } } as never },
  classes: [{ name: 'Wizard', level: 3 }],
  featuresAndTraits: [{ name: 'Arcane Recovery', uses: { max: 1, used: 0, recharge: 'long' } }],
  inventory: [{ name: 'Wand of Fire', charges: { max: 7, used: 2, recharge: 'dawn' }, useRoll: '1d4+1' }, { name: 'Potion of Healing', quantity: 2, consumable: true, useRoll: '2d4+2' }, { name: 'Elixir', quantity: 1, consumable: true, useRoll: '2d4+2', heals: true }],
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

function setup(opts: { data?: FifthEditionCharacterData; isGm?: boolean; campaign?: Record<string, unknown>; hitDiceBySave?: boolean; total?: number | null; noRoll?: boolean; rollFails?: boolean; notOwner?: boolean } = {}) {
  const logLine = vi.fn().mockResolvedValue(true);
  const rollTotal = vi.fn(opts.rollFails ? () => Promise.reject(new Error('Not connected')) : () => Promise.resolve(opts.total === undefined ? 12 : opts.total));
  const srv = server(opts.data ?? sheet());
  // The sheet's own state, as the page keeps it: a tap shows at once, so the hit points fall on this sheet before the save is back.
  const hook = renderHook(() => {
    const [held, setCharacter] = useState(() => character(srv.data()));
    return Object.assign(useSheetActions({
    character: held, setCharacter, canEdit: true, isGm: opts.isGm ?? false, logLine, rollTotal: opts.noRoll ? undefined : rollTotal, ownsCharacter: !opts.notOwner, hitDiceBySave: opts.hitDiceBySave,
    campaign: { id: 'camp', ...opts.campaign } as never,
  }), { set: setCharacter });
  });
  return { hook, srv, logLine, rollTotal };
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

beforeEach(() => { mocks.getCharacter.mockReset(); mocks.updateCharacter.mockReset(); });


const fly = { spell: 'Fly', duration: 'Concentration, up to 10 minutes' };
const cast = (hook: ReturnType<typeof setup>['hook'], over: Record<string, unknown> = {}) => act(() => hook.result.current.sheetProps.live!.cast({
  name: 'Haste', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, concentration: { spell: 'Haste' }, ...over,
} as never));

describe('concentration on a cast, by mode', () => {
  it('suggest starts concentration with the slot spent, in one saved change', async () => {
    const { hook, srv, logLine } = setup();
    cast(hook);
    await flush();
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(1);
    expect(srv.data().concentration?.spell).toBe('Haste');
    expect(srv.data().concentration?.startedAt).toBeTruthy();
    expect(srv.data().spellcasting?.slots?.['3']?.expended).toBe(1);
    expect(logLine.mock.calls).toEqual([['casts Haste (3rd level)']]);
  });
  it('auto replaces the held spell and says so before the cast', async () => {
    const { hook, srv, logLine } = setup({ data: sheet({ concentration: fly }), campaign: { automation: { concentration: 'auto' } } });
    cast(hook);
    await flush();
    expect(srv.data().concentration?.spell).toBe('Haste');
    expect(logLine.mock.calls).toEqual([['ends concentration on Fly'], ['casts Haste (3rd level)']]);
  });
  it('manual leaves concentration alone', async () => {
    const { hook, srv } = setup({ data: sheet({ concentration: fly }), campaign: { automation: { concentration: 'manual' } } });
    cast(hook);
    await flush();
    expect(srv.data().concentration?.spell).toBe('Fly');
    expect(srv.data().spellcasting?.slots?.['3']?.expended).toBe(1);
  });
  it('keeps the held spell when the player said keep it', async () => {
    const { hook, srv, logLine } = setup({ data: sheet({ concentration: fly }) });
    cast(hook, { keepConcentration: true });
    await flush();
    expect(srv.data().concentration?.spell).toBe('Fly');
    expect(logLine.mock.calls).toEqual([['casts Haste (3rd level)']]);
  });
  it('only changes concentration when the slot is not spent, and ends it with the End button', async () => {
    const { hook, srv, logLine } = setup({ data: sheet({ concentration: fly }) });
    act(() => hook.result.current.sheetProps.live!.endConcentration());
    await flush();
    expect(srv.data().concentration).toBeNull();
    expect(logLine).toHaveBeenCalledWith('ends concentration on Fly');
  });
});

describe('a cast above its level rolls its damage into the line', () => {
  it('rolls once the slot is spent and writes the total', async () => {
    const { hook, rollTotal, logLine } = setup();
    act(() => hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, damage: { expression: '9d6', purpose: 'Fireball Damage (4th level)' } }));
    await flush();
    expect(rollTotal).toHaveBeenCalledWith('9d6', 'Fireball Damage (4th level)');
    expect(logLine).toHaveBeenCalledWith('casts Fireball (3rd level) · 9d6 = 12');
  });
  it('writes the dice alone when the total is unknown, and does not roll a refused cast', async () => {
    const { hook, logLine } = setup({ total: null });
    act(() => hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, damage: { expression: '9d6', purpose: 'x' } }));
    await flush();
    expect(logLine).toHaveBeenCalledWith('casts Fireball (3rd level) · 9d6');
    const refused = setup({ data: sheet({ spellcasting: { slots: { '3': { total: 1, expended: 1 } } as never } }) });
    act(() => refused.hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, damage: { expression: '9d6', purpose: 'x' } }));
    await flush();
    expect(refused.rollTotal).not.toHaveBeenCalled();
  });
});

describe('damage while concentrating', () => {
  const damage = async (opts: Parameters<typeof setup>[0], amount: number) => {
    const s = setup({ data: sheet({ concentration: fly }), ...opts });
    act(() => s.hook.result.current.sheetProps.live!.hitPoints('damage', amount));
    await flush();
    return s;
  };
  it('suggest posts the hint with the DC and rolls only on the button, never breaking by itself', async () => {
    const { hook, srv, rollTotal } = await damage({ total: 3 }, 30);
    expect(hook.result.current.sheetProps.live!.concentrationCheck).toEqual({ dc: 15, damage: 30, spell: 'Fly' });
    expect(rollTotal).not.toHaveBeenCalled();
    act(() => hook.result.current.sheetProps.live!.rollConSave!());
    await flush();
    expect(rollTotal).toHaveBeenCalledWith('1d20+0', 'Constitution Save (Concentration)');
    expect(hook.result.current.sheetProps.live!.concentrationCheck?.result).toEqual({ total: 3, passed: false });
    expect(srv.data().concentration?.spell).toBe('Fly');
  });
  it('uses DC 10 for small damage', async () => {
    expect((await damage({}, 8)).hook.result.current.sheetProps.live!.concentrationCheck?.dc).toBe(10);
  });
  it('auto rolls at once and ends the concentration on a failure, keeping it on a pass', async () => {
    const failed = await damage({ total: 4, campaign: { automation: { concentration: 'auto' } } }, 20);
    expect(failed.srv.data().concentration).toBeNull();
    expect(failed.hook.result.current.sheetProps.live!.concentrationCheck?.result).toEqual({ total: 4, passed: false });
    expect(failed.logLine).toHaveBeenCalledWith('ends concentration on Fly');
    const held = await damage({ total: 18, campaign: { automation: { concentration: 'auto' } } }, 20);
    expect(held.srv.data().concentration?.spell).toBe('Fly');
    expect(held.hook.result.current.sheetProps.live!.concentrationCheck?.result?.passed).toBe(true);
  });
  it('manual posts nothing, and neither does damage without concentration or healing', async () => {
    expect((await damage({ campaign: { automation: { concentration: 'manual' } } }, 30)).hook.result.current.sheetProps.live!.concentrationCheck).toBeNull();
    const none = setup();
    act(() => none.hook.result.current.sheetProps.live!.hitPoints('damage', 30));
    act(() => none.hook.result.current.sheetProps.live!.hitPoints('heal', 3));
    await flush();
    expect(none.hook.result.current.sheetProps.live!.concentrationCheck).toBeNull();
  });
});

describe('items', () => {
  it('spends a charge, rolls the use roll and logs the charges left', async () => {
    const { hook, srv, rollTotal, logLine } = setup();
    act(() => hook.result.current.sheetProps.live!.useItem(0, 'Wand of Fire'));
    await flush();
    expect(srv.data().inventory?.[0].charges?.used).toBe(3);
    expect(rollTotal).toHaveBeenCalledWith('1d4+1', 'Wand of Fire');
    expect(logLine).toHaveBeenCalledWith('uses Wand of Fire (4 of 7 charges left) · 1d4+1 = 12');
  });
  it('refuses a charge that is not there and logs nothing', async () => {
    const { hook, logLine } = setup({ data: sheet({ inventory: [{ name: 'Rod', charges: { max: 1, used: 1, recharge: 'long' } }] }) });
    act(() => hook.result.current.sheetProps.live!.useItem(0, 'Rod'));
    await flush();
    expect(logLine).not.toHaveBeenCalled();
    expect(hook.result.current.sheetProblem).toMatch(/0 charge/);
  });
  it('drinks a potion: one less, its roll in the line, no healing added', async () => {
    const { hook, srv, logLine } = setup();
    act(() => hook.result.current.sheetProps.live!.drinkItem(1, 'Potion of Healing'));
    await flush();
    expect(srv.data().inventory?.[1].quantity).toBe(1);
    expect(srv.data().hp?.current).toBe(20);
    expect(logLine).toHaveBeenCalledWith('drinks Potion of Healing · 2d4+2 = 12');
  });
});

describe('Arcane Recovery and effects', () => {
  it('restores the slots and marks the feature used in one change, then logs', async () => {
    const { hook, srv, logLine } = setup({ data: sheet({ level: 4, classes: [{ name: 'Wizard', level: 4 }] }) });
    act(() => hook.result.current.sheetProps.live!.recoverSlots([2]));
    await flush();
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(1);
    expect(srv.data().spellcasting?.slots?.['2']?.expended).toBe(1);
    expect(logLine).toHaveBeenCalledWith('uses Arcane Recovery (slots back: 2nd)');
    act(() => hook.result.current.sheetProps.live!.recoverSlots([1]));
    await flush();
    expect(hook.result.current.sheetProblem).toMatch(/used until the next long rest|spent/);
  });
  it('adds and ends an effect on the sheet as stored', async () => {
    const { hook, srv } = setup();
    act(() => hook.result.current.sheetProps.live!.addEffect('Bless', 'short'));
    await flush();
    const added = srv.data().activeEffects!;
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ name: 'Bless', until: 'short' });
    act(() => hook.result.current.sheetProps.live!.endEffect(added[0].id));
    await flush();
    expect(srv.data().activeEffects).toEqual([]);
  });
});

describe('hit points that fall while concentrating, from anywhere', () => {
  const held = () => sheet({ concentration: fly, hp: { maximum: 20, current: 20, temporary: 0 } });
  /** Another client's change arrives: the page reads the character again and sets it, as on `character.hp.updated`. */
  const remote = (hook: ReturnType<typeof setup>['hook'], srv: ReturnType<typeof setup>['srv'], hp: NonNullable<FifthEditionCharacterData['hp']>) => {
    act(() => hook.result.current.set((previous) => ({ ...previous, data: { ...srv.data(), hp } as never })));
  };
  it('suggest shows the hint for the GM roster, with the damage dealt, and rolls nothing by itself', async () => {
    const { hook, srv, rollTotal } = setup({ data: held() });
    remote(hook, srv, { maximum: 20, current: 6, temporary: 0 });
    expect(hook.result.current.sheetProps.live!.concentrationCheck).toEqual({ dc: 10, damage: 14, spell: 'Fly' });
    await flush();
    expect(rollTotal).not.toHaveBeenCalled();
  });
  it('auto rolls once on the client that can roll for the character, the owner\'s, and ends the concentration on a failure', async () => {
    const { hook, srv, rollTotal } = setup({ data: held(), total: 4, campaign: { automation: { concentration: 'auto' } } });
    remote(hook, srv, { maximum: 20, current: 6, temporary: 0 });
    await flush();
    expect(rollTotal).toHaveBeenCalledTimes(1);
    expect(rollTotal).toHaveBeenCalledWith('1d20+0', 'Constitution Save (Concentration)');
    expect(srv.data().concentration).toBeNull();
    expect(hook.result.current.sheetProps.live!.concentrationCheck?.result).toEqual({ total: 4, passed: false });
  });
  it('auto leaves the roll to the owner: a GM who can roll for the character rolls nothing, the hint shows', async () => {
    const { hook, srv, rollTotal } = setup({ data: held(), notOwner: true, campaign: { automation: { concentration: 'auto' } } });
    remote(hook, srv, { maximum: 20, current: 6, temporary: 0 });
    await flush();
    expect(rollTotal).not.toHaveBeenCalled();
    expect(hook.result.current.sheetProps.live!.concentrationCheck).toEqual({ dc: 10, damage: 14, spell: 'Fly' });
    expect(hook.result.current.sheetProps.live!.rollConSave).toBeDefined();
    expect(srv.data().concentration?.spell).toBe('Fly');
  });
  it('auto rolls nothing on a client that cannot roll for the character (the GM\'s sheet): the hint shows, the owner\'s client rolls', async () => {
    const { hook, srv } = setup({ data: held(), noRoll: true, campaign: { automation: { concentration: 'auto' } } });
    remote(hook, srv, { maximum: 20, current: 6, temporary: 0 });
    await flush();
    expect(hook.result.current.sheetProps.live!.concentrationCheck).toEqual({ dc: 10, damage: 14, spell: 'Fly' });
    expect(hook.result.current.sheetProps.live!.rollConSave).toBeUndefined();
    expect(srv.data().concentration?.spell).toBe('Fly');
  });
  it('a lost roll does not stop the save or the cast: the hint stays and the line says the dice alone', async () => {
    const lost = setup({ data: held(), rollFails: true, campaign: { automation: { concentration: 'auto' } } });
    remote(lost.hook, lost.srv, { maximum: 20, current: 6, temporary: 0 });
    await flush();
    expect(lost.hook.result.current.sheetProps.live!.concentrationCheck?.result).toBeUndefined();
    const cast = setup({ rollFails: true });
    act(() => cast.hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, damage: { expression: '9d6', purpose: 'x' } }));
    await flush();
    expect(cast.logLine).toHaveBeenCalledWith('casts Fireball (3rd level) · 9d6');
  });
  it('counts temporary hit points that absorbed it, so the DC follows the damage dealt', () => {
    const { hook, srv } = setup({ data: sheet({ concentration: fly, hp: { maximum: 40, current: 30, temporary: 10 } }) });
    remote(hook, srv, { maximum: 40, current: 30, temporary: 0 });
    expect(hook.result.current.sheetProps.live!.concentrationCheck?.damage).toBe(10);
    remote(hook, srv, { maximum: 40, current: 4, temporary: 0 });
    expect(hook.result.current.sheetProps.live!.concentrationCheck).toEqual({ dc: 13, damage: 26, spell: 'Fly' });
  });
  it('shows nothing for healing, a lowered maximum, no concentration, or manual', () => {
    const a = setup({ data: held() });
    remote(a.hook, a.srv, { maximum: 20, current: 20, temporary: 5 });
    remote(a.hook, a.srv, { maximum: 12, current: 12, temporary: 5 });
    expect(a.hook.result.current.sheetProps.live!.concentrationCheck).toBeNull();
    const b = setup();
    remote(b.hook, b.srv, { maximum: 20, current: 1, temporary: 0 });
    expect(b.hook.result.current.sheetProps.live!.concentrationCheck).toBeNull();
    const c = setup({ data: held(), campaign: { automation: { concentration: 'manual' } } });
    remote(c.hook, c.srv, { maximum: 20, current: 1, temporary: 0 });
    expect(c.hook.result.current.sheetProps.live!.concentrationCheck).toBeNull();
  });
  it('shows one hint for its own damage, which auto then rolls for itself', async () => {
    const { hook, rollTotal } = setup({ data: held(), total: 17, campaign: { automation: { concentration: 'auto' } } });
    act(() => hook.result.current.sheetProps.live!.hitPoints('damage', 8));
    await flush();
    expect(rollTotal).toHaveBeenCalledTimes(1);
    expect(hook.result.current.sheetProps.live!.concentrationCheck).toEqual({ dc: 10, damage: 8, spell: 'Fly', result: { total: 17, passed: true } });
  });
});

describe('by hand and healing items', () => {
  it('concentrates by hand in any mode, replacing what was held', async () => {
    for (const mode of ['auto', 'suggest', 'manual']) {
      const { hook, srv } = setup({ data: sheet({ concentration: fly }), campaign: { automation: { concentration: mode } } });
      act(() => hook.result.current.sheetProps.live!.concentrate({ spell: 'Haste' }));
      await flush();
      expect(srv.data().concentration?.spell).toBe('Haste');
      expect(srv.data().concentration?.startedAt).toBeTruthy();
    }
  });
  const hurt = () => sheet({ hp: { maximum: 20, current: 15, temporary: 0 }, inventory: [
    { name: 'Elixir', quantity: 1, consumable: true, useRoll: '2d4+2', heals: true },
    { name: 'Potion', quantity: 1, consumable: true, useRoll: '2d4+2' },
    { name: 'Wand', charges: { max: 3, used: 0, recharge: 'dawn' }, useRoll: '1d4+1' },
  ] });
  it('heals at once for an item marked as healing, whatever the campaign rules, and says how much', async () => {
    const { hook, srv, logLine } = setup({ data: hurt(), total: 3 });
    act(() => hook.result.current.sheetProps.live!.drinkItem(0, 'Elixir'));
    await flush();
    expect(srv.data().hp?.current).toBe(18);
    expect(hook.result.current.sheetProps.live!.pendingHeal).toBeNull();
    expect(logLine).toHaveBeenCalledWith('drinks Elixir (healed 3) · 2d4+2 = 3');
  });
  it('caps the healing at the maximum, and the line says what was healed', async () => {
    const { hook, srv, logLine } = setup({ data: hurt(), total: 8, campaign: { automation: { attackDamage: 'manual' } } });
    act(() => hook.result.current.sheetProps.live!.drinkItem(0, 'Elixir'));
    await flush();
    expect(srv.data().hp?.current).toBe(20);
    expect(logLine).toHaveBeenCalledWith('drinks Elixir (healed 5) · 2d4+2 = 8');
  });
  it('offers an unmarked potion roll as Heal n: nothing healed until it is taken, capped at the maximum', async () => {
    const { hook, srv } = setup({ data: hurt(), total: 8 });
    act(() => hook.result.current.sheetProps.live!.drinkItem(1, 'Potion'));
    await flush();
    expect(hook.result.current.sheetProps.live!.pendingHeal).toEqual({ item: 'Potion', amount: 8 });
    expect(srv.data().hp?.current).toBe(15);
    act(() => hook.result.current.sheetProps.live!.applyHeal());
    await flush();
    expect(srv.data().hp?.current).toBe(20);
    expect(hook.result.current.sheetProps.live!.pendingHeal).toBeNull();
  });
  it('Dismiss leaves the hit points as they are', async () => {
    const { hook, srv } = setup({ data: hurt(), total: 3 });
    act(() => hook.result.current.sheetProps.live!.drinkItem(1, 'Potion'));
    await flush();
    act(() => hook.result.current.sheetProps.live!.dismissHeal());
    await flush();
    expect(hook.result.current.sheetProps.live!.pendingHeal).toBeNull();
    expect(srv.data().hp?.current).toBe(15);
  });
  it('offers nothing for a charged item that is used rather than drunk (a wand is no healing)', async () => {
    const { hook, srv } = setup({ data: hurt(), total: 4 });
    act(() => hook.result.current.sheetProps.live!.useItem(2, 'Wand'));
    await flush();
    expect(hook.result.current.sheetProps.live!.pendingHeal).toBeNull();
    expect(srv.data().hp?.current).toBe(15);
  });
  it('heals and offers nothing when the total is not known (a secret roll)', async () => {
    const { hook, srv } = setup({ data: hurt(), total: null });
    act(() => hook.result.current.sheetProps.live!.drinkItem(0, 'Elixir'));
    act(() => hook.result.current.sheetProps.live!.drinkItem(1, 'Potion'));
    await flush();
    expect(hook.result.current.sheetProps.live!.pendingHeal).toBeNull();
    expect(srv.data().hp?.current).toBe(15);
  });
});

describe('charges by hand', () => {
  it('sets the spent charges to what the player taps, with no roll and no line', async () => {
    const { hook, srv, rollTotal, logLine } = setup();
    act(() => hook.result.current.sheetProps.live!.setCharges(0, 'Wand of Fire', 1));
    await flush();
    expect(srv.data().inventory?.[0].charges?.used).toBe(1);
    expect(rollTotal).not.toHaveBeenCalled();
    expect(logLine).not.toHaveBeenCalled();
  });
});
