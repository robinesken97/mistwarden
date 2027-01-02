// Added for Mistwarden on 2026-12-22.
/** A cast from the sheet puts a caster-only spell's effect in force at the table (useSheetActions putInForce): after the save, before the dice. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import { TokenLayer, type Character, type Token } from '@/types';
import type { EffectApplyAck, EffectApplyRequest, EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import { useGameStore } from '@/stores/gameStore';
import { sendTargets, useTargets } from '@/stores/targetStore';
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

function setup(opts: { /** The server's answer to a told cast. */ told?: object; realDice?: boolean; answer?: EffectApplyAck; automation?: Record<string, string>; noTable?: boolean; expended?: number; noLog?: boolean; gm?: boolean; rules?: Record<string, unknown>; inventory?: unknown[]; /** What another page has left of it by now. */ storedInventory?: unknown[] } = {}) {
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
  const requestCombat = vi.fn(async (_request: object): Promise<object> => { order.push('told'); return opts.told ?? { ok: true, eventId: 'e1' }; });
  const castFromItem = vi.fn(async () => { order.push('charge'); return { ok: true, spell: 'Fireball', level: 3, charges: 1, spent: true, left: 6, saveDc: 15, attackBonus: 7, lastChargeD20: false }; });
  const rollTotal = vi.fn(async (..._roll: unknown[]) => { order.push('rolled'); return 7; });
  const socket = { castFromItem, requestCombat, emitEffectApply, emitDeathSaveProposalsRequest: vi.fn(), on: vi.fn(), off: vi.fn() };
  const hook = renderHook(() => {
    const [held, setCharacter] = useState(opened);
    return useSheetActions({
      character: held, setCharacter, canEdit: true, isGm: !!opts.gm, ownsCharacter: true, viewerId: 'u', campaign: { id: 'camp', gameSystem: 'FIFTH_EDITION', automation: opts.automation, rules: opts.rules } as never,
      logLine: async (text, secret) => { order.push('said'); lines.push([text, !!secret]); return !opts.noLog; }, rollTotal, askTotal: opts.realDice ? async () => 7 : undefined,
      socket: opts.noTable ? null : socket as never,
    });
  });
  const cast = async (over: Partial<CastRequest> = {}) => {
    await act(async () => { await hook.result.current.sheetProps.live!.cast({ name: 'Divine Favor', spellLevel: 1, slotLevel: 1, ritual: false, spend: true, concentration: { spell: 'Divine Favor' }, ...over }); });
  };
  const asks = () => hook.result.current.sheetProps.live!.effectAsks!({ name: 'Divine Favor', spellLevel: 1, slotLevel: 1, ritual: false, spend: true });
  return { hook, order, lines, rollTotal, requestCombat, castFromItem, emitEffectApply, sheet: () => stored.data as unknown as { concentration?: { spell: string }; spellcasting: { slots: Record<string, { expended: number }> } }, cast, asks, problem: () => hook.result.current.sheetProblem, inventory: () => (stored.data as unknown as { inventory: unknown[] }).inventory };
}
const token = (id: string, characterId: string | null = null) => ({ id, name: id, characterId }) as unknown as Token;
/** One of c1's tokens; its player is "u". */
const mine = (id: string, controlledBy: string | null = 'u') => ({ ...token(id, 'c1'), controlledBy }) as Token;
const select = (t: Token) => useGameStore.setState({ tokens: { [t.id]: t }, selectedTokenId: t.id });
const mark = { name: "Hunter's Mark", concentration: { spell: "Hunter's Mark" } };

beforeEach(() => { vi.clearAllMocks(); useGameStore.getState().clearGameState(); useTargets.setState({ choice: null, refusal: null, result: null }); });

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
    // Its Undo gives the slot back.
    expect(mocks.updateCharacter.mock.calls[0][1].castEventId).toBe('e1');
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

