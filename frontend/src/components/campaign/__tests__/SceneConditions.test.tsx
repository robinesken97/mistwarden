// Added for Mistwarden on 2026-12-25.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import SceneConditions, { changedOnto, type SceneCondition } from '../SceneConditions';

const { getMap, updateMap, on, off } = vi.hoisted(() => ({ getMap: vi.fn(), updateMap: vi.fn(), on: vi.fn(), off: vi.fn() }));
vi.mock('@/services/map.service', () => ({ default: { getMap, updateMap } }));
vi.mock('@/services/socket', () => ({ default: { on, off } }));

const rain: SceneCondition = { id: 'r', label: 'Rain', shown: true, effects: ['sightPerceptionDisadvantage'], save: { ability: 'con', dc: 10, everyMinutes: 60 } };
const heat: SceneCondition = { id: 'h', label: 'Heat', shown: false, effects: ['hotWeather'] };
const map = { id: 'm', name: 'Old road', sceneConditions: [rain] };
/** What the other DM's save sends this one. */
const hear = (sceneConditions: SceneCondition[]) => act(async () => { on.mock.calls[on.mock.calls.length - 1][1]({ mapId: 'm', sceneConditions }); });
const sent = () => updateMap.mock.calls[updateMap.mock.calls.length - 1][2].sceneConditions as SceneCondition[];
const menu = async (name: string, item: string) => {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: `More for ${name}` })); });
  await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: item })); });
};

beforeEach(() => {
  vi.clearAllMocks();
  getMap.mockResolvedValue({ sceneConditions: [rain] });
  updateMap.mockImplementation(async (_c, _m, data) => data);
});

const open = () => act(async () => { render(<SceneConditions campaignId="c" map={map} />); });

describe('SceneConditions', () => {
  it('keeps what only the other DM changed, whatever order its keys come in', () => {
    const theirs = { ...rain, shown: false, save: { dc: 10, ability: 'con' as const, everyMinutes: 60 }, passedMinutes: 30 };
    expect(changedOnto(theirs, rain, { ...rain, label: 'Downpour' })).toEqual({ ...theirs, label: 'Downpour' });
  });

  it('saves a change onto the stored list, and leaves a typed name alone when the list arrives anew', async () => {
    await open();
    expect(screen.getByText((_, el) => el?.textContent === 'CON save DC 10 every 60 min')).toBeInTheDocument();
    await menu('Rain', 'Edit');
    const dialog = screen.getByRole('dialog', { name: 'Edit condition' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Downpour' } });
    const theirs = [{ ...rain, shown: false }, heat];
    getMap.mockResolvedValue({ sceneConditions: theirs });
    await hear(theirs);
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Downpour');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })); });
    expect(sent()).toEqual([{ ...rain, label: 'Downpour', shown: false }, heat]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks before a typed condition is lost, and Discard closes the window', async () => {
    await open();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Add condition' })); });
    const dialog = screen.getByRole('dialog', { name: 'Add condition' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Fog' } });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' })); });
    const question = screen.getByRole('dialog', { name: 'Discard changes?' });
    await act(async () => { fireEvent.click(within(question).getByRole('button', { name: 'Discard' })); });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('adds one and removes one', async () => {
    await open();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Add condition' })); });
    const dialog = screen.getByRole('dialog', { name: 'Add condition' });
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: ' Fog ' } });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })); });
    expect(sent()[1]).toMatchObject({ label: 'Fog', shown: true, effects: [] });
    await menu('Rain', 'Remove');
    expect(sent()).toEqual([]);
  });
});
