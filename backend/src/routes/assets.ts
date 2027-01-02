// Modified for Mistwarden on 2026-11-24: messages name Mistwarden.
import { Router, Response } from 'express';
import type { NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { AuthenticatedRequest } from '../middleware/rbac';
import { authenticated } from '../middleware/compose';
import { prisma } from '../config/database';
import { positiveIntegerFromEnv } from '../config/env';
import { createTurnQueue } from '../utils/turnQueue';
import { storedFilePath } from '../utils/storedPath';
import { UploadRequest, uploadGeneric, handleUploadError } from '../middleware/upload';
import { refuseNulCharacters } from '../middleware/nulCharacter';
import { validateFileType, validateFileSize } from '../middleware/fileValidation';
import {
  AssetType,
  AssetScope,
  deleteFile,
  relocateUpload,
  getFilePath,
  ensureDirectory,
  generateUniqueFilename,
  writeFileAtomically,
  copyFileAtomically,
  SERVER_BUILT_PATH,
} from '../utils/fileUtils';
import {
  CreateDocumentSchema,
  UpdateDocumentContentSchema,
  TYPED_DOCUMENT_MIME,
} from '../validators/documents';
import {
  canReadAsset, type AssetAccessFacts, canPlaceAssetAtScope, mayChangeAsset, mapPictureAssetIdsHiddenFrom,
  assetChangeFactsFor, assetTagReaderFor, readableTagsWhere, withReadableTags, creaturePictureIdsHiddenFrom,
  listedAssetsWhere, mayReadAssetName,
} from '../services/permissions';
import { assetUsageFor } from '../services/assetUsage';
import { mayRemoveAsset } from '../services/assetRemoval';
import { recordDocumentPictures, assetIdsNamedInBytes, assetIdsNamedInFile } from '../services/sharedDocumentPictures';
import { maySeeDocument } from '../utils/documentViewers';
import { UpdateAssetScopeSchema } from '../validators/assetScope';
import { AssetFramingSchema, CardFramingBodySchema, cardFramingOf, type AssetFraming, type CardFraming } from '../validators/assetFraming';
import { campaignSockets, getSocketInstance } from '../websocket/utils';
import { playlistChanged, trackNameHidden } from '../services/nowPlaying';
import type { AuthenticatedFields } from '../websocket/auth';
import { removeAvatars, clearAvatarIfNoneLeft } from '../services/avatars';
import path from 'path';
import fs from 'fs';
import { pipeline } from 'stream';
import { shrinkMapPicture, mapPictureLevel, mapPictureVariant, removeMapPictureVariants, MAP_PICTURE_LEVELS } from '../utils/mapPicture';
import { generateThumbnail } from '../utils/thumbnails';
import logger from '../utils/logger';
import { errorCode } from '../utils/errors';
import { mapPictureAddress } from '../utils/asset-urls';
import { readEnumQuery, readStringQueries } from '../utils/queryEnum';
import { parseByteRange } from '../utils/byteRange';
import { AssetType as AssetTypes, AssetScope as AssetScopes } from '@prisma/client';
import {
  parseUploadMetadata,
  tagsAllowedOn,
  DRAWN_MAP_TAG_REFUSAL,
  isDrawnPicture,
  shortenFileName,
  downloadNameOf,
  MAX_ASSET_NAME_LENGTH,
  MAX_ORIGINAL_NAME_LENGTH,
} from '../validators/assets';
import { escapeLikePattern } from '../utils/likePattern';
import { writeAdminLog } from '../services/systemLog';
import multer from 'multer';
import { randomUUID } from 'crypto';
import { MULTIPART_FIELD_LIMITS, MULTIPART_NAME_CHARSET } from '../utils/multipartLimits';
import { getTempDirectory } from '../utils/fileUtils';
import { megabytes } from '../utils/campaignArchiveSize';
import { openArchiveFile, ArchiveRefusedError } from '../utils/archive';
import { pairedPictureResizeProblem } from '../services/nightPicture';
import {
  ASSET_ZIP_LIMITS,
  ZIP_ASSET_TYPES,
  type ZipAssetType,
  planZipImport,
  startZipImport,
  hasRunningZipImport,
  zipImportJobFor,
  describeZipImportJob,
} from '../services/assetZipImport';

const router = Router();

/**
 * Per-user rate limiter for asset uploads. Sized to allow legitimate bulk
 * upload during campaign setup (a GM placing tokens for a new dungeon may
 * upload 20+ images in a couple of minutes) while blocking obvious abuse
 * (e.g. a script trying to exhaust storage). Keyed by user id so one user's
 * activity does not penalize others on the same NAT.
 */
// Exported: the UVTT import writes a file to disk the same way, so it shares
// this ceiling instead of keeping a second one that could drift.
export const uploadLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  // A value that is not a whole number above zero is ignored with a warning,
  // so a mistyped setting cannot turn the limit off.
  max: positiveIntegerFromEnv('ASSET_UPLOAD_RATE_LIMIT', 30),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const session = (req as AuthenticatedRequest).session;
    return session?.userId ?? (req.ip ? ipKeyGenerator(req.ip) : 'anonymous');
  },
  message: {
    error: 'Too Many Requests',
    message: 'Upload rate limit reached. Please slow down and try again in a minute.',
  },
});


/**
 * What a client is told about an asset. Selected, not included: where a file
 * sits on the server is the server's business, so filePath and thumbnailPath
 * stay out of every response, the one that creates or changes the row
 * included. The tags are not everyone's who may read the asset: a response
 * that can reach someone else goes through withReadableTags.
 */
const ASSET_PUBLIC_SELECT = {
  id: true,
  type: true,
  scope: true,
  uploadedById: true,
  campaignId: true,
  filename: true,
  originalName: true,
  mimeType: true,
  fileSize: true,
  name: true,
  description: true,
  tags: true,
  focusX: true,
  focusY: true,
  zoom: true,
  createdAt: true,
  uploadedBy: { select: { id: true, displayName: true } },
  campaign: { select: { id: true, name: true } },
} satisfies Prisma.AssetSelect;

/**
 * Whether this request may read an asset's bytes.
 *
 * The map and token routes asked this in identical, separately-written blocks,
 * and neither allowed for an asset being *used* by a campaign rather than
 * uploaded into one — which is how a GM's own map, picked from their personal
 * library, 403'd for every player at the table. One place now, so the two
 * cannot answer differently again.
 *
 * Read only. Editing and deleting are decided by their own routes and are
 * untouched by this.
 */
async function canReadAssetFile(
  asset: AssetAccessFacts,
  req: AuthenticatedRequest
): Promise<boolean> {
  return canReadAsset(asset, req.session.userId!, req.session.platformRole === 'ADMIN');
}

/**
 * Whether the caller is not told the name of this token picture or sound, though they may see or hear it in play: the
 * list keeps it from them, or the DM plays it with the titles kept from players (trackNameHidden), from any library.
 */
async function keptNameless(asset: AssetAccessFacts, req: AuthenticatedRequest): Promise<boolean> {
  const isAdmin = req.session.platformRole === 'ADMIN';
  if (!mayReadAssetName(asset, await assetTagReaderFor(req.session.userId!, isAdmin))) return true;
  if (await trackNameHidden(asset, req.session.userId!, isAdmin)) return true;
  return asset.type === 'TOKEN' && (await creaturePictureIdsHiddenFrom(req.session.userId!, isAdmin, asset.id)).length > 0;
}

/**
 * Set cache headers for a served asset and answer conditional requests.
 * Most asset files are stored under UUID filenames and never written over
 * (a re-upload creates a new asset row), so their asset-id URLs can be
 * cached as immutable. Two kinds are written over in place and go through
 * answerRewritableFile instead: a text or Markdown document, and a picture
 * Paint made (isDrawnPicture), with its thumbnail. Avatar URLs are keyed by
 * USER id and resolve to the newest AVATAR asset, so they get a short
 * max-age instead — the ETag still changes when a new avatar is uploaded,
 * keeping 304 revalidation correct.
 *
 * Must be called AFTER permission checks (a 304 must not leak asset
 * existence to non-members). Returns true if a 304 was sent and the
 * caller should stop.
 */
function handleAssetCaching(
  req: AuthenticatedRequest,
  res: Response,
  assetId: string,
  { immutable = true }: { immutable?: boolean } = {}
): boolean {
  const etag = `"${assetId}"`;
  res.set(
    'Cache-Control',
    immutable ? 'private, max-age=31536000, immutable' : 'private, max-age=300'
  );
  res.set('ETag', etag);
  if (req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return true;
  }
  return false;
}

/**
 * Cache headers for a file written over in place under its asset's id: it is
 * revalidated on every request, with an ETag from `tag` (the asset's id, or
 * its thumbnail's) and the file's size and modified time, so an unchanged
 * file still answers 304 and a changed one is sent again. Called, like
 * handleAssetCaching, after the permission checks; true if a 304 was sent.
 */
function answerRewritableFile(req: AuthenticatedRequest, res: Response, tag: string, stat: fs.Stats): boolean {
  const etag = `"${tag}-${stat.size}-${Math.floor(stat.mtimeMs)}"`;
  res.set('Cache-Control', 'private, no-cache');
  res.set('ETag', etag);
  if (req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return true;
  }
  return false;
}

/** Cache headers for a map picture or its thumbnail: answerRewritableFile for a drawn one, unchanging for any other. */
async function answerMapPictureCaching(
  req: AuthenticatedRequest,
  res: Response,
  asset: { id: string; type: AssetTypes; tags: string[] },
  tag: string,
  filePath: string
): Promise<boolean> {
  if (!isDrawnPicture(asset)) return handleAssetCaching(req, res, tag);
  return answerRewritableFile(req, res, tag, await fs.promises.stat(filePath));
}

/**
 * Asset Management Routes
 * Asset Endpoints
 */

