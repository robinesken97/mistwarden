// Added for Mistwarden on 2026-12-22.
/** Wild Shape on the sheet: the row's button, the list of beasts, one start a press, and the form's values while one is held. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeaturesSection } from '@/components/character-sheets/fifth-edition/components/FeatureGroups';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { groupFeatures } from '@/utils/featureGroups';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useSheetActions } from '../useSheetActions';
import { settle } from '@/components/character-sheets/fifth-edition/components/justShown';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/services/api', () => {
  const api = { getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter };
  return { api, default: api };
});

const score = { score: 10, modifier: 0 };
const sheet = (used = 0, level = 4, form?: unknown): FifthEditionCharacterData => ({
  characterName: 'Fern', class: 'Druid', level, race: 'Human', proficiencyBonus: 2, classes: [{ name: 'Druid', level }],
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 20, current: 20, temporary: 0, ...(form ? { form } : {}) },
  featuresAndTraits: [{ name: 'Wild Shape', description: 'Take a beast\'s shape.', uses: { max: 2, used, recharge: 'short' } }],
}) as unknown as FifthEditionCharacterData;
const character = (data: FifthEditionCharacterData, updatedAt = 'v1') => ({ id: 'c1', userId: 'u', campaignId: 'camp', updatedAt, data }) as unknown as Character;

const LISTED = { ok: true, limit: { maxCr: 0.25, types: ['beast'], noSpeeds: ['fly', 'swim'] }, options: [
  { id: 'wolf', name: 'Wolf', challengeRating: '1/4', creatureType: 'Medium beast', speed: '40 ft., climb 30 ft.' },
] };
/** The calls a form makes; every other call of the socket is a stand-in. */
const fakeSocket = (calls: Record<string, unknown>) => new Proxy(calls, { get: (t, k: string) => (t[k] ??= vi.fn()) }) as never;
const socketWith = (over: Record<string, unknown> = {}) => {
  const calls = {
    formOptions: vi.fn().mockResolvedValue(LISTED),
    startForm: vi.fn().mockResolvedValue({ ok: true }),
    revertForm: vi.fn().mockResolvedValue({ ok: true }),
    viewForm: vi.fn().mockResolvedValue({ ok: false, error: 'none' }),
    isAtTable: vi.fn().mockReturnValue(true),
    changeCharacterHp: vi.fn().mockResolvedValue({ ok: true }),
    ...over,
  };
  return { calls, socket: fakeSocket(calls) };
};

interface Who { data?: FifthEditionCharacterData; canEdit?: boolean; socket?: never; more?: Partial<Parameters<typeof useSheetActions>[0]> }
const useHarness = ({ data = sheet(), canEdit = true, socket, more }: Who) => {
  const [held, setCharacter] = useState(() => character(data));
  return { actions: useSheetActions({ character: held, setCharacter, canEdit, isGm: false, socket, campaign: { id: 'camp' } as never, ...more }), held, setCharacter };
};
function Sheet(who: Who) {
  const { actions, held } = useHarness(who);
  const data = held.data as FifthEditionCharacterData;
  return <>
    <FeaturesSection campaignId="camp" foretoldValues={[]} poolActions={actions.sheetProps.live?.featurePools} groups={groupFeatures(data, collectSheetFeatures(data), undefined)} />
    <p data-testid="problem">{actions.sheetProblem}</p>
  </>;
}
const show = (who: Who) => render(<QueryClientProvider client={new QueryClient()}><Sheet {...who} /></QueryClientProvider>);
const button = () => screen.queryByRole('button', { name: 'Use Wild Shape' });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
/** The list takes no press for a moment after it appears. */
const armed = () => act(async () => { await new Promise((r) => setTimeout(r, 360)); });

beforeEach(() => { settle.ms = 350; mocks.getCharacter.mockReset().mockImplementation(async () => ({ character: character(sheet(1), 'v2') })); });

