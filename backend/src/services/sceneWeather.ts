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

import type { Map as MapRow, Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { setImmediate as nextTurn } from 'timers/promises';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { inBackgroundAfter } from '../utils/backgroundWork';
import { addParts, addRuns, emptyParts, hasPart, memoryFrame, partRaster, runsOf } from '../utils/exploredParts';
import { storedMemory } from '../utils/exploredMemory';
import { effectiveGlobalIllumination } from '../utils/lightsDecide';
import { inTimedTurn, withMapsLocked, type SendTurn } from '../utils/mapTokens';
import { toJson } from '../utils/prisma-json';
import { createTurnQueue } from '../utils/turnQueue';
import { NO_SHEET_IDS, TIME_OF_DAY_SELECT, filterTokensByRole, getSpiritVisibilityBatch, playerSightOnLitMap, viewerIdFor } from '../utils/spirit-layer';
import { fogSquareOf, readShelteredAreas, readWeather, shelterInside, shelterRaster, shelteredCells, weatherNamed, type Box, type ShelterRaster, type Weather, type WeatherName } from '../utils/weather';
import type { FogState } from '../types/walls';
import type { AuthenticatedSocket } from '../websocket/auth';
import { emitNewestState } from '../websocket/outgoingQueue';
import { MAP_READ_AGAIN, fogFits, loadFogState } from '../websocket/shared';
import { campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { withAreaWalls } from './areaZones';
import { fogCoverOf } from './fogCover';
import { canReadMap } from './permissions';
import { onTokenMoved } from './tokenMoved';

/** What `weather:state` carries. `sheltered` is the boxes with their ids for the GM, rectangles for anyone else. */
interface WeatherState { mapId: string; weather: Weather; sheltered: Box[] }

interface Viewer { userId?: string; role?: string }

/** Work on large maps hands other work its turn after this long. */
const TURN_MS = 8;
function breaks(): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < TURN_MS) return;
    await nextTurn();
    since = performance.now();
  };
}

/** How many cells are asked of a player's sight between two looks at the clock. */
const CELLS_A_LOOK = 32;

/** What is asked of a map first: all that is sent of its weather but what each player sees. */
const LIGHT_SELECT = { campaignId: true, updatedAt: true, weather: true, shelteredAreas: true, width: true, height: true } as const satisfies Prisma.MapSelect;
/** Whether a player is sent any sheltered ground of this map at all. */
const hasShelter = (map: Pick<MapRow, 'weather' | 'shelteredAreas' | 'width' | 'height'>): boolean =>
  readWeather(map.weather).kind !== 'none' && readShelteredAreas(map.shelteredAreas).length > 0 && fogFits(map);

/** The sheltered ground each of these players is sent, by user id. Writes what is newly seen into their memory of the map. */
async function shelterOf(campaignId: string, map: MapRow, players: readonly Viewer[]): Promise<(viewer: Viewer) => Box[]> {
  const boxes = readShelteredAreas(map.shelteredAreas);
  const raster = shelterRaster(map);
  if (!hasShelter(map)) return () => [];
  const pause = breaks();
  let underSky: ((col: number, row: number) => boolean) | undefined;
  if (map.fogEnabled) {
    const { revealed } = loadFogState(map, map.fogData as FogState | null);
    const fogSquare = fogSquareOf(map, raster);
    underSky = (col, row) => revealed[fogSquare(col, row)];
  }
  const open = shelteredCells(boxes, raster, underSky);
  await pause();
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
  const total = raster.cols * raster.rows;
  const globalLight = effectiveGlobalIllumination(map.globalIllumination, campaign);
  const sent = new Map<string, Box[]>();
  for (const userId of userIds) {
    await pause();
    const role = players.find((p) => p.userId === userId)?.role ?? 'PLAYER';
    const known = seenCells(rows.find((r) => r.userId === userId)?.shelterSeen, map);
    const tokens = filterTokensByRole(cover, map.tokens, role, spirit.get(userId) ?? false, userId, NO_SHEET_IDS, lit.sides);
    const sight = playerSightOnLitMap(tokens, viewerIdFor(role, userId), lit.wallSegments, lit, map.lights, globalLight);
    const fresh = emptyParts(raster);
    let any = false;
    for (let cell = 0, asked = 0; cell < total; cell++) {
      // What is open and not known, here; the eight cells of a byte at once where there is none.
      if ((cell & 7) === 0 && !(open[cell >> 3] & ~known[cell >> 3])) { cell += 7; continue; }
      if (!hasPart(open, cell) || hasPart(known, cell)) continue;
      if (++asked % CELLS_A_LOOK === 0) await pause();
      if (!seesCell(sight.seesPoint, cell, raster)) continue;
      fresh[cell >> 3] |= 1 << (cell & 7);
      any = true;
    }
    if (any && map.explorationEnabled) await remember(map, userId, fresh);
    addParts(fresh, known);
    sent.set(userId, shelterInside(boxes, fresh.map((seen, i) => seen & open[i]), raster));
  }
  return (viewer) => (viewer.userId && sent.get(viewer.userId)) || [];
}

