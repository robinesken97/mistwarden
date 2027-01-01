// Added for Mistwarden on 2027-01-01.
// ============================================
// The DM draws the areas no weather falls inside: a drag makes a box, snapped to whole squares as a fog box is
// (map/fogSelection.ts), a press on an area without a drag takes it away.
// ============================================

import { useEffect, useRef, useState } from 'react';
import type { CampaignMap } from '@/types';
import { MAX_SHELTERED_AREAS, type Box, type ShelteredArea } from '@/utils/weather';
import { randomId } from '@/utils/uuid';
import { apiErrorMessage } from '@/utils/errors';
import { saveSceneWeather, useWeatherStore } from '@/stores/weatherStore';
import { fogOrigin } from '../coords';
import { gridFrame } from '../layers/types';
import { fogRectFromDrag, fogRectToPx } from '../fogSelection';
import type { MapTool, PointerAt } from './types';

/** Edit in the top bar's weather: the map takes this tool up. */
export const EDIT_SHELTERS_EVENT = 'mistwarden:edit-shelters';

interface UseShelterToolArgs {
  on: boolean;
  campaignId: string | undefined;
  map: CampaignMap | null;
  onRefused: (message: string) => void;
  onPutAway: () => void;
}

interface Point { x: number; y: number }

/** A finger shakes this far, in map pixels at the map's own size, and still taps. */
const TAP = 6;

/** The squares between two corners of a drag as one box, or null off the map. */
export function shelterBox(map: Pick<CampaignMap, 'width' | 'height' | 'gridSize'> & Parameters<typeof gridFrame>[0], from: Point, to: Point): Box | null {
  const squares = { fogCols: map.width, fogRows: map.height, cellPx: map.gridSize, revealed: [], ...fogOrigin(gridFrame(map)) };
  const rect = fogRectFromDrag(squares, from.x, from.y, to.x, to.y);
  if (!rect) return null;
  const { x, y, w, h } = fogRectToPx(squares, rect);
  return { x, y, width: w, height: h };
}

/** The list without the topmost area under a point; the same list where there is none. */
export function withoutAreaAt(areas: readonly ShelteredArea[], at: Point): readonly ShelteredArea[] {
  const hit = [...areas].reverse().find((a) => at.x >= a.x && at.y >= a.y && at.x < a.x + a.width && at.y < a.y + a.height);
  return hit ? areas.filter((a) => a !== hit) : areas;
}

export function useShelterTool({ on, campaignId, map, onRefused, onPutAway }: UseShelterToolArgs) {
  const scene = useWeatherStore((s) => s.scene);
  // The DM's areas all have ids; the store's type is a player's too.
  const areas = (on && scene?.mapId === map?.id ? scene?.sheltered ?? [] : []) as ShelteredArea[];
  const drag = useRef<{ from: Point; to: Point } | null>(null);
  const [drawn, setDrawn] = useState<Box | null>(null);
  const drop = () => {
    drag.current = null;
    setDrawn(null);
  };
  useEffect(drop, [on, map?.id]);

  const save = (shelteredAreas: readonly ShelteredArea[]) => {
    if (!campaignId) return;
    saveSceneWeather(campaignId, { shelteredAreas: [...shelteredAreas] })
      .catch((err: unknown) => onRefused(apiErrorMessage(err) || 'Could not save the sheltered areas.'));
  };

  const tool: MapTool = {
    down({ e, mapPx }: PointerAt) {
      if (!on || !map) return false;
      e.preventDefault(); // A native drag would end the moves.
      drag.current = { from: mapPx, to: mapPx };
      return true;
    },
    move({ mapPx }: PointerAt) {
      const held = drag.current;
      if (!held || !map) return false;
      held.to = mapPx;
      if (drawn || Math.hypot(mapPx.x - held.from.x, mapPx.y - held.from.y) > TAP) setDrawn(shelterBox(map, held.from, mapPx));
      return true;
    },
    up() {
      const held = drag.current;
      if (!held || !map) return;
      const tapped = !drawn && Math.hypot(held.to.x - held.from.x, held.to.y - held.from.y) <= TAP;
      drop();
      const without = tapped ? withoutAreaAt(areas, held.from) : areas;
      if (without !== areas) return save(without);
      const box = shelterBox(map, held.from, held.to);
      if (!box) return;
      if (areas.length >= MAX_SHELTERED_AREAS) return onRefused(`A scene holds at most ${MAX_SHELTERED_AREAS} sheltered areas.`);
      save([...areas, { id: randomId(), ...box }]);
    },
    cancel: drop,
    escape() {
      if (!on) return false;
      if (drag.current) drop();
      else onPutAway();
      return true;
    },
  };

  return { tool, areas, drawn, save, clearAll: () => save([]) };
}
