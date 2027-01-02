// Modified for Mistwarden on 2026-11-24: messages name Mistwarden.
import { isDeepStrictEqual } from 'util';
import { dmOnlyRule, type LibraryReader } from '../services/librarySources';
import { libraryReader } from '../services/libraryText';
import { Router, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import multer from 'multer';
import { AuthenticatedRequest, NOT_A_MEMBER_MESSAGE } from '../middleware/rbac';
import { campaignMember, campaignGM } from '../middleware/compose';
import { downloadOnly } from '../middleware/downloadOnly';
import { refuseNulCharacters } from '../middleware/nulCharacter';
import { oneCampaignArchiveAtATime, whileHoldingArchiveSlot } from '../middleware/campaignArchiveLimits';
import { prisma } from '../config/database';
import {
  canActOnTokenPlane, filterMapData, filterTokensByRole, getSpiritVisibility, lightChangeReachesPlayers, lightChangeSentTo,
  lightListChangeReachesPlayers, lightReachesPlayers, lightRemovalSentTo, lightsReplacedSentTo, lightsSentTo, MAP_SELECT_SENT_TO_EVERYONE,
  TIME_OF_DAY_SELECT, wallChangeReachesPlayers, wallChangeSentTo, wallListChangeReachesPlayers, wallSentTo, wallsReplacedSentTo, wallsSentTo,
} from '../utils/spirit-layer';
import { effectiveGlobalIllumination, type TimeOfDay } from '../utils/lightsDecide';
import { bestEffort, campaignSockets, emitCharacterUpdated, emitToMapReaders, emitToMapReadersAs, getSocketInstance } from '../websocket/utils';
import type { AuthenticatedSocket } from '../websocket/auth';
import { settleIncapacitated } from '../services/bindingConditions';
import { dropMootOpportunities } from '../services/reactions';
import { rescaleSizes, throughForm, withoutSizes } from '../services/effectSize';
import { withoutAway } from '../services/planes';
import { allInTrueForm, backFromCreature, creatureAtZero, formEndedAtZero, formEndedByEdit, isStatBlockCreature, rescaledForm } from '../services/creatureCombat';
import { endConcentrationOf } from '../services/concentration';
import { creatureHurt } from '../services/creatureConcentration';
import { withSaveOwed } from '../utils/creatureState';
import { droppedToZero } from '../services/featureKill';
import { intoFormSight, rescaleSenses } from '../utils/tokenSenses';
import { lightAtScale } from '../utils/rules/gearRules';
import { creatureFormBroken, withFormSight } from '../services/transform';
import { coupledCharacter, conditionsThroughSheet, heldEffectsOn, immuneConditions, immunityRefusal, tokensFollowSheetConditions } from '../utils/sheetConditions';
import { normalizeAssetUrl, extractAssetId } from '../utils/asset-urls';
import { storedFilePath } from '../utils/storedPath';
import { inBackgroundAfter } from '../utils/backgroundWork';
import { canReadAssetById, canReferenceAsset, isMapPicture, isTokenPicture, canControlToken, canHoldTokens, playersAmong, canMoveTokensNow, canReadMap, PAUSED_MOVE_REFUSAL } from '../services/permissions';
import { WallSegmentSchema, WallSegmentsArraySchema, FogOperationSchema, LightSourceSchema, LightSourcesArraySchema, LightSourceUpdateSchema, DUPLICATE_WALL_ID_MESSAGE, DUPLICATE_LIGHT_ID_MESSAGE, MAX_WALL_SEGMENTS, MAX_LIGHT_SOURCES, TOO_MANY_WALLS_MESSAGE, TOO_MANY_LIGHTS_MESSAGE } from '../validators/walls';
import { SummonCastSchema, validateTokenShapes, keptHiddenConditions, withHiddenConditions, TokenMetadataSchema, MoveTokensSchema, TOKEN_TYPES, TOKEN_DISPOSITIONS, TOKEN_DISPLAY_MODES, TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE, WHOLE_SQUARES_MESSAGE, TokenHpChangeSchema, OBJECT_ON_A_CREATURE_MESSAGE, SIEGE_ON_A_CREATURE_MESSAGE, type TokenHpChange } from '../validators/tokens';
import { undoable } from '../services/tableUndo';
import { applyTokenHpChange } from '../utils/rules/hitPoints';
import { remapCells, remapFog } from '../utils/remapFog';
import { remapMemory, sentMemory, storedMemory, type SentMemory } from '../utils/exploredMemory';
import { partRaster } from '../utils/exploredParts';
import { withMapsLocked, writeThenSend, clampTokenPosition, regridTokens, roundTokenPosition, mayPlaceFreely, isOnSnapStep, snapTokenPositions, tokensSnap, rescaleTokenAround } from '../utils/mapTokens';
import { coupledIds, moveCoupled, untangleMounts, uncouple, mountRefusal, mount, actsByNature, riderLeading } from '../utils/mounts';
import type { WallSegment, FogState, LightSource, SkippedWall, WallsAdded } from '../types/walls';
import { parseUVTT } from '../services/uvttParser';
import { buildUVTT } from '../services/uvttExporter';
import { fileTypeFromBuffer } from 'file-type';
import {
  getFilePath,
  ensureDirectory,
  getFileSizeLimit,
  getTempDirectory,
  deleteFile,
} from '../utils/fileUtils';
import { generateThumbnail } from '../utils/thumbnails';
import { MULTIPART_FIELD_LIMITS, MULTIPART_NAME_CHARSET } from '../utils/multipartLimits';
import { oneAtATime } from '../utils/oneAtATime';
import { QueueCallerLeft, QueueTimeLimitReached, QueueWaitExpired } from '../utils/serialQueue';
import { uvttImportQueue, UVTT_IMPORT_TIME_LIMIT_MS } from '../services/uvttImportQueue';
import { uploadLimiter } from './assets';
import { openPicture, NotAPictureError } from '../utils/sharpInput';
import { pictureLimitProblem } from '../utils/pictureLimits';
import { shrinkMapPicture } from '../utils/mapPicture';
import { nightPictureSizeProblem } from '../services/nightPicture';
import logger from '../utils/logger';
import { errorMessage } from '../utils/errors';
import { getState as getCombatState, setState as setCombatState, removeCombatants } from '../websocket/initiativeState';
import { tellCountPassed } from '../services/lairTurn';
import { sendInitiativeState, resendInitiative } from '../websocket/handlers/initiative';
import { currentMapChanged } from '../websocket/handlers/drawings';
import { readTokens, toJson } from '../utils/prisma-json';
import { resendSheetHp, sheetHpReaders, sheetControlChanged, tokenSheetIdsSentTo } from '../services/sheetHp';
import { drawingsFor, resendDrawings, scaleDrawings } from '../services/mapDrawings';
import { afterTokenMoved, changedPositions } from '../services/tokenMoved';
import { afterRide, placeBeside, tellMet, tooSmall, unseenTokens } from '../services/riding';
import { afterEncounterSettings } from '../services/encounters';
import { releaseAsSeen } from '../services/calendar';
import { endStealthElsewhere } from '../services/stealth';
import { paceAtScene } from '../services/travelPace';
import { closerToFear, fearOnMove, tellFear, type FearTold } from '../services/bindingSources';
import { MOVE_STOPPED, moveSight, releaseMove, reserveMove, reserveRide, tellMove, type MoveNotice, type WalkedWay, type ReservedMove } from '../services/movement';
import { aurasAfterShown, endOrphanedConditions, syncZones, withAreaWalls, zonesAfterConditions, zonesAfterWalls } from '../services/areaZones';
import { fogCoverOf, FOG_SELECT, type FoggedMap } from '../services/fogCover';
import { afterFogChange, afterFogEdited, fogChange, fogHasChanged, sendFogChange, tokensAcross, type FogChange } from '../services/fogChange';
import { areasFor, areaStored, followSentTo, followSight, resendAreas, scaleAreas, addArea, removeArea, clearAreas, AREA_MAP_NOT_FOUND, AREA_NOT_FOUND, type AreaActor } from '../services/mapAreas';
import { afterLifecycle, clearEffectConditions, endEffectsOfTokens, resendEffects, type EndedRow } from '../services/effects';
import { lightsOfEffects } from '../services/stateLights';
import { controlSavesOnDamage } from '../services/effectControl';
import { askBoons, grownToken } from '../services/companions';
import { growthOf, withoutBoons } from '../utils/companionGrowth';
import { afterSummonMarked, castSummons, isStoredSummon, planSummon, summonDisposition, writeSummonClock, type SummonPlan } from '../services/summons';
import { AreaAddEventSchema, AreaRemoveEventSchema, AreaClearEventSchema, AREA_SHARE_FULL } from '../validators/areas';
import { forgetQueuedReveals, lockMemories, resetExploration } from '../websocket/handlers/exploration';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { Prisma, type Character, type Map as MapRow } from '@prisma/client';
import { cellOnMap, isHexGrid } from '../utils/tokenCentre';
import { siegeActionsKept } from '../utils/rules/siegeWeapons';
import { arcaneLockApplied, arcaneLocksApplied, freed, openedDoors, playerMoveRefused, storedWalls, structureSettled } from '../services/doorLocks';
import { dropStaleCrossings, triggersAfterDoorOpened } from '../services/areaTriggers';
import { loadFogState, applyWsFogOperation, broadcastFogState, broadcastExplorationState, type Token, broadcastMapData, resendSightAfterChange, fogFits, FogTooLargeError } from '../websocket/shared';
import { FolderOrderSchema, FolderPlaceSchema } from '../validators/folders';
import { DIFFICULT_CELLS_MAX, DifficultCellsSchema, type DifficultCells } from '../validators/movement';
import { echoedOpId } from '../websocket/opId';
import { inFolderOrder, mapSiblings, orderedFolders, placement, type FolderPlace } from '../utils/folders';
import { MapSideSchema, pictureSizeProblem, GridSizeSchema, GridTypeSchema, GridOffsetSchema, GRID_FRAME_SELECT, FeetPerSquareSchema, DrawnBackgroundSchema, DuplicateMapSchema, GridColorSchema, GridOpacitySchema, GridLineWidthSchema, MAP_LIMITS, MAP_NAME_TOO_LONG_MESSAGE, MAP_IMAGE_NOT_A_MAP_PICTURE_MESSAGE, SPIRIT_LAYER_NOT_A_MAP_PICTURE_MESSAGE, NIGHT_PICTURE_NOT_A_MAP_PICTURE_MESSAGE, dimensionProblem, wallOutsideMap, lightOutsideMap, geometryRegion, WALL_OUTSIDE_MAP_MESSAGE, LIGHT_OUTSIDE_MAP_MESSAGE, GEOMETRY_MARGIN_SQUARES, tooManyTokensMessage, MAX_PINNED_SCENES, SceneConditionsSchema, type SceneCondition } from '../validators/maps';
import { MAX_SHELTERED_AREAS, ShelteredAreasSchema, WeatherChangeSchema, changedShelteredAreas, readShelteredAreas, readWeather, scaledShelteredAreas, type ShelteredArea, type Weather } from '../utils/weather';
import { RollWeatherSchema, rollWeather } from '../utils/randomWeather';
import { weatherChanged } from '../services/sceneWeather';
import { fromZero, keptMinutes, readSceneConditions, sceneChangeReachesPlayers } from '../utils/sceneConditions';
import { playsSheet } from '../utils/standIns';
import type { z } from 'zod';
import { isTravelMap, readTravel, sameCell } from '../utils/travelMap';
import { backFromFight, forgetScene, openPlaces, partyToken } from '../services/travelMap';

/**
 * The largest UVTT file accepted. The picture travels as base64 text, about
 * four thirds of its size, so this follows the map size limit instead of
 * being a number of its own, with room for the walls and lights around it.
 */
const UVTT_GEOMETRY_ALLOWANCE_BYTES = 8 * 1024 * 1024;
const UVTT_MAX_FILE_BYTES = Math.ceil((getFileSizeLimit('MAP') * 4) / 3) + UVTT_GEOMETRY_ALLOWANCE_BYTES;

/** What the UVTT export answers for a map whose picture is not one the image library may read. */
const UVTT_EXPORT_NOT_A_PICTURE_MESSAGE =
  "This map's picture is not a PNG, JPEG, WebP or GIF image, so it cannot be exported as a Universal VTT file. " +
  'Choose a map picture for it in Edit Map, then export it again.';

/** What a map picture inside a UVTT may be. A PDF cannot be drawn as a map. */
/** What exporting a hex map as Universal VTT answers: the format has square grids only. */
export const UVTT_HEX_REFUSAL = 'Universal VTT files have square grids only, so a hex map cannot be exported as one. Switch the map to squares in Edit Map to export it.';

const UVTT_IMAGE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp'];
const UVTT_IMAGE_EXTENSIONS = '.png, .jpg, .jpeg, .webp';

/**
 * Where an uploaded UVTT file waits to be read: a folder of its own in the
 * uploads folder's temporary area, made the first time it is needed. The
 * file is removed when its request ends, whether the import worked or not.
 */
const UVTT_TEMP_DIR = path.join(getTempDirectory(), 'uvtt');
/** A waiting file older than this was left by a backend that stopped mid-import. */
const STALE_UVTT_MS = 24 * 60 * 60 * 1000;
let staleUvttSwept = false;

/** Remove waiting files a stopped backend left behind. Best effort, once per process. */
async function sweepStaleUvttUploads(): Promise<void> {
  try {
    const now = Date.now();
    for (const name of await fs.readdir(UVTT_TEMP_DIR)) {
      const file = path.join(UVTT_TEMP_DIR, name);
      const stats = await fs.stat(file).catch(() => null);
      if (stats && now - stats.mtimeMs > STALE_UVTT_MS) await fs.rm(file, { force: true });
    }
  } catch (err) {
    logger.warn('[uvtt-import] Could not tidy the temporary folder', { err });
  }
}

/**
 * Multer configured for UVTT file uploads, written to disk. A file can be
 * over 50 MB, almost all of it the picture, and held in memory it waited
 * there for its turn; on disk it costs nothing until it is read.
 */
const uvttUpload = multer({
  ...MULTIPART_NAME_CHARSET,
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDirectory(UVTT_TEMP_DIR)
        .then(() => {
          if (!staleUvttSwept) {
            staleUvttSwept = true;
            void sweepStaleUvttUploads();
          }
          cb(null, UVTT_TEMP_DIR);
        })
        .catch((err: Error) => cb(err, UVTT_TEMP_DIR));
    },
    filename: (_req, _file, cb) => cb(null, `${randomUUID()}.uvtt`),
  }),
  limits: { fileSize: UVTT_MAX_FILE_BYTES, files: 1, ...MULTIPART_FIELD_LIMITS },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.uvtt', '.dd2vtt', '.df2vtt'].includes(ext) || file.mimetype === 'application/json') {
      cb(null, true);
    } else {
      cb(new Error('Only .uvtt, .dd2vtt, and .df2vtt files are supported'));
    }
  },
});

/** Reads the upload, and answers a body it refuses with the reason instead of a 500. */
function receiveUvtt(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  uvttUpload.single('file')(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      const limitMB = Math.round(UVTT_MAX_FILE_BYTES / (1024 * 1024));
      res.status(413).json({
        error: 'File Too Large',
        message:
          `This file is larger than the ${limitMB}MB a Universal VTT import accepts. ` +
          `The picture inside it can be at most ${Math.round(getFileSizeLimit('MAP') / (1024 * 1024))}MB.`,
      });
      return;
    }
    if (err instanceof multer.MulterError && err.code === 'LIMIT_UNEXPECTED_FILE') {
      res.status(400).json({
        error: 'Validation Error',
        message: 'Send one file, in a form field called "file".',
      });
      return;
    }
    res.status(400).json({
      error: 'Upload Error',
      message: errorMessage(err) || 'The upload could not be read.',
    });
  });
}

/** One import per user at a time, so one person cannot queue up many files. */
const oneUvttImportAtATime = oneAtATime(
  (req) => (req as AuthenticatedRequest).session?.userId,
  'Another import is still running. Wait for it to finish, then import this file.'
);

/** An import that could not start soon enough, because others were ahead of it. */
const UVTT_IMPORT_BUSY_MESSAGE =
  'Another map import is running on the server. Try again in a minute.';
/** An import stopped at its time limit, having saved nothing. */
const UVTT_IMPORT_TOO_SLOW_MESSAGE =
  `This map import took longer than ${UVTT_IMPORT_TIME_LIMIT_MS / 1000} seconds and was stopped, ` +
  'so nothing was saved. Try again in a minute.';

const router = Router({ mergeParams: true }); // Important: Merge params from parent router

