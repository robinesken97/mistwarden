// Modified for Mistwarden on 2026-12-04: campaign archives are exported as .mistwarden; .cozyvtt still imports.
import { AT_ZERO } from '../services/bindingConditions';
import { ASLEEP } from '../services/nightWatch';
import { dawnAfter, heldDates, releaseClock, sendCalendar } from '../services/calendar';
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { AuthenticatedRequest, NOT_A_MEMBER_MESSAGE } from '../middleware/rbac';
import { authenticated, campaignMember, campaignGM, adminOnly, campaignCreator } from '../middleware/compose';
import { prisma } from '../config/database';
import { canDeleteCampaign, canTransferGM, canReadMap } from '../services/permissions';
import { getSpiritVisibility, MAP_SELECT_SENT_TO_EVERYONE } from '../utils/spirit-layer';
import { captureGameState, getNextSessionNumber, withSessionsHeld, openSession } from '../services/sessionState';
import { announceSessionEnded, closeSession } from '../services/sessionEnd';
import { closeUnanswered } from '../services/unansweredCards';
import { resendInitiative } from '../websocket/handlers/initiative';
import { startingTables } from '../services/optionalPrompts';
import { bestEffort, sendSystemMessage, broadcastToUser, broadcastToCampaign, applyRoleToLiveSockets, clearDeletedCampaignFromLiveSockets, announceRosterChange, getSocketInstance, LEFT_MESSAGE, emitCharacterUpdated } from '../websocket/utils';
import { characterForReader } from '../utils/gmNotes';
import { takeMemberOut, tellTableMemberLeft, type LeftBehind, type TakeOutRefusal } from '../services/campaignMembers';
import { broadcastMapData } from '../websocket/shared';
import { clearStealth } from '../services/stealth';
import { forgetSteps } from '../services/tableUndo';
import { forgetChases } from '../services/chaseState';
import { afterEncounterSettings, clearEncounters } from '../services/encounters';
import { clearRollRequests } from '../services/rollRequests';
import { clearRestOffers } from '../services/restOffers';
import { clearEventPrompts } from '../services/eventPrompts';
import { closeRollProposals } from '../services/deathSaveProposals';
import { deathSavesMode } from '../utils/rules/hitPoints';
import { clearState as clearCombatState, getState as getCombatState } from '../websocket/initiativeState';
import { isSmtpConfigured, sendCampaignInvitationEmail } from '../services/email';
import { DEFAULT_VIBE_SETTINGS } from '../utils/vibe-presets';
import { issueMessages } from '../validators/issueMessages';
import { announceVibeSave, saveVibeSettings, vibeAudioRefusal, switchVibe } from '../services/vibeSave';
import { vibeSettingsFor } from '../services/nowPlaying';
import { setCampaignAmbientAudio } from '../services/atmosphereAudio';
import { setSceneWeather } from '../services/sceneWeather';
import { WEATHER_NAMES } from '../utils/weather';
import { sendChatMessage } from '../services/chat';
import { rollForMember } from '../services/dice';
import {
  addCombatant, removeCombatant, setInitiative, rollInitiative, reorderCombatants, startCombat, nextTurn, endCombat,
  initiativeForGM, type InitiativeActor, type InitiativeOutcome,
} from '../services/initiative';
import { ChatMessageSchema, CHAT_CONTENT_REFUSAL } from '../validators/chat';
import { DiceRollSchema } from '../validators/dice';
import { InitiativePassSchema } from '../validators/initiative';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { prepareCampaignExport, ExportTooLargeError, type PreparedExport } from '../services/campaignExporter';
import { CAMPAIGN_ARCHIVE_MAX_BYTES, megabytes } from '../utils/campaignArchiveSize';
import { previewCampaignImport, importCampaign, importTempDirectory, IMPORT_FAILED_MESSAGE } from '../services/campaignImporter';
import { ArchiveRefusedError } from '../utils/archive';
import { CreateCampaignSchema, UpdateCampaignSchema, TransferGMSchema, CampaignInviteSchema, InviteLinkSchema, VibeSettingsSchema, defaultContentPolicy, defaultInspirationEffect, type InspirationEffect } from '../validators/campaigns';
import { CreatePersonalNoteSchema, UpdatePersonalNoteSchema, MAX_NOTES_PER_CAMPAIGN } from '../validators/personalNotes';
import { FolderOrderSchema } from '../validators/folders';
import { inFolderOrder, noteSiblings, orderedFolders, placement } from '../utils/folders';
import { UpdateSessionNotesSchema, EndSessionSchema } from '../validators/sessionNotes';
import { listLeftCampaigns, getLeftCampaign, getLeftCampaignNote, getLeftCampaignNotes } from './leftCampaigns';
import { downloadFailed, sendNotes } from '../services/notesDownload';
import { leftNotesDownloadLimiter } from '../middleware/leftNotesDownloadLimiter';
import { CampaignRole, Prisma, type GameSystem } from '@prisma/client';
import { normaliseRole } from '../legacy/gameSystemAliases';
import { sheetAsRead } from '../legacy/sheetConversion';
import { errorMessage } from '../utils/errors';
import { inBackground } from '../utils/backgroundWork';
import { inSerializableTransaction } from '../utils/serializable';
import { byShownAt, seenSince } from '../utils/shownAt';
import { takeOffShownLists } from '../utils/documentViewers';
import { toJson, readJsonObject } from '../utils/prisma-json';
import { characterSheets } from '../services/sides';
import { hitPointsSent, membershipForReader, readableSheetIds, sheetReadRule } from '../services/sheetHp';
import { isInspirationDie, readGrantedDice } from '../utils/rules/fifthEdition';
import { classIcon } from '../utils/tokenIcons';
import { classesOf } from '../utils/sheetClasses';
import { historyFrom, messagesSince, messagesVisibleTo, rollsSince, rollsVisibleTo } from '../utils/logVisibility';
import logger from '../utils/logger';
import { extractAssetId, normalizeAssetUrl } from '../utils/asset-urls';
import { encodeMessageCursor, decodeMessageCursor } from '../utils/messageCursor';
import { MULTIPART_FIELD_LIMITS, MULTIPART_NAME_CHARSET } from '../utils/multipartLimits';
import { invitationEmailLimiter } from '../middleware/invitationEmailLimiter';
import { countWaiting, createInviteLink, endInviteLink, linkMayCreateAccount, readInviteLink, withdrawInvitation } from '../services/inviteLinks';
import { getSystemSettings } from '../services/systemSettings';
import { MAX_DISPLAY_NAME_LENGTH } from '../validators/users';
import { INVITE_SEARCH_MIN_LENGTH, INVITE_SEARCH_MAX_RESULTS } from '../validators/inviteSearchLimits';
import { escapeLikePattern } from '../utils/likePattern';
import { standingInvitation, isStanding } from '../utils/invitationState';
import { CAMPAIGN_LIMITS } from '../validators/campaignLimits';
import { MAX_CHAT_HISTORY_PAGE } from '../validators/chatLimits';
import { downloadOnly } from '../middleware/downloadOnly';
import { refuseNulCharacters } from '../middleware/nulCharacter';
import {
  campaignPreviewLimiter,
  campaignImportLimiter,
  campaignExportLimiter,
  oneCampaignArchiveAtATime,
  whileHoldingArchiveSlot,
} from '../middleware/campaignArchiveLimits';
import { randomUUID } from 'crypto';
import path from 'path';
import fsp from 'fs/promises';
import { nameStandIn, resendTable, standInView, syncStandIns, takeBackCharacter } from '../services/standIn';
import { standInOf } from '../utils/standIns';
import { PLAYER_COLORS } from '../utils/memberColors';
import { lockMemberColors } from '../services/memberColor';
import { resendAreas } from '../services/mapAreas';
import { openPracticeCampaign, PRACTICE_MOMENTS, resetPracticeCampaign, seedPracticeTable, setPracticeMoment } from '../services/practiceCampaign';
import { practiceCampaignLimiter } from '../middleware/practiceCampaignLimiter';
import { currentMapChanged } from '../websocket/handlers/drawings';
import { zonesAfterAreaRule, zonesAfterMembers } from '../services/areaZones';
import { combatRollsKeptFrom, oneAtATime } from '../services/combatEvents';
import { campaignLogPage, createdBefore, messageAsSent, rollsAsSent, MESSAGE_INCLUDE, ROLL_INCLUDE } from '../services/campaignLog';
import { addToMemberCharacters, removeFromMemberCharacters } from '../utils/memberCharacters';
const router = Router();

/**
 * What a campaign member's account carries wherever a membership is sent:
 * the roster, the campaign fetch, the members list and a role change. Never
 * the email address: these go to every member, and a GM must not be able to
 * collect the addresses of the people at their table.
 */
export const MEMBER_USER_SELECT = { id: true, displayName: true, avatarUrl: true } as const satisfies Prisma.UserSelect;

// ── Import file upload ──────────────────────────────────────────────────────
// A campaign archive is written to disk and read from there, never held in
// memory: the backend shares a few hundred megabytes between every table, and
// an archive may be 500 MB. The folder sits in the uploads volume, beside the
// asset uploads' own temp folder, and is made the first time it is needed.
// The importer stages the files it unpacks in the same folder.
const IMPORT_TEMP_DIR = importTempDirectory();
/** An archive or staging folder older than this was left by a backend that stopped mid-import. */
const STALE_IMPORT_MS = 24 * 60 * 60 * 1000;

/** Remove archives and staging folders a stopped backend left behind. Best effort: a failure here stops no import. */
async function removeStaleImports(): Promise<void> {
  try {
    const now = Date.now();
    for (const name of await fsp.readdir(IMPORT_TEMP_DIR)) {
      const file = path.join(IMPORT_TEMP_DIR, name);
      const stats = await fsp.stat(file).catch(() => null);
      if (stats && now - stats.mtimeMs > STALE_IMPORT_MS) await fsp.rm(file, { recursive: true, force: true });
    }
  } catch (error) {
    logger.warn('Could not clear old campaign import files', { error: errorMessage(error) });
  }
}

const importUpload = multer({
  ...MULTIPART_NAME_CHARSET,
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fsp
        .mkdir(IMPORT_TEMP_DIR, { recursive: true })
        .then(() => {
          void removeStaleImports();
          cb(null, IMPORT_TEMP_DIR);
        })
        .catch((err: Error) => cb(err, IMPORT_TEMP_DIR));
    },
    filename: (_req, _file, cb) => cb(null, `${randomUUID()}.mistwarden`),
  }),
  limits: { fileSize: CAMPAIGN_ARCHIVE_MAX_BYTES, files: 1, ...MULTIPART_FIELD_LIMITS },
  fileFilter: (_req, file, cb) => {
    // A ZIP type, or the archive's extension: .mistwarden, or .cozyvtt from before the rename
    const allowed = [
      'application/zip',
      'application/x-zip-compressed',
      'application/octet-stream',
    ];
    if (allowed.includes(file.mimetype) || ['.mistwarden', '.cozyvtt'].some((ext) => file.originalname.endsWith(ext))) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only .mistwarden and .cozyvtt archives are accepted.'));
    }
  },
});

/** Remove an uploaded archive once its request is done with it. */
async function removeUploadedArchive(file: Express.Multer.File | undefined): Promise<void> {
  if (file?.path) await fsp.rm(file.path, { force: true }).catch(() => undefined);
}

// ── Session steps ───────────────────────────────────────────────────────────
// A step that cannot go ahead returns one of these from inside
// `withSessionsHeld`, and the route answers with it once the hold is let go.
interface SessionRefusal { refused: 400 | 404; message: string }

function sessionRefusal(refused: 400 | 404, message: string): SessionRefusal {
  return { refused, message };
}

function sendSessionRefusal(res: Response, { refused, message }: SessionRefusal) {
  return res.status(refused).json({ error: refused === 404 ? 'Not Found' : 'Bad Request', message });
}

/**
 * Campaign Routes
 * Campaign Endpoints
 */

/**
 * GET /api/campaigns/left, /left/:campaignId, /left/:campaignId/notes and
 * /left/:campaignId/notes/:noteId
 * The caller's notes and dice macros from campaigns they have left (see
 * routes/leftCampaigns.ts). Before the /:campaignId routes below, which would
 * read "left" as a campaign id.
 */
router.get('/left', authenticated, listLeftCampaigns);
router.get('/left/:campaignId', authenticated, getLeftCampaign);
router.get('/left/:campaignId/notes', authenticated, leftNotesDownloadLimiter, getLeftCampaignNotes);
router.get('/left/:campaignId/notes/:noteId', authenticated, getLeftCampaignNote);

/**
 * The picture of each campaign's current scene (Mistwarden), by the scene's
 * id: its thumbnail where it has one, else the picture. A thumbnail is read
 * by the same rule as its picture (serveThumbnail).
 */
async function scenePictures(mapIds: (string | null)[]): Promise<Map<string, string>> {
  const ids = mapIds.filter((id): id is string => id !== null);
  if (ids.length === 0) return new Map();
  const maps = await prisma.map.findMany({ where: { id: { in: ids } }, select: { id: true, imageUrl: true } });
  const pictured = await prisma.asset.findMany({
    where: { id: { in: maps.flatMap((m) => extractAssetId(m.imageUrl) ?? []) }, type: 'MAP', thumbnailPath: { not: null } },
    select: { id: true },
  });
  const thumbed = new Set(pictured.map((a) => a.id));
  return new Map(maps.flatMap((m) => {
    const assetId = extractAssetId(m.imageUrl);
    const version = m.imageUrl?.match(/\?.*$/)?.[0] ?? '';
    const address = assetId && thumbed.has(assetId) ? `/api/assets/maps/${assetId}/thumbnail${version}` : normalizeAssetUrl(m.imageUrl, 'maps');
    return address ? [[m.id, address] as const] : [];
  }));
}

/**
 * GET /api/campaigns
 * Get all campaigns the user is a member of
 * Requires: Authentication
 */
router.get('/', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;

    // Find all campaigns where user is a member.
    // SECURITY: Do NOT include `email` in any nested user select — these
    // payloads are returned to non-admin users who can see their fellow
    // members. Emails are PII and only the owner of an account (via
    // /auth/me) or platform admins should ever receive them. Same rule
    // applies to every other endpoint in this file that embeds users.
    const memberships = await prisma.campaignMembership.findMany({
      where: { userId },
      include: {
        campaign: {
          include: {
            owner: {
              select: {
                id: true,
                displayName: true,
                avatarUrl: true,
              },
            },
            memberships: {
              include: {
                user: { select: MEMBER_USER_SELECT },
              },
            },
          },
        },
      },
    });

    // Another member's NPC sheet ids go to the GM alone (services/sheetHp.ts): per campaign, the ids this member reads.
    const readable = new Map(await Promise.all(memberships.map(async (m) => [m.campaignId, await readableSheetIds(m.campaignId, { userId, role: m.role })] as const)));
    // The GM's alone, for the dashboard's tile: a player must not see a map without its fog.
    const scenes = await scenePictures(memberships.filter((m) => m.role === 'GM').map((m) => m.campaign.currentMapId));
    const held = await heldDates(memberships.filter((m) => m.role !== 'GM').map((m) => m.campaignId));
    const campaigns = memberships.map((m) => ({
      ...m.campaign,
      ...(held.has(m.campaignId) && { calendar: held.get(m.campaignId) }),
      vibeSettings: vibeSettingsFor(m.campaign.vibeSettings, m.role === 'GM'),
      memberships: m.campaign.memberships.map((other) => membershipForReader(other, { userId, role: m.role }, readable.get(m.campaignId))),
      ...(m.role === 'GM' && m.campaign.currentMapId && { currentMapImageUrl: scenes.get(m.campaign.currentMapId) }),
      userRole: m.role,
      characterIds: m.characterIds,
    }));

    return res.status(200).json({ campaigns });
  } catch (error) {
    logger.error('Error fetching campaigns', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch campaigns.',
    });
  }
});

/**
 * POST /api/campaigns
 * Create a new campaign
 * Requires: Authentication
 * Note: Creator automatically becomes campaign owner and GM
 */