/**
 * GET /api/assets
 * List assets with optional filtering
 * Requires: Authentication
 * Query params:
 *   - type: Filter by AssetType; an unknown value answers 400
 *   - scope: Filter by AssetScope (GLOBAL, USER, CAMPAIGN); an unknown value answers 400
 *   - campaignId: Filter by campaign (requires CAMPAIGN scope or returns campaign-specific assets)
 *   - uploadedBy: admin only; a user id, or `none` for assets with no uploader
 *   - usable: 'true' applies the member scope rules to an admin too (the pickers)
 */
router.get('/', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const text = readStringQueries(req.query, ['campaignId', 'page', 'limit', 'search', 'uploadedBy', 'usable'] as const);
    if (!text.ok) {
      return res.status(400).json({ error: 'Validation Error', message: text.message });
    }
    const { campaignId, page, limit, search, uploadedBy, usable } = text.values;

    const typeFilter = readEnumQuery(req.query.type, 'type', Object.values(AssetTypes));
    if (!typeFilter.ok) {
      return res.status(400).json({ error: 'Validation Error', message: typeFilter.message });
    }
    const scopeFilter = readEnumQuery(req.query.scope, 'scope', Object.values(AssetScopes));
    if (!scopeFilter.ok) {
      return res.status(400).json({ error: 'Validation Error', message: scopeFilter.message });
    }
    const sortFilter = readEnumQuery(req.query.sort, 'sort', ['date', 'name', 'size'] as const);
    if (!sortFilter.ok) {
      return res.status(400).json({ error: 'Validation Error', message: sortFilter.message });
    }
    const type = typeFilter.value;
    const scope = scopeFilter.value;
    // Newest first unless asked, as the library always listed; ties by id so
    // the pages do not overlap.
    const orderBy: Prisma.AssetOrderByWithRelationInput[] =
      sortFilter.value === 'name' ? [{ name: 'asc' }, { id: 'asc' }]
      : sortFilter.value === 'size' ? [{ fileSize: 'desc' }, { id: 'asc' }]
      : [{ createdAt: 'desc' }, { id: 'asc' }];

    // Pagination parameters, clamped to page 1 or later and 1 to 100 per page
    const pageNum = Math.max(1, parseInt(page ?? '') || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit ?? '') || 50));
    const skip = (pageNum - 1) * limitNum;

    // Build filter conditions
    const where: Prisma.AssetWhereInput = {};

    // Type filter
    if (type) {
      where.type = type;
    } else {
      // Documents have their own section. A rulebook among the map thumbnails
      // is what that separation exists to avoid, so a list with no type leaves
      // them out. Asking for type=DOCUMENT is how the Documents page fetches.
      where.type = { not: 'DOCUMENT' };
    }

    // Scope filter
    if (scope) {
      where.scope = scope;
    }

    const isAdmin = req.session.platformRole === 'ADMIN';
    const facts = isAdmin ? undefined : await assetChangeFactsFor(userId);
    const tagReader = await assetTagReaderFor(userId, isAdmin, facts);

    // Conditions that must all hold, each with an OR of its own: the token
    // pictures and sounds the caller is not told of, the search, and the map
    // pictures kept from a member.
    const conditions: Prisma.AssetWhereInput[] = [listedAssetsWhere(tagReader)];

    // Search: a name in part, matched as typed (a % or _ in it is not a
    // wildcard), or a tag whole, whatever its case. Tags are kept as typed and
    // Prisma matches an array's items by exact case, so the spellings of the
    // tag in use are looked up first (Dragon, dragon), a handful at most, and
    // matched as they are; the visibility rules below then apply as to any
    // filter. In AND, as those rules use OR. A tag counts only on an asset
    // whose tags the caller is sent, so neither the rows nor their count tell
    // of one that is kept from them.
    if (search) {
      const readable = readableTagsWhere(tagReader);
      const spellings = await prisma.$queryRaw<Array<{ tag: string }>>`
        SELECT DISTINCT tag FROM "Asset", unnest(tags) AS tag
        WHERE lower(tag) = lower(${search})
          AND (${tagReader === null} OR scope = 'GLOBAL' OR "uploadedById" = ${userId} OR "campaignId" = ANY(${[...(tagReader?.runs ?? [])]}::text[]))`;
      conditions.push({
        OR: [
          { name: { contains: escapeLikePattern(search), mode: 'insensitive' } },
          ...(spellings.length > 0 ? [{ AND: [{ tags: { hasSome: spellings.map((row) => row.tag) } }, readable] }] : []),
        ],
      });
    }

    // A map's pictures are kept from a member who is not the GM until the
    // table is on a map showing them (mapPictureHidden, the rule the read
    // asks too). Only campaign assets: a member's own personal upload is
    // theirs wherever it is used.
    const hideMapPictures = async (memberCampaignIds: string[]) => {
      // Mistwarden, 2026-12-12: and the documents the GM keeps from this member on the Documents tab. Only in the
      // document's own campaign, as canReadAsset asks: hidden at another table it is shared with, it stays listed here.
      const [pictures, hiddenLinks] = await Promise.all([
        mapPictureAssetIdsHiddenFrom(userId, memberCampaignIds),
        prisma.campaignDocument.findMany({
          where: { campaignId: { in: memberCampaignIds }, hidden: true },
          select: { assetId: true, campaignId: true, hidden: true, shownTo: true, asset: { select: { campaignId: true } } },
        }),
      ]);
      const hiddenDocs = hiddenLinks.filter((link) => link.asset.campaignId === link.campaignId && !maySeeDocument(link, userId, false));
      const hidden = [...pictures, ...hiddenDocs.map((link) => link.assetId)];
      if (hidden.length > 0) conditions.push({ OR: [{ scope: { not: 'CAMPAIGN' } }, { id: { notIn: hidden } }] });
    };

    // Admin-only: filter by uploader. `none` lists the assets whose uploader's
    // account was deleted, which with no campaign are readable by admins alone.
    if (uploadedBy && isAdmin) {
      where.uploadedById = uploadedBy === 'none' ? null : uploadedBy;
    }

    // Campaign filter
    if (campaignId) {
      // Admin bypasses membership check, and is shown the whole library.
      if (!isAdmin) {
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
            message: 'You do not have access to this campaign',
          });
        }
        if (membership.role !== 'GM') await hideMapPictures([campaignId]);
      }

      where.campaignId = campaignId;
    } else if (!isAdmin || usable === 'true') {
      // Non-admin: enforce three-scope visibility rules. So for an admin who
      // asks for what they may use (`usable=true`, the map and token picture
      // pickers): the reference check holds an admin to the same rule, so
      // anything else on the instance would be offered and then refused.
      const userMemberships = await prisma.campaignMembership.findMany({
        where: { userId },
        select: { campaignId: true, role: true },
      });

      const campaignIds = userMemberships.map((m) => m.campaignId);

      where.OR = [
        { scope: 'GLOBAL' },                          // Platform-wide assets
        { scope: 'USER', uploadedById: userId },       // User's own personal assets
        ...campaignIds.map((cId: string) => ({ scope: 'CAMPAIGN' as const, campaignId: cId })), // Campaign assets
      ];
      await hideMapPictures(userMemberships.filter((m) => m.role !== 'GM').map((m) => m.campaignId));
    }
    if (!type || type === 'TOKEN') {
      const creatures = await creaturePictureIdsHiddenFrom(userId, isAdmin);
      if (creatures.length > 0) conditions.push({ id: { notIn: creatures } });
    }
    where.AND = conditions;
    // Admin with no campaignId: no OR filter — sees all assets across all scopes/users

    // Get total count for pagination
    const total = await prisma.asset.count({ where });

    // Get paginated assets.
    const rows = await prisma.asset.findMany({
      where,
      select: ASSET_PUBLIC_SELECT,
      orderBy,
      skip,
      take: limitNum,
    });

    // Each says whether the caller may delete it, move it out of its scope,
    // or rewrite it if it is a document, by the rule those routes apply, so a
    // page offers those controls exactly when they would be taken.
    const assets = await Promise.all(
      rows.map(async (asset) => ({ ...withReadableTags(asset, tagReader), canChange: await mayChangeAsset(asset, userId, isAdmin, facts) }))
    );

    return res.json({
      assets,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    logger.error('Error listing assets', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to list assets.',
    });
  }
});

/**
 * POST /api/assets/upload
 * Upload a new asset
 * Requires: Authentication
 * Body (multipart/form-data):
 *   - file: The file to upload
 *   - type: AssetType (MAP, TOKEN, AUDIO, AVATAR)
 *   - scope: AssetScope (GLOBAL, CAMPAIGN)
 *   - campaignId: Required if scope is CAMPAIGN
 *   - name: Asset name (optional, defaults to original filename)
 *   - description: Asset description (optional)
 *   - tags: Comma-separated tags (optional)
 *   - hidden: 'true' keeps a campaign's document from its players until the DM shows it (optional)
 */
