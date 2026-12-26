// Added for Mistwarden on 2026-12-22.
/** A cast from the sheet puts a caster-only spell's effect in force at the table (useSheetActions putInForce): after the save, before the dice. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import type { Character, Token } from '@/types';
import type { EffectApplyAck, EffectApplyRequest, EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import { useGameStore } from '@/stores/gameStore';
import { useSheetActions } from '../useSheetActions';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api: { getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter } }));

const score = { score: 10, modifier: 0 };
const data = (expended = 0) => ({
  characterName: 'Test', class: 'Ranger', level: 9, race: 'Human', proficiencyBonus: 4,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 20, current: 20, temporary: 0 },
  spellcasting: { slots: { '1': { total: 4, expended }, '3': { total: 2, expended: 0 } } },
}) as unknown as FifthEditionCharacterData;

function setup(opts: { answer?: EffectApplyAck; automation?: Record<string, string>; noTable?: boolean; expended?: number; noLog?: boolean; gm?: boolean; rules?: Record<string, unknown>; inventory?: unknown[]; /** What another page has left of it by now. */ storedInventory?: unknown[] } = {}) {
  /** What happened, in order. */
  const order: string[] = [];
  /** The chat lines, each with whether it went to the DMs only. */
  const lines: [string, boolean][] = [];
  let stored = { id: 'c1', userId: 'u', campaignId: 'camp', updatedAt: 'v1', data: { ...data(opts.expended), ...(opts.inventory && { inventory: opts.inventory }) } } as unknown as Character;
  const opened = stored;
  if (opts.storedInventory) stored = { ...stored, data: { ...stored.data, inventory: opts.storedInventory } } as unknown as Character;
  mocks.getCharacter.mockImplementation(async () => ({ character: stored }));
  mocks.updateCharacter.mockImplementation(async (_id: string, body: { data: FifthEditionCharacterData }) => { order.push('saved'); stored = { ...stored, data: body.data } as unknown as Character; return { character: stored }; });
  const emitEffectApply = vi.fn(async (_request: EffectApplyRequest): Promise<EffectApplyAck> => { order.push('applied'); return opts.answer ?? { ok: true, applied: ['fx'], pending: [] }; });
  const socket = { emitEffectApply, emitDeathSaveProposalsRequest: vi.fn(), on: vi.fn(), off: vi.fn() };
  const hook = renderHook(() => {
    const [held, setCharacter] = useState(opened);
    return useSheetActions({
      character: held, setCharacter, canEdit: true, isGm: !!opts.gm, ownsCharacter: true, campaign: { id: 'camp', automation: opts.automation, rules: opts.rules } as never,
      logLine: async (text, secret) => { order.push('said'); lines.push([text, !!secret]); return !opts.noLog; }, rollTotal: async () => { order.push('rolled'); return 7; },
      socket: opts.noTable ? null : socket as never,
    });
  });
  const cast = async (over: Partial<CastRequest> = {}) => {
    await act(async () => { await hook.result.current.sheetProps.live!.cast({ name: 'Divine Favor', spellLevel: 1, slotLevel: 1, ritual: false, spend: true, concentration: { spell: 'Divine Favor' }, ...over }); });
  };
  const asks = () => hook.result.current.sheetProps.live!.effectAsks!({ name: 'Divine Favor', spellLevel: 1, slotLevel: 1, ritual: false, spend: true });
  return { hook, order, lines, emitEffectApply, cast, asks, problem: () => hook.result.current.sheetProblem, inventory: () => (stored.data as unknown as { inventory: unknown[] }).inventory };
}
const token = (id: string, characterId: string | null = null) => ({ id, name: id, characterId }) as unknown as Token;
const select = (t: Token) => useGameStore.setState({ tokens: { [t.id]: t }, selectedTokenId: t.id });
const mark = { name: "Hunter's Mark", concentration: { spell: "Hunter's Mark" } };

beforeEach(() => { vi.clearAllMocks(); useGameStore.getState().clearGameState(); });