router.post('/', campaignCreator, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;

    const parsed = CreateCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid campaign data',
      });
    }
    const { name, description, gameSystem, edition, rules, contentPolicy } = parsed.data;

    // Create campaign with default vibe settings and optional gameSystem
    const campaign = await prisma.campaign.create({
      data: {
        name,
        description: description || '',
        ownerId: userId,
        vibeSettings: toJson(DEFAULT_VIBE_SETTINGS),
        gameSystem: gameSystem || null,
        edition: edition ?? '2014',
        contentPolicy: contentPolicy ?? defaultContentPolicy(edition ?? '2014'),
        // SRD 5.1: inspiration gives advantage, chosen before the roll; the 2024 rules reroll (frontend utils/inspiration.ts RULES_PRESETS).
        inspirationEffect: defaultInspirationEffect(edition),
        ...(rules ? { rules } : {}),
      },
    });

    // Automatically add creator as GM
    await prisma.campaignMembership.create({
      data: {
        userId,
        campaignId: campaign.id,
        role: 'GM',
        characterIds: [],
        color: PLAYER_COLORS[0],
      },
    });

    // Fetch campaign with memberships to return complete data.
    // SECURITY: see note in GET /api/campaigns — never embed `email` in
    // member-facing payloads.
    const campaignWithMemberships = await prisma.campaign.findUnique({
      where: { id: campaign.id },
      include: {
        memberships: {
          include: {
            user: { select: MEMBER_USER_SELECT },
          },
        },
      },
    });

    return res.status(201).json({
      message: 'Campaign created successfully',
      campaign: campaignWithMemberships,
    });
  } catch (error) {
    logger.error('Error creating campaign', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to create campaign.',
    });
  }
});

/**
 * POST /api/campaigns/practice
 * Open the caller's practice campaign (services/practiceCampaign.ts): the one
 * they run as GM, 200, or a new one, 201. One per user.
 * Requires: Authentication
 */
router.post('/practice', authenticated, practiceCampaignLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, created } = await openPracticeCampaign(req.session.userId!);
    if (created) {
      try {
        await seedPracticeTable(getSocketInstance(), campaignId, req.session.userId!);
      } catch (err) {
        logger.warn('Practice campaign made, but its table not set', { err, campaignId });
      }
    }
    // SECURITY: see note in GET /api/campaigns — never embed `email` in member-facing payloads.
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      include: { memberships: { include: { user: { select: MEMBER_USER_SELECT } } } },
    });
    return res.status(created ? 201 : 200).json({
      message: created ? 'Practice campaign created' : 'Practice campaign found',
      campaign,
    });
  } catch (error) {
    logger.error('Error opening the practice campaign', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to open the practice campaign.' });
  }
});

/** Two pages that put the practice table back at once: the second waits, so each finds it whole. */
const practiceLock = (campaignId: string) => `practice-table:${campaignId}`;

/**
 * POST /api/campaigns/:campaignId/practice/reset
 * Put a practice campaign back as it was made. Any other campaign is
 * refused with 409 and left as it is.
 * Requires: Campaign GM role
 */
router.post('/:campaignId/practice/reset', campaignGM, practiceCampaignLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const outcome = await oneAtATime(practiceLock(campaignId), () => resetPracticeCampaign(campaignId, req.session.userId!));
    if (!outcome.reset) {
      return outcome.reason === 'not-found'
        ? res.status(404).json({ error: 'Not Found', message: 'Campaign not found' })
        : res.status(409).json({ error: 'Conflict', message: 'Only a practice campaign can be reset' });
    }

    // The live half: the order in memory goes, and every page goes onto the
    // new map, its dice log cleared; then the order, chat and dice log are
    // set again. Best effort; the reset is saved.
    clearCombatState(campaignId);
    currentMapChanged(campaignId);
    await afterEncounterSettings(campaignId);
    await syncStandIns(campaignId);
    try {
      const map = await prisma.map.findUnique({ where: { id: outcome.mapId } });
      if (map) await broadcastMapData(getSocketInstance(), campaignId, map);
      broadcastToCampaign(campaignId, 'gallery.changed', { campaignId });
      // The vibe and its periods are set again too; the weather comes with the map.
      const atmosphere = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { vibeSettings: true, currentVibe: true } });
      if (atmosphere) await announceVibeSave(getSocketInstance(), campaignId, req.session.userId!, atmosphere);
      broadcastToCampaign(campaignId, 'dice.historyCleared', undefined);
    } catch (err) {
      logger.warn('Practice campaign reset, but not sent to the table', { err, campaignId });
    }
    try {
      await seedPracticeTable(getSocketInstance(), campaignId, req.session.userId!);
    } catch (err) {
      logger.warn('Practice campaign reset, but its table not set', { err, campaignId });
    }
    await resendInitiative(campaignId, { evenWhenEmpty: true });

    return res.status(200).json({ message: 'Practice campaign reset', mapId: outcome.mapId });
  } catch (error) {
    logger.error('Error resetting the practice campaign', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to reset the practice campaign.' });
  }
});

const PracticeFightSchema = z.object({ moment: z.enum(PRACTICE_MOMENTS).default('start') });

/**
 * POST /api/campaigns/:campaignId/practice/fight
 * Put the practice campaign's fight back to its start, or to the moment a step of the tour needs where it does not
 * stand so already (services/practiceCampaign.ts setPracticeMoment). Any other campaign is refused with 409 and left as
 * it is, and so is one whose courtyard was deleted.
 * Requires: Campaign GM role
 */
router.post('/:campaignId/practice/fight', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const parsed = PracticeFightSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid moment' });
    const outcome = await oneAtATime(practiceLock(campaignId), () => setPracticeMoment(getSocketInstance(), campaignId, req.session.userId!, parsed.data.moment));
    if (!outcome.reset) {
      if (outcome.reason === 'not-found') return res.status(404).json({ error: 'Not Found', message: 'Campaign not found' });
      return res.status(409).json({
        error: 'Conflict',
        message: outcome.reason === 'not-practice'
          ? 'Only a practice campaign has this fight'
          : 'The Practice courtyard is gone. Reset the practice campaign in Campaign Settings.',
      });
    }
    if (!outcome.changed) return res.status(200).json({ message: 'Practice fight ready', mapId: outcome.mapId });
    // Best effort; the fight is back.
    currentMapChanged(campaignId);
    await bestEffort('the practice fight to the table', async () => {
      await syncStandIns(campaignId);
      await broadcastMapData(getSocketInstance(), campaignId, { id: outcome.mapId });
      broadcastToCampaign(campaignId, 'dice.historyCleared', undefined);
      await resendInitiative(campaignId, { evenWhenEmpty: true });
    });
    return res.status(200).json({ message: 'Practice fight put back', mapId: outcome.mapId });
  } catch (error) {
    logger.error('Error putting the practice fight back', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to put the fight back.' });
  }
});

/**
 * GET /api/campaigns/:campaignId
 * Get campaign details
 * Requires: Campaign membership (any role)
 */
router.get('/:campaignId', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;

    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      include: {
        // SECURITY: never embed `email` in member-facing payloads —
        // any campaign member can hit this endpoint.
        owner: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
          },
        },
        memberships: {
          include: {
            user: { select: MEMBER_USER_SELECT },
          },
        },
        // PERFORMANCE: return map/character METADATA only. The full
        // token/wall/fog/light blobs and full character sheets are unbounded and
        // were never used from this payload — the active map's full data loads via
        // GET /api/campaigns/:campaignId/maps/:id (spirit-filtered) and character
        // sheets via GET /api/characters/:id. Frontend only reads ids + a few
        // metadata fields from these arrays (map move-to-map, token ownership).
        // The fields everyone is sent of a map, and the spirit layer address,
        // blanked below for a member who may not have it.
        maps: { select: { ...MAP_SELECT_SENT_TO_EVERYONE, spiritLayerUrl: true } },
        characters: {
          select: {
            id: true,
            userId: true,
            campaignId: true,
            gameSystem: true,
            name: true,
            npc: true,
            tokenImageUrl: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        // Include the most recent open session for session controls UI
        sessions: {
          where: { endedAt: null },
          orderBy: { startedAt: 'desc' },
          take: 1,
          select: { id: true, sessionNumber: true, startedAt: true, closedMs: true, notes: true },
        },
      },
    });

    if (!campaign) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Campaign not found',
      });
    }

    // Flatten sessions array → activeSession (first open session, or null)
    const { sessions: _sessions, ...campaignRest } = campaign;

    // A map's spirit layer is for the GM and for a player who has crossed
    // over. The map fetch hides its address from everyone else, and so must
    // this list: any member can fetch the image by the address alone.
    const role = req.campaignMembership!.role;
    const spiritVisible = role === 'GM' || (await getSpiritVisibility(campaignId, req.session.userId!));
    // A player is told about the map the campaign is showing and no other;
    // the rest are the GM's until they switch to them (canReadMap).
    const shown = campaignRest.maps.filter((m) => canReadMap(role, m.id, campaignRest.currentMapId));
    const maps = spiritVisible
      ? shown
      : shown.map((m) => ({ ...m, spiritLayerUrl: null }));
    // A character is the campaign's while its owner is a member. One a
    // removal left naming the campaign (removals now take it out) is not.
    const memberIds = new Set(campaignRest.memberships.map((m) => m.userId));
    // And an NPC sheet, or its id, only to whom may read it whole (services/sheetHp.ts).
    const reader = { userId: req.session.userId!, role };
    const owned = campaignRest.characters.filter((c) => memberIds.has(c.userId));
    const readable = (await sheetReadRule(campaignId, owned, [reader])).whole;
    // Whether each is an NPC's, as the server judges it (services/sides.ts), goes to the GM alone.
    const played = role === 'GM' ? await characterSheets(campaignId, owned) : null;
    const characters = owned.filter((c) => readable(reader, c)).map(({ npc: _npc, ...c }) => ({ ...c, standIn: standInView(standInOf(c.id)), ...(played && { npc: !played.has(c.id) }) }));
    const readableIds = new Set(characters.map((c) => c.id));

    const held = role === 'GM' ? null : await heldDates([campaignId]);
    return res.status(200).json({
      campaign: {
        ...campaignRest,
        ...(held?.has(campaignId) && { calendar: held.get(campaignId) }),
        vibeSettings: vibeSettingsFor(campaignRest.vibeSettings, role === 'GM'),
        memberships: campaignRest.memberships.map((m) => membershipForReader(m, reader, readableIds)),
        maps,
        characters,
        activeSession: (_sessions && _sessions.length > 0) ? _sessions[0] : null,
        userRole: role,
      },
    });
  } catch (error) {
    logger.error('Error fetching campaign', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch campaign.',
    });
  }
});

/**
 * GET /api/campaigns/:campaignId/characters
 * Get all characters in campaign grouped by member.
 * Includes extracted HP info per character (game-system-aware).
 * Requires: Campaign membership (any role)
 */

router.get('/:campaignId/characters', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;

    // Fetch all memberships with their character assignments
    const memberships = await prisma.campaignMembership.findMany({
      where: { campaignId },
      include: {
        user: { select: MEMBER_USER_SELECT },
      },
    });

    // Get all character IDs from all memberships
    const allCharacterIds = memberships.flatMap((m) => m.characterIds);

    // Fetch character details including data for HP extraction
    // TODO(play): this loads the whole sheet of every character in the
    // campaign at once, only to read its hit points. A sheet may be near the
    // 1 MB body limit and a member may bring many characters, so a campaign
    // of large sheets costs this request that much memory (suspected, not
    // measured). Right: read the sheets a few at a time, or select the hit
    // point fields alone in SQL for each system.
    const characters = await prisma.character.findMany({
      where: {
        id: { in: allCharacterIds },
      },
      select: {
        id: true,
        name: true,
        tokenImageUrl: true,
        gameSystem: true,
        userId: true,
        npc: true,
        data: true,
      },
    });

    // Build response — extract HP from character data, never expose raw data,
    // and only where this reader may have it (services/sheetHp.ts).
    const reader = { userId: req.session.userId!, role: req.campaignMembership?.role };
    const rule = await sheetReadRule(campaignId, characters, [reader]);
    const hpFor = await hitPointsSent(campaignId, characters);
    const isGm = reader.role === 'GM';
    // Which are an NPC's, as the server judges it (services/sides.ts), goes to the GM alone.
    const played = isGm ? await characterSheets(campaignId, characters) : null;
    const roster = memberships.map((membership) => {
      const memberCharacters = characters
        .filter((c) => membership.characterIds.includes(c.id) && rule.whole(reader, c))
        .map(({ data, npc: _npc, ...char }) => {
          const sheet = readJsonObject(sheetAsRead(char.gameSystem, data));
          // The die it holds, as anyone reading the sheet whole sees it: who gives one is told before the server refuses.
          const held = char.gameSystem === 'FIFTH_EDITION' && sheet ? readGrantedDice(sheet).find(isInspirationDie) : undefined;
          // Mistwarden, 2026-11-27: the symbol the class gives a token with no
          // picture (utils/tokenIcons.ts), never the sheet's own text.
          return { ...char, ...(played && { npc: !played.has(char.id) }), hp: hpFor(char.id, isGm), icon: classIcon(sheet?.class), ...classesOf(char.gameSystem, data), ...(held && { inspirationDie: { die: held.die, from: held.from } }) };
        });

      return {
        userId: membership.userId,
        userName: membership.user.displayName,
        userAvatar: membership.user.avatarUrl,
        role: membership.role,
        joinedAt: membership.joinedAt,
        characters: memberCharacters,
      };
    });

    // An NPC sheet this reader may not read whole, but whose hit points a
    // token sent to them carries: its id and those alone, for the map's bar.
    // One whose name is hidden carries them itself.
    const tokenSheets = characters
      .filter((c) => !rule.whole(reader, c) && rule.named(reader, c))
      .map((c) => ({ id: c.id, hp: hpFor(c.id, isGm) }));

    return res.status(200).json({ roster, tokenSheets });
  } catch (error) {
    logger.error('Error fetching campaign characters', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch campaign characters.',
    });
  }
});

/**
 * GET /api/campaigns/:campaignId/characters/overview
 * Full character overview for the GM — every character assigned to a campaign
 * member, with its sheet data and level-up approval flag.
 * Requires: Campaign GM role
 */
router.get('/:campaignId/characters/overview', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;

    const memberships = await prisma.campaignMembership.findMany({
      where: { campaignId },
      include: {
        user: { select: MEMBER_USER_SELECT },
      },
    });

    const ownerByCharacterId = new Map<
      string,
      { id: string; displayName: string; avatarUrl: string | null; role: CampaignRole }
    >();
    const allCharacterIds: string[] = [];
    for (const membership of memberships) {
      for (const characterId of membership.characterIds) {
        allCharacterIds.push(characterId);
        ownerByCharacterId.set(characterId, {
          id: membership.user.id,
          displayName: membership.user.displayName,
          avatarUrl: membership.user.avatarUrl,
          role: membership.role,
        });
      }
    }

    const characters = allCharacterIds.length === 0
      ? []
      : await prisma.character.findMany({
          where: { id: { in: allCharacterIds } },
          select: {
            id: true,
            name: true,
            userId: true,
            campaignId: true,
            gameSystem: true,
            tokenImageUrl: true,
            data: true,
            levelUpApproved: true,
            createdAt: true,
            updatedAt: true,
          },
        });

    const roleOrder: Record<CampaignRole, number> = { PLAYER: 0, GM: 1, SPECTATOR: 2 };
    const overview = characters
      .map((char) => ({
        ...char,
        data: sheetAsRead(char.gameSystem, char.data),
        owner: ownerByCharacterId.get(char.id) ?? null,
      }))
      .sort((a, b) => {
        const ra = a.owner ? roleOrder[a.owner.role] : 3;
        const rb = b.owner ? roleOrder[b.owner.role] : 3;
        if (ra !== rb) return ra - rb;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      });

    return res.status(200).json({ characters: overview });
  } catch (error) {
    logger.error('Error fetching campaign character overview', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch campaign character overview.',
    });
  }
});

const LevelUpApprovalSchema = z.object({
  approved: z.boolean({ error: 'approved must be true or false' }),
});

/**
 * PUT /api/campaigns/:campaignId/characters/:characterId/level-up-approval
 * Grant or revoke level-up approval for a character in the campaign.
 * Requires: Campaign GM role
 */
router.put('/:campaignId/characters/:characterId/level-up-approval', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, characterId } = req.params;
    const userId = req.session.userId!;

    const parsed = LevelUpApprovalSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid approval payload',
      });
    }

    const character = await prisma.character.findUnique({
      where: { id: characterId },
    });
    if (!character || character.campaignId !== campaignId) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found in this campaign',
      });
    }

    const ownerMembership = await prisma.campaignMembership.findUnique({
      where: { userId_campaignId: { userId: character.userId, campaignId } },
    });
    if (!ownerMembership) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found in this campaign',
      });
    }

    const updated = await prisma.character.update({
      where: { id: characterId },
      data: { levelUpApproved: parsed.data.approved },
      include: {
        campaign: {
          select: { id: true, name: true, requireLevelUpApproval: true, trackEncumbrance: true, inspirationAsPoints: true, inspirationEffect: true, advancement: true, automation: true, rules: true, optionalRules: true },
        },
      },
    });

    try {
      await emitCharacterUpdated(campaignId, updated, {
        characterId: updated.id,
        userId,
        tokensChanged: false,
      });
    } catch (error) {
      logger.error('Failed to broadcast level-up approval update', { err: error });
    }

    return res.status(200).json({
      character: characterForReader(updated, true),
    });
  } catch (error) {
    logger.error('Error updating level-up approval', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to update level-up approval.',
    });
  }
});

