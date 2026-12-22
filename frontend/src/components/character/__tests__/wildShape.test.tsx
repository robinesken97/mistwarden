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

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn() }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/services/api', () => {
  const api = { getCharacter: mocks.getCharacter };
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
    ...over,
  };
  return { calls, socket: fakeSocket(calls) };
};

interface Who { data?: FifthEditionCharacterData; canEdit?: boolean; socket?: never }
const useHarness = ({ data = sheet(), canEdit = true, socket }: Who) => {
  const [held, setCharacter] = useState(() => character(data));
  return { actions: useSheetActions({ character: held, setCharacter, canEdit, isGm: false, socket, campaign: { id: 'camp' } as never }), held, setCharacter };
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

beforeEach(() => { mocks.getCharacter.mockReset().mockImplementation(async () => ({ character: character(sheet(1), 'v2') })); });

describe('the button on the Wild Shape row', () => {
  it('lists the beasts with the level\'s limit and takes the shape of the one pressed', async () => {
    const { calls, socket } = socketWith();
    show({ socket });
    await userEvent.click(button()!);
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByText('Beasts up to CR 1/4, no flying or swimming speed.')).toBeInTheDocument();
    for (const fact of ['CR 1/4', 'Medium beast', 'Walk 40 ft.', 'Climb 30 ft.']) expect(dialog.getByText(fact)).toBeInTheDocument();
    // A short list needs no search field.
    expect(dialog.queryByRole('searchbox')).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Use Wolf' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await flush();
    expect(calls.startForm.mock.calls).toEqual([[{ characterId: 'c1', creatureId: 'wolf', source: { kind: 'feature' } }]]);
    expect(mocks.getCharacter).toHaveBeenCalledWith('c1');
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
    await userEvent.click(await screen.findByRole('button', { name: 'Use Wolf' }));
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

  it('reads the held form\'s values and ends it', async () => {
    const { calls, socket } = socketWith({ viewForm: vi.fn().mockResolvedValue(page) });
    const hook = renderHook(() => useHarness({ socket, data: sheet(0, 4, form) }));
    await flush();
    const shown = hook.result.current.actions.sheetProps.form!;
    expect(shown).toMatchObject({ ac: 13, keepsProficiencies: true, timeLeft: '2 hours' });
    act(() => { shown.onRevert!(); shown.onRevert!(); });
    await flush();
    expect(calls.revertForm.mock.calls).toEqual([['c1']]);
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