describe('the button on the Wild Shape row', () => {
  it('lists the beasts with the level\'s limit and takes the shape of the one pressed', async () => {
    const { calls, socket } = socketWith();
    show({ socket });
    await userEvent.click(button()!);
    const dialog = within(screen.getByRole('dialog'));
    // The limit is parts of the title's second line, the rows' facts follow; a symbol before a word splits its text nodes.
    const whole = (fact: string) => (_: string, el: Element | null) => el?.textContent === fact;
    await dialog.findByText('Wolf');
    for (const fact of ['up to CR 1/4', 'no flying speed', 'no swimming speed', 'CR 1/4', 'Medium', 'Walk 40 ft.', 'Climb 30 ft.']) expect(dialog.getAllByText(whole(fact)).length).toBeGreaterThan(0);
    // A short list needs no search field.
    expect(dialog.queryByRole('searchbox')).not.toBeInTheDocument();
    await armed();
    await userEvent.click(dialog.getByRole('button', { name: 'Use Wolf' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await flush();
    expect(calls.startForm.mock.calls).toEqual([[{ characterId: 'c1', creatureId: 'wolf', source: { kind: 'feature' } }]]);
    expect(mocks.getCharacter).toHaveBeenCalledWith('c1');
  });

  it('takes nothing from a second tap of the press that opened it', async () => {
    const { calls, socket } = socketWith();
    show({ socket });
    await userEvent.click(button()!);
    const use = await screen.findByRole('button', { name: 'Use Wolf' });
    await userEvent.click(use);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(calls.startForm).not.toHaveBeenCalled();
    // A moment later the same press takes the shape.
    await armed();
    await userEvent.click(use);
    await flush();
    expect(calls.startForm).toHaveBeenCalledTimes(1);
  });

  it('searches a long list', async () => {
    const options = Array.from({ length: 8 }, (_, i) => ({ ...LISTED.options[0], id: `w${i}`, name: `Beast ${i}` }));
    const { socket } = socketWith({ formOptions: vi.fn().mockResolvedValue({ ...LISTED, options }) });
    show({ socket });
    await userEvent.click(button()!);
    await userEvent.type(await screen.findByRole('searchbox'), 'st 3');
    expect(screen.getAllByRole('button', { name: /^Use Beast/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Use Beast 3']);
  });

  it('says why the list was refused, and why a shape was', async () => {
    const { socket } = socketWith({ formOptions: vi.fn().mockResolvedValue({ ok: false, error: 'The character has no feature that transforms' }) });
    const { unmount } = show({ socket });
    await userEvent.click(button()!);
    expect(await screen.findByText('The character has no feature that transforms')).toBeInTheDocument();
    unmount();
    const refusing = socketWith({ startForm: vi.fn().mockResolvedValue({ ok: false, error: 'The character is paralyzed and can\'t take a form' }) });
    show({ socket: refusing.socket });
    await userEvent.click(button()!);
    const use = await screen.findByRole('button', { name: 'Use Wolf' });
    await armed();
    await userEvent.click(use);
    await flush();
    expect(screen.getByTestId('problem')).toHaveTextContent('The character is paralyzed and can\'t take a form');
  });

  it('is off without a use left or in a form, and on without a count for an Archdruid', () => {
    const { socket } = socketWith();
    const first = show({ socket, data: sheet(2) });
    expect(button()).toBeDisabled();
    expect(screen.getByText('No uses left')).toBeInTheDocument();
    first.unmount();
    const second = show({ socket, data: sheet(0, 4, { creatureId: 'wolf', name: 'Wolf', current: 11, maximum: 11, source: { kind: 'feature', name: 'wild shape' }, mind: 'own' }) });
    expect(button()).toBeDisabled();
    expect(screen.getByText('In a form')).toBeInTheDocument();
    second.unmount();
    show({ socket, data: sheet(2, 20) });
    expect(button()).toBeEnabled();
  });

  it('is not there for a reader, or away from the table', () => {
    const { socket } = socketWith();
    const first = show({ socket, canEdit: false });
    expect(button()).not.toBeInTheDocument();
    first.unmount();
    show({});
    expect(button()).not.toBeInTheDocument();
  });

  it('starts one form however often a beast is pressed', async () => {
    const { calls, socket } = socketWith({ startForm: vi.fn(() => new Promise(() => {})) });
    const hook = renderHook(() => useHarness({ socket }));
    const { take } = hook.result.current.actions.sheetProps.live!.featurePools!.shape!;
    act(() => { take('wolf'); take('wolf'); });
    act(() => { hook.result.current.actions.sheetProps.live!.featurePools!.shape!.take('wolf'); });
    expect(calls.startForm).toHaveBeenCalledTimes(1);
  });
});

describe('the form on the sheet', () => {
  const form = { creatureId: 'wolf', name: 'Wolf', current: 11, maximum: 11, source: { kind: 'feature', name: 'wild shape' }, mind: 'own' };
  const page = { ok: true, form, picture: null, remainingRounds: 1200, canRevert: true, view: { name: 'Wolf', ac: 13, printed: {}, attacks: [], keepsProficiencies: true, abilities: {}, saves: {}, skills: {}, speeds: {} } };

  it('says what the turn did not allow, where the form ended all the same', async () => {
    const { socket } = socketWith({ viewForm: vi.fn().mockResolvedValue(page), revertForm: vi.fn().mockResolvedValue({ ok: true, warning: 'Its bonus action is used' }) });
    const hook = renderHook(() => useHarness({ socket, data: sheet(0, 4, form) }));
    await flush();
    act(() => { hook.result.current.actions.sheetProps.form!.onRevert!(); });
    await flush();
    expect(hook.result.current.actions.sheetProblem).toBe('Its bonus action is used');
  });

  it('reads the held form\'s values and ends it', async () => {
    const { calls, socket } = socketWith({ viewForm: vi.fn().mockResolvedValue(page) });
    const hook = renderHook(() => useHarness({ socket, data: sheet(0, 4, form) }));
    await flush();
    const shown = hook.result.current.actions.sheetProps.form!;
    expect(shown).toMatchObject({ ac: 13, keepsProficiencies: true, timeLeft: '2 hours left' });
    act(() => { shown.onRevert!(); shown.onRevert!(); });
    await flush();
    expect(calls.revertForm.mock.calls).toEqual([['c1']]);
  });

  it('asks once more when the first read fails', async () => {
    const viewForm = vi.fn().mockResolvedValueOnce({ ok: false, error: 'No answer from the server.' }).mockResolvedValue(page);
    const { socket } = socketWith({ viewForm });
    const hook = renderHook(() => useHarness({ socket, data: sheet(0, 4, form) }));
    await flush();
    expect(hook.result.current.actions.sheetProps.form).toBeDefined();
    expect(viewForm).toHaveBeenCalledTimes(2);
  });

  it('asks one at a time, shows each answer while the sheet moves on, then asks once for the latest', async () => {
    const answers: ((v: unknown) => void)[] = [];
    const viewForm = vi.fn(() => new Promise((r) => { answers.push(r); }));
    const { socket } = socketWith({ viewForm });
    const hook = renderHook(() => useHarness({ socket, data: sheet(0, 4, form) }));
    for (const v of ['v2', 'v3', 'v4']) act(() => hook.result.current.setCharacter(character(sheet(0, 4, form), v)));
    expect(viewForm).toHaveBeenCalledTimes(1);
    await act(async () => { answers[0](page); });
    expect(hook.result.current.actions.sheetProps.form!.ac).toBe(13);
    expect(viewForm).toHaveBeenCalledTimes(2);
    await act(async () => { answers[1]({ ...page, view: { ...page.view, ac: 15 } }); });
    expect(hook.result.current.actions.sheetProps.form!.ac).toBe(15);
    expect(viewForm).toHaveBeenCalledTimes(2);
  });

  it('can be ended without its page: neither read was answered, or the creature is gone', async () => {
    for (const answer of [{ ok: false, error: 'No answer from the server.' }, { ...page, view: null }]) {
      const { calls, socket } = socketWith({ viewForm: vi.fn().mockResolvedValue(answer) });
      const hook = renderHook(() => useHarness({ socket, data: sheet(0, 4, form) }));
      await flush();
      expect(hook.result.current.actions.sheetProps.form).toBeUndefined();
      act(() => { hook.result.current.actions.sheetProps.onRevertForm!(); });
      await flush();
      expect(calls.revertForm.mock.calls).toEqual([['c1']]);
    }
    const { socket } = socketWith();
    expect(renderHook(() => useHarness({ socket, canEdit: false, data: sheet(0, 4, form) })).result.current.actions.sheetProps.onRevertForm).toBeUndefined();
  });

  it('drops an answer that comes after the form is gone', async () => {
    let answer: (v: unknown) => void = () => {};
    const { socket } = socketWith({ viewForm: vi.fn(() => new Promise((r) => { answer = r; })) });
    const hook = renderHook(() => useHarness({ socket, data: sheet(0, 4, form) }));
    act(() => hook.result.current.setCharacter(character(sheet(1), 'v2')));
    await act(async () => { answer(page); });
    expect(hook.result.current.actions.sheetProps.form).toBeUndefined();
  });
});

describe('hit points in a form', () => {
  // Fern 15 of 20, the wolf 5 of 11: the server meets every change, the form first; a saved sheet would write past it.
  const formed = (extra: Record<string, unknown> = {}) => ({
    ...sheet(0, 4, { creatureId: 'wolf', name: 'Wolf', current: 5, maximum: 11, source: { kind: 'feature', name: 'wild shape' }, mind: 'own' }),
    hp: { maximum: 20, current: 15, temporary: 0, form: { creatureId: 'wolf', name: 'Wolf', current: 5, maximum: 11, source: { kind: 'feature', name: 'wild shape' }, mind: 'own' } },
    ...extra,
  }) as FifthEditionCharacterData;
  const saved = () => mocks.updateCharacter.mock.calls.map((c) => c[1].data as FifthEditionCharacterData);
  const table = (data: FifthEditionCharacterData, more: Who['more'] = {}, join = true) => {
    mocks.getCharacter.mockImplementation(async () => ({ character: character(data) }));
    mocks.updateCharacter.mockReset().mockImplementation(async (_id, body) => ({ character: character(body.data) }));
    const { calls, socket } = socketWith();
    const sent = () => ((calls as Record<string, ReturnType<typeof vi.fn>>).changeCharacterHp?.mock.calls ?? []).map((c) => c[0]);
    const hook = renderHook(() => useHarness({ data, socket: join ? socket : undefined, more }));
    return { hook, sent, calls, live: () => hook.result.current.actions.sheetProps.live! };
  };

  it('sends damage and healing to the server, a typed hit with what it is of, and saves nothing', async () => {
    const { live, sent } = table(formed());
    act(() => { live().hitPoints('damage', 14); });
    act(() => { live().hitPoints('heal', 30); });
    act(() => { live().hitPoints('damage', 3, true, { type: 'slashing', magical: true }); });
    await flush();
    expect(sent()).toEqual([
      { characterId: 'c1', delta: -14 }, { characterId: 'c1', delta: 30 },
      { characterId: 'c1', delta: -3, critical: true, damageType: 'slashing', magical: true },
    ]);
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
  });

  it('keeps temporary hit points on the sheet, the form as it is', async () => {
    const { live, sent } = table(formed());
    act(() => { live().hitPoints('temp', 6); });
    await flush();
    expect(sent()).toEqual([]);
    expect(saved()[0].hp).toMatchObject({ current: 15, temporary: 6, form: { current: 5 } });
  });

  it('sends a potion\'s healing and one taken by hand', async () => {
    const data = formed({ inventory: [{ name: 'Potion of Healing', quantity: 2, heals: true, useRoll: '2d4+2' }, { name: 'Potion of Vigor', quantity: 1, useRoll: '1d4' }] });
    const logLine = vi.fn().mockResolvedValue(true);
    const { live, sent } = table(data, { rollTotal: vi.fn().mockResolvedValue(9), logLine });
    act(() => { live().drinkItem!(0, 'Potion of Healing'); });
    await flush();
    expect(sent()).toEqual([{ characterId: 'c1', delta: 9 }]);
    // Up to the form's maximum, not the druid's.
    expect(logLine).toHaveBeenCalledWith(expect.stringContaining('healed 6'));
    act(() => { live().drinkItem!(1, 'Potion of Vigor'); });
    await flush();
    act(() => { live().applyHeal!(); });
    await flush();
    expect(sent()[1]).toEqual({ characterId: 'c1', delta: 9 });
    for (const data of saved()) expect(data.hp).toMatchObject({ current: 15 });
  });

  it('sends the caster\'s own healing and damage from a cast', async () => {
    const data = formed({ overchannelUsed: 1, spellcasting: { slots: { '3': { total: 2, expended: 0 } } } });
    const logLine = vi.fn().mockResolvedValue(true);
    const { live, sent } = table(data, { rollTotal: vi.fn().mockResolvedValue(9), logLine });
    await act(async () => { await live().cast!({ name: 'Cure Wounds', spellLevel: 1, slotLevel: null, ritual: false, spend: false, heal: { expression: '1d8', purpose: 'Cure Wounds (Healing)', terms: [], selfTerms: [{ label: 'Blessed Healer', amount: 3 }], healsOther: true } }); });
    await flush();
    expect(sent()).toEqual([{ characterId: 'c1', delta: 3 }]);
    await act(async () => { await live().cast!({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, overchannel: true, damage: { expression: '8d6', purpose: 'Fireball (Fire)' } }); });
    await flush();
    expect(sent()[1]).toEqual({ characterId: 'c1', delta: -9 });
    expect(saved()[saved().length - 1]).toMatchObject({ overchannelUsed: 2, hp: { current: 15, form: { current: 5 } } });
  });

  it('heals the form on a long rest, beside the druid\'s own, and leaves it on a short one', async () => {
    mocks.getCharacter.mockImplementation(async () => ({ character: character(formed()) }));
    mocks.updateCharacter.mockReset().mockImplementation(async (_id, body) => ({ character: character(body.data) }));
    const { calls, socket } = socketWith();
    let actions!: ReturnType<typeof useSheetActions>;
    function Resting() { actions = useHarness({ data: formed(), socket }).actions; return <>{actions.dialogs}</>; }
    render(<QueryClientProvider client={new QueryClient()}><Resting /></QueryClientProvider>);
    act(() => { actions.sheetProps.onRest!('short'); });
    await userEvent.click(screen.getByRole('button', { name: 'Short rest' }));
    await flush();
    expect((calls as Record<string, unknown>).changeCharacterHp).not.toHaveBeenCalled();
    act(() => { actions.sheetProps.onRest!('long'); });
    expect(screen.getByText('Wolf hit points').closest('li')).toHaveTextContent('5 to 11');
    await userEvent.click(screen.getByRole('button', { name: 'Long rest' }));
    await flush();
    // In the save itself: the server fills the form's hit points and the druid's own.
    expect(mocks.updateCharacter.mock.lastCall![1]).toMatchObject({ rest: 'long', healHitPoints: true });
    expect((calls as Record<string, unknown>).changeCharacterHp).not.toHaveBeenCalled();
    expect(saved()[saved().length - 1].hp).toMatchObject({ current: 20, form: { current: 5 } });
  });

  it('refuses them away from the table, and spends no healing potion', async () => {
    const data = formed({ inventory: [{ name: 'Potion of Healing', quantity: 1, heals: true, useRoll: '2d4+2' }] });
    const { hook, live } = table(data, { rollTotal: vi.fn().mockResolvedValue(9), hitDiceBySave: true }, false);
    act(() => { live().hitPoints('damage', 5); });
    await flush();
    expect(hook.result.current.actions.sheetProblem).toBe('Join the table to change hit points in a form.');
    act(() => { live().drinkItem!(0, 'Potion of Healing'); });
    await flush();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(hook.result.current.actions.sheetProps.onSpendHitDie).toBeUndefined();
  });

  const healer = () => formed({
    overchannelUsed: 1, spellcasting: { slots: { '3': { total: 2, expended: 0 } } },
    inventory: [{ name: 'Potion of Healing', quantity: 1, heals: true, useRoll: '2d4+2' }],
  });
  const CURE = { name: 'Cure Wounds', spellLevel: 1, slotLevel: 3, ritual: false, spend: true, heal: { expression: '1d8', purpose: 'Cure Wounds (Healing)', terms: [], selfTerms: [{ label: 'Blessed Healer', amount: 3 }], healsOther: true } };
  const FIREBALL = { name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true, overchannel: true, damage: { expression: '8d6', purpose: 'Fireball (Fire)' } };

  it('spends nothing while the connection is gone or has not joined again', async () => {
    const logLine = vi.fn().mockResolvedValue(true);
    const { hook, live, calls, sent } = table(healer(), { rollTotal: vi.fn().mockResolvedValue(9), logLine });
    calls.isAtTable.mockReturnValue(false);
    act(() => { live().drinkItem!(0, 'Potion of Healing'); });
    await act(async () => { await live().cast!(CURE); await live().cast!(FIREBALL); });
    await flush();
    expect(hook.result.current.actions.sheetProblem).toBe('Join the table to change hit points in a form.');
    expect([sent(), mocks.updateCharacter.mock.calls, logLine.mock.calls]).toEqual([[], [], []]);
  });

  it('says nothing of hit points the server did not change, and offers a potion\'s healing again', async () => {
    const logLine = vi.fn().mockResolvedValue(true);
    const { hook, live, calls } = table(healer(), { rollTotal: vi.fn().mockResolvedValue(9), logLine });
    let answer: (v: unknown) => void = () => {};
    calls.changeCharacterHp.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    act(() => { live().drinkItem!(0, 'Potion of Healing'); });
    await flush();
    expect(logLine).not.toHaveBeenCalled();
    await act(async () => { answer({ ok: false, error: 'Refused.' }); });
    await flush();
    expect(hook.result.current.actions.sheetProblem).toBe('Refused.');
    expect(live().pendingHeal).toEqual({ item: 'Potion of Healing', amount: 9 });
    // Refused once more it stays on offer; taken, it is gone.
    calls.changeCharacterHp.mockResolvedValueOnce({ ok: false, error: 'Refused.' });
    act(() => { live().applyHeal!(); });
    await flush();
    expect(live().pendingHeal).toEqual({ item: 'Potion of Healing', amount: 9 });
    act(() => { live().applyHeal!(); });
    await flush();
    expect(live().pendingHeal).toBeNull();
    calls.changeCharacterHp.mockResolvedValue({ ok: false, error: 'Refused.' });
    await act(async () => { await live().cast!(CURE); await live().cast!(FIREBALL); });
    await flush();
    const said = logLine.mock.calls.map((c) => c[0] as string).join('\n');
    expect(said).not.toMatch(/healed|regains|takes/);
    expect(said).toMatch(/by hand/);
  });

  it('offers nothing again after a lost answer, which the server may have taken: the sheet is read again and the hint says to check it', async () => {
    const logLine = vi.fn().mockResolvedValue(true);
    const data = healer();
    data.inventory!.push({ name: 'Potion of Vigor', quantity: 1, useRoll: '1d4' } as never);
    const { hook, live, calls, sent } = table(data, { rollTotal: vi.fn().mockResolvedValue(9), logLine });
    const lost = 'No answer from the server. Check the sheet before you try again.';
    calls.changeCharacterHp.mockResolvedValue({ ok: false, error: lost, local: true });
    act(() => { live().drinkItem!(0, 'Potion of Healing'); });
    await flush();
    expect(hook.result.current.actions.sheetProblem).toBe(lost);
    expect(live().pendingHeal).toBeNull();
    expect(logLine).toHaveBeenLastCalledWith('drinks Potion of Healing · 2d4+2 = 9');
    // One taken by hand, from its offer.
    act(() => { live().drinkItem!(1, 'Potion of Vigor'); });
    await flush();
    expect(live().pendingHeal).not.toBeNull();
    mocks.getCharacter.mockClear();
    act(() => { live().applyHeal!(); });
    await flush();
    expect(mocks.getCharacter).toHaveBeenCalledTimes(1);
    expect([live().pendingHeal, hook.result.current.actions.sheetProblem]).toEqual([null, lost]);
    logLine.mockClear();
    await act(async () => { await live().cast!(CURE); await live().cast!(FIREBALL); });
    await flush();
    expect(sent()).toHaveLength(4);
    const said = logLine.mock.calls.map((c) => c[0] as string);
    expect(said.join('\n')).not.toMatch(/by hand|regains|takes/);
    expect(said.filter((l) => l.startsWith('uses Overchannel'))).toEqual([expect.stringMatching(/^uses Overchannel · \d+d12 = 9$/)]);
  });

  it('a long rest away from the table says nothing of the form', async () => {
    const { calls, socket } = socketWith({ isAtTable: vi.fn().mockReturnValue(false) });
    let actions!: ReturnType<typeof useSheetActions>;
    function Resting() { actions = useHarness({ data: formed(), socket }).actions; return <>{actions.dialogs}</>; }
    render(<QueryClientProvider client={new QueryClient()}><Resting /></QueryClientProvider>);
    act(() => { actions.sheetProps.onRest!('long'); });
    expect(screen.queryByText(/Wolf hit points/)).not.toBeInTheDocument();
    expect(calls.changeCharacterHp).not.toHaveBeenCalled();
  });

  it('a form left on a sheet without a campaign holds nothing back', async () => {
    const { hook, live, sent } = table(formed());
    act(() => hook.result.current.setCharacter((c) => ({ ...c, campaignId: null }) as unknown as Character));
    expect(hook.result.current.actions.sheetProps.onRevertForm).toBeUndefined();
    act(() => { live().hitPoints('damage', 5); });
    await flush();
    expect(sent()).toEqual([]);
    expect(saved()[0].hp).toMatchObject({ current: 10 });
  });
});