const StandInSchema = z.object({
  userId: z.string({ error: 'userId must name a player of this campaign' }).min(1),
  until: z.enum(['session', 'manual'], { error: "until must be 'session' or 'manual'" }),
});

/**
 * PUT and DELETE /api/campaigns/:campaignId/characters/:characterId/stand-in
 * Name the player who plays a character while its owner is away, for the open session or until taken back (services/standIn.ts).
 * Requires: Campaign GM role
 */
router.put('/:campaignId/characters/:characterId/stand-in', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, characterId } = req.params;
    const parsed = StandInSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid stand-in' });
    }
    const named = await nameStandIn(campaignId, characterId, parsed.data.userId, parsed.data.until);
    if (!named.ok) return res.status(named.status).json({ error: named.status === 404 ? 'Not Found' : 'Bad Request', message: named.error });
    return res.status(200).json({ standIn: standInView(standInOf(characterId)) });
  } catch (error) {
    logger.error('Error naming a stand-in', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to name the stand-in.' });
  }
});

router.delete('/:campaignId/characters/:characterId/stand-in', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, characterId } = req.params;
    await takeBackCharacter(campaignId, characterId);
    return res.status(200).json({ standIn: null });
  } catch (error) {
    logger.error('Error taking a character back', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to take the character back.' });
  }
});

/**
 * `campaign.settings.updated`: the Campaign Settings every member's page
 * shows, as stored, sent when the GM saves any of them. The frontend declares
 * the same fields (keepInStep.test.ts).
 */
export interface CampaignSettingsUpdatedBroadcast {
  campaignId: string;
  name: string;
  description: string | null;
  gameSystem: GameSystem | null;
  chatCooldownEnabled: boolean;
  chatCooldownSeconds: number;
  playersMayDraw: boolean;
  requireLevelUpApproval: boolean;
  trackEncumbrance: boolean;
  inspirationAsPoints: boolean;
  inspirationEffect: InspirationEffect;
  advancement: string;
  automation: unknown;
  rules: unknown;
  optionalRules: unknown;
  playersSeeTargetNumbers: boolean;
  spiritLayerTool: boolean;
}

/**
 * PUT /api/campaigns/:campaignId
 * Update campaign settings
 * Requires: Campaign GM role
 */
router.put('/:campaignId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const parsed = UpdateCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid campaign data',
      });
    }
    const { name, description, status, vibeSettings, spiritLayerEnabled, spiritLayerStyle, spiritLayerTool, gameSystem, chatCooldownEnabled, chatCooldownSeconds, playersMayDraw, useCreatureSize, trackEncumbrance, endSessionAfterHours, playersReadImportedTexts, playersMayUseAi, aiDraftsPerDay, playersSeeDefenses, showOlderMessages, playersSeeTargetNumbers, requireLevelUpApproval, inspirationAsPoints, inspirationEffect, edition, automation, abilityMethods, advancement, rules, contentPolicy, optionalRules, calendar } = parsed.data;

    const updateData: Prisma.CampaignUpdateInput = {};
    if (name !== undefined) updateData.name = name;
    if (description !== undefined) updateData.description = description;
    if (status !== undefined) updateData.status = status;
    // Vibe settings are saved after the rest, as PUT .../vibe saves them;
    // a track the GM may not play to the table refuses the whole request
    // before anything is written.
    if (vibeSettings !== undefined) {
      const refusal = await vibeAudioRefusal(campaignId, req.session.userId!, vibeSettings);
      if (refusal) return res.status(400).json({ error: 'Validation Error', message: refusal });
    }
    if (spiritLayerEnabled !== undefined) updateData.spiritLayerEnabled = spiritLayerEnabled;
    if (spiritLayerStyle !== undefined) updateData.spiritLayerStyle = spiritLayerStyle;
    if (spiritLayerTool !== undefined) updateData.spiritLayerTool = spiritLayerTool;
    if (calendar !== undefined) updateData.calendar = calendar ?? Prisma.DbNull;
    const dateBefore = calendar ? (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { calendar: true } }))?.calendar : null;
    if (chatCooldownEnabled !== undefined) updateData.chatCooldownEnabled = chatCooldownEnabled;
    if (chatCooldownSeconds !== undefined) updateData.chatCooldownSeconds = chatCooldownSeconds;
    if (playersMayDraw !== undefined) updateData.playersMayDraw = playersMayDraw;
    if (endSessionAfterHours !== undefined) updateData.endSessionAfterHours = endSessionAfterHours;
    if (useCreatureSize !== undefined) updateData.useCreatureSize = useCreatureSize;
    if (trackEncumbrance !== undefined) updateData.trackEncumbrance = trackEncumbrance;
    if (playersReadImportedTexts !== undefined) updateData.playersReadImportedTexts = playersReadImportedTexts;
    if (playersMayUseAi !== undefined) updateData.playersMayUseAi = playersMayUseAi;
    if (aiDraftsPerDay !== undefined) updateData.aiDraftsPerDay = aiDraftsPerDay;
    if (playersSeeDefenses !== undefined) updateData.playersSeeDefenses = playersSeeDefenses;
    if (showOlderMessages !== undefined) updateData.showOlderMessages = showOlderMessages;
    if (playersSeeTargetNumbers !== undefined) updateData.playersSeeTargetNumbers = playersSeeTargetNumbers;
    if (requireLevelUpApproval !== undefined) updateData.requireLevelUpApproval = requireLevelUpApproval;
    if (inspirationAsPoints !== undefined) updateData.inspirationAsPoints = inspirationAsPoints;
    if (inspirationEffect !== undefined) updateData.inspirationEffect = inspirationEffect;
    if (edition !== undefined) updateData.edition = edition;
    // A new edition brings its own content policy unless the request names one.
    if (contentPolicy !== undefined) updateData.contentPolicy = contentPolicy;
    else if (edition !== undefined) updateData.contentPolicy = defaultContentPolicy(edition);
    // Only the parameters sent change; the rest keep their stored values.
    if (rules !== undefined) {
      const stored = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true } });
      updateData.rules = { ...(stored?.rules as object | null), ...rules };
    }
    if (optionalRules !== undefined) {
      const stored = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { optionalRules: true } });
      updateData.optionalRules = { ...(stored?.optionalRules as object | null), ...optionalRules };
    }
    if (automation !== undefined) updateData.automation = automation;
    if (abilityMethods !== undefined) updateData.abilityMethods = abilityMethods;
    if (advancement !== undefined) updateData.advancement = advancement;

    // Handle gameSystem update
    if (gameSystem !== undefined) {
      // Changing the system under existing characters is allowed, but logged.
      const characterCount = await prisma.character.count({
        where: { campaignId },
      });

      if (characterCount > 0) {
        logger.warn('campaign game system changed with existing characters', { campaignId, characterCount });
      }

      updateData.gameSystem = gameSystem;
    }

    // A status is set between sessions only, under the same hold as the
    // session steps, so a Start cannot slip in beside it.
    const outcome = status === undefined
      ? { campaign: await prisma.campaign.update({ where: { id: campaignId }, data: updateData }) }
      : await withSessionsHeld(campaignId, async (tx) => (await openSession(tx, campaignId))
        ? sessionRefusal(400, 'End the session before changing the campaign status')
        : { campaign: await tx.campaign.update({ where: { id: campaignId }, data: updateData }) });
    if ('refused' in outcome) return sendSessionRefusal(res, outcome);
    const campaign = vibeSettings === undefined
      ? outcome.campaign
      : { ...outcome.campaign, ...(await saveVibeSettings(campaignId, req.session.userId!, vibeSettings)) };

    // Every member's page shows these, so a player at the table follows them
    // without a reload: the chat box's cooldown, the campaign's name, whether
    // they may draw. The change is saved either way, so a failed broadcast is
    // only logged.
    if ([name, description, gameSystem, chatCooldownEnabled, chatCooldownSeconds, playersMayDraw, requireLevelUpApproval, trackEncumbrance, inspirationAsPoints, inspirationEffect, advancement, automation, rules, optionalRules, playersSeeTargetNumbers, spiritLayerTool].some((value) => value !== undefined)) {
      try {
        const settings: CampaignSettingsUpdatedBroadcast = {
          campaignId,
          name: campaign.name,
          description: campaign.description,
          gameSystem: campaign.gameSystem,
          chatCooldownEnabled: campaign.chatCooldownEnabled,
          chatCooldownSeconds: campaign.chatCooldownSeconds,
          playersMayDraw: campaign.playersMayDraw,
          requireLevelUpApproval: campaign.requireLevelUpApproval,
          trackEncumbrance: campaign.trackEncumbrance,
          inspirationAsPoints: campaign.inspirationAsPoints,
          inspirationEffect: campaign.inspirationEffect as InspirationEffect,
          advancement: campaign.advancement,
          automation: campaign.automation,
          rules: campaign.rules,
          optionalRules: campaign.optionalRules,
          playersSeeTargetNumbers: campaign.playersSeeTargetNumbers,
          spiritLayerTool: campaign.spiritLayerTool,
        };
        broadcastToCampaign(campaignId, 'campaign.settings.updated', settings);
      } catch (error) {
        logger.error('Campaign settings saved but not sent to the table', { err: error, campaignId });
      }
    }

    if (calendar !== undefined) {
      await releaseClock(campaignId);
      sendCalendar(campaignId, campaign.calendar);
      await dawnAfter(campaignId, dateBefore, campaign.calendar);
    }

    // Death saves rolled under "propose" wait for no answer under another rule; the order sent below has their turns' marks given back.
    if (automation !== undefined && deathSavesMode(automation) !== 'suggest') await closeRollProposals(campaignId, { again: true });
    // The movement rule and the exhaustion rule decide the budget the order carries (services/movement.ts).
    if (automation !== undefined || rules !== undefined) await resendInitiative(campaignId);
    if (automation !== undefined) await afterEncounterSettings(campaignId);
    if (rules?.potionMixing || rules?.scrollMishaps) await bestEffort('rules.tables', () => startingTables(campaignId, rules));
    // Who is in an area changed: the zones' rows follow at once, not at the next move (no dice, no trigger).
    if (rules?.areaHit !== undefined || rules?.lineHit !== undefined || rules?.wallsStopAreas !== undefined) {
      try {
        await zonesAfterAreaRule(campaignId);
      } catch (error) {
        logger.warn('The rule for who is in an area was saved; its zones follow at the next move', { err: error, campaignId });
      }
    }
    // The areas' save DCs follow the switch (services/mapAreas.ts areaForReader); players read the current map alone.
    if (playersSeeTargetNumbers !== undefined && campaign.currentMapId) await resendAreas(campaignId, campaign.currentMapId);

    return res.status(200).json({
      message: 'Campaign updated successfully',
      campaign,
    });
  } catch (error) {
    logger.error('Error updating campaign', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to update campaign.',
    });
  }
});

/**
 * PUT /api/campaigns/:campaignId/vibe
 * Update vibe tracker settings for a campaign
 * Requires: Campaign GM role
 * Vibe Tracker Details
 */
router.put('/:campaignId/vibe', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    if (!req.body?.vibeSettings) {
      return res.status(400).json({ error: 'Validation Error', message: 'vibeSettings is required' });
    }
    const parsed = VibeSettingsSchema.safeParse(req.body.vibeSettings);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: issueMessages(parsed.error) });
    }
    const refusal = await vibeAudioRefusal(campaignId, req.session.userId!, parsed.data);
    if (refusal) return res.status(400).json({ error: 'Validation Error', message: refusal });

    const saved = await saveVibeSettings(campaignId, req.session.userId!, parsed.data);
    return res.status(200).json({ message: 'Vibe settings updated successfully', ...saved });
  } catch (error) {
    logger.error('Error updating vibe settings', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to save the times of day.',
    });
  }
});

/**
 * PUT /api/campaigns/:campaignId/vibe/current
 * Switch the vibe (Time of Day) to a period (GM only), as the socket's
 * vibe.update does: every member is sent `vibe.updated` and the chat gets a
 * system message. A mood in force and what is playing stay as they are.
 * Body: { period }. 200 { period }.
 */
router.put('/:campaignId/vibe/current', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const period: unknown = req.body?.period;
    if (!period || typeof period !== 'string') {
      return res.status(400).json({ error: 'Validation Error', message: 'period (string) is required' });
    }
    const outcome = await switchVibe(getSocketInstance(), req.params.campaignId, req.session.userId!, period);
    if (!outcome.ok) return res.status(outcome.status).json({ error: 'Refused', message: outcome.error });
    return res.status(200).json({ period: outcome.period });
  } catch (error) {
    logger.error('Error switching the vibe', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to change the time of day.' });
  }
});

const AtmosphereEffectSchema = z.object({
  effect: z.enum(WEATHER_NAMES, { error: `effect must be one of ${WEATHER_NAMES.join(', ')}, or null` }).nullable(),
}, { error: 'effect is required' });

/**
 * PUT /api/campaigns/:campaignId/atmosphere/effect
 * Set the weather of the scene the table is on by name, or clear it with null
 * (GM only). Its wind, direction and density stay; PUT /maps/:id sets those.
 */
router.put('/:campaignId/atmosphere/effect', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = AtmosphereEffectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid effect' });
    }
    if (!(await setSceneWeather(getSocketInstance(), req.params.campaignId, parsed.data.effect))) {
      return res.status(409).json({ error: 'Conflict', message: 'The weather belongs to a scene: show one to the table first.' });
    }
    return res.status(200).json({ effect: parsed.data.effect });
  } catch (error) {
    logger.error('Error setting the atmosphere effect', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to set atmosphere effect.' });
  }
});

const AtmosphereAudioSchema = z.object({
  assetId: z.uuid({ error: 'assetId must be an audio asset id, or null' }).nullable(),
  volume: z.number({ error: 'volume must be a number from 0 to 1' }).optional(),
  loop: z.boolean({ error: 'loop must be true or false' }).optional(),
}, { error: 'assetId is required' });

/**
 * PUT /api/campaigns/:campaignId/atmosphere/audio
 * Play an audio asset as the table's ambient track, or stop it with null
 * (GM only), as the socket's atmosphere.audio.set does: a track the GM may
 * not read is answered as one that does not exist.
 * Body: { assetId, volume?, loop? }; volume is held to 0 to 1, loop defaults to true.
 */
router.put('/:campaignId/atmosphere/audio', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = AtmosphereAudioSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid audio' });
    }
    const { assetId, volume, loop } = parsed.data;
    const result = await setCampaignAmbientAudio(getSocketInstance(), req.params.campaignId, req.session.userId!, assetId, { volume, loop });
    if (!result.ok) return res.status(404).json({ error: 'Not Found', message: result.message ?? 'Audio asset not found' });
    return res.status(200).json({ assetId });
  } catch (error) {
    logger.error('Error setting the atmosphere audio', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to set atmosphere audio.' });
  }
});

/** What the GM may send to the chat over REST: the socket's message, without its type and clientId. */
const RestChatMessageSchema = ChatMessageSchema.pick({ content: true, recipientId: true });

/**
 * POST /api/campaigns/:campaignId/messages
 * Send a chat message as the GM, or with recipientId a whisper to that
 * member, as the socket's chat.message does: a whisper reaches its sender's
 * and recipient's sockets only. The campaign's chat cooldown holds for the
 * GM here as on the socket, and the two share it.
 * Body: { content, recipientId? }. 201 { message } as `chat.message` sends it.
 */
router.post('/:campaignId/messages', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = RestChatMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? CHAT_CONTENT_REFUSAL });
    }
    const outcome = await sendChatMessage(
      getSocketInstance(),
      { campaignId: req.params.campaignId, userId: req.session.userId!, role: req.campaignMembership!.role },
      parsed.data,
    );
    if (!outcome.ok) return res.status(outcome.status).json({ error: 'Refused', message: outcome.error });
    return res.status(201).json({ message: outcome.message });
  } catch (error) {
    logger.error('Error sending a chat message', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to send chat message.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/dice-rolls
 * Roll dice as the GM, as the socket's dice.roll does. A secret roll goes
 * to the GM's own sockets in the campaign (and as the audit copy to any
 * other GM), never to a player.
 * Body: { expression, secret?, purpose?, characterName?, tokenId?, mapId? }. 201 { roll } as `dice.rolled` sends it.
 */
router.post('/:campaignId/dice-rolls', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    // Checked before the roll needs the socket server.
    const parsed = DiceRollSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Dice expression required' });
    }
    const outcome = await rollForMember(
      getSocketInstance(),
      { campaignId: req.params.campaignId, userId: req.session.userId!, role: req.campaignMembership!.role },
      parsed.data,
    );
    if (!outcome.ok) return res.status(outcome.status).json({ error: 'Refused', message: outcome.error });
    return res.status(201).json({ roll: outcome.roll });
  } catch (error) {
    logger.error('Error rolling dice', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to roll dice.' });
  }
});

