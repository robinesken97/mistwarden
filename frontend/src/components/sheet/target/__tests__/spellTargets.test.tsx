// Added for Mistwarden on 2026-12-25.
/** "First the spell, then the target" on the sheet's Spells tab: what each kind of spell sends, and what the sheet spends for it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/contexts/ToastContext';
import { queryKeys } from '@/hooks/queries';
import { queryClient } from '@/lib/queryClient';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { casterEffect } from '@/utils/castEffect';
import { useGameStore } from '@/stores/gameStore';
import { CAST_UNROLLED, MAY_BE_CAST, WITHOUT_TARGET, placeTargetArea, pressTarget, tableSeen, useTargets } from '@/stores/targetStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import type { Character, Token } from '@/types';
import type { SpellSummary } from '@/types/spells';
import { PLACE_SPELL_AREA_EVENT, SpellAreaCampaign, type SpellAoE } from '@/utils/spells';
import Sheet from '../../Sheet';

const socket = vi.hoisted(() => ({
  requestCombat: vi.fn(async (_request: Record<string, unknown>, _quiet: boolean): Promise<object> => ({ ok: true, eventId: 'e1', groupId: 'g1' })),
  answerDamage: vi.fn(), emitEffectEnd: vi.fn(), on: vi.fn(), off: vi.fn(),
}));
const campaign = vi.hoisted(() => ({ campaign: { automation: { attackDamage: 'auto' } } as object, userRole: 'PLAYER', viewedMap: { id: 'm', gridSize: 50, width: 3000, height: 3000 } as object | null }));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket, status: 'connected' }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => campaign }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));

const CAMPAIGN = 'k-aim';
const library: SpellSummary[] = [];
function spell(name: string, level: number, range: string, more: Partial<SpellSummary> = {}, description = '', own: object = {}) {
  const id = `aim-${name.toLowerCase().replace(/\W+/g, '-')}`;
  library.push({
    id, name, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, level, school: 'evocation', castingTime: '1 action', range, components: 'V, S', duration: 'Instantaneous',
    concentration: false, ritual: false, area: null, updatedAt: '2026-01-01T00:00:00Z', ...more,
  } as unknown as SpellSummary);
  queryClient.setQueryData(['campaign-spell', CAMPAIGN, id], { ...library[library.length - 1], description });
  return { name, level, prepared: true, concentration: !!more.concentration, ritual: !!more.ritual, librarySpellId: id, libraryAppliedId: id, librarySyncedAt: '2026-01-02T00:00:00Z', ...own };
}
const HIGHER = (text: string) => `\n\n**At Higher Levels.** ${text}`;
// Only in the library: a feature gives it.
spell('Hellish Rebuke', 1, '60 feet', { saveAbility: 'dexterity', damage: '2d10 fire' });
const spells = [
  spell('Fire Bolt', 0, '120 feet', { attackType: 'ranged', damage: '1d10 fire', higherLevel: 'cantrip:1d10' }),
  spell('Eldritch Blast', 0, '120 feet', { attackType: 'ranged', damage: '1d10 force' }),
  spell('Acid Splash', 0, '60 feet', { saveAbility: 'dexterity', damage: '1d6 acid' }, 'Choose one creature within range, or choose two creatures within range that are within 5 feet of each other.'),
  spell('Bless', 1, '30 feet', { duration: 'Concentration, up to 1 minute', concentration: true }, `You bless up to three creatures of your choice within range.${HIGHER('When you cast this spell using a spell slot of 2nd level or higher, you can target one additional creature for each slot level above 1st.')}`),
  spell('Cure Wounds', 1, 'Touch', { healing: '1d8+mod', higherLevel: '1d8' }, 'A creature you touch regains a number of hit points.'),
  spell('Guiding Bolt', 1, '120 feet', { attackType: 'ranged', damage: '4d6 radiant', higherLevel: '1d6' }),
  spell('Magic Missile', 1, '120 feet', { damage: '1d4+1 force', projectiles: 3, projectilesPerSlot: 1 }),
  spell('Sleep', 1, '90 feet', { hpPool: '5d8', damage: '5d8' } as never),
  spell('Scorching Ray', 2, '120 feet', { attackType: 'ranged', damage: '2d6 fire', projectiles: 3, projectilesPerSlot: 1 }),
  spell('Fireball', 3, '150 feet', { saveAbility: 'dexterity', damage: '8d6 fire', higherLevel: '1d6', area: { shape: 'sphere', sizeFt: 20 } as never }),
  spell('Costly Bolt', 3, '60 feet', { attackType: 'ranged', damage: '6d6 fire', components: 'V, S, M (a ruby worth at least 50 gp)' }),
  spell('Blight', 3, '30 feet', { saveAbility: 'constitution', damage: '8d8 necrotic' }, 'Necromantic energy washes over a creature of your choice.'),
  // Its library row has no dice: they are the weapon's, which the cast puts on the caster.
  spell('Spiritual Weapon', 2, '60 feet', { attackType: 'melee', higherLevel: null }),
];
// Lasting areas, for the Place area offer: not in the caster's usual list.
const web = spell('Web', 2, '60 feet', { saveAbility: 'dexterity', area: { shape: 'cube', sizeFt: 20 } as never, duration: 'Concentration, up to 1 hour', concentration: true });
const grease = spell('Grease', 1, '60 feet', { saveAbility: 'dexterity', area: { shape: 'cube', sizeFt: 10 } as never, duration: '1 minute' });
const misty = spell('Misty Step', 2, 'Self', { castingTime: '1 bonus action' });
queryClient.setQueryData(queryKeys.campaignSpells(CAMPAIGN), library);

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const full = { '1': { total: 4, expended: 0 } } as Record<string, { total: number; expended: number }>;
const caster = (slots: object = full, more: object = {}, casting: object = {}, level = 5): Character => ({
  id: 'c1', name: 'Ilse', gameSystem: 'FIFTH_EDITION', campaignId: CAMPAIGN,
  data: {
    characterName: 'Ilse', class: 'Sorcerer', level, classes: [{ name: 'Sorcerer', level }], proficiencyBonus: 3,
    stats: { strength: score(10), dexterity: score(14), constitution: score(14), intelligence: score(10), wisdom: score(10), charisma: score(18) },
    skills: {}, speed: 30, inventory: [], attacks: [], conditions: [], hp: { current: 30, maximum: 40, temporary: 0 }, armorClass: 13,
    spellcasting: { ability: 'charisma', slots, spells, ...casting }, ...more,
  },
}) as unknown as Character;
/** With Metamagic and the points for it. */
const sorcerer = (...options: string[]) => withPoints(5, ...options);
const withPoints = (points: number, ...options: string[]) => caster({ '1': { total: 4, expended: 0 } , '3': { total: 2, expended: 0 } }, {
  choices: options.map((option) => ({ feature: 'class:sorcerer:metamagic', option })), featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 5 - points, recharge: 'long' } }],
});