/** Where in a cell it is asked whether it is seen: its middle and near each corner. */
const SPOTS = [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]] as const;
/** How far inside the cell, in map pixels: a place is looked at 2 px nearer to who looks (PlayerSight.seesPoint), which must not step out of the cell and round the wall at its edge. */
const SPOT_INSET = 2.5;
function seesCell(seesPoint: (x: number, y: number) => boolean, cell: number, { cols, size, x, y }: ShelterRaster): boolean {
  const inset = Math.max(SPOT_INSET, size * 0.1);
  const [left, top, across] = [x + (cell % cols) * size + inset, y + Math.floor(cell / cols) * size + inset, size - 2 * inset];
  return SPOTS.some(([dx, dy]) => seesPoint(left + dx * across, top + dy * across));
}

/** What lays the remembered cells over the picture: the grid's offset too, since they start on its lines. */
const shelterFrame = (map: MapRow): string => `${memoryFrame(map)} ${map.gridOffsetX} ${map.gridOffsetY}`;

/** What the server remembers a player saw, none of it for a map resized, or a grid moved, since. */
function seenCells(stored: unknown, map: MapRow): Uint8Array {
  const raster = shelterRaster(map);
  const cells = emptyParts(raster);
  const memory = stored as { frame?: unknown; runs?: unknown } | null | undefined;
  if (memory?.frame === shelterFrame(map) && Array.isArray(memory.runs)) addRuns(cells, memory.runs as number[], raster.cols * raster.rows);
  return cells;
}

/**
 * shortcut: only ground that is sheltered when it is seen (a box drawn over ground seen before counts once it is seen again); store all
 * seen ground if that confuses a table.
 */
async function remember(map: MapRow, userId: string, fresh: Uint8Array): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // The lock every write of a player's memory of a map holds (websocket/handlers/exploration.ts).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${map.id}), hashtext(${userId}))`;
    // Seen on a map that was changed since: the run that follows works it out again, and a memory reset meanwhile stays empty of it.
    const now = await tx.map.findUnique({ where: { id: map.id }, select: { updatedAt: true } });
    if (now?.updatedAt.getTime() !== map.updatedAt.getTime()) return;
    const where = { mapId_userId: { mapId: map.id, userId } };
    const row = await tx.mapExploration.findUnique({ where, select: { shelterSeen: true } });
    const seen = seenCells(row?.shelterSeen, map);
    addParts(seen, fresh);
    const shelterSeen = toJson({ frame: shelterFrame(map), runs: runsOf(seen) });
    await tx.mapExploration.upsert({
      where,
      create: { mapId: map.id, userId, explored: toJson(storedMemory(map, emptyParts(partRaster(map)))), shelterSeen },
      update: { shelterSeen },
    });
  });
}

/**
 * The sends of each map's weather, one after the other, so that an older one never follows a newer one. A line of its own beside the
 * map's (utils/mapTokens.ts mapSends): a token move must not wait while it is worked out what the players see of a large map.
 */
const weatherSends = createTurnQueue();
/** How often each map was said to have changed: a reset memory or a new hour does not show on the map's row. Kept while the map has a turn to come; exported for its test. */
export const changes = new Map<string, number>();