// ---- Initiative over REST -------------------------------------------------
// The GM's tracker controls, for a script or the MCP bridge that holds no
// socket. Each calls what its socket event calls (services/initiative.ts),
// on the same order in memory, so every member is sent `initiative.state`
// as the socket path sends it. Players roll for their own tokens over the
// socket only; every route here is the GM's. Each answers with the order as
// the GM sees it.

const initiativeActor = (req: AuthenticatedRequest): InitiativeActor =>
  ({ campaignId: req.params.campaignId, userId: req.session.userId!, role: req.campaignMembership!.role });

/** A refusal as the socket words it, or `status` with the order the GM now sees. */
async function answerInitiative(req: AuthenticatedRequest, res: Response, outcome: InitiativeOutcome, status = 200, extra: object = {}) {
  if (!outcome.ok) return res.status(outcome.status).json({ error: 'Refused', message: outcome.error });
  return res.status(status).json({ ...extra, state: await initiativeForGM(req.params.campaignId) });
}

/** A route's body, with a 500 that names what failed. */
function initiativeRoute(failure: string, run: (req: AuthenticatedRequest, res: Response) => Promise<unknown>) {
  return async (req: AuthenticatedRequest, res: Response) => {
    try {
      await run(req, res);
    } catch (error) {
      logger.error(failure, { err: error });
      res.status(500).json({ error: 'Internal Server Error', message: failure });
    }
  };
}

/** Answer a body that does not parse with 400 and its first issue; null then. */
function initiativeBody<T>(schema: z.ZodType<T>, req: AuthenticatedRequest, res: Response): T | null {
  const parsed = schema.safeParse(req.body ?? {});
  if (parsed.success) return parsed.data;
  res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid body' });
  return null;
}

const tokenOnMap = {
  tokenId: z.string({ error: 'tokenId and mapId required' }).min(1, { error: 'tokenId and mapId required' }),
  mapId: z.string({ error: 'tokenId and mapId required' }).min(1, { error: 'tokenId and mapId required' }),
};
const AddCombatantSchema = z.object(tokenOnMap);
const RollInitiativeSchema = z.object({
  ...tokenOnMap,
  expression: z.string({ error: 'Invalid expression: it must be text, like 1d20+2' }).optional(),
});
const SetInitiativeSchema = z.object({
  value: z.number({ error: 'value must be a number or null' }).nullable(),
}, { error: 'value is required' });
const InitiativeOrderSchema = z.object({
  tokenIds: z.array(z.string({ error: 'tokenIds must be an array of token ids' }), { error: 'tokenIds must be an array of token ids' }),
});

/**
 * GET /api/campaigns/:campaignId/initiative
 * The order as the GM sees it: every combatant with its token as it is now.
 * 200 { state } as `initiative.state` sends it to a GM.
 */
router.get('/:campaignId/initiative', campaignGM, gmActionLimiter, initiativeRoute('Failed to read initiative', async (req, res) => {
  res.status(200).json({ state: await initiativeForGM(req.params.campaignId) });
}));

/**
 * POST /api/campaigns/:campaignId/initiative/start
 * Begin combat (GM only), as the socket's initiative.start: round 1, the
 * first combatant acting. 409 while the order is empty.
 */
router.post('/:campaignId/initiative/start', campaignGM, gmActionLimiter, initiativeRoute('Failed to start combat', async (req, res) => {
  await answerInitiative(req, res, await startCombat(getSocketInstance(), initiativeActor(req)));
}));

/**
 * POST /api/campaigns/:campaignId/initiative/next
 * Pass the turn on (GM only), as the socket's initiative.next; after the
 * last combatant a new round begins. 409 when combat is not active, or while
 * a reaction card of the turn is open. Body: { turnId?, skipCards? } as the
 * socket's: skipCards passes anyway, the open cards closing as Skip
 * (services/combatEvents.ts turnPassRefusal).
 */
router.post('/:campaignId/initiative/next', campaignGM, gmActionLimiter, initiativeRoute('Failed to advance initiative', async (req, res) => {
  const parsed = InitiativePassSchema.safeParse(req.body ?? {});
  if (!parsed.success) return void res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid request' });
  await answerInitiative(req, res, await nextTurn(getSocketInstance(), initiativeActor(req), parsed.data));
}));

/**
 * POST /api/campaigns/:campaignId/initiative/end
 * End combat and clear the order (GM only), as the socket's initiative.end.
 */
router.post('/:campaignId/initiative/end', campaignGM, gmActionLimiter, initiativeRoute('Failed to end combat', async (req, res) => {
  await answerInitiative(req, res, await endCombat(getSocketInstance(), initiativeActor(req)));
}));

/**
 * POST /api/campaigns/:campaignId/initiative/combatants
 * Add a token to the order (GM only), as the socket's initiative.add; it
 * joins unrolled, at the bottom. Body: { tokenId, mapId }. 201 { state };
 * 404 for a map or token not in the campaign, 409 for one already in it.
 */
router.post('/:campaignId/initiative/combatants', campaignGM, gmActionLimiter, initiativeRoute('Failed to add to initiative', async (req, res) => {
  const body = initiativeBody(AddCombatantSchema, req, res);
  if (!body) return;
  await answerInitiative(req, res, await addCombatant(getSocketInstance(), initiativeActor(req), body), 201);
}));

/**
 * DELETE /api/campaigns/:campaignId/initiative/combatants/:tokenId
 * Take a combatant out of the order (GM only), as the socket's
 * initiative.remove: the turn passes on if it was theirs, and an emptied
 * order ends the fight. 404 when the token is not in the order.
 */
router.delete('/:campaignId/initiative/combatants/:tokenId', campaignGM, gmActionLimiter, initiativeRoute('Failed to remove from initiative', async (req, res) => {
  const outcome = await removeCombatant(getSocketInstance(), initiativeActor(req), { tokenId: req.params.tokenId });
  if (outcome.ok && !outcome.removed) {
    return res.status(404).json({ error: 'Not Found', message: 'Token is not in initiative' });
  }
  return answerInitiative(req, res, outcome);
}));

/**
 * PUT /api/campaigns/:campaignId/initiative/combatants/:tokenId
 * Set a combatant's initiative by hand, or clear it with null (GM only), as
 * the socket's initiative.set, on the map the combatant joined from. Body:
 * { value }. 404 when the token is not in the order; the socket can also set
 * a token outside it, given its map.
 */
router.put('/:campaignId/initiative/combatants/:tokenId', campaignGM, gmActionLimiter, initiativeRoute('Failed to set initiative value', async (req, res) => {
  const body = initiativeBody(SetInitiativeSchema, req, res);
  if (!body) return;
  const { tokenId } = req.params;
  const combatant = getCombatState(req.params.campaignId).combatants.find((c) => c.tokenId === tokenId);
  if (!combatant) return res.status(404).json({ error: 'Not Found', message: 'Token is not in initiative' });
  return answerInitiative(req, res, await setInitiative(getSocketInstance(), initiativeActor(req), { tokenId, mapId: combatant.mapId, value: body.value }));
}));

/**
 * POST /api/campaigns/:campaignId/initiative/roll
 * Roll initiative for a token as the GM, as the socket's initiative.roll:
 * the server works out what is rolled from the token's sheet or stat block;
 * `expression` is used only when neither applies. A token not yet in the
 * order joins it. Dice thrown go to the dice log, as a secret roll when
 * some player is not sent the token.
 * Body: { tokenId, mapId, expression? }. 200 { value, rolled, state }.
 */
router.post('/:campaignId/initiative/roll', campaignGM, gmActionLimiter, initiativeRoute('Failed to roll initiative', async (req, res) => {
  const body = initiativeBody(RollInitiativeSchema, req, res);
  if (!body) return;
  const outcome = await rollInitiative(getSocketInstance(), initiativeActor(req), body, null);
  await answerInitiative(req, res, outcome, 200, outcome.ok ? { value: outcome.value, rolled: outcome.rolled } : {});
}));

/**
 * PUT /api/campaigns/:campaignId/initiative/order
 * Put the combatants in this order (GM only), as the socket's
 * initiative.reorder: combatants left out keep their places after those
 * named, and an id not in the order is passed over. Body: { tokenIds }.
 */
router.put('/:campaignId/initiative/order', campaignGM, gmActionLimiter, initiativeRoute('Failed to reorder initiative', async (req, res) => {
  const body = initiativeBody(InitiativeOrderSchema, req, res);
  if (!body) return;
  await answerInitiative(req, res, await reorderCombatants(getSocketInstance(), initiativeActor(req), { orderedTokenIds: body.tokenIds }));
}));

/**
 * DELETE /api/campaigns/:campaignId
 * Delete a campaign
 * Requires: Campaign owner or Admin
 */
router.delete('/:campaignId', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const platformRole = req.session.platformRole!;
    const { campaignId } = req.params;

    // Check permission using helper function
    const hasPermission = await canDeleteCampaign(userId, campaignId, platformRole);

    if (!hasPermission) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'Only the campaign owner or admin can delete this campaign',
      });
    }

    // Convert CAMPAIGN-scoped assets to USER scope before deleting.
    // Each asset is reassigned to its uploader's personal library.
    //
    // One transaction, so a delete that fails leaves the library as it was.
    // The campaign's row is locked first: an asset written into the campaign
    // holds a share lock on that row until it commits, so none can land
    // between the two writes and be left a campaign asset with no campaign,
    // which the permission check lets anyone read. The array form has no
    // time limit, which a large campaign's cascade may need.
    await prisma.$transaction([
      prisma.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`,
      prisma.asset.updateMany({
        where: { campaignId, scope: 'CAMPAIGN' },
        data: { scope: 'USER', campaignId: null },
      }),
      // A form ends with its table: left on the sheet it would lock it, with no table to revert at. Its row, tokens
      // and order go with the campaign, so only the sheet is written (services/transform.ts endFormsLeaving elsewhere).
      prisma.$executeRaw`
        UPDATE "Character" SET data = (data::jsonb #- '{hp,form}'), "updatedAt" = NOW()
        WHERE "campaignId" = ${campaignId} AND data::jsonb #> '{hp,form}' IS NOT NULL`,
      // The Unconscious that 0 hit points or sleep in a broken rest set goes with the row that would have taken it off (services/bindingConditions.ts sheetOffAtZero elsewhere).
      prisma.$executeRaw`
        UPDATE "Character" c SET data = jsonb_set(c.data::jsonb, '{conditions}', (c.data::jsonb -> 'conditions') - 'unconscious'), "updatedAt" = NOW()
        WHERE c."campaignId" = ${campaignId} AND jsonb_typeof(c.data::jsonb -> 'conditions') = 'array' AND EXISTS (
          SELECT 1 FROM "ActiveEffect" e WHERE e."campaignId" = ${campaignId} AND e."targetCharacterId" = c.id AND NOT e.pending
            AND e.effect::jsonb #>> '{source,kind}' = ${AT_ZERO.source.kind} AND e.effect::jsonb #>> '{source,name}' IN (${AT_ZERO.source.name}, ${ASLEEP.source.name}) AND 'unconscious' = ANY(e."setConditions"))`,
      // Its hidden concentration saves were its GM's (utils/concentrationSaves.ts sheetWithoutHiddenSaves elsewhere).
      prisma.$executeRaw`
        UPDATE "Character"
        SET data = jsonb_set(data::jsonb, '{concentration,pendingSaves}', jsonb_path_query_array(data::jsonb, '$.concentration.pendingSaves[*] ? (!(@.hidden == true || (@.total == null && !(@.own == true))))')), "updatedAt" = NOW()
        WHERE "campaignId" = ${campaignId} AND jsonb_path_exists(data::jsonb, '$.concentration.pendingSaves[*] ? (@.hidden == true || (@.total == null && !(@.own == true)))')`,
      // So were the conditions its hidden effects gave (utils/sheetConditions.ts sheetWithoutHiddenConditions elsewhere).
      prisma.$executeRaw`
        UPDATE "Character"
        SET data = jsonb_set(data::jsonb - 'hiddenConditions', '{conditions}', (SELECT COALESCE(jsonb_agg(c), '[]') FROM jsonb_array_elements(data::jsonb -> 'conditions') c WHERE NOT (data::jsonb -> 'hiddenConditions') @> to_jsonb(lower(btrim(c #>> '{}'))))), "updatedAt" = NOW()
        WHERE "campaignId" = ${campaignId} AND jsonb_typeof(data::jsonb -> 'conditions') = 'array' AND jsonb_typeof(data::jsonb -> 'hiddenConditions') = 'array'`,
      prisma.campaign.delete({
        where: { id: campaignId },
      }),
    ]);

    // The live half of the cascade: sockets still in the room would keep
    // relaying to each other and fail every write against the missing row.
    // Best-effort, like the other membership changes: the row is gone.
    try {
      await clearDeletedCampaignFromLiveSockets(campaignId);
    } catch (err) {
      logger.warn('Campaign deleted but its live sockets could not be cleared', { campaignId, err });
    }
    await syncStandIns(campaignId);
    clearCombatState(campaignId);
    clearStealth(campaignId);
    clearEncounters(campaignId);
    forgetSteps(campaignId);
    forgetChases(campaignId);
    clearRollRequests(campaignId);
    clearRestOffers(campaignId);
    clearEventPrompts(campaignId);

    return res.status(200).json({
      message: 'Campaign deleted successfully',
    });
  } catch (error) {
    logger.error('Error deleting campaign', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to delete campaign.',
    });
  }
});

/**
 * GET /api/campaigns/:campaignId/invitable-users?search=<part of a name>
 * Search the accounts that can be invited to this campaign by display name.
 * A search of INVITE_SEARCH_MIN_LENGTH or more characters finds names that
 * contain it; a shorter one finds only names that are exactly it, so a
 * one-character name can still be invited without listing everyone. Answers
 * nobody for an empty search, and at most INVITE_SEARCH_MAX_RESULTS, with
 * `hasMore` when there were more.
 * Excludes: existing members, users with a pending invitation, and accounts
 * still waiting for an administrator's approval.
 * Requires: Campaign GM role
 *
 * Any user can create a campaign and so become a GM, so this must never hand
 * out the whole user directory: it used to, unpaged.
 */
router.get('/:campaignId/invitable-users', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const raw: unknown = req.query.search;
    if (raw !== undefined && typeof raw !== 'string') {
      return res.status(400).json({ error: 'Validation Error', message: 'Send the search once, as text.' });
    }
    // Display names are stored in NFC, so an accent typed as its own mark
    // still finds the name.
    const search = (raw ?? '').normalize('NFC').trim();
    if (search.length > MAX_DISPLAY_NAME_LENGTH) {
      return res.status(400).json({
        error: 'Validation Error',
        message: `A display name is at most ${MAX_DISPLAY_NAME_LENGTH} characters, so search for that many or fewer.`,
      });
    }
    if (search.length === 0) {
      return res.status(200).json({ users: [], hasMore: false });
    }

    // Find existing member user IDs
    const memberships = await prisma.campaignMembership.findMany({
      where: { campaignId },
      select: { userId: true },
    });

    // Those already invited, by an invitation that still stands
    const pendingInvitations = await prisma.campaignInvitation.findMany({
      where: { campaignId, ...standingInvitation() },
      select: { userId: true },
    });

    const excludedIds = [
      ...memberships.map((m) => m.userId),
      ...pendingInvitations.map((i) => i.userId),
    ];

    // SECURITY: narrow select to displayName/avatar only. Any authenticated
    // GM can call this endpoint, and `sanitizeUser` only strips password/MFA
    // — it does NOT strip email. Returning emails here would let any GM
    // harvest every account's email address via the invite picker.
    const found = await prisma.user.findMany({
      where: {
        id: { notIn: excludedIds },
        isApproved: true,
        // Escaped both ways, or a search of `%%`, or `%` alone, would match every name.
        displayName: search.length < INVITE_SEARCH_MIN_LENGTH
          ? { equals: escapeLikePattern(search), mode: 'insensitive' }
          : { contains: escapeLikePattern(search), mode: 'insensitive' },
      },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      take: INVITE_SEARCH_MAX_RESULTS + 1,
      select: {
        id: true,
        displayName: true,
        avatarUrl: true,
      },
    });

    return res.status(200).json({
      users: found.slice(0, INVITE_SEARCH_MAX_RESULTS),
      hasMore: found.length > INVITE_SEARCH_MAX_RESULTS,
    });
  } catch (error) {
    logger.error('Error fetching invitable users', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch invitable users.',
    });
  }
});