const cast = vi.fn();
const live = (over: Partial<SheetLive> = {}) => ({ slotsOnCast: 'auto', concentrationMode: 'suggest', cast, markSlot: vi.fn(), setPrepared: vi.fn(), setInnateUsed: vi.fn(), ...over }) as unknown as SheetLive;
/** Gives back what the sheet becomes meanwhile. */
async function open(character = caster(), over?: Partial<SheetLive>) {
  const sheet = (c: Character, o = over) => <QueryClientProvider client={queryClient}><ToastProvider><Sheet character={c} live={live(o)} onRoll={vi.fn()} /></ToastProvider></QueryClientProvider>;
  const { rerender } = render(sheet(character));
  await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
  return (c: Character, o?: Partial<SheetLive>) => act(async () => rerender(sheet(c, o)));
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const row = (name: string) => within(screen.getByRole('button', { name }).closest<HTMLElement>('[data-row-item]')!);
/** The row's Cast pressed; its text is read first where it counts. */
const press = async (name: string) => { await userEvent.click(row(name).getByRole('button', { name: /^Cast/ })); await act(async () => { await Promise.resolve(); }); };
const bar = () => waitFor(() => { expect(useTargets.getState().choice).not.toBeNull(); return useTargets.getState().choice!; });
const mark = (...ids: string[]) => act(async () => { for (const id of ids) pressTarget(id); });
const place = () => act(async () => placeTargetArea({ shape: 'sphere', anchorX: 500, anchorY: 500, angle: 0, sizeFt: 20, widthFt: null, exact: true }));
const sent = () => socket.requestCombat.mock.calls.map(([request]) => request);
const answer = async (name: string | RegExp) => { await userEvent.click(await waitFor(() => button(name))); };
/** The row of the level menu. */
const level = (name: string) => userEvent.click(screen.getByRole('menuitem', { name: new RegExp(`^${name}`) }));
const pick = (name: RegExp) => userEvent.click(screen.queryByRole('radio', { name }) ?? screen.getByRole('switch', { name }));
const token = (id: string, x: number, more: object = {}) => ({ id, name: id, position: { x, y: 2 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, conditions: [], ...more }) as unknown as Token;

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  Object.assign(campaign, { campaign: { automation: { attackDamage: 'auto' } }, userRole: 'PLAYER', viewedMap: { id: 'm', gridSize: 50, width: 3000, height: 3000 } });
  useGameStore.getState().clearGameState();
  useGameStore.setState({ tokens: { pc: token('pc', 2, { characterId: 'c1' }), orc: token('orc', 5), wolf: token('wolf', 6), ally: token('ally', 3) }, tokenOrder: ['pc', 'orc', 'wolf', 'ally'] });
  useTargets.setState({ choice: null, marks: [], area: null, picked: null, sending: false, refusal: null, result: null, offer: null, last: null, lost: null, drawn: null, sent: {}, aside: [] });
  useTableChrome.setState({ targetFootSlot: null });
});