describe('a caster-only spell cast from the sheet', () => {
  it('is put on the caster after the save and before any dice', async () => {
    const { cast, order, emitEffectApply, problem } = setup();
    await cast({ damage: { expression: '1d4', purpose: 'x' } });
    expect(order).toEqual(['saved', 'applied', 'rolled', 'said']);
    expect(emitEffectApply).toHaveBeenCalledWith({ targets: [{ characterId: 'c1' }], sourceCharacterId: 'c1', effect: expect.objectContaining({ name: 'Divine Favor', duration: { rounds: 10 } }) });
    expect(problem()).toBeNull();
  });

  it('names the cast it belongs to, where it was sent at targets', async () => {
    const { cast, emitEffectApply } = setup();
    await cast({ castEventId: 'e1' });
    expect(emitEffectApply.mock.calls[0][0].castEventId).toBe('e1');
  });

  it('carries the level of the slot', async () => {
    const { cast, emitEffectApply } = setup();
    await cast({ ...mark, slotLevel: 3 });
    expect(emitEffectApply.mock.calls[0][0].effect.duration).toEqual({ rounds: 4800 });
  });

  it.each([['a token', token('orc'), { tokenId: 'orc' }], ["a character's token", token('t9', 'c9'), { characterId: 'c9' }], ['its own token', token('me', 'c1'), undefined]])(
    'marks the creature selected on the map: %s', async (_what, selected, markTarget) => {
      select(selected);
      const { cast, emitEffectApply } = setup();
      await cast(mark);
      expect(emitEffectApply.mock.calls[0][0].markTarget).toEqual(markTarget);
    });

  it.each<[string, Partial<Token>, boolean | undefined]>([
    ['sent as down', { down: true }, true], ['sent with 0 hit points', { hp: { current: 0, max: 9, temp: 0 } }, true],
    ['sent with no hit points and no word of it', {}, undefined], ['standing', { hp: { current: 3, max: 9, temp: 0 } }, undefined], ['an object', { down: true, type: 'object' as Token['type'] }, undefined],
  ])('tells the spells of a target %s only what this viewer is sent', (_what, over, down) => {
    select({ ...token('orc'), ...over } as Token);
    expect(setup().hook.result.current.sheetProps.live!.targetDown).toBe(down);
  });

  it('sends no mark for a spell that marks nothing: the server would refuse it', async () => {
    select(token('orc'));
    const { cast, emitEffectApply } = setup();
    await cast();
    expect(emitEffectApply.mock.calls[0][0]).not.toHaveProperty('markTarget');
  });

  it.each(['auto', 'suggest'])('applies with the Effects rule on %s', async (effects) => {
    const { cast, emitEffectApply } = setup({ automation: { effects } });
    await cast();
    expect(emitEffectApply).toHaveBeenCalledTimes(1);
  });

  it('puts nothing in force by hand, without a table (and says so), for a kept concentration, another spell, or a refused cast', async () => {
    const manual = setup({ automation: { effects: 'manual' } });
    await manual.cast();
    expect(manual.emitEffectApply).not.toHaveBeenCalled();
    const off = setup({ noTable: true });
    await off.cast();
    expect(off.order).toEqual(['saved', 'said']);
    expect(off.problem()).toBe('Divine Favor was cast. No table is joined, so its effect is not applied.');
    const { cast, emitEffectApply } = setup();
    await cast({ keepConcentration: true });
    await cast({ name: 'Bless', concentration: { spell: 'Bless' } });
    expect(emitEffectApply).not.toHaveBeenCalled();
    const refused = setup({ expended: 4 });
    await refused.cast();
    expect(refused.emitEffectApply).not.toHaveBeenCalled();
  });

  it('asks on suggest only, and puts nothing in force when the player said no', async () => {
    const asked = setup();
    expect(asked.asks()).toBe(true);
    await asked.cast({ noEffect: true });
    expect(asked.emitEffectApply).not.toHaveBeenCalled();
    expect(setup({ automation: { effects: 'auto' } }).asks()).toBe(false);
    expect(setup({ automation: { effects: 'manual' } }).asks()).toBe(false);
    expect(setup({ noTable: true }).asks()).toBe(false);
  });

  it('says so when the slot is spent and the effect did not start, and that it may have when nobody answered', async () => {
    const refused = setup({ answer: { ok: false, error: 'Too many effects' } });
    await refused.cast();
    expect(refused.order).toEqual(['saved', 'applied', 'said']);
    expect(refused.problem()).toBe('Divine Favor was cast, but its effect did not start: Too many effects.');
    const lost = setup({ answer: { ok: false, error: 'No answer from the server.', local: true } });
    await lost.cast();
    expect(lost.problem()).toBe('Divine Favor was cast, but its effect may not have started: No answer from the server. Check the active effects.');
  });

  it('says both when the effect did not start and the cast did not reach the chat, the effect first', async () => {
    const { cast, problem } = setup({ answer: { ok: false, error: 'Too many effects' }, noLog: true });
    await cast();
    expect(problem()).toBe('Divine Favor was cast, but its effect did not start: Too many effects. The cast was saved but could not be posted to the chat.');
  });

  it('starts unmarked where the server refuses the mark (a creature the player may not name), without a word on it', async () => {
    select(token('shape'));
    const { cast, emitEffectApply, problem } = setup();
    emitEffectApply.mockResolvedValueOnce({ ok: false, error: 'You cannot see that token' });
    await cast(mark);
    expect(emitEffectApply.mock.calls.map(([sent]) => sent.markTarget)).toEqual([{ tokenId: 'shape' }, undefined]);
    expect(emitEffectApply.mock.calls[1][0]).not.toHaveProperty('markTarget');
    expect(problem()).toBeNull();
  });

  it('sends a cast nobody answered once: it may have arrived', async () => {
    select(token('orc'));
    const { cast, emitEffectApply } = setup({ answer: { ok: false, error: 'No answer from the server.', local: true } });
    await cast(mark);
    expect(emitEffectApply).toHaveBeenCalledTimes(1);
  });
});