/**
 * POST /api/campaigns/:campaignId/invite
 * Invite a user to join the campaign.
 * Creates a pending invitation that the user must accept.
 * Requires: Campaign GM role
 * An invitation that asks for an email counts against the GM's hourly
 * ceiling on invitation emails (middleware/invitationEmailLimiter).
 */
router.post('/:campaignId/invite', campaignGM, invitationEmailLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const parsed = CampaignInviteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid invitation',
      });
    }
    const { userId, expiresInDays } = parsed.data;
    const { sendEmail } = req.body;

    // Emailing is opt-in per invitation. The invitation itself is created
    // either way — a player sees it on their dashboard — so an instance with no
    // mail server, or a GM who would rather tell their player in person, loses
    // nothing by leaving this off. Anything other than an explicit true means
    // no email.
    const wantsEmail = sendEmail === true;

    // Check if user exists. An account still waiting for an administrator's
    // approval cannot sign in to accept, and is answered as no account, so
    // the invite route does not tell a GM which accounts are waiting.
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || !user.isApproved) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'User not found',
      });
    }

    // Check if user is already a member
    const existingMembership = await prisma.campaignMembership.findUnique({
      where: {
        userId_campaignId: {
          userId,
          campaignId,
        },
      },
    });

    if (existingMembership) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'User is already a member of this campaign',
      });
    }

    // Check if there's already a pending invitation
    const existingInvitation = await prisma.campaignInvitation.findUnique({
      where: {
        userId_campaignId: {
          userId,
          campaignId,
        },
      },
    });

    if (existingInvitation && isStanding(existingInvitation)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'User already has a pending invitation to this campaign',
      });
    }

    // Calculate expiration date if specified
    let expiresAt = null;
    if (expiresInDays && expiresInDays > 0) {
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + expiresInDays);
    }

    // Get campaign info and GM info for notification and email
    const [campaign, gmUser] = await Promise.all([
      prisma.campaign.findUnique({
        where: { id: campaignId },
        select: { name: true, description: true },
      }),
      prisma.user.findUnique({
        where: { id: req.session.userId! },
        select: { displayName: true },
      }),
    ]);

    // Create or update invitation
    const invitation = await prisma.campaignInvitation.upsert({
      where: {
        userId_campaignId: {
          userId,
          campaignId,
        },
      },
      create: {
        userId,
        campaignId,
        status: 'PENDING',
        expiresAt,
      },
      update: {
        status: 'PENDING',
        expiresAt,
        viaLink: false,
        createdAt: new Date(), // Reset creation time
      },
      include: {
        campaign: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    // Broadcast invitation.received to the invited user (WebSocket, if online)
    try {
      broadcastToUser(userId, 'invitation.received', {
        invitationId: invitation.id,
        campaignId,
        campaignName: campaign!.name,
        invitedBy: req.session.userId,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('Failed to broadcast invitation', { err: error });
      // Don't fail the request if broadcast fails
    }

    // Email only when the GM asked for it and the instance can actually send.
    // Awaited rather than fire-and-forget, because the response reports whether
    // it went out — the same shape POST /api/admin/users uses. A failure is
    // logged and swallowed: the invitation is the thing that matters, and it
    // already exists by this point.
    let emailSent = false;
    if (wantsEmail && isSmtpConfigured()) {
      try {
        // Bounded, because this is awaited inside the request. Nodemailer's own
        // connection timeout runs to minutes, and the browser gives up after
        // 30s — so a configured-but-unreachable mail server would surface a
        // *successful* invitation as a failure, and the obvious retry would then
        // be refused as a duplicate. The invitation is what matters; if the mail
        // is slow it is reported as not sent rather than holding up the reply.
        let timer: NodeJS.Timeout | undefined;
        try {
          await Promise.race([
            sendCampaignInvitationEmail(
              user.email,
              user.displayName,
              campaign!.name,
              gmUser?.displayName ?? null,
              campaign!.description ?? null
            ),
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error('SMTP send timed out')), 10000);
            }),
          ]);
          emailSent = true;
        } finally {
          // Always clear it: a pending timer left behind by the winning branch
          // keeps the event loop alive for its full duration.
          if (timer) clearTimeout(timer);
        }
      } catch (err) {
        logger.error(`[campaigns] Failed to send invitation email to ${user.email}`, { err: err });
      }
    }

    return res.status(201).json({
      message: emailSent
        ? `Invitation sent, and emailed to ${user.displayName}.`
        : 'Invitation sent successfully',
      invitation,
      emailSent,
    });
  } catch (error) {
    logger.error('Error inviting user to campaign', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to invite user.',
    });
  }
});

/**
 * GET /api/campaigns/:campaignId/invitations
 * The campaign's invitations that still stand (pending and in date), newest
 * first, so the GM can see who has been asked and withdraw one.
 * Requires: Campaign GM role
 */
router.get('/:campaignId/invitations', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const invitations = await prisma.campaignInvitation.findMany({
      where: { campaignId, ...standingInvitation() },
      select: { id: true, userId: true, createdAt: true, expiresAt: true, user: { select: { displayName: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ invitations });
  } catch (error) {
    logger.error('Error listing campaign invitations', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list invitations.' });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/invitations/:invitationId
 * Withdraw a pending invitation: it is deleted, so the player no longer has
 * it and can be invited again. One of another campaign, or one already
 * answered, is answered 404 as an unknown one is. One that came
 * from the invitation link counts as a removal: the link goes off.
 * Requires: Campaign GM role
 */
router.delete('/:campaignId/invitations/:invitationId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, invitationId } = req.params;
    const withdrawn = await withdrawInvitation(campaignId, invitationId);
    if (!withdrawn) {
      return res.status(404).json({ error: 'Not Found', message: 'Invitation not found' });
    }
    return res.json({ message: 'Invitation withdrawn', ...withdrawn });
  } catch (error) {
    logger.error('Error withdrawing invitation', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to withdraw invitation.' });
  }
});

/**
 * GET /api/campaigns/:campaignId/invite-link
 * The campaign's invitation link: until when, for how many, and how many have
 * joined with it; null without one. Never the link itself, of which only a hash is kept.
 * `waiting`: how many accounts made with a link wait for approval.
 * `canCreateAccount`: whether somebody without an account can make one with a link.
 * Requires: Campaign GM role
 */
router.get('/:campaignId/invite-link', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const [link, waiting, settings] = await Promise.all([readInviteLink(req.params.campaignId), countWaiting(req.params.campaignId), getSystemSettings()]);
    return res.json({ link, waiting, canCreateAccount: linkMayCreateAccount(settings) });
  } catch (error) {
    logger.error('Error reading the invitation link', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the invitation link.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/invite-link
 * Make the campaign's invitation link, which ends the one before. The answer
 * alone carries the link and its QR code; it cannot be read again.
 * Requires: Campaign GM role
 */
router.post('/:campaignId/invite-link', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = InviteLinkSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid invitation link' });
  }
  try {
    const made = await createInviteLink(req.params.campaignId, parsed.data);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json(made);
  } catch (error) {
    logger.error('Error making an invitation link', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to make the invitation link.' });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/invite-link
 * Turn the link off. Answers the same when there is none.
 * Requires: Campaign GM role
 */
router.delete('/:campaignId/invite-link', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    await endInviteLink(req.params.campaignId);
    return res.json({ message: 'Invitation link turned off' });
  } catch (error) {
    logger.error('Error turning off an invitation link', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to turn off the invitation link.' });
  }
});

/** What the GM is told when a removal is refused (services/campaignMembers.ts). */
const REMOVAL_REFUSED: Record<TakeOutRefusal, { status: number; error: string; message: string }> = {
  'not-member': { status: 404, error: 'Not Found', message: 'User is not a member of this campaign' },
  gm: { status: 400, error: 'Bad Request', message: 'Cannot remove the DM from the campaign' },
  owner: { status: 400, error: 'Bad Request', message: 'Cannot remove the campaign owner from their own campaign' },
};

/**
 * DELETE /api/campaigns/:campaignId/members/:userId
 * Remove a member from the campaign
 * Requires: Campaign GM role
 * Cannot remove the GM or the campaign's owner
 */
router.delete('/:campaignId/members/:userId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, userId } = req.params;

    const behind: LeftBehind = { forms: [], effects: [] };
    const refusal = await takeMemberOut(campaignId, userId, 'removed', behind);
    if (refusal) {
      const refused = REMOVAL_REFUSED[refusal];
      return res.status(refused.status).json({ error: refused.error, message: refused.message });
    }
    await tellTableMemberLeft(userId, campaignId, 'removed', behind);

    return res.status(200).json({
      message: 'Member removed successfully',
      inviteLinkEnded: behind.inviteLinkEnded ?? false,
    });
  } catch (error) {
    logger.error('Error removing member from campaign', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to remove member.',
    });
  }
});

/**
 * What a member is told when their leave is refused. Not a member any more
 * (the GM's removal won the race with this request) is answered as the
 * `campaignMember` guard answers it. The wording of the GM's refusal follows
 * account deletion's (services/accountDeletion.ts).
 */
const LEAVE_REFUSED: Record<TakeOutRefusal, { status: number; error: string; message: string }> = {
  'not-member': { status: 403, error: 'Forbidden', message: NOT_A_MEMBER_MESSAGE },
  owner: {
    status: 409,
    error: 'Conflict',
    message: "You own this campaign, so you cannot leave it. If you no longer want it, delete it in the campaign's settings.",
  },
  gm: {
    status: 409,
    error: 'Conflict',
    message: "You run this campaign. Hand the DM seat to someone else in the campaign's settings, then leave it.",
  },
};

/**
 * POST /api/campaigns/:campaignId/leave
 * Leave the campaign, as a player or a spectator: the same as the GM's
 * Remove, asked by the member. Their characters go back to their own list;
 * their tokens, combatants, drawings, notes and macros stay with the campaign.
 * Requires: Campaign membership, any role. The owner (asked first) and the
 * GM are refused in the transaction, which reads the role as it stands.
 */
router.post('/:campaignId/leave', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const userId = req.session.userId!;

    const behind: LeftBehind = { forms: [], effects: [] };
    const refusal = await takeMemberOut(campaignId, userId, 'left', behind);
    if (refusal) {
      const refused = LEAVE_REFUSED[refusal];
      return res.status(refused.status).json({ error: refused.error, message: refused.message });
    }
    await tellTableMemberLeft(userId, campaignId, 'left', behind);

    return res.status(200).json({ message: LEFT_MESSAGE });
  } catch (error) {
    logger.error('Error leaving campaign', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to leave the campaign.',
    });
  }
});

/**
 * What the open pages need after members' roles change, the new roles
 * already applied to their live connections: the roster panel regroups
 * (it groups by role from its own list), and each copy of the initiative
 * order, of the map the table is on and of its drawings is sent again as
 * the new roles see it. A spectator on a lit map is sent no tokens, a player their own and
 * what they see, a GM every hidden creature and its notes.
 */
async function followNewRoles(campaignId: string, userIds: string[]): Promise<void> {
  await bestEffort('zones after a new role', () => zonesAfterMembers(getSocketInstance(), campaignId));
  for (const userId of userIds) announceRosterChange(userId, [campaignId], 'member.role');
  await syncStandIns(campaignId);
  await resendTable(campaignId);
}

/**
 * PUT /api/campaigns/:campaignId/members/:userId/role
 * Change a member's role in the campaign
 * Requires: Campaign GM role
 * Only ONE GM per campaign, cannot change GM's role
 */
router.put('/:campaignId/members/:userId/role', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, userId } = req.params;
    // The GM's value from an older version is read as GM.
    const given = normaliseRole(req.body.role);
    const role = Object.values(CampaignRole).find((option) => option === given);

    // Validate role
    if (!role) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Role must be GM, PLAYER, or SPECTATOR',
      });
    }

    // The member's role now, and the change, in one serializable transaction
    // (utils/serializable.ts): a GM hand-over landing in between could
    // otherwise give this member the seat just before this took it away,
    // leaving the campaign with no GM, or a second GM could be made.
    const outcome = await inSerializableTransaction(async (tx) => {
      const membership = await tx.campaignMembership.findUnique({
        where: { userId_campaignId: { userId, campaignId } },
        select: { role: true },
      });
      if (!membership) {
        return { ok: false, refused: { status: 404, error: 'Not Found', message: 'User is not a member of this campaign' } } as const;
      }

      // CRITICAL: Cannot change the GM's role
      if (membership.role === 'GM') {
        return { ok: false, refused: { status: 400, error: 'Bad Request', message: 'Cannot change the DM\'s role' } } as const;
      }

      // CRITICAL: Cannot promote to GM while the campaign has one (only one GM per campaign)
      if (role === 'GM' && (await tx.campaignMembership.findFirst({ where: { campaignId, role: 'GM' }, select: { userId: true } }))) {
        return {
          ok: false,
          refused: {
            status: 400,
            error: 'Bad Request',
            message: 'Campaign already has a DM. Only one DM per campaign is allowed.',
          },
        } as const;
      }

      const updated = await tx.campaignMembership.update({
        where: { userId_campaignId: { userId, campaignId } },
        data: { role },
        include: {
          user: { select: MEMBER_USER_SELECT },
        },
      });
      if (role === 'GM') {
        await takeOffShownLists(tx, userId, [campaignId]);
        await dateSharedLore(tx, userId, campaignId);
      }
      return { ok: true, updated } as const;
    });
    if (!outcome.ok) {
      return res.status(outcome.refused.status).json({ error: outcome.refused.error, message: outcome.refused.message });
    }
    const updatedMembership = outcome.updated;

    // Same reason as the GM transfer below: a socket caches its role from when
    // it authenticated, so a demotion has to reach any open connection or the
    // person keeps what they had until they reload.
    try {
      await applyRoleToLiveSockets(userId, campaignId, role);
      // And every open page, the member's own included, so the controls
      // follow the role without a reload (the client patches its list).
      broadcastToCampaign(campaignId, 'campaign.role.changed', { campaignId, userId, role });
      await followNewRoles(campaignId, [userId]);
    } catch (error) {
      logger.error('Member role updated but live sockets were not', { err: error, userId, campaignId });
    }

    return res.status(200).json({
      message: 'Member role updated successfully',
      membership: updatedMembership,
    });
  } catch (error) {
    logger.error('Error updating member role', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to update member role.',
    });
  }
});

/**
 * PUT /api/campaigns/:campaignId/members/:userId/color
 * A member's colour at the table: the member themselves or the GM, one of the
 * palette colours no other member holds.
 */
router.put('/:campaignId/members/:userId/color', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, userId } = req.params;
    if (userId !== req.session.userId && req.campaignMembership!.role !== 'GM') {
      return res.status(403).json({ error: 'Forbidden', message: "Only the DM can change another member's color" });
    }
    const color = PLAYER_COLORS.find((c) => c === req.body?.color);
    if (!color) {
      return res.status(400).json({ error: 'Validation Error', message: 'Choose one of the table colors' });
    }
    // Under the joins' lock, or a join could be giving out this very colour and fail on it.
    // The unique index refuses a colour someone else holds.
    const { count } = await prisma.$transaction(async (tx) => {
      await lockMemberColors(tx, campaignId);
      return tx.campaignMembership.updateMany({ where: { campaignId, userId }, data: { color } });
    });
    if (!count) {
      return res.status(404).json({ error: 'Not Found', message: 'User is not a member of this campaign' });
    }
    announceRosterChange(userId, [campaignId], 'member.color');
    return res.status(200).json({ color });
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') {
      return res.status(409).json({ error: 'Conflict', message: 'Another member already has that color' });
    }
    logger.error('Error updating member color', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update the color.' });
  }
});

/**
 * PUT /api/campaigns/:campaignId/gm
 * Hand the GM seat to another member of the campaign.
 * Requires: the sitting GM, the campaign owner, or a platform admin
 *
 * Also answered at PUT /api/campaigns/:campaignId/dm, the path versions
 * before 1.7.0 gave it, so a script or a browser tab made for one still
 * works.
 *
 * A dedicated route rather than a loosening of the role endpoint above, which
 * still refuses to touch a GM. Promoting one member and demoting the other are
 * one action, not two: done separately the campaign is briefly observable with
 * two GMs or none, and a failure between them would strand it that way.
 *
 * The campaign's `ownerId` is deliberately untouched. Ownership and the GM role
 * are separate, and keeping them separate is what lets an owner hand the game to
 * somebody else — a co-host, or an automated GM account — and stay at the table
 * as a player without giving away the campaign itself.
 */