router.post(
  '/upload',
  authenticated,
  uploadLimiter,
  // First, use a generic upload to parse the multipart data
  (req: UploadRequest, res: Response, next: NextFunction) => {
    // Use generic uploader - no asset-type-specific filtering yet
    uploadGeneric.single('file')(req, res, (err: unknown): Response | void => {
      if (err) {
        return handleUploadError(err, req, res, next);
      }
      next();
    });
  },
  // The form's fields and the file's name, read only now.
  refuseNulCharacters,
  // Now validate and set asset metadata (req.body is populated)
  async (req: UploadRequest, res: Response, next: NextFunction) => {
    try {
      const { type, scope, campaignId } = req.body;

      // Validate required fields
      if (!type) {
        // Clean up uploaded file
        if (req.file?.path) {
          await deleteFile(req.file.path);
        }
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Asset type is required',
        });
      }

      if (!['MAP', 'TOKEN', 'AUDIO', 'AVATAR', 'DOCUMENT'].includes(type)) {
        // Clean up uploaded file
        if (req.file?.path) {
          await deleteFile(req.file.path);
        }
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Invalid asset type. Must be MAP, TOKEN, AUDIO, AVATAR, or DOCUMENT',
        });
      }

      // AVATAR type: always personal scope regardless of what client sends
      const assetScope = (type === 'AVATAR' ? 'USER' : (scope || 'USER')) as AssetScope;

      if (!['GLOBAL', 'USER', 'CAMPAIGN'].includes(assetScope)) {
        // Clean up uploaded file
        if (req.file?.path) {
          await deleteFile(req.file.path);
        }
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Invalid scope. Must be GLOBAL, USER, or CAMPAIGN',
        });
      }

      // One rule for every way an asset row gets created, shared with the
      // route that creates a document from typed text. Refusals answer with
      // the same status and wording as before.
      const decision = await canPlaceAssetAtScope(
        req.session.userId!,
        type as AssetType,
        assetScope,
        campaignId
      );
      if (!decision.allowed) {
        // Clean up uploaded file
        if (req.file?.path) {
          await deleteFile(req.file.path);
        }
        return res.status(decision.status).json({
          error: decision.status === 400 ? 'Validation Error' : 'Forbidden',
          message: decision.message,
        });
      }

      // Its name, description and tags, checked before anything is stored.
      const metadata = parseUploadMetadata(req.body);
      if (!metadata.ok) {
        if (req.file?.path) {
          await deleteFile(req.file.path);
        }
        return res.status(400).json({ error: 'Validation Error', message: metadata.message });
      }
      // The tag a save in Paint writes over a picture on the word of is its own upload's alone.
      if (!tagsAllowedOn(metadata.value.tags, type, assetScope)) {
        if (req.file?.path) {
          await deleteFile(req.file.path);
        }
        return res.status(400).json({ error: 'Validation Error', message: DRAWN_MAP_TAG_REFUSAL });
      }
      if (metadata.value.hidden && !(type === 'DOCUMENT' && assetScope === 'CAMPAIGN')) {
        if (req.file?.path) {
          await deleteFile(req.file.path);
        }
        return res.status(400).json({ error: 'Validation Error', message: 'Only a document of a campaign can be uploaded hidden' });
      }
      req.uploadMetadata = metadata.value;

      // Set asset metadata on request for file validation. The campaign comes
      // from the decision, not the request: a personal upload naming a campaign
      // would otherwise be filed in that campaign's library.
      req.assetType = type as AssetType;
      req.assetScope = assetScope;
      req.campaignId = decision.campaignId ?? undefined;

      return next();
    } catch (error) {
      logger.error('Error in upload validation', { err: error });
      // Clean up uploaded file
      if (req.file?.path) {
        try {
          await deleteFile(req.file.path);
        } catch (deleteError) {
          logger.error('Error deleting file after validation error', { err: deleteError });
        }
      }
      return res.status(500).json({
        error: 'Internal Server Error',
        message: 'Failed to process upload request.',
      });
    }
  },
  // The size first: an upload of any type may be as large as the largest
  // type's limit, and the type check reads a picture's header.
  validateFileSize,
  validateFileType,
  async (req: UploadRequest, res: Response) => {
    // Outside the try, so a failed insert can remove the thumbnail as well.
    let thumbnailPath: string | null = null;
    try {
      const userId = req.session.userId!;

      // Multer wrote the file before the asset type was known — it arrives in
      // the same multipart body — so everything landed under maps/global.
      // Now that the type and scope are settled, put it where it belongs. See
      // utils/fileUtils.relocateUpload; a failed move keeps the original path
      // rather than losing the upload.
      if (req.file) {
        req.file.path = await relocateUpload(
          req.file.path,
          req.assetType!,
          req.assetScope!,
          req.campaignId
        );
      }
      const { name, description, tags, hidden } = req.uploadMetadata ?? { name: '', description: null, tags: [], hidden: false };
      const file = req.file!;
      // What the bytes are (validateFileType), never what the browser said:
      // the export writes this into its archive, and it decides the thumbnail.
      const mimeType = req.detectedMimeType ?? 'application/octet-stream';
      const originalName = shortenFileName(file.originalname, MAX_ORIGINAL_NAME_LENGTH);

      // A map larger than MAP_PICTURE_MAX_SIDE is stored shrunk (utils/mapPicture.ts).
      if (req.assetType === 'MAP' && mimeType.startsWith('image/')) {
        const shrunk = await shrinkMapPicture(file.path);
        if (shrunk) {
          await writeFileAtomically(file.path, shrunk);
          file.size = shrunk.length;
        }
      }

      // Generate thumbnail for images (MAP and TOKEN types)
      thumbnailPath =
        (req.assetType === 'MAP' || req.assetType === 'TOKEN') && mimeType.startsWith('image/')
          ? await generateThumbnail(file.path)
          : null;

      // Create asset record in database
      // Normalize paths: convert Windows backslashes to forward slashes so
      // paths stored during local dev also work in Linux Docker containers.
      const asset = await prisma.asset.create({
        data: {
          type: req.assetType!,
          scope: req.assetScope!,
          uploadedById: userId,
          campaignId: req.campaignId || null,
          filename: file.filename,
          originalName,
          mimeType,
          fileSize: file.size,
          filePath: file.path.replace(/\\/g, '/'),
          thumbnailPath,
          name: name || shortenFileName(originalName, MAX_ASSET_NAME_LENGTH),
          description,
          tags,
          // With the row itself: a document without a link is every member's to read.
          ...(hidden && req.campaignId && { campaignLinks: { create: { campaignId: req.campaignId, linkedById: userId, hidden: true } } }),
        },
        select: ASSET_PUBLIC_SELECT,
      });

      // What a document names is kept as it is stored, for the handouts'
      // pictures and the delete's check; a PDF names nothing.
      // One that cannot be read now is left to be read later.
      if (asset.type === 'DOCUMENT') {
        const named = await assetIdsNamedInFile(asset.id, file.path);
        if (named) await recordDocumentPictures(asset.id, named);
      }

      // A new avatar replaces the ones before it: the avatar route serves the
      // newest, and an older one left behind would come back if this one were
      // deleted. The upload has succeeded by now; a picture that cannot be
      // removed is logged.
      if (req.assetType === 'AVATAR') {
        await removeAvatars(userId, asset.id).catch((err) =>
          logger.error('New avatar saved, but the earlier ones were not all removed', { err, userId })
        );
      }

      return res.status(201).json({
        message: 'Asset uploaded successfully',
        asset,
      });
    } catch (error) {
      logger.error('Error creating asset record', { err: error });

      // Clean up the uploaded file, and its thumbnail, if the insert fails
      for (const leftover of [req.file?.path, thumbnailPath]) {
        if (!leftover) continue;
        try {
          await deleteFile(leftover);
        } catch (deleteError) {
          logger.error('Error deleting file after database failure', { err: deleteError });
        }
      }

      return res.status(500).json({
        error: 'Internal Server Error',
        message: 'Failed to save asset.',
      });
    }
  }
);

// ── ZIP import ──────────────────────────────────────────────────────────────
// A ZIP of pictures becomes one asset each (services/assetZipImport.ts). The
// archive is written to disk, never held in memory, and removed once its job
// ends or the request is refused.
const ZIP_IMPORT_DIR = path.join(getTempDirectory(), 'asset-zip-imports');
/** An archive older than this was left by a backend that stopped mid-import. */
const STALE_ZIP_MS = 24 * 60 * 60 * 1000;

/** Remove archives a stopped backend left behind. Best effort. */
async function removeStaleZips(): Promise<void> {
  const now = Date.now();
  for (const name of await fs.promises.readdir(ZIP_IMPORT_DIR).catch(() => [] as string[])) {
    const file = path.join(ZIP_IMPORT_DIR, name);
    const stats = await fs.promises.stat(file).catch(() => null);
    if (stats && now - stats.mtimeMs > STALE_ZIP_MS) await fs.promises.rm(file, { force: true }).catch(() => undefined);
  }
}

/**
 * Per-user limit on ZIP imports: each can add thousands of assets, so they
 * are counted apart from single uploads, per hour.
 */
export const assetZipImportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: positiveIntegerFromEnv('ASSET_ZIP_IMPORT_RATE_LIMIT', 10),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const session = (req as AuthenticatedRequest).session;
    return session?.userId ?? (req.ip ? ipKeyGenerator(req.ip) : 'anonymous');
  },
  message: {
    error: 'Too Many Requests',
    message: 'ZIP import limit reached. Please try again in an hour.',
  },
});

const zipUpload = multer({
  ...MULTIPART_NAME_CHARSET,
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.promises
        .mkdir(ZIP_IMPORT_DIR, { recursive: true })
        .then(() => {
          void removeStaleZips();
          cb(null, ZIP_IMPORT_DIR);
        })
        .catch((err: Error) => cb(err, ZIP_IMPORT_DIR));
    },
    // Never the name the client sent.
    filename: (_req, _file, cb) => cb(null, `${randomUUID()}.zip`),
  }),
  limits: { fileSize: ASSET_ZIP_LIMITS.maxArchiveBytes, files: 1, ...MULTIPART_FIELD_LIMITS },
});

function takeZipUpload(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  zipUpload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        error: 'File Too Large',
        message: `The archive is larger than ${megabytes(ASSET_ZIP_LIMITS.maxArchiveBytes)}, the most a ZIP import may be.`,
      });
      return;
    }
    if (err) {
      res.status(400).json({ error: 'Upload Error', message: err instanceof Error ? err.message : 'File upload failed' });
      return;
    }
    next();
  });
}

/**
 * POST /api/assets/import-zip
 * Import a ZIP of pictures, one asset each, named after the file and tagged
 * with its folders. Answers 202 with the job, whose progress
 * GET /api/assets/import-zip/:jobId reports.
 * Body (multipart/form-data): file; type (TOKEN or MAP); scope (USER,
 * CAMPAIGN or GLOBAL; USER if left out); campaignId for CAMPAIGN, which
 * only that campaign's GM may import into; tags, comma-separated, for every
 * picture; dropTopFolder ('false' keeps a folder every picture shares as a
 * tag); allowDuplicates ('true' imports a picture whose name and tags the
 * library already has).
 */
