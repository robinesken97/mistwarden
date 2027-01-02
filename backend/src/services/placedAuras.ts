// Added for Mistwarden on 2027-01-02.
/**
 * Auras and areas a feature places at a point (model.ts PlacesArea): an area of the map that follows no token, and an effect on its
 * holder that counts its time.
 *
 * - Each ends with the other, by any path: the effect's end takes the area along (`endPlacedAreas`, from clearEffectConditions), and an area
 *   that is gone its effect, as the zones are worked out again after every area that goes (areaZones.ts workOutZones).
 * - Of an aura, the grants (`grants`, effects/aura.ts) and its holder's side are kept on that effect, worked out as it is placed: areaZones.ts
 *   puts them on who stands in it, as it does a feature's aura about its holder.
 *   shortcut: a sheet or a side that changes meanwhile counts once it is placed anew.
 * - It is moved as an area its caster moves is (areaMove.ts), by what the feature says.
 */

import type { MapArea, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import type { EndedRow } from './effectConditions';
// A cycle, used at call time only.
import { endAreas } from './areaZones';

/** What the effect names its area by; effects.ts NAMED, so one placed anew at once is no repeat. */
const PLACED = 'named:placed:';
export const placedSource = (areaId: string): string => `${PLACED}${areaId}`;
export const placedAreaOf = ({ effect }: { effect: unknown }): string | null => {
  const id = (effect as { source?: { id?: unknown } } | null)?.source?.id;
  return typeof id === 'string' && id.startsWith(PLACED) ? id.slice(PLACED.length) : null;
};

/** Whether the character who bears this row put it on itself, as a feature that places an area or makes an item does. */
export const ownRow = (r: { targetCharacterId: string | null; sourceCharacterId: string | null }): boolean => !!r.targetCharacterId && r.sourceCharacterId === r.targetCharacterId;

/** The rows of a campaign that count a placed area's time. */
export const placers = (tx: Prisma.TransactionClient | typeof prisma, campaignId: string) =>
  tx.activeEffect.findMany({ where: { campaignId, effect: { path: ['source', 'id'], string_starts_with: PLACED } } });

/** What the placed auras give, by their area's id. */
export function placedGrants(rows: ReadonlyArray<{ effect: unknown }>): Map<string, NonNullable<Effect['placed']>> {
  return new Map(rows.flatMap((row): Array<[string, NonNullable<Effect['placed']>]> => {
    const [areaId, placed] = [placedAreaOf(row), readEffects([row.effect])?.[0]?.placed];
    return areaId && placed ? [[areaId, placed]] : [];
  }));
}

/** How a feature lets its holder move this area, or undefined. */
export async function placedMove(area: Pick<MapArea, 'id' | 'casterCharacterId'>): Promise<NonNullable<Effect['placed']>['move']> {
  const row = await prisma.activeEffect.findFirst({ where: { targetCharacterId: area.casterCharacterId ?? '', effect: { path: ['source', 'id'], equals: placedSource(area.id) } } });
  return row ? readEffects([row.effect])?.[0]?.placed?.move : undefined;
}

/** These effects are over: so are the areas whose time they counted, of this campaign and placed by the character who bears the effect and put it on itself. Never throws. */
export async function endPlacedAreas(rows: ReadonlyArray<Pick<EndedRow, 'campaignId' | 'targetCharacterId' | 'sourceCharacterId' | 'effect' | 'pending'>>): Promise<void> {
  const placed = rows.flatMap((r) => { const id = placedAreaOf(r); return r.pending || !id || !ownRow(r) ? [] : [{ id, casterCharacterId: r.targetCharacterId }]; });
  if (placed.length === 0) return;
  await bestEffort('areas.placed.over', async () => {
    const areas = await prisma.mapArea.findMany({ where: { OR: placed, map: { campaignId: rows[0].campaignId } } });
    if (areas.length > 0) await endAreas(getSocketInstance(), rows[0].campaignId, areas);
  });
}