describe('a press goes to the map first', () => {
  it('a spell attack: at the pressed creature, the slot spent once after the server took it', async () => {
    await open();
    await press('Guiding Bolt');
    expect(await bar()).toMatchObject({ need: { kind: 'one' }, mode: 'normal', reachFt: { near: 120 } });
    expect([cast.mock.calls.length, socket.requestCombat.mock.calls.length]).toEqual([0, 0]);
    await mark('orc');
    expect(sent()).toEqual([expect.objectContaining({ kind: 'attack', targetTokenId: 'orc', spell: expect.objectContaining({ name: 'Guiding Bolt' }) })]);
    expect(cast).toHaveBeenCalledTimes(1);
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 1, spend: true, damage: undefined }));
  });

  it('a refusal and an answer that never came spend nothing, and the same press again counts once', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'You are in a form' }).mockResolvedValueOnce({ ok: false, error: 'No answer', local: true });
    await open();
    await press('Guiding Bolt');
    await bar();
    await mark('orc');
    expect(useTargets.getState().refusal?.text).toBe('You are in a form');
    await mark('orc');
    expect(cast).not.toHaveBeenCalled();
    await mark('orc');
    expect(cast).toHaveBeenCalledTimes(1);
    const ids = sent().map((r) => r.requestId);
    expect(ids[2]).toBe(ids[1]);
    expect(ids[1]).not.toBe(ids[0]);
  });

  describe('with real dice', () => {
    beforeEach(() => localStorage.setItem('sheet-view:c1', JSON.stringify({ realDice: true })));
    afterEach(() => localStorage.removeItem('sheet-view:c1'));

    it('a spell attack asks for its d20, and is cast once it is typed', async () => {
      await open();
      await press('Guiding Bolt');
      await bar();
      await mark('orc');
      expect([cast.mock.calls.length, sent().length]).toEqual([0, 0]);
      await userEvent.type(screen.getByRole('textbox', { name: /^Your d20/ }), '12{Enter}');
      expect(sent()).toEqual([expect.objectContaining({ kind: 'attack', typed: [12] })]);
      expect(cast).toHaveBeenCalledTimes(1);
    });

    it('a spell of several attacks asks for every d20 before the first is sent', async () => {
      await open();
      await press('Eldritch Blast');
      await bar();
      await mark('orc', 'wolf');
      await answer('Cast 2 of 2');
      expect(sent()).toEqual([]);
      await userEvent.type(screen.getByRole('textbox', { name: /^Attack 1: your d20/ }), '9');
      await userEvent.type(screen.getByRole('textbox', { name: /^Attack 2: your d20/ }), '18{Enter}');
      expect(sent().map((r) => [r.targetTokenId, r.typed])).toEqual([['orc', [9]], ['wolf', [18]]]);
    });

    it('an answer that never came is sent again with the dice as they lie', async () => {
      socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'No answer', local: true });
      await open();
      await press('Guiding Bolt');
      await bar();
      await mark('orc');
      await userEvent.type(screen.getByRole('textbox', { name: /^Your d20/ }), '12{Enter}');
      await mark('orc');
      expect(screen.queryByRole('textbox', { name: /d20/ })).toBeNull();
      const [first, again] = sent();
      expect(again).toEqual(first);
    });

    it('darts that hit by themselves ask for the one die that counts for all of them, and Back spends nothing', async () => {
      await open();
      await press('Magic Missile');
      await bar();
      await mark('orc', 'orc', 'wolf');
      await answer('Cast 3 of 3');
      expect(sent()).toEqual([]);
      expect(screen.getByText(/^One roll counts for every dart\./)).toBeInTheDocument();
      await answer('Back');
      expect([cast.mock.calls.length, sent().length, useTargets.getState().marks.length]).toEqual([0, 0, 3]);
      await answer('Cast 3 of 3');
      await userEvent.type(screen.getByRole('textbox', { name: /^Your 1d4 force, \+1 is added/ }), '3{Enter}');
      expect(sent()).toEqual([expect.objectContaining({ kind: 'darts', typed: [3] })]);
      expect(cast).toHaveBeenCalledTimes(1);
    });

    it('any other spell is cast as before, with no target asked for', async () => {
      await open();
      await press('Acid Splash');
      expect([useTargets.getState().choice, sent().length]).toEqual([null, 0]);
      expect(cast).toHaveBeenCalledTimes(1);
    });
  });

  it('pressed again the choice ends, and nothing is cast', async () => {
    await open();
    await press('Guiding Bolt');
    await bar();
    await press('Guiding Bolt');
    expect(useTargets.getState().choice).toBeNull();
    expect(cast).not.toHaveBeenCalled();
  });

  it('a cantrip spends no slot', async () => {
    await open();
    await press('Fire Bolt');
    await bar();
    await mark('orc');
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: null, spend: false }));
  });

  it('Eldritch Blast asks for each of its beams from 5th level on, one creature as often as wanted', async () => {
    await open();
    await press('Eldritch Blast');
    expect((await bar()).need).toEqual({ kind: 'rays', count: 2 });
    await mark('orc', 'orc');
    await answer('Cast 2 of 2');
    expect(sent().map((r) => [r.targetTokenId, r.groupId])).toEqual([['orc', undefined], ['orc', 'g1']]);
    expect(cast).toHaveBeenCalledTimes(1);
  });

  it('Scorching Ray has a ray more with a higher slot, and the slot chosen in the bar is the one spent', async () => {
    await open(caster({ '2': { total: 1, expended: 0 }, '3': { total: 1, expended: 0 } }));
    await press('Scorching Ray');
    expect((await bar()).need).toEqual({ kind: 'rays', count: 3 });
    await userEvent.click(screen.getByRole('combobox', { name: 'Slot level' }));
    await userEvent.click(screen.getByRole('option', { name: '3rd level' }));
    await mark('orc', 'orc', 'wolf', 'wolf');
    await answer('Cast 4 of 4');
    expect(sent()).toHaveLength(4);
    expect(cast.mock.calls.map(([request]) => request.slotLevel)).toEqual([3]);
  });

  it('Magic Missile: a target for each dart, one request for all of them, and the slot only once it is taken', async () => {
    await open(caster({ '1': { total: 1, expended: 0 }, '2': { total: 1, expended: 0 } }));
    await press('Magic Missile');
    expect(await bar()).toMatchObject({ need: { kind: 'rays', count: 3, darts: true }, reachFt: { near: 120 } });
    expect(useTargets.getState().choice!.mode).toBeUndefined();
    expect(screen.getByText('Choose a target for each dart.')).toBeInTheDocument();
    await mark('orc', 'wolf', 'orc');
    await userEvent.click(button('Take back a dart from wolf'));
    await mark('ally');
    expect([cast.mock.calls.length, sent().length]).toEqual([0, 0]);
    await answer('Cast 3 of 3');
    expect(sent()).toEqual([expect.objectContaining({
      kind: 'darts', targetTokenIds: ['orc', 'ally'], darts: [2, 1], damage: expect.objectContaining({ expression: '1d4+1', parts: [{ expression: '1d4+1', type: 'force' }] }), spell: expect.objectContaining({ name: 'Magic Missile', slotLevel: 1 }),
    })]);
    expect(cast.mock.calls.map(([request]) => [request.slotLevel, request.spend, request.damage])).toEqual([[1, true, undefined]]);
  });

  it('Magic Missile: a dart more with a higher slot, a refusal and every way out spend nothing', async () => {
    await open(caster({ '1': { total: 1, expended: 0 }, '2': { total: 1, expended: 0 } }));
    await press('Magic Missile');
    await bar();
    await userEvent.click(screen.getByRole('combobox', { name: 'Slot level' }));
    await userEvent.click(screen.getByRole('option', { name: '2nd level' }));
    await mark('orc', 'orc', 'orc', 'orc');
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'No.' });
    await answer('Cast 4 of 4');
    expect(sent()).toEqual([expect.objectContaining({ darts: [4], spell: expect.objectContaining({ slotLevel: 2 }) })]);
    await answer('Cancel');
    await press('Magic Missile');
    await bar();
    await press('Magic Missile');
    expect(useTargets.getState().choice).toBeNull();
    expect(cast).not.toHaveBeenCalled();
  });

  it('a save on one creature, and Acid Splash on two', async () => {
    await open(caster({ '3': { total: 1, expended: 0 } }));
    await press('Blight');
    expect((await bar()).need).toEqual({ kind: 'one' });
    await mark('orc');
    expect(sent()).toEqual([expect.objectContaining({ kind: 'save', targetTokenIds: ['orc'] })]);
    await press('Acid Splash');
    await waitFor(() => expect(useTargets.getState().choice?.need).toEqual({ kind: 'several', max: 2 }));
  });

  it('an area is placed: the request names the place and no creature', async () => {
    await open(caster({ '3': { total: 1, expended: 0 } }));
    await press('Fireball');
    expect((await bar()).need).toMatchObject({ kind: 'area', area: { shape: 'sphere', sizeFt: 20 } });
    await place();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ kind: 'save', area: expect.any(Object) });
    expect(sent()[0].targetTokenIds ?? []).toEqual([]);
    expect(cast).toHaveBeenCalledTimes(1);
  });
});