router.post(
  '/import-zip',
  authenticated,
  assetZipImportLimiter,
  takeZipUpload,
  refuseNulCharacters,
  async (req: AuthenticatedRequest, res: Response) => {
    const archive = req.file?.path;
    let started = false;
    // The archive is removed before the answer, so whoever is refused finds none left.
    const refuse = async (status: number, error: string, message: string) => {
      if (archive && !started) await fs.promises.rm(archive, { force: true }).catch(() => undefined);
      return res.status(status).json({ error, message });
    };
    try {
      if (!archive) return refuse(400, 'Validation Error', 'No file uploaded.');
      const userId = req.session.userId!;
      const { type, campaignId } = req.body;
      const scope = (req.body.scope || 'USER') as AssetScope;
      if (!(ZIP_ASSET_TYPES as readonly string[]).includes(type)) {
        return refuse(400, 'Validation Error', 'Invalid asset type. Must be TOKEN or MAP');
      }
      if (!['GLOBAL', 'USER', 'CAMPAIGN'].includes(scope)) {
        return refuse(400, 'Validation Error', 'Invalid scope. Must be GLOBAL, USER, or CAMPAIGN');
      }
      const decision = await canPlaceAssetAtScope(userId, type as AssetType, scope, campaignId);
      if (!decision.allowed) {
        return refuse(decision.status, decision.status === 400 ? 'Validation Error' : 'Forbidden', decision.message);
      }
      // A player may upload their own token art to a campaign, one picture at
      // a time; filling its library by the hundred is the GM's.
      if (scope === 'CAMPAIGN') {
        const membership = await prisma.campaignMembership.findUnique({
          where: { userId_campaignId: { userId, campaignId: decision.campaignId! } },
          select: { role: true },
        });
        if (membership?.role !== 'GM') return refuse(403, 'Forbidden', "Only the DM can import into a campaign's library");
      }
      const metadata = parseUploadMetadata({ tags: req.body.tags });
      if (!metadata.ok) return refuse(400, 'Validation Error', metadata.message);
      let directory;
      try {
        directory = await openArchiveFile(archive, ASSET_ZIP_LIMITS.maxEntries);
      } catch (error) {
        if (error instanceof ArchiveRefusedError) return refuse(400, 'Validation Error', error.message);
        throw error;
      }
      const options = {
        userId,
        type: type as ZipAssetType,
        scope,
        campaignId: decision.campaignId,
        extraTags: metadata.value.tags,
        dropTopFolder: req.body.dropTopFolder !== 'false',
        allowDuplicates: req.body.allowDuplicates === 'true',
      };
      // Checked after the last await, so two requests at once cannot both start.
      if (hasRunningZipImport(userId)) {
        return refuse(409, 'Conflict', 'An import of yours is still running. Wait for it to finish.');
      }
      const job = startZipImport(archive, planZipImport(directory, options), options);
      started = true;
      return res.status(202).json({ job: describeZipImportJob(job) });
    } catch (error) {
      logger.error('Error starting an asset ZIP import', { err: error });
      return refuse(500, 'Internal Server Error', 'Failed to import the archive');
    }
  }
);

/**
 * GET /api/assets/import-zip/:jobId
 * A ZIP import's progress and outcome, to the user who started it; 404 to
 * anyone else, and an hour after it finished.
 */
router.get('/import-zip/:jobId', authenticated, (req: AuthenticatedRequest, res: Response) => {
  const job = zipImportJobFor(String(req.params.jobId), req.session.userId!);
  if (!job) return res.status(404).json({ error: 'Not Found', message: 'No such import' });
  return res.json({ job: describeZipImportJob(job) });
});

/** The most asset ids GET /api/assets/framing answers for at once. */
const MAX_FRAMING_IDS = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/assets/framing?ids=<id>,<id>
 * The framing (focusX, focusY, zoom) of up to 100 token pictures at once, by
 * id, for the map, the roster and the lists that draw a token's picture from
 * its address alone. Each id the caller may not read (the rule GET /:id
 * applies) is left out, as is one that is not there. `card` is how it is cut in
 * the head of its card, where someone set that.
 */
router.get('/framing', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const query = readStringQueries(req.query, ['ids'] as const);
    if (!query.ok) return res.status(400).json({ error: 'Validation Error', message: query.message });
    const ids = [...new Set((query.values.ids ?? '').split(',').map((id) => id.trim()).filter(Boolean))];
    if (ids.length > MAX_FRAMING_IDS || ids.some((id) => !UUID.test(id))) {
      return res.status(400).json({ error: 'Validation Error', message: `ids must be up to ${MAX_FRAMING_IDS} asset ids, separated by commas` });
    }
    const rows = await prisma.asset.findMany({
      where: { id: { in: ids } },
      select: { id: true, scope: true, campaignId: true, uploadedById: true, type: true, focusX: true, focusY: true, zoom: true, cardFraming: true },
    });
    const framings: Record<string, AssetFraming & { card?: CardFraming }> = {};
    for (const row of rows) {
      if (!(await canReadAssetFile(row, req))) continue;
      const card = cardFramingOf(row.cardFraming);
      framings[row.id] = { focusX: row.focusX, focusY: row.focusY, zoom: row.zoom, ...(card && { card }) };
    }
    return res.json({ framings });
  } catch (error) {
    logger.error('Error fetching asset framings', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to fetch the framings.' });
  }
});

/**
 * GET /api/assets/:id
 * Get asset metadata by ID
 * Requires: Authentication
 * Returns: Asset metadata (without file data)
 */
router.get('/:id', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.session.userId!;

    const asset = await prisma.asset.findUnique({
      where: { id },
      select: ASSET_PUBLIC_SELECT,
    });

    // The rule the file routes use, so whoever may load the picture may read
    // its details. One the caller may not read is answered as if it were not
    // there; so is a token picture or a sound the list does not name to them,
    // though the map shows the one and plays the other.
    const reader = await assetTagReaderFor(userId, req.session.platformRole === 'ADMIN');
    if (!asset || !mayReadAssetName(asset, reader) || !(await canReadAssetFile(asset, req))) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Asset not found',
      });
    }

    const shown = (await keptNameless(asset, req))
      ? { ...asset, name: asset.type === 'AUDIO' ? 'Audio' : 'Token', originalName: asset.type.toLowerCase(), description: null, tags: [] }
      : withReadableTags(asset, reader);

    // Which campaign an asset is in is for its members. A reader whose
    // campaign uses the asset, or who was shared a document, is told neither
    // its name nor its id.
    if (asset.campaign && req.session.platformRole !== 'ADMIN') {
      const member = await prisma.campaignMembership.findUnique({
        where: { userId_campaignId: { userId, campaignId: asset.campaign.id } },
        select: { userId: true },
      });
      if (!member) return res.json({ asset: { ...shown, campaign: null, campaignId: null } });
    }

    // Whether the caller may change it: the sheet editor offers the cut of a picture (PATCH /:id/framing) only then.
    const canChange = await mayChangeAsset(asset, userId, req.session.platformRole === 'ADMIN');
    return res.json({ asset: { ...shown, canChange } });
  } catch (error) {
    logger.error('Error fetching asset', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch asset.',
    });
  }
});

/** Why a delete was refused, by the asset's scope. */
const DELETE_REFUSALS: Record<AssetScopes, string> = {
  GLOBAL: 'Only admins or the uploading global asset manager can delete global assets',
  USER: 'Only the owner can delete personal assets',
  CAMPAIGN: 'Only the uploader while a member of the campaign, its DM, or an admin can delete campaign assets',
};

/** Why a move out of the asset's scope was refused, by that scope. */
const MOVE_REFUSALS: Record<AssetScopes, string> = {
  GLOBAL: 'Only admins or the uploading global asset manager can move a global asset out of the library',
  USER: 'Only the asset owner can move personal assets',
  CAMPAIGN: 'Only the asset owner or campaign DM can move this asset',
};

/** Why an uploader who does not run the campaign may not delete, or move, an asset others there use (mayRemoveAsset). */
const USED_BY_OTHERS = {
  delete: "Others in the campaign use this asset, so only the campaign's DM can delete it",
  move: "Others in the campaign use this asset, so only the campaign's DM can move it out of the campaign",
};

/** The same, when the only such use is a character template, which everyone on the instance is offered. */
const USED_BY_A_TEMPLATE = {
  delete: "A character template uses this asset, so only the campaign's DM can delete it",
  move: "A character template uses this asset, so only the campaign's DM can move it out of the campaign",
};

/** The same, while documents of the campaign's members stored before 1.6.0 are still to be read for the pictures they show (mayRemoveAsset). */
const DOCUMENTS_UNREAD = {
  delete: "Some older documents have not yet been checked for the pictures they show, so for now only the campaign's DM can delete this asset. Try again later.",
  move: "Some older documents have not yet been checked for the pictures they show, so for now only the campaign's DM can move this asset out of the campaign. Try again later.",
};

/**
 * DELETE /api/assets/:id
 * Delete an asset
 * Requires: Authentication + ownership or campaign GM. A campaign asset's
 * uploader who does not run the campaign is refused with 403 while anything
 * but their own characters, tokens and documents uses it, or while documents
 * of the campaign's other members stored before 1.6.0 are still to be read
 * for the pictures they show (mayRemoveAsset).
 *
 * Answers 409 with code ASSET_IN_USE and the list of uses while a map, token,
 * character, template, creature or campaign setting still names the asset,
 * unless the request carries `?force=true`.
 */
