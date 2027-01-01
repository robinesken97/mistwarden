// Added for Mistwarden on 2027-01-01.
/**
 * The weather of a scene and its sheltered areas on the wire (utils/weather.ts). One event, `weather:state`, whole each time.
 *
 * The weather reaches everyone who may read the map. Of the sheltered areas the GM is sent the boxes as stored. A player is sent
 * plain rectangles without ids, cut to the ground they see or have seen, worked out here and never taken from their page: the
 * explored memory (MapExploration.explored) is what a page reports, and a forged report would show where the buildings stand.
 * A player whose own copy did not change is sent nothing, so a box drawn out of their sight is not even noticed.
 *
 * Seen is told apart by half squares: a half square counts once its middle, or a point near a corner, is in sight, so a player
 * can learn of shelter up to half a square past what they see.
 */

import type { Map as MapRow } from '@prisma/client';
import type { Server } from 'socket.io';
import { setImmediate as nextTurn } from 'timers/promises';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { inBackgroundAfter } from '../utils/backgroundWork';
import { emptyParts, memoryFrame, partRaster } from '../utils/exploredParts';
import { storedMemory } from '../utils/exploredMemory';
import { effectiveGlobalIllumination } from '../utils/lightsDecide';
import { withMapsLocked } from '../utils/mapTokens';
import { toJson } from '../utils/prisma-json';
import { NO_SHEET_IDS, TIME_OF_DAY_SELECT, filterTokensByRole, getSpiritVisibilityBatch, playerSightOnLitMap, viewerIdFor } from '../utils/spirit-layer';
import { readShelteredAreas, readWeather, shelterInside, shelterRaster, shelteredCells, weatherNamed, type Box, type Weather, type WeatherName } from '../utils/weather';
import type { FogState } from '../types/walls';
import type { AuthenticatedSocket } from '../websocket/auth';
import { emitNewestState } from '../websocket/outgoingQueue';
import { fogFits, loadFogState } from '../websocket/shared';
import { campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { withAreaWalls } from './areaZones';
import { fogCoverOf } from './fogCover';
import { canReadMap } from './permissions';
import { onTokenMoved } from './tokenMoved';

/** What `weather:state` carries. `sheltered` is the boxes with their ids for the GM, rectangles for anyone else. */
interface WeatherState { mapId: string; weather: Weather; sheltered: Box[] }

interface Viewer { userId?: string; role?: string }

/** How many points are asked of a player's sight before other work gets its turn. */
const POINTS_A_TURN = 500;

/** The sheltered ground each of these players is sent, by user id. Writes what is newly seen into their memory of the map. */
async function shelterOf(campaignId: string, map: MapRow, players: readonly Viewer[]): Promise<(viewer: Viewer) => Box[]> {
  const boxes = readShelteredAreas(map.shelteredAreas);
  const raster = shelterRaster(map);
  if (readWeather(map.weather).kind === 'none' || boxes.length === 0 || !fogFits(map)) return () => [];
  let open = shelteredCells(boxes, raster);
  if (map.fogEnabled) {
    const { revealed, fogCols } = loadFogState(map, map.fogData as FogState | null);
    open = open.filter((cell) => revealed[Math.floor(cell / raster.cols / 2) * fogCols + Math.floor((cell % raster.cols) / 2)]);
  }
  if (!map.lightingEnabled) {
    const same = shelterInside(boxes, open, raster);
    return () => same;
  }

  const userIds = [...new Set(players.flatMap((p) => p.userId ?? []))];
  const [campaign, cover, lit, spirit, rows] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: TIME_OF_DAY_SELECT }),
    fogCoverOf(campaignId, map),
    withAreaWalls(map),
    getSpiritVisibilityBatch(campaignId, userIds),
    map.explorationEnabled ? prisma.mapExploration.findMany({ where: { mapId: map.id, userId: { in: userIds } }, select: { userId: true, shelterSeen: true } }) : [],
  ]);
  const frame = memoryFrame(map);
  const globalLight = effectiveGlobalIllumination(map.globalIllumination, campaign);
  const sent = new Map<string, Box[]>();
  let asked = 0;
  for (const userId of userIds) {
    const role = players.find((p) => p.userId === userId)?.role ?? 'PLAYER';
    const known = new Set(seenCells(rows.find((r) => r.userId === userId)?.shelterSeen, frame));
    const tokens = filterTokensByRole(cover, map.tokens, role, spirit.get(userId) ?? false, userId, NO_SHEET_IDS, lit.sides);
    const sight = playerSightOnLitMap(tokens, viewerIdFor(role, userId), lit.wallSegments, lit, map.lights, globalLight);
    const fresh: number[] = [];
    for (const cell of open) {
      if (known.has(cell)) continue;
      if (++asked % POINTS_A_TURN === 0) await nextTurn();
      if (seesCell(sight.seesPoint, cell, raster)) fresh.push(cell);
    }
    if (fresh.length > 0 && map.explorationEnabled) await remember(map, userId, frame, fresh);
    const seen = new Set(fresh);
    sent.set(userId, shelterInside(boxes, open.filter((cell) => known.has(cell) || seen.has(cell)), raster));
  }
  return (viewer) => (viewer.userId && sent.get(viewer.userId)) || [];
}