describe('a weapon the cast puts on the caster (Spiritual Weapon)', () => {
  const cleric = () => caster({ '2': { total: 3, expended: 0 } });
  it('at a target the first attack rolls the weapon\'s damage, and the sheet casts once, its effect not held back', async () => {
    await open(cleric());
    await press('Spiritual Weapon');
    await bar();
    await mark('orc');
    expect(sent()).toEqual([expect.objectContaining({ kind: 'attack', targetTokenId: 'orc', damage: { expression: '1d8+4', parts: [{ expression: '1d8+4', type: 'force' }], terms: [expect.objectContaining({ kind: 'ability', amount: 4 })] } })]);
    expect(cast).toHaveBeenCalledTimes(1);
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ name: 'Spiritual Weapon', slotLevel: 2, spend: true }));
    expect(casterEffect(cast.mock.calls[0][0])?.name).toBe('Spiritual Weapon');
  });

  it.each([['Start it', undefined], ['No effect', true]] as const)('on suggest the effect is asked about once, before the target: %s', async (said, noEffect) => {
    await open(cleric(), { effectAsks: () => true });
    await press('Spiritual Weapon');
    await answer(said);
    await bar();
    await mark('orc');
    expect(cast.mock.calls.map(([r]) => r.noEffect)).toEqual([noEffect]);
    expect(screen.queryByRole('button', { name: 'Start it' })).toBeNull();
  });

  it('on suggest "Without target" after the question casts with that answer, and asks nothing again', async () => {
    await open(cleric(), { effectAsks: () => true });
    await press('Spiritual Weapon');
    await answer('No effect');
    const choice = await bar();
    await act(async () => choice.without!());
    expect(screen.queryByRole('button', { name: 'Start it' })).toBeNull();
    expect(cast.mock.calls.map(([r]) => r.noEffect)).toEqual([true]);
  });
});

describe('a readied spell let go, with an effect of its own, in Suggest', () => {
  const letGo = () => open(caster({ '2': { total: 3, expended: 0 } }), { effectAsks: () => true, letGo: { name: 'Spiritual Weapon', slotLevel: 2 } });

  it.each([['Start it', undefined], ['No effect', true]] as const)('asks about the effect once, then takes the target: %s', async (said, noEffect) => {
    await letGo();
    await press('Spiritual Weapon');
    await answer(said);
    await bar();
    await mark('orc');
    expect(cast.mock.calls.map(([r]) => [r.noEffect, r.spend])).toEqual([[noEffect, false]]);
    expect(screen.queryByRole('button', { name: 'Start it' })).toBeNull();
  });

  it('asks once without a target too', async () => {
    await letGo();
    await press('Spiritual Weapon');
    await answer('No effect');
    const choice = await bar();
    await act(async () => choice.without!());
    expect(screen.queryByRole('button', { name: 'Start it' })).toBeNull();
    expect(cast.mock.calls.map(([r]) => [r.noEffect, r.spend])).toEqual([[true, false]]);
  });
});

describe('Bless, heals and touch', () => {
  it('Bless takes three, one more with each level, and casts at the level in the bar', async () => {
    await open(caster({ '1': { total: 4, expended: 0 }, '2': { total: 2, expended: 0 } }));
    await press('Bless');
    const choice = await bar();
    expect(choice).toMatchObject({ need: { kind: 'several', max: 3 }, self: true, levels: { at: 1, of: [1, 2] } });
    expect(choice.source.ring).toContain('ring-help');
    expect(screen.getByText('Choose up to 3 targets on the map.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Slot level' }));
    await userEvent.click(screen.getByRole('option', { name: '2nd level' }));
    expect(screen.getByText('Choose up to 4 targets on the map.')).toBeInTheDocument();
    await mark('pc', 'ally');
    await answer('Cast on 2');
    expect(sent()).toEqual([expect.objectContaining({ kind: 'effect', targetTokenIds: ['pc', 'ally'] })]);
    expect(cast.mock.calls.map(([r]) => [r.slotLevel, r.spend])).toEqual([[2, true]]);
  });

  it('Cure Wounds reaches 5 feet, and the server rolls it whatever the campaign does with slots', async () => {
    await open(caster(), { slotsOnCast: 'manual' });
    await press('Cure Wounds');
    expect((await bar()).reachFt).toEqual({ near: 5 });
    await mark('ally');
    expect(sent()).toEqual([expect.objectContaining({ kind: 'heal', targetTokenIds: ['ally'] })]);
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ spend: false, heal: expect.objectContaining({ onServer: true }) }));
  });
});

