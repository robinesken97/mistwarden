// Added for Mistwarden on 2027-01-02.
// ============================================
// It rains into the houses: on a scene with falling weather, walls that close rooms in and no sheltered areas, the top bar's weather
// offers From walls (map/tools/useSheltersFromWalls.ts) instead of leaving it to be found. Looked for only while the card is
// open, and offered in one opening per scene, the one in which it was seen: after that the row Sheltered areas is the way there.
// ============================================

import { useEffect, useState, type RefObject } from 'react';
import type { WallSegment } from '@/types/walls';
import { saveSceneWeather, useWeatherStore } from '@/stores/weatherStore';
import { optionalStorage } from '@/utils/optionalStorage';
import { sheltersInTurns } from '@/utils/shelterFromWalls';
import { MAX_SHELTERED_AREAS, type ShelteredArea, type Weather } from '@/utils/weather';
import { useAreasOnScreen } from '../areasOnScreen';
import { useSheltersFromWalls } from '../tools/useSheltersFromWalls';

/** What falls from the sky, and so into a house; mist, sand, leaves and sparkles drift. */
const FALLS: Partial<Record<Weather['kind'], [says: string, leave: string]>> = {
  rain: ['It rains', 'Let it rain in'], storm: ['It rains', 'Let it rain in'], snow: ['It snows', 'Let it snow in'], ash: ['Ash falls', 'Let it fall in'],
};
/** Whether this device has offered it for a scene. */
const offeredKey = (mapId: string) => `mistwarden.rainOffered.${mapId}`;

export interface RainOffer {
  text: string;
  /** Offered: keeps the rooms dry, or leaves them as they are. */
  keep?: () => void;
  leave?: () => void;
  /** What leaving them is called. */
  leaveLabel?: string;
  /** Taken: back to before. */
  undo?: () => void;
}

const inRooms = (n: number) => (n === 1 ? '1 room' : `${n} rooms`);

/** `at`: where the offer stands, often below the card's end: what was never in sight has not been offered. */
export function useRainOffer(at: RefObject<Element | null>, open: boolean, campaignId: string, onRefused: (err: unknown) => void): RainOffer | null {
  const scene = useWeatherStore((s) => s.scene);
  const onScreen = useAreasOnScreen((s) => s.map);
  const walls = useAreasOnScreen((s) => s.walls);
  const map = scene && onScreen?.id === scene.mapId ? onScreen : null;
  const mapId = map?.id;
  const areas = (scene?.sheltered ?? []) as ShelteredArea[];
  const fromWalls = useSheltersFromWalls({
    map, walls, areas,
    save: (shelteredAreas) => { saveSceneWeather(campaignId, { shelteredAreas: [...shelteredAreas] }).catch(onRefused); },
  });
  const [asks, setAsks] = useState(false);
  const [found, setFound] = useState<{ mapId: string; walls: readonly WallSegment[]; rooms: number; dry: number } | null>(null);

  useEffect(() => {
    if (open) setAsks(mapId !== undefined && !optionalStorage.getItem(offeredKey(mapId)));
  }, [open, mapId]);

  const falls = scene ? FALLS[scene.weather.kind] : undefined;
  const look = open && asks && falls !== undefined && walls.length > 0 && areas.length === 0;
  useEffect(() => {
    if (!look || !map) return;
    let gone = false;
    // A pause that never ends stops the work.
    const pause = () => new Promise((next) => { if (!gone) setTimeout(next, 0); });
    void sheltersInTurns(pause, map, walls, [], MAX_SHELTERED_AREAS).then((plan) => {
      // One room as large as the map is a cave or a fenced field: nobody rains into a house there.
      if (!gone) setFound({ mapId: map.id, walls, rooms: plan.wholeMap ? 0 : plan.rooms, dry: plan.rooms - plan.leftOut });
    });
    return () => { gone = true; };
  }, [look, map, walls]);

  const { rooms, dry } = found && found.mapId === mapId && found.walls === walls ? found : { rooms: 0, dry: 0 };
  const offered = look && rooms > 0;
  useEffect(() => {
    const el = at.current;
    if (!offered || !mapId || !el || typeof IntersectionObserver === 'undefined') return;
    const sight = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) optionalStorage.setItem(offeredKey(mapId), '1');
    }, { threshold: 0.9 });
    sight.observe(el);
    return () => sight.disconnect();
  }, [at, offered, mapId]);

  if (offered) return {
    text: `${falls[0]} into ${inRooms(rooms)}.`,
    leaveLabel: falls[1],
    keep: () => fromWalls.press(),
    leave: () => { if (mapId) optionalStorage.setItem(offeredKey(mapId), '1'); setAsks(false); },
  };
  if (asks && rooms > 0 && fromWalls.undo) return { text: `${inRooms(dry)} ${dry === 1 ? 'stays' : 'stay'} dry.`, undo: fromWalls.undo };
  return null;
}
