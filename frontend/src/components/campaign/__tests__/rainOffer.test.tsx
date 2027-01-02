// Added for Mistwarden on 2027-01-02.
/** The top bar's weather offers to keep the rooms dry that it rains into: where, how often, and that nothing happens by itself. */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { CampaignMap } from '@/types';
import type { WallSegment, WallType } from '@/types/walls';
import type { Weather } from '@/utils/weather';

vi.mock('@/services/map.service', () => ({ default: { updateMap: vi.fn() } }));
const { spied } = vi.hoisted(() => ({ spied: vi.fn() }));
vi.mock('@/utils/shelterFromWalls', async (original) => {
  const real = await original<typeof import('@/utils/shelterFromWalls')>();
  return { ...real, sheltersInTurns: (...args: Parameters<typeof real.sheltersInTurns>) => { spied(); return real.sheltersInTurns(...args); } };
});

import mapService from '@/services/map.service';
import { settle } from '@/components/character-sheets/fifth-edition/components/justShown';
import { useWeatherStore } from '@/stores/weatherStore';
import { useAreasOnScreen } from '../map/areasOnScreen';
import AtmosphereWeather from '../AtmosphereWeather';

const updateMap = vi.mocked(mapService.updateMap);
const RAIN: Weather = { kind: 'rain', wind: 0.5, direction: 180, density: 0.5 };
/** A house of four walls, in squares of 50 px. */
const house = (x: number, y: number, door: WallType = 'door-closed', secret = false): WallSegment[] => {
  const [a, b, c, d] = [x * 50, y * 50, (x + 4) * 50, (y + 4) * 50];
  const wall = (x1: number, y1: number, x2: number, y2: number, type: WallType = 'wall') => ({ id: `${x1}-${y1}-${x2}-${y2}`, x1, y1, x2, y2, type, ...(secret && type !== 'wall' && { secret }) }) as WallSegment;
  return [wall(a, b, c, b, door), wall(c, b, c, d), wall(c, d, a, d), wall(a, d, a, b)];
};
const set = (walls: WallSegment[], weather: Weather = RAIN, sheltered: Array<{ id: string; x: number; y: number; width: number; height: number }> = [], id = 'm1') => {
  useAreasOnScreen.setState({ walls, map: { id, width: 24, height: 16, gridSize: 50 } as CampaignMap });
  useWeatherStore.setState({ scene: { mapId: id, weather, sheltered } });
};
const card = (open = true) => <AtmosphereWeather campaignId="c1" open={open} onEditShelters={() => {}} />;
const found = () => act(() => new Promise((next) => { setTimeout(next, 60); }));
const button = (name: string) => screen.queryByRole('button', { name });
const sheltered = () => useWeatherStore.getState().scene!.sheltered.length;

/** Whether the offer is in the card's sight. */
let inSight = true;
class Sight {
  constructor(private tell: (entries: { isIntersecting: boolean }[]) => void) {}
  observe() { this.tell([{ isIntersecting: inSight }]); }
  disconnect() {}
}

beforeEach(() => {
  inSight = true;
  vi.stubGlobal('IntersectionObserver', Sight);
  vi.clearAllMocks();
  localStorage.clear();
  settle.ms = 0;
  updateMap.mockReset().mockResolvedValue({} as never);
});

it('says how many rooms it rains into, keeps them dry in one press, and takes that back', async () => {
  set([...house(2, 2), ...house(10, 2)]);
  render(card());
  expect(await screen.findByText('It rains into 2 rooms.')).toBeInTheDocument();
  expect(button('Edit sheltered areas')).toHaveAccessibleDescription('It rains into 2 rooms.');
  expect(updateMap).not.toHaveBeenCalled();
  fireEvent.click(button('Keep them dry')!);
  expect(await screen.findByText('2 rooms stay dry.')).toBeInTheDocument();
  expect(sheltered()).toBe(2);
  expect(button('Let it rain in')).toBeNull();
  fireEvent.click(button('Undo')!);
  expect(await screen.findByText('It rains into 2 rooms.')).toBeInTheDocument();
  expect(sheltered()).toBe(0);
});