async function transferGMSeat(req: AuthenticatedRequest, res: Response) {
  try {
    const { campaignId } = req.params;
    const callerId = req.session.userId!;
    const platformRole = req.session.platformRole!;

    const parsed = TransferGMSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid transfer request',
      });
    }
    const { userId: incomingId } = parsed.data;

    // A campaign the caller is not in, does not own and cannot run as an
    // admin answers as one that is not there; a member who may not hand the
    // seat over is told so below.
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { ownerId: true, memberships: { where: { userId: callerId }, select: { userId: true } } },
    });

    if (!campaign || (platformRole !== 'ADMIN' && campaign.ownerId !== callerId && campaign.memberships.length === 0)) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Campaign not found',
      });
    }

    // Who may hand the seat over, who holds it, and the hand-over itself, in
    // one serializable transaction (utils/serializable.ts), so the one-GM rule
    // cannot be caught half-applied. Two hand-overs at once each read the same
    // sitting GM and each seated their own member, leaving two GMs; now the
    // second one runs again and sees the first.
    const transfer = await inSerializableTransaction(async (tx) => {
      if (!(await canTransferGM(callerId, campaignId, platformRole, tx))) {
        return {
          ok: false,
          refused: { status: 403, error: 'Forbidden', message: 'Only the DM, the campaign owner, or an admin can transfer the DM role' },
        } as const;
      }

      const incoming = await tx.campaignMembership.findUnique({
        where: { userId_campaignId: { userId: incomingId, campaignId } },
        select: { role: true },
      });
      if (!incoming) {
        return { ok: false, refused: { status: 404, error: 'Not Found', message: 'That user is not a member of this campaign' } } as const;
      }
      if (incoming.role === 'GM') {
        return { ok: false, refused: { status: 400, error: 'Bad Request', message: 'That member is already the DM' } } as const;
      }

      // Every GM row is stepped down, so a campaign an older version left with
      // two GMs comes out of this with one. A campaign with no GM row is not
      // supposed to happen, but it is recoverable and this route is how you
      // would recover it, so it is seated rather than the transfer refused.
      const sitting = await tx.campaignMembership.findMany({
        where: { campaignId, role: 'GM' },
        select: { userId: true },
      });
      // A player taking the seat keeps their characters the table's (Character.npc): marked before their role, by
      // which an unmarked sheet is read, turns GM.
      if (incoming.role === 'PLAYER') {
        await tx.character.updateMany({ where: { campaignId, userId: incomingId, npc: null }, data: { npc: false } });
      }
      if (sitting.length > 0) {
        await tx.campaignMembership.updateMany({ where: { campaignId, role: 'GM' }, data: { role: 'PLAYER' } });
      }
      await tx.campaignMembership.update({
        where: { userId_campaignId: { userId: incomingId, campaignId } },
        data: { role: 'GM' },
      });
      // The GM sees every document, and the lists name players alone.
      await takeOffShownLists(tx, incomingId, [campaignId]);
      await dateSharedLore(tx, incomingId, campaignId);
      // The NPC sheets go with the seat (Character.npc, services/sheetHp.ts): marked, and the new GM's, so the old GM,
      // a player now, reads none of them as their owner and no player reads them as his. A sheet of his not marked yet
      // is one he kept as GM: an NPC. His marked player characters stay his.
      // shortcut: the new GM may pass MAX_CHARACTERS_PER_USER this way; count it in if a table ever gets near.
      const npcs = await tx.character.findMany({
        where: { campaignId, userId: { in: sitting.map((m) => m.userId) }, OR: [{ npc: true }, { npc: null }] },
        select: { id: true, userId: true },
      });
      if (npcs.length > 0) {
        await tx.character.updateMany({ where: { id: { in: npcs.map((c) => c.id) } }, data: { userId: incomingId, npc: true } });
        for (const c of npcs) {
          await removeFromMemberCharacters(tx, c.userId, campaignId, c.id);
          await addToMemberCharacters(tx, incomingId, campaignId, c.id);
        }
      }
      return { ok: true, steppedDown: sitting.map((m) => m.userId), moved: npcs } as const;
    });
    if (!transfer.ok) {
      return res.status(transfer.refused.status).json({ error: transfer.refused.error, message: transfer.refused.message });
    }
    const steppedDown = transfer.steppedDown;
    const outgoing = steppedDown.length > 0 ? { userId: steppedDown[0] } : null;

    const memberships = await prisma.campaignMembership.findMany({
      where: { campaignId },
      include: {
        user: { select: MEMBER_USER_SELECT },
      },
    });

    // Bring any live connections into line before telling anyone the seat has
    // moved. Sockets cache the role from when they authenticated, so until this
    // runs the outgoing GM still holds GM powers over an open connection and the
    // incoming one cannot use theirs. Best-effort: a socket layer that is not up
    // must not fail a transfer that is already committed.
    try {
      for (const previous of steppedDown) {
        await applyRoleToLiveSockets(previous, campaignId, 'PLAYER');
      }
      await applyRoleToLiveSockets(incomingId, campaignId, 'GM');
      // The NPC sheets that went with the seat: the new GM's and the old GM's pages refetch their roster.
      for (const c of transfer.moved) {
        for (const to of new Set([incomingId, c.userId])) {
          broadcastToUser(to, 'roster.updated', { action: 'character.assigned', characterId: c.id, userId: incomingId, campaignId });
        }
      }

      // Sent under the name and with the fields versions before 1.7.0 used
      // as well, for this release, so a tab or script made for one still
      // hears that the seat moved.
      const transferred = {
        campaignId,
        previousGmId: outgoing?.userId ?? null,
        newGmId: incomingId,
        previousDmId: outgoing?.userId ?? null,
        newDmId: incomingId,
      };
      broadcastToCampaign(campaignId, 'campaign.gm.transferred', transferred);
      broadcastToCampaign(campaignId, 'campaign.dm.transferred', transferred);
      await followNewRoles(campaignId, [...steppedDown, incomingId]);
    } catch (error) {
      logger.error('GM transfer committed but live sockets were not updated', {
        err: error,
        campaignId,
      });
    }

    logger.info('campaign.gm.transferred', {
      campaignId,
      from: outgoing?.userId ?? null,
      to: incomingId,
      by: callerId,
    });

    // The caller may be the old GM, a player now: another member's NPC sheet ids go to the GM alone.
    const caller = { userId: callerId, role: memberships.find((m) => m.userId === callerId)?.role };
    const callerReads = await readableSheetIds(campaignId, caller);
    return res.status(200).json({
      message: 'DM role transferred successfully',
      memberships: memberships.map((m) => membershipForReader(m, caller, callerReads)),
    });
  } catch (error) {
    logger.error('Error transferring DM role', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to transfer the DM role.',
    });
  }
}

router.put('/:campaignId/gm', authenticated, transferGMSeat);
router.put('/:campaignId/dm', authenticated, transferGMSeat);

/**
 * GET /api/campaigns/admin/all
 * Get all campaigns in the system (Admin only)
 * Requires: Admin role
 */
router.get('/admin/all', adminOnly, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const campaigns = await prisma.campaign.findMany({
      include: {
        owner: {
          select: {
            id: true,
            displayName: true,
            email: true,
          },
        },
        _count: {
          select: {
            memberships: true,
            maps: true,
            characters: true,
          },
        },
      },
    });

    return res.status(200).json({ campaigns });
  } catch (error) {
    logger.error('Error fetching all campaigns', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch campaigns.',
    });
  }
});

/** The page of a history asked for by `limit` (50 without one) and `cursor`, or why there is none. */
function pageAsked(query: Request['query']): { limit: number; cursor: { createdAt: Date; id: string } | null } | { refusal: string } {
  const { limit: rawLimit = '50', cursor: rawCursor } = query;
  const limit = parseInt(rawLimit as string, 10);
  if (isNaN(limit) || limit < 1 || limit > MAX_CHAT_HISTORY_PAGE) return { refusal: `Limit must be between 1 and ${MAX_CHAT_HISTORY_PAGE}` };
  if (rawCursor === undefined) return { limit, cursor: null };
  // A cursor names where the last page stopped. Anything this server did not
  // mint is refused rather than quietly restarting from the newest message,
  // which would read as history that loops.
  const cursor = decodeMessageCursor(rawCursor);
  return cursor ? { limit, cursor } : { refusal: 'Invalid cursor' };
}

/**
 * GET /api/campaigns/:campaignId/messages
 * Get chat messages for a campaign
 * Requires: Campaign member
 * Chat Messages - Load last 50 messages with pagination
 *
 * A whisper is sent to the two people it is between, its sender and its
 * recipient, and to nobody else: the GM reads only their own.
 */
router.get('/:campaignId/messages', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const userId = req.session.userId!;
    // `before` was once sent by the client and never read here. It is still
    // ignored rather than rejected, so an older client keeps working — it simply
    // gets the newest page, which is what it got before.
    const asked = pageAsked(req.query);
    if ('refusal' in asked) return res.status(400).json({ error: 'Validation Error', message: asked.refusal });
    const { limit: limitNum, cursor } = asked;

    const isGm = req.campaignMembership?.role === 'GM';
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { showOlderMessages: true } });
    const from = historyFrom(req.campaignMembership, campaign?.showOlderMessages === true);
    // One row beyond the page: its presence is what says there is more, exactly,
    // where a count of all messages cannot — the count would include the dice
    // rows this endpoint filters out.
    const rows = await prisma.message.findMany({
      where: {
        campaignId,
        // `not` rather than a list of the types to keep: a MessageType added
        // later then shows up in chat by default instead of silently vanishing.
        //
        // Dice rolls are not chat. They are served from the DiceRoll table,
        // which has `secret` as a real column and a clear-history watermark;
        // these rows carry the flag only inside unindexed metadata, so serving
        // them here would leak hidden rolls.
        type: { not: 'DICE_ROLL' },
        // Each condition in its own OR, both under AND: two OR keys side by
        // side would be one object key, and whichever came last would drop
        // the other, the cursor or the whisper rule.
        AND: [
          // The type marks a whisper private and the recipient says who it is
          // for. A whisper whose recipient's account was deleted has no
          // recipient left, and stays its sender's alone.
          messagesVisibleTo(userId, isGm),
          messagesSince(userId, from),
          ...(cursor ? [createdBefore(cursor)] : []),
        ],
      },
      include: MESSAGE_INCLUDE,
      // createdAt alone is not unique — a burst of system messages lands in one
      // millisecond — and paging needs a total order or rows on the boundary are
      // skipped or repeated. The existing [campaignId, createdAt] index carries
      // this; the id tiebreak is resolved without one.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limitNum + 1,
    });

    const hasMore = rows.length > limitNum;
    const page = hasMore ? rows.slice(0, limitNum) : rows;
    const last = page[page.length - 1];

    return res.status(200).json({
      messages: page.map((row) => messageAsSent(row, userId, isGm)),
      pagination: {
        limit: limitNum,
        hasMore,
        nextCursor: hasMore && last ? encodeMessageCursor(last.createdAt, last.id) : null,
      },
    });
  } catch (error) {
    logger.error('Error fetching messages', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch messages.',
    });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/messages/join-leave
 * Remove the legacy "X has joined / has left the campaign" system messages.
 * Requires: Campaign GM role
 *
 * Those messages are no longer written — they fired on every refresh and every
 * brief disconnect, and presence in the roster says the same thing better. Rows
 * already in the database are left alone on upgrade rather than deleted behind
 * the GM's back, since a chat log is a record of a session. This is how a GM
 * clears the backlog when they want to.
 *
 * Matched on `metadata.action`, deliberately NOT on the message text: the
 * wording is display copy and could reasonably change or be translated, while
 * the action tag is what the writer actually meant.
 */
router.delete('/:campaignId/messages/join-leave', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;

    const result = await prisma.message.deleteMany({
      where: {
        campaignId,
        type: 'SYSTEM',
        OR: [
          { metadata: { path: ['action'], equals: 'user.joined' } },
          { metadata: { path: ['action'], equals: 'user.left' } },
        ],
      },
    });

    logger.info('Cleared join/leave messages', { campaignId, count: result.count });

    return res.status(200).json({
      message:
        result.count === 0
          ? 'No join or leave messages to clear'
          : `Cleared ${result.count} join and leave ${result.count === 1 ? 'message' : 'messages'}`,
      deleted: result.count,
    });
  } catch (error) {
    logger.error('Error clearing join/leave messages', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to clear join and leave messages.',
    });
  }
});

/**
 * GET /api/campaigns/:campaignId/log
 * One page of the campaign's log, newest first: free rolls, combat events with
 * their rolls and chat messages in one stream, each as this member may see it
 * (services/campaignLog.ts).
 * Requires: Campaign member
 */
router.get('/:campaignId/log', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const asked = pageAsked(req.query);
    if ('refusal' in asked) return res.status(400).json({ error: 'Validation Error', message: asked.refusal });
    const reader = { userId: req.session.userId!, role: req.campaignMembership?.role, joinedAt: req.campaignMembership?.joinedAt };
    return res.status(200).json(await campaignLogPage(req.params.campaignId, reader, asked.limit, asked.cursor));
  } catch (error) {
    logger.error('Error fetching the campaign log', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch the log.',
    });
  }
});

/**
 * GET /api/campaigns/:campaignId/dice-rolls
 * Roll history for a campaign, newest first.
 * Requires: Campaign member
 *
 * Rolls have always been written to the database; nothing read them back, so
 * the dice panel started empty after every refresh. This is that read side.
 *
 * SECURITY: secret rolls are the reason this endpoint cannot be a plain
 * "last N rolls for this campaign". The live socket path sends a secret roll
 * only to the person who made it and to GMs; replaying history without the same
 * restriction would hand every player the GM's hidden rolls the moment they
 * pressed refresh — a worse bug than the one being fixed. The visibility filter
 * is applied in the query below, server-side, and must stay there: filtering in
 * the client would still ship the rolls over the wire.
 */
router.get('/:campaignId/dice-rolls', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const { limit = '50', offset = '0' } = req.query;

    const limitNum = parseInt(limit as string, 10);
    const offsetNum = parseInt(offset as string, 10);

    if (isNaN(limitNum) || limitNum < 1 || limitNum > 100) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Limit must be between 1 and 100',
      });
    }

    if (isNaN(offsetNum) || offsetNum < 0) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Offset must be a non-negative number',
      });
    }

    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { rollHistoryClearedAt: true, showOlderMessages: true },
    });

    if (!campaign) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Campaign not found',
      });
    }

    // Role comes from the membership the campaignMember middleware loaded, not
    // from campaign.ownerId — a co-GM by membership is a GM here too.
    const isGM = req.campaignMembership?.role === 'GM';
    const userId = req.session.userId!;

    const where = {
      campaignId,
      // Rolls from before the GM last cleared the history stay in the table for
      // audit, but are not served; nor are others' from before this member joined.
      ...rollsSince(userId, campaign.rollHistoryClearedAt, historyFrom(req.campaignMembership, campaign.showOlderMessages)),
      // A GM sees everything. Everyone else sees public rolls plus their own
      // secret ones — never someone else's.
      ...rollsVisibleTo(userId, isGM),
    };

    const [totalCount, rolls] = await Promise.all([
      prisma.diceRoll.count({ where }),
      prisma.diceRoll.findMany({
        where,
        include: ROLL_INCLUDE,
        // rolledAt has millisecond precision, so a table rolling at once can
        // produce ties; the id keeps their order the same on every request
        // and across pages.
        orderBy: [{ rolledAt: 'desc' }, { id: 'desc' }],
        take: limitNum,
        skip: offsetNum,
      }),
    ]);

    // A combat event's rolls only for who is sent the event, a target's save only for who is sent the target (services/combatEvents.ts).
    // shortcut: rolls kept back here still count in `total` and the page size; count them in the query if a page ever looks short.
    const { kept, free } = await combatRollsKeptFrom(campaignId, userId, req.campaignMembership?.role, rolls.flatMap((r) => (r.combatEventId ? [r.combatEventId] : [])));
    const formattedRolls = await rollsAsSent(campaignId, rolls.filter((roll) => !kept.has(roll.id)).map((roll) => (free.has(roll.id) ? { ...roll, combatEventId: null } : roll)), { userId, role: req.campaignMembership?.role });

    return res.status(200).json({
      rolls: formattedRolls,
      pagination: {
        total: totalCount,
        limit: limitNum,
        offset: offsetNum,
        hasMore: offsetNum + limitNum < totalCount,
      },
    });
  } catch (error) {
    logger.error('Error fetching dice rolls', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch dice rolls.',
    });
  }
});

// ============================================
// PERSONAL NOTES
//
// A player's own notes, in Markdown. Private to whoever wrote them — the GM
// included. `Session.notes` is the shared recap; this is not that.
//
// SECURITY: every query below is scoped by `req.session.userId` as well as the
// campaign, and never by an id taken from the request. A note that is not the
// caller's answers **404 rather than 403**, deliberately: 403 would confirm the
// id exists, which is itself a disclosure to someone with no business knowing.
// ============================================

/**
 * Mistwarden, 2026-12-11: lore its author, the campaign's GM, has shared with
 * its members. The author must still be the GM, so a note stops being served
 * when its writer is no longer one; notes of any other kind never are.
 */