describe('what is asked before', () => {
  it('a pact slot is spent at its own level', async () => {
    await open(caster({}, {}, { pactSlots: { level: 3, total: 2, expended: 0 } }));
    await press('Guiding Bolt');
    expect(useTargets.getState().choice).toBeNull();
    await level('3rd level');
    await bar();
    await mark('orc');
    expect(sent()[0]).toMatchObject({ spell: { slotLevel: 3 } });
    expect(cast.mock.calls.map(([r]) => [r.slotLevel, r.spend])).toEqual([[3, true]]);
  });

  it('concentration is asked about once, before the target', async () => {
    await open(caster(full, { concentration: { spell: 'Hex' } }));
    await press('Bless');
    await waitFor(() => expect(screen.getByRole('dialog', { name: /Bless/ })).toHaveTextContent('End concentration on Hex?'));
    expect(useTargets.getState().choice).toBeNull();
    await answer('End it');
    await bar();
    await mark('ally');
    await answer('Cast on 1');
    expect(cast).toHaveBeenCalledTimes(1);
    expect(cast.mock.calls[0][0].keepConcentration).toBeFalsy();
  });

  it('Careful Spell: whom to spare first, then the place', async () => {
    await open(sorcerer('careful spell'));
    await press('Fireball');
    await pick(/^Careful/);
    await level('3rd level');
    expect((await bar()).words).toEqual({ line: 'Choose up to 4 creatures to spare.', done: 'Spare' });
    expect(screen.queryByRole('button', { name: 'Without target' })).toBeNull();
    await mark('ally');
    await answer('Spare 1');
    expect(socket.requestCombat).not.toHaveBeenCalled();
    await waitFor(() => expect(useTargets.getState().choice?.need.kind).toBe('area'));
    await place();
    expect(sent()[0]).toMatchObject({ kind: 'save', casting: { metamagic: ['Careful Spell'], careful: ['ally'] } });
    expect(cast.mock.calls.map(([r]) => [r.metamagic, r.slotLevel])).toEqual([[['Careful Spell'], 3]]);
  });

  describe('Sculpt Spells', () => {
    // Two creatures in the area placed (the orc and the wolf); the ally stands outside, and the caster is never listed.
    const evoker = (more: object = {}) => caster({ '3': { total: 1, expended: 0 } }, { featuresAndTraits: [{ name: 'Sculpt Spells', description: '' }], ...more });
    const over = (feet: number) => act(async () => placeTargetArea({ shape: 'sphere', anchorX: 300, anchorY: 3000 * 50 - 125, angle: 0, sizeFt: feet, widthFt: null, exact: true }));

    it('asks whom to spare once the area lies, from the creatures in it, and sends them', async () => {
      await open(evoker());
      await press('Fireball');
      await bar();
      await over(5);
      expect((await bar()).words).toEqual({ line: 'Choose up to 4 creatures to spare.', done: 'Spare', none: 'Spare nobody' });
      const list = within(screen.getByRole('list', { name: 'Creatures in the area' }));
      expect(list.getAllByRole('button').map((b) => b.textContent)).toEqual([expect.stringContaining('orc'), expect.stringContaining('wolf')]);
      await mark('ally', 'pc');
      expect(useTargets.getState().marks).toEqual([]);
      expect([cast.mock.calls.length, sent().length]).toEqual([0, 0]);
      await userEvent.click(list.getByRole('button', { name: /wolf/ }));
      expect(list.getByRole('button', { name: /wolf/ })).toHaveAttribute('aria-pressed', 'true');
      await answer('Spare 1');
      expect(sent()).toEqual([expect.objectContaining({ kind: 'save', targetTokenIds: [], area: expect.objectContaining({ sizeFt: 5 }), casting: { sculpt: ['wolf'] } })]);
      expect(cast).toHaveBeenCalledTimes(1);
      expect(useTargets.getState().result).toMatchObject({ eventIds: ['e1'] });
    });

    it('nobody is an answer too; left, nothing is cast', async () => {
      await open(evoker());
      await press('Fireball');
      await bar();
      await over(5);
      await answer('Cancel');
      expect([cast.mock.calls.length, sent().length, useTargets.getState().choice]).toEqual([0, 0, null]);
      await press('Fireball');
      await bar();
      await over(5);
      await answer('Spare nobody');
      expect(sent()).toHaveLength(1);
      expect(sent()[0]).not.toHaveProperty('casting');
    });

    it('is not asked over an area with nobody else seen in it, nor of a caster without the feature', async () => {
      await open(evoker());
      await press('Fireball');
      await bar();
      await place();
      expect(sent()).toHaveLength(1);
      cleanup();
      await open(caster({ '3': { total: 1, expended: 0 } }));
      await press('Fireball');
      await bar();
      await over(5);
      expect(sent()).toHaveLength(2);
    });
  });

  it('Twinned Spell takes a second creature, and is not offered where the spell takes several', async () => {
    await open(sorcerer('twinned spell'));
    await press('Guiding Bolt');
    await pick(/^Twinned/);
    await level('1st level');
    expect((await bar()).need).toEqual({ kind: 'several', max: 2, min: 2 });
    expect(screen.getByText('Choose 2 targets on the map.')).toBeInTheDocument();
    await mark('orc');
    expect(button(/^Cast on/)).toBeDisabled();
    await mark('wolf');
    await answer('Cast on 2');
    expect(sent().map((r) => r.targetTokenId)).toEqual(['orc', 'wolf']);
    expect(cast.mock.calls.map(([r]) => [r.metamagic, r.spend])).toEqual([[['Twinned Spell'], true]]);
    await press('Bless');
    await bar();
    expect(screen.queryByRole('radio', { name: /^Twinned/ })).toBeNull();
  });

  it('Heightened Spell names its creature first', async () => {
    await open(sorcerer('heightened spell', 'careful spell'));
    await press('Blight');
    expect(screen.queryByRole('radio', { name: /^Careful/ })).toBeNull();
    await pick(/^Heightened/);
    await level('3rd level');
    expect((await bar()).words?.line).toBe('Choose who has Disadvantage on the save.');
    await mark('wolf');
    await waitFor(() => expect(useTargets.getState().choice?.words).toBeUndefined());
    expect([socket.requestCombat.mock.calls.length, cast.mock.calls.length]).toEqual([0, 0]);
    await mark('orc');
    expect(useTargets.getState().refusal?.text).toBe('The creature with Disadvantage must be a target.');
    expect([socket.requestCombat.mock.calls.length, cast.mock.calls.length]).toEqual([0, 0]);
    await mark('wolf');
    expect(sent()).toEqual([expect.objectContaining({ targetTokenIds: ['wolf'], casting: { metamagic: ['Heightened Spell'], heightened: 'wolf' } })]);
  });

  it('"Without target" drops what only targets give', async () => {
    await open(sorcerer('twinned spell'));
    await press('Guiding Bolt');
    await pick(/^Twinned/);
    await level('1st level');
    await bar();
    await answer('Without target');
    expect(cast.mock.calls.map(([r]) => r.metamagic ?? [])).toEqual([[]]);
  });

  it('a missing costed material is asked about before, and the server is not made to ask again', async () => {
    const materials = { asked: 'costly', rule: 'suggest', dm: false } as never;
    await open(caster({ '3': { total: 1, expended: 0 } }), { materials });
    await press('Costly Bolt');
    expect(useTargets.getState().choice).toBeNull();
    await userEvent.click(within(screen.getByRole('group', { name: 'Cast Costly Bolt' })).getByRole('button', { name: 'Cast' }));
    await bar();
    await mark('orc');
    expect(sent()[0]).toMatchObject({ anyway: true });
    expect(cast).toHaveBeenCalledTimes(1);
  });

  it('an innate spell spends its use, no slot; a save of a player\'s stays as it was, for its DC is not the sheet\'s', async () => {
    const tiefling = caster({}, { race: 'Tiefling', featuresAndTraits: [{ name: 'Infernal Legacy' }] });
    await open(tiefling);
    await press('Hellish Rebuke');
    expect(useTargets.getState()).toMatchObject({ choice: null, refusal: { text: CAST_UNROLLED } });
    expect(cast).toHaveBeenCalledTimes(1);
    cleanup();
    cast.mockClear();
    campaign.userRole = 'GM';
    await open(tiefling);
    await press('Hellish Rebuke');
    await bar();
    await mark('orc');
    expect(sent()[0]).toMatchObject({ kind: 'save', castFrom: 'feature', dc: 15, spell: { slotLevel: 2 } });
    expect(cast).toHaveBeenCalledTimes(1);
    expect(cast.mock.calls[0][0]).toMatchObject({ slotLevel: null, innate: expect.any(Object) });
  });
});

