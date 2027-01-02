// Added for Mistwarden on 2027-01-01.
// ============================================
// The weather of the scene this page shows (zustand): the map draws it, the DM's card in the top bar and the sheltered
// areas' tool change it. AtmospherePlayer asks the server for it (useWeatherFeed) and hears of every change.
// ============================================

import { useEffect } from 'react';
import { create } from 'zustand';
import mapService from '@/services/map.service';
import type { Box, ShelteredArea, Weather } from '@/utils/weather';

/** The server's `weather:state`. The DM's areas are whole and have ids; a player's are the parts in their sight, plain boxes. */
export interface SceneWeather {
  mapId: string;
  weather: Weather;
  sheltered: Array<Box & { id?: string }>;
}

interface WeatherSocket {
  getSocket: () => { emit: (event: string, data: unknown) => unknown } | null;
  on: (event: 'weather:state', callback: (data: SceneWeather) => void) => void;
  off: (event: 'weather:state', callback: (data: SceneWeather) => void) => void;
}

/** Null until the server has answered for the map on screen. */
export const useWeatherStore = create<{ scene: SceneWeather | null }>(() => ({ scene: null }));

/** Saves on their way. What the server says meanwhile is older than what is on screen. */
let saving = 0;
let order: Promise<unknown> = Promise.resolve();
let ask: () => void = () => {};

/** The DM's change, of the weather only the fields that differ and of the areas with the list it was made from, so a second DM's stays; shown at once and saved after the ones before it; rejects, with the server's own state asked for again, when refused. */
export async function saveSceneWeather(campaignId: string, change: { weather?: Partial<Weather>; shelteredAreas?: ShelteredArea[] }): Promise<void> {
  const { scene } = useWeatherStore.getState();
  if (!scene) return;
  const weather = { ...scene.weather, ...change.weather };
  const sheltered = change.shelteredAreas ?? scene.sheltered;
  useWeatherStore.setState({ scene: { ...scene, weather, sheltered } });
  saving++;
  const save = order.then(() => mapService.updateMap(campaignId, scene.mapId, {
    ...change, ...(change.shelteredAreas && { shelteredAreasFrom: scene.sheltered as ShelteredArea[] }),
  }));
  order = save.catch(() => {});
  try {
    await save;
  } finally {
    if (--saving === 0) ask();
  }
}

/** Keeps the store on the map this page shows: asks on a new map and after every rejoin, and hears what changes. */
export function useWeatherFeed(socket: WeatherSocket | null, mapId: string | undefined, joinedEpoch: number): void {
  useEffect(() => {
    if (!socket || !mapId || !joinedEpoch) return;
    const heard = (data: SceneWeather) => {
      if (data.mapId === mapId && saving === 0) useWeatherStore.setState({ scene: data });
    };
    socket.on('weather:state', heard);
    ask = () => socket.getSocket()?.emit('weather:request', { mapId });
    ask();
    return () => {
      socket.off('weather:state', heard);
      ask = () => {};
    };
  }, [socket, mapId, joinedEpoch]);
  // Another map's weather never lies over this one; a dropped connection keeps what it has.
  useEffect(() => () => useWeatherStore.setState({ scene: null }), [mapId]);
}