const sharedGmLore = (campaignId: string) => ({
  kind: 'lore',
  shared: true,
  user: { campaignMemberships: { some: { campaignId, role: 'GM' as const } } },
});

/**
 * A member who takes the GM's seat brings lore they shared as GM before: the
 * players see it from now on. Raw, as an update through Prisma would also date
 * the text (updatedAt).
 */
async function dateSharedLore(tx: Prisma.TransactionClient, userId: string, campaignId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE "PersonalNote" SET "sharedAt" = ${new Date()}
    WHERE "userId" = ${userId} AND "campaignId" = ${campaignId} AND kind = 'lore' AND shared`;
}

/**
 * The GM's shared lore as another member reads it: without its author's id,
 * the folder it is filed in and its place there, and with one time, since
 * when they see it (utils/shownAt.ts).
 * shortcut: sent as `updatedAt` too, which a page from before `shownAt` shows; drop it once a release has carried both.
 */
function loreForMember<T extends { userId: string; createdAt: Date; sharedAt: Date | null; folder: string | null; sortIndex: number | null }>(note: T, joinedAt: Date) {
  const { userId: _author, createdAt: _createdAt, sharedAt, folder: _folder, sortIndex: _sortIndex, ...rest } = note;
  const shownAt = seenSince(sharedAt, joinedAt);
  return { ...rest, shownAt, updatedAt: shownAt, fromGm: true };
}

/** What opening a note says about `shared`: refused unless the writer is the GM and the note is lore. */
function sharedRefusal(res: Response, role: string | undefined, kind: string): Response | null {
  if (role !== 'GM') return res.status(403).json({ error: 'Forbidden', message: 'Only the DM can share a note with the players' });
  if (kind !== 'lore') return res.status(400).json({ error: 'Validation Error', message: 'Only a lore note can be shared' });
  return null;
}

/** Whether the players read a note, for the event below: its writer is the GM, and it is lore they shared. */
const isSharedLore = (role: string | undefined, note: { kind: string; shared: boolean } | null) => role === 'GM' && note?.kind === 'lore' && note.shared;

/**
 * Tell the campaign that the lore its members read changed: a note was shared, hidden or deleted. The event their lists
 * of documents already wait for, as lore stands among them (Handouts); it names no note. Nobody is told of an edit or a
 * new title, as the server never says when a shared note was last changed (loreForMember). Never throws: the change is saved.
 */
function announceLore(campaignId: string, before: boolean, after: boolean): void {
  if (before === after) return;
  try {
    broadcastToCampaign(campaignId, 'documents.changed', { campaignId });
  } catch (error) {
    logger.warn('Lore change not announced; the change stands', { err: error, campaignId });
  }
}

/**
 * GET /api/campaigns/:campaignId/notes
 * The caller's own notes for this campaign, most recently edited first.
 * Requires: Campaign membership (any role)
 *
 * Titles only. A note runs to tens of thousands of characters, and a list that
 * shipped every body would move megabytes each time the panel opened; the body
 * is fetched when a note is actually opened.
 */
router.get('/:campaignId/notes', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const notes = await prisma.personalNote.findMany({
      where: { campaignId: req.params.campaignId, OR: [{ userId }, sharedGmLore(req.params.campaignId)] },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, userId: true, title: true, kind: true, shared: true, folder: true, sortIndex: true, createdAt: true, updatedAt: true, sharedAt: true },
    });
    // The GM's shared lore comes marked fromGm, after the caller's own notes and newest shown first, so its order says nothing of the GM's folders.
    const own = notes.filter((n) => n.userId === userId).map(({ userId: _author, sharedAt: _sharedAt, ...n }) => ({ ...n, fromGm: false }));
    const lore = notes.filter((n) => n.userId !== userId).map((n) => loreForMember(n, req.campaignMembership!.joinedAt)).sort(byShownAt);
    // Mistwarden, 2026-12-05: in the Notes panel's order, by folder and
    // place (utils/folders.ts), with the caller's own folders in order.
    const folders = orderedFolders(own.map((n) => n.folder), await noteFolderOrder(req.params.campaignId, userId));
    return res.status(200).json({ notes: [...inFolderOrder(own, folders, (n) => n.title), ...lore], folders });
  } catch (error) {
    logger.error('Error fetching personal notes', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to fetch notes.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/notes
 * Start a new note. Requires: Campaign membership (any role)
 */
router.post('/:campaignId/notes', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = CreatePersonalNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid note',
      });
    }

    const { campaignId } = req.params;
    const userId = req.session.userId!;

    if (parsed.data.shared) {
      const refused = sharedRefusal(res, req.campaignMembership?.role, parsed.data.kind ?? 'note');
      if (refused) return refused;
    }

    const existing = await prisma.personalNote.count({ where: { campaignId, userId } });
    if (existing >= MAX_NOTES_PER_CAMPAIGN) {
      return res.status(400).json({
        error: 'Validation Error',
        message: `You already have ${MAX_NOTES_PER_CAMPAIGN} notes in this campaign. Delete one to make room.`,
      });
    }

    const note = await prisma.$transaction(async (tx) => {
      const created = await tx.personalNote.create({
        data: {
          campaignId,
          userId,
          title: parsed.data.title,
          content: parsed.data.content ?? '',
          ...(parsed.data.kind ? { kind: parsed.data.kind } : {}),
          ...(parsed.data.shared ? { shared: true, sharedAt: new Date() } : {}),
        },
      });
      const at = await placement(created, parsed.data, (folder) => noteSiblings(tx, created, folder));
      return at ? tx.personalNote.update({ where: { id: created.id }, data: at }) : created;
    });
    announceLore(campaignId, false, isSharedLore(req.campaignMembership?.role, note));

    return res.status(201).json({ note });
  } catch (error) {
    logger.error('Error creating personal note', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to create note.' });
  }
});

/**
 * GET /api/campaigns/:campaignId/notes/download
 * Every one of the caller's own notes here with its text, most recently edited
 * first, and their dice macros, for the Download button: the answer of
 * GET /api/campaigns/left/:campaignId/notes, for a member. Nobody else's notes
 * are in it, not the lore the GM shares with the caller either. Before the
 * route with :noteId, which would take "download" for one.
 * Requires: Campaign membership (any role)
 */
router.get('/:campaignId/notes/download', campaignMember, leftNotesDownloadLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const author = { userId: req.session.userId!, campaignId: req.params.campaignId };
    const [titles, macros] = await Promise.all([
      prisma.personalNote.findMany({ where: author, orderBy: { updatedAt: 'desc' }, select: { id: true } }),
      prisma.diceMacro.findMany({ where: author, orderBy: { createdAt: 'asc' } }),
    ]);
    await sendNotes(res, author, titles.map((n) => n.id), { macros });
    return res;
  } catch (error) {
    return downloadFailed(req, res, error, 'a campaign');
  }
});

/**
 * GET /api/campaigns/:campaignId/notes/download/campaign
 * The campaign's notes: the GM's lore and the lore a former GM shared with the
 * table, each with its text and its author's name, most recently edited first,
 * and every session's recap, oldest first. Personal notes are private to their
 * author, the GM included: no player's note is in it, a player's own lore
 * neither, nor lore a former GM never shared. Only a GM can share lore, so
 * `shared` on somebody else's says that they shared it while they were.
 * Requires: Campaign GM role
 */
router.get('/:campaignId/notes/download/campaign', campaignGM, leftNotesDownloadLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const readable = { campaignId, kind: 'lore', OR: [{ userId: req.session.userId! }, { shared: true }] };
    const [titles, sessions] = await Promise.all([
      prisma.personalNote.findMany({ where: readable, orderBy: { updatedAt: 'desc' }, select: { id: true } }),
      prisma.session.findMany({
        where: { campaignId, notes: { not: null } },
        orderBy: { sessionNumber: 'asc' },
        select: { id: true, sessionNumber: true, startedAt: true, endedAt: true, notes: true },
      }),
    ]);
    await sendNotes(res, readable, titles.map((n) => n.id), { sessions }, true);
    return res;
  } catch (error) {
    return downloadFailed(req, res, error, 'a campaign');
  }
});

/**
 * GET /api/campaigns/:campaignId/notes/:noteId
 * One note, body included. Requires: Campaign membership, and authorship.
 */
router.get('/:campaignId/notes/:noteId', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const found = await prisma.personalNote.findFirst({
      where: {
        id: req.params.noteId,
        campaignId: req.params.campaignId,
        // Its author's, or the GM's lore shared with the campaign (read-only: the write routes stay author-only).
        OR: [{ userId }, sharedGmLore(req.params.campaignId)],
      },
    });

    if (!found) {
      return res.status(404).json({ error: 'Not Found', message: 'Note not found' });
    }

    return res.status(200).json({ note: found.userId === userId ? { ...found, fromGm: false } : loreForMember(found, req.campaignMembership!.joinedAt) });
  } catch (error) {
    logger.error('Error fetching personal note', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to fetch note.' });
  }
});

/** The caller's note folders in order (CampaignMembership.noteFolderOrder). */
async function noteFolderOrder(campaignId: string, userId: string): Promise<unknown> {
  const membership = await prisma.campaignMembership.findUnique({
    where: { userId_campaignId: { userId, campaignId } },
    select: { noteFolderOrder: true },
  });
  return membership?.noteFolderOrder ?? [];
}

/**
 * PUT /api/campaigns/:campaignId/notes/folders
 * The order of the caller's note folders: every folder path, siblings in the
 * order wanted. Kept on the caller's membership, never sent to anyone else.
 * Answers their folders as the note list orders them. Before the route with
 * :noteId, which would take "folders" for one.
 * Requires: Campaign membership (any role)
 */
router.put('/:campaignId/notes/folders', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = FolderOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid folder order' });
    }
    const { campaignId } = req.params;
    const userId = req.session.userId!;
    const folders = [...new Set(parsed.data.folders as string[])];
    await prisma.campaignMembership.update({
      where: { userId_campaignId: { userId, campaignId } },
      data: { noteFolderOrder: folders },
      select: { id: true },
    });
    const notes = await prisma.personalNote.findMany({ where: { campaignId, userId }, select: { folder: true } });
    return res.status(200).json({ folders: orderedFolders(notes.map((n) => n.folder), folders) });
  } catch (error) {
    logger.error('Error ordering note folders', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to order the folders.' });
  }
});

/**
 * PUT /api/campaigns/:campaignId/notes/:noteId
 * Rename a note, replace its body, or both; or move it to a folder or a
 * place in its folder.
 * Requires: Campaign membership, and authorship.
 */
router.put('/:campaignId/notes/:noteId', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = UpdatePersonalNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid note',
      });
    }

    // Scoped lookup first: the id used in the update below is one this caller
    // has already been proven to own, rather than one taken from the request.
    const owned = await prisma.personalNote.findFirst({
      where: {
        id: req.params.noteId,
        campaignId: req.params.campaignId,
        userId: req.session.userId!,
      },
      select: { id: true, campaignId: true, userId: true, folder: true, kind: true, title: true, content: true, shared: true },
    });

    if (!owned) {
      return res.status(404).json({ error: 'Not Found', message: 'Note not found' });
    }

    // A note moved to another kind lands where its title falls there, unless
    // the request says where; places are per kind.
    const kind = parsed.data.kind ?? owned.kind;
    if (parsed.data.shared) {
      const refused = sharedRefusal(res, req.campaignMembership?.role, kind);
      if (refused) return refused;
    }
    // What a former GM writes on in lore they had shared is theirs alone: nobody reads it in the app, so the sharing ends and
    // the campaign's download (/notes/download/campaign) leaves the note out.
    const rewrittenByFormerGm = req.campaignMembership?.role !== 'GM'
      && ((parsed.data.title !== undefined && parsed.data.title !== owned.title) || (parsed.data.content !== undefined && parsed.data.content !== owned.content));
    const note = await prisma.$transaction(async (tx) => {
      const at = await placement(owned, parsed.data, (folder) => noteSiblings(tx, { ...owned, kind }, folder));
      // Dated only where the players do not see it yet, by the row as it is now: another request may have shared or hidden it since.
      const [stored] = parsed.data.shared
        ? await tx.$queryRaw<Array<{ shared: boolean }>>`SELECT shared AND kind = 'lore' AS shared FROM "PersonalNote" WHERE id = ${owned.id} FOR UPDATE`
        : [];
      return tx.personalNote.update({
        where: { id: owned.id },
        data: {
          ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
          ...(parsed.data.content !== undefined ? { content: parsed.data.content } : {}),
          ...(kind !== owned.kind ? { kind, sortIndex: null, shared: false } : {}),
          ...(parsed.data.shared !== undefined ? { shared: parsed.data.shared } : {}),
          ...(rewrittenByFormerGm ? { shared: false } : {}),
          ...(stored && !stored.shared ? { sharedAt: new Date() } : {}),
          ...at,
        },
      });
    });
    const role = req.campaignMembership?.role;
    announceLore(req.params.campaignId, isSharedLore(role, owned), isSharedLore(role, note));

    return res.status(200).json({ note });
  } catch (error) {
    logger.error('Error updating personal note', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update note.' });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/notes/:noteId
 * Requires: Campaign membership, and authorship.
 */
router.delete('/:campaignId/notes/:noteId', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const where = { id: req.params.noteId, campaignId: req.params.campaignId, userId: req.session.userId! };
    // Read only for who is told afterwards.
    const was = await prisma.personalNote.findFirst({ where, select: { kind: true, shared: true } });
    // deleteMany rather than delete: the whole ownership scope goes into the
    // one statement, so there is no window between checking and deleting.
    const { count } = await prisma.personalNote.deleteMany({ where });

    if (count === 0) {
      return res.status(404).json({ error: 'Not Found', message: 'Note not found' });
    }

    announceLore(req.params.campaignId, isSharedLore(req.campaignMembership?.role, was), false);

    return res.status(200).json({ message: 'Note deleted' });
  } catch (error) {
    logger.error('Error deleting personal note', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to delete note.' });
  }
});

/**
 * Saved dice macros — a player's own named rolls for one campaign.
 *
 * Scoped and answered exactly the way personal notes are: every query carries
 * the session's own user id, and a macro belonging to someone else answers 404
 * rather than 403, so the response cannot confirm that the id exists. A macro is
 * private to whoever saved it, the GM included.
 *
 * The expression is validated on the way in — see `validators/diceMacros.ts` —
 * so a stored macro is always one that can actually be rolled.
 */

/**
 * GET /api/campaigns/:campaignId/sessions
 * Past sessions and the notes recorded when each one ended.
 * Requires: Campaign membership (any role)
 *
 * The GM has always been able to write notes when ending a session, and the
 * dialog said they were kept — but nothing read them back, so they were stored
 * and invisible. They were never private: the field is labelled "Session Notes"
 * and asks "What happened this session?", so every member can read them, which
 * is what a player wanting to remember last time needs.
 *
 * `savedState` is deliberately not selected. It is a large blob of token
 * positions kept for resuming, and nothing reading history needs it.
 */
router.get('/:campaignId/sessions', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;

    const sessions = await prisma.session.findMany({
      where: { campaignId },
      orderBy: { sessionNumber: 'desc' },
      // Bounded: a long-running campaign accumulates these indefinitely, and
      // nobody scrolls back a hundred sessions in a side panel.
      take: 50,
      select: {
        id: true,
        sessionNumber: true,
        startedAt: true,
        endedAt: true,
        closedMs: true,
        notes: true,
      },
    });

    return res.status(200).json({ sessions });
  } catch (error) {
    logger.error('Error fetching sessions', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch sessions.',
    });
  }
});

/**
 * PUT /api/campaigns/:campaignId/sessions/:sessionId/notes
 * Rewrite or clear the recap for a session that has already ended.
 * Requires: Campaign GM role
 *
 * Sessions were being ended with notes long before anything displayed them, so
 * the history list showed every recap ever written at once. A GM who had treated
 * that box as private working notes had no way to take them back. Sending an
 * empty string clears the recap outright.
 */
router.put('/:campaignId/sessions/:sessionId/notes', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, sessionId } = req.params;

    const parsed = UpdateSessionNotesSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid session notes',
      });
    }

    const trimmed = parsed.data.notes.trim();

    // Scoped by campaign as well as id, in one statement: `campaignGM` proves
    // the caller runs *this* campaign, and looking the session up separately
    // would leave a window between the check and the write. A session belonging
    // to someone else's campaign matches nothing and answers 404 — a 403 would
    // confirm the id exists.
    const updated = await prisma.session.updateMany({
      where: { id: sessionId, campaignId },
      data: { notes: trimmed.length > 0 ? trimmed : null },
    });

    if (updated.count === 0) {
      return res.status(404).json({ error: 'Not Found', message: 'Session not found' });
    }

    const session = await prisma.session.findUnique({
      where: { id: sessionId },
      select: { id: true, sessionNumber: true, startedAt: true, endedAt: true, closedMs: true, notes: true },
    });

    return res.status(200).json({ session });
  } catch (error) {
    logger.error('Error updating session notes', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to update session notes.',
    });
  }
});

/**
 * POST /api/campaigns/:campaignId/sessions
 * Start a new session
 * Requires: Campaign GM role
 * Starting a Session
 */
router.post('/:campaignId/sessions', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;

    // Refused while a session is open, running or paused: a paused one is
    // resumed or ended, or it would be left without an end time for good.
    // The campaign's status is not consulted, so a campaign an older version
    // left marked ACTIVE or PAUSED with no session open can start again.
    const outcome = await withSessionsHeld(campaignId, async (tx, campaign) => {
      if (!campaign) return sessionRefusal(404, 'Campaign not found');
      if (await openSession(tx, campaignId)) {
        return sessionRefusal(400, 'A session is already active or paused. Resume or end it first.');
      }
      const sessionNumber = await getNextSessionNumber(campaignId, tx);
      const session = await tx.session.create({ data: { campaignId, sessionNumber } });
      await tx.campaign.update({
        where: { id: campaignId },
        data: { status: 'ACTIVE', lastPlayedAt: new Date() },
      });
      return { session };
    });
    if ('refused' in outcome) return sendSessionRefusal(res, outcome);
    const { session } = outcome;
    const { sessionNumber } = session;

    // Send system message
    await sendSystemMessage(
      campaignId,
      `Session ${sessionNumber} has started!`,
      { sessionId: session.id, sessionNumber, action: 'session.started' }
    );

    await syncStandIns(campaignId);
    // Broadcast session.started so all connected clients update campaign status
    broadcastToCampaign(campaignId, 'session.started', {
      sessionId: session.id,
      sessionNumber,
      startedAt: session.startedAt.toISOString(),
    });

    return res.status(201).json({
      message: 'Session started successfully',
      session: {
        id: session.id,
        sessionNumber: session.sessionNumber,
        startedAt: session.startedAt,
      },
    });
  } catch (error) {
    logger.error('Error starting session', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to start session.',
    });
  }
});

/**
 * PUT /api/campaigns/:campaignId/sessions/:sessionId/pause
 * Pause the current session
 * Requires: Campaign GM role
 * Pausing a Session
 */
router.put('/:campaignId/sessions/:sessionId/pause', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, sessionId } = req.params;

    // The snapshot is taken under the hold, so an End sent at the same moment
    // waits, and then ends the session this left paused.
    const outcome = await withSessionsHeld(campaignId, async (tx, campaign) => {
      const session = await tx.session.findFirst({ where: { id: sessionId, campaignId } });
      if (!campaign || !session) return sessionRefusal(404, 'Session not found');
      if (session.endedAt) return sessionRefusal(400, 'Session has already ended');
      if (campaign.status === 'PAUSED') return sessionRefusal(400, 'Session is already paused');

      const gameState = await captureGameState(campaignId, sessionId, tx);
      await tx.session.update({ where: { id: sessionId }, data: { savedState: toJson(gameState) } });
      await tx.campaign.update({ where: { id: campaignId }, data: { status: 'PAUSED' } });
      return { session };
    });
    if ('refused' in outcome) return sendSessionRefusal(res, outcome);
    const { session } = outcome;

    // Send system message
    await sendSystemMessage(
      campaignId,
      `Session ${session.sessionNumber} is paused.`,
      { sessionId: session.id, sessionNumber: session.sessionNumber, action: 'session.paused' }
    );

    // Broadcast session.paused so all connected clients update campaign status
    broadcastToCampaign(campaignId, 'session.paused', {
      sessionId: session.id,
      sessionNumber: session.sessionNumber,
    });

    return res.status(200).json({
      message: 'Session paused successfully',
      stateSaved: true,
    });
  } catch (error) {
    logger.error('Error pausing session', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to pause session.',
    });
  }
});

/**
 * PUT /api/campaigns/:campaignId/sessions/:sessionId/end
 * End the current session and save state
 * Requires: Campaign GM role
 * Ending a Session
 */
router.put('/:campaignId/sessions/:sessionId/end', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, sessionId } = req.params;
    const parsed = EndSessionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid request',
      });
    }
    const saveState = parsed.data.saveState ?? true;
    const { notes } = parsed.data;

    const outcome = await withSessionsHeld(campaignId, async (tx, campaign) => {
      const session = await tx.session.findFirst({ where: { id: sessionId, campaignId } });
      if (!campaign || !session) return sessionRefusal(404, 'Session not found');
      if (session.endedAt) return sessionRefusal(400, 'Session has already ended');

      // Unticked, the snapshot taken at pause (if any) is kept as it was.
      const savedState = saveState ? toJson(await captureGameState(campaignId, sessionId, tx)) : undefined;
      await closeSession(tx, campaignId, sessionId, {
        endedAt: new Date(),
        ...(savedState !== undefined ? { savedState } : {}),
        // For a reopened session the dialog starts with the old ones, so these replace them.
        // Emptied clears them; a client that sends none keeps them.
        ...(notes != null ? { notes: notes.trim() || null } : {}),
      });
      return { session };
    });
    if ('refused' in outcome) return sendSessionRefusal(res, outcome);
    const { session } = outcome;

    await announceSessionEnded(
      campaignId,
      session,
      `Session ${session.sessionNumber} has ended.`,
      saveState,
    );
    inBackground('unanswered cards closed', () => closeUnanswered(new Date(), campaignId));

    return res.status(200).json({
      message: 'Session ended successfully',
      stateSaved: saveState,
    });
  } catch (error) {
    logger.error('Error ending session', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to end session.',
    });
  }
});

/**
 * POST /api/campaigns/:campaignId/sessions/:sessionId/reopen
 * Open the last ended session again, running: same number, notes and log.
 * Refused once a newer session was started.
 * Requires: Campaign GM role
 */
router.post('/:campaignId/sessions/:sessionId/reopen', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, sessionId } = req.params;

    const outcome = await withSessionsHeld(campaignId, async (tx, campaign) => {
      const session = await tx.session.findFirst({ where: { id: sessionId, campaignId } });
      if (!campaign || !session) return sessionRefusal(404, 'Session not found');
      if (await openSession(tx, campaignId)) {
        return sessionRefusal(400, 'A session is already active or paused. Resume or end it first.');
      }
      if (session.sessionNumber + 1 !== await getNextSessionNumber(campaignId, tx)) {
        return sessionRefusal(400, 'Only the last session can be reopened.');
      }
      const reopened = await tx.session.update({
        where: { id: sessionId },
        data: { endedAt: null, closedMs: { increment: Date.now() - (session.endedAt?.getTime() ?? Date.now()) } },
      });
      // lastPlayedAt also keeps the check for forgotten sessions off it (services/sessionEnd.ts).
      await tx.campaign.update({ where: { id: campaignId }, data: { status: 'ACTIVE', lastPlayedAt: new Date() } });
      return { session: reopened };
    });
    if ('refused' in outcome) return sendSessionRefusal(res, outcome);
    const { id, sessionNumber, startedAt, closedMs, notes } = outcome.session;

    await sendSystemMessage(
      campaignId,
      `Session ${sessionNumber} has been reopened.`,
      { sessionId: id, sessionNumber, action: 'session.reopened' }
    );

    // Whoever stood in for this session does again.
    await syncStandIns(campaignId);
    // The same event as a resume: the session is running again.
    broadcastToCampaign(campaignId, 'session.resumed', {
      sessionId: id,
      sessionNumber,
      startedAt: startedAt.toISOString(),
      closedMs,
      notes,
    });

    return res.status(200).json({
      message: 'Session reopened successfully',
      session: { id, sessionNumber, startedAt, closedMs, notes },
    });
  } catch (error) {
    logger.error('Error reopening session', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to reopen session.',
    });
  }
});

/**
 * PUT /api/campaigns/:campaignId/resume
 * Reopen the paused session. The snapshot taken at pause is not applied.
 * Requires: Campaign GM role
 * Resuming a Session
 */
router.put('/:campaignId/resume', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;

    // The live state is the state: everything is stored as it is played, so
    // the snapshot pause took is a record of where the break began and is
    // never written back. Restoring it undid whatever the GM did during the
    // break, silently: a token hidden then was shown to players again, a
    // moved one jumped back, an added one vanished, a map switch reverted.
    const outcome = await withSessionsHeld(campaignId, async (tx, campaign) => {
      const session = await openSession(tx, campaignId);
      if (!campaign || !session) return sessionRefusal(400, 'There is no paused session to resume');
      if (campaign.status !== 'PAUSED') return sessionRefusal(400, 'The session is not paused');
      await tx.campaign.update({
        where: { id: campaignId },
        data: { status: 'ACTIVE', lastPlayedAt: new Date() },
      });
      return { session };
    });
    if ('refused' in outcome) return sendSessionRefusal(res, outcome);
    const { session: lastSession } = outcome;

    // Send system message
    await sendSystemMessage(
      campaignId,
      `Session ${lastSession.sessionNumber} has been resumed!`,
      {
        sessionId: lastSession.id,
        sessionNumber: lastSession.sessionNumber,
        action: 'session.resumed',
      }
    );

    // Broadcast session.resumed so all connected clients update campaign status
    broadcastToCampaign(campaignId, 'session.resumed', {
      sessionId: lastSession.id,
      sessionNumber: lastSession.sessionNumber,
      startedAt: lastSession.startedAt.toISOString(),
      closedMs: lastSession.closedMs,
      notes: lastSession.notes,
    });

    return res.status(200).json({
      message: 'Session resumed successfully',
      session: {
        id: lastSession.id,
        sessionNumber: lastSession.sessionNumber,
        startedAt: lastSession.startedAt,
        closedMs: lastSession.closedMs,
        notes: lastSession.notes,
      },
    });
  } catch (error) {
    logger.error('Error resuming session', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to resume session.',
    });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// Campaign Export / Import
// ═══════════════════════════════════════════════════════════════════════════

/**
 * GET /api/campaigns/:campaignId/export
 * Export campaign as a .mistwarden ZIP archive.
 * Query params:
 *   includeAudio (boolean, default false)
 *   includeTokens (boolean, default true)
 *   includeNotes (boolean, default true): the caller's own notes
 * Requires: Campaign GM role. Per user: CAMPAIGN_ARCHIVE_RATE_LIMIT an hour
 * (20 by default), and one archive operation at a time.
 */
router.get('/:campaignId/export', campaignGM, downloadOnly, oneCampaignArchiveAtATime, campaignExportLimiter, async (req: AuthenticatedRequest, res: Response) => {
  await whileHoldingArchiveSlot(res, async () => {
    const { campaignId } = req.params;
    const includeAudio = req.query.includeAudio === 'true';
    const includeTokens = req.query.includeTokens !== 'false'; // default true
    const includeNotes = req.query.includeNotes !== 'false'; // default true

    logger.info('Campaign export started', { campaignId, includeAudio, includeTokens, includeNotes, userId: req.session.userId });

    let prepared: PreparedExport;
    try {
      prepared = await prepareCampaignExport(
        campaignId,
        { userId: req.session.userId!, isAdmin: req.session.platformRole === 'ADMIN' },
        { includeAudio, includeTokens, includeNotes }
      );
    } catch (error: unknown) {
      if (error instanceof ExportTooLargeError) {
        return res.status(422).json({ error: 'Export Too Large', message: error.message });
      }
      logger.error('Campaign export failed', { campaignId, error: errorMessage(error) });
      if (errorMessage(error) === 'Campaign not found') {
        return res.status(404).json({ error: 'Not Found', message: 'Campaign not found' });
      }
      return res.status(500).json({
        error: 'Export Failed',
        message: 'Failed to export campaign. Please try again.',
      });
    }

    // No Content-Length: the archive's size is known only once it is written.
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${prepared.filename}"`);
    try {
      await prepared.writeTo(res);
    } catch (error: unknown) {
      // Part of the archive may be on its way already, so there is no status
      // left to send. The response is cut off, which the browser reports as a
      // failed download, never as a finished but short one.
      logger.error('Campaign export stopped part-way', { campaignId, error: errorMessage(error) });
      res.destroy();
    }
    return undefined;
  });
});

