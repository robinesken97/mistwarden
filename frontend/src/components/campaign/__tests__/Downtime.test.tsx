// Added for Mistwarden on 2026-12-25.
/** The days between adventures in the Pass time window: what is asked of the server, what it answers in rows, and a lost answer. */
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Downtime, { newDowntime } from '../Downtime';
import type { DowntimeRequest } from '@/types/downtime';

const api = vi.hoisted(() => ({ getCampaignCharacters: vi.fn(), previewDowntime: vi.fn(), applyDowntime: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

const worked = (characterId: string, name: string, over = {}) => ({ characterId, name, status: 'ready', costs: [{ what: 'Modest lifestyle', cp: 700 }], totalCp: 700, purseCp: 5000, notes: [], ...over });
const Held = ({ onClose, levelTraining }: { onClose: () => void; levelTraining?: boolean }) => {
  const [state, setState] = useState(newDowntime);
  return <Downtime campaignId="c1" state={state} onState={setState} onClose={onClose} levelTraining={levelTraining} />;
};
const open = (levelTraining?: boolean) => {
  const onClose = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><Held onClose={onClose} levelTraining={levelTraining} /></QueryClientProvider>);
  return onClose;
};
const apply = () => screen.getByRole('button', { name: 'Apply' });
const press = async () => { await waitFor(() => expect(apply()).toBeEnabled()); await userEvent.click(apply()); };
const choose = async (label: string, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(`^${option}`) }));
};

beforeEach(() => {
  vi.clearAllMocks();
  api.getCampaignCharacters.mockResolvedValue({ roster: [{ userName: 'Ida', characters: [{ id: 'a', name: 'Maren', gameSystem: 'FIFTH_EDITION' }, { id: 'b', name: 'Tovi', gameSystem: 'FIFTH_EDITION' }] }] });
  api.previewDowntime.mockImplementation(async (_c: string, r: DowntimeRequest) => ({ days: r.days, characters: r.characters.map((c) => worked(c.characterId, c.characterId === 'a' ? 'Maren' : 'Tovi')) }));
  api.applyDowntime.mockImplementation(async (_c: string, r: DowntimeRequest & { downtimeId: string }) => ({ downtimeId: r.downtimeId, days: r.days, timePassed: true, characters: r.characters.map((c) => worked(c.characterId, 'Maren', { status: 'applied' })) }));
});

