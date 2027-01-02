// Added for Mistwarden on 2026-12-11.
/** Slice 2b through useSheetActions: concentration in its three modes, a cast's damage in the log line, a CON save after damage, charges, potions, Arcane Recovery. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useSheetActions } from '../useSheetActions';
import { addTypedSpell, removeSpell } from '@/utils/sheetSpells';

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
const cast = (hook: ReturnType<typeof setup>['hook'], over: Record<string, unknown> = {}) => act(() => { void hook.result.current.sheetProps.live!.cast({
  name: 'Haste', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, concentration: { spell: 'Haste' }, ...over,
} as never); });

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
  it('spends the slot of a spell of the class\'s list that the sheet has no row for, and writes none', async () => {
    const { hook, srv, logLine } = setup({ data: sheet({ class: 'Cleric', classes: [{ name: 'Cleric', level: 3 }] }) });
    cast(hook, { name: 'Aid', spellLevel: 2, slotLevel: 2, concentration: undefined });
    await flush();
    expect(srv.data().spellcasting?.slots?.['2']).toEqual({ total: 3, expended: 3 });
    expect(srv.data().spellcasting?.spells).toBeUndefined();
    expect(logLine.mock.calls).toEqual([['casts Aid (2nd level)']]);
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
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, damage: { expression: '9d6', purpose: 'Fireball Damage (4th level)', damageParts: [{ expression: '9d6', type: 'fire' }] } }); });
    await flush();
    expect(rollTotal).toHaveBeenCalledWith('9d6', 'Fireball Damage (4th level)', [{ expression: '9d6', type: 'fire' }], undefined);
    expect(logLine).toHaveBeenCalledWith('casts Fireball (3rd level) · 9d6 = 12');
  });
  it('writes the dice alone when the total is unknown, and does not roll a refused cast', async () => {
    const { hook, logLine } = setup({ total: null });
    act(() => { void hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, damage: { expression: '9d6', purpose: 'x' } }); });
    await flush();
    expect(logLine).toHaveBeenCalledWith('casts Fireball (3rd level) · 9d6');
    const refused = setup({ data: sheet({ spellcasting: { slots: { '3': { total: 1, expended: 1 } } as never } }) });
    act(() => { void refused.hook.result.current.sheetProps.live!.cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, damage: { expression: '9d6', purpose: 'x' } }); });
    await flush();
    expect(refused.rollTotal).not.toHaveBeenCalled();
  });
});

describe('a concentration save owed, read off the sheet (the server notes it, whoever dealt the damage)', () => {
  const owing = (...pendingSaves: Array<{ dc: number; damage: number }>) => sheet({ concentration: { ...fly, pendingSaves } });
  const live = (hook: ReturnType<typeof setup>['hook']) => hook.result.current.sheetProps.live!;
  it('suggest shows the oldest with its DC and rolls only on the button, never breaking by itself', async () => {
    const { hook, srv, rollTotal } = setup({ data: owing({ dc: 15, damage: 30 }, { dc: 10, damage: 4 }), total: 3 });
    await flush();
    expect(live(hook).concentrationCheck).toEqual({ dc: 15, damage: 30, spell: 'Fly' });
    expect(rollTotal).not.toHaveBeenCalled();
    act(() => live(hook).rollConSave!());
    await flush();
    expect(rollTotal).toHaveBeenCalledWith('1d20+0', 'Constitution Save (Concentration)');
    expect(srv.data().concentration).toEqual({ ...fly, pendingSaves: [{ dc: 10, damage: 4 }] });
    // The next one owed shows; the result of the one rolled was said.
    expect(live(hook).concentrationCheck).toEqual({ dc: 10, damage: 4, spell: 'Fly' });
  });
  it('shows the result once none is owed, and manual prompts too', async () => {
    const { hook } = setup({ data: owing({ dc: 10, damage: 8 }), total: 3, campaign: { automation: { concentration: 'manual' } } });
    await flush();
    expect(live(hook).concentrationCheck).toEqual({ dc: 10, damage: 8, spell: 'Fly' });
    act(() => live(hook).rollConSave!());
    await flush();
    expect(live(hook).concentrationCheck).toEqual({ dc: 10, damage: 8, spell: 'Fly', result: { total: 3, passed: false } });
  });
  it('loses a held spell to a failed save in suggest too', async () => {
    const { hook, srv } = setup({ data: sheet({ concentration: { ...fly, holding: 'casting', pendingSaves: [{ dc: 10, damage: 4 }] } }), total: 3 });
    await flush();
    act(() => live(hook).rollConSave!());
    await flush();
    expect(srv.data().concentration).toBeNull();
  });
  it('auto rolls at once on the owner\'s page and ends the concentration on a failure, keeping it on a pass', async () => {
    const failed = setup({ data: owing({ dc: 10, damage: 20 }), total: 4, campaign: { automation: { concentration: 'auto' } } });
    await flush();
    expect(failed.rollTotal).toHaveBeenCalledTimes(1);
    expect(failed.srv.data().concentration).toBeNull();
    expect(live(failed.hook).concentrationCheck).toEqual({ dc: 10, damage: 20, spell: 'Fly', result: { total: 4, passed: false } });
    expect(failed.logLine).toHaveBeenCalledWith('ends concentration on Fly');
    const held = setup({ data: owing({ dc: 10, damage: 20 }), total: 18, campaign: { automation: { concentration: 'auto' } } });
    await flush();
    expect(held.srv.data().concentration).toEqual({ ...fly, pendingSaves: [] });
    expect(live(held.hook).concentrationCheck?.result?.passed).toBe(true);
  });
  it('auto leaves the roll to the owner: a DM who can roll for the character rolls nothing, the prompt shows', async () => {
    const { hook, srv, rollTotal } = setup({ data: owing({ dc: 10, damage: 14 }), notOwner: true, campaign: { automation: { concentration: 'auto' } } });
    await flush();
    expect(rollTotal).not.toHaveBeenCalled();
    expect(live(hook).concentrationCheck).toEqual({ dc: 10, damage: 14, spell: 'Fly' });
    expect(live(hook).rollConSave).toBeDefined();
    expect(srv.data().concentration?.pendingSaves).toHaveLength(1);
  });
  it('offers no roll where the page cannot roll, and Dismiss takes the save off unrolled', async () => {
    const { hook, srv } = setup({ data: owing({ dc: 10, damage: 14 }), noRoll: true });
    await flush();
    expect(live(hook).rollConSave).toBeUndefined();
    act(() => live(hook).dismissConcentrationCheck());
    await flush();
    expect(srv.data().concentration).toEqual({ ...fly, pendingSaves: [] });
    expect(live(hook).concentrationCheck).toBeNull();
  });
  it('offers no roll away from the table for a hidden save, whose DC only the server knows, and Dismiss works', async () => {
    const { hook, srv, rollTotal } = setup({ data: sheet({ concentration: { ...fly, pendingSaves: [{ hidden: true }] } }), campaign: { automation: { concentration: 'auto' } } });
    await flush();
    expect(live(hook).concentrationCheck).toMatchObject({ spell: 'Fly' });
    expect(live(hook).rollConSave).toBeUndefined();
    expect(rollTotal).not.toHaveBeenCalled();
    act(() => live(hook).dismissConcentrationCheck());
    await flush();
    expect(srv.data().concentration?.pendingSaves).toEqual([]);
  });
  it('shows nothing with none owed', () => {
    expect(live(setup({ data: sheet({ concentration: fly }) }).hook).concentrationCheck).toBeNull();
    expect(live(setup().hook).concentrationCheck).toBeNull();
  });
  it('a lost roll leaves the save owed, and a cast\'s line says the dice alone', async () => {
    const lost = setup({ data: owing({ dc: 10, damage: 14 }), rollFails: true, campaign: { automation: { concentration: 'auto' } } });
    await flush();
    expect(live(lost.hook).concentrationCheck).toEqual({ dc: 10, damage: 14, spell: 'Fly' });
    expect(lost.srv.data().concentration?.pendingSaves).toHaveLength(1);
    const cast = setup({ rollFails: true });
    act(() => { void live(cast.hook).cast({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, damage: { expression: '9d6', purpose: 'x' } }); });
    await flush();
    expect(cast.logLine).toHaveBeenCalledWith('casts Fireball (3rd level) · 9d6');
  });
});

describe('a concentration save owed at a joined table', () => {
  function table(opts: { joined?: boolean; notOwner?: boolean; mode?: string; save?: { dc?: number; damage?: number; hidden?: true } } = {}) {
    const handlers = new Map<string, (payload: never) => void>();
    const socket = {
      on: (event: string, handler: (payload: never) => void) => { handlers.set(event, handler); }, off: vi.fn(),
      emitConcentrationRoll: vi.fn(), emitConcentrationDismiss: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(),
    };
    const srv = server(sheet({ concentration: { ...fly, pendingSaves: [opts.save ?? { dc: 12, damage: 25 }] } }));
    const rollTotal = vi.fn().mockResolvedValue(3);
    const hook = renderHook(({ joined }: { joined: boolean } = { joined: opts.joined ?? true }) => {
      const [held, setCharacter] = useState(() => character(srv.data()));
      return Object.assign(useSheetActions({
        character: held, setCharacter, canEdit: true, isGm: false, ownsCharacter: !opts.notOwner, socket: joined ? socket as never : null, rollTotal, logLine: vi.fn().mockResolvedValue(true),
        campaign: { id: 'camp', automation: { concentration: opts.mode ?? 'suggest' } } as never,
      }), { set: setCharacter });
    });
    return { hook, socket, handlers, rollTotal, srv };
  }
  it('has the server roll it in the sheet\'s mode, and says the result it sends back', async () => {
    const { hook, socket, handlers } = table();
    await flush();
    expect(socket.emitConcentrationRoll).not.toHaveBeenCalled();
    act(() => hook.result.current.setRollMode('advantage'));
    act(() => hook.result.current.sheetProps.live!.rollConSave!());
    expect(socket.emitConcentrationRoll).toHaveBeenCalledWith({ characterId: 'c1', mode: 'advantage' });
    act(() => hook.result.current.sheetProps.live!.dismissConcentrationCheck());
    expect(socket.emitConcentrationDismiss).toHaveBeenCalledWith({ characterId: 'c1' });
    act(() => handlers.get('concentration.result')!({ characterId: 'c1', spell: 'Fly', dc: 12, damage: 25, total: 15, passed: true, ended: false } as never));
    expect(hook.result.current.sheetProps.live!.concentrationCheck).toEqual({ dc: 12, damage: 25, spell: 'Fly' });
  });
  it('auto asks the server once on the owner\'s page, and never on the DM\'s', async () => {
    const owner = table({ mode: 'auto' });
    await flush();
    owner.hook.rerender();
    expect(owner.socket.emitConcentrationRoll).toHaveBeenCalledTimes(1);
    const gm = table({ mode: 'auto', notOwner: true });
    await flush();
    expect(gm.socket.emitConcentrationRoll).not.toHaveBeenCalled();
  });
  it('rolls a hidden save, sent without its numbers, the same way: on the button and in auto', async () => {
    const { hook, socket, handlers } = table({ save: { hidden: true } });
    await flush();
    act(() => hook.result.current.sheetProps.live!.rollConSave!());
    expect(socket.emitConcentrationRoll).toHaveBeenCalledWith({ characterId: 'c1', mode: 'normal' });
    act(() => handlers.get('concentration.result')!({ characterId: 'c1', spell: 'Fly', total: 15, passed: true, ended: false } as never));
    const auto = table({ save: { hidden: true }, mode: 'auto' });
    await flush();
    expect(auto.socket.emitConcentrationRoll).toHaveBeenCalledTimes(1);
  });
  it('auto asks again for a second hidden save that looks like the first, and a late read of the first keeps its result', async () => {
    const { hook, socket, handlers } = table({ save: { hidden: true }, mode: 'auto' });
    const read = (pendingSaves: Array<{ hidden: true }>) => act(() => hook.result.current.set(character(sheet({ concentration: { ...fly, pendingSaves } }))));
    await flush();
    expect(socket.emitConcentrationRoll).toHaveBeenCalledTimes(1);
    act(() => handlers.get('concentration.result')!({ characterId: 'c1', spell: 'Fly', total: 15, passed: true, ended: false } as never));
    read([{ hidden: true }]);
    expect(socket.emitConcentrationRoll).toHaveBeenCalledTimes(2);
    read([]);
    expect(hook.result.current.sheetProps.live!.concentrationCheck).toMatchObject({ spell: 'Fly', result: { total: 15, passed: true } });
  });
  it('auto rolls a save once when the table goes or comes after it was asked for, read again or not', async () => {
    const again = (hook: ReturnType<typeof table>['hook']) => act(() => hook.result.current.set(character(sheet({ concentration: { ...fly, pendingSaves: [{ dc: 12, damage: 25 }] } }))));
    const left = table({ mode: 'auto' });
    await flush();
    left.hook.rerender({ joined: false });
    again(left.hook);
    await flush();
    expect(left.socket.emitConcentrationRoll).toHaveBeenCalledTimes(1);
    expect(left.rollTotal).not.toHaveBeenCalled();
    expect(left.srv.data().concentration).toMatchObject({ spell: 'Fly' });

    const came = table({ mode: 'auto', joined: false });
    came.rollTotal.mockReturnValue(new Promise(() => undefined)); // still rolling
    came.hook.rerender({ joined: true });
    again(came.hook);
    await flush();
    expect(came.rollTotal).toHaveBeenCalledTimes(1);
    expect(came.socket.emitConcentrationRoll).not.toHaveBeenCalled();
  });
});

describe('hit points that fall at the table', () => {
  it('no longer roll a concentration save on the client: the server notes it on the sheet', async () => {
    const { hook, srv, rollTotal } = setup({ data: sheet({ concentration: fly }), campaign: { automation: { concentration: 'auto' } } });
    act(() => hook.result.current.set((previous) => ({ ...previous, data: { ...srv.data(), hp: { maximum: 20, current: 6, temporary: 0 } } as never })));
    await flush();
    expect(rollTotal).not.toHaveBeenCalled();
    expect(hook.result.current.sheetProps.live!.concentrationCheck).toBeNull();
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
  it('spends three charges at once for a higher effect, rolling the bigger roll (Wand of Magic Missiles)', async () => {
    const wand = { name: 'Wand of Magic Missiles', charges: { max: 7, used: 2, recharge: 'dawn' as const }, useRoll: '3d4+3', useRollPerCharge: '1d4+1', useRollType: 'force' as const };
    const { hook, srv, rollTotal, logLine } = setup({ data: sheet({ inventory: [wand] }), campaign: { automation: { ammoCharges: 'auto' } } });
    expect(hook.result.current.sheetProps.live!.ammoCharges).toBe('auto');
    act(() => hook.result.current.sheetProps.live!.useItem(0, 'Wand of Magic Missiles', 3));
    await flush();
    expect(srv.data().inventory?.[0].charges?.used).toBe(5);
    expect(rollTotal).toHaveBeenCalledWith('5d4+5', 'Wand of Magic Missiles, 3 charges (force)');
    expect(logLine).toHaveBeenCalledWith('uses Wand of Magic Missiles (2 of 7 charges left) · 5d4+5 = 12');
  });
  it('rolls without taking the charges off when the player counts them (spend false)', async () => {
    const wand = { name: 'Wand of Magic Missiles', charges: { max: 7, used: 2, recharge: 'dawn' as const }, useRoll: '3d4+3', useRollPerCharge: '1d4+1' };
    const { hook, srv, rollTotal } = setup({ data: sheet({ inventory: [wand] }), campaign: { automation: { ammoCharges: 'manual' } } });
    expect(hook.result.current.sheetProps.live!.ammoCharges).toBe('manual');
    act(() => hook.result.current.sheetProps.live!.useItem(0, 'Wand of Magic Missiles', 2, false));
    await flush();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(srv.data().inventory?.[0].charges?.used).toBe(2);
    expect(rollTotal).toHaveBeenCalledWith('4d4+4', 'Wand of Magic Missiles, 2 charges');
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

describe('a death spell says what it does to the target after the cast line', () => {
  const cast = (name: string, level: number) => ({ name, spellLevel: level, slotLevel: 3, ritual: false, spend: true });
  it('Raise Dead and Spare the Dying get a hint, Reincarnate and Fireball none', async () => {
    const { hook, logLine } = setup();
    act(() => { void hook.result.current.sheetProps.live!.cast(cast('Raise Dead', 5)); });
    await flush();
    expect(logLine).toHaveBeenLastCalledWith('uses Raise Dead (a creature dead up to 10 days returns with 1 hit point, -4 to attack rolls, saving throws and ability checks, 1 less after each long rest)');
    act(() => { void hook.result.current.sheetProps.live!.cast(cast('Spare the Dying', 0)); });
    await flush();
    expect(logLine).toHaveBeenLastCalledWith('uses Spare the Dying (a creature at 0 hit points becomes stable)');
    const plain = setup();
    act(() => { void plain.hook.result.current.sheetProps.live!.cast(cast('Fireball', 3)); });
    await flush();
    expect(plain.logLine).not.toHaveBeenCalledWith(expect.stringMatching(/^uses Fireball/));
  });
});

describe('a spell with a random table rolls it after the cast line', () => {
  const cast = (name: string, level: number) => ({ name, spellLevel: level, slotLevel: 3, ritual: false, spend: true });
  it('says the row the roll lands on', async () => {
    const { hook, rollTotal, logLine } = setup({ total: 3 });
    act(() => { void hook.result.current.sheetProps.live!.cast(cast('Prismatic Spray', 3)); });
    await flush();
    expect(rollTotal).toHaveBeenCalledWith('1d8', 'Prismatic Spray ray (Prismatic Spray)');
    expect(logLine).toHaveBeenLastCalledWith(expect.stringMatching(/^rolls Prismatic Spray ray · 1d8 = 3: Yellow, lightning/));
  });
  it('reads 100 on the d100 as the last row, and rolls nothing for a spell without a table', async () => {
    const { hook, logLine } = setup({ total: 100 });
    act(() => { void hook.result.current.sheetProps.live!.cast(cast('Reincarnate', 5)); });
    await flush();
    expect(logLine).toHaveBeenLastCalledWith('rolls Reincarnate form · 1d100 = 100: Tiefling');
    const plain = setup();
    act(() => { void plain.hook.result.current.sheetProps.live!.cast(cast('Fireball', 3)); });
    await flush();
    expect(plain.rollTotal).not.toHaveBeenCalled();
  });
  it('only says the table when the Effects rule is manual or nothing can be rolled', async () => {
    const manual = setup({ campaign: { automation: { effects: 'manual' } } });
    act(() => { void manual.hook.result.current.sheetProps.live!.cast(cast('Confusion', 4)); });
    await flush();
    expect(manual.rollTotal).not.toHaveBeenCalled();
    expect(manual.logLine).toHaveBeenLastCalledWith(expect.stringMatching(/^rolls Confusion behavior · d10: 1 moves/));
    const none = setup({ noRoll: true });
    act(() => { void none.hook.result.current.sheetProps.live!.cast(cast('Confusion', 4)); });
    await flush();
    expect(none.logLine).toHaveBeenLastCalledWith(expect.stringContaining('d10: 1 moves'));
  });
});

describe('adding and removing a spell while someone else saves', () => {
  const row = (name: string) => ({ name, level: 1, prepared: false, ritual: false, concentration: false });
  const book = (...names: string[]) => sheet({ spellcasting: { slots: {}, spells: names.map(row) } as never });
  const names = (data: FifthEditionCharacterData) => data.spellcasting!.spells!.map((s) => s.name);

  it('applies both changes: the spell is added again on the fresh sheet after a 409', async () => {
    const { hook, srv } = setup({ data: book('Shield') });
    mocks.updateCharacter.mockImplementationOnce(async () => { srv.bump(book('Shield', 'Sleep')); throw Object.assign(new Error('stale'), { response: { status: 409 } }); });
    act(() => hook.result.current.sheetProps.live!.changeSpells!((data) => addTypedSpell(data, 'Aid', 2)));
    await flush();
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(2);
    expect(names(srv.data())).toEqual(['Shield', 'Sleep', 'Aid']);
  });
  it('removes nothing where the row moved meanwhile', async () => {
    const { hook, srv } = setup({ data: book('Shield', 'Aid') });
    srv.bump(book('Sleep', 'Shield', 'Aid'));
    act(() => hook.result.current.sheetProps.live!.changeSpells!((data) => removeSpell(data, 1, 'Aid')));
    await flush();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(names(srv.data())).toEqual(['Sleep', 'Shield', 'Aid']);
  });
});