/**
 * Take the archive upload of an import route, answering a refused one itself.
 */
function takeImportUpload(req: Request, res: Response, next: NextFunction): void {
  importUpload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: 'File Too Large',
          message: `The archive is larger than ${megabytes(CAMPAIGN_ARCHIVE_MAX_BYTES)}, the most a campaign archive may be.`,
        });
        return;
      }
      res.status(400).json({ error: 'Upload Error', message: err.message });
      return;
    }
    if (err) {
      res.status(400).json({ error: 'Upload Error', message: err.message });
      return;
    }
    next();
  });
}

interface ImportReply {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Answer an import route with what `work` decides, once the uploaded archive
 * has been removed, so nothing of it is left by the time the caller hears back.
 */
async function answerAfterRemovingArchive(
  req: AuthenticatedRequest,
  res: Response,
  work: (archivePath: string) => Promise<ImportReply>
): Promise<void> {
  let reply: ImportReply | undefined;
  try {
    const file = req.file;
    reply = file
      ? await whileHoldingArchiveSlot(res, () => work(file.path))
      : { status: 400, body: { error: 'Validation Error', message: 'No file uploaded.' } };
  } finally {
    await removeUploadedArchive(req.file);
  }
  // Undefined when the caller hung up before the work could start.
  if (reply) res.status(reply.status).json(reply.body);
}

/**
 * POST /api/campaigns/import/preview
 * Upload a .mistwarden (or older .cozyvtt) archive and return its manifest preview.
 * Does NOT create anything — just reads manifest.json.
 * Requires: Authentication. Per user: CAMPAIGN_ARCHIVE_RATE_LIMIT an hour
 * (20 by default), and one archive operation at a time.
 */
router.post('/import/preview', campaignCreator, oneCampaignArchiveAtATime, campaignPreviewLimiter, takeImportUpload, async (req: AuthenticatedRequest, res: Response) => {
  await answerAfterRemovingArchive(req, res, async (archivePath) => {
    try {
      const preview = await previewCampaignImport(archivePath);
      return { status: 200, body: { preview } };
    } catch (error: unknown) {
      if (error instanceof ArchiveRefusedError) {
        logger.warn('Campaign import preview refused', { error: error.message });
        return { status: 400, body: { error: 'Invalid Archive', message: error.message } };
      }
      // The server's own failure: its detail is for the log, not the caller.
      logger.error('Campaign import preview failed', { error: errorMessage(error) });
      return { status: 500, body: { error: 'Preview Failed', message: 'The archive could not be read. The server log has the details.' } };
    }
  });
});

/**
 * POST /api/campaigns/import
 * Upload a .mistwarden (or older .cozyvtt) archive and create a new campaign from it.
 * Body (multipart): file + optional JSON fields:
 *   campaignName (string) — override campaign name
 *   importTokens (boolean, default true)
 * Requires: Authentication. Per user: CAMPAIGN_ARCHIVE_RATE_LIMIT an hour
 * (20 by default), and one archive operation at a time.
 */
router.post('/import', campaignCreator, oneCampaignArchiveAtATime, campaignImportLimiter, takeImportUpload, refuseNulCharacters, async (req: AuthenticatedRequest, res: Response) => {
  await answerAfterRemovingArchive(req, res, async (archivePath) => {
    try {
      const userId = req.session.userId!;
      const campaignName = typeof req.body.campaignName === 'string' ? req.body.campaignName.trim() : undefined;
      const importTokens = req.body.importTokens !== 'false'; // default true

      if (campaignName !== undefined && (campaignName.length === 0 || campaignName.length > CAMPAIGN_LIMITS.maxNameLength)) {
        return {
          status: 400,
          body: { error: 'Validation Error', message: `Campaign name must be between 1 and ${CAMPAIGN_LIMITS.maxNameLength} characters.` },
        };
      }

      logger.info('Campaign import started', { userId, importTokens, hasNameOverride: !!campaignName });

      const result = await importCampaign(archivePath, userId, {
        importTokens,
        campaignName: campaignName || undefined,
      });

      return { status: 201, body: { message: 'Campaign imported successfully', ...result } };
    } catch (error: unknown) {
      if (error instanceof ArchiveRefusedError) {
        logger.warn('Campaign import refused', { error: error.message, userId: req.session?.userId });
        return { status: 400, body: { error: 'Import Failed', message: error.message } };
      }
      // Nothing was kept (the importer undoes a failed import), and the
      // detail of the server's own failure is for the log, not the caller.
      logger.error('Campaign import failed', { error: errorMessage(error), userId: req.session?.userId });
      return { status: 500, body: { error: 'Import Failed', message: IMPORT_FAILED_MESSAGE } };
    }
  });
});

export default router;