/** Send these sockets the weather of a map, each what it may have, in the map's turn. `always`: one that asked is answered even where nothing changed. */
async function sendWeather(turn: Pick<SendTurn, 'lost'>, campaignId: string, mapId: string, sockets: readonly { emit: unknown }[], always: boolean, again = MAP_READ_AGAIN): Promise<void> {
  const change = changes.get(mapId);
  const [light, campaign] = await Promise.all([
    prisma.map.findUnique({ where: { id: mapId }, select: LIGHT_SELECT }),
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
  ]);
  if (!light || light.campaignId !== campaignId) return;
  const readers = sockets.map((s) => s as unknown as AuthenticatedSocket).filter((s) => canReadMap(s.role, mapId, campaign?.currentMapId));
  const players = readers.filter((s) => s.role !== 'GM');
  // What the players see of the sheltered ground takes the whole map, its walls and all; most maps have no weather, and this runs after every move.
  const whole = players.length > 0 && hasShelter(light) ? await prisma.map.findUnique({ where: { id: mapId } }) : null;
  const map = whole ?? light;
  const playersPart = whole ? await shelterOf(campaignId, whole, players) : null;
  // Changed while this was made ready: read again, as sendMap does (websocket/shared.ts). After the last time the change's own send follows.
  const [latest, table] = await Promise.all([
    prisma.map.findUnique({ where: { id: mapId }, select: { updatedAt: true } }),
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
  ]);
  const same = changes.get(mapId) === change && latest?.updatedAt.getTime() === map.updatedAt.getTime() && table?.currentMapId === campaign?.currentMapId;
  // Newer ones may have gone out since.
  if (turn.lost) return;
  if (again > 0 && !same) return sendWeather(turn, campaignId, mapId, sockets, always, again - 1);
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
  await inTurn(mapId, (turn) => sendWeather(turn, socket.campaignId!, mapId, [socket], true));
}

/** One that lost its turn sent nothing: it takes one more. */
async function inTurn(mapId: string, send: (turn: Pick<SendTurn, 'lost'>) => Promise<void>, again = true): Promise<void> {
  let lost = false;
  try {
    await inTimedTurn(weatherSends.turnFor(mapId), async (turn) => { await send(turn); lost = turn.lost; }, () => {
      logger.warn('A send of the weather took too long; the next ones go on without it', { mapId });
    });
  } finally {
    if (weatherSends.waitingFor(mapId) === 0) changes.delete(mapId);
  }
  if (lost && again) await inTurn(mapId, send, false);
}

/** Changes this close together are sent as one. */
const SEND_AFTER_MS = 150;
const waiting = new Set<string>();

/** The weather, the sheltered areas or what a player sees of a map changed: everyone whose copy is another now is sent it, soon. */
export function weatherChanged(io: Server, campaignId: string, mapId: string): void {
  changes.set(mapId, (changes.get(mapId) ?? 0) + 1);
  if (waiting.has(mapId)) return;
  waiting.add(mapId);
  inBackgroundAfter('weather sent', SEND_AFTER_MS, async () => {
    try {
      await inTurn(mapId, async (turn) => {
        // Only now: a change that lands while this waits is in what it reads, one after it gets a send of its own.
        waiting.delete(mapId);
        await sendWeather(turn, campaignId, mapId, await campaignSockets(io, campaignId), false);
      });
    } catch (err) {
      logger.warn('The weather was not sent; the change stands', { err, mapId });
    }
  });
}

/**
 * Set the weather of the scene the table is on by name; its wind, direction and density stay. False without a scene. `unless` is asked
 * in the map's turn to write: where it says so, the weather stays as it is.
 */
export async function setSceneWeather(io: Server, campaignId: string, name: WeatherName | null, unless?: () => Promise<boolean>): Promise<boolean> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const mapId = campaign?.currentMapId;
  if (!mapId) return false;
  const there = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findUnique({ where: { id: mapId }, select: { weather: true } });
    if (!map) return false;
    if (await unless?.()) return true;
    return (await tx.map.updateMany({ where: { id: mapId }, data: { weather: toJson(weatherNamed(map.weather, name)) } })).count > 0;
  });
  if (!there) return false;
  weatherChanged(io, campaignId, mapId);
  return true;
}

let unhook: (() => void) | null = null;
/** Let what a player is sent of the sheltered areas follow their moves, once per process. */
export function registerWeatherHooks(): void {
  unhook ??= onTokenMoved((event) => { weatherChanged(getSocketInstance(), event.campaignId, event.mapId); });
}
