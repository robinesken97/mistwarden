// Added for Mistwarden on 2027-01-01.
/** A change of the sheltered areas is saved with the list it was made from, so that the server keeps what another DM changed meanwhile. */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/services/map.service', () => ({ default: { updateMap: vi.fn() } }));

import mapService from '@/services/map.service';
import { saveSceneWeather, useWeatherStore } from '@/stores/weatherStore';

const updateMap = vi.mocked(mapService.updateMap);
const [A, B, C] = ['a', 'b', 'c'].map((id) => ({ id, x: 0, y: 0, width: 50, height: 50 }));
const weather = { kind: 'none', wind: 0, direction: 0, density: 0 } as never;

beforeEach(() => {
  updateMap.mockReset().mockResolvedValue({} as never);
  useWeatherStore.setState({ scene: { mapId: 'm', weather, sheltered: [A] } });
});

it('sends each change of the areas with the list it was made from, the one before it included', async () => {
  await Promise.all([saveSceneWeather('c1', { shelteredAreas: [A, B] }), saveSceneWeather('c1', { shelteredAreas: [B, C] })]);
  expect(updateMap.mock.calls.map(([, , change]) => change)).toEqual([
    { shelteredAreasFrom: [A], shelteredAreas: [A, B] },
    { shelteredAreasFrom: [A, B], shelteredAreas: [B, C] },
  ]);
});

it('sends no list with a change of the weather alone', async () => {
  await saveSceneWeather('c1', { weather: { wind: 1 } });
  expect(updateMap.mock.calls[0][2]).toEqual({ weather: { wind: 1 } });
});
