// Added for Mistwarden on 2026-12-18.
/**
 * Areas held by a concentration end with it (services/spellLight.ts): after
 * every change to a character's sheet (onCharacterUpdated), its areas whose
 * spell it no longer concentrates on are ended, as an effect row it held is
 * (services/effects.ts endConcentration): a failed save, Concentrate on
 * another spell, the sheet's own end or rest. A long rest that passes on the
 * clock ends every one (endConcentrationAreas, services/effectClock.ts
 * passTime), as it ends every effect a concentration holds.
 */

import type { MapArea, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { bestEffort, getSocketInstance, onCharacterUpdated } from '../websocket/utils';
import { dropAreas } from './mapAreas';
import { syncZones } from './areaZones';
import { areaSpells, holdsSpell } from './spellLight';

type Held = Pick<MapArea, 'id' | 'mapId' | 'spellId' | 'audience' | 'authorId' | 'blocksSight' | 'effect' | 'hiddenFromPlayers'>;
const HELD_SELECT = {
  id: true, mapId: true, spellId: true, audience: true, authorId: true, blocksSight: true, effect: true, hiddenFromPlayers: true,
} as const satisfies Prisma.MapAreaSelect;

/** End these areas, map by map, and work each map's zones out again. Never throws. */
async function endHeld(campaignId: string, rows: readonly Held[]): Promise<number> {
  const byMap = new Map<string, Held[]>();
  for (const row of rows) byMap.set(row.mapId, [...(byMap.get(row.mapId) ?? []), row]);
  for (const [mapId, held] of byMap) {
    await bestEffort('areas.concentration', async () => {
      await dropAreas(campaignId, mapId, held);
      await syncZones(getSocketInstance(), campaignId, mapId);
    });
  }
  return rows.length;
}

/**
 * The areas this character's concentration holds whose spell `sheet` no longer concentrates on: ended. The
 * count ended.
 */
export async function endLapsedConcentrationAreas(campaignId: string, characterId: string, sheet: unknown): Promise<number> {
  const held = await prisma.mapArea.findMany({ where: { concentrationOf: characterId, map: { campaignId } }, select: HELD_SELECT });
  if (held.length === 0) return 0;
  const spells = await areaSpells(prisma, campaignId, held.map((h) => h.spellId));
  const lapsed = held.filter((h) => {
    const spell = h.spellId ? spells.get(h.spellId) : undefined;
    return !spell || !holdsSpell(sheet, spell);
  });
  return endHeld(campaignId, lapsed);
}

/** Every area a concentration holds in this campaign: ended (a long rest). The count ended. */
export async function endConcentrationAreas(campaignId: string): Promise<number> {
  const held = await prisma.mapArea.findMany({ where: { concentrationOf: { not: null }, map: { campaignId } }, select: HELD_SELECT });
  return endHeld(campaignId, held);
}

let unhook: (() => void) | null = null;

/** Follow every character change, once per process. */
export function registerSpellLightHooks(): void {
  if (unhook) return;
  unhook = onCharacterUpdated((event) => {
    if (event.gameSystem !== 'FIFTH_EDITION') return;
    void bestEffort('areas.concentration', async () => { await endLapsedConcentrationAreas(event.campaignId, event.characterId, event.data); });
  });
}