describe('nothing is sent that the sheet would not pay for', () => {
  const none = { total: 4, expended: 4 };
  const one = { total: 1, expended: 0 };

  it.each([
    ['Bless', { '1': none, '2': one, '3': one }, 2, { kind: 'several', max: 4 }, ['pc', 'ally'], 'Cast on 2'],
    ['Scorching Ray', { '2': none, '3': one, '4': one }, 3, { kind: 'rays', count: 4 }, ['orc', 'orc', 'wolf', 'wolf'], 'Cast 4 of 4'],
  ])('%s with its own level used up starts at the lowest slot left, and that one is spent', async (name, slots, at, need, targets, done) => {
    await open(caster(slots));
    await press(name);
    expect(await bar()).toMatchObject({ need, levels: { at, of: [at, at + 1] } });
    await mark(...targets);
    await answer(done);
    expect(sent().map((r) => (r.spell as { slotLevel: number } | undefined)?.slotLevel ?? at)).toEqual(sent().map(() => at));
    const concentration = name === 'Bless';
    expect(cast.mock.calls.map(([r]) => [r.slotLevel, r.spend, !!r.concentration])).toEqual([[at, true, concentration]]);
    cleanup();
    cast.mockClear();
    socket.requestCombat.mockClear();
    await open(caster(slots));
    await press(name);
    await bar();
    await answer('Without target');
    expect(sent()).toEqual([]);
    expect(cast.mock.calls.map(([r]) => [r.slotLevel, r.spend, !!r.concentration])).toEqual([[at, true, concentration]]);
  });

  it.each([['3rd level', 3, false], ['3rd level', 3, true], ['Pact, 3rd level', 'pact', false], ['Pact, 3rd level', 'pact', true]] as const)('of both kinds of slot at one level the chosen one goes: %s (%s), without a target %s', async (label, slotPool, unaimed) => {
    await open(caster({ '3': { total: 2, expended: 0 } }, {}, { pactSlots: { level: 3, total: 2, expended: 0 } }));
    await press('Blight');
    await level(label);
    await bar();
    await (unaimed ? answer('Without target') : mark('orc'));
    expect(sent()).toHaveLength(unaimed ? 0 : 1);
    expect(cast.mock.calls.map(([r]) => [r.slotLevel, r.slotPool, r.spend])).toEqual([[3, slotPool, true]]);
  });

  it('a slot gone while the bar stood open', async () => {
    const change = await open(caster({ '3': one }));
    await press('Blight');
    await bar();
    await change(caster({ '3': { total: 1, expended: 1 } }));
    await mark('orc');
    expect(useTargets.getState().refusal?.text).toBe('No level 3 spell slot left.');
    expect([sent().length, cast.mock.calls.length]).toEqual([0, 0]);
  });

  it('sorcery points gone while the bar stood open', async () => {
    const change = await open(sorcerer('twinned spell'));
    await press('Guiding Bolt');
    await pick(/^Twinned/);
    await level('3rd level');
    await bar();
    await change(withPoints(2, 'twinned spell'));
    await mark('orc', 'wolf');
    await answer('Cast on 2');
    expect(useTargets.getState().refusal?.text).toMatch(/has 2 left/);
    expect([sent().length, cast.mock.calls.length]).toEqual([0, 0]);
  });

  it('a material the campaign asks for gone while the bar stood open', async () => {
    const change = await open(caster({ '3': one }));
    await press('Costly Bolt');
    await bar();
    await change(caster({ '3': one }), { materials: { asked: 'costly', rule: 'auto', dm: false } as never });
    await mark('orc');
    expect(useTargets.getState().refusal?.text).toMatch(/ruby/);
    expect([sent().length, cast.mock.calls.length]).toEqual([0, 0]);
  });

  it.each(['auto', 'suggest'] as const)('Metamagic costs what the chosen slot makes it, and is off where the points do not reach (%s)', async (slotsOnCast) => {
    await open(withPoints(2, 'twinned spell'), { slotsOnCast });
    await press('Guiding Bolt');
    await pick(/^Twinned/);
    const at = (name: RegExp) => screen.getByRole('menuitem', { name });
    expect(at(/^1st level/)).not.toHaveAttribute('aria-disabled');
    expect(at(/^3rd level/)).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(/Costs 1 of 2 sorcery points\./)).toBeInTheDocument();
    await level('3rd level');
    expect(useTargets.getState().choice).toBeNull();
  });

  it.each(['auto', 'suggest'] as const)('with no points Metamagic is off at every level (%s), by hand it is not', async (slotsOnCast) => {
    await open(withPoints(0, 'heightened spell'), { slotsOnCast });
    await press('Blight');
    await pick(/^Heightened/);
    expect(screen.getAllByRole('menuitem').map((row) => row.getAttribute('aria-disabled'))).toEqual(['true']);
    cleanup();
    await open(withPoints(0, 'heightened spell'), { slotsOnCast: 'manual' });
    await press('Blight');
    await pick(/^Heightened/);
    expect(screen.getAllByRole('menuitem').map((row) => row.getAttribute('aria-disabled'))).toEqual([null]);
  });

  it('the menu says the cost by the level, and a spell with Metamagic has no level in the bar', async () => {
    await open(sorcerer('twinned spell'));
    await press('Guiding Bolt');
    await pick(/^Twinned/);
    expect(screen.getByText(/Costs 1 to 3 of 5 sorcery points, by the level it is cast at\./)).toBeInTheDocument();
    await level('3rd level');
    expect((await bar()).levels).toBeUndefined();
  });
});

