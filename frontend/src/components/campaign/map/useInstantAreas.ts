// An instant spell's area leaves the map once its damage is dealt: its author's
// page takes it away when a later event of the same spell is applied
// (stores/combatEventsStore.ts). By hand it can be deleted at any time.
import { useEffect, useRef } from 'react';
import { useCombatEvents } from '@/stores/combatEventsStore';
import type { MapArea } from '@/types/areas';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { MapAreas } from './useMapAreas';

type Spells = ReadonlyMap<string, { name: string; instant: boolean }>;

/** The instant areas of `userId` an applied event of their spell, made after them, has dealt with. */
export function spentInstantAreas(areas: MapArea[], events: CombatEventSent[], userId: string, spells: Spells): MapArea[] {
  return areas.filter((area) => {
    const spell = area.spellId ? spells.get(area.spellId) : undefined;
    if (area.authorId !== userId || !spell?.instant) return false;
    return events.some((e) => e.stage === 'applied' && (e.spell?.id === area.spellId || e.spell?.name === spell.name)
      && Date.parse(e.createdAt) >= Date.parse(area.createdAt));
  });
}

export function useInstantAreas({ areas, erase }: MapAreas, userId: string | undefined, spells: Spells) {
  const events = useCombatEvents((s) => s.events);
  // Once per area: a refused removal brings it back, and it stays.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!userId) return;
    for (const area of spentInstantAreas(areas, Object.values(events), userId, spells)) {
      if (asked.current.has(area.id)) continue;
      asked.current.add(area.id);
      erase(area);
    }
  }, [areas, erase, events, userId, spells]);
}