describe('a cast without a target at the table', () => {
  const onMap = () => useGameStore.getState().setTokens([mine('me'), token('orc')], 'm');

  it.each(['auto', 'suggest', 'manual'])('is told to the server and happens once: %s', async (mode) => {
    onMap();
    const { cast, order, lines, requestCombat, emitEffectApply, sheet } = setup({ automation: { attackDamage: mode } });
    await cast({ id: 'df' });
    expect(order).toEqual(['told', 'saved', 'applied']);
    expect(requestCombat.mock.calls).toEqual([[expect.objectContaining({ kind: 'cast', mapId: 'm', actorTokenId: 'me', targetTokenIds: [], spell: { name: 'Divine Favor', slotLevel: 1, id: 'df' } }), true]]);
    expect(emitEffectApply.mock.calls[0][0].castEventId).toBe('e1');
    expect(sheet().spellcasting.slots['1'].expended).toBe(1);
    expect(sheet().concentration?.spell).toBe('Divine Favor');
    // The event is its line.
    expect(lines).toEqual([]);
  });

  it('keeps the line of a cast sent at targets: an area that holds nobody has no event to show', async () => {
    onMap();
    const { cast, lines, requestCombat } = setup();
    await cast({ castEventId: 'e1' });
    expect(requestCombat).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
  });

  it('costs nothing where the server refuses, and "Cast anyway" does it once', async () => {
    onMap();
    const refused = { told: { ok: false, error: 'You cannot speak here', anyway: true } as object };
    const { cast, order, requestCombat, sheet } = setup(refused);
    const takenLater = vi.fn();
    await cast({ takenLater });
    expect(order).toEqual(['told']);
    expect(takenLater).not.toHaveBeenCalled();
    expect(useTargets.getState().refusal).toMatchObject({ text: 'You cannot speak here', anyway: true, sheet: 'c1' });
    refused.told = { ok: true, eventId: 'e2' };
    await act(async () => { await sendTargets(true); });
    expect(requestCombat).toHaveBeenLastCalledWith(expect.objectContaining({ anyway: true }), true);
    expect(order).toEqual(['told', 'told', 'saved', 'applied']);
    expect(sheet().spellcasting.slots['1'].expended).toBe(1);
    expect(takenLater).toHaveBeenCalledOnce();
  });

  it.each([['taken', { ok: true, eventId: 'e1' }, true], ['taken with a warning', { ok: true, eventId: 'e1', warning: 'Silence may stop it.' }, true], ['refused', { ok: false, error: 'No action is left.' }, false]])(
    'answers whether the sheet took it: %s', async (_what, told, expected) => {
      onMap();
      const { hook } = setup({ told });
      const takenLater = vi.fn();
      let taken: unknown;
      await act(async () => { taken = await hook.result.current.sheetProps.live!.cast({ name: 'Divine Favor', spellLevel: 1, slotLevel: 1, ritual: false, spend: true, takenLater }); });
      expect(taken).toBe(expected);
      // The answer says it: nothing is left to call later.
      expect(takenLater).not.toHaveBeenCalled();
    });

  it('is sent to nobody with no slot left', async () => {
    onMap();
    const { cast, requestCombat } = setup({ expended: 4 });
    await cast();
    expect(requestCombat).not.toHaveBeenCalled();
    expect(useTargets.getState().refusal?.text).toBeTruthy();
  });

  it('rolls the damage and healing of a cast told to the combat for its event', async () => {
    onMap();
    const { cast, rollTotal } = setup();
    await cast({ damage: { expression: '1d4', purpose: 'Divine Favor damage' }, heal: { expression: '1d8', purpose: 'Divine Favor healing' } as never });
    expect(rollTotal.mock.calls.map((roll) => roll[3])).toEqual(['e1', 'e1']);
  });

  it('says a total typed from real dice, which stands nowhere else', async () => {
    onMap();
    const { cast, order, lines, requestCombat } = setup({ realDice: true });
    await cast({ damage: { expression: '1d4', purpose: 'x' } });
    expect(requestCombat).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['told', 'saved', 'applied', 'rolled', 'said']);
    expect(lines[0]![0]).toMatch(/rolls Divine Favor.*7/);
  });

  it('sends its ritual or its feature, and no metamagic that needs a roll or a save', async () => {
    onMap();
    const { cast, requestCombat } = setup();
    await cast({ ritual: true, slotLevel: null, spend: false, metamagic: ['Subtle Spell', 'Heightened Spell'] });
    expect(requestCombat.mock.calls[0][0]).toMatchObject({ castFrom: 'ritual', casting: { metamagic: ['Subtle Spell'] } });
    expect(requestCombat.mock.calls[0][0]).not.toHaveProperty('spell.slotLevel');
  });

  it('says the feature it came from and the options the server is not asked to check, as the chat line did', async () => {
    onMap();
    const { cast, requestCombat } = setup();
    await cast({ slotLevel: null, spend: false, innate: { key: 'k', source: 'Infernal Legacy', level: 2 } as never, metamagic: ['Subtle Spell', 'Heightened Spell'], overchannel: true });
    expect(requestCombat.mock.calls[0][0]).toMatchObject({ castFrom: 'feature', casting: { metamagic: ['Subtle Spell'] }, said: { from: 'Infernal Legacy', options: ['Heightened Spell', 'Overchannel'] } });
    requestCombat.mockClear();
    await cast();
    expect(requestCombat.mock.calls[0][0]).not.toHaveProperty('said');
  });

  it('is told of a wand too, by its name and level, before its charge is taken', async () => {
    onMap();
    const { hook, order, lines, requestCombat, castFromItem } = setup({ inventory: [{ name: 'Wand of Fireballs', charges: { max: 7, used: 0, recharge: 'dawn' } }] });
    await act(async () => { hook.result.current.sheetProps.live!.items!.table!.cast(0, 'Wand of Fireballs', 'Fireball'); });
    expect(requestCombat.mock.calls).toEqual([[expect.objectContaining({ kind: 'cast', actorTokenId: 'me', targetTokenIds: [], spell: { name: 'Fireball', slotLevel: 3 }, castFrom: 'item', said: { from: 'Wand of Fireballs' } }), true]]);
    expect(order.slice(0, 2)).toEqual(['told', 'charge']);
    expect(castFromItem).toHaveBeenCalledTimes(1);
    expect(lines).toEqual([]);
  });

  it('takes no charge where the server refuses the wand\'s cast', async () => {
    onMap();
    const { hook, castFromItem } = setup({ told: { ok: false, error: 'No action is left.' }, inventory: [{ name: 'Wand of Fireballs', charges: { max: 7, used: 0, recharge: 'dawn' } }] });
    await act(async () => { hook.result.current.sheetProps.live!.items!.table!.cast(0, 'Wand of Fireballs', 'Fireball'); });
    expect(castFromItem).not.toHaveBeenCalled();
    expect(useTargets.getState().refusal?.text).toContain('No action is left');
  });

  it('is told for the token in the fight, where the character has two on the map', async () => {
    useGameStore.getState().setTokens([mine('spare'), mine('fighting')], 'm');
    useGameStore.setState({ combat: { ...useGameStore.getState().combat, active: true, combatants: [{ tokenId: 'fighting' }] as never } });
    const { cast, requestCombat } = setup();
    await cast();
    expect(requestCombat.mock.calls[0][0]).toMatchObject({ actorTokenId: 'fighting' });
  });

  it('is told for the token on the token layer, where another stands on the spirit layer', async () => {
    useGameStore.getState().setTokens([{ ...mine('ghost'), layer: TokenLayer.SPIRIT }, mine('me')], 'm');
    const { cast, requestCombat } = setup();
    await cast();
    expect(requestCombat.mock.calls[0]?.[0]).toMatchObject({ actorTokenId: 'me' });
  });

  it('is told by the DM for a token nobody controls', async () => {
    useGameStore.getState().setTokens([mine('me', null)], 'm');
    const { cast, requestCombat } = setup({ gm: true });
    await cast();
    expect(requestCombat).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => void, Parameters<typeof setup>[0], Partial<CastRequest>]>([
    ['without a token on the map', () => useGameStore.getState().setTokens([token('orc')], 'm'), {}, {}],
    ['with a token the DM controls', () => useGameStore.getState().setTokens([mine('me', null)], 'm'), {}, {}],
    ['with a token another player controls', () => useGameStore.getState().setTokens([mine('me', 'other')], 'm'), {}, {}],
    ['without a table', onMap, { noTable: true }, {}],
    ['as a reaction, which has its card', onMap, {}, { cost: 'reaction' }],
  ])('stays the sheet\'s own %s', async (_what, arrange, opts, over) => {
    arrange();
    const { cast, lines, requestCombat, sheet } = setup(opts);
    await cast(over);
    expect(requestCombat).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
    expect(sheet().spellcasting.slots['1'].expended).toBe(1);
  });
});