/** A grid size, feet-per-square or drawn colour value usable as sent, or undefined for the default. */
function usable<T>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } }, value: unknown): T | undefined {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/**
 * Tell those who may read a map of a change to it (emitToMapReaders): the
 * whole campaign for the map on screen, the GM for a prepared one. The write
 * has already happened, so a failure to tell anyone is logged and the
 * request still succeeds.
 */
async function tellMapReaders(campaignId: string, mapId: string, event: string, data: unknown): Promise<void> {
  try {
    await emitToMapReaders(getSocketInstance(), campaignId, mapId, event, data);
  } catch (err) {
    logger.warn('Map change not broadcast', { err, event, mapId });
  }
}

export const PIN_LIMIT_MESSAGE = `At most ${MAX_PINNED_SCENES} scenes can be pinned. Unpin one first.`;
export const TEMPLATE_NOT_PINNED_MESSAGE = 'A template cannot be pinned.';
class PinLimitReached extends Error {}
/** A change of the sheltered areas that with another DM's makes too many. */
class ShelterLimitReached extends Error {}

/**
 * A scene's pin time after `pinned`, inside the edit's transaction: kept when
 * it was pinned already, so re-pinning keeps its place; a new pin counts the
 * campaign's others under a lock of the campaign's pins, so two pins at once
 * cannot both pass the limit.
 */
async function pinnedAtAfter(tx: Prisma.TransactionClient, campaignId: string, mapId: string, pinned: boolean): Promise<Date | null> {
  if (!pinned) return null;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`scene-pins:${campaignId}`}))`;
  const { pinnedAt } = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: { pinnedAt: true } });
  if (pinnedAt) return pinnedAt;
  const others = await tx.map.count({ where: { campaignId, pinnedAt: { not: null }, id: { not: mapId } } });
  if (others >= MAX_PINNED_SCENES) throw new PinLimitReached(PIN_LIMIT_MESSAGE);
  return new Date();
}

/**
 * MAP:PINNED — a scene was pinned or unpinned, sent to the campaign's GM
 * sockets alone (a pin is the GM's), so every GM page shows the same pins.
 */
async function tellGmsPinned(campaignId: string, mapId: string, pinnedAt: Date | null): Promise<void> {
  await bestEffort('map:pinned', async () => {
    for (const s of await campaignSockets(getSocketInstance(), campaignId)) {
      if ((s as unknown as AuthenticatedSocket).role === 'GM') s.emit('map:pinned', { mapId, pinnedAt });
    }
  });
}

/**
 * MAP:SCENE:UPDATED — the conditions of a scene after a save that changed them, whole, to the campaign's GM sockets alone:
 * every save replaces the list, so another GM page must not keep an older one. Players get the shown ones with the map.
 */
async function tellGmsScene(campaignId: string, mapId: string, sceneConditions: Prisma.JsonValue): Promise<void> {
  await bestEffort('map:scene:updated', async () => {
    for (const s of await campaignSockets(getSocketInstance(), campaignId)) {
      if ((s as unknown as AuthenticatedSocket).role === 'GM') s.emit('map:scene:updated', { mapId, sceneConditions });
    }
  });
}

/**
 * tellMapReaders, with what each reader is told decided from their role
 * (emitToMapReadersAs): a locked door and a light that is off are the GM's.
 */
async function tellMapReadersAs(
  campaignId: string,
  mapId: string,
  what: string,
  sendFor: (role: string | undefined) => { event: string; data: unknown } | null
): Promise<void> {
  try {
    await emitToMapReadersAs(getSocketInstance(), campaignId, mapId, what, sendFor);
  } catch (err) {
    logger.warn('Map change not broadcast', { err, event: what, mapId });
  }
}

/**
 * Send the map to the table again when it is the one on screen, after a
 * change to what players are sent. The change is saved by then, so a failure
 * here is logged, never answered as the change having failed.
 */
/** A map's walls with every end moved by `kx` across and `ky` down, to whole pixels. */
function scaledWalls(stored: unknown, kx: number, ky: number): WallSegment[] {
  const walls = (Array.isArray(stored) ? stored : []) as WallSegment[];
  return walls.map((w) => ({
    ...w,
    x1: Math.round(w.x1 * kx), y1: Math.round(w.y1 * ky),
    x2: Math.round(w.x2 * kx), y2: Math.round(w.y2 * ky),
  }));
}

/** A map's lights moved the same way; their radii are in squares and stay. */
function scaledLights(stored: unknown, kx: number, ky: number): LightSource[] {
  const lights = (Array.isArray(stored) ? stored : []) as LightSource[];
  return lights.map((l) => ({ ...l, x: Math.round(l.x * kx), y: Math.round(l.y * ky) }));
}

/** The same after a change of the feet per square: each reaches as many feet as before, as the light a token carries does. */
const lightsInFeet = (lights: LightSource[], from: number, to: number): LightSource[] =>
  (from === to ? lights : lights.map((l) => lightAtScale(l, from, to)));

async function resendIfCurrent(campaignId: string, map: Parameters<typeof broadcastMapData>[2]): Promise<void> {
  try {
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
    if (campaign?.currentMapId === map.id) await broadcastMapData(getSocketInstance(), campaignId, map);
  } catch (err) {
    logger.warn('Map not re-sent to the table; the change stands', { err, mapId: map.id });
  }
}

/**
 * resendIfCurrent for the token routes, which a player may call for a token
 * they control as often as the request limit allows. Each re-send builds the
 * map for every member, with sight on a lit map, so these routes ask for one
 * and it goes at most once per TOKEN_RESEND_MS for each map, read as it
 * stands when it goes: a burst of changes reaches the table as one map
 * carrying them all. The window is fixed from the first request, so a steady
 * stream cannot put the re-send off, or multiply it.
 */
const TOKEN_RESEND_MS = 100;
const pendingTokenResends = new Set<string>();

function resendSoonIfCurrent(campaignId: string, mapId: string): void {
  const key = `${campaignId}:${mapId}`;
  if (pendingTokenResends.has(key)) return;
  pendingTokenResends.add(key);
  inBackgroundAfter('the map re-sent after a token change', TOKEN_RESEND_MS, async () => {
    pendingTokenResends.delete(key);
    try {
      const map = await prisma.map.findUnique({ where: { id: mapId } });
      if (map && map.campaignId === campaignId) await resendIfCurrent(campaignId, map);
    } catch (err) {
      logger.warn('Map not re-sent to the table after a token change; the change stands', { err, mapId });
    }
  });
}

/**
 * Mistwarden, 2026-12-05: a token write that changed its character's sheet
 * (conditionsThroughSheet) has the sheet's other tokens follow it and tells
 * the table: an open sheet reloads, and a page refetches its map when another
 * token changed (utils/sheetConditions.ts). The writes stand if this fails.
 */
async function afterSheetConditions(campaignId: string, sheet: Character, userId: string): Promise<void> {
  await bestEffort('A sheet\'s conditions passed on from a token', async () => {
    const others = await tokensFollowSheetConditions(sheet.id);
    // The map on screen goes out again if one of them is on it.
    for (const mapId of others) resendSoonIfCurrent(campaignId, mapId);
    await emitCharacterUpdated(campaignId, sheet, { characterId: sheet.id, userId, tokensChanged: others.length > 0 });
    if (others.length > 0) await resendInitiative(campaignId);
  });
}

/** Refused a player changing, on a token they control, the conditions of a sheet that is not theirs. */
const NOT_YOUR_SHEET_CONDITIONS = 'Only the character\'s owner or the DM can change the conditions its sheet records';

// The token shape lives in websocket/shared.ts — see the note there on why this
// file no longer keeps its own copy.

const VALID_TOKEN_TYPES: readonly string[] = TOKEN_TYPES;
const VALID_TOKEN_DISPOSITIONS: readonly string[] = TOKEN_DISPOSITIONS;
const VALID_DISPLAY_MODES: readonly string[] = TOKEN_DISPLAY_MODES;

/**
 * Map CRUD Routes
 * Map Endpoints
 *
 * All routes are prefixed with /api/campaigns/:campaignId/maps
 */

/**
 * A token in the initiative order was changed or removed: send the order
 * again, as each member may see it, so the tracker follows the token. A
 * failure here must not fail the request that changed the token.
 */
async function resendInitiativeFor(campaignId: string, tokenId: string): Promise<void> {
  if (!getCombatState(campaignId).combatants.some((c) => c.tokenId === tokenId)) return;
  try {
    await sendInitiativeState(getSocketInstance(), campaignId);
  } catch (error) {
    logger.warn('Initiative order not re-sent after a token change', { err: error });
  }
}

/**
 * POST /api/campaigns/:campaignId/maps
 * Create a new map for the campaign
 * Requires: GM role
 */
router.post('/', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const { name, imageUrl, width, height, gridSize, gridType, gridOffsetX, gridOffsetY, pictureWidth, pictureHeight, gridLinesHidden, spiritLayerUrl, nightImageUrl, feetPerSquare, diagonalRule, drawnBackground, snapTokens, folder, position } = req.body;

    // Validation
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Map name is required',
      });
    }
    // The limit every path that names a map applies (validators/mapLimits.ts).
    if (name.trim().length > MAP_LIMITS.maxNameLength) {
      return res.status(400).json({ error: 'Validation Error', message: MAP_NAME_TOO_LONG_MESSAGE });
    }

    if (!imageUrl || typeof imageUrl !== 'string') {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Map imageUrl (asset ID) is required',
      });
    }

    // Width and height within the map limits (validators/maps.ts)
    const sizeProblem = dimensionProblem(MapSideSchema('Map width'), width) ?? dimensionProblem(MapSideSchema('Map height'), height);
    if (sizeProblem) {
      return res.status(400).json({ error: 'Validation Error', message: sizeProblem });
    }

    // gridSize is optional; anything unusable gets the default of 50
    const mapGridSize = usable(GridSizeSchema, gridSize) ?? 50;

    // The grid's type and where it starts are optional, square at the corner;
    // one sent that is not one of them is refused, not taken as squares.
    const gridProblem = (gridType === undefined ? null : dimensionProblem(GridTypeSchema, gridType))
      ?? (gridOffsetX === undefined ? null : dimensionProblem(GridOffsetSchema, gridOffsetX))
      ?? (gridOffsetY === undefined ? null : dimensionProblem(GridOffsetSchema, gridOffsetY))
      ?? pictureSizeProblem(pictureWidth, pictureHeight)
      ?? (gridLinesHidden === undefined || typeof gridLinesHidden === 'boolean' ? null : 'gridLinesHidden must be a boolean');
    if (gridProblem) {
      return res.status(400).json({ error: 'Validation Error', message: gridProblem });
    }
    if (snapTokens !== undefined && typeof snapTokens !== 'boolean') {
      return res.status(400).json({ error: 'Validation Error', message: 'snapTokens must be a boolean' });
    }
    // Its folder and place there, both optional (validators/folders.ts).
    const place = FolderPlaceSchema.safeParse({ folder, position });
    if (!place.success) {
      return res.status(400).json({ error: 'Validation Error', message: place.error.issues[0]?.message ?? 'Invalid folder' });
    }

    // feetPerSquare: whole number from 1 to 100, defaults to 5
    const mapFeetPerSquare = usable(FeetPerSquareSchema, feetPerSquare) ?? 5;

    // diagonalRule: must be "flat" or "alternating", defaults to "flat"
    const mapDiagonalRule = diagonalRule === 'flat' || diagonalRule === 'alternating' ? diagonalRule : 'flat';

    // drawnBackground: the colour a drawn map was made in, as #rrggbb; anything else keeps none
    const mapDrawnBackground = usable(DrawnBackgroundSchema, drawnBackground) ?? null;

    // Normalize asset URLs to full paths
    const normalizedImageUrl = normalizeAssetUrl(imageUrl, 'maps');
    const normalizedSpiritLayerUrl = spiritLayerUrl ? normalizeAssetUrl(spiritLayerUrl, 'maps') : null;
    if (nightImageUrl !== undefined && nightImageUrl !== null && typeof nightImageUrl !== 'string') {
      return res.status(400).json({ error: 'Validation Error', message: 'Night picture URL must be a string or null' });
    }
    const normalizedNightImageUrl = nightImageUrl ? normalizeAssetUrl(nightImageUrl, 'maps') : null;

    // imageUrl is required, should never be null at this point
    if (!normalizedImageUrl) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Invalid map imageUrl',
      });
    }

    // SECURITY: you may only point a map at a picture you can already see.
    //
    // Normalising a URL formats it; it does not check anything. Storing an
    // unchecked reference is what let someone read a stranger's private asset —
    // they created a campaign of their own, made a map naming the asset id, and
    // the read rule then saw a legitimate-looking reference and allowed it.
    // Refusing the reference is the half of that fix that stops it being
    // created in the first place.
    for (const url of [normalizedImageUrl, normalizedSpiritLayerUrl, normalizedNightImageUrl]) {
      if (!(await canReferenceAsset(url, req.session.userId!, undefined, campaignId))) {
        return res.status(403).json({
          error: 'Forbidden',
          message: 'You do not have access to that image',
        });
      }
    }
    // And only a map picture: the asset's type is read, since an address
    // under the maps folder can name any asset (isMapPicture).
    if (!(await isMapPicture(normalizedImageUrl))) {
      return res.status(400).json({ error: 'Validation Error', message: MAP_IMAGE_NOT_A_MAP_PICTURE_MESSAGE });
    }
    if (!(await isMapPicture(normalizedSpiritLayerUrl))) {
      return res.status(400).json({ error: 'Validation Error', message: SPIRIT_LAYER_NOT_A_MAP_PICTURE_MESSAGE });
    }
    if (normalizedNightImageUrl) {
      if (!(await isMapPicture(normalizedNightImageUrl))) {
        return res.status(400).json({ error: 'Validation Error', message: NIGHT_PICTURE_NOT_A_MAP_PICTURE_MESSAGE });
      }
      const sizeProblem = await nightPictureSizeProblem(normalizedImageUrl, normalizedNightImageUrl);
      if (sizeProblem) return res.status(400).json({ error: 'Validation Error', message: sizeProblem });
    }

    // Create the map
    const created = await prisma.map.create({
      data: {
        campaignId,
        name: name.trim(),
        imageUrl: normalizedImageUrl, // Full path: /api/assets/maps/{uuid}
        baseLayerUrl: normalizedImageUrl, // Store same value in baseLayerUrl for now
        width,
        height,
        gridSize: mapGridSize,
        gridType: gridType ?? 'square',
        gridOffsetX: gridOffsetX ?? 0,
        gridOffsetY: gridOffsetY ?? 0,
        pictureWidth: pictureWidth ?? null,
        pictureHeight: pictureHeight ?? null,
        gridLinesHidden: gridLinesHidden === true,
        feetPerSquare: mapFeetPerSquare,
        diagonalRule: mapDiagonalRule,
        // A hex map always snaps.
        snapTokens: snapTokens === false && !isHexGrid({ gridType: gridType ?? 'square' }) ? false : true,
        drawnBackground: mapDrawnBackground,
        spiritLayerUrl: normalizedSpiritLayerUrl,
        nightImageUrl: normalizedNightImageUrl,
        // A travel map begins with the party's one token, in its middle.
        tokens: isTravelMap({ feetPerSquare: mapFeetPerSquare }) ? toJson([partyToken({ width, height, gridSize: mapGridSize, gridType: gridType ?? 'square', gridOffsetX: gridOffsetX ?? 0, gridOffsetY: gridOffsetY ?? 0 })]) : [],
        annotations: [], // Initialize empty annotations array
        // New maps start with manual fog off and lights that matter; the GM
        // turns either on when a map needs it. The columns default to on so
        // maps from before the flags existed keep the behaviour they had.
        fogEnabled: false,
        globalIllumination: false,
        explorationEnabled: false,
      },
    });
    const map = await placeMap(created, place.data);

    return res.status(201).json({ map });
  } catch (error) {
    logger.error('Error creating map', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to create map.',
    });
  }
});

/**
 * GET /api/campaigns/:campaignId/maps
 * List all maps for the campaign
 * Requires: Campaign membership
 */
router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;

    // A player is sent the map the campaign is showing and nothing else; the
    // rest are the GM's until they switch to them (canReadMap).
    const role = req.campaignMembership!.role;
    const currentMapId = role === 'GM'
      ? null
      : (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }))?.currentMapId ?? '';

    const maps = await prisma.map.findMany({
      where: role === 'GM' ? { campaignId } : { campaignId, id: currentMapId ?? '' },
      select: {
        ...MAP_SELECT_SENT_TO_EVERYONE,
        // The GM's alone, for Edit Map; a player is sent it with the map,
        // when the spirit layer is theirs to see (filterMapData).
        spiritLayerUrl: role === 'GM',
        // The GM's alone, never a player's (filterMapData).
        folder: role === 'GM',
        sortIndex: role === 'GM',
        pinnedAt: role === 'GM',
      },
      orderBy: { createdAt: 'desc' },
    });
    if (role !== 'GM') return res.status(200).json({ maps });

    // The GM's in the Scenes panel's order: the scenes, then the templates,
    // each by folder and place, and the scenes' folders in order.
    const { sceneFolderOrder } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { sceneFolderOrder: true } });
    const inOrder = (list: typeof maps) => {
      const folders = orderedFolders(list.map((m) => m.folder), sceneFolderOrder);
      return { folders, maps: inFolderOrder(list, folders, (m) => m.name) };
    };
    const scenes = inOrder(maps.filter((m) => !m.isTemplate));
    return res.status(200).json({ maps: [...scenes.maps, ...inOrder(maps.filter((m) => m.isTemplate)).maps], folders: scenes.folders });
  } catch (error) {
    logger.error('Error fetching maps', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch maps.',
    });
  }
});

/**
 * PUT /api/campaigns/:campaignId/maps/folders
 * The order of the Scenes panel's folders: every folder path, siblings in
 * the order wanted. Answers the scenes' folders as GET /maps orders them.
 * Before the routes with :id, which would take "folders" for one.
 * Requires: GM role
 */
router.put('/folders', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = FolderOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid folder order' });
    }
    const { campaignId } = req.params;
    const folders = [...new Set(parsed.data.folders as string[])];
    await prisma.campaign.update({ where: { id: campaignId }, data: { sceneFolderOrder: folders }, select: { id: true } });
    const scenes = await prisma.map.findMany({ where: { campaignId, isTemplate: false }, select: { folder: true } });
    return res.status(200).json({ folders: orderedFolders(scenes.map((m) => m.folder), folders) });
  } catch (error) {
    logger.error('Error ordering scene folders', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to order the folders.' });
  }
});

/** A map just made, put where `place` says (validators/folders.ts). */
async function placeMap(map: MapRow, place: FolderPlace): Promise<MapRow> {
  return prisma.$transaction(async (tx) => {
    const at = await placement(map, place, (folder) => mapSiblings(tx, map, folder));
    return at ? tx.map.update({ where: { id: map.id }, data: at }) : map;
  });
}

/**
 * POST /api/campaigns/:campaignId/maps/import-uvtt
 * Import a Universal VTT (.uvtt / .dd2vtt) file.
 *
 * Creates a new map from the embedded image and wall data.
 * The UVTT format is exported by Dungeondraft, DunGen, Dungeon Alchemist, etc.
 * Requires: GM role
 */
router.post(
  '/import-uvtt',
  campaignGM,
  // Writes a file to disk exactly as an upload does, so it shares the ceiling.
  uploadLimiter,
  oneUvttImportAtATime,
  receiveUvtt,
  refuseNulCharacters,
  async (req: AuthenticatedRequest, res: Response) => {
    const uploaded = req.file?.path;
    // A client that gave up while its import waited is dropped from the
    // queue, and its upload removed, without being read.
    const left = new AbortController();
    res.once('close', () => left.abort());
    try {
      await uvttImportQueue((signal) => importUvttFile(req, res, signal), { signal: left.signal });
    } catch (err) {
      if (err instanceof QueueWaitExpired && !res.headersSent) {
        res.setHeader('Retry-After', '60');
        res.status(503).json({ error: 'Service Unavailable', message: UVTT_IMPORT_BUSY_MESSAGE });
      } else if (err instanceof QueueTimeLimitReached && !res.headersSent) {
        logger.warn('[uvtt-import] Stopped an import that ran past its time limit', { campaignId: req.params.campaignId });
        res.setHeader('Retry-After', '60');
        res.status(503).json({ error: 'Service Unavailable', message: UVTT_IMPORT_TOO_SLOW_MESSAGE });
      } else if (!(err instanceof QueueCallerLeft)) {
        logger.error('Error importing UVTT file:', err);
        if (!res.headersSent) res.status(500).json({ error: 'Internal Server Error', message: 'Failed to import UVTT file.' });
      }
    } finally {
      if (uploaded) {
        await fs.rm(uploaded, { force: true }).catch((err) =>
          logger.warn('[uvtt-import] Could not remove an uploaded file', { err })
        );
      }
    }
  }
);

/**
 * The import itself, run in its turn: read, check, store, answer.
 *
 * `signal` aborts when the import runs past its time limit, by which time
 * the route has answered for it. It is checked before each step that saves
 * something, and a step that finds it aborted removes what the steps before
 * it saved, so a stopped import leaves nothing behind.
 */
async function importUvttFile(req: AuthenticatedRequest, res: Response, signal: AbortSignal): Promise<unknown> {
    /** Answer, unless the route already has. */
    const answer = (status: number, body: unknown) =>
      signal.aborted || res.headersSent ? undefined : res.status(status).json(body);
    try {
      const { campaignId } = req.params;
      const userId = req.session?.userId;
      if (!userId) return answer(401, { error: 'Unauthorized' });

      if (!req.file?.path) {
        return answer(400, { error: 'Validation Error', message: 'No UVTT file uploaded' });
      }
      // Read in its turn, and removed from disk at once: from here on only
      // this copy is used, and it is let go of once parsed.
      let fileBuffer: Buffer | null = await fs.readFile(req.file.path);
      await fs.rm(req.file.path, { force: true });
      signal.throwIfAborted();

      // A field sent twice arrives as a list, which is not a name.
      const rawName: unknown = req.body.name;
      if (rawName !== undefined && typeof rawName !== 'string') {
        return answer(400, { error: 'Validation Error', message: 'Send the map name once, as text.' });
      }
      const mapName =
        rawName?.trim() ||
        path.basename(req.file.originalname, path.extname(req.file.originalname)).slice(0, MAP_LIMITS.maxNameLength);
      if (mapName.length > MAP_LIMITS.maxNameLength) {
        return answer(400, { error: 'Validation Error', message: MAP_NAME_TOO_LONG_MESSAGE });
      }
      // Optional; anything that is not a usable grid size gets the default
      const gridSizePx = usable(GridSizeSchema, Number(req.body.gridSize)) ?? 70;
      // Its folder and place there, both optional; a field sent twice is refused.
      const place = FolderPlaceSchema.safeParse({
        folder: req.body.folder,
        position: req.body.position === undefined ? undefined : Number(req.body.position),
      });
      if (!place.success) {
        return answer(400, { error: 'Validation Error', message: place.error.issues[0]?.message ?? 'Invalid folder' });
      }

      // ── Parse the UVTT file ──────────────────────────────────────────────
      const confirmed = req.body.confirm === 'true' || req.body.confirm === true;
      const includeObjectWalls =
        req.body.includeObjectWalls === 'true' || req.body.includeObjectWalls === true;

      // Only the picture and the geometry are kept once the file is parsed.
      let parsed;
      try {
        parsed = parseUVTT(fileBuffer, gridSizePx, { includeObjectWalls, maxImageBytes: getFileSizeLimit('MAP') });
      } catch (parseErr) {
        const msg = parseErr instanceof Error ? parseErr.message : 'Failed to parse UVTT file';
        return answer(400, { error: 'Parse Error', message: msg });
      } finally {
        fileBuffer = null;
      }

      // ── A map the app can hold ───────────────────────────────────────────
      // The same limits as Create Map, checked before anything is asked or
      // saved, so a file that cannot become a map leaves nothing behind.
      if (dimensionProblem(MapSideSchema('Map width'), parsed.mapWidth) || dimensionProblem(MapSideSchema('Map height'), parsed.mapHeight)) {
        const limit = `A map can be from ${MAP_LIMITS.minSide} to ${MAP_LIMITS.maxSide} squares on each side.`;
        return answer(400, {
          error: 'Validation Error',
          message: Number.isFinite(parsed.mapWidth) && Number.isFinite(parsed.mapHeight)
            ? `This file's map is ${parsed.mapWidth} by ${parsed.mapHeight} squares. ${limit}`
            : `This file does not say how many squares its map is (resolution.map_size). ${limit}`,
        });
      }
      // Geometry outside the picture is kept, once the GM agrees below, but
      // not so far out that the map editor would refuse it. Refused before
      // asking, since no answer would make it importable.
      const extent = { width: parsed.mapWidth, height: parsed.mapHeight, gridSize: gridSizePx };
      if (wallOutsideMap(parsed.wallSegments, extent) || lightOutsideMap(parsed.lightSources, extent)) {
        return answer(400, {
          error: 'Validation Error',
          message:
            `This file has walls or lights more than ${GEOMETRY_MARGIN_SQUARES} squares outside its map, ` +
            'which a map cannot hold. Export it again from the tool that made it, covering the whole map.',
        });
      }

      // ── Anything for the GM to decide before this becomes a map ──────────
      // Two things can need an answer. Some exporters crop the picture to part
      // of the map and write out the geometry for all of it, which imports as
      // bare areas with walls that cannot even block sight, since sight stops
      // at the map's edges. And a file may carry walls for its furniture, which
      // block sight like any other but are the GM's call.
      //
      // Asked before anything is written, so declining leaves nothing behind.
      const { walls, doors, lights } = parsed.outOfBounds;
      const hasOutOfBounds = walls > 0 || doors > 0 || lights > 0;
      const offersObjectWalls = !includeObjectWalls && parsed.objectWallCount > 0;
      if (!confirmed && (hasOutOfBounds || offersObjectWalls)) {
        return answer(409, {
          error: 'Confirmation Required',
          // Clients branch on the code, never the wording.
          code: 'UVTT_IMPORT_NEEDS_CONFIRMATION',
          message: 'This file needs a decision before it can be imported.',
          outOfBounds: { walls, doors, lights },
          objectWalls: parsed.objectWallCount,
        });
      }

      // ── Refuse what the map editor could never save ──────────────────────
      // Import wrote these straight to the row while every later edit checks
      // them, so an oversized file used to import and then refuse the first
      // wall edit. Say it here, where it can still be acted on.
      const wallCheck = WallSegmentsArraySchema.safeParse(parsed.wallSegments);
      if (!wallCheck.success) {
        return answer(400, {
          error: 'Validation Error',
          message:
            `This file has ${parsed.wallSegments.length} wall segments, more than a map can hold. ` +
            (includeObjectWalls && parsed.objectWallCount > 0
              ? 'Importing without its furniture walls may bring it under the limit.'
              : 'Split it into smaller maps in the tool that made it.'),
        });
      }
      const lightCheck = LightSourcesArraySchema.safeParse(parsed.lightSources);
      if (!lightCheck.success) {
        return answer(400, {
          error: 'Validation Error',
          message: `This file's lights cannot be imported: ${lightCheck.error.issues[0]?.message ?? 'they are outside the limits a map allows'}.`,
        });
      }

      // ── Check the picture before it reaches disk ─────────────────────────
      // This route writes the image itself instead of going through the upload
      // middleware, so the checks every other upload gets have to be made here
      // or not at all. Read the bytes rather than trusting the file: a UVTT is
      // JSON, and the base64 inside it can be anything.
      const imageType = await fileTypeFromBuffer(parsed.imageBuffer);
      if (!imageType || !UVTT_IMAGE_TYPES.includes(imageType.mime)) {
        return answer(400, {
          error: 'Validation Error',
          message:
            'The picture inside this file is not an image Mistwarden can use. ' +
            `Maps must be one of: ${UVTT_IMAGE_EXTENSIONS}.`,
        });
      }

      const mapSizeLimit = getFileSizeLimit('MAP');
      if (parsed.imageBuffer.length > mapSizeLimit) {
        const limitMB = Math.round(mapSizeLimit / (1024 * 1024));
        return answer(400, {
          error: 'Validation Error',
          message: `The picture inside this file is too large. Maps must be smaller than ${limitMB}MB.`,
        });
      }
      // The limits on its pixels and frames that an uploaded map has.
      const pictureProblem = await pictureLimitProblem(parsed.imageBuffer, 'MAP');
      if (pictureProblem) {
        return answer(400, {
          error: 'Validation Error',
          message: `The picture inside this file cannot be used as a map. ${pictureProblem}`,
        });
      }

      // A map larger than MAP_PICTURE_MAX_SIDE is stored shrunk (utils/mapPicture.ts).
      const imageBuffer = (await shrinkMapPicture(parsed.imageBuffer)) ?? parsed.imageBuffer;

      // ── Save the embedded image as an asset ──────────────────────────────
      signal.throwIfAborted();
      const ext = `.${imageType.ext}`;
      const filename = `${randomUUID()}${ext}`;
      const uploadPath = getFilePath('MAP', 'CAMPAIGN', campaignId);
      await ensureDirectory(uploadPath);
      const filePath = path.join(uploadPath, filename).replace(/\\/g, '/');
      // Files first, then the asset row, then the map. When a step fails, what
      // the steps before it made is removed: the files when the asset row
      // cannot be written, the row and the files when the map cannot be.
      let thumbnailPath: string | null = null;
      const removeFiles = async () => {
        for (const file of [filePath, thumbnailPath]) {
          if (!file) continue;
          await deleteFile(file).catch((err) => logger.error('[uvtt-import] Could not remove a file after a failed import', { err }));
        }
      };

      let asset;
      try {
        await fs.writeFile(filePath, imageBuffer);
        thumbnailPath = await generateThumbnail(filePath);
        signal.throwIfAborted();

        // Create asset record
        asset = await prisma.asset.create({
          data: {
            type: 'MAP',
            scope: 'CAMPAIGN',
            uploadedById: userId,
            campaignId,
            filename,
            originalName: `${mapName}${ext}`,
            mimeType: imageType.mime,
            fileSize: imageBuffer.length,
            filePath,
            thumbnailPath,
            name: mapName,
            tags: ['uvtt-import'],
          },
        });
      } catch (error) {
        await removeFiles();
        throw error;
      }

      const imageUrl = normalizeAssetUrl(asset.id, 'maps');

      // ── Create the map with walls and lights ─────────────────────────────
      let map;
      try {
        signal.throwIfAborted();
        map = await prisma.map.create({
          data: {
            campaignId,
            name: mapName,
            imageUrl: imageUrl!,
            baseLayerUrl: imageUrl!,
            width: parsed.mapWidth,
            height: parsed.mapHeight,
            gridSize: gridSizePx,
            tokens: [],
            annotations: [],
            wallSegments: toJson(parsed.wallSegments),
            lights: toJson(parsed.lightSources),
            // Only when the file brings lights of its own. Walls alone used to
            // turn this on, which handed the GM a map that was black for every
            // player until they found the setting: walls block sight, and with
            // nothing lighting the room there is nothing to see.
            lightingEnabled: parsed.lightSources.length > 0,
            fogEnabled: false,
            globalIllumination: false,
            explorationEnabled: false,
          },
        });
        map = await placeMap(map, place.data);
        signal.throwIfAborted();
      } catch (error) {
        // The rows first: a row that cannot be removed keeps its files, which
        // it still names.
        try {
          if (map) await prisma.map.delete({ where: { id: map.id } });
          await prisma.asset.delete({ where: { id: asset.id } });
          await removeFiles();
        } catch (err) {
          logger.error('[uvtt-import] Could not remove the asset of a failed import', { err, assetId: asset.id });
        }
        throw error;
      }

      logger.info(
        `[uvtt-import] Created map "${mapName}" (${parsed.mapWidth}×${parsed.mapHeight}) ` +
        `with ${parsed.wallCount} walls + ${parsed.portalCount} doors + ${parsed.lightCount} lights`
      );

      return answer(201, {
        map,
        wallCount: parsed.wallCount,
        portalCount: parsed.portalCount,
        lightCount: parsed.lightCount,
        totalSegments: parsed.wallSegments.length,
      });
    } catch (error) {
      if (signal.aborted) {
        logger.warn('[uvtt-import] An import that ran past its time limit has stopped');
        return undefined;
      }
      logger.error('Error importing UVTT file:', error);
      return answer(500, { error: 'Internal Server Error', message: 'Failed to import UVTT file.' });
    }
}

/**
 * GET /api/campaigns/:campaignId/maps/:id/export-uvtt
 * Export a map as a Universal VTT (.uvtt) file download.
 * Includes the map image, wall segments, portals, and light sources.
 * Requires: GM role
 */
router.get(
  '/:id/export-uvtt',
  campaignGM,
  downloadOnly,
  // The picture is read whole and encoded in memory, so one at a time for
  // each user, as campaign archives are.
  oneCampaignArchiveAtATime,
  async (req: AuthenticatedRequest, res: Response) => {
    // Under the slot until the work is done, even if the caller hangs up,
    // as the campaign export is: the slot is let go on close otherwise.
    await whileHoldingArchiveSlot(res, async () => {
      try {
        const { campaignId, id } = req.params;

        const map = await prisma.map.findFirst({
          where: { id, campaignId },
          select: {
            id: true,
            name: true,
            imageUrl: true,
            width: true,
            height: true,
            gridSize: true,
            gridType: true,
            wallSegments: true,
            lights: true,
          },
        });
        if (!map) {
          return res.status(404).json({ error: 'Not Found', message: 'Map not found' });
        }
        // The format knows square grids only: a hex map's file would come
        // back with its tokens' cells meaning something else.
        if (isHexGrid(map)) {
          return res.status(422).json({ error: 'Unprocessable Entity', message: UVTT_HEX_REFUSAL });
        }
        if (!map.imageUrl) {
          return res.status(422).json({ error: 'Unprocessable Entity', message: 'Map has no image' });
        }

        // Resolve asset file path. The file goes into the download, so the
        // caller must be able to read it, and the address is read the way the
        // reference check reads it: a map could otherwise name another user's
        // private file and hand it over here.
        const assetId = extractAssetId(map.imageUrl);
        const asset = assetId
          ? await prisma.asset.findUnique({ where: { id: assetId }, select: { filePath: true } })
          : null;
        if (!asset || !assetId || !(await canReadAssetById(assetId, req.session.userId!, req.session.platformRole === 'ADMIN'))) {
          return res.status(422).json({ error: 'Unprocessable Entity', message: 'Map image asset not found' });
        }

        const imagePath = storedFilePath(asset.filePath);
        let imageBuffer: Buffer;
        try {
          imageBuffer = await fs.readFile(imagePath);
        } catch {
          return res.status(422).json({ error: 'Unprocessable Entity', message: 'Map image file not found on disk' });
        }

        // Get image dimensions for pixels_per_grid calculation. A map stored
        // before its picture had to be a map picture can name any file, so the
        // bytes are identified first, and only a picture is read. Only the
        // header is read, so the image library's pixel limit (16,383 squared)
        // is off: a map picture may be 16,384 pixels on each side.
        let imageWidthPx: number | undefined;
        try {
          imageWidthPx = (await (await openPicture(imageBuffer, { limitInputPixels: false })).metadata()).width;
        } catch (error) {
          if (!(error instanceof NotAPictureError)) throw error;
          return res.status(422).json({ error: 'Unprocessable Entity', message: UVTT_EXPORT_NOT_A_PICTURE_MESSAGE });
        }

        const wallSegments = (Array.isArray(map.wallSegments) ? map.wallSegments : []) as unknown as WallSegment[];
        const lights = (Array.isArray(map.lights) ? map.lights : []) as unknown as LightSource[];

        const uvttBuffer = buildUVTT({
          mapWidth: map.width,
          mapHeight: map.height,
          gridSizePx: map.gridSize,
          wallSegments,
          lights,
          imageBuffer,
          imageWidthPx,
        });

        // Sanitize filename for Content-Disposition
        const safeName = map.name.replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'map';
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}.uvtt"`);
        res.setHeader('Content-Length', uvttBuffer.length);
        return res.send(uvttBuffer);
      } catch (error) {
        logger.error('Error exporting UVTT file:', error);
        return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to export UVTT file.' });
      }
    });
  }
);