describe('who is chosen decides', () => {
  it('healing dice count at their highest for a chosen creature at 0 hit points, whoever is selected on the map', async () => {
    const mercy = { activeEffects: [{ id: 'a', name: 'Test Mercy', modifiers: [{ kind: 'spellMod', mod: { do: 'maximize', on: 'healing', atZeroHp: true } }] }] };
    const { tokens } = useGameStore.getState();
    useGameStore.setState({ tokens: { ...tokens, ally: token('ally', 3, { down: true }) } });
    const heal = async (target: string, targetDown: boolean) => {
      cleanup();
      await open(caster(full, mercy), { targetDown });
      await press('Cure Wounds');
      await bar();
      await mark(target);
      const { expression, terms } = sent()[sent().length - 1].heal as { expression: string; terms?: unknown };
      expect(terms).toMatchObject([{ kind: 'ability', amount: 4 }]);
      return expression;
    };
    expect(await heal('ally', false)).toBe('8+4');
    expect(await heal('pc', true)).toBe('1d8+4');
  });
});

describe('no answer came', () => {
  it('"Without target" casts no second time, also chosen anew, until the same is answered', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'No answer', local: true });
    await open();
    await press('Guiding Bolt');
    await bar();
    await mark('orc');
    await answer('Without target');
    expect(useTargets.getState().refusal?.text).toBe(MAY_BE_CAST);
    await answer('Cancel');
    await press('Guiding Bolt');
    await bar();
    await answer('Without target');
    expect(cast).not.toHaveBeenCalled();
    await mark('orc');
    expect(new Set(sent().map((r) => r.requestId)).size).toBe(1);
    expect(cast).toHaveBeenCalledTimes(1);
    await press('Guiding Bolt');
    await bar();
    await answer('Without target');
    expect(cast).toHaveBeenCalledTimes(2);
  });
});

describe('not connected', () => {
  const offline = { ok: false, error: 'Not connected to server', local: true, unsent: true };
  it('nothing was sent, so "Without target" casts', async () => {
    socket.requestCombat.mockResolvedValueOnce(offline);
    await open();
    await press('Guiding Bolt');
    await bar();
    await mark('orc');
    await answer('Without target');
    expect(cast).toHaveBeenCalledTimes(1);
  });

  it('after a lost answer it opens nothing', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'No answer', local: true }).mockResolvedValueOnce(offline);
    await open();
    await press('Guiding Bolt');
    await bar();
    await mark('orc');
    await mark('orc');
    await answer('Without target');
    expect(useTargets.getState().refusal?.text).toBe(MAY_BE_CAST);
    expect(cast).not.toHaveBeenCalled();
  });
});

describe('as before', () => {
  it('"Without target" is the cast of today', async () => {
    await open();
    await press('Guiding Bolt');
    await bar();
    await answer('Without target');
    expect(socket.requestCombat).not.toHaveBeenCalled();
    expect(cast).toHaveBeenCalledTimes(1);
    expect(cast.mock.calls[0][0]).toMatchObject({ slotLevel: 1, spend: true });
    expect(cast.mock.calls[0][0].onServer).toBeUndefined();
  });

  it.each([
    ['damage by hand', () => { campaign.campaign = { automation: { attackDamage: 'manual' } }; }],
    ['no map', () => { campaign.viewedMap = null; }],
    ['no token on it', () => { useGameStore.setState({ tokens: {}, tokenOrder: [] }); }],
  ])('%s: the press casts at once', async (_what, without) => {
    without();
    await open();
    await press('Guiding Bolt');
    expect(useTargets.getState().choice).toBeNull();
    expect(cast).toHaveBeenCalledTimes(1);
    expect(cast.mock.calls[0][0]).toMatchObject({ slotLevel: 1 });
    expect(useTargets.getState().refusal).toBeNull();
  });

  it('a spell no event can say is cast as before, and that is said', async () => {
    await open();
    await press('Sleep');
    await waitFor(() => expect(cast).toHaveBeenCalledTimes(1));
    expect(useTargets.getState()).toMatchObject({ choice: null, refusal: { text: CAST_UNROLLED } });
  });

  it('the DM casts for a player with the sheet\'s own save DC', async () => {
    campaign.userRole = 'GM';
    await open(caster({ '3': { total: 1, expended: 0 } }));
    await press('Blight');
    await bar();
    await mark('orc');
    expect(sent()[0]).toMatchObject({ actorTokenId: 'pc', dc: 15 });
    expect(cast).toHaveBeenCalledTimes(1);
  });
});

it('the row pressed stands out while its target is chosen', async () => {
  await open();
  await press('Guiding Bolt');
  await bar();
  expect(document.querySelectorAll('[data-aiming]')).toHaveLength(1);
  await answer('Cancel');
  expect(document.querySelector('[data-aiming]')).toBeNull();
});

it('a creature gone from the viewer\'s map loses its mark, and is not in the cast', async () => {
  await open();
  await press('Bless');
  await bar();
  await mark('ally', 'orc');
  act(() => tableSeen({ mapId: 'm', there: new Set(['pc', 'ally', 'orc']), drawn: new Set(['pc', 'ally']) }));
  await answer('Cast on 1');
  await waitFor(() => expect(sent()[0]?.targetTokenIds).toEqual(['ally']));
});

it('a spell\'s text read a while ago says how many it takes, though it cannot be read again now', async () => {
  const key = ['campaign-spell', CAMPAIGN, 'aim-bless'];
  queryClient.setQueryData(key, queryClient.getQueryData(key), { updatedAt: Date.now() - 10 * 60_000 });
  await open();
  await press('Bless');
  expect(await bar()).toMatchObject({ need: { kind: 'several', max: 3 } });
});