const SPOTS = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]] as const;
function seesCell(seesPoint: (x: number, y: number) => boolean, cell: number, { cols, size }: ReturnType<typeof shelterRaster>): boolean {
  return SPOTS.some(([dx, dy]) => seesPoint(((cell % cols) + dx) * size, (Math.floor(cell / cols) + dy) * size));
}

/** What the server remembers a player saw, none of it for a map resized since. */
function seenCells(stored: unknown, frame: string): number[] {
  const memory = stored as { frame?: unknown; cells?: unknown } | null | undefined;
  return memory?.frame === frame && Array.isArray(memory.cells) ? (memory.cells as number[]) : [];
}

/**
 * shortcut: one number a cell, and only of ground that is sheltered when it is seen (a box drawn over ground seen before counts once
 * it is seen again); store runs of all seen ground if scenes with very large sheltered areas become common.
 */
async function remember(map: MapRow, userId: string, frame: string, fresh: readonly number[]): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // The lock every write of a player's memory of a map holds (websocket/handlers/exploration.ts).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${map.id}), hashtext(${userId}))`;
    const where = { mapId_userId: { mapId: map.id, userId } };
    const row = await tx.mapExploration.findUnique({ where, select: { shelterSeen: true } });
    const shelterSeen = toJson({ frame, cells: [...new Set([...seenCells(row?.shelterSeen, frame), ...fresh])] });
    await tx.mapExploration.upsert({
      where,
      create: { mapId: map.id, userId, explored: toJson(storedMemory(map, emptyParts(partRaster(map)))), shelterSeen },
      update: { shelterSeen },
    });
  });
}

/** Send these sockets the weather of a map, each what it may have. `always`: one that asked is answered even where nothing changed. */
async function sendWeather(campaignId: string, mapId: string, sockets: readonly { emit: unknown }[], always: boolean): Promise<void> {
  const [map, campaign] = await Promise.all([
    prisma.map.findUnique({ where: { id: mapId } }),
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
  ]);
  if (!map || map.campaignId !== campaignId) return;
  const readers = sockets.map((s) => s as unknown as AuthenticatedSocket).filter((s) => canReadMap(s.role, mapId, campaign?.currentMapId));
  const players = readers.filter((s) => s.role !== 'GM');
  const playersPart = players.length > 0 ? await shelterOf(campaignId, map, players) : null;
  for (const s of stillInCampaign(readers, campaignId)) {
    const state: WeatherState = {
      mapId,
      weather: readWeather(map.weather),
      sheltered: s.role === 'GM' ? readShelteredAreas(map.shelteredAreas) : playersPart?.(s) ?? [],
    };
    const now = JSON.stringify(state);
    // A page that never asked is sent nothing: it asks once it is ready.
    if (!always && (s.weatherSent === undefined || s.weatherSent === now)) continue;
    s.weatherSent = now;
    emitNewestState(s, 'weather:state', state, mapId);
  }
}

/** Answer a page that asks for the weather of a map. */
export async function sendWeatherTo(socket: AuthenticatedSocket, mapId: string): Promise<void> {
  // From now on it is told of changes, one that lands while this answer is worked out included.
  socket.weatherSent ??= '';
  await sendWeather(socket.campaignId!, mapId, [socket], true);
}

/** Changes this close together are sent as one. */
const SEND_AFTER_MS = 150;
const waiting = new Set<string>();

/** The weather, the sheltered areas or what a player sees of a map changed: everyone whose copy is another now is sent it, soon. */
export function weatherChanged(io: Server, campaignId: string, mapId: string): void {
  if (waiting.has(mapId)) return;
  waiting.add(mapId);
  inBackgroundAfter('weather sent', SEND_AFTER_MS, async () => {
    waiting.delete(mapId);
    try {
      await sendWeather(campaignId, mapId, await campaignSockets(io, campaignId), false);
    } catch (err) {
      logger.warn('The weather was not sent; the change stands', { err, mapId });
    }
  });
}

/** Set the weather of the scene the table is on by name; its wind, direction and density stay. False without a scene. */
export async function setSceneWeather(io: Server, campaignId: string, name: WeatherName | null): Promise<boolean> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const mapId = campaign?.currentMapId;
  if (!mapId) return false;
  await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: { weather: true } });
    await tx.map.update({ where: { id: mapId }, data: { weather: toJson(weatherNamed(map.weather, name)) } });
  });
  weatherChanged(io, campaignId, mapId);
  return true;
}

let unhook: (() => void) | null = null;
/** Let what a player is sent of the sheltered areas follow their moves, once per process. */
export function registerWeatherHooks(): void {
  unhook ??= onTokenMoved((event) => { weatherChanged(getSocketInstance(), event.campaignId, event.mapId); });
}
