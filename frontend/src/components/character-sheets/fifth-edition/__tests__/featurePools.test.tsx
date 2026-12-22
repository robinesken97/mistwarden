/**
 * The pool of a feature on the sheet: ki, Lay on Hands, sorcery points. One
 * counter per pool, never spent past empty or twice. SRD names only.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeaturesSection } from '../components/FeatureGroups';
import { shiftPool, useFeaturePools, type FeaturePoolActions } from '@/components/character/useFeaturePools';
import { grantOptions, sheetPools } from '@/utils/featureBlocks';
import { collectSheetFeatures } from '@/utils/featureEntries';
import api from '@/services/api';
import { CampaignRole, GameSystem } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/services/api', () => ({
  default: {
    getCampaignCharacters: vi.fn().mockResolvedValue({ roster: [
      { userId: 'u1', userName: 'A', role: 'PLAYER', characters: [{ id: 'me', name: 'Lyra', gameSystem: 'FIFTH_EDITION' }] },
      { userId: 'u2', userName: 'B', role: 'PLAYER', characters: [{ id: 'them', name: 'Brom', gameSystem: 'FIFTH_EDITION' }] },
      { userId: 'gm', userName: 'G', role: 'GM', characters: [{ id: 'npc', name: 'Guard', gameSystem: 'FIFTH_EDITION' }] },
    ] }),
  },
}));

const pool = (max: unknown, used = 0, recharge = 'long') => ({ max, used, recharge });
const sheet = (features: unknown[]) => ({ level: 5, class: 'Monk', classes: [{ name: 'Monk', level: 5 }], featuresAndTraits: features }) as unknown as FifthEditionCharacterData;
const show = (data: FifthEditionCharacterData, actions?: FeaturePoolActions) => render(
  <QueryClientProvider client={new QueryClient()}>
    <FeaturesSection campaignId="c1" foretoldValues={[]} pools={sheetPools(data)} gifts={grantOptions(data)} poolActions={actions} onSetUses={actions ? vi.fn() : undefined}
      spellcasting={data.spellcasting} groups={[{ key: 'g', kind: 'Other', name: 'Other', items: collectSheetFeatures(data).map((feature, index) => ({ feature, index })) }]} />
  </QueryClientProvider>,
);

const KI = { name: 'Ki', description: 'Ki points.', uses: { max: 5, used: 0, recharge: 'short' }, pool: pool(5, 1, 'short') };
const HANDS = { name: 'Lay on Hands', description: 'A pool of healing.', pool: pool(25, 5) };

describe('a pool on the sheet', () => {
  it('shows one counter for ki, the pool, and a tap spends a point', async () => {
    const shift = vi.fn(), convert = vi.fn();
    show(sheet([KI]), { shift, convert });
    expect(screen.getAllByText(/^\d+\/\d+$/)).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Spend a point of Ki, 4 of 5 left' }));
    expect(shift).toHaveBeenCalledWith(0, 'Ki', -1);
  });

  it('is off at 0 and says why', async () => {
    const shift = vi.fn(), convert = vi.fn();
    show(sheet([{ ...KI, pool: pool(5, 5) }]), { shift, convert });
    expect(screen.getByText('No points left')).toBeInTheDocument();
    const pill = screen.getByRole('button', { name: 'Spend a point of Ki, 0 of 5 left' });
    expect(pill).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(pill);
    expect(shift).not.toHaveBeenCalled();
  });

  it('counts the common sorcery points on one row', () => {
    show(sheet([{ name: 'Font of Magic', description: '', pool: pool(5) }, { name: 'Sorcery Points', description: '', pool: pool(5) }]), { shift: vi.fn(), convert: vi.fn() });
    expect(screen.getAllByText('5/5')).toHaveLength(1);
  });

  it('spends and gives back an amount for Lay on Hands, never more than there is', async () => {
    const shift = vi.fn().mockResolvedValue(true), convert = vi.fn();
    show(sheet([HANDS]), { shift, convert });
    await userEvent.click(screen.getByRole('button', { name: /^Lay on Hands: 20 of 25 points left/ }));
    const panel = screen.getByRole('group', { name: 'Points of Lay on Hands' });
    const field = within(panel).getByRole('textbox');
    await userEvent.type(field, '21');
    await userEvent.click(within(panel).getByRole('button', { name: 'Spend' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Only 20 left.');
    await userEvent.clear(field);
    await userEvent.type(field, '7');
    await userEvent.click(within(panel).getByRole('button', { name: 'Spend' }));
    await userEvent.type(field, '2');
    await userEvent.click(within(panel).getByRole('button', { name: 'Give back' }));
    expect(shift.mock.calls).toEqual([[0, 'Lay on Hands', -7, true], [0, 'Lay on Hands', 2, true]]);
  });

  it('keeps the typed number when its tap was not taken', async () => {
    let answer!: (done: boolean) => void;
    const shift = vi.fn(() => new Promise<boolean>((resolve) => { answer = resolve; }));
    show(sheet([HANDS]), { shift, convert: vi.fn() });
    await userEvent.click(screen.getByRole('button', { name: /^Lay on Hands: 20 of 25 points left/ }));
    const panel = screen.getByRole('group', { name: 'Points of Lay on Hands' });
    const spend = within(panel).getByRole('button', { name: 'Spend' });
    await userEvent.type(within(panel).getByRole('textbox'), '7');
    await userEvent.click(spend);
    expect(spend).toBeDisabled();
    await act(async () => answer(false));
    expect(within(panel).getByRole('textbox')).toHaveValue('7');
    await userEvent.click(spend);
    await act(async () => answer(true));
    expect(within(panel).getByRole('textbox')).toHaveValue('');
    expect(shift).toHaveBeenCalledTimes(2);
  });

  it('gives a reader the counts and no button', () => {
    show(sheet([KI, HANDS]));
    expect(screen.getByRole('img', { name: 'Ki: 4 of 5 points left' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Lay on Hands: 20 of 25 points left' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /point|Spend/i })).not.toBeInTheDocument();
  });
});

const INSPIRATION = { name: 'Bardic Inspiration', description: '', uses: { max: 3, used: 0, recharge: 'long' }, grant: { die: 6 } };

describe('giving a die', () => {
  const actions = (send = vi.fn().mockResolvedValue(null)) => ({ shift: vi.fn(), convert: vi.fn(), give: { campaignId: 'c1', selfId: 'me', send } });

  it('offers the rest of the party and gives with one tap', async () => {
    const live = actions();
    show(sheet([INSPIRATION]), live);
    await userEvent.click(screen.getByRole('button', { name: 'Give Bardic Inspiration' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Brom' }));
    expect(within(dialog).queryByText('Lyra')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Guard')).not.toBeInTheDocument();
    expect(live.give.send).toHaveBeenCalledWith(0, 'Bardic Inspiration', 'them');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('says what it gives, and who already holds a die cannot be tapped', async () => {
    vi.mocked(api.getCampaignCharacters).mockResolvedValueOnce({ roster: [{ userId: 'u2', userName: 'B', userAvatar: null, role: CampaignRole.PLAYER, joinedAt: '', characters: [{ id: 'them', name: 'Brom', tokenImageUrl: null, gameSystem: GameSystem.FIFTH_EDITION, userId: 'u2', hp: null, inspirationDie: { die: 8, from: 'Ysolde' } }] }] });
    const live = actions();
    show(sheet([{ ...INSPIRATION, uses: { max: 3, used: 1, recharge: 'long' } }]), live);
    await userEvent.click(screen.getByRole('button', { name: 'Give Bardic Inspiration' }));
    const row = await screen.findByRole('button', { name: /Brom/ });
    expect(row).toBeDisabled();
    expect(row).toHaveTextContent('Holds a d8 from Ysolde');
    expect(row).toHaveClass('row-off');
    expect(screen.getByRole('dialog')).toHaveTextContent('d6 for 10 minutes');
    expect(screen.getByRole('dialog')).toHaveTextContent('2 of 3 uses left');
  });

  it('shows why the server refused and stays open', async () => {
    show(sheet([INSPIRATION]), actions(vi.fn().mockResolvedValue({ error: 'No uses of Bardic Inspiration left' })));
    await userEvent.click(screen.getByRole('button', { name: 'Give Bardic Inspiration' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Brom' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No uses of Bardic Inspiration left');
  });

  it('locks the dialog when the answer was lost', async () => {
    const live = actions(vi.fn().mockResolvedValue({ error: 'No answer from the server.', lost: true }));
    show(sheet([INSPIRATION]), live);
    await userEvent.click(screen.getByRole('button', { name: 'Give Bardic Inspiration' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Brom' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No answer from the server.');
    expect(screen.getByRole('button', { name: 'Brom' })).toBeDisabled();
    await userEvent.click(within(screen.getByRole('dialog')).getByText('Close'));
    expect(live.give.send).toHaveBeenCalledTimes(1);
  });

  it('is off without a use and says why; without a campaign or for a reader there is no button', () => {
    const none = { ...INSPIRATION, uses: { max: 3, used: 3, recharge: 'long' } };
    const { unmount } = show(sheet([none]), actions());
    expect(screen.getByRole('button', { name: 'Give Bardic Inspiration' })).toBeDisabled();
    expect(screen.getByText('No uses left')).toBeInTheDocument();
    unmount();
    show(sheet([INSPIRATION]), { shift: vi.fn(), convert: vi.fn() });
    expect(screen.queryByRole('button', { name: 'Give Bardic Inspiration' })).not.toBeInTheDocument();
  });

  it('sends one grant for a double tap and reads the sheet again after a refusal', async () => {
    let answer!: (ack: { ok: false; error: string; local?: true }) => void;
    const grantDie = vi.fn(() => new Promise<{ ok: false; error: string; local?: true }>((resolve) => { answer = resolve; }));
    const reload = vi.fn();
    const { result } = renderHook(() => useFeaturePools({ move: vi.fn(), say: vi.fn(), table: { socket: { grantDie }, campaignId: 'c1', characterId: 'me', reload, warn: vi.fn() } }));
    const first = result.current.give!.send(0, 'Bardic Inspiration', 'them');
    await expect(result.current.give!.send(0, 'Bardic Inspiration', 'them')).resolves.toEqual({ error: expect.stringMatching(/already/) });
    answer({ ok: false, error: 'No answer from the server.', local: true });
    await expect(first).resolves.toEqual({ error: 'No answer from the server. Check the uses left before you give it again.', lost: true });
    expect(grantDie).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('sorcery points and spell slots', () => {
  const FONT = { name: 'Font of Magic', description: '', pool: pool(5, 2) };
  const caster = () => ({ ...sheet([FONT]), spellcasting: { slots: { 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 2 }, 3: { total: 2, expended: 0 } } } }) as unknown as FifthEditionCharacterData;

  // Created slots come first in the menu, the ones to turn into points after them.
  const option = (name: string, at: number) => screen.getAllByRole('option', { name })[at];

  it('offers what the points buy and what a slot gives, and does each on every pick', async () => {
    const convert = vi.fn();
    show(caster(), { shift: vi.fn(), convert });
    const menu = screen.getByRole('combobox', { name: 'Sorcery points and spell slots' });
    for (let i = 0; i < 2; i++) {
      await userEvent.click(menu);
      await userEvent.click(option('Level 1 slot', 0));
    }
    expect(convert.mock.calls).toEqual([[0, 'Font of Magic', 'create', 1], [0, 'Font of Magic', 'create', 1]]);
    await userEvent.click(menu);
    // 3 points buy no 3rd level slot (5); a level with no slot left cannot be turned.
    expect(option('Level 3 slot', 0)).toHaveAttribute('aria-disabled', 'true');
    expect(option('Level 2 slot', 1)).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(option('Level 1 slot', 1));
    expect(convert).toHaveBeenLastCalledWith(0, 'Font of Magic', 'turn', 1);
    // Level 3 is there to turn and to create; no level this caster has no slots of.
    await userEvent.click(menu);
    expect(screen.queryByRole('option', { name: 'Level 4 slot' })).not.toBeInTheDocument();
  });

  it('gives a reader no menu', () => {
    show(caster());
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('saves a conversion as one step on the stored sheet', async () => {
    let change!: (s: FifthEditionCharacterData) => FifthEditionCharacterData;
    const move = vi.fn((c: typeof change) => { change = c; return new Promise<boolean>(() => undefined); });
    const { result } = renderHook(() => useFeaturePools({ move, say: vi.fn() }));
    result.current.convert(0, 'Font of Magic', 'create', 1);
    result.current.convert(0, 'Font of Magic', 'create', 1);
    expect(move).toHaveBeenCalledTimes(1);
    const after = change(caster());
    expect(sheetPools(after)[0].remaining).toBe(1);
    expect(after.spellcasting!.slots!['1'].total).toBe(5);
    expect(() => change(after)).toThrow(/costs 2/);
  });
});

describe('a step on a pool', () => {
  it('refuses to spend what the stored sheet no longer holds and gives back no more than the maximum', () => {
    const data = sheet([{ ...KI, pool: pool(5, 4) }]);
    expect(() => shiftPool(data, 0, 'Ki', -2)).toThrow('Ki has only 1 left.');
    expect(() => shiftPool(data, 0, 'Lay on Hands', -1)).toThrow(/changed meanwhile/);
    expect(sheetPools(shiftPool(data, 0, 'Ki', 9))[0].remaining).toBe(5);
  });

  it('counts every quick tap and tells the chat of a healing pool once it is saved', async () => {
    const saved: Array<(done: boolean) => void> = [];
    const move = vi.fn(() => new Promise<boolean>((resolve) => { saved.push(resolve); }));
    const say = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useFeaturePools({ move, say }));
    const taps = [0, 1, 2].map(() => result.current.shift(0, 'Lay on Hands', -5, true));
    expect(move).toHaveBeenCalledTimes(3);
    expect(say).not.toHaveBeenCalled();
    saved.forEach((done, i) => done(i < 2));
    await expect(Promise.all(taps)).resolves.toEqual([true, true, false]);
    expect(say.mock.calls).toEqual([['uses Lay on Hands (5 points)'], ['uses Lay on Hands (5 points)']]);
  });
});