router.delete('/:id', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.session.userId!;

    const asset = await prisma.asset.findUnique({
      where: { id },
    });

    if (!asset) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Asset not found',
      });
    }

    const isAdmin = req.session.platformRole === 'ADMIN';

    // Scope-based permission matrix, shared with the scope move
    // (mayRemoveAsset, which narrows mayChangeAsset for a campaign asset's
    // uploader who does not run the campaign).
    const removal = await mayRemoveAsset(asset, userId, isAdmin);
    if (!removal.allowed) {
      if (removal.reason === 'used-by-others') {
        return res.status(403).json({ error: 'Forbidden', message: USED_BY_OTHERS.delete });
      }
      if (removal.reason === 'used-by-a-template') {
        return res.status(403).json({ error: 'Forbidden', message: USED_BY_A_TEMPLATE.delete });
      }
      if (removal.reason === 'documents-unread') {
        return res.status(403).json({ error: 'Forbidden', message: DOCUMENTS_UNREAD.delete });
      }
      // One the caller may not even read is answered as if it were not there.
      if (!(await canReadAssetFile(asset, req))) {
        return res.status(404).json({ error: 'Not Found', message: 'Asset not found' });
      }
      return res.status(403).json({ error: 'Forbidden', message: DELETE_REFUSALS[asset.scope] });
    }

    // Whatever shows this asset is not told when it goes, and a deleted file
    // cannot come back. Say where it is used and delete only when asked to
    // anyway. Permissions were decided above, so the list goes only to someone
    // who may delete the asset, and names only what they may see.
    if (req.query.force !== 'true') {
      const { usage, omitted } = await assetUsageFor(asset.id, { userId, isAdmin });
      if (usage.length > 0) {
        return res.status(409).json({
          error: 'Conflict',
          // Clients branch on the code, never the wording.
          code: 'ASSET_IN_USE',
          message: 'This asset is still in use. Deleting it leaves those places without it. Send force=true to delete it anyway.',
          usage,
          omitted,
        });
      }
    }

    // The playlists the track is in (Mistwarden): their rows go with it, and a
    // campaign playing one takes its new order, as after an edit.
    const inPlaylists = asset.type === 'AUDIO'
      ? (await prisma.atmospherePlaylistTrack.findMany({ where: { assetId: id }, select: { playlistId: true }, distinct: ['playlistId'] })).map((t) => t.playlistId)
      : [];

    // The record first: a delete that fails leaves the file for the record
    // that still names it.
    await prisma.asset.delete({
      where: { id },
    });

    for (const playlistId of inPlaylists) await playlistChanged(getSocketInstance(), playlistId, null);

    // Delete file from filesystem
    try {
      await deleteFile(asset.filePath);
    } catch (fileError) {
      logger.error('Error deleting file', { err: fileError });
      // Continue with database deletion even if file deletion fails
    }

    // Delete thumbnail if exists
    if (asset.thumbnailPath) {
      try {
        await deleteFile(asset.thumbnailPath);
      } catch (thumbError) {
        logger.error('Error deleting thumbnail', { err: thumbError });
      }
    }

    // Mistwarden, 2026-12-04: the smaller copies made of a map picture go with it.
    if (asset.type === 'MAP') {
      await removeMapPictureVariants(asset.id, asset.filePath).catch((err) =>
        logger.error('Error deleting the smaller copies of a map picture', { err, assetId: asset.id })
      );
    }

    // The last avatar picture gone leaves the profile with no avatar, so
    // nothing shows a broken picture for it.
    if (asset.type === 'AVATAR' && asset.uploadedById) {
      await clearAvatarIfNoneLeft(asset.uploadedById).catch((err) =>
        logger.error('Avatar picture deleted, but the profile still names it', { err, assetId: asset.id })
      );
    }

    return res.json({
      message: 'Asset deleted successfully',
    });
  } catch (error) {
    logger.error('Error deleting asset', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to delete asset.',
    });
  }
});

/**
 * GET /api/assets/:id/download
 * Download an asset file
 * Requires: Authentication + access to asset
 */
router.get('/:id/download', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;

    const asset = await prisma.asset.findUnique({
      where: { id },
    });

    if (!asset) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Asset not found',
      });
    }

    // The same rule the serving routes use. This route had its own older
    // copy, which did not know an asset can be readable because a campaign
    // uses it or because a document was shared, so a member who could read a
    // file inline was refused when downloading the same bytes.
    if (!(await canReadAssetFile(asset, req))) {
      return res.status(404).json({ error: 'Not Found', message: 'Asset not found' });
    }

    // Check if file exists (normalize path for cross-platform compatibility)
    const downloadPath = storedFilePath(asset.filePath);
    if (!fs.existsSync(downloadPath)) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Asset file not found on server',
      });
    }

    // Send file with original name
    const name = (await keptNameless(asset, req)) ? `${asset.type.toLowerCase()}${path.extname(asset.filePath)}` : downloadNameOf(asset.originalName);
    return res.download(downloadPath, name, SERVER_BUILT_PATH);
  } catch (error) {
    logger.error('Error downloading asset', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to download asset.',
    });
  }
});

/**
 * POST /api/assets/documents
 * Create a plain text or Markdown document from typed content.
 * Requires: authentication, and the same scope rules as uploading
 *
 * The content is written to disk exactly as sent, under a generated filename,
 * and never interpreted. The one difference from an upload is where the bytes
 * came from; every rule about who may place an asset where, what the file is
 * named, and how it is served is shared with the upload path. That includes
 * the upload rate limit: this creates a file on disk exactly as an upload does,
 * and a script exhausting storage should hit the same ceiling either way.
 */
router.post('/documents', authenticated, uploadLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = CreateDocumentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid document',
      });
    }
    const { name, description, format, content, scope, campaignId } = parsed.data;
    const userId = req.session.userId!;

    const decision = await canPlaceAssetAtScope(userId, 'DOCUMENT', scope, campaignId);
    if (!decision.allowed) {
      return res.status(decision.status).json({
        error: decision.status === 400 ? 'Validation Error' : 'Forbidden',
        message: decision.message,
      });
    }

    const bytes = Buffer.from(content, 'utf8');
    const filename = generateUniqueFilename(`document.${format}`);
    const dir = getFilePath(
      'DOCUMENT',
      scope === 'CAMPAIGN' ? 'CAMPAIGN' : 'GLOBAL',
      decision.campaignId ?? undefined
    );
    await ensureDirectory(dir);
    const filePath = path.join(dir, filename).replace(/\\/g, '/');
    await fs.promises.writeFile(filePath, bytes);

    const asset = await prisma.asset
      .create({
        data: {
          type: 'DOCUMENT',
          scope,
          uploadedById: userId,
          campaignId: decision.campaignId,
          filename,
          originalName: `${name}.${format}`,
          mimeType: TYPED_DOCUMENT_MIME[format],
          fileSize: bytes.length,
          filePath,
          name,
          description: description || null,
          tags: [],
        },
        select: ASSET_PUBLIC_SELECT,
      })
      .catch(async (error: unknown) => {
        // No row names the file just written, so it goes too.
        await deleteFile(filePath).catch((deleteError) =>
          logger.error('Error deleting document after database failure', { err: deleteError })
        );
        throw error;
      });
    await recordDocumentPictures(asset.id, assetIdsNamedInBytes(bytes));

    return res.status(201).json({ asset });
  } catch (error) {
    logger.error('Error creating document', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to create document.' });
  }
});

/**
 * PUT /api/assets/documents/:id/content
 * Replace the text of a plain text or Markdown document.
 * Requires: whoever may change it (mayChangeAsset): for a campaign's document
 * its uploader while still a member, the campaign's GM, or an admin; for a
 * global one an admin, or its uploader while they manage global assets; for a
 * personal one its uploader, or an admin
 *
 * A PDF cannot be edited here; it is a file, not text. The size recorded on
 * the row is updated so the library keeps telling the truth about it.
 */
/** Each document's saves, in turn: see the route below. */
const documentSaveTurns = createTurnQueue();

router.put('/documents/:id/content', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = UpdateDocumentContentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid content',
      });
    }

    const asset = await prisma.asset.findUnique({ where: { id: req.params.id, type: 'DOCUMENT' } });
    if (!asset) {
      return res.status(404).json({ error: 'Not Found', message: 'Document not found' });
    }

    const isAdmin = req.session.platformRole === 'ADMIN';
    if (!(await mayChangeAsset(asset, req.session.userId!, isAdmin))) {
      // 404 rather than 403: a document you may not edit is one whose existence
      // this route should not confirm.
      return res.status(404).json({ error: 'Not Found', message: 'Document not found' });
    }

    const ext = path.extname(asset.filePath).toLowerCase();
    if (ext !== '.txt' && ext !== '.md') {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Only plain text and Markdown documents can be edited. Upload a new file to replace a PDF.',
      });
    }

    const documentPath = storedFilePath(asset.filePath);
    const bytes = Buffer.from(parsed.data.content, 'utf8');

    // One save of a document at a time, its file and its recorded size
    // together. Two at once each replaced the whole file, but their size
    // updates could land the other way round and record the size of the text
    // that lost.
    const done = await documentSaveTurns.turnFor(asset.id);
    let updated: Prisma.AssetGetPayload<{ select: typeof ASSET_PUBLIC_SELECT }>;
    try {
      await writeFileAtomically(documentPath, bytes);
      updated = await prisma.asset.update({
        where: { id: asset.id },
        data: { fileSize: bytes.length },
        select: ASSET_PUBLIC_SELECT,
      });
      // Within the document's turn, so saves keep what each names in order.
      await recordDocumentPictures(asset.id, assetIdsNamedInBytes(bytes));
    } catch (error) {
      // Deleted while this save was writing: the delete has already removed
      // the file, so the one written here is named by no row and is removed too.
      if (errorCode(error) === 'P2025') {
        await deleteFile(documentPath).catch((unlinkError) =>
          logger.error('Error removing a document saved after it was deleted', { err: unlinkError })
        );
        return res.status(404).json({ error: 'Not Found', message: 'Document not found' });
      }
      throw error;
    } finally {
      done();
    }

    return res.status(200).json({ asset: updated });
  } catch (error) {
    logger.error('Error updating document content', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to save document.' });
  }
});

/** What a request to write over a picture other than a drawn one is told. */
export const NOT_A_DRAWN_PICTURE = 'Only a picture drawn in Mistwarden can be saved over. Upload a new picture instead.';

