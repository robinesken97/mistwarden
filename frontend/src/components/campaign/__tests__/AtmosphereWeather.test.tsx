// Added for Mistwarden on 2027-01-01.
/**
 * The weather of the top bar's card: each row saves its own field of the scene on screen's weather, shown at once and sent in order. Wind and
 * density are numbers, so a value between two steps shows as the nearest. Without a kind the rest stands aside.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, optionLabels } from '@/test/select';
import type { Weather } from '@/utils/weather';

vi.mock('@/services/map.service', () => ({ default: { updateMap: vi.fn() } }));

import mapService from '@/services/map.service';
import { useWeatherFeed, useWeatherStore, type SceneWeather } from '@/stores/weatherStore';
import { EDIT_SHELTERS_EVENT } from '../map/tools/useShelterTool';
import AtmosphereWeather from '../AtmosphereWeather';

const updateMap = vi.mocked(mapService.updateMap);
const RAIN: Weather = { kind: 'rain', wind: 0.5, direction: 180, density: 0.5 };
const onEdit = vi.fn();
const show = (weather: Weather | null) => {
  useWeatherStore.setState({ scene: weather && { mapId: 'm1', weather, sheltered: [{ id: 'a', x: 0, y: 0, width: 50, height: 50 }] } });
  render(<AtmosphereWeather campaignId="c1" open onEditShelters={onEdit} />);
};
const box = (name: string) => screen.getByRole('combobox', { name });
const kind = (name: string) => screen.getByRole('radio', { name });

beforeEach(() => {
  vi.clearAllMocks();
  useWeatherStore.setState({ scene: null });
  updateMap.mockReset().mockResolvedValue({} as never);
});

describe('the rows', () => {
  it('offer every kind, three winds, eight directions and three densities', () => {
    show(RAIN);
    expect(within(screen.getByRole('radiogroup', { name: 'Weather' })).getAllByRole('radio').map((tile) => tile.textContent))
      .toEqual(['None', 'Rain', 'Storm', 'Snow', 'Mist', 'Sand', 'Ash', 'Leaves', 'Sparkles']);
    expect(kind('Rain')).toBeChecked();
    expect(box('Direction')).toHaveTextContent(/^To the southTo S$/);
    expect(optionLabels(box('Direction'))).toHaveLength(8);
    expect(optionLabels(box('Direction'))[4]).toBe('To the south');
    expect(screen.getByRole('radio', { name: 'Breezy' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Mid' })).toBeChecked();
  });

  it('hold Wind beside Density and Direction beside Sheltered areas', () => {
    show(RAIN);
    expect([...document.querySelectorAll('.row-pair')].map((pair) => [...pair.querySelectorAll('.row-title')].map((t) => t.textContent)))
      .toEqual([['Wind', 'Density'], ['Direction', 'Sheltered areas 1']]);
  });

  it('save the field that changed, one after the other, and show it at once', async () => {
    show(RAIN);
    fireEvent.click(kind('Snow'));
    fireEvent.click(screen.getByRole('radio', { name: 'Gale' }));
    chooseOption(box('Direction'), '45');
    fireEvent.click(screen.getByRole('radio', { name: 'High' }));
    expect(useWeatherStore.getState().scene?.weather).toEqual({ kind: 'snow', wind: 1, direction: 45, density: 1 });
    await waitFor(() => expect(updateMap).toHaveBeenCalledTimes(4));
    expect(updateMap.mock.calls.map((c) => c[2])).toEqual([{ weather: { kind: 'snow' } }, { weather: { wind: 1 } }, { weather: { direction: 45 } }, { weather: { density: 1 } }]);
  });

  it('show a value between two steps as the nearest', () => {
    show({ kind: 'ash', wind: 0.1, direction: 350, density: 0.8 });
    expect(screen.getByRole('radio', { name: 'Calm' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'High' })).toBeChecked();
    expect(box('Direction')).toHaveTextContent(/^To the northTo N$/);
  });

  it('stand aside without a kind; the sheltered areas stay', () => {
    show({ ...RAIN, kind: 'none' });
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Gale' })).toBeNull();
    expect(kind('None')).toBeChecked();
    expect(screen.getByText('No weather falls inside them.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit sheltered areas' })).toBeEnabled();
  });

  it('are off without a scene', () => {
    show(null);
    expect(kind('Rain')).toBeDisabled();
    expect(screen.getByText('Open a scene first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit sheltered areas' })).toBeDisabled();
  });

  it('say what the server refused', async () => {
    updateMap.mockRejectedValueOnce(new Error('Not now.'));
    show(RAIN);
    fireEvent.click(kind('Mist'));
    expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement();
  });
});

it('Sheltered areas puts the panel away and takes up the tool on the map', () => {
  const heard = vi.fn();
  window.addEventListener(EDIT_SHELTERS_EVENT, heard);
  show(RAIN);
  fireEvent.click(screen.getByRole('button', { name: 'Edit sheltered areas' }));
  window.removeEventListener(EDIT_SHELTERS_EVENT, heard);
  expect(onEdit).toHaveBeenCalledOnce();
  expect(heard).toHaveBeenCalledOnce();
});

describe('the feed', () => {
  function feed() {
    const handlers = new Set<(d: SceneWeather) => void>();
    const emit = vi.fn();
    const raw = { emit };
    const socket = { getSocket: () => raw, on: (_: 'weather:state', f: (d: SceneWeather) => void) => void handlers.add(f), off: (_: 'weather:state', f: (d: SceneWeather) => void) => void handlers.delete(f) };
    const hook = renderHook(({ mapId, epoch }) => useWeatherFeed(socket, mapId, epoch), { initialProps: { mapId: 'm1', epoch: 1 } });
    return { ...hook, emit, hear: (d: SceneWeather) => act(() => handlers.forEach((f) => f(d))) };
  }
  const state = (mapId: string): SceneWeather => ({ mapId, weather: RAIN, sheltered: [] });

  it('asks for the map on screen, again after a rejoin, and takes its answers alone', () => {
    const { emit, hear, rerender } = feed();
    expect(emit.mock.calls).toEqual([['weather:request', { mapId: 'm1' }]]);
    hear(state('m2'));
    expect(useWeatherStore.getState().scene).toBeNull();
    hear(state('m1'));
    expect(useWeatherStore.getState().scene?.weather).toEqual(RAIN);
    rerender({ mapId: 'm1', epoch: 2 });
    expect(emit).toHaveBeenCalledTimes(2);
    // A dropped connection keeps the weather, another scene does not.
    expect(useWeatherStore.getState().scene).not.toBeNull();
    rerender({ mapId: 'm2', epoch: 2 });
    expect(useWeatherStore.getState().scene).toBeNull();
  });
});