it('takes a double tap as one press', async () => {
  settle.ms = 350;
  set(house(2, 2));
  render(card());
  await screen.findByText('It rains into 1 room.');
  await act(() => new Promise((next) => { setTimeout(next, 360); }));
  fireEvent.click(button('Keep them dry')!);
  await screen.findByText('1 room stays dry.');
  fireEvent.click(button('Undo')!);
  await found();
  expect(screen.getByText('1 room stays dry.')).toBeInTheDocument();
});

it('leaves it, with the focus on the row, and asks no more on that scene', async () => {
  set(house(2, 2));
  const { unmount } = render(card());
  await screen.findByText('It rains into 1 room.');
  fireEvent.click(button('Let it rain in')!);
  expect(button('Edit sheltered areas')).toHaveFocus();
  expect(screen.getByText('0')).toBeInTheDocument();
  unmount();
  render(card());
  await found();
  expect(button('Keep them dry')).toBeNull();
  cleanup();
  set(house(2, 2), RAIN, [], 'm2');
  render(card());
  expect(await screen.findByText('It rains into 1 room.')).toBeInTheDocument();
});

it('closed without an answer it does not ask again either, and through that opening it stays', async () => {
  set(house(2, 2));
  const { rerender } = render(card());
  await screen.findByText('It rains into 1 room.');
  act(() => useWeatherStore.setState((s) => ({ scene: { ...s.scene!, weather: { ...RAIN, kind: 'mist' } } })));
  expect(button('Keep them dry')).toBeNull();
  act(() => useWeatherStore.setState((s) => ({ scene: { ...s.scene!, weather: { ...RAIN, kind: 'snow' } } })));
  expect(await screen.findByText('It snows into 1 room.')).toBeInTheDocument();
  expect(button('Let it snow in')).toBeInTheDocument();
  rerender(card(false));
  rerender(card(true));
  await found();
  expect(button('Keep them dry')).toBeNull();
});

it('asks again where the offer stayed below the card\'s end', async () => {
  inSight = false;
  set(house(2, 2));
  const { unmount } = render(card());
  await screen.findByText('It rains into 1 room.');
  unmount();
  render(card());
  expect(await screen.findByText('It rains into 1 room.')).toBeInTheDocument();
});

it('comes into sight under the weather just chosen, not on opening the card', async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  set(house(2, 2), { ...RAIN, kind: 'none' });
  const { unmount } = render(card());
  fireEvent.click(screen.getByRole('radio', { name: 'Rain' }));
  await screen.findByText('It rains into 1 room.');
  expect(scroll).toHaveBeenCalledOnce();
  unmount();
  scroll.mockClear();
  set(house(2, 2), RAIN, [], 'm2');
  render(card());
  await screen.findByText('It rains into 1 room.');
  expect(scroll).not.toHaveBeenCalled();
});

describe('offers nothing', () => {
  it.each([
    ['in mist', house(2, 2), { ...RAIN, kind: 'mist' as const }, []],
    ['without weather', house(2, 2), { ...RAIN, kind: 'none' as const }, []],
    ['without walls', [], RAIN, []],
    ['with a sheltered area there', house(2, 2), RAIN, [{ id: 'a', x: 0, y: 0, width: 50, height: 50 }]],
  ])('%s, and does not look for rooms', async (_, walls, weather, areas) => {
    set(walls, weather, areas);
    render(card());
    await found();
    expect(button('Keep them dry')).toBeNull();
    expect(spied).not.toHaveBeenCalled();
  });

  it('where the card is closed', async () => {
    set(house(2, 2));
    render(card(false));
    await found();
    expect(spied).not.toHaveBeenCalled();
  });

  it.each([
    ['where no room is closed', house(2, 2).slice(1)],
    ['for a room behind a secret door alone', house(2, 2, 'door-closed', true)],
  ])('%s', async (_, walls) => {
    set(walls);
    render(card());
    await found();
    expect(spied).toHaveBeenCalled();
    expect(button('Keep them dry')).toBeNull();
    expect(localStorage).toHaveLength(0);
  });
});