/** A map with the time of day that decides its Global light. */
export const mapWithTimeOfDay = (id: string) => prisma.map.findUnique({ where: { id }, include: { campaign: { select: TIME_OF_DAY_SELECT } } });

/** A map as one member is sent it: what GET /:id answers, and the GM's player view. */
export async function mapAsSent(campaignId: string, map: NonNullable<Awaited<ReturnType<typeof mapWithTimeOfDay>>>, userId: string, role: string) {
  // Get spirit layer visibility for this user
  const spiritVisible = await getSpiritVisibility(campaignId, userId);

  // Filter map data based on role, spirit visibility and dynamic lighting.
  //
  // `userId` is what enables the lighting filter, and this call used to omit
  // it — so on a lit map the two WebSocket paths filtered tokens by what the
  // player could see while this one, the fetch the client makes on opening a
  // map, handed over every token on it.
  // A player's sight also stops at a wall area (services/areaZones.ts withAreaWalls).
  // A token's sheet named only where it is theirs to know of (services/sheetHp.ts sheetIdsSentTo).
  const reader = { userId, role };
  const sheetIds = (await tokenSheetIdsSentTo(campaignId, [reader], readTokens(map.tokens)))(reader);
  const responseMap = filterMapData(await fogCoverOf(campaignId, map), role === 'GM' ? map : await withAreaWalls(map), role, spiritVisible, userId, effectiveGlobalIllumination(map.globalIllumination, map.campaign), sheetIds);
  return { map: responseMap, spiritVisible };
}

/**
 * GET /api/campaigns/:campaignId/maps/:id
 * Get a specific map with full data including tokens
 * Requires: Campaign membership
 *
 * Spirit Layer tokens filtered server-side
 * - GM always sees all tokens on both layers
 * - Players see spirit tokens only when spiritLayerEnabled is true
 * - Hidden tokens (visible: false) only visible to GM
 * - Spirit layer URL hidden from non-privileged users
 */
router.get('/:id', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const userId = req.session.userId!;

    const map = await mapWithTimeOfDay(id);

    if (!map) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    // Verify map belongs to this campaign
    if (map.campaignId !== campaignId) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    // Check user's role in campaign
    const membership = await prisma.campaignMembership.findUnique({
      where: {
        userId_campaignId: {
          userId,
          campaignId,
        },
      },
      select: { role: true },
    });

    if (!membership) {
      return res.status(403).json({
        error: 'Forbidden',
        message: NOT_A_MEMBER_MESSAGE,
      });
    }

    // A player may fetch only the map the campaign is showing; a prepared map
    // is the GM's until they switch to it, and answers as if it were not here.
    if (membership.role !== 'GM') {
      const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
      if (!canReadMap(membership.role, map.id, campaign?.currentMapId)) {
        return res.status(404).json({ error: 'Not Found', message: 'Map not found' });
      }
    }

    return res.status(200).json(await mapAsSent(campaignId, map, userId, membership.role));
  } catch (error) {
    logger.error('Error fetching map', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch map.',
    });
  }
});

/**
 * The columns whose change by PUT /maps/:id sends every member the map on
 * screen again: what the canvas draws from the row itself (the picture, the
 * size, the grid and its scale, the name and the spirit layer), and Lighting
 * and Global Illumination, which decide which tokens each player is sent. The
 * flags alone would leave a player holding a token the server would no longer
 * send, or missing one it now would.
 */
export const MAP_FIELDS_THAT_RESEND_THE_MAP = [
  'name', 'imageUrl', 'baseLayerUrl', 'width', 'height', 'gridSize', 'gridType', 'gridOffsetX', 'gridOffsetY', 'pictureWidth', 'pictureHeight', 'feetPerSquare', 'diagonalRule', 'spiritLayerUrl', 'nightImageUrl',
  'lightingEnabled', 'globalIllumination', 'snapTokens',
] as const satisfies readonly (keyof MapRow)[];

/** The columns everyone is sent whose change does not send the map again, each with the reason. */
export const MAP_FIELDS_THAT_DO_NOT_RESEND_THE_MAP = {
  id: 'never changes',
  campaignId: 'never changes',
  createdAt: 'never changes',
  drawnBackground: 'set when a drawn map is made, and never changed',
  updatedAt: 'changes with every edit, and tells a member nothing the edit does not',
  fogEnabled: 'sends the map again by itself, before its flag goes out',
  explorationEnabled: 'reaches every reader in map:settings:updated, and decides no token',
  gridColor: 'reaches every reader in map:settings:updated, and only changes how the grid is drawn',
  gridOpacity: 'reaches every reader in map:settings:updated, and only changes how the grid is drawn',
  gridLineWidth: 'reaches every reader in map:settings:updated, and only changes how the grid is drawn',
  gridLinesHidden: 'reaches every reader in map:settings:updated, and only changes whether the grid is drawn',
  isTemplate: 'set when the map is made, and never changed',
  difficultCells: 'reaches every reader in map:difficult:updated, and decides no token',
  weather: 'reaches every reader in weather:state, and decides no token',
} as const satisfies Partial<Record<keyof MapRow, string>>;

/**
 * What map:settings:updated carries: every per-map flag and the grid's look,
 * as stored, so a client never holds a stale one of them.
 */
function mapSettingsSent(map: MapRow) {
  return {
    mapId: map.id,
    lightingEnabled: map.lightingEnabled,
    fogEnabled: map.fogEnabled,
    globalIllumination: map.globalIllumination,
    explorationEnabled: map.explorationEnabled,
    gridColor: map.gridColor,
    gridOpacity: map.gridOpacity,
    gridLineWidth: map.gridLineWidth,
    gridLinesHidden: map.gridLinesHidden,
  };
}

/**
 * What PUT /maps/:id reads of the map under its lock: the size walls and
 * lights scale from, those two lists, whether fog was on, and each column
 * whose change sends the map again. Only these, so a rename does not hold
 * the lock while it reads the fog grid and every token.
 */
const MAP_EDIT_LOCKED_READ = {
  ...(Object.fromEntries(MAP_FIELDS_THAT_RESEND_THE_MAP.map((key) => [key, true])) as Record<(typeof MAP_FIELDS_THAT_RESEND_THE_MAP)[number], true>),
  ...GRID_FRAME_SELECT, wallSegments: true, lights: true, fogEnabled: true, fogData: true, tokens: true, sceneConditions: true, difficultCells: true, weather: true, shelteredAreas: true,
} as const satisfies Prisma.MapSelect;

/**
 * PUT /api/campaigns/:campaignId/maps/:id
 * Update a map
 * Requires: GM role
 */
router.put('/:id', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const { name, width, height, gridSize, gridType, gridOffsetX, gridOffsetY, pictureWidth, pictureHeight, imageUrl, spiritLayerUrl, nightImageUrl, feetPerSquare, diagonalRule, lightingEnabled, fogEnabled, globalIllumination, explorationEnabled, snapTokens, gridColor, gridOpacity, gridLineWidth, gridLinesHidden, folder, position, pinned, difficultCells, sceneConditions, weather, shelteredAreas, shelteredAreasFrom } = req.body;

    // Fetch the map to verify it exists and belongs to campaign
    const existingMap = await prisma.map.findUnique({
      where: { id },
    });

    if (!existingMap) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    if (existingMap.campaignId !== campaignId) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    // Build update data object.
    //
    // Typed rather than `any` because it is assembled field by field from
    // request body values: with `any`, a typo in one of these names compiled
    // and silently dropped that field from the update instead of saving it.
    const updateData: Prisma.MapUpdateInput = {};

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length === 0) {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Map name must be a non-empty string',
        });
      }
      // A name stored longer before the limit existed is taken back as it
      // is, as the size fields below are: Edit Map sends every field.
      if (name.trim().length > MAP_LIMITS.maxNameLength && name.trim() !== existingMap.name) {
        return res.status(400).json({ error: 'Validation Error', message: MAP_NAME_TOO_LONG_MESSAGE });
      }
      updateData.name = name.trim();
    }

    // Width, height, grid size and feet per square within the map limits
    // (validators/maps.ts). A value equal to the stored one is taken as it
    // is: Edit Map sends every field, and a map stored larger than the
    // limits, before they existed, must still save an edit that leaves its
    // size alone.
    const sizeFields = [
      ['width', width, MapSideSchema('Map width'), existingMap.width],
      ['height', height, MapSideSchema('Map height'), existingMap.height],
      ['gridSize', gridSize, GridSizeSchema, existingMap.gridSize],
      ['feetPerSquare', feetPerSquare, FeetPerSquareSchema, existingMap.feetPerSquare],
    ] as const;
    for (const [field, value, schema, stored] of sizeFields) {
      if (value === undefined) continue;
      const problem = value === stored ? null : dimensionProblem(schema, value);
      if (problem) {
        return res.status(400).json({ error: 'Validation Error', message: problem });
      }
      updateData[field] = value as number;
    }

    if (gridType !== undefined) {
      const problem = dimensionProblem(GridTypeSchema, gridType);
      if (problem) return res.status(400).json({ error: 'Validation Error', message: problem });
      updateData.gridType = gridType;
    }
    for (const [field, value] of [['gridOffsetX', gridOffsetX], ['gridOffsetY', gridOffsetY]] as const) {
      if (value === undefined) continue;
      const problem = dimensionProblem(GridOffsetSchema, value);
      if (problem) return res.status(400).json({ error: 'Validation Error', message: problem });
      updateData[field] = value as number;
    }

    // The picture's own size in the frame, both sides or both null (stretched).
    const pictureProblem = pictureSizeProblem(pictureWidth, pictureHeight);
    if (pictureProblem) return res.status(400).json({ error: 'Validation Error', message: pictureProblem });
    if (pictureWidth !== undefined) {
      updateData.pictureWidth = pictureWidth;
      updateData.pictureHeight = pictureHeight;
    }
    if (gridLinesHidden !== undefined) {
      if (typeof gridLinesHidden !== 'boolean') {
        return res.status(400).json({ error: 'Validation Error', message: 'gridLinesHidden must be a boolean' });
      }
      updateData.gridLinesHidden = gridLinesHidden;
    }

    if (diagonalRule !== undefined) {
      if (diagonalRule !== 'flat' && diagonalRule !== 'alternating') {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'diagonalRule must be "flat" or "alternating"',
        });
      }
      updateData.diagonalRule = diagonalRule;
    }

    if (imageUrl !== undefined) {
      if (typeof imageUrl !== 'string') {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Image URL must be a string',
        });
      }
      // Normalize to full path
      const normalizedImageUrl = normalizeAssetUrl(imageUrl, 'maps');
      if (!normalizedImageUrl) {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Invalid map imageUrl',
        });
      }
      // A picture the GM may read, as on create (canReferenceAsset)
      if (!(await canReferenceAsset(normalizedImageUrl, req.session.userId!, existingMap.imageUrl, campaignId))) {
        return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to that image' });
      }
      if (!(await isMapPicture(normalizedImageUrl, existingMap.imageUrl))) {
        return res.status(400).json({ error: 'Validation Error', message: MAP_IMAGE_NOT_A_MAP_PICTURE_MESSAGE });
      }
      updateData.imageUrl = normalizedImageUrl;
      updateData.baseLayerUrl = normalizedImageUrl; // Keep both in sync
      // A size laid for the old picture is not the new one's: stretched again unless sent.
      if (normalizedImageUrl !== existingMap.imageUrl && pictureWidth === undefined) {
        updateData.pictureWidth = null;
        updateData.pictureHeight = null;
      }
    }

    if (spiritLayerUrl !== undefined) {
      // Allow null to clear spirit layer
      if (spiritLayerUrl !== null && typeof spiritLayerUrl !== 'string') {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Spirit layer URL must be a string or null',
        });
      }
      // Normalize to full path (or null)
      const normalizedSpiritLayerUrl = spiritLayerUrl ? normalizeAssetUrl(spiritLayerUrl, 'maps') : null;
      if (!(await canReferenceAsset(normalizedSpiritLayerUrl, req.session.userId!, existingMap.spiritLayerUrl, campaignId))) {
        return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to that image' });
      }
      if (!(await isMapPicture(normalizedSpiritLayerUrl, existingMap.spiritLayerUrl))) {
        return res.status(400).json({ error: 'Validation Error', message: SPIRIT_LAYER_NOT_A_MAP_PICTURE_MESSAGE });
      }
      updateData.spiritLayerUrl = normalizedSpiritLayerUrl;
    }

    if (nightImageUrl !== undefined) {
      // Null takes the night picture off
      if (nightImageUrl !== null && typeof nightImageUrl !== 'string') {
        return res.status(400).json({ error: 'Validation Error', message: 'Night picture URL must be a string or null' });
      }
      const normalizedNightImageUrl = nightImageUrl ? normalizeAssetUrl(nightImageUrl, 'maps') : null;
      if (!(await canReferenceAsset(normalizedNightImageUrl, req.session.userId!, existingMap.nightImageUrl, campaignId))) {
        return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to that image' });
      }
      if (!(await isMapPicture(normalizedNightImageUrl, existingMap.nightImageUrl))) {
        return res.status(400).json({ error: 'Validation Error', message: NIGHT_PICTURE_NOT_A_MAP_PICTURE_MESSAGE });
      }
      updateData.nightImageUrl = normalizedNightImageUrl;
    }

    // The night picture is drawn in the map picture's place, so the pair must
    // be the same size: checked when either of them changes.
    const dayAfter = (updateData.imageUrl as string | undefined) ?? existingMap.imageUrl;
    const nightAfter = updateData.nightImageUrl !== undefined ? (updateData.nightImageUrl as string | null) : existingMap.nightImageUrl;
    if (nightAfter && (dayAfter !== existingMap.imageUrl || nightAfter !== existingMap.nightImageUrl)) {
      const sizeProblem = await nightPictureSizeProblem(dayAfter, nightAfter);
      if (sizeProblem) return res.status(400).json({ error: 'Validation Error', message: sizeProblem });
    }

    if (lightingEnabled !== undefined) {
      if (typeof lightingEnabled !== 'boolean') {
        return res.status(400).json({ error: 'Validation Error', message: 'lightingEnabled must be a boolean' });
      }
      updateData.lightingEnabled = lightingEnabled;
    }

    if (fogEnabled !== undefined) {
      if (typeof fogEnabled !== 'boolean') {
        return res.status(400).json({ error: 'Validation Error', message: 'fogEnabled must be a boolean' });
      }
      updateData.fogEnabled = fogEnabled;
    }

    if (globalIllumination !== undefined) {
      if (typeof globalIllumination !== 'boolean') {
        return res.status(400).json({ error: 'Validation Error', message: 'globalIllumination must be a boolean' });
      }
      updateData.globalIllumination = globalIllumination;
    }

    if (explorationEnabled !== undefined) {
      if (typeof explorationEnabled !== 'boolean') {
        return res.status(400).json({ error: 'Validation Error', message: 'explorationEnabled must be a boolean' });
      }
      updateData.explorationEnabled = explorationEnabled;
    }

    // Mistwarden, 2026-12-14 (C-p08): the squares of difficult terrain, the whole list as painted; each square once, on the map.
    if (difficultCells !== undefined) {
      const cells = DifficultCellsSchema.safeParse(difficultCells);
      if (!cells.success) return res.status(400).json({ error: 'Validation Error', message: `difficultCells: ${cells.error.issues[0]?.message ?? 'invalid'}` });
      const sized = (key: 'width' | 'height' | 'gridSize' | 'gridOffsetX' | 'gridOffsetY'): number => (typeof updateData[key] === 'number' ? updateData[key] as number : existingMap[key]);
      const grid = {
        width: sized('width'), height: sized('height'), gridSize: sized('gridSize'), gridOffsetX: sized('gridOffsetX'), gridOffsetY: sized('gridOffsetY'),
        gridType: typeof updateData.gridType === 'string' ? updateData.gridType : existingMap.gridType,
      };
      if (!cells.data.every((c) => cellOnMap(c, grid))) return res.status(400).json({ error: 'Validation Error', message: 'difficultCells: every square must be on the map' });
      updateData.difficultCells = toJson([...new Map(cells.data.map((c) => [`${c.x},${c.y}`, c])).values()]);
    }

    // Mistwarden, 2026-12-26: the scene's conditions, the whole list. The minutes it counts are taken from the stored one, under the lock.
    let sceneSent: SceneCondition[] | undefined;
    if (sceneConditions !== undefined) {
      const scene = SceneConditionsSchema.safeParse(sceneConditions);
      if (!scene.success) return res.status(400).json({ error: 'Validation Error', message: `sceneConditions: ${scene.error.issues[0]?.message ?? 'invalid'}` });
      sceneSent = scene.data;
    }

    // Mistwarden, 2027-01-01: the fields of the scene's weather that change (the others are taken from the stored one, under the lock), and the boxes none of it falls inside, the whole list.
    let skySent: Partial<Weather> | undefined;
    if (weather !== undefined) {
      const sky = WeatherChangeSchema.nullable().safeParse(weather);
      if (!sky.success) return res.status(400).json({ error: 'Validation Error', message: `weather: ${sky.error.issues[0]?.message ?? 'invalid'}` });
      if (sky.data === null) updateData.weather = Prisma.DbNull;
      else skySent = sky.data;
    }
    let shelterSent: ShelteredArea[] | undefined;
    if (shelteredAreas !== undefined) {
      const sheltered = ShelteredAreasSchema.safeParse(shelteredAreas);
      if (!sheltered.success) return res.status(400).json({ error: 'Validation Error', message: `shelteredAreas: ${sheltered.error.issues[0]?.message ?? 'invalid'}` });
      shelterSent = sheltered.data;
      updateData.shelteredAreas = toJson(sheltered.data);
    }
    // The list the sender changed: with it only their change is made, so that of another DM meanwhile stays.
    let shelterFrom: ShelteredArea[] | undefined;
    if (shelteredAreasFrom !== undefined) {
      const from = ShelteredAreasSchema.safeParse(shelteredAreasFrom);
      if (!from.success || !shelterSent) return res.status(400).json({ error: 'Validation Error', message: `shelteredAreasFrom: ${from.success ? 'comes with shelteredAreas' : from.error.issues[0]?.message ?? 'invalid'}` });
      shelterFrom = from.data;
    }

    if (snapTokens !== undefined) {
      if (typeof snapTokens !== 'boolean') {
        return res.status(400).json({ error: 'Validation Error', message: 'snapTokens must be a boolean' });
      }
      updateData.snapTokens = snapTokens;
    }

    // The grid's look, the GM's choice for everyone at the table.
    const lookProblem = (gridColor === undefined ? null : dimensionProblem(GridColorSchema, gridColor))
      ?? (gridOpacity === undefined ? null : dimensionProblem(GridOpacitySchema, gridOpacity))
      ?? (gridLineWidth === undefined ? null : dimensionProblem(GridLineWidthSchema, gridLineWidth));
    if (lookProblem) return res.status(400).json({ error: 'Validation Error', message: lookProblem });

    // Its folder and place there (validators/folders.ts): the GM's alone,
    // so moving the table's scene tells nobody.
    const place = FolderPlaceSchema.safeParse({ folder, position });
    if (!place.success) {
      return res.status(400).json({ error: 'Validation Error', message: place.error.issues[0]?.message ?? 'Invalid folder' });
    }
    // Pinned to the top of the GM's Scenes panel: a scene's, never a template's.
    if (pinned !== undefined && typeof pinned !== 'boolean') {
      return res.status(400).json({ error: 'Validation Error', message: 'pinned must be a boolean' });
    }
    if (pinned === true && existingMap.isTemplate) {
      return res.status(409).json({ error: 'Conflict', message: TEMPLATE_NOT_PINNED_MESSAGE });
    }
    if (gridColor !== undefined) updateData.gridColor = gridColor;
    if (gridOpacity !== undefined) updateData.gridOpacity = gridOpacity;
    if (gridLineWidth !== undefined) updateData.gridLineWidth = gridLineWidth;

    // Fog and explored areas are one stored cell per grid square, so a map
    // too large for them (only one stored before the size limits can be)
    // may not turn either on. One already on stays on, and its fog requests
    // answer with the same reason.
    const turningOn = (updateData.fogEnabled === true && !existingMap.fogEnabled)
      || (updateData.explorationEnabled === true && !existingMap.explorationEnabled);
    const resulting = {
      width: typeof updateData.width === 'number' ? updateData.width : existingMap.width,
      height: typeof updateData.height === 'number' ? updateData.height : existingMap.height,
    };
    if (turningOn && !fogFits(resulting)) {
      return res.status(400).json({
        error: 'Validation Error',
        message: new FogTooLargeError(resulting.width, resulting.height).message,
      });
    }

    // Walls, doors, lights and drawings are stored in map pixels, and the
    // picture is drawn across width × gridSize by height × gridSize, so when
    // either side of that changes they scale with it, each axis by its own
    // change, and stay on the art. The scale is taken from the map as it is under the
    // lock, the walls and lights with it. Two edits at once used to scale
    // from the size each read before the lock, so both doubled the walls,
    // and a form sending back the old grid size left them doubled. `before`
    // is that row, for what this edit changed; existingMap stays the check
    // of what was sent.
    // What the lock moved of the fog and of each player's explored ground, to tell the table once it is saved.
    const fogMoved: { fog: boolean; explored: Array<{ userId: string; memory: SentMemory }> } = { fog: false, explored: [] };
    // The sheets whose form keeps a size for its end, rescaled with the map (services/effectSize.ts).
    let inForms: Character[] = [];
    const { updatedMap, before, moved, relit } = await withMapsLocked([id], async (tx) => {
      inForms = [];
      fogMoved.fog = false;
      fogMoved.explored = [];
      const current = await tx.map.findUniqueOrThrow({ where: { id }, select: MAP_EDIT_LOCKED_READ });
      Object.assign(updateData, await placement(existingMap, place.data, (to) => mapSiblings(tx, existingMap, to)));
      if (skySent) updateData.weather = toJson({ ...readWeather(current.weather), ...skySent });
      if (shelterFrom && shelterSent) {
        const areas = changedShelteredAreas(readShelteredAreas(current.shelteredAreas), shelterFrom, shelterSent);
        if (areas.length > MAX_SHELTERED_AREAS) throw new ShelterLimitReached(`shelteredAreas: at most ${MAX_SHELTERED_AREAS} on one map, those added meanwhile with them`);
        updateData.shelteredAreas = toJson(areas);
      }
      if (sceneSent) updateData.sceneConditions = toJson(keptMinutes(current.sceneConditions, sceneSent));
      if (pinned !== undefined) updateData.pinnedAt = await pinnedAtAfter(tx, campaignId, id, pinned);
      const size = (field: 'width' | 'height' | 'gridSize') =>
        typeof updateData[field] === 'number' ? (updateData[field] as number) : current[field];
      // The picture's size in map pixels: its own where the map has one, else
      // the whole frame. Walls, lights, drawings, tokens and fog stay on the
      // picture, so they move by what the picture's size changes by. A grid
      // size alone rescales the picture a map holds at its own size with it,
      // as it rescales the frame.
      if (updateData.pictureWidth === undefined && current.pictureWidth !== null && current.pictureHeight !== null && updateData.gridSize !== undefined) {
        const k = size('gridSize') / current.gridSize;
        updateData.pictureWidth = current.pictureWidth * k;
        updateData.pictureHeight = current.pictureHeight * k;
      }
      const pictureAfter = (own: 'pictureWidth' | 'pictureHeight', frame: number) =>
        (updateData[own] === undefined ? current[own] : (updateData[own] as number | null)) ?? frame;
      const kx = pictureAfter('pictureWidth', size('width') * size('gridSize')) / (current.pictureWidth ?? current.width * current.gridSize);
      const ky = pictureAfter('pictureHeight', size('height') * size('gridSize')) / (current.pictureHeight ?? current.height * current.gridSize);
      const pictureChanged = (updateData.pictureWidth !== undefined && updateData.pictureWidth !== current.pictureWidth)
        || (updateData.pictureHeight !== undefined && updateData.pictureHeight !== current.pictureHeight);
      // A position names a cell of the grid, so an edit of the grid's type,
      // size or offset moves every token to the cell nearest where it stood
      // on the picture (regridTokens), here under the lock. A change of the
      // frame alone keeps positions, and on a hex map brings each to the
      // nearest hex on the map. Positions stay whole cells where tokens snap,
      // and keep hundredths where they do not. A hex grid always snaps, so a
      // change to one stores snapping on; turning snapping on puts every
      // token on its nearest whole square, a rider on its mount's.
      const grid = {
        width: size('width'), height: size('height'), gridSize: size('gridSize'),
        gridType: typeof updateData.gridType === 'string' ? updateData.gridType : current.gridType,
        gridOffsetX: typeof updateData.gridOffsetX === 'number' ? updateData.gridOffsetX : current.gridOffsetX,
        gridOffsetY: typeof updateData.gridOffsetY === 'number' ? updateData.gridOffsetY : current.gridOffsetY,
      };
      if (isHexGrid(grid)) updateData.snapTokens = true;
      const snap = tokensSnap({ gridType: grid.gridType, snapTokens: typeof updateData.snapTokens === 'boolean' ? updateData.snapTokens : current.snapTokens });
      const changed = (keys: readonly (keyof typeof grid)[]) => keys.some((k) => grid[k] !== current[k]);
      const gridChanged = changed(['gridSize', 'gridType', 'gridOffsetX', 'gridOffsetY']) || pictureChanged;
      const snapTurnedOn = snap && !tokensSnap(current);
      // A token's footprint is fixed in feet, so a change of the feet per
      // square rescales every token's size to the same footprint (utils/tokenSize.ts).
      const feetNow = typeof updateData.feetPerSquare === 'number' ? updateData.feetPerSquare : current.feetPerSquare;
      const feetChanged = feetNow !== current.feetPerSquare;
      const ends = isTravelMap(current) && !isTravelMap({ feetPerSquare: feetNow });
      const before = feetChanged || changed(['gridSize', 'gridType', 'gridOffsetX', 'gridOffsetY']) || pictureChanged
        ? readTravel((await tx.map.findUniqueOrThrow({ where: { id }, select: { travel: true } })).travel) : null;
      if (gridChanged || snapTurnedOn || feetChanged || (isHexGrid(grid) && changed(['width', 'height']))) {
        const { tokens: stored } = await tx.map.findUniqueOrThrow({ where: { id }, select: { tokens: true } });
        let tokens = gridChanged
          ? regridTokens(readTokens(stored), current, grid, snap, { kx, ky })
          : readTokens(stored).map((t) => ({ ...t, position: clampTokenPosition(t.position, t.size, grid) }));
        // On a travel map a token is a marker: its size stays as it was in feet, and counts from there once the map has feet again.
        const feetWere = isTravelMap(current) ? before?.battleFeet ?? feetNow : current.feetPerSquare;
        // Its senses and its light are the map's own feet, as on every map: a scene it goes to reads them so.
        if (feetChanged && (isTravelMap(current) || isTravelMap({ feetPerSquare: feetNow }))) {
          const feetNext = isTravelMap({ feetPerSquare: feetNow }) ? feetNow : feetWere;
          tokens = tokens.map((t) => rescaleSenses(t, current.feetPerSquare, feetNext));
        }
        if (feetChanged && !isTravelMap({ feetPerSquare: feetNow }) && feetWere !== feetNow) {
          inForms = await rescaleSizes(tx, campaignId, tokens, feetWere, feetNow);
          tokens = tokens.map((t) => rescaledForm(rescaleTokenAround(t, feetWere, feetNow, grid), feetWere, feetNow));
        }
        // The party is one token only where the map is miles wide.
        if (ends) tokens = tokens.filter((t) => !t.party);
        if ((snapTurnedOn || feetChanged) && snap && !isHexGrid(grid)) tokens = snapTokenPositions(tokens, grid);
        updateData.tokens = toJson(tokens);
        // The trail stays on the picture as the tokens do. The way ahead is drawn anew: its cells may no longer lie side by side.
        const travel = gridChanged ? before : null;
        if (travel) {
          const moved = (cells: readonly { x: number; y: number }[]) => regridTokens(cells.map((position, i) => ({ id: String(i), position, size: { width: 1, height: 1 } })), current, grid, true, { kx, ky }).map((m) => m.position);
          const nights = travel.nights && moved(travel.nights).map(({ x, y }, i) => ({ ...travel.nights![i], x, y }));
          updateData.travel = toJson({ ...travel, route: undefined, trail: moved(travel.trail).filter((p, i, all) => !sameCell(p, all[i - 1])), ...(nights && { nights }) });
        }
      }
      // A map made a travel map needs the party's one token.
      if (typeof updateData.feetPerSquare === 'number' && isTravelMap({ feetPerSquare: feetNow })) {
        const tokens = readTokens((updateData.tokens as Prisma.JsonValue | undefined) ?? (await tx.map.findUniqueOrThrow({ where: { id }, select: { tokens: true } })).tokens);
        if (!tokens.some((t) => t.party) && tokens.length < MAP_LIMITS.maxTokens) updateData.tokens = toJson([...tokens, partyToken(grid)]);
        if (!isTravelMap(current)) updateData.travel = toJson({ ...(before ?? { trail: [] }), battleFeet: current.feetPerSquare });
      }
      // The journey ends with the miles.
      if (ends) updateData.travel = Prisma.DbNull;
      // Fog is one flag per square, each player's explored ground one per
      // part of a square: where a change moves them over the picture, each
      // new one takes the flag of the old one under it (utils/remapFog.ts,
      // remapMemory).
      if (gridChanged || kx !== 1 || ky !== 1 || changed(['width', 'height'])) {
        const { fogData } = await tx.map.findUniqueOrThrow({ where: { id }, select: { fogData: true } });
        if (fogFits(grid)) {
          const remapped = fogData === null ? null : remapFog(fogData, current, grid, kx, ky);
          if (remapped) updateData.fogData = toJson(remapped);
          fogMoved.fog = true;
          // Painted difficult terrain stays on the picture as fog does, unless this edit sends its own list.
          const painted = Array.isArray(current.difficultCells) ? (current.difficultCells as DifficultCells) : [];
          if (difficultCells === undefined && painted.length) {
            updateData.difficultCells = toJson(remapCells(painted, current, grid, kx, ky).slice(0, DIFFICULT_CELLS_MAX));
          }
          await lockMemories(tx, campaignId, id);
          const explored = await tx.mapExploration.findMany({ where: { mapId: id }, select: { id: true, userId: true, explored: true } });
          for (const row of explored) {
            const next = remapMemory(row.explored, current, grid, kx, ky);
            await tx.mapExploration.update({ where: { id: row.id }, data: { explored: toJson(storedMemory(grid, next)) } });
            fogMoved.explored.push({ userId: row.userId, memory: sentMemory(partRaster(grid), next, true) });
          }
        }
      }
      const lights = lightsInFeet(kx === 1 && ky === 1 ? (Array.isArray(current.lights) ? current.lights as unknown as LightSource[] : []) : scaledLights(current.lights, kx, ky), current.feetPerSquare, feetNow);
      if (kx === 1 && ky === 1) {
        const relit = feetChanged && lights.length > 0 ? lights : null;
        if (relit) updateData.lights = toJson(relit);
        return { updatedMap: await tx.map.update({ where: { id }, data: updateData }), before: current, moved: null, relit };
      }
      const walls = scaledWalls(current.wallSegments, kx, ky);
      if (shelteredAreas === undefined) updateData.shelteredAreas = toJson(scaledShelteredAreas(readShelteredAreas(current.shelteredAreas), kx, ky));
      const updated = await tx.map.update({ where: { id }, data: { ...updateData, wallSegments: toJson(walls), lights: toJson(lights) } });
      // The drawings in one statement, kept to the region the map's new
      // size lets them reach (validators/maps.ts).
      const drawingsScaled = await scaleDrawings(tx, id, kx, ky, geometryRegion(updated));
      const areasScaled = await scaleAreas(tx, id, kx, ky, geometryRegion(updated));
      return {
        updatedMap: updated,
        before: current,
        moved: { wallsBefore: current.wallSegments, walls, drawingsScaled, areasScaled },
        relit: lights,
      };
    });

    for (const sheet of inForms) await emitCharacterUpdated(campaignId, sheet, { characterId: sheet.id });

    // Open pages hold the walls and lights they loaded, and would go on
    // drawing them where they were, and send them back with their next bulk
    // edit. They are told as a bulk replace is, with no operation id, so the
    // GM's own page takes them too.
    if (moved) {
      await tellMapReadersAs(campaignId, id, 'walls:replaced', (role) => wallsReplacedSentTo(role, id, moved.wallsBefore, moved.walls));
      if (moved.drawingsScaled > 0) await resendDrawings(campaignId, id);
      if (moved.areasScaled > 0) await resendAreas(campaignId, id);
    }

    if (relit) await tellMapReadersAs(campaignId, id, 'lights:replaced', (role) => lightsReplacedSentTo(role, id, before.lights, relit));

    if (updateData.difficultCells !== undefined) {
      await tellMapReaders(campaignId, id, 'map:difficult:updated', { mapId: id, difficultCells: updatedMap.difficultCells, ...(difficultCells !== undefined && echoedOpId(req.body)) });
    }

    if (existingMap.pinnedAt?.getTime() !== updatedMap.pinnedAt?.getTime()) {
      await tellGmsPinned(campaignId, id, updatedMap.pinnedAt);
    }
    if (updateData.sceneConditions !== undefined && JSON.stringify(before.sceneConditions) !== JSON.stringify(updatedMap.sceneConditions)) {
      await tellGmsScene(campaignId, id, updatedMap.sceneConditions);
    }

    // Any per-map flag or grid look change reaches every connected client at
    // once, as one event carrying all of them, so a client never holds a stale one.
    fogHasChanged(id);
    // The fog switched on or off decides which tokens a player is sent: the map goes first, with its flag, so no page has the one without the other.
    if (updatedMap.fogEnabled !== before.fogEnabled) await resendIfCurrent(campaignId, updatedMap);
    const settingsSent = ['lightingEnabled', 'fogEnabled', 'globalIllumination', 'explorationEnabled', 'gridColor', 'gridOpacity', 'gridLineWidth', 'gridLinesHidden'] as const;
    if (settingsSent.some((key) => updateData[key] !== undefined)) {
      try {
        await tellMapReaders(campaignId, id, 'map:settings:updated', mapSettingsSent(updatedMap));
      } catch { /* non-fatal */ }
    }

    // Fog switched on: push the fog state at once. A client asks for it when
    // its flag flips, but the flip it sees first is its own optimistic one,
    // sent before this row was written, and the server had nothing to answer.
    if (updatedMap.fogEnabled && !before.fogEnabled) {
      try {
        await broadcastFogState(getSocketInstance(), campaignId, id, loadFogState(updatedMap, updatedMap.fogData as FogState | null));
      } catch { /* non-fatal */ }
    }

    // Every client gets the map again as they can now see it when the edit
    // changes what it draws or which tokens a player is sent, or the scene's
    // conditions players know of: one hidden from them that changed alone sends nothing.
    if (MAP_FIELDS_THAT_RESEND_THE_MAP.some((key) => updatedMap[key] !== before[key]) || sceneChangeReachesPlayers(before.sceneConditions, updatedMap.sceneConditions)) {
      // Only for the map the table is on. A map being edited in the library is
      // nobody's canvas, and map.changed would put every client onto it.
      await resendIfCurrent(campaignId, updatedMap);
    }
    await bestEffort('what follows an edit of the fog', async () => afterFogEdited(getSocketInstance(), campaignId, id, before, updatedMap));

    // Fog and explored ground that followed the picture: a page holds the grid of squares it was sent, which no longer fits.
    if (fogMoved.fog && updatedMap.fogEnabled) {
      try {
        await broadcastFogState(getSocketInstance(), campaignId, id, loadFogState(updatedMap, updatedMap.fogData as FogState | null));
      } catch { /* non-fatal */ }
    }
    if (fogMoved.fog) forgetQueuedReveals(id);
    for (const { userId, memory } of fogMoved.explored) {
      try {
        await broadcastExplorationState(getSocketInstance(), campaignId, id, userId, memory);
      } catch { /* non-fatal */ }
    }

    // What is sent of the sheltered areas goes by the weather, the boxes, the fog, the light and the map's frame.
    await bestEffort('the weather after an edit', async () => weatherChanged(getSocketInstance(), campaignId, id));

    return res.status(200).json({ map: updatedMap });
  } catch (error) {
    if (error instanceof PinLimitReached || error instanceof ShelterLimitReached) return res.status(409).json({ error: 'Conflict', message: error.message });
    logger.error('Error updating map', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to update map.',
    });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/maps/:id
 * Delete a map
 * Requires: GM role
 * Cannot delete if it's the current map
 */