/** An upload of the picture that replaces a drawn one, and the asset it replaces. */
interface PictureReplaceRequest extends UploadRequest {
  replacing?: string;
}

/** Each drawn picture's saves, in turn: see the route below. */
const pictureSaveTurns = createTurnQueue();

/**
 * PUT /api/assets/:id/picture
 * Write a new picture over a drawn map's picture: Paint's Save. The asset
 * keeps its id, so the map, a shared Document and a note naming it all show
 * the new painting; no earlier version is kept.
 * Requires: authentication, and to be the GM of the asset's campaign. A
 * platform admin who is not is refused like anyone else: overwriting a
 * campaign's picture is the GM's choice at their table.
 *
 * Only a picture Paint made (isDrawnPicture, in a campaign's library) may be
 * written over; any other answers 400, and an asset the caller may not read
 * answers 404. The file is parsed and checked as the map upload's is (the
 * map size limit, the type from the bytes, the picture limits), and must be
 * of the format it replaces, since the file keeps its name. It is copied
 * beside the old one and renamed over it, so a reader gets one or the other
 * whole, and the thumbnail is made again the same way. The answer is the
 * asset and `imageUrl`, the address the map should be given: the picture's
 * own with `?v=<the time in ms>`, which changes every save, so each open
 * table asks for the new picture.
 */
router.put(
  '/:id/picture',
  authenticated,
  uploadLimiter,
  // Before anything is written: the upload is put in the picture's own folder.
  async (req: PictureReplaceRequest, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const asset = typeof id === 'string' ? await prisma.asset.findUnique({ where: { id } }) : null;
      if (!asset || !(await canReadAsset(asset, req.session.userId!, req.session.platformRole === 'ADMIN'))) {
        return res.status(404).json({ error: 'Not Found', message: 'Asset not found' });
      }
      if (!isDrawnPicture(asset) || asset.scope !== 'CAMPAIGN' || !asset.campaignId) {
        return res.status(400).json({ error: 'Validation Error', message: NOT_A_DRAWN_PICTURE });
      }
      const membership = await prisma.campaignMembership.findUnique({
        where: { userId_campaignId: { userId: req.session.userId!, campaignId: asset.campaignId } },
        select: { role: true },
      });
      if (membership?.role !== 'GM') {
        return res.status(403).json({ error: 'Forbidden', message: "Only the campaign's DM can save over its drawn pictures" });
      }
      req.replacing = asset.id;
      req.assetType = 'MAP';
      req.assetScope = 'CAMPAIGN';
      req.campaignId = asset.campaignId;
      return next();
    } catch (error) {
      logger.error('Error checking a drawn picture to save over', { err: error });
      return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to save the picture.' });
    }
  },
  (req: UploadRequest, res: Response, next: NextFunction) => {
    uploadGeneric.single('file')(req, res, (err: unknown): Response | void => {
      if (err) {
        return handleUploadError(err, req, res, next);
      }
      next();
    });
  },
  refuseNulCharacters,
  validateFileSize,
  validateFileType,
  async (req: PictureReplaceRequest, res: Response) => {
    const upload = req.file!.path;
    let thumbnail: string | null = null;
    try {
      const done = await pictureSaveTurns.turnFor(req.replacing!);
      try {
        // Read again in the picture's turn: a save, a delete or a move may have landed meanwhile.
        const asset = await prisma.asset.findUnique({ where: { id: req.replacing! } });
        if (!asset) {
          return res.status(404).json({ error: 'Not Found', message: 'Asset not found' });
        }
        if (!isDrawnPicture(asset) || asset.scope !== 'CAMPAIGN' || asset.campaignId !== req.campaignId) {
          return res.status(400).json({ error: 'Validation Error', message: NOT_A_DRAWN_PICTURE });
        }
        const target = storedFilePath(asset.filePath);
        const format = path.extname(target).toLowerCase();
        if (path.extname(upload).toLowerCase() !== format) {
          return res.status(400).json({
            error: 'Validation Error',
            message: `The new picture must be a ${format.slice(1).toUpperCase()} file, as the picture it replaces is.`,
          });
        }

        // Mistwarden, 2026-12-06: a map's day and night pictures stay the same size.
        const sizeProblem = await pairedPictureResizeProblem(asset.id, target, upload);
        if (sizeProblem) {
          return res.status(400).json({ error: 'Validation Error', message: sizeProblem });
        }

        thumbnail = await generateThumbnail(upload);
        await copyFileAtomically(upload, target);
        // The thumbnail's name as stored, or one beside the picture for a picture that had none.
        const thumbnailPath = thumbnail
          ? (asset.thumbnailPath ?? path.posix.join(path.posix.dirname(asset.filePath), `thumb_${path.posix.basename(asset.filePath)}`))
          : null;
        if (thumbnail && thumbnailPath) {
          await copyFileAtomically(thumbnail, storedFilePath(thumbnailPath));
        } else if (asset.thumbnailPath) {
          // One of the picture before would show it in the library: none is better.
          await deleteFile(storedFilePath(asset.thumbnailPath));
        }

        let updated: Prisma.AssetGetPayload<{ select: typeof ASSET_PUBLIC_SELECT }>;
        try {
          updated = await prisma.asset.update({
            where: { id: asset.id },
            data: { fileSize: (await fs.promises.stat(target)).size, mimeType: req.detectedMimeType ?? asset.mimeType, thumbnailPath },
            select: ASSET_PUBLIC_SELECT,
          });
        } catch (error) {
          // Deleted while this save was writing: the delete has already
          // removed the files, so the ones written here are named by no row.
          if (errorCode(error) === 'P2025') {
            for (const leftover of [target, thumbnailPath && storedFilePath(thumbnailPath)]) {
              if (leftover) await deleteFile(leftover).catch((err) => logger.error('Error removing a picture saved after it was deleted', { err }));
            }
            return res.status(404).json({ error: 'Not Found', message: 'Asset not found' });
          }
          throw error;
        }
        return res.status(200).json({ message: 'Picture saved', asset: updated, imageUrl: mapPictureAddress(asset.id, Date.now()) });
      } finally {
        done();
      }
    } catch (error) {
      logger.error('Error saving over a drawn picture', { err: error });
      return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to save the picture.' });
    } finally {
      // The upload and its thumbnail were copied into place, or are not wanted.
      for (const leftover of [upload, thumbnail]) {
        if (leftover) await deleteFile(leftover).catch((err) => logger.error('Error removing an upload after saving a picture', { err }));
      }
    }
  }
);

/**
 * The content type an audio file is served with, decided from its validated
 * extension, never from the stored `mimeType`. An upload now records the
 * format its bytes show, but an asset stored before that holds whatever the
 * uploading browser declared, which can say `text/html`; echoing it would let
 * an uploaded file be rendered as a page on this instance's own origin. The
 * three keys are the audio extensions the upload allowlist accepts.
 */
const AUDIO_CONTENT_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

/**
 * The content type a document is served with, decided from its extension.
 *
 * Never from `Asset.mimeType`: on an asset stored before uploads recorded the
 * format their bytes show, that value is the browser's, and handing
 * an uploader control of the served content type is how a file that is also
 * valid HTML gets rendered as a page. Markdown is served as plain text on
 * purpose. The reader fetches it and renders it itself with raw HTML disabled;
 * the browser is never asked to treat the file as a document in its own right.
 */
const DOCUMENT_CONTENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

/**
 * The Content-Type a map or token image is served with, keyed on its stored
 * extension. A PDF is listed so a map stored as one before PDF maps were
 * refused is still served; both are safe to send with an explicit type. Anything not in this table is served
 * as bytes to download, so a file that reached disk under a name it should not
 * have is never handed to the browser as a page or a script.
 */
const IMAGE_CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
};

/**
 * Send an image asset with an explicit, safe Content-Type. Express would
 * otherwise pick the type from the file extension, and the extension is not
 * trusted: the upload path stores whatever name the client sent. A known image
 * extension is served as that image; anything else goes out as
 * `application/octet-stream`, which the browser downloads rather than renders.
 * `nosniff` stops the browser second-guessing either way.
 */
function sendImageAsset(res: Response, filePath: string): void {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = IMAGE_CONTENT_TYPES[ext] ?? 'application/octet-stream';
  res.sendFile(filePath, {
    ...SERVER_BUILT_PATH,
    headers: {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/**
 * GET /api/assets/documents/:id
 * Serve a document (PDF, text or Markdown) for reading inline.
 * Requires: authentication, and read access to the asset
 *
 * A document is private to its uploader unless a GM has shared it with a
 * campaign the caller belongs to. `canReadAsset` is where that is decided; this
 * route only asks.
 *
 * Headers are the other half of the safety story. `nosniff` stops the browser
 * second-guessing the content type. The Content-Security-Policy applies when
 * the browser renders this response as a document, which is the case for a text
 * file opened directly; it does not sandbox a PDF, because CSP governs documents
 * the browser parses and a PDF is not one. That was checked, not assumed. What
 * isolates the PDF viewer is the sandbox attribute on the reader's iframe.
 */
router.get('/documents/:id', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;

    const asset = await prisma.asset.findUnique({
      where: { id, type: 'DOCUMENT' },
    });

    if (!asset) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Document not found',
      });
    }

    if (!(await canReadAssetFile(asset, req))) {
      // 404 rather than 403, matching the read routes for private things: the
      // answer must not confirm the id exists.
      return res.status(404).json({ error: 'Not Found', message: 'Document not found' });
    }

    const documentPath = storedFilePath(asset.filePath);
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(documentPath);
    } catch {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Asset file not found on server',
      });
    }

    const ext = path.extname(documentPath).toLowerCase();
    const contentType = DOCUMENT_CONTENT_TYPES[ext];
    if (!contentType) {
      // Only the three validated extensions are ever stored as DOCUMENT. Anything
      // else here means the row and the file disagree, and it is not served.
      logger.error('Document asset has an unexpected extension', { assetId: id, filePath: asset.filePath });
      return res.status(404).json({ error: 'Not Found', message: 'Document not found' });
    }

    // On every answer, a 304 included: a browser replaces the headers it
    // stored with the document with a 304's, so a 304 carrying the app's own
    // policy would unsandbox a document opened directly.
    res.set({
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    });

    if (ext === '.pdf') {
      // A PDF cannot change under its id; the edit route refuses it and a
      // replacement is a new asset. The year-long immutable cache is right.
      if (handleAssetCaching(req, res, asset.id)) return;
    } else {
      // Text and Markdown can be rewritten in place, so the same caching would
      // hand a reader the old text for a year.
      if (answerRewritableFile(req, res, asset.id, stat)) return;
    }

    return res.sendFile(documentPath, {
      ...SERVER_BUILT_PATH,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': 'inline',
      },
    });
  } catch (error) {
    logger.error('Error serving document', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to serve document.',
    });
  }
});