describe('a lasting area just cast is offered to be placed', () => {
  const placed: SpellAoE[] = [];
  const keep = (e: Event) => placed.push((e as CustomEvent<SpellAoE>).detail);
  beforeEach(() => { placed.length = 0; window.addEventListener(PLACE_SPELL_AREA_EVENT, keep); });
  afterEach(() => { window.removeEventListener(PLACE_SPELL_AREA_EVENT, keep); cast.mockReset(); });
  // One slot level each, so no level menu comes first.
  const lasting = (level: 1 | 2) => caster({ [level]: { total: 4, expended: 0 } }, {}, { spells: [level === 1 ? grease : web] });
  // The campaign page's: without it the sheet knows of no map to place on. Gives back what the sheet becomes meanwhile.
  const openOnMap = async (character: Character) => {
    const sheet = (c: Character) => <SpellAreaCampaign.Provider value={CAMPAIGN}><QueryClientProvider client={queryClient}><ToastProvider><Sheet character={c} live={live()} onRoll={vi.fn()} /></ToastProvider></QueryClientProvider></SpellAreaCampaign.Provider>;
    const { rerender } = render(sheet(character));
    await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    return (c: Character) => act(async () => rerender(sheet(c)));
  };
  const concentrating = (character: Character, name: 'Web' | null) => ({ ...character, data: { ...character.data, concentration: name ? { spell: name, librarySpellId: web.librarySpellId, startedAt: '2026-12-26T12:00:00Z' } : null } }) as unknown as Character;
  const offered = () => screen.queryByRole('button', { name: 'Place area' });

  it('Web, cast without a target: the bar offers it, with its caster\'s concentration and save DC', async () => {
    const sheetBecomes = await openOnMap(lasting(2));
    await press('Web');
    expect(cast).toHaveBeenCalledOnce();
    await sheetBecomes(concentrating(lasting(2), 'Web'));
    await userEvent.click(await waitFor(() => button('Place area')));
    expect(placed).toEqual([expect.objectContaining({ label: 'Web', casterId: 'c1', concentration: true, zone: expect.objectContaining({ saveDc: 15 }) })]);
    expect(offered()).toBeNull();
  });

  it('names no caster where the sheet does not concentrate on it (the rule by hand)', async () => {
    await openOnMap(lasting(2));
    await press('Web');
    await userEvent.click(await waitFor(() => button('Place area')));
    expect(placed).toEqual([expect.objectContaining({ label: 'Web', sheetId: 'c1' })]);
    expect(placed[0].casterId).toBeUndefined();
  });

  it('goes once the sheet no longer concentrates on the spell', async () => {
    const sheetBecomes = await openOnMap(lasting(2));
    await press('Web');
    await waitFor(() => button('Place area'));
    await sheetBecomes(concentrating(lasting(2), 'Web'));
    expect(offered()).not.toBeNull();
    await sheetBecomes(concentrating(lasting(2), null));
    expect(offered()).toBeNull();
  });

  it('goes when the next cast starts, one that names no target too', async () => {
    await openOnMap(caster({ '2': { total: 4, expended: 0 } }, {}, { spells: [web, misty] }));
    await press('Web');
    await waitFor(() => button('Place area'));
    await press('Misty Step');
    expect(cast).toHaveBeenCalledTimes(2);
    expect(offered()).toBeNull();
  });

  it('is not made where the sheet did not take the cast, and an aimed one then says the slot goes by hand', async () => {
    cast.mockResolvedValue(false);
    await openOnMap(lasting(2));
    await press('Web');
    expect(cast).toHaveBeenCalledOnce();
    expect(offered()).toBeNull();
    // Taken after all ("Cast anyway"): offered then.
    act(() => cast.mock.calls[0]![0].takenLater());
    expect(offered()).not.toBeNull();
    cleanup();
    await openOnMap(lasting(1));
    await press('Grease');
    await bar();
    await place();
    // Said under the result once its event is in (the waiting bar shows none).
    await waitFor(() => expect(useTargets.getState().result?.warning).toContain('Take the slot off by hand.'));
    expect(offered()).toBeNull();
  });

  it('stands under a refusal, not over it', async () => {
    await openOnMap(lasting(2));
    await press('Web');
    await waitFor(() => button('Place area'));
    act(() => useTargets.setState({ refusal: { text: WITHOUT_TARGET, anyway: false } }));
    expect(screen.getByText(WITHOUT_TARGET).compareDocumentPosition(button('Place area')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('after an aimed one (Grease), under the result; X puts it away; also after "Without target"', async () => {
    await openOnMap(lasting(1));
    await press('Grease');
    await bar();
    expect(offered()).toBeNull();
    await place();
    await waitFor(() => button('Place area'));
    expect(screen.getByText('Waiting for the result.')).toBeTruthy();
    await answer('Close');
    expect(offered()).toBeNull();
    await press('Grease');
    await answer('Without target');
    await waitFor(() => screen.getByText('Its area is not on the map yet.'));
    button('Place area');
  });

  it('under another result it names its spell, in a row of its own', async () => {
    await openOnMap(lasting(2));
    await press('Web');
    await waitFor(() => button('Place area'));
    // Its own result names the spell already: no second row.
    act(() => useTargets.setState({ result: { source: useTargets.getState().offer!, actorTokenId: 'pc', targets: [], eventIds: [] } }));
    expect(screen.queryByText('Its area is not on the map yet.')).toBeNull();
    act(() => useTargets.setState({ result: { source: { key: 'attack', name: 'Dagger', symbol: null, sheet: 'c1' }, actorTokenId: 'pc', targets: [], eventIds: [] } }));
    const row = screen.getByText('Its area is not on the map yet.').closest('[role="status"]') as HTMLElement;
    expect(within(row).getByText('Web')).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Place area' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Place area' })).toHaveLength(1);
    // Its X puts the offer away and leaves the result.
    await userEvent.click(within(row).getByRole('button', { name: 'Dismiss' }));
    expect(offered()).toBeNull();
    expect(useTargets.getState().result?.source.name).toBe('Dagger');
  });

  it('a cast only told shows its warning in place of the wait, with its offer in the same block', async () => {
    await openOnMap(lasting(2));
    await press('Web');
    await waitFor(() => button('Place area'));
    act(() => useTargets.setState({ result: { source: { key: 'cast:Web', name: 'Web', symbol: null, sheet: 'c1' }, actorTokenId: 'pc', targets: [], eventIds: [], warning: 'Silence may stop it.' } }));
    // The same where the cast has an event that is still to come.
    const told = useTargets.getState().result!;
    act(() => useTargets.setState({ result: { ...told, eventIds: ['e-web'], warning: undefined } }));
    expect(screen.queryByText('Its area is not on the map yet.')).toBeNull();
    act(() => useTargets.setState({ result: told }));
    expect(screen.getByText('Silence may stop it.')).toBeTruthy();
    expect(screen.queryByText('Waiting for the result.')).toBeNull();
    expect(screen.queryByText('Its area is not on the map yet.')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Place area' })).toHaveLength(1);
    await userEvent.click(button('Close'));
    expect(useTargets.getState().result).toBeNull();
  });

  it('not for an instant area (Fireball)', async () => {
    await openOnMap(caster({ '3': { total: 2, expended: 0 } }));
    await press('Fireball');
    await bar();
    await place();
    expect(cast).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Place area' })).toBeNull();
  });
});