router.delete('/:id', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;

    // Fetch the map to verify it exists and belongs to campaign
    const map = await prisma.map.findUnique({
      where: { id },
    });

    if (!map) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    if (map.campaignId !== campaignId) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    // The current map is never deleted. Checked and deleted under the
    // campaign's row lock, which making a map current also takes: a switch to
    // this map landing between the check and the delete was undone by it,
    // leaving the campaign with no current map.
    const deleted = await prisma.$transaction(async (tx) => {
      const [campaign] = await tx.$queryRaw<Array<{ currentMapId: string | null }>>`
        SELECT "currentMapId" FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
      if (campaign?.currentMapId === id) return false;
      await tx.map.delete({ where: { id } });
      return true;
    });
    if (!deleted) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Cannot delete the current map. Set a different map as current first.',
      });
    }

    // No place of a travel map opens it any more, and no journey offers it.
    await forgetScene(campaignId, id);

    // The effects on its tokens go with them.
    const ended: EndedRow[] = [];
    await afterLifecycle(campaignId, 'map deleted', await endEffectsOfTokens(campaignId, readTokens(map.tokens), undefined, ended));
    await clearEffectConditions(ended);
    await bestEffort('map deleted: concentration', async () => {
      for (const t of readTokens(map.tokens)) if (t.creatureState?.concentration) await endConcentrationOf(campaignId, { tokenId: t.id }, ({ token }) => !token);
    });
    // Its areas went with it: what a creature held only while inside one, or while it lasted, ends.
    await bestEffort('map deleted: area conditions', () => endOrphanedConditions(getSocketInstance(), campaignId));

    // Combatants that stood on it leave the order with it.
    const { lairRound } = getCombatState(campaignId);
    await dropMootOpportunities(campaignId);
    if (removeCombatants(campaignId, (c) => c.mapId === id)) {
      await resendInitiative(campaignId, { evenWhenEmpty: true });
      await bestEffort('count 20 passed', () => tellCountPassed(getSocketInstance(), campaignId, lairRound));
    }
    // A turn this removal began leaves the last one's crossing cards behind (services/areaTriggers.ts).
    await bestEffort('map deleted: crossing cards', () => dropStaleCrossings(getSocketInstance(), campaignId));

    // A page of the GM's may be preparing it. It was never the table's map,
    // so this reaches the GM's sockets alone.
    await tellMapReaders(campaignId, id, 'map.deleted', { mapId: id });

    return res.status(200).json({
      message: 'Map deleted successfully',
    });
  } catch (error) {
    logger.error('Error deleting map', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to delete map.',
    });
  }
});

/**
 * "<name> (copy)", or "(copy 2)" and on when that is taken in the campaign,
 * the source's name shortened so the whole fits the name limit.
 */
function copyName(source: string, taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.trim().toLocaleLowerCase()));
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' (copy)' : ` (copy ${n})`;
    const name = `${source.slice(0, MAP_LIMITS.maxNameLength - suffix.length).trimEnd()}${suffix}`;
    if (!used.has(name.toLocaleLowerCase())) return name;
  }
}

/** `source` itself when no name in `taken` is it, else copyName's. */
function nameOrCopyName(source: string, taken: readonly string[]): string {
  const key = source.trim().toLocaleLowerCase();
  return taken.some((n) => n.trim().toLocaleLowerCase() === key) ? copyName(source, taken) : source;
}

/**
 * A map's tokens with new ids, each else as it was: hit points, stat block,
 * conditions, visibility, controller, carried light and the rest. A rider
 * names its mount's new id; one whose mount is not on the map rides nothing.
 * The initiative a token carries stays with the fight on the source map,
 * and what a stat block creature spent stays behind too: a copy's are fresh,
 * and in their true form at its size (services/creatureCombat.ts), which no
 * effect has changed: effects stay with the source (services/effectSize.ts). XP awarded
 * for the source's creature was not awarded for the copy.
 * A summoned creature's copy is a plain token: the spell holds the one on the
 * source map, and its end must not reach into the copy (services/summons.ts).
 * Who an obscured token is revealed to is kept only by a plain copy: a scene
 * template is set up to be used again, and a reveal is a moment of play.
 */
function copiedTokens(tokens: readonly Token[], keepReveals: boolean, map: Parameters<typeof allInTrueForm>[1]): Token[] {
  const newIds = new Map(tokens.map((t) => [t.id, randomUUID()]));
  return allInTrueForm([...tokens], map).map(({ creatureState: _spent, summon: _spell, xpPaid: _paid, ...t }) => ({
    // What its summoner's features gave it stays behind with the spell; a companion bound to its character keeps it.
    ...((t.statBlock?.growth as { owner?: string } | undefined)?.owner || (growthOf(t.statBlock) && t.controlledBy && !_spell) ? t : withoutBoons(t)),
    id: newIds.get(t.id)!,
    ...(t.mountedOn ? { mountedOn: newIds.get(t.mountedOn) ?? null } : {}),
    ...(t.initiative !== undefined ? { initiative: null } : {}),
    ...(!keepReveals && t.revealedTo !== undefined ? { revealedTo: [] } : {}),
  }));
}

/**
 * How a copy is made: plain (`/duplicate`, a template only of a template), as a scene
 * template, or as a scene from one. A template's or a scene's default name
 * is the source's, with " (copy)" only when another template, or another
 * scene, already has it.
 */
type CopyKind = 'duplicate' | 'saveAsTemplate' | 'fromTemplate';

/** Not a template: create-scene-from-template copies only a template. */
export const NOT_A_TEMPLATE_MESSAGE = 'This map is not a scene template; copy it with /duplicate or save it as a template first';

/** The answer to making a template the current map, on every path that would. */
export const TEMPLATE_NOT_CURRENT_MESSAGE = 'A scene template cannot be the current map; create a scene from it first';

/** The copy the three routes below make, under the source's lock. A journey stays with its map: the copy of a travel map begins none, and a scene's copy leads back to none. */
export async function copyMapLocked(tx: Prisma.TransactionClient, campaignId: string, id: string, kind: CopyKind, options: z.infer<typeof DuplicateMapSchema>): Promise<LockedEdit<MapRow>> {
  const source = await tx.map.findUnique({ where: { id } });
  if (!source || source.campaignId !== campaignId) return MAP_GONE;
  if (kind === 'fromTemplate' && !source.isTemplate) return { status: 409, error: 'Conflict', message: NOT_A_TEMPLATE_MESSAGE };
  // A plain copy is what its source is: a template's copy is a template.
  const isTemplate = kind === 'saveAsTemplate' || (kind === 'duplicate' && source.isTemplate);
  const battleFeet = readTravel(source.travel)?.battleFeet;
  const tokens = options.tokens ? await withFormSight(tx, campaignId, copiedTokens(await withoutSizes(tx, campaignId, withoutAway(readTokens(source.tokens))), kind === 'duplicate', source), source.feetPerSquare) : [];
  const walls = Array.isArray(source.wallSegments) ? source.wallSegments : [];
  const lights = Array.isArray(source.lights) ? source.lights : [];
  // A map stored over a cap before it existed is not copied past it.
  if (tokens.length > MAP_LIMITS.maxTokens) return { status: 400, error: 'Limit Exceeded', message: tooManyTokensMessage(tokens.length) };
  if (walls.length > MAX_WALL_SEGMENTS) return { status: 400, error: 'Limit Exceeded', message: TOO_MANY_WALLS_MESSAGE };
  if (lights.length > MAX_LIGHT_SOURCES) return { status: 400, error: 'Limit Exceeded', message: TOO_MANY_LIGHTS_MESSAGE };

  const name = options.name ?? (kind === 'duplicate'
    ? copyName(source.name, (await tx.map.findMany({ where: { campaignId }, select: { name: true } })).map((m) => m.name))
    : nameOrCopyName(source.name, (await tx.map.findMany({ where: { campaignId, isTemplate }, select: { name: true } })).map((m) => m.name)));
  const map = await tx.map.create({
    data: {
      campaignId,
      name,
      // The same pictures, by reference: the GM could already use them.
      imageUrl: source.imageUrl,
      baseLayerUrl: source.baseLayerUrl,
      spiritLayerUrl: source.spiritLayerUrl,
      nightImageUrl: source.nightImageUrl,
      width: source.width,
      height: source.height,
      gridSize: source.gridSize,
      gridType: source.gridType,
      gridOffsetX: source.gridOffsetX,
      gridOffsetY: source.gridOffsetY,
      pictureWidth: source.pictureWidth,
      pictureHeight: source.pictureHeight,
      gridLinesHidden: source.gridLinesHidden,
      feetPerSquare: source.feetPerSquare,
      diagonalRule: source.diagonalRule,
      snapTokens: source.snapTokens,
      drawnBackground: source.drawnBackground,
      gridColor: source.gridColor,
      gridOpacity: source.gridOpacity,
      gridLineWidth: source.gridLineWidth,
      tokens: toJson(tokens),
      // Read by nothing (filterMapData sends it to nobody).
      annotations: [],
      // Wall and light ids are the map's own, so they are kept.
      wallSegments: toJson(walls),
      lights: toJson(lights),
      // Without the fog, the copy starts with fog not yet laid, which is all hidden once fog is on.
      fogData: options.fog && source.fogData !== null ? toJson(source.fogData) : Prisma.JsonNull,
      lightingEnabled: source.lightingEnabled,
      fogEnabled: source.fogEnabled,
      globalIllumination: source.globalIllumination,
      explorationEnabled: source.explorationEnabled,
      difficultCells: toJson(source.difficultCells),
      sceneConditions: toJson(fromZero(readSceneConditions(source.sceneConditions))),
      ...(source.weather !== null && { weather: toJson(source.weather) }),
      shelteredAreas: toJson(source.shelteredAreas),
      // No journey, but the feet its tokens' sizes and lights are counted in, for when it has feet again.
      ...(battleFeet && { travel: toJson({ trail: [], battleFeet }) }),
      isTemplate,
      // The source's folder, unless the request names one.
      folder: source.folder,
    },
  });
  const at = await placement(map, { folder: options.folder, position: options.position }, (to) => mapSiblings(tx, map, to));
  const placed = at ? await tx.map.update({ where: { id: map.id }, data: at }) : map;

  // Drawings and areas keep their author, audience and time, which their order goes by.
  if (options.drawings) {
    const drawings = await tx.mapDrawing.findMany({ where: { mapId: id } });
    await tx.mapDrawing.createMany({
      data: drawings.map(({ id: _id, mapId: _mapId, points, ...rest }) => ({ ...rest, mapId: map.id, points: toJson(points) })),
    });
  }
  // Not the lights of effects, which stay with the creatures they are on.
  const effectLights = await lightsOfEffects(tx, source.campaignId);
  const areas = (await tx.mapArea.findMany({ where: { mapId: id } })).filter((area) => !effectLights.has(area.id));
  // The copy's tokens have ids of their own, in the same order: an area follows the copy of its token, or nobody.
  const sourceTokens = readTokens(source.tokens);
  const copyOf = new Map(tokens.map((t, i) => [sourceTokens[i]?.id, t.id]));
  await tx.mapArea.createMany({ data: areas.map(({ id: _id, mapId: _mapId, ...rest }) => ({
    ...areaStored(rest), mapId: map.id,
    // A creature's concentration stays with the creature it was copied from (copiedTokens); its end must not reach into the copy.
    concentrationOf: rest.concentrationOf && copyOf.has(rest.concentrationOf) ? null : rest.concentrationOf,
    followTokenId: (rest.followTokenId && copyOf.get(rest.followTokenId)) || null })) });
  return { done: placed };
}

/**
 * POST /api/campaigns/:campaignId/maps/:id/duplicate
 * Copy a map within its campaign: picture, grid and its look, settings,
 * walls and doors, lights and spell areas, and unless sent as false its
 * tokens (with new ids), fog and drawings. Never what players explored on
 * it, nor the initiative order. The copy is not made current and nobody is
 * told of it, as with a map just created. A template's copy is a template.
 * Requires: GM role
 *
 * POST /api/campaigns/:campaignId/maps/:id/save-as-template
 * The same copy, kept as a scene template (Map.isTemplate): never made
 * current, so never sent to a player.
 *
 * POST /api/campaigns/:campaignId/maps/:id/create-from-template
 * The same copy of a template (409 for a map that is not one), as an
 * ordinary scene.
 */
const copyMapRoute = (kind: CopyKind) => async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const parsed = DuplicateMapSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    }
    // Read and copied under the source's lock, so a token, drawing or area
    // added meanwhile is either in the copy whole or not at all.
    const copied = await withMapsLocked([id], (tx) => copyMapLocked(tx, campaignId, id, kind, parsed.data));
    if (!('done' in copied)) return sendRefusal(res, copied);
    return res.status(201).json({ map: copied.done });
  } catch (error) {
    logger.error('Error duplicating map', { err: error, kind });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to duplicate map.' });
  }
};

router.post('/:id/duplicate', campaignGM, gmActionLimiter, copyMapRoute('duplicate'));
router.post('/:id/save-as-template', campaignGM, gmActionLimiter, copyMapRoute('saveAsTemplate'));
router.post('/:id/create-from-template', campaignGM, gmActionLimiter, copyMapRoute('fromTemplate'));

/**
 * PUT /api/campaigns/:campaignId/maps/:id/set-current
 * Set a map as the current map for the campaign
 * Requires: GM role
 */
router.put('/:id/set-current', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;

    // Verify the map exists and belongs to this campaign
    const map = await prisma.map.findUnique({
      where: { id },
    });

    if (!map) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    if (map.campaignId !== campaignId) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    // The map the table leaves: its controlled tokens of NPC sheets stop opening the sheet (services/sheetHp.ts).
    const leftMapId = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }))?.currentMapId ?? null;

    // Under the campaign's row lock, which a delete also takes, and only
    // while the map is still there: one deleted meanwhile answers 404, as an
    // unknown map does, where the foreign key's refusal was a 500.
    const updatedCampaign = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
      const locked = await tx.map.findUnique({ where: { id }, select: { isTemplate: true } });
      if (!locked) return null;
      if (locked.isTemplate) return 'template' as const;
      // Back on the travel map from the scene of what stopped the party there: it is fought (services/travelMap.ts).
      if (leftMapId && leftMapId !== id) await backFromFight(tx, campaignId, id, leftMapId);
      return tx.campaign.update({
        where: { id: campaignId },
        data: { currentMapId: id },
        include: {
          currentMap: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
            },
          },
        },
      });
    });
    if (!updatedCampaign) {
      return res.status(404).json({ error: 'Not Found', message: 'Map not found' });
    }
    if (updatedCampaign === 'template') {
      return res.status(409).json({ error: 'Conflict', message: TEMPLATE_NOT_CURRENT_MESSAGE });
    }
    // Strokes under way on the map the table has left are decided again.
    currentMapChanged(campaignId);
    await afterEncounterSettings(campaignId);
    await endStealthElsewhere(campaignId);
    if (leftMapId !== id) await paceAtScene(campaignId);

    // Every page goes onto the new map, each member's as they may see it,
    // whoever asked: the GM's page, another tab or a script.
    try {
      await broadcastMapData(getSocketInstance(), campaignId, map);
    } catch (err) {
      logger.warn('Map not sent to the table; it is current all the same', { err, mapId: id });
    }
    // Which plane each player is on is decided by the current map, and with
    // it which combatants they are sent.
    await resendInitiative(campaignId);

    // A player reads an NPC sheet whole while a token of it they control is on the map shown: the controllers on the map
    // left and on this one refetch the campaign's sheets (services/sheetHp.ts).
    if (leftMapId !== id) {
      const left = leftMapId ? await prisma.map.findUnique({ where: { id: leftMapId }, select: { tokens: true } }) : null;
      const played = [...readTokens(map.tokens), ...(left ? readTokens(left.tokens) : [])].filter((t) => t.characterId && t.controlledBy);
      for (const t of played) {
        await bestEffort('sheet readers after a map switch', () => sheetControlChanged(getSocketInstance(), campaignId, t.characterId!, t.controlledBy));
      }
    }

    return res.status(200).json({
      message: 'Current map updated successfully',
      campaign: updatedCampaign,
    });
  } catch (error) {
    logger.error('Error setting current map', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to set current map.',
    });
  }
});

// ============================================
// TOKEN MANIPULATION ENDPOINTS
// ============================================

// Every route here that changes a map's tokens sends the map again to the
// table, as each member may see it, when it is the map the campaign is
// showing (resendSoonIfCurrent, a moment later), and the initiative order as
// before: the same `map.changed` the GM's `map.change` sends. The web app used to follow each
// call with that emit itself, so a change from a script, a second tab or a
// player's edit to their own token reached nobody.

/** A refusal of a write, as sendRefusal answers it. */
type Refusal = { status: number; error: string; message: string };
const refusal = (status: number, error: string, message: string): Refusal => ({ status, error, message });

/** A map's party is one token (Token.party). */
export const SECOND_PARTY_MESSAGE = 'This map has the party\'s token already';
export const NOT_A_SCENE_MESSAGE = 'Token sceneId must name a scene of this campaign';
/** Whether a place may open this: none, or a scene of the campaign that is no template. */
const isPlacesScene = async (campaignId: string, sceneId: string | null | undefined): Promise<boolean> =>
  !sceneId || (await prisma.map.count({ where: { id: sceneId, campaignId, isTemplate: false } })) > 0;

/**
 * A new token as a request's body has it, checked and with its defaults: every check that needs no lock. For the route that adds
 * one and the one that places a spell's creatures.
 */
export async function tokenToAdd(campaignId: string, reader: LibraryReader, tokenData: Record<string, any>) { // eslint-disable-line @typescript-eslint/no-explicit-any
  // Validate required token fields
  if (!tokenData.name || typeof tokenData.name !== 'string') {
    return refusal(400, 'Validation Error', 'Token name is required');
  }

  // Every other field is checked against the token schemas, shared with the
  // update route and the token templates, and stored as parsed, never as it
  // arrived. imageUrl is optional: a token without one gets a placeholder.
  const shapes = validateTokenShapes(tokenData);
  if (!shapes.ok) {
    return refusal(400, 'Validation Error', shapes.message);
  }

  const requested = shapes.value.position;
  if (!requested) {
    return refusal(400, 'Validation Error', 'Token position {x, y} is required');
  }

  // Whether it is on the map, and where its footprint ends up, are judged
  // under the map's lock, below.
  const size = shapes.value.size ?? { width: 1, height: 1 };

  // Validate layer
  const layer = tokenData.layer || 'token';
  if (layer !== 'token' && layer !== 'spirit') {
    return refusal(400, 'Validation Error', 'Token layer must be "token" or "spirit"');
  }

  // Validate type and disposition
  const tokenType = tokenData.type || 'npc';
  if (!VALID_TOKEN_TYPES.includes(tokenType)) {
    return refusal(400, 'Validation Error', 'Invalid token type');
  }
  if (shapes.value.object && tokenType !== 'object') {
    return refusal(400, 'Validation Error', OBJECT_ON_A_CREATURE_MESSAGE);
  }
  if (shapes.value.siege && tokenType !== 'object') {
    return refusal(400, 'Validation Error', SIEGE_ON_A_CREATURE_MESSAGE);
  }
  const disposition = tokenData.disposition !== undefined ? tokenData.disposition : null;
  if (disposition !== null && !VALID_TOKEN_DISPOSITIONS.includes(disposition)) {
    return refusal(400, 'Validation Error', 'Invalid token disposition');
  }

  // Validate display mode
  const displayMode = tokenData.displayMode || 'pog';
  if (!VALID_DISPLAY_MODES.includes(displayMode)) {
    return refusal(400, 'Validation Error', 'Invalid display mode');
  }

  // Normalize token imageUrl to full path (optional for placeholder tokens)
  const normalizedTokenImageUrl = shapes.value.imageUrl
    ? normalizeAssetUrl(shapes.value.imageUrl, 'tokens')
    : null;
  // Art the GM may read: a token's art counts as the campaign using it.
  if (!(await canReferenceAsset(normalizedTokenImageUrl, reader.userId, undefined, campaignId))) {
    return refusal(403, 'Forbidden', 'You do not have access to that image');
  }
  // And only a token picture, whatever folder the address gives (isTokenPicture).
  if (!(await isTokenPicture(normalizedTokenImageUrl))) {
    return refusal(400, 'Validation Error', TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE);
  }

  // Control can only be given to a player of this campaign: the GM needs no
  // naming, and a spectator controls nothing. A token bound to a character
  // is controlled by that character's owner, while they are a player,
  // unless the request names someone else. The controller is who the map is
  // drawn for and who may move the token, on the server and in the client
  // alike, so a client that omits it no longer creates a token its own
  // player cannot use. The character has to be this campaign's: the
  // initiative roll reads the bound sheet, and character ids are visible to
  // every member of any shared campaign.
  const characterId = shapes.value.characterId ?? null;
  // Absent means "the character's owner, while a player"; an explicit null
  // means nobody. The two used to read the same, so a character's token the
  // GM had taken control of came back to its owner whenever it was copied.
  const controllerGiven = shapes.value.controlledBy !== undefined;
  let controlledBy: string | null = shapes.value.controlledBy ?? null;
  if (controlledBy && !(await canHoldTokens(campaignId, controlledBy))) {
    return refusal(400, 'Validation Error', 'Token controlledBy must name a player of this campaign');
  }
  if (characterId) {
    const character = await prisma.character.findUnique({
      where: { id: characterId },
      select: { userId: true, campaignId: true },
    });
    if (!character || character.campaignId !== campaignId) {
      return refusal(400, 'Validation Error', 'Token characterId must name a character of this campaign');
    }
    if (!controllerGiven && (await canHoldTokens(campaignId, character.userId))) {
      controlledBy = character.userId;
    }
  }

  if (!(await isPlacesScene(campaignId, shapes.value.sceneId))) return refusal(400, 'Validation Error', NOT_A_SCENE_MESSAGE);

  const newHidden = keptHiddenConditions(shapes.value.hiddenConditions, shapes.value.conditions ?? [], characterId);
  // The linked creature's description is read from it, not copied, so the library's corrections reach the token. One
  // that differs was typed on the token (Duplicate posts it again) and stays.
  // shortcut: the text is gone with its creature or source, and is not in a campaign archive; copy it onto the
  // tokens when one is deleted or exported if that is missed.
  let statBlock = (shapes.value.statBlock ?? null) as Record<string, unknown> | null;
  if (statBlock?.description !== undefined && shapes.value.creatureTemplateId) {
    const creature = await prisma.creatureTemplate.findFirst({
      where: { AND: [{ id: shapes.value.creatureTemplateId, OR: [{ campaignId: null }, { campaignId }] }, (await dmOnlyRule(campaignId, reader)).where] },
      select: { statBlock: true },
    });
    if ((creature?.statBlock as { description?: unknown } | null | undefined)?.description === statBlock.description) {
      statBlock = { ...statBlock, description: undefined };
    }
  }

  // Build the new token with defaults
  const newToken = {
    id: randomUUID(),
    characterId,
    name: tokenData.name,
    imageUrl: normalizedTokenImageUrl || '',
    position: requested,
    size,
    layer,
    visible: shapes.value.visible ?? true,
    controlledBy,
    rotation: shapes.value.rotation ?? 0,
    conditions: shapes.value.conditions ?? [],
    metadata: shapes.value.metadata ?? {},
    type: tokenType,
    disposition: disposition,
    hp: shapes.value.hp ?? null,
    showHpBar: shapes.value.showHpBar ?? false,
    notes: shapes.value.notes ?? '',
    ...(shapes.value.attitude && { attitude: shapes.value.attitude }),
    initiative: shapes.value.initiative ?? null,
    // Darkvision in squares; 0 = none. Decides what the server sends this
    // token's owner, so it is set here and by the GM, never by a player.
    sightRadius: shapes.value.sightRadius ?? 0,
    // A carried torch or lantern; it decides what players are sent, so the
    // GM's alone, like the darkvision above.
    light: shapes.value.light ?? null,
    displayMode: displayMode,
    statBlock,
    creatureTemplateId: shapes.value.creatureTemplateId ?? null,
    obscured: shapes.value.obscured ?? false,
    icon: shapes.value.icon ?? null,
    nameHidden: shapes.value.nameHidden ?? false,
    // Both decide what players are sent, so the GM's alone, like the light above.
    visionEnabled: shapes.value.visionEnabled ?? true,
    revealedTo: await playersAmong(campaignId, shapes.value.revealedTo ?? []),
    ...(shapes.value.elevation && { elevation: shapes.value.elevation }),
    // The senses decide what players are sent, so the GM's alone, like the darkvision above; stored only when set.
    ...(shapes.value.blindsightRadius && { blindsightRadius: shapes.value.blindsightRadius }),
    ...(shapes.value.truesightRadius && { truesightRadius: shapes.value.truesightRadius }),
    ...(shapes.value.seesInvisible && { seesInvisible: true }),
    ...(shapes.value.ignoresMagicalDarkness && { ignoresMagicalDarkness: true }),
    ...(newHidden.length > 0 && { hiddenConditions: newHidden }),
    ...(shapes.value.object && { object: shapes.value.object }),
    ...(shapes.value.siege && { siege: shapes.value.siege }),
    ...(shapes.value.party && { party: true }),
    ...(shapes.value.sceneId && { sceneId: shapes.value.sceneId }),
    ...(shapes.value.hiddenGround && { hiddenGround: shapes.value.hiddenGround }),
    ...(shapes.value.boons && { boons: shapes.value.boons }),
  };

  // A token coupled to its character's sheet carries the sheet's
  // conditions as well as any sent (utils/sheetConditions.ts).
  const coupled = await coupledCharacter(characterId, campaignId);
  return { newToken, requested, size, coupled, summon: shapes.value.summon ?? null };
}
export type TokenToAdd = Exclude<Awaited<ReturnType<typeof tokenToAdd>>, Refusal>;
export type AddedToken = { token: TokenToAdd['newToken'] & Pick<Token, 'summon'>; sheet: Character | null; summoned: SummonPlan | null };
export const ADD_TOKEN_READ = { tokens: true, snapTokens: true, feetPerSquare: true, ...GRID_FRAME_SELECT } as const satisfies Prisma.MapSelect;

/**
 * Appended under the map's lock, to the list as it is then: another
 * write landing between this route's read and its write used to be lost.
 * The token limit is counted there too, so two adds at once cannot both
 * take the last place, and the position is checked against the map's
 * size then, as a resize landing meanwhile moves the edge. The whole
 * footprint is kept on the map, as the client keeps it on a move:
 * placing from a library puts a token at the map's centre, so a large
 * creature on a small map would otherwise hang off the far edge.
 * `tokens` are the map's so far; the caller writes them with the new one, or nothing at all after a refusal.
 */
export async function addTokenLocked(
  tx: Prisma.TransactionClient, { campaignId, userId }: { campaignId: string; userId: string },
  fresh: Prisma.MapGetPayload<{ select: typeof ADD_TOKEN_READ }>, tokens: readonly Token[], { newToken, requested, size, coupled, summon }: TokenToAdd,
): Promise<LockedEdit<AddedToken>> {
  if (!isOnSnapStep(requested, size) && !mayPlaceFreely('GM', fresh)) {
    return { status: 400, error: 'Validation Error', message: WHOLE_SQUARES_MESSAGE };
  }
  if (!cellOnMap(requested, fresh)) {
    return {
      status: 400,
      error: 'Validation Error',
      message: isHexGrid(fresh)
        ? 'Token position must be a hex whose centre is on the map'
        : `Token position must be within map bounds (0-${fresh.width-1}, 0-${fresh.height-1})`,
    };
  }
  if (tokens.length >= MAP_LIMITS.maxTokens) {
    return { status: 400, error: 'Limit Exceeded', message: tooManyTokensMessage(tokens.length + 1) };
  }
  if (newToken.party && tokens.some((t) => t.party)) return { status: 400, error: 'Validation Error', message: SECOND_PARTY_MESSAGE };
  // The spell that summoned it, judged before anything is written (services/summons.ts).
  const marked = summon ? await planSummon(tx, { campaignId, userId }, newToken.id, summon) : { plan: null };
  if ('refused' in marked) return { status: 400, error: 'Validation Error', message: marked.refused };
  let sheet: Character | null = null;
  let conditions = newToken.conditions;
  let marks: string[] = [];
  if (coupled) {
    const through = await conditionsThroughSheet(tx, coupled, conditions, { merge: true, maySetSheet: true, isGm: true });
    if ('refused' in through) return through.reason ? { status: 400, error: 'Validation Error', message: through.reason } : { status: 403, error: 'Forbidden', message: NOT_YOUR_SHEET_CONDITIONS };
    ({ conditions, hidden: marks, written: sheet } = through);
  }
  await writeSummonClock(tx, campaignId, null, marked.plan);
  // A companion's numbers are its owner's (services/companions.ts).
  const token = await grownToken(tx, campaignId, { ...newToken, conditions, ...(marks.length > 0 && { hiddenConditions: marks }), position: roundTokenPosition(clampTokenPosition(requested, size, fresh)), ...(marked.plan && { summon: marked.plan.summon }) }, undefined, true);
  // A character in a form stands with the form's senses (services/transform.ts).
  const [sensed] = await withFormSight(tx, campaignId, [token], fresh.feetPerSquare);
  return { done: { token: sensed, sheet, summoned: marked.plan } };
}

/** What the table is told once tokens were added. Of a spell's creatures the caster is one, so one plan speaks for all. */
export async function afterTokensAdded(campaignId: string, mapId: string, userId: string, added: readonly AddedToken[]): Promise<void> {
  resendSoonIfCurrent(campaignId, mapId);
  await releaseAsSeen(campaignId, mapId, added.map((a) => a.token as Token));
  const summoned = added.find((a) => a.summoned)?.summoned;
  if (summoned) await afterSummonMarked(campaignId, summoned);
  await askBoons(campaignId, mapId, added.map((a) => a.token as Token));
  for (const { sheet } of added) if (sheet) await afterSheetConditions(campaignId, sheet, userId);

  // A player's spirit-layer token placed on the map the table is on moves
  // them to the spirit plane, which changes what they are sent of the
  // order. Skipped while nothing is in it.
  await resendInitiative(campaignId);

  // A bound token placed hands its readers the sheet's hit points, and tells the rest to drop any they kept (services/sheetHp.ts).
  for (const { token } of added) {
    if (!token.characterId) continue;
    const boundTo = token.characterId;
    await bestEffort('sheet hit points after a token was added', () => resendSheetHp(getSocketInstance(), campaignId, boundTo));
    if (token.controlledBy) await bestEffort('sheet readers after a token was added', () => sheetControlChanged(getSocketInstance(), campaignId, boundTo, null));
  }
}

/**
 * POST /api/campaigns/:campaignId/maps/:id/tokens
 * Add a new token to the map
 * Requires: GM role
 *
 * Token Schema:
 * {
 *   id: string (UUID),
 *   characterId?: string,
 *   name: string,
 *   imageUrl: string,
 *   position: { x: number, y: number },
 *   size: { width: number, height: number },
 *   layer: "token" | "spirit",
 *   visible: boolean,
 *   controlledBy?: string,
 *   rotation: number,
 *   conditions: string[],
 *   metadata: object
 * }
 */
router.post('/:id/tokens', campaignGM, undoable(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id: mapId } = req.params;
    const userId = req.session.userId!;

    // Fetch the map
    const map = await prisma.map.findUnique({
      where: { id: mapId },
    });

    if (!map) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    if (map.campaignId !== campaignId) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    const prepared = await tokenToAdd(campaignId, libraryReader(req), req.body);
    if ('status' in prepared) return sendRefusal(res, prepared);

    const appended = await withMapsLocked([mapId], async (tx): Promise<LockedEdit<AddedToken & { map: MapRow }>> => {
      const fresh = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: ADD_TOKEN_READ });
      const tokens = readTokens(fresh.tokens);
      const added = await addTokenLocked(tx, { campaignId, userId }, fresh, tokens, prepared);
      if (!('done' in added)) return added;
      return { done: { ...added.done, map: await tx.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens, added.done.token]) } }) } };
    });
    if (!('done' in appended)) return sendRefusal(res, appended);
    await afterTokensAdded(campaignId, mapId, userId, [appended.done]);

    return res.status(201).json({
      message: 'Token added successfully',
      token: appended.done.token,
      map: appended.done.map,
    });
  } catch (error) {
    logger.error('Error adding token', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to add token.',
    });
  }
}));

/**
 * POST /api/campaigns/:campaignId/maps/:id/summons
 * Place the creatures of a summoning or raising spell in one step: all of them, or none
 * Requires: GM role
 *
 * Body: SummonCastSchema (validators/tokens.ts). Each token is a body as POST .../tokens takes it, with its
 * creatureTemplateId; what the spell allows is judged by that library row (services/summons.ts castSummons).
 */
router.post('/:id/summons', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id: mapId } = req.params;
    const userId = req.session.userId!;
    const cast = SummonCastSchema.safeParse(req.body);
    if (!cast.success) return res.status(400).json({ error: 'Validation Error', message: cast.error.issues[0]?.message ?? 'Invalid request' });
    if ((await prisma.map.count({ where: { id: mapId, campaignId } })) === 0) return sendRefusal(res, MAP_GONE);
    const allowed = await castSummons(campaignId, libraryReader(req), cast.data);
    if ('refused' in allowed) return res.status(400).json({ error: 'Validation Error', message: allowed.refused });

    // On its caster's side: who asks may not know it. One found hostile keeps its hit points to itself, as any hostile token placed.
    const disposition = await summonDisposition(campaignId, cast.data);
    const prepared: TokenToAdd[] = [];
    for (const body of cast.data.tokens) {
      // The spell's mark is this route's to set, whatever a body says.
      const one = await tokenToAdd(campaignId, libraryReader(req), { ...body, disposition, ...(disposition === 'hostile' && body.disposition !== 'hostile' && { showHpBar: false }), summon: allowed.summon });
      if ('status' in one) return sendRefusal(res, one);
      prepared.push(one);
    }

    const outcome = await withMapsLocked([mapId], async (tx): Promise<AddedToken[]> => {
      const fresh = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: ADD_TOKEN_READ });
      const tokens = readTokens(fresh.tokens);
      const added: AddedToken[] = [];
      for (const one of prepared) {
        const next = await addTokenLocked(tx, { campaignId, userId }, fresh, [...tokens, ...added.map((a) => a.token as Token)], one);
        // Thrown, so that the clocks and sheets written for the ones before it are undone too.
        if (!('done' in next)) throw new SummonRefused(next);
        added.push(next.done);
      }
      await tx.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens, ...added.map((a) => a.token)]) } });
      return added;
    }).catch((error: unknown) => {
      if (error instanceof SummonRefused) return error;
      throw error;
    });
    if (outcome instanceof SummonRefused) return sendRefusal(res, outcome.refusal);
    await afterTokensAdded(campaignId, mapId, userId, outcome);

    return res.status(201).json({ message: 'Creatures placed', tokenIds: outcome.map((a) => a.token.id) });
  } catch (error) {
    logger.error('Error placing summoned creatures', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to place the creatures.' });
  }
});

export class SummonRefused extends Error {
  constructor(readonly refusal: Refusal) { super(refusal.message); }
}

/**
 * PUT /api/campaigns/:campaignId/maps/:id/tokens/:tokenId
 * Update an existing token on the map
 * Requires: GM role OR player controlling the token
 *
 * GM can update any token
 * Players can only update tokens where controlledBy matches their userId
 */
router.put('/:id/tokens/:tokenId', campaignMember, undoable(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id: mapId, tokenId } = req.params;
    const userId = req.session.userId!;
    const updates = req.body;

    // Fetch the map, with the campaign's status for the pause rule below
    // and its current map for the read rule
    const map = await prisma.map.findUnique({
      where: { id: mapId },
      include: { campaign: { select: { status: true, currentMapId: true } } },
    });

    if (!map) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    if (map.campaignId !== campaignId) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    // Check user's role in campaign
    const membership = await prisma.campaignMembership.findUnique({
      where: {
        userId_campaignId: {
          userId,
          campaignId,
        },
      },
    });

    if (!membership) {
      return res.status(403).json({
        error: 'Forbidden',
        message: NOT_A_MEMBER_MESSAGE,
      });
    }

    // A player may change tokens only on the map the campaign is showing, as
    // they may only fetch that one: a prepared map answers as if it were not
    // here, even where it holds a token they control.
    if (!canReadMap(membership.role, mapId, map.campaign.currentMapId)) {
      return res.status(404).json({ error: 'Not Found', message: 'Map not found' });
    }

    // Get existing tokens array
    const tokensArray = (Array.isArray(map.tokens) ? map.tokens : []) as unknown as Token[];

    // Find the token
    const tokenIndex = tokensArray.findIndex((t) => t.id === tokenId);

    if (tokenIndex === -1) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Token not found on this map',
      });
    }

    const existingToken = tokensArray[tokenIndex];

    // The same rule the socket move handlers apply: the GM, or a player (never
    // a spectator) whom the token names as its controller.
    const isGM = membership.role === 'GM';
    if (!canControlToken(membership.role, existingToken, userId)) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'You can only update tokens you control',
      });
    }
    // And the same plane rule: a player touches a spirit-plane token only
    // while they can see that plane, as over the socket.
    if (!(await canActOnTokenPlane(membership.role, existingToken, campaignId, userId))) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'You cannot interact with spirit layer tokens',
      });
    }
    // And the same session rule the socket move events apply: a player's
    // move, or turn, waits while the session is paused or ended. The GM sets
    // the scene whenever they like. Conditions stay open to a player.
    // Getting on a mount moves the rider onto it, so it waits too; getting off moves nothing.
    if ((updates.position !== undefined || updates.rotation !== undefined || updates.mountedOn) && !canMoveTokensNow(membership.role, map.campaign.status)) {
      return res.status(403).json({ error: 'Forbidden', message: PAUSED_MOVE_REFUSAL });
    }

    // Validate layer if being updated (GM only)
    if (updates.layer !== undefined) {
      if (!isGM) {
        return res.status(403).json({
          error: 'Forbidden',
          message: 'Only the DM can change token layer',
        });
      }

      if (updates.layer !== 'token' && updates.layer !== 'spirit') {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Layer must be "token" or "spirit"',
        });
      }
    }

    // Validate type/disposition/displayMode updates
    if (updates.type !== undefined && !VALID_TOKEN_TYPES.includes(updates.type)) {
      return res.status(400).json({ error: 'Validation Error', message: 'Invalid token type' });
    }
    if (updates.disposition !== undefined && updates.disposition !== null && !VALID_TOKEN_DISPOSITIONS.includes(updates.disposition)) {
      return res.status(400).json({ error: 'Validation Error', message: 'Invalid token disposition' });
    }
    if (updates.displayMode !== undefined && !VALID_DISPLAY_MODES.includes(updates.displayMode)) {
      return res.status(400).json({ error: 'Validation Error', message: 'Invalid display mode' });
    }

    // Players may only update position, rotation, and conditions on tokens they control
    // All stat fields (hp, notes, showHpBar, type, disposition, initiative) require GM role
    if (!isGM) {
      // `metadata` is here because nothing reads it structurally and nothing
      // player-facing writes it: leaving it open gave every campaign member a
      // write-only channel into the map's JSON that served no purpose. The
      // create route, which is the only place the app sends metadata at all, is
      // GM-only already.
      // `size`, `sightRadius` and `light` are here because each decides what
      // the server sends this player: a token always sees half its own footprint, so a
      // player who could enlarge their token would enlarge their sight.
      const restrictedFields = ['hp', 'hpChange', 'notes', 'showHpBar', 'type', 'disposition', 'initiative', 'visible', 'name', 'imageUrl', 'layer', 'controlledBy', 'displayMode', 'statBlock', 'creatureTemplateId', 'metadata', 'sightRadius', 'light', 'size', 'obscured', 'icon', 'nameHidden', 'visionEnabled', 'revealedTo', 'hiddenConditions', 'blindsightRadius', 'truesightRadius', 'seesInvisible', 'ignoresMagicalDarkness', 'summon', 'object', 'siege', 'attitude', 'party', 'sceneId', 'hiddenGround', 'boons'];
      for (const field of restrictedFields) {
        if (updates[field] !== undefined) {
          return res.status(403).json({ error: 'Forbidden', message: `Only the DM can update token field: ${field}` });
        }
      }
    }

    // Every field the request carries, checked against the same schemas the
    // create route and the token templates use, and stored as parsed: a
    // position keeps only its square, a rotation is a number of degrees.
    const shapes = validateTokenShapes(updates);
    if (!shapes.ok) {
      return res.status(400).json({ error: 'Validation Error', message: shapes.message });
    }
    // A change to the hit points, worked on the ones stored when the write
    // lands (F13): two people damaging a creature at once both count. `hp`
    // is the whole replacement, the GM's "set to"; never both at once.
    let hpChange: TokenHpChange | undefined;
    if (updates.hpChange !== undefined) {
      if (updates.hp !== undefined) {
        return res.status(400).json({ error: 'Validation Error', message: 'Send hp (the hit points as a whole) or hpChange (a change to them), not both' });
      }
      const parsedChange = TokenHpChangeSchema.safeParse(updates.hpChange);
      if (!parsedChange.success) {
        return res.status(400).json({ error: 'Validation Error', message: `Invalid token hpChange: ${parsedChange.error.issues[0]?.message ?? 'invalid'}` });
      }
      hpChange = parsedChange.data;
    }

    // Control can only be handed to a player of this campaign: the GM needs
    // no naming, and a spectator controls nothing.
    if (shapes.value.controlledBy && !(await canHoldTokens(campaignId, shapes.value.controlledBy))) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Token controlledBy must name a player of this campaign',
      });
    }

    if (!(await isPlacesScene(campaignId, shapes.value.sceneId))) return res.status(400).json({ error: 'Validation Error', message: NOT_A_SCENE_MESSAGE });

    // Revealed only to players of this campaign; anyone else named is dropped.
    const revealedTo = shapes.value.revealedTo === undefined ? undefined : await playersAmong(campaignId, shapes.value.revealedTo);

    // New art the GM may read; the art already on the token may stay.
    const nextImageUrl = updates.imageUrl === undefined
      ? undefined
      : shapes.value.imageUrl ? (normalizeAssetUrl(shapes.value.imageUrl, 'tokens') || existingToken.imageUrl) : '';
    if (nextImageUrl !== undefined && !(await canReferenceAsset(nextImageUrl, userId, existingToken.imageUrl, campaignId))) {
      return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to that image' });
    }
    if (nextImageUrl !== undefined && !(await isTokenPicture(nextImageUrl, existingToken.imageUrl))) {
      return res.status(400).json({ error: 'Validation Error', message: TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE });
    }

    // A token newly linked to a creature without a stat block of its own in the
    // request takes the creature's, and its full hit points when it has none, as
    // placing the creature from the library does: the card's Stat block reads
    // the token's. Only a creature this campaign may use (its own or a global one).
    let linked: Partial<Token> = {};
    const linkTo = updates.creatureTemplateId !== undefined ? shapes.value.creatureTemplateId ?? null : null;
    if (linkTo && linkTo !== existingToken.creatureTemplateId && updates.statBlock === undefined) {
      const creature = await prisma.creatureTemplate.findFirst({
        where: { AND: [{ id: linkTo, OR: [{ campaignId: null }, { campaignId }] }, (await dmOnlyRule(campaignId, libraryReader(req))).where] },
        select: { statBlock: true },
      });
      if (!creature) {
        return res.status(404).json({ error: 'Not Found', message: 'Creature template not found' });
      }
      const hpMax = (creature.statBlock as { hpMax?: unknown } | null)?.hpMax;
      // Without the creature's description, which is read from it; one typed on the token stays.
      const description = (existingToken.statBlock as { description?: string } | null | undefined)?.description;
      linked = {
        statBlock: creature.statBlock ? ({ ...(creature.statBlock as object), description } as Token['statBlock']) : null,
        ...(!existingToken.hp && updates.hp === undefined && typeof hpMax === 'number' && hpMax > 0
          && { hp: { current: hpMax, max: hpMax, temp: 0 } }),
      };
    }

    // Build updated token (merge updates with existing). The position and the
    // metadata are worked out under the lock, below.
    const changes: Partial<Token> = {
      ...linked,
      ...(shapes.value.name && { name: shapes.value.name }),
      ...(nextImageUrl !== undefined && { imageUrl: nextImageUrl }),
      ...(shapes.value.size && { size: shapes.value.size }),
      ...(updates.layer && { layer: updates.layer }),
      ...(shapes.value.visible !== undefined && { visible: shapes.value.visible }),
      ...(updates.controlledBy !== undefined && { controlledBy: shapes.value.controlledBy ?? null }),
      ...(shapes.value.rotation !== undefined && { rotation: shapes.value.rotation }),
      ...(shapes.value.conditions && { conditions: shapes.value.conditions }),
      ...(updates.type !== undefined && { type: updates.type }),
      ...(updates.disposition !== undefined && { disposition: updates.disposition }),
      ...(updates.hp !== undefined && { hp: shapes.value.hp ?? null }),
      ...(shapes.value.showHpBar !== undefined && { showHpBar: shapes.value.showHpBar }),
      ...(updates.notes !== undefined && { notes: shapes.value.notes ?? '' }),
      ...(updates.attitude !== undefined && { attitude: shapes.value.attitude ?? null }),
      ...(updates.initiative !== undefined && { initiative: shapes.value.initiative ?? null }),
      ...(updates.sightRadius !== undefined && { sightRadius: shapes.value.sightRadius ?? 0 }),
      ...(updates.light !== undefined && { light: shapes.value.light ?? null }),
      ...(updates.displayMode !== undefined && { displayMode: updates.displayMode }),
      // The parsed value, not the raw one: Zod drops keys the schema does not
      // declare, and storing what arrived instead of what was checked is how
      // undeclared fields survived into sheets and then drifted. The create
      // route above has always stored the parsed value.
      ...(updates.statBlock !== undefined && { statBlock: shapes.value.statBlock ?? null }),
      ...(updates.creatureTemplateId !== undefined && { creatureTemplateId: shapes.value.creatureTemplateId ?? null }),
      ...(shapes.value.obscured !== undefined && { obscured: shapes.value.obscured }),
      ...(updates.icon !== undefined && { icon: shapes.value.icon ?? null }),
      ...(shapes.value.nameHidden !== undefined && { nameHidden: shapes.value.nameHidden }),
      ...(shapes.value.visionEnabled !== undefined && { visionEnabled: shapes.value.visionEnabled }),
      ...(revealedTo !== undefined && { revealedTo }),
      ...(shapes.value.elevation !== undefined && { elevation: shapes.value.elevation }),
      ...(updates.blindsightRadius !== undefined && { blindsightRadius: shapes.value.blindsightRadius ?? 0 }),
      ...(updates.truesightRadius !== undefined && { truesightRadius: shapes.value.truesightRadius ?? 0 }),
      ...(shapes.value.seesInvisible !== undefined && { seesInvisible: shapes.value.seesInvisible }),
      ...(shapes.value.ignoresMagicalDarkness !== undefined && { ignoresMagicalDarkness: shapes.value.ignoresMagicalDarkness }),
      ...(shapes.value.object !== undefined && { object: shapes.value.object }),
      ...(shapes.value.siege !== undefined && { siege: shapes.value.siege }),
      ...(shapes.value.party !== undefined && { party: shapes.value.party }),
      ...(shapes.value.sceneId !== undefined && { sceneId: shapes.value.sceneId }),
      ...(shapes.value.hiddenGround !== undefined && { hiddenGround: shapes.value.hiddenGround }),
      ...(shapes.value.boons !== undefined && { boons: shapes.value.boons }),
    };

    // Merged into the token as it is under the map's lock, so a move that
    // landed since this route read it is kept, and written back to the list
    // as it is then. The move is checked and clamped there too, against the
    // map's size and the token's as they are then, and the metadata merged
    // into what the token holds then: a resize or a metadata change landing
    // between this route's read and the lock used to be judged by the old
    // token, leaving it off the map's edge or its metadata written over.
    const requested = shapes.value.position;
    // The spell that summoned it (services/summons.ts): a new mark, or null to keep the creature. A token's own, sent back, changes nothing.
    const summon = shapes.value.summon && isStoredSummon(shapes.value.summon) ? undefined : shapes.value.summon;
    let summoned: SummonPlan | null = null;
    // Conditions sent for a token coupled to its character's sheet are the
    // sheet's to keep (utils/sheetConditions.ts).
    const coupled = shapes.value.conditions ? await coupledCharacter(existingToken.characterId, campaignId) : null;
    // A player's move here is a move on the creature's turn as a drop is, getting on a mount included: counted and held
    // to its speed (services/movement.ts). The GM's puts the token there and counts nothing.
    let reserved: ReservedMove | null = null;
    let told: MoveNotice | undefined;
    let way: WalkedWay | undefined;
    // Riding (services/riding.ts): what the SRD asks of a mount, and how it acts where nobody says.
    const mountNamed = shapes.value.mountedOn && shapes.value.mountedOn !== existingToken.mountedOn ? tokensArray.find((t) => t.id === shapes.value.mountedOn) : undefined;
    const { gameSystem } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { gameSystem: true } });
    const fifth = (gameSystem ?? 'FIFTH_EDITION') === 'FIFTH_EDITION';
    // Refused only where the campaign says it plays 5E.
    if (gameSystem === 'FIFTH_EDITION' && !isGM && mountNamed && canControlToken(membership.role, mountNamed, userId) && !mountRefusal(tokensArray, existingToken, mountNamed)) {
      const small = await tooSmall(campaignId, mapId, tokenId, mountNamed.id);
      if (small) return res.status(400).json({ error: 'Validation Error', message: small });
    }
    const acts = fifth ? shapes.value.mountActs ?? (mountNamed && actsByNature(mountNamed)) : undefined;
    const fights = fifth && getCombatState(campaignId).active && getCombatState(campaignId).combatants.some((c) => c.tokenId === tokenId);
    // Who gets off comes to stand as the players see the map; what it meets there is the DM's to know.
    const unseen = fights && shapes.value.mountedOn === null ? await unseenTokens(campaignId, tokenId, tokensArray) : new Set<string>();
    let met: Token[] = [];
    const movesToken = requested !== undefined || !!shapes.value.mountedOn || shapes.value.elevation !== undefined;
    const sight = !isGM && movesToken ? await moveSight(campaignId, mapId, { userId, role: membership.role }, [tokenId]) : null;
    const fear = !isGM && movesToken ? await fearOnMove({ campaignId, userId, role: membership.role }, mapId, [tokenId]) : null;
    let frightened: FearTold | null = null;
    // A change to who is sent a bound token: who is sent it now, told to drop the sheet's hit points if the change takes them (services/sheetHp.ts).
    const reachFields = ['nameHidden', 'showHpBar', 'controlledBy', 'visible', 'layer', 'obscured', 'revealedTo'];
    const sentBefore = existingToken.characterId && reachFields.some((field) => Object.hasOwn(Object(updates), field))
      ? await sheetHpReaders(getSocketInstance(), campaignId, existingToken.characterId).catch(() => new Set<string>())
      : new Set<string>();
    const written = await withMapsLocked([mapId], async (tx): Promise<LockedEdit<{ token: Token; map: MapRow & { campaign: TimeOfDay }; sheet: Character | null; moves: ReturnType<typeof changedPositions>; /** The map before, and the tokens that came under its fog or out of it. */ was: FoggedMap & { tokens: unknown }; across: string[]; hpBefore: number | null; atZero: boolean; formEnded: boolean; /** The effect of a spell's form that ended at 0 hit points. */ broken: string | null; /** A concentration save. */ owes: boolean }>> => {
      const fresh = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, snapTokens: true, feetPerSquare: true, lightingEnabled: true, wallSegments: true, campaign: { select: { rules: true } }, ...GRID_FRAME_SELECT, ...FOG_SELECT } });
      let tokens = readTokens(fresh.tokens);
      const index = tokens.findIndex((t) => t.id === tokenId);
      if (index === -1) return { status: 404, error: 'Not Found', message: 'Token not found on this map' };
      const current = tokens[index];
      const before = [...tokens];
      // Judged before anything is written.
      if (shapes.value.party && tokens.some((t) => t.party && t.id !== tokenId)) return { status: 400, error: 'Validation Error', message: SECOND_PARTY_MESSAGE };
      // How a mount acts is for who controls the mount, not for who only rides it.
      if (!isGM && shapes.value.mountActs !== undefined) {
        const under = tokens.find((t) => t.id === (shapes.value.mountedOn ?? current.mountedOn));
        if (!under || !canControlToken(membership.role, under, userId)) return { status: 403, error: 'Forbidden', message: 'Only the DM or who controls the mount can change how it acts' };
      }
      if (summon) {
        const marked = await planSummon(tx, { campaignId, userId }, tokenId, summon);
        if ('refused' in marked) return { status: 400, error: 'Validation Error', message: marked.refused };
        summoned = marked.plan;
      }

      // Between squares only where the map and the mover's role allow it, judged here, from the map under the lock.
      if (requested && !isOnSnapStep(requested, shapes.value.size ?? current.size) && !mayPlaceFreely(membership.role, fresh)) {
        return { status: 400, error: 'Validation Error', message: WHOLE_SQUARES_MESSAGE };
      }
      if (requested && !cellOnMap(requested, fresh)) {
        return {
          status: 400,
          error: 'Validation Error',
          message: isHexGrid(fresh)
            ? 'Position must be a hex whose centre is on the map'
            : `Position must be within map bounds (0-${fresh.width-1}, 0-${fresh.height-1})`,
        };
      }

      // A player walks no token through a locked door, nor through a wall where the table rule says so; the GM may (services/doorLocks.ts).
      // Getting on a mount is a move to its square, whatever position came with it; the mount it gets off stays. One it may not mount is refused below.
      const onto = shapes.value.mountedOn ? tokens.find((t) => t.id === shapes.value.mountedOn) : undefined;
      const mounts = !!onto && onto.id !== tokenId && canControlToken(membership.role, onto, userId);
      if (!isGM && (mounts || (requested && !shapes.value.mountedOn))) {
        const alone = mounts ? tokens.map((t) => (t.id === tokenId ? { ...t, mountedOn: null } : t)) : tokens;
        const moved = mounts ? [{ ...current, mountedOn: null, position: { ...onto.position } }] : moveCoupled(tokens, tokenId, requested!, fresh).moved;
        const blocked = playerMoveRefused(fresh, fresh.campaign.rules, { moved, before: alone, put: new Set([tokenId]), held: tokenId, carried: null });
        if (blocked) return { status: 403, error: 'Forbidden', message: blocked };
      }

      // Metadata is merged into what the token already holds, so the size
      // limit has to be checked against the result. Checking only the
      // incoming patch bounded each request and not the column: a sequence
      // of small updates carrying different keys grew the stored object
      // without limit.
      const metadata = shapes.value.metadata ? { ...current.metadata, ...shapes.value.metadata } : undefined;
      if (metadata) {
        const merged = TokenMetadataSchema.safeParse(metadata);
        if (!merged.success) {
          return { status: 400, error: 'Validation Error', message: `Invalid token metadata: ${merged.error.issues[0]?.message ?? 'invalid'}` };
        }
      }

      // A coupled token's listed conditions are its sheet's, which only the
      // owner or the GM changes; a player controlling the token may still
      // change its others.
      let sheet: Character | null = null;
      let marks = current.hiddenConditions;
      // A player is never sent the conditions the GM keeps DM only, so their list lacks them: those stay.
      let conditions = changes.conditions && !isGM ? withHiddenConditions(changes.conditions, current) : changes.conditions;
      if (coupled && conditions && current.characterId === coupled.id) {
        const through = await conditionsThroughSheet(tx, coupled, conditions, { maySetSheet: isGM || playsSheet(userId, coupled), isGm: isGM });
        if ('refused' in through) return through.reason ? { status: 400, error: 'Validation Error', message: through.reason } : { status: 403, error: 'Forbidden', message: NOT_YOUR_SHEET_CONDITIONS };
        ({ conditions, hidden: marks, written: sheet } = through);
      } else if (conditions && current.statBlock) {
        // A creature with a stat block refuses a condition its Condition Immunities, or an effect on it, name (Mistwarden, 2026-12-13).
        const had = new Set((current.conditions ?? []).map((c) => c.toLowerCase()));
        const added = conditions.filter((c) => !had.has(c.toLowerCase()));
        const reason = added.length ? immunityRefusal(immuneConditions(added, { statBlock: current.statBlock, applied: await heldEffectsOn(tx, campaignId, { tokenId }) }), isGM) : null;
        if (reason) return { status: 400, error: 'Validation Error', message: reason };
      }

      // In a form the senses that hold are the form's: an edit of them changes those (utils/tokenSenses.ts).
      const edited = current.formSight ? intoFormSight(current.formSight, changes) : changes;
      tokens[index] = { ...current, ...edited, ...(conditions && { conditions }), ...(metadata && { metadata }) };
      // What the players were told of its stat block was of the old one (services/sharedFacts.ts).
      if (changes.statBlock !== undefined && !isDeepStrictEqual(toJson(changes.statBlock), toJson(current.statBlock ?? null))) delete tokens[index].sharedFacts;
      // A substance is an object's alone: a token made a creature loses it (utils/rules/worldRules.ts).
      if (tokens[index].object && tokens[index].type !== 'object') {
        if (changes.object) return { status: 400, error: 'Validation Error', message: OBJECT_ON_A_CREATURE_MESSAGE };
        delete tokens[index].object;
      }
      if (tokens[index].siege && tokens[index].type !== 'object') {
        if (changes.siege) return { status: 400, error: 'Validation Error', message: SIEGE_ON_A_CREATURE_MESSAGE };
        delete tokens[index].siege;
      }
      if (shapes.value.siege !== undefined || !tokens[index].siege) {
        // The steps taken before the DM changed it are no longer there to take back, and its stat block says the new numbers.
        delete tokens[index].siegeLog;
        const { siege, statBlock } = tokens[index];
        if (siege && statBlock && updates.statBlock === undefined) tokens[index].statBlock = { ...statBlock, actions: siegeActionsKept(statBlock.actions, current.siege, siege) };
      }
      // The change goes on the hit points as stored now, under the lock.
      if (hpChange) {
        if (current.characterId) return { status: 400, error: 'Validation Error', message: 'A character\'s hit points are its sheet\'s: change them on the sheet' };
        if (!current.hp) return { status: 400, error: 'Validation Error', message: 'That token keeps no hit points' };
        tokens[index].hp = applyTokenHpChange(current.hp, hpChange);
      }
      // Down to 0 in a form a spell gave it: it is the creature it was, what a change by an amount had left over goes on (services/creatureCombat.ts).
      let hpWas = current.hp;
      const broken = current.turned && droppedToZero(current.hp?.current, tokens[index].hp?.current ?? 1) ? current.turned.effectId : null;
      if (broken) {
        const total = current.hp!.current + (current.hp!.temp || 0);
        const left = hpChange && 'delta' in hpChange ? Math.max(0, -hpChange.delta - total) : 0;
        tokens = (await throughForm(tx, campaignId, { tokenId }, fresh, tokens, (own) => ({ tokens: backFromCreature(own, tokenId, fresh) })))!.tokens;
        const own = tokens[index].hp;
        if (own) {
          tokens[index].hp = applyTokenHpChange(own, { delta: -left });
          hpWas = { ...own, current: own.current + total };
        }
      }
      const hpBefore = hpWas && typeof hpWas.current === 'number' ? hpWas.current + (hpWas.temp || 0) : null;
      // DM only applies to conditions the token still carries. On one bound to a character they are the sheet's, whatever was sent.
      const hiddenConditions = current.characterId
        ? keptHiddenConditions(marks, tokens[index].conditions, null)
        : keptHiddenConditions(shapes.value.hiddenConditions ?? marks, tokens[index].conditions, tokens[index].characterId);
      if (hiddenConditions.length > 0) tokens[index].hiddenConditions = hiddenConditions;
      else delete tokens[index].hiddenConditions;
      // Before what its hit points do: another stat block may not know the form (services/creatureCombat.ts).
      const resized = !!shapes.value.size && (shapes.value.size.width !== current.size?.width || shapes.value.size.height !== current.size?.height);
      const edit = (own: Token[]) => ({ tokens: formEndedByEdit(own, tokenId, fresh, resized) });
      let next = (resized ? edit(tokens) : (await throughForm(tx, campaignId, { tokenId }, fresh, tokens, edit))!).tokens;
      // A creature's form ends at 0 hit points as it does by damage (services/creatureCombat.ts).
      const dropped = !current.characterId && droppedToZero(hpWas?.current, tokens[index].hp?.current ?? 1);
      const atZero = dropped ? await throughForm(tx, campaignId, { tokenId }, fresh, next, (own) => formEndedAtZero(own, tokenId, fresh)) : null;
      if (atZero) next = atZero.tokens;

      // Coupling, judged on the list as it is here. The rider is this token,
      // whose control was checked above. A player may put it only on a token
      // they control too, so a coupling never hands them a token they do not
      // move; anything else they name, a hidden token included, gets the same
      // answer. A rider may always get off.
      const mountId = shapes.value.mountedOn;
      if (mountId) {
        const mountToken = next.find((t) => t.id === mountId);
        if (!isGM && (!mountToken || !canControlToken(membership.role, mountToken, userId))) {
          return { status: 403, error: 'Forbidden', message: 'You can only mount a token on one you control' };
        }
        const refusal = mountRefusal(next, next[index], mountToken);
        if (refusal) return { status: 400, error: 'Validation Error', message: refusal };
        const was = next[index].elevation;
        next = mount(next, tokenId, mountId, acts);
        // Two tokens at one height is how 5E rides; anywhere else each keeps its own.
        if (!fifth) next = next.map((t) => (t.id === tokenId ? { ...t, elevation: was } : t));
      } else if (mountId === null) {
        // In a fight it comes to stand beside the mount; outside one it is moved off by hand.
        const mounted = fights && !requested && current.mountedOn ? next.find((t) => t.id === current.mountedOn) : undefined;
        const beside = mounted ? await placeBeside(tx, campaignId, mapId, next, next[index], mounted, unseen) : undefined;
        met = beside?.met ?? [];
        next = next.map((t) => (t.id === tokenId ? { ...t, mountedOn: null, ...(beside && { position: beside.position }) } : t));
      }
      if (acts && !mountId) next = next.map((t) => (t.id === tokenId ? { ...t, mountActs: acts } : t));
      // A new controller ends the token's couplings: one a player made would
      // otherwise go on moving a token that is no longer theirs.
      if (changes.controlledBy !== undefined && changes.controlledBy !== (current.controlledBy ?? null)) {
        next = uncouple(next, tokenId);
      }
      // A crossing to the other plane lets go of a mount or riders left behind.
      next = untangleMounts(next);

      // A move takes the token's mount and riders with it, the whole group
      // kept on the map at the size the token will have. Getting on a mount
      // puts the rider on its square, whatever position came with it.
      if (requested && !mountId) next = moveCoupled(next, tokenId, requested, fresh).tokens;

      // A mount and its riders are at one height (5E). Who controls only the rider takes a mount up that the rider leads, for the feet a
      // move along the ground costs it (reserveMove below), and none that acts by itself. The answer is that of any move something unseen stops: the mount may be hidden.
      const mountNow = next.find((t) => t.id === tokenId)!.mountedOn;
      const under = fifth && changes.elevation !== undefined && mountNow ? next.find((t) => t.id === mountNow) : undefined;
      if (under && !isGM && !canControlToken(membership.role, under, userId) && riderLeading(next, under.id)?.id !== tokenId) {
        return { status: 409, error: 'Conflict', message: MOVE_STOPPED };
      }
      if (fifth && changes.elevation !== undefined) {
        const together = new Set(coupledIds(next, tokenId));
        next = next.map((t) => (together.has(t.id) ? { ...t, elevation: changes.elevation } : t));
      }

      if (!isGM) {
        const closer = closerToFear(fear, before, next);
        if ('refused' in closer) throw new PastSpeed(closer.refused);
        frightened = closer.told;
        const speed = await reserveMove(tx, campaignId, mapId, before, next, sight);
        // Thrown, so the conditions written to a sheet above go back with it.
        if ('refused' in speed) throw new PastSpeed(speed.refused);
        ({ reserved, told, way } = { told: undefined, way: undefined, ...speed });
      } else if (mountId !== undefined) {
        const [rider, seated] = [before, next].map((list) => list.find((t) => t.id === tokenId)!);
        if ((rider.mountedOn ?? null) !== (seated.mountedOn ?? null)) {
          const ride = await reserveRide(tx, campaignId, mapId, rider, seated, next, true);
          if ('reserved' in ride) ({ reserved } = ride);
        }
      }

      if (summon !== undefined) {
        await writeSummonClock(tx, campaignId, current.summon, summoned);
        next = next.map((t) => (t.id === tokenId ? { ...t, summon: summoned?.summon } : t));
      }
      // A companion's numbers follow its stat block, its controller and its summoner (services/companions.ts).
      if (isGM && (changes.statBlock !== undefined || changes.controlledBy !== undefined || summon !== undefined || changes.boons !== undefined)) next = await Promise.all(next.map((t) => (t.id === tokenId ? grownToken(tx, campaignId, t, updates.statBlock !== undefined ? current.statBlock ?? null : undefined, !!summon || changes.boons === 'on') : t)));
      // Hit points the GM lowered are damage: the save its concentration owes, in the same write (services/creatureConcentration.ts).
      const { token, owes } = withSaveOwed({ ...current, hp: hpWas }, next.find((t) => t.id === tokenId)!);
      next = next.map((t) => (t.id === tokenId ? token : t));
      const map = await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(next) }, include: { campaign: { select: TIME_OF_DAY_SELECT } } });
      const was = { ...fresh, tokens: before };
      return { done: { token, map, sheet, moves: changedPositions(before, next), was, across: tokensAcross(was, map), hpBefore, atZero: atZero !== null, formEnded: atZero?.ended === true, broken, owes } };
    }).catch((err: unknown) => {
      if (err instanceof PastSpeed) return { status: 409, error: 'Conflict', message: err.message };
      releaseMove(reserved);
      throw err;
    });
    if (!('done' in written)) {
      return sendRefusal(res, written);
    }
    const { token: updatedToken, map: updatedMap, sheet: updatedSheet, moves, was, across, hpBefore, atZero, formEnded, broken, owes } = written.done;
    // One that came under the fog or out of it goes from the pages or comes to them before anything names it.
    if (across.length > 0) await resendIfCurrent(campaignId, updatedMap);
    else resendSoonIfCurrent(campaignId, mapId);
    // Judged here for a move as well: a move's own follower would judge the old square with the size the token has now.
    if (across.length > 0) await bestEffort('what follows a token across the fog', async () => afterFogEdited(getSocketInstance(), campaignId, mapId, was, updatedMap));
    // A place of a travel map shown to the players: the ground kept under the fog round it opens (services/travelMap.ts).
    // One that keeps less ground now, or is no place any more, gives the rest up too; a move does by itself.
    const keeps = (t: Token) => JSON.stringify([t.type, t.visible === false, t.hiddenGround ?? 1]);
    if (keeps(existingToken) !== keeps(updatedToken)) await bestEffort('the ground of a place', () => openPlaces(campaignId, mapId, [existingToken]));
    if (summon !== undefined) await afterSummonMarked(campaignId, summoned);
    if (summon) await askBoons(campaignId, mapId, [updatedToken]);
    if (broken) await creatureFormBroken(getSocketInstance(), campaignId, mapId, tokenId, broken);
    if (atZero) await creatureAtZero(getSocketInstance(), campaignId, mapId, updatedToken, formEnded);
    if (updatedSheet) await afterSheetConditions(campaignId, updatedSheet, userId);

    await tellMet(campaignId, updatedToken, met);
    if (shapes.value.mountedOn !== undefined || shapes.value.mountActs) await bestEffort('the order after a ride', () => afterRide(campaignId, updatedToken.mountedOn && mountNamed ? updatedToken.mountedOn : undefined));

    // A combatant's own change follows the token. A layer, visibility or
    // controller change on any token may move a player between planes,
    // which changes what they are sent of the whole order.
    if (updates.layer !== undefined || shapes.value.visible !== undefined || updates.controlledBy !== undefined || shapes.value.mountedOn !== undefined || shapes.value.mountActs) {
      await resendInitiative(campaignId);
    } else {
      await resendInitiativeFor(campaignId, tokenId);
    }

    // Hidden or shown, its name decides whether the effects on its sheet go by the sheet or by the token (services/effects.ts projectEffects).
    if (updatedToken.characterId && (updatedToken.nameHidden === true) !== (existingToken.nameHidden === true)) await resendEffects(campaignId);

    // A creature shown where the group is, in the night it broke off, says so itself.
    if (existingToken.visible === false) await releaseAsSeen(campaignId, mapId, [updatedToken]);
    if ((updatedToken.visible !== false) !== (existingToken.visible !== false) || (updatedToken.obscured === true) !== (existingToken.obscured === true)) {
      await bestEffort('auras after a token was hidden or shown', () => aurasAfterShown(getSocketInstance(), campaignId, mapId, [tokenId]));
    }

    // Whose side it is on decides whom its auras reach, and whose reach it.
    const sided = (t: Token) => JSON.stringify([t.type ?? null, t.disposition ?? null, t.controlledBy ?? null, t.characterId ?? null]);
    // So does one given hit points again, which was refused their rows while dead.
    const down = (t: Token) => (t.hp?.current ?? 1) <= 0;
    if (sided(existingToken) !== sided(updatedToken) || (down(existingToken) && !down(updatedToken))) await bestEffort('zones after a changed side', async () => { await syncZones(getSocketInstance(), campaignId, mapId); });

    // The stat block too: an aura may spare who is immune by it.
    const conditioned = (t: Token) => JSON.stringify([t.conditions ?? [], t.hiddenConditions ?? [], t.statBlock ?? null]);
    if (conditioned(existingToken) !== conditioned(updatedToken)) await bestEffort('zones after changed conditions', () => zonesAfterConditions(getSocketInstance(), campaignId, mapId));

    // Who is sent a bound token's hit points may have changed: the sheet's go again to whoever may now read them (services/sheetHp.ts).
    const reach = (t: Token) => JSON.stringify([t.nameHidden === true, t.showHpBar === true, t.controlledBy ?? null, t.visible, t.layer, t.obscured === true, t.revealedTo ?? []]);
    if (updatedToken.characterId && reach(existingToken) !== reach(updatedToken)) {
      const boundTo = updatedToken.characterId;
      await bestEffort('sheet hit points after a token change', () => resendSheetHp(getSocketInstance(), campaignId, boundTo, boundTo === existingToken.characterId ? sentBefore : undefined));
    }
    // Its controller reads the sheet whole: a new one, and the one it was taken from, refetch the campaign's sheets.
    if (updatedToken.characterId && (updatedToken.controlledBy ?? null) !== (existingToken.controlledBy ?? null)) {
      const boundTo = updatedToken.characterId;
      await bestEffort('sheet readers after a controller change', () => sheetControlChanged(getSocketInstance(), campaignId, boundTo, existingToken.controlledBy));
    }

    // Hit points the GM lowered by hand, the temporary ones counted, are damage: they owe the save of an effect whose control ends on it (services/effectControl.ts).
    // Judged against the hit points as they were under the lock, not as this route first read them.
    const hpAfter = updatedToken.hp && typeof updatedToken.hp.current === 'number' ? updatedToken.hp.current + (updatedToken.hp.temp || 0) : null;
    if (hpBefore !== null && hpAfter !== null && hpAfter < hpBefore) await controlSavesOnDamage(campaignId, { tokenId });
    if (owes) void bestEffort('concentration save', () => creatureHurt(getSocketInstance(), campaignId, mapId, tokenId));
    // Without a stat block it is no creature that concentrates.
    if (updatedToken.creatureState?.concentration && !isStatBlockCreature(updatedToken)) {
      await bestEffort('concentration without a stat block', async () => { await endConcentrationOf(campaignId, { tokenId }, () => true); });
    }
    // Conditions or hit points that leave it incapacitated end its concentration and its grapples (services/bindingConditions.ts); a character's token goes through its sheet above.
    if (shapes.value.conditions || (hpAfter !== null && hpAfter <= 0 && hpAfter !== hpBefore)) await settleIncapacitated(campaignId, { tokenId });

    // Stored and told; a mount's riders move with it, each its own move.
    const group = moves.map((m) => m.token.id);
    const groupFrom = new Map(moves.map((m) => [m.token.id, m.from]));
    for (const { token: t, from, fromElevation } of moves) {
      await afterTokenMoved({ campaignId, mapId, tokenId: t.id, from, to: t.position, ...(fromElevation !== undefined && { fromElevation }), ...(way?.tokenId === t.id && { path: way.path }), byUserId: userId, kind: isGM ? 'put' : 'move', group, groupFrom, fogFollowed: true });
    }
    await tellMove(campaignId, told);
    await tellFear(frightened);

    // Answered as the map fetch answers, never with the stored row: that row
    // carries every token, hidden ones included, with notes, stat blocks and
    // hit points, plus the fog grid and the spirit layer, and a player moving
    // their own token could read all of it here.
    // The token too: a player is sent it only if the map would send it to
    // them (visible, on their plane), with the fields they may see, and
    // otherwise null, so the reply never holds what the map beside it leaves out.
    const spiritVisible = await getSpiritVisibility(campaignId, userId);
    const reader = { userId, role: membership.role };
    const sheetIds = (await tokenSheetIdsSentTo(campaignId, [reader], readTokens(updatedMap.tokens)))(reader);
    const cover = await fogCoverOf(campaignId, updatedMap);
    return res.status(200).json({
      message: 'Token updated successfully',
      // Picked from the whole list, so a rider keeps its mount where the mount is sent too.
      token: isGM ? updatedToken : (filterTokensByRole(cover, updatedMap.tokens, membership.role, spiritVisible, userId, sheetIds).find((t) => t.id === tokenId) ?? null),
      // Its areas counted, as the map fetch counts them.
      map: filterMapData(cover, isGM ? updatedMap : await withAreaWalls(updatedMap), membership.role, spiritVisible, userId, effectiveGlobalIllumination(updatedMap.globalIllumination, updatedMap.campaign), sheetIds),
    });
  } catch (error) {
    logger.error('Error updating token', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to update token.',
    });
  }
}));

/**
 * POST /api/campaigns/:campaignId/maps/:id/tokens/move
 * Move tokens to another map of the campaign, in one step
 * Requires: GM role
 *
 * Each token travels as it is stored, under its own id, clamped onto the
 * target map. A copy and a delete per token used to race (tokens lost or
 * doubled), gave the token a new id (a combatant dropped out of the order)
 * and rebuilt it through the create route's defaults.
 */
router.post('/:id/tokens/move', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id: sourceId } = req.params;
    const parsed = MoveTokensSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    }
    const { tokenIds, targetMapId } = parsed.data;
    if (targetMapId === sourceId) {
      return res.status(400).json({ error: 'Validation Error', message: 'The target must be another map' });
    }
    const wanted = new Set(tokenIds);
    // Who is sent a bound token now, told to drop the sheet's hit points if the move takes them (services/sheetHp.ts).
    const boundBefore = new Map<string, Set<string>>();
    const sourceNow = await prisma.map.findFirst({ where: { id: sourceId, campaignId }, select: { tokens: true } });
    for (const t of sourceNow ? readTokens(sourceNow.tokens) : []) {
      if (!wanted.has(t.id) || !t.characterId || boundBefore.has(t.characterId)) continue;
      boundBefore.set(t.characterId, await sheetHpReaders(getSocketInstance(), campaignId, t.characterId).catch(() => new Set<string>()));
    }

    const outcome = await withMapsLocked([sourceId, targetMapId], async (tx) => {
      const source = await tx.map.findUnique({ where: { id: sourceId } });
      if (!source || source.campaignId !== campaignId) {
        return { refused: 'Map not found in this campaign' };
      }
      const target = await tx.map.findUnique({ where: { id: targetMapId } });
      if (!target || target.campaignId !== campaignId) {
        return { refused: 'Target map not found in this campaign' };
      }
      const sourceTokens = readTokens(source.tokens);
      const missing = tokenIds.filter((id) => !sourceTokens.some((t) => t.id === id));
      if (missing.length > 0) {
        return { refused: `Token not found on this map: ${missing.join(', ')}` };
      }
      // Placed as the target map keeps tokens: on whole squares where they snap, as they were where they do not.
      const travelling = sourceTokens.filter((t) => wanted.has(t.id)).map((t) => rescaleSenses(t, source.feetPerSquare, target.feetPerSquare));
      const moved = tokensSnap(target)
        ? snapTokenPositions(travelling, target)
        : travelling.map((t) => ({ ...t, position: clampTokenPosition(t.position, t.size, target) }));
      // A rider or a mount that travels without the other lets go of it, on both maps.
      const targetTokens = untangleMounts([...readTokens(target.tokens).filter((t) => !wanted.has(t.id)), ...moved]);
      if (targetTokens.length > MAP_LIMITS.maxTokens) {
        return { full: targetTokens.length };
      }
      if (targetTokens.filter((t) => t.party).length > 1) return { second: true as const };
      const updatedSource = await tx.map.update({
        where: { id: sourceId },
        data: { tokens: toJson(untangleMounts(sourceTokens.filter((t) => !wanted.has(t.id)))) },
      });
      const updatedTarget = await tx.map.update({
        where: { id: targetMapId },
        data: { tokens: toJson(targetTokens) },
      });
      return { moved: targetTokens.filter((t) => wanted.has(t.id)), left: sourceTokens.filter((t) => wanted.has(t.id)), updatedSource, updatedTarget };
    });
    if ('refused' in outcome) {
      return res.status(404).json({ error: 'Not Found', message: outcome.refused });
    }
    if (outcome.full !== undefined) {
      return res.status(400).json({ error: 'Limit Exceeded', message: tooManyTokensMessage(outcome.full) });
    }
    if (outcome.second) return res.status(400).json({ error: 'Validation Error', message: SECOND_PARTY_MESSAGE });
    const { moved, left, updatedSource, updatedTarget } = outcome;
    await bestEffort('the ground of places taken away', () => openPlaces(campaignId, sourceId, left));

    // What left this map has left its zones (a condition held only while inside).
    await bestEffort('zones after a token move to another map', async () => { await syncZones(getSocketInstance(), campaignId, sourceId); });
    await dropMootOpportunities(campaignId);
    // A combatant follows its token: the order names the map each entry's
    // token is on, and the tracker looks for it there.
    const state = getCombatState(campaignId);
    const inOrder = state.combatants.some((c) => wanted.has(c.tokenId));
    if (inOrder) {
      setCombatState(campaignId, {
        ...state,
        combatants: state.combatants.map((c) => (wanted.has(c.tokenId) ? { ...c, mapId: targetMapId } : c)),
      });
    }

    // Whichever of the two maps the table is on is sent again, as each
    // member may see it; the other is the GM's alone until they switch.
    try {
      const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
      const io = getSocketInstance();
      for (const map of [updatedSource, updatedTarget]) {
        if (campaign?.currentMapId === map.id) await broadcastMapData(io, campaignId, map);
      }
      // Any token, not only a combatant's: moving a player's spirit-layer
      // token onto or off the map the table is on moves them between
      // planes, which changes what they are sent of the whole order.
      if (getCombatState(campaignId).combatants.length > 0) await sendInitiativeState(io, campaignId);
    } catch (error) {
      logger.warn('Table not told of a token move', { err: error });
    }
    // A bound token onto or off the map shown changes who reads its sheet's hit points, and a controlled one who reads it whole.
    for (const [characterId, sentBefore] of boundBefore) {
      await bestEffort('sheet hit points after a token move', () => resendSheetHp(getSocketInstance(), campaignId, characterId, sentBefore, moved));
      const playedBy = moved.find((t) => t.characterId === characterId && t.controlledBy)?.controlledBy;
      if (playedBy) await bestEffort('sheet readers after a token move', () => sheetControlChanged(getSocketInstance(), campaignId, characterId, playedBy));
    }

    return res.status(200).json({ message: `${moved.length} token(s) moved`, moved });
  } catch (error) {
    logger.error('Error moving tokens', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to move tokens.' });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/maps/:id/tokens/:tokenId
 * Remove a token from the map
 * Requires: GM role
 */
router.delete('/:id/tokens/:tokenId', campaignGM, undoable(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id: mapId, tokenId } = req.params;

    // Fetch the map
    const map = await prisma.map.findUnique({
      where: { id: mapId },
    });

    if (!map) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    if (map.campaignId !== campaignId) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map not found',
      });
    }

    // Get existing tokens array
    const tokensArray = (Array.isArray(map.tokens) ? map.tokens : []) as unknown as Token[];

    // Find the token
    const tokenIndex = tokensArray.findIndex((t) => t.id === tokenId);

    if (tokenIndex === -1) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Token not found on this map',
      });
    }

    // Who is sent a bound token now, told to drop the sheet's hit points once it is gone (services/sheetHp.ts).
    const boundTo = tokensArray[tokenIndex]?.characterId;
    const sentBefore = boundTo ? await sheetHpReaders(getSocketInstance(), campaignId, boundTo).catch(() => new Set<string>()) : undefined;

    // Removed from the list as it is under the map's lock; several deletes
    // at once used to leave only whichever wrote last.
    await withMapsLocked([mapId], async (tx) => {
      const fresh = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } });
      // Its riders get off in the same write.
      return tx.map.update({ where: { id: mapId }, data: { tokens: toJson(untangleMounts(readTokens(fresh.tokens).filter((t) => t.id !== tokenId))) } });
    });
    resendSoonIfCurrent(campaignId, mapId);
    await bestEffort('the ground of a place', () => openPlaces(campaignId, mapId, [tokensArray[tokenIndex]!]));
    // The effects on it, and those its concentration held, go with it.
    const ended: EndedRow[] = [];
    await afterLifecycle(campaignId, 'token deleted', await endEffectsOfTokens(campaignId, [tokensArray[tokenIndex]!], undefined, ended));
    await clearEffectConditions(ended);
    await bestEffort('concentration of a deleted token', async () => { await endConcentrationOf(campaignId, { tokenId }, ({ token }) => !token); });
    // A character's token that leaves takes it out of the zones it stood in (a condition held only while inside).
    await bestEffort('zones after a token was deleted', async () => { await syncZones(getSocketInstance(), campaignId, mapId); });

    // The entry goes with the token, and the order is sent again without it.
    // Any other token's deletion can move its controller between planes (a
    // player's spirit-layer token), so the order is sent again then too.
    const { lairRound } = getCombatState(campaignId);
    await dropMootOpportunities(campaignId);
    if (removeCombatants(campaignId, (c) => c.tokenId === tokenId)) {
      await resendInitiative(campaignId, { evenWhenEmpty: true });
      await bestEffort('count 20 passed', () => tellCountPassed(getSocketInstance(), campaignId, lairRound));
    } else {
      await resendInitiative(campaignId);
    }
    // Crossing cards of the creature, and of a turn this removal began, go (services/areaTriggers.ts).
    await bestEffort('token deleted: crossing cards', () => dropStaleCrossings(getSocketInstance(), campaignId));

    // A bound token gone may take a player's right to the sheet's hit points with it (services/sheetHp.ts).
    if (boundTo) await bestEffort('sheet hit points after a token was removed', () => resendSheetHp(getSocketInstance(), campaignId, boundTo, sentBefore, [tokensArray[tokenIndex]]));
    const playedBy = tokensArray[tokenIndex]?.controlledBy;
    if (boundTo && playedBy) await bestEffort('sheet readers after a token was removed', () => sheetControlChanged(getSocketInstance(), campaignId, boundTo, playedBy));

    return res.status(200).json({
      message: 'Token removed successfully',
    });
  } catch (error) {
    logger.error('Error removing token', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to remove token.',
    });
  }
}));

// ============================================================
// WALL SEGMENT ENDPOINTS// All write endpoints require GM role.
// ============================================================

/**
 * Helper: verify map belongs to campaign and return it, or send error response.
 * Returns null if a response was already sent. Another campaign's map, and a
 * prepared map to anyone but the GM, are answered exactly as an id that names
 * nothing, so the answer cannot confirm that a map exists.
 */
async function findMapInCampaign(
  campaignId: string,
  mapId: string,
  res: Response,
  role: string
) {
  const map = await prisma.map.findUnique({ where: { id: mapId } });
  if (!map) {
    res.status(404).json({ error: 'Not Found', message: 'Map not found' });
    return null;
  }
  if (map.campaignId !== campaignId) {
    res.status(404).json({ error: 'Not Found', message: 'Map not found' });
    return null;
  }
  // A prepared map is the GM's alone; to anyone else it is not here.
  if (role !== 'GM') {
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
    if (!canReadMap(role, map.id, campaign?.currentMapId)) {
      res.status(404).json({ error: 'Not Found', message: 'Map not found' });
      return null;
    }
  }
  return map;
}

/**
 * The wall, light and fog routes below each read the map's whole list (or fog
 * grid), change it and write it back. They do so under the map's lock, the one
 * the socket edits and the token writes take, and read the list again after
 * taking it, so requests that overlap apply one after another instead of the
 * later one writing the earlier one's change away. A refusal found under the
 * lock comes back as its answer.
 */
/** A player's move past the creature's speed, thrown inside a token edit so nothing of it is kept. */
class PastSpeed extends Error {}

type LockedEdit<T> = { status: number; error: string; message: string } | { done: T };

const MAP_GONE = { status: 404, error: 'Not Found', message: 'Map not found' } as const;
const GEOMETRY = { width: true, height: true, gridSize: true } as const;

function sendRefusal(res: Response, { status, error, message }: Refusal) {
  return res.status(status).json({ error, message });
}

/**
 * GET /api/campaigns/:campaignId/maps/:id/walls
 * Return the map's wall segments array (all roles).
 */
router.get('/:id/walls', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;
    // A locked door goes to anyone but the GM as a closed one.
    return res.status(200).json({ segments: wallsSentTo(req.campaignMembership!.role, map.wallSegments) });
  } catch (error) {
    logger.error('Error fetching wall segments', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to fetch wall segments.' });
  }
});

/**
 * GET /api/campaigns/:campaignId/maps/:id/drawings
 * The map's drawings as the caller may be sent them, in drawing order: the
 * GM every one, anyone else those for everyone (all roles). A map the caller
 * may not read is answered as one that is not there.
 */
router.get('/:id/drawings', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const role = req.campaignMembership!.role;
    const map = await findMapInCampaign(campaignId, id, res, role);
    if (!map) return;
    return res.status(200).json({ drawings: await drawingsFor(id, role) });
  } catch (error) {
    logger.error('Error fetching drawings', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to fetch drawings.' });
  }
});

/** A map's areas as one member is sent them; an area that follows a token only with that token (services/mapAreas.ts followSentTo), on the map shown unless `onMapId` names another. */
async function areasSentTo(campaignId: string, mapId: string, role: string, userId?: string, onMapId?: string) {
  const areas = await areasFor(mapId, role, userId);
  const sight = role === 'GM' || !userId ? null : await followSight(campaignId, areas, { userId, role }, onMapId);
  return areas.filter((a) => followSentTo(role, userId, a, sight));
}

/**
 * GET /api/campaigns/:campaignId/maps/:id/areas
 * The map's spell areas as the caller may be sent them, oldest first: the
 * GM every one, anyone else those for everyone (all roles), one that follows a
 * token only with that token. A map the caller
 * may not read is answered as one that is not there.
 */
router.get('/:id/areas', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const role = req.campaignMembership!.role;
    const map = await findMapInCampaign(campaignId, id, res, role);
    if (!map) return;
    return res.status(200).json({ areas: await areasSentTo(campaignId, id, role, req.session?.userId) });
  } catch (error) {
    logger.error('Error fetching areas', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to fetch areas.' });
  }
});

/**
 * GET /api/campaigns/:campaignId/maps/:id/player-view?userId=
 * The GM's look at what one player or spectator is sent of any map of the
 * campaign, one not shown yet too: the map as GET /:id answers them, its
 * areas and drawings, and whether Global light applies now. Without userId,
 * a player with no token and no character.
 * shortcut: whether they have crossed to the spirit layer is judged by the map shown now; pass the map to getSpiritVisibility if a preview needs it.
 */
router.get('/:id/player-view', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const asked = req.query.userId;
    let userId: string = randomUUID();
    let role = 'PLAYER';
    if (asked !== undefined) {
      const member = typeof asked === 'string'
        ? await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId: asked, campaignId } }, select: { userId: true, role: true } })
        : null;
      if (!member || member.role === 'GM') {
        return res.status(404).json({ error: 'Not Found', message: 'No player or spectator of this campaign has that id' });
      }
      ({ userId, role } = member);
    }
    const map = await mapWithTimeOfDay(id);
    if (!map || map.campaignId !== campaignId) {
      return res.status(404).json({ error: 'Not Found', message: 'Map not found' });
    }
    const [sent, areas, drawings] = await Promise.all([
      mapAsSent(campaignId, map, userId, role),
      areasSentTo(campaignId, id, role, userId, id),
      drawingsFor(id, role),
    ]);
    return res.status(200).json({ ...sent, areas, drawings, globalLight: effectiveGlobalIllumination(map.globalIllumination, map.campaign) });
  } catch (error) {
    logger.error('Error building the player view', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to build the player view.' });
  }
});

/** The status an area refusal is answered with. */
function areaRefusalStatus(error: string): number {
  if (error === AREA_MAP_NOT_FOUND || error === AREA_NOT_FOUND) return 404;
  return (Object.values(AREA_SHARE_FULL) as string[]).includes(error) ? 409 : 400;
}

/** The GM's actor for the area service, as the socket's would be. */
const areaActor = (req: AuthenticatedRequest): AreaActor => ({
  campaignId: req.params.campaignId, userId: req.session.userId!, role: req.campaignMembership!.role,
});

/**
 * POST /api/campaigns/:campaignId/maps/:id/areas
 * Place a spell area (GM only), as the socket's area:add does: `area:added`
 * goes to each reader the area may be sent to, so one for the GM alone
 * reaches no player. Body: { area } as area:add carries it. 201 { id }.
 */
router.post('/:id/areas', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = AreaAddEventSchema.safeParse({ ...(req.body ?? {}), mapId: req.params.id });
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Invalid area';
      return res.status(areaRefusalStatus(message)).json({ error: 'Validation Error', message });
    }
    const outcome = await addArea(areaActor(req), parsed.data.mapId, parsed.data.area, parsed.data.anyway);
    if (!outcome.ok) return res.status(areaRefusalStatus(outcome.error)).json({ error: 'Refused', message: outcome.error, ...(outcome.anyway && { anyway: true }) });
    return res.status(201).json({ id: outcome.id });
  } catch (error) {
    logger.error('Error placing area', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to place the area.' });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/maps/:id/areas/:areaId
 * Erase one spell area (GM only), as area:remove does.
 */
router.delete('/:id/areas/:areaId', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = AreaRemoveEventSchema.safeParse({ mapId: req.params.id, areaId: req.params.areaId });
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? AREA_NOT_FOUND;
      return res.status(areaRefusalStatus(message)).json({ error: 'Validation Error', message });
    }
    const outcome = await removeArea(areaActor(req), parsed.data.mapId, parsed.data.areaId);
    if (!outcome.ok) return res.status(areaRefusalStatus(outcome.error)).json({ error: 'Refused', message: outcome.error });
    return res.status(200).json({ message: 'Area erased' });
  } catch (error) {
    logger.error('Error erasing area', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to erase the area.' });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/maps/:id/areas
 * Clear every spell area on the map (GM only), as area:clear does.
 */
router.delete('/:id/areas', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = AreaClearEventSchema.safeParse({ mapId: req.params.id });
    if (!parsed.success) {
      return res.status(404).json({ error: 'Not Found', message: parsed.error.issues[0]?.message ?? AREA_MAP_NOT_FOUND });
    }
    const outcome = await clearAreas(areaActor(req), parsed.data.mapId);
    if (!outcome.ok) return res.status(areaRefusalStatus(outcome.error)).json({ error: 'Refused', message: outcome.error });
    return res.status(200).json({ message: 'Areas cleared' });
  } catch (error) {
    logger.error('Error clearing areas', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to clear the areas.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/maps/:id/weather/roll
 * Random weather for the scene by climate and season (GM only). Body: { climate, season }.
 * 200 { climate, season, dice, words, weather, sceneConditions, leftOut }: nothing is stored. The GM keeps it by sending
 * `weather` and `sceneConditions` back with PUT …/maps/:id, changed or not.
 */
router.post('/:id/weather/roll', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const parsed = RollWeatherSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;
    return res.json(rollWeather(parsed.data.climate, parsed.data.season, map.sceneConditions, Math.random));
  } catch (error) {
    logger.error('Error rolling the weather', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to roll the weather.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/maps/:id/exploration/reset
 * Forget every player's explored memory of the map (GM only), as the
 * socket's exploration:reset does: its readers are sent an empty
 * `exploration:state`.
 */
router.post('/:id/exploration/reset', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    // Looked up here too, so a missing map is answered before the socket server is needed.
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;
    if (!(await resetExploration(getSocketInstance(), campaignId, id))) {
      return res.status(404).json({ error: 'Not Found', message: 'Map not found' });
    }
    return res.status(200).json({ message: 'Explored areas reset' });
  } catch (error) {
    logger.error('Error resetting explored areas', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to reset explored areas.' });
  }
});

/**
 * PUT /api/campaigns/:campaignId/maps/:id/walls
 * Replace the entire wall segments array (GM only).
 * Body: { segments: WallSegment[] }
 */
router.put('/:id/walls', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    const parsed = WallSegmentsArraySchema.safeParse(req.body.segments);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid segments' });
    }
    const next = parsed.data;
    const outcome = await withMapsLocked([id], async (tx): Promise<LockedEdit<{ before: unknown; stored: WallSegment[] }>> => {
      const fresh = await tx.map.findUnique({ where: { id }, select: { ...GEOMETRY, wallSegments: true } });
      if (!fresh) return MAP_GONE;
      if (wallOutsideMap(next, fresh, fresh.wallSegments)) {
        return { status: 400, error: 'Validation Error', message: WALL_OUTSIDE_MAP_MESSAGE };
      }
      // Arcane Lock put on a shut door locks it (services/doorLocks.ts).
      const stored = arcaneLocksApplied(storedWalls(fresh.wallSegments), next);
      await tx.map.update({ where: { id }, data: { wallSegments: toJson(stored) } });
      return { done: { before: fresh.wallSegments, stored } };
    });
    if (!('done' in outcome)) return sendRefusal(res, outcome);

    // The same events the socket wall edits send, to those who may read the
    // map; a player whose walls are as they were is told nothing.
    const { before, stored } = outcome.done;
    await tellMapReadersAs(campaignId, id, 'walls:replaced', (role) => wallsReplacedSentTo(role, id, before, stored));
    void zonesAfterWalls(getSocketInstance(), campaignId, id);
    if (wallListChangeReachesPlayers(before, stored)) resendSightAfterChange(getSocketInstance(), campaignId, id);
    await triggersAfterDoorOpened(getSocketInstance(), campaignId, id, openedDoors(storedWalls(before), stored), null);
    return res.status(200).json({ segments: stored });
  } catch (error) {
    logger.error('Error replacing wall segments', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update wall segments.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/maps/:id/walls
 * Add a single wall segment (GM only).
 * Body: WallSegment (id generated server-side if missing)
 */
router.post('/:id/walls', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    const segmentData = { ...req.body, id: req.body.id || randomUUID() };
    const parsed = WallSegmentSchema.safeParse(segmentData);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid segment' });
    }

    // Arcane Lock on a new shut door locks it (services/doorLocks.ts).
    const segment = arcaneLockApplied(undefined, parsed.data);
    const outcome = await withMapsLocked([id], async (tx): Promise<LockedEdit<number>> => {
      const fresh = await tx.map.findUnique({ where: { id }, select: { ...GEOMETRY, wallSegments: true } });
      if (!fresh) return MAP_GONE;
      // Against the map's size as it is now, as the socket add judges it: a
      // grid change landing since this route read the map moves the bound.
      if (wallOutsideMap([segment], fresh)) {
        return { status: 400, error: 'Validation Error', message: WALL_OUTSIDE_MAP_MESSAGE };
      }
      const existing = (Array.isArray(fresh.wallSegments) ? fresh.wallSegments : []) as unknown as WallSegment[];
      if (existing.length >= MAX_WALL_SEGMENTS) {
        return { status: 400, error: 'Limit Exceeded', message: TOO_MANY_WALLS_MESSAGE };
      }
      if (existing.some((w) => w.id === segment.id)) {
        return { status: 400, error: 'Validation Error', message: DUPLICATE_WALL_ID_MESSAGE };
      }
      await tx.map.update({ where: { id }, data: { wallSegments: toJson([...existing, segment]) } });
      return { done: existing.length + 1 };
    });
    if (!('done' in outcome)) return sendRefusal(res, outcome);

    await tellMapReadersAs(campaignId, id, 'wall:added', (role) => ({
      event: 'wall:added', data: { mapId: id, segment: wallSentTo(role, segment) },
    }));
    void zonesAfterWalls(getSocketInstance(), campaignId, id);
    resendSightAfterChange(getSocketInstance(), campaignId, id);
    return res.status(201).json({ segment, total: outcome.done });
  } catch (error) {
    logger.error('Error adding wall segment', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to add wall segment.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/maps/:id/walls/batch
 * Add many wall segments at once (GM only), as Mapmaker's Save adds the walls
 * of the rooms painted. Body: { segments: WallSegment[] }, each id generated
 * server-side if missing, at most MAX_WALL_SEGMENTS of them.
 *
 * Under one lock, each wall is judged in order as POST judges one, against
 * the map as it is then with the walls added before it: one too far outside
 * the map, past the map's cap, or with an id the map holds is skipped, and
 * the rest are added. The answer is 200 with both lists even when nothing
 * was added, since each refusal is about the map as it stands (which another
 * device may have changed), not about the request. A body that is not a list
 * of walls, or holds more than a map can, is refused whole.
 */
router.post('/:id/walls/batch', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    const body: unknown = req.body.segments;
    if (!Array.isArray(body)) {
      return res.status(400).json({ error: 'Validation Error', message: 'segments must be a list of wall segments' });
    }
    const list: unknown[] = body;
    if (list.length > MAX_WALL_SEGMENTS) {
      return res.status(400).json({ error: 'Validation Error', message: TOO_MANY_WALLS_MESSAGE });
    }
    const segments: WallSegment[] = [];
    for (const [index, item] of list.entries()) {
      const withId: unknown = item !== null && typeof item === 'object' && !Array.isArray(item)
        ? { ...item, id: ('id' in item && item.id) || randomUUID() }
        : item;
      const parsed = WallSegmentSchema.safeParse(withId);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Validation Error', message: `Wall ${index}: ${parsed.error.issues[0]?.message ?? 'Invalid segment'}` });
      }
      segments.push(arcaneLockApplied(undefined, parsed.data));
    }

    const outcome = await withMapsLocked([id], async (tx): Promise<LockedEdit<{ before: WallSegment[]; after: WallSegment[]; added: WallSegment[]; skipped: SkippedWall[] }>> => {
      const fresh = await tx.map.findUnique({ where: { id }, select: { ...GEOMETRY, wallSegments: true } });
      if (!fresh) return MAP_GONE;
      const before = (Array.isArray(fresh.wallSegments) ? fresh.wallSegments : []) as unknown as WallSegment[];
      const after = [...before];
      const ids = new Set(before.map((w) => w.id));
      const added: WallSegment[] = [];
      const skipped: SkippedWall[] = [];
      segments.forEach((segment, index) => {
        // The order POST checks in, so a wall gets the answer it would alone.
        if (wallOutsideMap([segment], fresh)) skipped.push({ index, reason: WALL_OUTSIDE_MAP_MESSAGE });
        else if (after.length >= MAX_WALL_SEGMENTS) skipped.push({ index, reason: TOO_MANY_WALLS_MESSAGE });
        else if (ids.has(segment.id)) skipped.push({ index, reason: DUPLICATE_WALL_ID_MESSAGE });
        else {
          after.push(segment);
          ids.add(segment.id);
          added.push(segment);
        }
      });
      if (added.length > 0) await tx.map.update({ where: { id }, data: { wallSegments: toJson(after) } });
      return { done: { before, after, added, skipped } };
    });
    if (!('done' in outcome)) return sendRefusal(res, outcome);

    const { before, after, added, skipped } = outcome.done;
    if (added.length > 0) {
      // One event for the whole batch, the one a replaced list sends.
      // TODO(play): this whole list is sent after the lock is released, as
      // every wall write's event is, so a door toggle or another device's add
      // committed in between can reach a page first and then be overwritten
      // there by this older list until a reload. Per-wall adds did not depend
      // on order; a full list does. Right: build and send the event under the
      // lock, or give the stored list a version a page can compare and refuse
      // an older list by.
      await tellMapReadersAs(campaignId, id, 'walls:replaced', (role) => wallsReplacedSentTo(role, id, before, after));
      void zonesAfterWalls(getSocketInstance(), campaignId, id);
      resendSightAfterChange(getSocketInstance(), campaignId, id);
    }
    const answer: WallsAdded = { added, skipped, total: after.length };
    return res.status(200).json(answer);
  } catch (error) {
    logger.error('Error adding wall segments', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to add wall segments.' });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/maps/:id/walls/:sid
 * Remove a wall segment by id (GM only).
 */
router.delete('/:id/walls/:sid', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id, sid } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    const outcome = await withMapsLocked([id], async (tx): Promise<LockedEdit<null>> => {
      const fresh = await tx.map.findUnique({ where: { id }, select: { wallSegments: true } });
      if (!fresh) return MAP_GONE;
      const existing = (Array.isArray(fresh.wallSegments) ? fresh.wallSegments : []) as unknown as WallSegment[];
      const filtered = existing.filter((s) => s.id !== sid);
      if (filtered.length === existing.length) {
        return { status: 404, error: 'Not Found', message: 'Wall segment not found' };
      }
      await tx.map.update({ where: { id }, data: { wallSegments: toJson(filtered) } });
      return { done: null };
    });
    if (!('done' in outcome)) return sendRefusal(res, outcome);

    await tellMapReaders(campaignId, id, 'wall:removed', { mapId: id, segmentId: sid });
    void zonesAfterWalls(getSocketInstance(), campaignId, id);
    resendSightAfterChange(getSocketInstance(), campaignId, id);
    return res.status(200).json({ message: 'Wall segment deleted' });
  } catch (error) {
    logger.error('Error deleting wall segment', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to delete wall segment.' });
  }
});

/**
 * PATCH /api/campaigns/:campaignId/maps/:id/walls/:sid
 * Update a single wall segment's type (GM only) — e.g., toggle door open/closed.
 * Body: { type: WallType }
 */
router.patch('/:id/walls/:sid', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id, sid } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    // The types every other wall path accepts, locked doors included.
    const validTypes = WallSegmentSchema.shape.type.options;
    const type = WallSegmentSchema.shape.type.safeParse(req.body.type);
    if (!type.success) {
      return res.status(400).json({ error: 'Validation Error', message: `type must be one of: ${validTypes.join(', ')}` });
    }

    const outcome = await withMapsLocked([id], async (tx): Promise<LockedEdit<{ before: WallSegment; after: WallSegment }>> => {
      const fresh = await tx.map.findUnique({ where: { id }, select: { wallSegments: true } });
      if (!fresh) return MAP_GONE;
      const existing = (Array.isArray(fresh.wallSegments) ? fresh.wallSegments : []) as unknown as WallSegment[];
      const segIndex = existing.findIndex((s) => s.id === sid);
      if (segIndex === -1) {
        return { status: 404, error: 'Not Found', message: 'Wall segment not found' };
      }
      const before = existing[segIndex];
      existing[segIndex] = freed(structureSettled({ ...before, type: type.data }));
      await tx.map.update({ where: { id }, data: { wallSegments: toJson(existing) } });
      return { done: { before, after: existing[segIndex] } };
    });
    if (!('done' in outcome)) return sendRefusal(res, outcome);

    // A player whose copy is unchanged, as a closed door locked or unlocked
    // is, is told nothing, and is not sent the map again.
    const { before, after } = outcome.done;
    await tellMapReadersAs(campaignId, id, 'wall:updated', (role) => wallChangeSentTo(role, id, before, after));
    void zonesAfterWalls(getSocketInstance(), campaignId, id);
    if (wallChangeReachesPlayers(before, after)) resendSightAfterChange(getSocketInstance(), campaignId, id);
    await triggersAfterDoorOpened(getSocketInstance(), campaignId, id, openedDoors([before], [after]), null);
    return res.status(200).json({ segment: after });
  } catch (error) {
    logger.error('Error updating wall segment', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update wall segment.' });
  }
});

// ============================================================
// LIGHT SOURCE ENDPOINTS
// ============================================================

/**
 * GET /api/campaigns/:campaignId/maps/:id/lights
 * Return the map's light sources array (all campaign members).
 */
router.get('/:id/lights', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;
    // A light that is off goes to the GM alone.
    return res.status(200).json({ lights: lightsSentTo(req.campaignMembership!.role, map.lights) });
  } catch (error) {
    logger.error('Error fetching light sources:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to fetch light sources.' });
  }
});

/**
 * PUT /api/campaigns/:campaignId/maps/:id/lights
 * Replace the entire light sources array (GM only).
 * Body: { lights: LightSource[] }
 */
router.put('/:id/lights', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    const parsed = LightSourcesArraySchema.safeParse(req.body.lights);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid lights array' });
    }
    const next = parsed.data;
    const outcome = await withMapsLocked([id], async (tx): Promise<LockedEdit<unknown>> => {
      const fresh = await tx.map.findUnique({ where: { id }, select: { ...GEOMETRY, lights: true } });
      if (!fresh) return MAP_GONE;
      if (lightOutsideMap(next, fresh, fresh.lights)) {
        return { status: 400, error: 'Validation Error', message: LIGHT_OUTSIDE_MAP_MESSAGE };
      }
      await tx.map.update({ where: { id }, data: { lights: toJson(next) } });
      return { done: fresh.lights };
    });
    if (!('done' in outcome)) return sendRefusal(res, outcome);

    // A player whose lights that are on are as they were is told nothing.
    const before = outcome.done;
    await tellMapReadersAs(campaignId, id, 'lights:replaced', (role) => lightsReplacedSentTo(role, id, before, next));
    if (lightListChangeReachesPlayers(before, next)) resendSightAfterChange(getSocketInstance(), campaignId, id);
    return res.status(200).json({ lights: next });
  } catch (error) {
    logger.error('Error replacing light sources:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update light sources.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/maps/:id/lights
 * Add a single light source (GM only).
 * Body: LightSource (id generated server-side if missing)
 */
router.post('/:id/lights', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    const lightData = { ...req.body, id: req.body.id || randomUUID() };
    const parsed = LightSourceSchema.safeParse(lightData);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid light source' });
    }

    const added = parsed.data;
    const outcome = await withMapsLocked([id], async (tx): Promise<LockedEdit<number>> => {
      const fresh = await tx.map.findUnique({ where: { id }, select: { ...GEOMETRY, lights: true } });
      if (!fresh) return MAP_GONE;
      // Against the map's size as it is now, as the socket add judges it.
      if (lightOutsideMap([added], fresh)) {
        return { status: 400, error: 'Validation Error', message: LIGHT_OUTSIDE_MAP_MESSAGE };
      }
      const existing = (Array.isArray(fresh.lights) ? fresh.lights : []) as unknown as LightSource[];
      if (existing.length >= MAX_LIGHT_SOURCES) {
        return { status: 400, error: 'Limit Exceeded', message: TOO_MANY_LIGHTS_MESSAGE };
      }
      if (existing.some((l) => l.id === added.id)) {
        return { status: 400, error: 'Validation Error', message: DUPLICATE_LIGHT_ID_MESSAGE };
      }
      await tx.map.update({ where: { id }, data: { lights: toJson([...existing, added]) } });
      return { done: existing.length + 1 };
    });
    if (!('done' in outcome)) return sendRefusal(res, outcome);

    // A light that is off goes to the GM alone, and players are not sent the
    // map again for it.
    await tellMapReadersAs(campaignId, id, 'light:added', (role) =>
      role === 'GM' || lightReachesPlayers(added) ? { event: 'light:added', data: { mapId: id, light: added } } : null
    );
    if (lightReachesPlayers(added)) resendSightAfterChange(getSocketInstance(), campaignId, id);
    return res.status(201).json({ light: added, total: outcome.done });
  } catch (error) {
    logger.error('Error adding light source:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to add light source.' });
  }
});

/**
 * PATCH /api/campaigns/:campaignId/maps/:id/lights/:lightId
 * Update a single light source (GM only).
 * Body: Partial<LightSource> (at least one field required)
 */
router.patch('/:id/lights/:lightId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id, lightId } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    const parsed = LightSourceUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid update data' });
    }

    const patch = parsed.data;
    let before: LightSource | undefined;
    const outcome = await withMapsLocked([id], async (tx): Promise<LockedEdit<LightSource>> => {
      const fresh = await tx.map.findUnique({ where: { id }, select: { ...GEOMETRY, lights: true } });
      if (!fresh) return MAP_GONE;
      const existing = (Array.isArray(fresh.lights) ? fresh.lights : []) as unknown as LightSource[];
      const idx = existing.findIndex((l) => l.id === lightId);
      before = existing[idx];
      if (idx === -1) {
        return { status: 404, error: 'Not Found', message: 'Light source not found' };
      }

      const merged = { ...existing[idx], ...patch };
      // The radii are checked against each other as they will be stored, not
      // as the patch sends them: a dim radius alone, under the stored bright
      // one, used to be saved and then made every save of the whole list fail.
      // Only when the patch changes a radius, so a light stored before this
      // check can still be switched on and off.
      const radiusChanged = patch.brightRadius !== undefined || patch.dimRadius !== undefined;
      if (radiusChanged && !(merged.dimRadius >= merged.brightRadius)) {
        return { status: 400, error: 'Validation Error', message: 'dimRadius must be >= brightRadius' };
      }
      if (lightOutsideMap([merged], fresh, [existing[idx]])) {
        return { status: 400, error: 'Validation Error', message: LIGHT_OUTSIDE_MAP_MESSAGE };
      }
      existing[idx] = merged;
      await tx.map.update({ where: { id }, data: { lights: toJson(existing) } });
      return { done: merged };
    });
    if (!('done' in outcome)) return sendRefusal(res, outcome);

    // Anyone but the GM has only the lights that are on, so a light that
    // stays off is neither sent to them nor followed by the map.
    const after = outcome.done;
    const was = before ?? after;
    await tellMapReadersAs(campaignId, id, 'light:updated', (role) => lightChangeSentTo(role, id, was, after));
    if (lightChangeReachesPlayers(was, after)) resendSightAfterChange(getSocketInstance(), campaignId, id);
    return res.status(200).json({ light: outcome.done });
  } catch (error) {
    logger.error('Error updating light source:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update light source.' });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/maps/:id/lights/:lightId
 * Remove a light source by id (GM only).
 */
router.delete('/:id/lights/:lightId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id, lightId } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    const outcome = await withMapsLocked([id], async (tx): Promise<LockedEdit<LightSource>> => {
      const fresh = await tx.map.findUnique({ where: { id }, select: { lights: true } });
      if (!fresh) return MAP_GONE;
      const existing = (Array.isArray(fresh.lights) ? fresh.lights : []) as unknown as LightSource[];
      const removed = existing.find((l) => l.id === lightId);
      if (!removed) {
        return { status: 404, error: 'Not Found', message: 'Light source not found' };
      }
      await tx.map.update({ where: { id }, data: { lights: toJson(existing.filter((l) => l.id !== lightId)) } });
      return { done: removed };
    });
    if (!('done' in outcome)) return sendRefusal(res, outcome);

    // A light that was off was the GM's alone, so its going is too.
    const removed = outcome.done;
    await tellMapReadersAs(campaignId, id, 'light:removed', (role) => lightRemovalSentTo(role, id, lightId, removed));
    if (lightReachesPlayers(removed)) resendSightAfterChange(getSocketInstance(), campaignId, id);
    return res.status(200).json({ message: 'Light source deleted' });
  } catch (error) {
    logger.error('Error deleting light source:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to delete light source.' });
  }
});

// ============================================================
// FOG OF WAR ENDPOINTS// ============================================================

/**
 * GET /api/campaigns/:campaignId/maps/:id/fog
 * Return full FogState for this map (GM only).
 */
router.get('/:id/fog', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    const fog = loadFogState(map, map.fogData as FogState | null);
    return res.status(200).json({ fogState: fog });
  } catch (error) {
    if (error instanceof FogTooLargeError) {
      return res.status(409).json({ error: 'Conflict', message: error.message });
    }
    logger.error('Error fetching fog state', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to fetch fog state.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/maps/:id/fog/operation
 * Apply a FogOperation to the fog state (GM only).
 * Body: FogOperation
 * Returns the updated FogState.
 */
router.post('/:id/fog/operation', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    const parsed = FogOperationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid fog operation' });
    }

    const op = parsed.data;
    const outcome = await writeThenSend(id, async (tx): Promise<LockedEdit<{ fog: FogState; change: FogChange }>> => {
      const fresh = await tx.map.findUnique({ where: { id }, select: { ...GRID_FRAME_SELECT, fogEnabled: true, fogData: true } });
      if (!fresh) return MAP_GONE;
      // The map's flag is the single source of truth, here as on the socket.
      if (!fresh.fogEnabled) {
        return { status: 409, error: 'Conflict', message: 'Fog of war is off for this map' };
      }
      const fog: FogState = loadFogState(fresh, fresh.fogData as FogState | null);
      const before = { ...fresh, fogData: { ...fog, revealed: [...fog.revealed] } };
      applyWsFogOperation(fog, op);
      await tx.map.update({ where: { id }, data: { fogData: toJson(fog) } });
      return { done: { fog, change: await fogChange(tx, id, before) } };
    }, async (written, turn) => {
      // Same broadcast as the socket path, so a reveal made here reaches the
      // table at once. No socket server (some tests) means nobody to tell.
      if ('done' in written) await bestEffort('fog:cells', async () => sendFogChange(getSocketInstance(), campaignId, id, written.done.fog, written.done.change, turn));
    });
    if (!('done' in outcome)) return sendRefusal(res, outcome);
    const { fog, change } = outcome.done;

    await bestEffort('what follows a change of the fog', async () => afterFogChange(getSocketInstance(), campaignId, id, change));

    return res.status(200).json({ fogState: fog });
  } catch (error) {
    if (error instanceof FogTooLargeError) {
      return res.status(409).json({ error: 'Conflict', message: error.message });
    }
    logger.error('Error applying fog operation', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to apply fog operation.' });
  }
});

/**
 * PUT /api/campaigns/:campaignId/maps/:id/lighting
 * Toggle dynamic lighting enabled/disabled (GM only).
 * Body: { enabled: boolean }
 */
router.put('/:id/lighting', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, id } = req.params;
    const map = await findMapInCampaign(campaignId, id, res, req.campaignMembership!.role);
    if (!map) return;

    if (typeof req.body.enabled !== 'boolean') {
      return res.status(400).json({ error: 'Validation Error', message: 'enabled must be a boolean' });
    }

    const updated = await prisma.map.update({
      where: { id },
      data: { lightingEnabled: req.body.enabled },
    });

    // Broadcast to all clients in this campaign so they don't need to reload
    try {
      await tellMapReaders(campaignId, id, 'map:settings:updated', mapSettingsSent(updated));
    } catch {
      // Socket may not be initialized in tests — log and continue
    }

    // See PUT /:id: a lighting change alters which tokens players are sent,
    // and only the map the table is on is anyone's canvas.
    if (updated.lightingEnabled !== map.lightingEnabled) {
      await resendIfCurrent(campaignId, updated);
    }

    return res.status(200).json({ lightingEnabled: updated.lightingEnabled });
  } catch (error) {
    logger.error('Error updating lighting setting', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update lighting setting.' });
  }
});

export default router;