/**
 * GET /api/assets/maps/:id
 * Serve a map image
 * Requires: Authentication + access to asset
 * Query: size=4096|8192 asks for a copy at most that long on its longer side
 * (utils/mapPicture.ts), for a device that cannot hold the picture itself.
 */
router.get('/maps/:id', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const level = mapPictureLevel(req.query.size);
    if (req.query.size !== undefined && level === null) {
      return res.status(400).json({
        error: 'Validation Error',
        message: `size must be one of ${MAP_PICTURE_LEVELS.join(', ')}.`,
      });
    }

    const asset = await prisma.asset.findUnique({
      where: { id, type: 'MAP' },
    });

    if (!asset) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Map asset not found',
      });
    }

    // One the caller may not read is answered as if it were not there.
    if (!(await canReadAssetFile(asset, req))) {
      return res.status(404).json({ error: 'Not Found', message: 'Map asset not found' });
    }

    // Check if file exists (normalize path for cross-platform compatibility)
    const mapPath = storedFilePath(asset.filePath);
    if (!fs.existsSync(mapPath)) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Asset file not found on server',
      });
    }

    // Mistwarden, 2026-12-04: a smaller copy for a device that cannot hold the picture.
    // A drawn picture is rewritten in place and kept within what any device holds, so it has no copies.
    if (level !== null && !isDrawnPicture(asset)) {
      if (handleAssetCaching(req, res, `${asset.id}-${level}`)) return;
      return sendImageAsset(res, (await mapPictureVariant(asset.id, mapPath, level)) ?? mapPath);
    }

    // Send file with appropriate content type
    if (await answerMapPictureCaching(req, res, asset, asset.id, mapPath)) return;
    return sendImageAsset(res, mapPath);
  } catch (error) {
    logger.error('Error serving map', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to serve map.',
    });
  }
});

/**
 * GET /api/assets/tokens/:id
 * Serve a token image
 * Requires: Authentication + access to asset
 */
router.get('/tokens/:id', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;

    const asset = await prisma.asset.findUnique({
      where: { id, type: 'TOKEN' },
    });

    if (!asset) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Token asset not found',
      });
    }

    // One the caller may not read is answered as if it were not there.
    if (!(await canReadAssetFile(asset, req))) {
      return res.status(404).json({ error: 'Not Found', message: 'Token asset not found' });
    }

    // Check if file exists (normalize path for cross-platform compatibility)
    const tokenPath = storedFilePath(asset.filePath);
    if (!fs.existsSync(tokenPath)) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Asset file not found on server',
      });
    }

    // Send file with appropriate content type
    if (handleAssetCaching(req, res, asset.id)) return;
    return sendImageAsset(res, tokenPath);
  } catch (error) {
    logger.error('Error serving token', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to serve token.',
    });
  }
});

/**
 * GET /api/assets/maps/:id/thumbnail and /api/assets/tokens/:id/thumbnail
 * Serve the picture's thumbnail (at most 512 pixels), made at upload, for the
 * Asset Library's cards and the pickers, which drew them from the full
 * picture. Read as the full picture is read. An asset with no thumbnail (one
 * imported, or uploaded before they were made) is sent its full picture.
 * Requires: Authentication + access to asset
 */
function serveThumbnail(type: 'MAP' | 'TOKEN', notFound: string, label: string) {
  return async (req: AuthenticatedRequest, res: Response) => {
    try {
      const asset = await prisma.asset.findUnique({ where: { id: req.params.id, type } });
      // One the caller may not read is answered as if it were not there.
      if (!asset || !(await canReadAssetFile(asset, req))) {
        return res.status(404).json({ error: 'Not Found', message: notFound });
      }
      const thumbnail = asset.thumbnailPath ? storedFilePath(asset.thumbnailPath) : null;
      if (thumbnail && fs.existsSync(thumbnail)) {
        if (await answerMapPictureCaching(req, res, asset, `${asset.id}-thumbnail`, thumbnail)) return;
        return sendImageAsset(res, thumbnail);
      }
      const full = storedFilePath(asset.filePath);
      if (!fs.existsSync(full)) {
        return res.status(404).json({ error: 'Not Found', message: 'Asset file not found on server' });
      }
      if (await answerMapPictureCaching(req, res, asset, asset.id, full)) return;
      return sendImageAsset(res, full);
    } catch (error) {
      logger.error(`Error serving ${label} thumbnail`, { err: error });
      return res.status(500).json({ error: 'Internal Server Error', message: `Failed to serve ${label} thumbnail` });
    }
  };
}

router.get('/maps/:id/thumbnail', authenticated, serveThumbnail('MAP', 'Map asset not found', 'map'));
router.get('/tokens/:id/thumbnail', authenticated, serveThumbnail('TOKEN', 'Token asset not found', 'token'));

/**
 * GET /api/assets/audio/:id
 * Stream an audio file
 * Requires: Authentication + access to asset
 */
router.get('/audio/:id', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;

    const asset = await prisma.asset.findUnique({
      where: { id, type: 'AUDIO' },
    });

    if (!asset) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Audio asset not found',
      });
    }

    // The one read rule, as maps and tokens use it. Beyond scope it knows a
    // track the campaign is playing, which is how a personal track reaches the
    // players. 404 rather than 403, so the reply does not confirm the id.
    if (!(await canReadAssetFile(asset, req))) {
      return res.status(404).json({ error: 'Not Found', message: 'Audio asset not found' });
    }

    // Check the file exists (normalize path for cross-platform compatibility)
    const audioPath = storedFilePath(asset.filePath);
    const stat = await fs.promises.stat(audioPath).catch(() => null);
    if (!stat?.isFile()) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Asset file not found on server',
      });
    }

    const audioContentType = AUDIO_CONTENT_TYPES[path.extname(audioPath).toLowerCase()];
    if (!audioContentType) {
      // Only the three validated extensions are ever stored as AUDIO. Anything
      // else means the row and the file disagree, and it is not served.
      logger.error('Audio asset has an unexpected extension', { assetId: id, filePath: asset.filePath });
      return res.status(404).json({ error: 'Not Found', message: 'Audio asset not found' });
    }

    // A browser plays a track by asking for byte ranges as it goes, and asks
    // again from wherever someone seeks to.
    const fileSize = stat.size;
    const range = parseByteRange(req.headers.range, fileSize);
    if (range.kind === 'unsatisfiable') {
      res.set('Content-Range', `bytes */${fileSize}`);
      return res.status(416).json({
        error: 'Range Not Satisfiable',
        message: 'The requested range is outside the file.',
      });
    }

    const partial = range.kind === 'partial';
    const start = partial ? range.start : 0;
    const end = partial ? range.end : fileSize - 1;
    const head: Record<string, string | number> = {
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': audioContentType,
      'X-Content-Type-Options': 'nosniff',
    };
    if (partial) head['Content-Range'] = `bytes ${start}-${end}/${fileSize}`;
    res.writeHead(partial ? 206 : 200, head);
    if (req.method === 'HEAD' || fileSize === 0) {
      res.end();
      return;
    }

    // pipeline closes the file when the listener goes away, as a browser does
    // on every seek or change of track, and hands a read error to the
    // callback. With .pipe() the file stayed open and the error was thrown.
    pipeline(fs.createReadStream(audioPath, { start, end }), res, (error) => {
      if (!error) return;
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ERR_STREAM_PREMATURE_CLOSE' || code === 'ECONNRESET' || code === 'EPIPE') return;
      logger.error('Error streaming audio', { err: error, assetId: id });
    });
    return;
  } catch (error) {
    logger.error('Error streaming audio', { err: error });
    if (res.headersSent) {
      res.destroy();
      return;
    }
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to stream audio.',
    });
  }
});

/**
 * GET /api/assets/avatars/:userId
 * Serve a user's avatar
 * Requires: Authentication
 * Note: Any authenticated user can view avatars (for chat, campaign members list, etc.)
 */
router.get('/avatars/:userId', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { userId } = req.params;

    // A profile with no avatar has none to serve, whatever pictures are
    // stored: clearing the avatar is what the person asked for.
    const owner = await prisma.user.findUnique({ where: { id: userId }, select: { avatarUrl: true } });
    if (!owner?.avatarUrl) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'User avatar not found',
      });
    }

    // Find the user's avatar asset
    const asset = await prisma.asset.findFirst({
      where: {
        type: 'AVATAR',
        uploadedById: userId,
      },
      orderBy: {
        createdAt: 'desc', // Get most recent avatar
      },
    });

    if (!asset) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'User avatar not found',
      });
    }

    // Check if file exists (normalize path for cross-platform compatibility)
    const avatarPath = storedFilePath(asset.filePath);
    if (!fs.existsSync(avatarPath)) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Avatar file not found on server',
      });
    }

    // Send file with appropriate content type. Avatar URLs are per-USER and
    // resolve to the newest upload, so they are not immutable — short max-age
    // plus ETag revalidation keeps them fresh without a full re-download.
    if (handleAssetCaching(req, res, asset.id, { immutable: false })) return;
    return sendImageAsset(res, avatarPath);
  } catch (error) {
    logger.error('Error serving avatar', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to serve avatar.',
    });
  }
});

