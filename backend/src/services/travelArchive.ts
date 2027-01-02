// Added for Mistwarden on 2027-01-01.
/**
 * The journey on a travel map in a campaign archive. Ids mean nothing where it is imported, so a scene goes by its file in the archive
 * (`map-3`) and a place by its token's id there, and the importer puts the new ids in. What only this server can use stays behind: who has
 * eaten today, which scenes were set up at this stop, and the last walk as it was before.
 */

import { z } from 'zod';
import { GameDateSchema } from '../validators/campaigns';
import { TOKEN_ICONS } from '../utils/tokenIcons';
import { DAY_MAX } from '../utils/calendar';
import { cellOnMap, type GridFrame } from '../utils/tokenCentre';
import { MARCH_ENDS, nightsWith, readTravel, readTravelFrom, ROUTE_CELLS_MAX, routeProblem, sameCell, type MapTravel, type TravelFrom } from '../utils/travelMap';
import { MET_CREATURES_MAX } from '../validators/mapTravel';
import { MAP_LIMITS } from '../validators/mapLimits';

/** What a map of an archive is named by: its file, without the ending. */
export const mapRef = (index: number): string => `map-${index}`;

export function travelForArchive(stored: unknown, fileOf: ReadonlyMap<string, string>): object | null {
  const travel = readTravel(stored);
  if (!travel) return null;
  const { trail, nights, route, stop, today, lastSceneId, battleFeet } = travel;
  const scene = lastSceneId && fileOf.get(lastSceneId);
  return { trail, ...(nights && { nights }), ...(route && { route }), stop: stop ?? null, ...(today && { today: { ...today, fed: undefined } }), ...(scene && { lastSceneId: scene }), ...(battleFeet && { battleFeet }) };
}

export function travelFromForArchive(stored: unknown, fileOf: ReadonlyMap<string, string>): TravelFrom | null {
  const from = readTravelFrom(stored);
  const mapId = from && fileOf.get(from.mapId);
  return from && mapId ? { mapId, name: from.name } : null;
}

const cell = z.object({ x: z.number().int(), y: z.number().int() }).strip();
const ref = z.string().max(100);
/** Each part on its own: one that is not well formed is left off, and the journey keeps the rest. */
const ImportTravelSchema = z.object({
  trail: z.array(cell).max(ROUTE_CELLS_MAX),
  nights: z.array(cell.extend({ day: z.number().int().min(0).max(DAY_MAX).optional().catch(undefined) })).max(ROUTE_CELLS_MAX).optional().catch(undefined),
  route: z.array(cell.extend({ hard: z.boolean().optional() })).min(2).max(ROUTE_CELLS_MAX).optional().catch(undefined),
  stop: z.object({
    encounter: z.object({
      name: z.string().max(200), table: z.string().max(200), roll: z.number().int(), icon: z.enum(TOKEN_ICONS).optional().catch(undefined),
      creatures: z.array(z.object({ name: z.string().min(1).max(200), count: z.number().int().min(0).max(MET_CREATURES_MAX) }).strip()).max(20).optional().catch(undefined), fought: z.boolean().optional().catch(undefined),
    }).strip().optional().catch(undefined),
    placeTokenId: ref.optional().catch(undefined),
    night: z.boolean().optional().catch(undefined),
    why: z.enum(MARCH_ENDS).optional().catch(undefined),
    at: GameDateSchema.optional().catch(undefined),
  }).strip().nullable().optional().catch(null),
  today: z.object({ hours: z.number().min(0).max(1000), miles: z.number().min(0).max(100000), began: GameDateSchema.optional().catch(undefined) }).strip().optional().catch(undefined),
  lastSceneId: ref.optional().catch(undefined),
  battleFeet: z.number().int().min(MAP_LIMITS.minFeetPerSquare).max(MAP_LIMITS.maxBattleFeetPerSquare).optional().catch(undefined),
}).strip();
const ImportTravelFromSchema = z.object({ mapId: ref, name: z.string().max(MAP_LIMITS.maxNameLength) }).strip();

/** New ids for the ones of an archive: its scenes by file, this map's tokens by the id they had. */
export interface ArchiveIds { sceneOf: (file: string | null | undefined) => string | null; tokenOf: (id: string) => string | undefined }

/** An archive's journey as this campaign keeps it, or null for none that can be read. */
export function importedTravel(raw: unknown, party: { x: number; y: number } | undefined, map: GridFrame, { sceneOf, tokenOf }: ArchiveIds): MapTravel | null {
  const parsed = ImportTravelSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { nights, route, stop, today, lastSceneId, battleFeet } = parsed.data;
  const trail = parsed.data.trail.filter((c) => cellOnMap(c, map));
  const slept = nightsWith(nights, null, null, trail);
  const place = stop?.placeTokenId && tokenOf(stop.placeTokenId);
  const scene = sceneOf(lastSceneId);
  const why = stop && { ...(stop.encounter && { encounter: stop.encounter }), ...(place && { placeTokenId: place }), ...(stop.night && { night: true, ...(stop.why && { why: stop.why }) }) };
  const kept = why && Object.keys(why).length > 0 ? { ...why, ...(stop?.at && { at: stop.at }) } : null;
  return {
    trail, ...(slept.length > 0 && { nights: slept }),
    ...(route && party && !routeProblem(route, party, map) && { route }),
    stop: kept && sameCell(parsed.data.trail[parsed.data.trail.length - 1], party) ? kept : null,
    ...(today && { today }), canTakeBack: false, ...(scene && { lastSceneId: scene }), ...(battleFeet && { battleFeet }),
  };
}

export function importedTravelFrom(raw: unknown, { sceneOf }: ArchiveIds): TravelFrom | null {
  const parsed = ImportTravelFromSchema.safeParse(raw);
  const mapId = parsed.success ? sceneOf(parsed.data.mapId) : null;
  return parsed.success && mapId ? { mapId, name: parsed.data.name } : null;
}
