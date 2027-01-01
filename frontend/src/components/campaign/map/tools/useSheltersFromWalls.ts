// Added for Mistwarden on 2027-01-01.
// ============================================
// From walls, beside Clear all in the sheltered areas' card: one press adds an area for every room the walls close in
// (utils/shelterFromWalls.ts), a line says what happened, and Undo takes away what the last press that added something added.
// What it left out, yards and rooms behind secret doors, a press of its own adds.
// ============================================

import { useState } from 'react';
import type { CampaignMap } from '@/types';
import type { WallSegment } from '@/types/walls';
import { useWeatherStore } from '@/stores/weatherStore';
import { shelterPlanText, sheltersInTurns, type ShelterToo } from '@/utils/shelterFromWalls';
import { randomId } from '@/utils/uuid';
import { MAX_SHELTERED_AREAS, type ShelteredArea } from '@/utils/weather';

export interface SheltersFromWalls {
  /** Why it cannot be pressed, or null. */
  offBecause: string | null;
  working: boolean;
  press: (too?: ShelterToo) => void;
  /** How many of each the last press left out. */
  leftOut: { yards: number; secret: number } | null;
  /** What the last press did, until the areas it speaks of are changed. */
  said: string | null;
  undo: (() => void) | null;
}

interface Args {
  map: CampaignMap | null;
  walls: readonly WallSegment[];
  areas: readonly ShelteredArea[];
  save: (areas: readonly ShelteredArea[]) => void;
}

const idsOf = (areas: readonly { id?: string }[]) => areas.map((a) => a.id).join(' ');
/** The DM's areas of this map as they are now, or null once another map is on screen. */
function areasNow(mapId: string): readonly ShelteredArea[] | null {
  const { scene } = useWeatherStore.getState();
  return scene?.mapId === mapId ? (scene.sheltered as ShelteredArea[]) : null;
}

export function useSheltersFromWalls({ map, walls, areas, save }: Args): SheltersFromWalls {
  const [working, setWorking] = useState(false);
  const [last, setLast] = useState<{ mapId: string; text: string; leftOut: { yards: number; secret: number }; added: ReadonlySet<string>; now: string } | null>(null);

  const find = async (on: CampaignMap, too?: ShelterToo) => {
    // Areas another DM changed meanwhile: worked out again, so that nothing of theirs is lost or covered twice.
    for (let present = areasNow(on.id); present;) {
      const plan = await sheltersInTurns(() => new Promise((next) => { setTimeout(next, 0); }), on, walls, present, MAX_SHELTERED_AREAS, too);
      const now = areasNow(on.id);
      if (now && idsOf(now) !== idsOf(present)) { present = now; continue; }
      if (!now) return;
      const added = plan.added.map((box) => ({ id: randomId(), ...box }));
      if (added.length > 0) save([...now, ...added]);
      // A press that adds nothing leaves the Undo of the one before.
      setLast((before) => ({
        mapId: on.id, text: shelterPlanText(plan, MAX_SHELTERED_AREAS), leftOut: { yards: plan.yards, secret: plan.secret }, now: idsOf([...now, ...added]),
        added: added.length > 0 || before?.mapId !== on.id ? new Set(added.map((a) => a.id)) : before.added,
      }));
      return;
    }
  };

  const left = last && areas.some((a) => last.added.has(a.id));
  const current = last && last.mapId === map?.id && (left || last.now === idsOf(areas));
  return {
    offBecause: walls.length === 0 ? 'This map has no walls to find rooms by.' : null,
    working,
    press: (too) => {
      if (!map || working) return;
      setWorking(true);
      void find(map, too).finally(() => setWorking(false));
    },
    leftOut: current ? last.leftOut : null,
    said: current ? last.text : null,
    undo: current && left ? () => save(areas.filter((a) => !last.added.has(a.id))) : null,
  };
}