/**
 * PATCH /api/assets/:id/scope
 * Change the scope of an asset.
 * Body: { scope: 'GLOBAL' | 'USER' | 'CAMPAIGN', campaignId?: string }
 *
 * Permission matrix:
 *   Admin → any move
 *   Moving out of a scope → whoever may delete the asset there (mayRemoveAsset):
 *     GLOBAL: its uploader while a global asset manager; USER: its owner;
 *     CAMPAIGN: the campaign's GM, or its uploader while still a member and
 *     while nothing but their own characters, tokens and documents uses it
 *   Moving to or from GLOBAL → also a global asset manager
 *   Moving to CAMPAIGN → also whoever may upload that type there
 *
 * An admin moving someone else's personal file out of their library puts it in
 * front of a table or everyone, so that move is written to the Activity log.
 */
router.patch('/:id/scope', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const parsed = UpdateAssetScopeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'scope must be GLOBAL, USER, or CAMPAIGN',
      });
    }
    const { scope, campaignId } = parsed.data;
    const userId = req.session.userId!;

    // One the caller may not read is answered as if it were not there.
    const asset = await prisma.asset.findUnique({ where: { id } });
    if (!asset || !(await canReadAssetFile(asset, req))) {
      return res.status(404).json({ error: 'Not Found', message: 'Asset not found' });
    }

    const isAdmin = req.session.platformRole === 'ADMIN';

    // Personal is the uploader's own library. An asset whose uploader's
    // account was deleted has none: moved there it would be nobody's, readable
    // by admins alone, and every map using it would break for its table.
    if (scope === 'USER' && !asset.uploadedById) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'This asset has no uploader, so it has no personal library to go to',
      });
    }

    // Check globalAssetManager only when GLOBAL scope is involved
    let isGlobalAssetManager = false;
    if (!isAdmin && (scope === 'GLOBAL' || asset.scope === 'GLOBAL')) {
      const userRecord = await prisma.user.findUnique({
        where: { id: userId },
        select: { globalAssetManager: true },
      });
      isGlobalAssetManager = userRecord?.globalAssetManager === true;
    }

    // GLOBAL involvement requires admin or globalAssetManager
    if ((scope === 'GLOBAL' || asset.scope === 'GLOBAL') && !isAdmin && !isGlobalAssetManager) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'Only administrators or global asset managers can change scope to or from Global',
      });
    }

    // Validate CAMPAIGN target — resolve campaignId and verify campaign exists
    let resolvedCampaignId: string | null = null;
    let campaignName: string | null = null;
    if (scope === 'CAMPAIGN') {
      if (!campaignId) {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'campaignId is required when scope is CAMPAIGN',
        });
      }
      // A campaign the caller is not in answers as one that is not there.
      const campaign = await prisma.campaign.findUnique({
        where: { id: campaignId },
        select: { id: true, name: true, memberships: { where: { userId }, select: { userId: true } } },
      });
      if (!campaign || (!isAdmin && campaign.memberships.length === 0)) {
        return res.status(404).json({ error: 'Not Found', message: 'Campaign not found' });
      }
      resolvedCampaignId = campaignId;
      campaignName = campaign.name;
    }

    // Non-admin permission checks (GLOBAL already handled above)
    if (!isAdmin) {
      // Moving out of where it is: whoever may delete it there. A global asset
      // manager moving another manager's global asset out of the library
      // would take it from every GM, which deleting it forbids; a campaign
      // asset others there use is its GM's alone, a former GM's included.
      const removal = await mayRemoveAsset(asset, userId, false);
      if (!removal.allowed) {
        const message = removal.reason === 'used-by-others' ? USED_BY_OTHERS.move
          : removal.reason === 'used-by-a-template' ? USED_BY_A_TEMPLATE.move
          : removal.reason === 'documents-unread' ? DOCUMENTS_UNREAD.move
          : MOVE_REFUSALS[asset.scope];
        return res.status(403).json({ error: 'Forbidden', message });
      }

      // A personal asset is its uploader's, so only they move one there. A
      // campaign's GM moving a player's upload to Personal would put it in
      // the player's library, out of the campaign and out of the GM's reach.
      if (scope === 'USER' && asset.uploadedById !== userId) {
        return res.status(403).json({
          error: 'Forbidden',
          message: 'Only the asset\'s uploader can move it to their personal library',
        });
      }

      // Moving TO CAMPAIGN: the same question the upload route asks, so a
      // member who could not upload here cannot publish here either. That is
      // the GM, or a player moving token art.
      if (scope === 'CAMPAIGN' && resolvedCampaignId) {
        const placement = await canPlaceAssetAtScope(userId, asset.type, 'CAMPAIGN', resolvedCampaignId);
        if (!placement.allowed) {
          return res.status(placement.status).json({ error: 'Forbidden', message: placement.message });
        }
      }
    }

    const updated = await prisma.asset.update({
      where: { id },
      data: {
        scope,
        campaignId: resolvedCampaignId,
      },
      select: ASSET_PUBLIC_SELECT,
    });

    // Only an admin can move another user's personal file: anyone else is
    // refused above by mayChangeAsset.
    if (asset.scope === 'USER' && scope !== 'USER' && asset.uploadedById && asset.uploadedById !== userId) {
      const owner = await prisma.user.findUnique({ where: { id: asset.uploadedById }, select: { email: true } });
      const where = scope === 'CAMPAIGN' ? `into the campaign "${campaignName}"` : 'to Global';
      await writeAdminLog(
        userId,
        `Moved the personal file "${asset.name}" of ${owner?.email ?? 'a deleted account'} ${where}`,
        'INFO',
        { targetUserId: asset.uploadedById, assetId: asset.id, scope, campaignId: resolvedCampaignId }
      );
    }

    // As the list says of each asset, so the Asset Library can keep offering
    // Delete and Move by the server's rule once the asset is somewhere new.
    const canChange = await mayChangeAsset(updated, userId, isAdmin);
    // A DM can move token art to a table where they only play: its tags are that table's DM's from then on.
    const shown = withReadableTags(updated, await assetTagReaderFor(userId, isAdmin));
    return res.json({ message: 'Asset scope updated successfully', asset: { ...shown, canChange } });
  } catch (error) {
    logger.error('Error updating asset scope', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to update asset scope.',
    });
  }
});

/**
 * Tell the open tables that show a token picture how it is now framed:
 * `asset.framing.updated` with its id and framing, to each socket in its
 * campaign's room, and in the rooms of its uploader's campaigns (where a
 * personal picture is used), that may read it, so the id of a picture a
 * player is not shown never reaches them. A global picture is everyone's to
 * read, so every socket is told. `card` goes along when it was what changed,
 * null for none. Never throws: the framing is already saved.
 */
async function announceFraming(
  asset: AssetAccessFacts & { id: string },
  framing: AssetFraming & { card?: AssetFraming | null }
): Promise<void> {
  try {
    const io = getSocketInstance();
    const payload = { assetId: asset.id, ...framing };
    if (asset.scope === 'GLOBAL') {
      io.emit('asset.framing.updated', payload);
      return;
    }
    const uploaderCampaigns = asset.uploadedById
      ? await prisma.campaignMembership.findMany({ where: { userId: asset.uploadedById }, select: { campaignId: true } })
      : [];
    const campaignIds = new Set([asset.campaignId, ...uploaderCampaigns.map((m) => m.campaignId)].filter((id): id is string => !!id));
    for (const campaignId of campaignIds) {
      for (const s of await campaignSockets(io, campaignId)) {
        const { userId } = s as unknown as AuthenticatedFields;
        if (userId && (await canReadAsset(asset, userId, false))) s.emit('asset.framing.updated', payload);
      }
    }
  } catch (error) {
    logger.warn('asset.framing.updated not sent; the framing stands', { err: error, assetId: asset.id });
  }
}

/**
 * PATCH /api/assets/:id/framing
 * Set how a token picture sits in its circle: { focusX, focusY, zoom }, the
 * point kept in place (0 to 1 each) and the zoom (1 to 4), or how it is cut in
 * the head of its card: { card: { focusX, focusY, zoom } }, null for the
 * automatic cut. Whoever may
 * change the asset where it is (mayChangeAsset: its owner, a campaign
 * asset's GM, or an admin); one the caller may not read answers 404, one
 * they may read but not change 403, and a picture that is not a token's 400.
 * Every open table that shows it is told (asset.framing.updated).
 */
router.patch('/:id/framing', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const ofCard = typeof req.body === 'object' && req.body !== null && 'card' in req.body;
    const parsed = (ofCard ? CardFramingBodySchema : AssetFramingSchema).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Send focusX, focusY and zoom as numbers',
      });
    }
    const userId = req.session.userId!;
    const isAdmin = req.session.platformRole === 'ADMIN';

    const asset = await prisma.asset.findUnique({ where: { id } });
    if (!asset || !(await canReadAssetFile(asset, req))) {
      return res.status(404).json({ error: 'Not Found', message: 'Asset not found' });
    }
    if (asset.type !== 'TOKEN') {
      return res.status(400).json({ error: 'Validation Error', message: 'Only a token picture has a framing' });
    }
    if (!(await mayChangeAsset(asset, userId, isAdmin))) {
      return res.status(403).json({ error: 'Forbidden', message: "Only the picture's owner, its campaign's DM or an admin can change its framing" });
    }

    const change = parsed.data;
    const updated = await prisma.asset.update({
      where: { id },
      data: 'card' in change ? { cardFraming: change.card ?? Prisma.DbNull } : change,
      select: ASSET_PUBLIC_SELECT,
    });
    await announceFraming(asset, { focusX: updated.focusX, focusY: updated.focusY, zoom: updated.zoom, ...('card' in change && change) });
    return res.json({ message: 'Framing updated', asset: { ...updated, canChange: true } });
  } catch (error) {
    logger.error('Error updating asset framing', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update the framing.' });
  }
});

export default router;