describe('Downtime', () => {
  it('asks for the first preview as soon as the characters are there, without the wait that typing has', async () => {
    vi.useFakeTimers();
    try {
      open();
      await act(() => vi.advanceTimersByTimeAsync(50));
      expect(api.previewDowntime).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('previews a modest week for every 5E character and shows what each pays', async () => {
    open();
    expect(await screen.findByText('7 days between adventures. The costs come out of each purse.')).toBeInTheDocument();
    expect(api.previewDowntime).toHaveBeenLastCalledWith('c1', { days: 7, characters: ['a', 'b'].map((characterId) => ({ characterId, lifestyle: 'modest', activity: { kind: 'none' } })) });
    expect(screen.getByText('Maren')).toBeInTheDocument();
    expect(screen.getAllByText('7 gp')).toHaveLength(2);
  });

  it('asks for the name before training is worked out, and sends it', async () => {
    open();
    await screen.findByText(/^7 days/);
    await choose('Activity', 'Train a language or tool');
    expect(screen.getByRole('status')).toHaveTextContent('Name the language or the tool.');
    expect(apply()).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Language or tool' }), { target: { value: 'Elvish' } });
    await waitFor(() => expect(api.previewDowntime).toHaveBeenLastCalledWith('c1', expect.objectContaining({ characters: expect.arrayContaining([expect.objectContaining({ activity: { kind: 'training', name: 'Elvish' } })]) })));
  });

  it('starts an activity with checks on plain numbers to change, and says what came of it', async () => {
    open();
    await screen.findByText(/^7 days/);
    await choose('Activity', 'Gamble');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'DC of check 1' }), { target: { value: '12' } });
    await choose('Check 2', 'None');
    const activity = { kind: 'gambling', checks: [{ skill: 'deception', dc: 12 }], costCp: 1000, daysNeeded: 5, gainCp: 1000, complication: 10 };
    await waitFor(() => expect(api.previewDowntime).toHaveBeenLastCalledWith('c1', expect.objectContaining({ characters: expect.arrayContaining([expect.objectContaining({ activity })]) })));
    api.applyDowntime.mockResolvedValue({ downtimeId: 'd', days: 7, timePassed: true, characters: [
      worked('a', 'Maren', { status: 'applied', ventured: { checks: [{ skill: 'deception', dc: 12, total: 17, passed: true }], gainCp: 1000, complication: { text: 'A rival takes note' } } }),
      worked('c', 'Brom', { status: 'already-applied', reason: 'These days are already applied to the character', ventured: { checks: [], gainCp: 0, complication: { text: 'A debt comes due' } } }),
      worked('b', 'Tovi', { status: 'applied', ventured: { checks: [{ skill: 'deception', dc: 12, total: null, passed: null }], gainCp: 0 } }),
    ] });
    await press();
    for (const words of ['Deception 17, passed', 'Brings 10 gp', 'Complication: A rival takes note', 'Complication: A debt comes due', 'Deception is yours to roll']) expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it('asks for the item to sell, and research for a check only where one is chosen', async () => {
    open();
    await screen.findByText(/^7 days/);
    await choose('Activity', 'Sell a magic item');
    expect(screen.getByRole('status')).toHaveTextContent('Name the item.');
    await choose('Activity', 'Research');
    const asked = (activity: object) => waitFor(() => expect(api.previewDowntime).toHaveBeenLastCalledWith('c1', expect.objectContaining({ characters: expect.arrayContaining([expect.objectContaining({ activity })]) })));
    await asked({ kind: 'researching' });
    await choose('Check 1', 'History');
    await asked({ kind: 'researching', checks: [{ skill: 'history', dc: 10 }], complication: 0 });
  });

  it('sends a spell to copy with its level and school', async () => {
    open();
    await screen.findByText(/^7 days/);
    await choose('Activity', 'Copy a spell');
    fireEvent.change(screen.getByRole('textbox', { name: 'Spell' }), { target: { value: 'Fireball' } });
    await waitFor(() => expect(api.previewDowntime).toHaveBeenLastCalledWith('c1', expect.objectContaining({ characters: expect.arrayContaining([expect.objectContaining({ activity: { kind: 'copying', name: 'Fireball', level: 1, school: 'evocation' } })]) })));
  });

  it('offers level training only under its table rule', async () => {
    open(true);
    await screen.findByText(/^7 days/);
    await choose('Activity', 'Train for a level');
    expect(screen.getByRole('status')).toHaveTextContent('Set what the training costs.');
  });

  it('says who cannot pay, and applies nothing where nobody can', async () => {
    api.previewDowntime.mockImplementation(async () => ({ days: 7, characters: [worked('a', 'Maren', { status: 'short', shortCp: 250 })] }));
    open();
    expect(await screen.findByText('2 gp 5 sp short')).toBeInTheDocument();
    expect(apply()).toBeDisabled();
  });

  it('applies the days with the time, and says what was done', async () => {
    const onClose = open();
    await press();
    expect(api.applyDowntime).toHaveBeenCalledWith('c1', expect.objectContaining({ days: 7, passTime: true, downtimeId: expect.any(String) }));
    expect(await screen.findByText('7 days settled. The time passed.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('sends the same days again after a lost answer, so they count once', async () => {
    api.applyDowntime.mockRejectedValueOnce(new Error('network'));
    open();
    await press();
    expect(await screen.findByText('These days were sent before')).toBeInTheDocument();
    await press();
    const sent = api.applyDowntime.mock.calls.map((c) => c[1].downtimeId);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toBe(sent[1]);
  });

  it('sends them again though the purses read empty by now, and shows what came of them', async () => {
    api.applyDowntime.mockImplementationOnce(async () => {
      api.previewDowntime.mockResolvedValue({ days: 7, characters: [worked('a', 'Maren', { status: 'short', shortCp: 250 }), worked('b', 'Tovi', { status: 'short', shortCp: 250 })] });
      throw new Error('network');
    });
    open();
    await press();
    await screen.findByText('These days were sent before');
    // What the window reads once it is opened again or a field is changed.
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Days' }), { target: { value: '8' } });
    expect(await screen.findAllByText('2 gp 5 sp short')).toHaveLength(2);
    api.applyDowntime.mockResolvedValue({ downtimeId: 'd', days: 8, timePassed: true, characters: [worked('a', 'Maren', { status: 'already-applied', ventured: { checks: [], gainCp: 0, complication: { text: 'A debt comes due' } } })] });
    await press();
    expect(await screen.findByText('Complication: A debt comes due')).toBeInTheDocument();
    expect(screen.getByText('These days were settled before. The time passed.')).toBeInTheDocument();
  });

  it('does not ask for the time of days settled before it was kept', async () => {
    api.applyDowntime.mockResolvedValue({ downtimeId: 'd', days: 7, timePassed: null, characters: [worked('a', 'Maren', { status: 'already-applied' })] });
    open();
    await press();
    expect(await screen.findByText(/^These days were settled before\. Whether the time passed with them was not kept/)).toBeInTheDocument();
    expect(screen.queryByText(/let it pass/)).toBeNull();
  });
});