describe('a spell the DM runs hidden, cast again from the sheet', () => {
  const run = (name: string, over: Partial<EffectView> = {}) => useGameStore.getState().setEffects([{
    id: 'fx', targetCharacterId: 'c1', sourceCharacterId: 'c1', concentrationOf: 'c1', hidden: true, pending: false,
    effect: { name, source: { kind: 'spell', name }, modifiers: [], concentration: true }, ...over,
  } as unknown as EffectView]);
  const bless = { name: 'Bless', concentration: { spell: 'Bless' } };

  it("stays hidden (Hunter's Mark): the new effect and the chat line are the DM's alone, though the save ends the old row first", async () => {
    run("Hunter's Mark");
    const { cast, emitEffectApply, lines } = setup({ gm: true });
    mocks.updateCharacter.mockImplementationOnce(async (_id: string, body: { data: FifthEditionCharacterData }) => {
      useGameStore.getState().setEffects([]);
      return { character: { id: 'c1', data: body.data, updatedAt: 'v2' } };
    });
    await cast(mark);
    expect(emitEffectApply.mock.calls[0][0].hidden).toBe(true);
    expect(lines.map((l) => l[1])).toEqual([true]);
  });

  it('keeps the chat line of a Bless it holds on others to the DMs', async () => {
    run('Bless', { targetCharacterId: 'ally' });
    const { cast, emitEffectApply, lines } = setup({ gm: true });
    await cast(bless);
    expect(emitEffectApply).not.toHaveBeenCalled();
    expect(lines.map((l) => l[1])).toEqual([true]);
  });

  it('does not name the hidden spell it ends to the players', async () => {
    run('Bless', { targetCharacterId: 'ally' });
    const { cast, lines } = setup({ gm: true });
    await cast(bless);
    await cast(mark);
    expect(lines.slice(1)).toEqual([[expect.stringContaining('ends concentration on'), true], [expect.stringContaining("Hunter's Mark"), false]]);
  });

  it.each<[string, Partial<EffectView>, boolean]>([
    ['the running spell is not hidden', { hidden: undefined }, true],
    ["another caster's spell is the hidden one", { sourceCharacterId: 'c2', concentrationOf: 'c2' }, true],
    ['a player casts', {}, false],
  ])('stays public where %s', async (_what, over, gm) => {
    run("Hunter's Mark", over);
    const { cast, emitEffectApply, lines } = setup({ gm });
    await cast(mark);
    expect(emitEffectApply.mock.calls[0][0]).not.toHaveProperty('hidden');
    expect(lines.map((l) => l[1])).toEqual([false]);
  });
});

describe('a cast that uses up a material component', () => {
  const material = { spell: { name: 'Opal Mending', components: 'V, S, M (a blue opal worth 300 gp, which the spell consumes)' } };
  const mending = { name: 'Opal Mending', concentration: undefined, material };
  const inventory = [{ name: 'Blue opal', value: 300, quantity: 2 }];
  const costly = { materialComponents: 'costly' };

  it('takes it once, in the same save as the slot', async () => {
    const { cast, order, inventory: now } = setup({ rules: costly, inventory });
    await cast(mending);
    expect(order).toEqual(['saved', 'said']);
    expect(now()).toEqual([{ name: 'Blue opal', value: 300, quantity: 1 }]);
  });

  it('takes nothing by hand (and says so), with the rule off, or where it was missing', async () => {
    const manual = setup({ rules: costly, inventory, automation: { effects: 'manual' } });
    await manual.cast(mending);
    expect(manual.inventory()).toEqual(inventory);
    expect(manual.problem()).toBe('Opal Mending uses up its material component: take it off the sheet.');
    const off = setup({ inventory });
    await off.cast(mending);
    expect([off.inventory(), off.problem()]).toEqual([inventory, null]);
    const lacking = setup({ rules: costly, inventory: [{ name: 'Rope' }] });
    await lacking.cast(mending);
    expect(lacking.inventory()).toEqual([{ name: 'Rope' }]);
    expect(lacking.problem()).toMatch(/^Missing material component: a blue opal/);
  });

  it('is refused where another page has used the material up meanwhile: no slot, no dice, no line', async () => {
    const { cast, order, inventory: now, problem } = setup({ rules: costly, inventory, storedInventory: [{ name: 'Rope' }] });
    await cast({ ...mending, damage: { expression: '1d4', purpose: 'x' } });
    expect(order).toEqual([]);
    expect(now()).toEqual([{ name: 'Rope' }]);
    expect(problem()).toMatch(/^Missing material component: a blue opal/);
  });
});
