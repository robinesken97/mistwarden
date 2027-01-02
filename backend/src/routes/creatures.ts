/**
 * Creature Library API Routes
 * CRUD endpoints for creature templates — both SRD (global) and campaign-specific homebrew.
 * Mounted under /api/campaigns/:campaignId/creatures
 */

import { Router, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignMember, campaignGM } from '../middleware/compose';
import { requireAuth } from '../middleware/auth';
import { prisma } from '../config/database';
import { Prisma } from '@prisma/client';
import { seedSrdCreatures, getSrdSeedStatus, SeedSourceError } from '../services/creatureSeed';
import { IMPORT_SOURCE_PREFIX } from '../services/creatureImport';
import { campaignLibrary, dmOnlyRule } from '../services/librarySources';
import { libraryReader } from '../services/libraryText';
import { parseChallengeRating } from '../utils/rules/fifthEdition';
import { normalizeAssetUrl } from '../utils/asset-urls';
import { canReferenceAsset, isTokenPicture } from '../services/permissions';
import { CreateCreatureSchema, UpdateCreatureSchema } from '../validators/creatures';
import { TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE } from '../validators/tokens';
import { issueMessages } from '../validators/issueMessages';
import { toJson } from '../utils/prisma-json';
import { readEnumQuery, readStringQueries } from '../utils/queryEnum';
import { normaliseGameSystem } from '../legacy/gameSystemAliases';
import { GAME_SYSTEM_NOT_SUPPORTED, SUPPORTED_GAME_SYSTEMS } from '../game-systems';
import logger from '../utils/logger';
import { escapeLikePattern } from '../utils/likePattern';
import { creatureKind } from '../utils/creatureKind';
import { noClassSentence, unknownGrowthClasses } from '../utils/companionGrowth';

const router = Router({ mergeParams: true });

/**
 * Whether this process is running a seed, so a second request answers 409
 * at once instead of fetching from Open5e again. Two seeds in different
 * processes (the command-line script, or a second backend) are kept from
 * writing a creature twice by the lock inside seedSrdCreatures.
 */
let seedInProgress = false;

/** The sentence for a word in a growth that is no class of the rules or of this campaign's library, or null; one `stored` names already passes. */
async function growthRefusal(campaignId: string, statBlock: unknown, stored?: unknown): Promise<string | null> {
  if (!unknownGrowthClasses(statBlock, []).length) return null;
  const library = (await prisma.classTemplate.findMany({ where: { OR: [{ campaignId: null }, { campaignId }] }, select: { name: true } })).map((c) => c.name);
  const held = new Set(unknownGrowthClasses(stored, []).map(([, name]) => name));
  const found = unknownGrowthClasses(statBlock, library).find(([, name]) => !held.has(name));
  return found ? noClassSentence(found[1]) : null;
}

// ============================================
// SEED STATUS — GET /seed/status
// Returns whether SRD creatures have been seeded, and whether the caller may
// run the import. Any campaign member can check.
// ============================================

router.get('/seed/status', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const status = await getSrdSeedStatus(prisma, req.params.campaignId);
    return res.json({
      ...status,
      seedInProgress,
      // Whether the caller may run the import: platform admins only.
      canSeed: req.session.platformRole === 'ADMIN',
    });
  } catch (error) {
    logger.error('Error checking seed status:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to check seed status.' });
  }
});

// ============================================
// SEED SRD — POST /seed
// Fetches SRD creatures from Open5e and populates the library.
// Platform admins only. Safe to call multiple times.
// ============================================

export const SEED_ADMIN_ONLY =
  'Only an administrator can import the SRD creatures, because every campaign on this server shares them. ' +
  'Ask an administrator to import them.';

/**
 * The import writes creatures every campaign shares and fetches from Open5e
 * each time, so it is the instance's administrators' to run, not any GM's:
 * any user can be the GM of a campaign of their own. The campaign in the
 * address plays no part.
 */
function adminToSeed(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (req.session.platformRole !== 'ADMIN') {
    res.status(403).json({ error: 'Forbidden', message: SEED_ADMIN_ONLY });
    return;
  }
  next();
}

router.post('/seed', requireAuth, adminToSeed, async (_req: AuthenticatedRequest, res: Response) => {
  if (seedInProgress) {
    return res.status(409).json({
      error: 'Conflict',
      message: 'SRD seeding is already in progress. Please wait.',
    });
  }

  seedInProgress = true;
  try {
    const result = await seedSrdCreatures(prisma);
    return res.json({
      message: 'SRD creature seeding complete',
      ...result,
    });
  } catch (error) {
    if (error instanceof SeedSourceError) {
      logger.warn('SRD creature import stopped', { reason: error.message });
      return res.status(502).json({ error: 'Bad Gateway', message: error.message });
    }
    logger.error('Error seeding SRD creatures:', error);
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to seed SRD creatures. Check that the server can reach api.open5e.com.',
    });
  } finally {
    seedInProgress = false;
  }
});

// ============================================
// LIST — GET /
// Returns SRD + campaign-specific templates, with search/filter support.
// GM only: a template carries the GM's notes, stat block and hit points.
// ============================================

router.get('/', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const text = readStringQueries(req.query, ['search', 'source', 'cr', 'type', 'limit', 'offset'] as const);
    if (!text.ok) {
      return res.status(400).json({ error: 'Validation Error', message: text.message });
    }
    const { search, source, cr, type, limit = '50', offset = '0' } = text.values;
    // A system's value from an older version is read as its new one.
    const system = readEnumQuery(normaliseGameSystem(req.query.gameSystem) ?? req.query.gameSystem, 'gameSystem', SUPPORTED_GAME_SYSTEMS);
    if (!system.ok) {
      return res.status(400).json({ error: 'Validation Error', message: GAME_SYSTEM_NOT_SUPPORTED });
    }
    const gameSystem = system.value;
    // The Library's sort: by name (the default), or by CR lowest or highest first.
    const order = readEnumQuery(req.query.sort, 'sort', CREATURE_SORTS);
    if (!order.ok) {
      return res.status(400).json({ error: 'Validation Error', message: order.message });
    }

    const take = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const skip = Math.max(0, parseInt(offset, 10) || 0);
    // What the filter menus offer is the same for every search and page, and the types are read from every stat block: `menus=0` leaves both out.
    const menus = req.query.menus !== '0';

    // Independent scopes, so they are ANDed rather than sharing one OR:
    //  - visibility: global creatures (campaignId null) plus this campaign's own
    //  - sources: only those the campaign lists (services/librarySources.ts), for every query below
    //  - game system: the requested system plus system-agnostic creatures
    const library = await campaignLibrary(campaignId, libraryReader(req));
    const scopes: Array<Record<string, unknown>> = [
      { OR: [{ campaignId: null }, { campaignId }] },
      library.hidden,
    ];

    if (gameSystem) {
      // Creatures with no system recorded are usable anywhere, so they are
      // never filtered out — only creatures belonging to a *different* system
      // are excluded.
      scopes.push({ OR: [{ gameSystem }, { gameSystem: null }] });
    }

    const where: Prisma.CreatureTemplateWhereInput = { AND: scopes };

    // The types this campaign's creatures have, as the Library's type filter names them (a type without size or tags).
    // Read as the rows show it: the stat block's type line first, the column's otherwise (SQL, as `scopes` above).
    const typeLine = Prisma.sql`coalesce("statBlock"->>'creatureType', "creatureType")`;
    const { off } = library;
    const openly = library.dmOnly.sees || (!menus && !type) ? null : (await prisma.creatureTemplate.findMany({ where: { AND: scopes }, select: { id: true } })).map((c) => c.id);
    const inScope = Prisma.sql`${openly ? Prisma.sql`id = ANY(${openly}) AND ` : Prisma.empty}("campaignId" IS NULL OR "campaignId" = ${campaignId})${gameSystem ? Prisma.sql` AND ("gameSystem" = ${gameSystem}::"GameSystem" OR "gameSystem" IS NULL)` : Prisma.empty}${off.length ? Prisma.sql` AND NOT ("campaignId" IS NULL AND "source" IN (${Prisma.join(off)}))` : Prisma.empty}`;
    const rawTypes = !menus && !type ? [] : (await prisma.$queryRaw<Array<{ line: string | null }>>`SELECT DISTINCT ${typeLine} AS line FROM "CreatureTemplate" WHERE ${inScope}`)
      .flatMap((r) => (r.line ? [r.line] : []));
    const creatureKinds = [...new Set(rawTypes.map(creatureKind).filter(Boolean))].sort((a, b) => a.localeCompare(b));

    if (search) {
      // Matched as typed: a % or _ in it is not a wildcard.
      where.name = { contains: escapeLikePattern(search), mode: 'insensitive' };
    }
    // The Library's source filter, as its rows name the source (libraryRowContent.ts
    // creatureSource): the campaign's own, the server's, every import; else one source as stored.
    // Several, comma-separated, match any of them.
    if (source) {
      const wanted = [...new Set(source.split(',').map((s) => s.trim()))];
      const bad = wanted.find((s) => !SOURCE_FILTER.test(s));
      if (bad !== undefined) {
        return res.status(400).json({ error: 'Validation Error', message: `source must be campaign, instance, imported, srd, custom or custom:<tag>, one or several separated by commas (got "${bad}")` });
      }
      const clauses = wanted.map((s): Prisma.CreatureTemplateWhereInput => {
        if (s === 'campaign') return { campaignId };
        if (s === 'instance') return { campaignId: null, NOT: [{ source: 'srd' }, { source: { startsWith: IMPORT_SOURCE_PREFIX } }] };
        if (s === 'imported') return { campaignId: null, source: { startsWith: IMPORT_SOURCE_PREFIX } };
        return { source: s };
      });
      where.AND = [...scopes, { OR: clauses }];
    }
    if (cr) {
      where.challengeRating = cr;
    }
    // A type as `creatureKinds` names it: every creature whose type line reads as it, so no page holds only part of the matches.
    if (type) {
      const lines = rawTypes.filter((raw) => creatureKind(raw) === type);
      const matching = lines.length === 0 ? [] : await prisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM "CreatureTemplate" WHERE ${inScope} AND ${typeLine} IN (${Prisma.join(lines)})`;
      where.id = { in: matching.map((r) => r.id) };
    }

    const byCr = order.value === 'cr' || order.value === '-cr';
    const [page, total, imported] = await Promise.all([
      byCr ? pageByChallengeRating(where, order.value === 'cr' ? 1 : -1, skip, take) : prisma.creatureTemplate.findMany({
        where,
        omit: { dmOnly: false },
        // Same names together, the campaign's own first, then imported
        // (custom:<tag>), then the SRD's: a GM picking by name gets the most
        // particular one first, and paging is stable across them.
        orderBy: [{ name: 'asc' }, { source: 'asc' }, { id: 'asc' }],
        take,
        skip,
      }),
      prisma.creatureTemplate.count({ where }),
      // Every import's source this campaign may list, whatever the page, search or filter: the filter's entries.
      // Grouped in the database: `distinct` would read every row here first.
      menus ? prisma.creatureTemplate.groupBy({
        by: ['source'],
        where: { AND: [...scopes, { campaignId: null, source: { startsWith: IMPORT_SOURCE_PREFIX } }] },
        orderBy: { source: 'asc' },
      }) : [],
    ]);

    return res.json({
      creatures: page.map(library.dmOnly.told),
      total,
      ...(menus && { importedSources: imported.map((c) => c.source), creatureKinds }),
      limit: take,
      offset: skip,
    });
  } catch (error) {
    logger.error('Error listing creature templates:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list creature templates.' });
  }
});

// One source filter value: a scope, a stored source, or an import's tag (SourceTagSchema in services/creatureImport.ts).
const SOURCE_FILTER = /^(campaign|instance|imported|srd|custom|custom:[a-z0-9][a-z0-9-]{0,31})$/;
const CREATURE_SORTS = ['name', 'cr', '-cr'] as const;

/**
 * One page of the creatures `where` finds, by challenge rating (`direction`
 * 1 lowest first, -1 highest first) read as a number, so 1/8 comes before
 * 1/2 and 1; a creature without a CR last either way, ties by name.
 * shortcut: sorts every match's id, name and CR in memory (the stored CR is
 * text); fine for a library of a few thousand, else store the CR as a number.
 */
async function pageByChallengeRating(where: Prisma.CreatureTemplateWhereInput, direction: 1 | -1, skip: number, take: number) {
  const all = await prisma.creatureTemplate.findMany({ where, select: { id: true, name: true, source: true, challengeRating: true } });
  const rated = all.map((c) => ({ ...c, cr: parseChallengeRating(c.challengeRating) }));
  rated.sort((a, b) => {
    if (a.cr !== b.cr) {
      if (a.cr === null) return 1;
      if (b.cr === null) return -1;
      return (a.cr - b.cr) * direction;
    }
    return a.name.localeCompare(b.name) || a.source.localeCompare(b.source) || a.id.localeCompare(b.id);
  });
  const ids = rated.slice(skip, skip + take).map((c) => c.id);
  const rows = await prisma.creatureTemplate.findMany({ where: { id: { in: ids } }, omit: { dmOnly: false } });
  // One deleted between the two reads is left out.
  return ids.flatMap((id) => rows.filter((r) => r.id === id));
}

/**
 * Whether a template may be used from this campaign.
 *
 * A template with no campaign is shipped SRD content and belongs to everyone.
 * Any other template belongs to exactly one campaign. These routes are mounted
 * under a campaign and the middleware proves only that the caller is in the
 * campaign named in the URL, so the template's own campaign has to be compared
 * as well. An id is not evidence: every token placed from a template carries
 * one.
 */
function isVisibleFromCampaign(
  template: { campaignId: string | null },
  campaignId: string
): boolean {
  return template.campaignId === null || template.campaignId === campaignId;
}

/** As isVisibleFromCampaign, and no DM only creature of the server's for who may not see it (the DM of a practice campaign). */
async function mayUse(req: AuthenticatedRequest, template: { id: string; campaignId: string | null; source: string; dmOnly: boolean | null }): Promise<boolean> {
  if (!isVisibleFromCampaign(template, req.params.campaignId)) return false;
  const rule = await dmOnlyRule(req.params.campaignId, libraryReader(req));
  return rule.sees || !rule.kept(template);
}

// ============================================
// GET ONE — GET /:creatureId
// ============================================

router.get('/:creatureId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, creatureId } = req.params;
    const template = await prisma.creatureTemplate.findUnique({
      where: { id: creatureId },
      omit: { dmOnly: false },
    });

    // 404 for a template of another campaign as well as one that is not there,
    // so the answer cannot confirm an id exists.
    if (!template || !(await mayUse(req, template))) {
      return res.status(404).json({ error: 'Not Found', message: 'Creature template not found' });
    }

    return res.json((await dmOnlyRule(campaignId, libraryReader(req))).told(template));
  } catch (error) {
    logger.error('Error getting creature template:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to get creature template.' });
  }
});

// ============================================
// CREATE — POST /
// GM only. Creates a campaign-specific custom creature.
// ============================================

router.post('/', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const userId = req.session.userId!;

    const parsed = CreateCreatureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: issueMessages(parsed.error),
      });
    }
    const data = parsed.data;
    const noClass = await growthRefusal(campaignId, data.statBlock);
    if (noClass) return res.status(400).json({ error: 'Validation Error', message: noClass });

    // A picture the GM may read: a creature's picture counts as the campaign using it.
    const imageUrl = normalizeAssetUrl(data.imageUrl || null, 'tokens');
    if (!(await canReferenceAsset(imageUrl, req.session.userId!, undefined, campaignId))) {
      return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to that image' });
    }
    // And only a token picture (isTokenPicture).
    if (!(await isTokenPicture(imageUrl))) {
      return res.status(400).json({ error: 'Validation Error', message: TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE });
    }

    const template = await prisma.creatureTemplate.create({
      data: {
        id: randomUUID(),
        name: data.name,
        gameSystem: data.gameSystem || null,
        source: 'custom',
        challengeRating: data.challengeRating || null,
        creatureType: data.creatureType || null,
        alignment: data.alignment || null,
        // Stored as the canonical /api/assets/tokens/{uuid}, matching characters
        // and maps. Clients may send either a bare asset id or a full path.
        imageUrl,
        statBlock: toJson(data.statBlock),
        size: data.size || { width: 1, height: 1 },
        disposition: data.disposition || 'hostile',
        displayMode: data.displayMode || 'pog',
        createdById: userId,
        campaignId,
      },
    });

    return res.status(201).json(template);
  } catch (error) {
    logger.error('Error creating creature template:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to create creature template.' });
  }
});

// ============================================
// UPDATE — PUT /:creatureId
// GM only. Can only update campaign-specific creatures (not SRD).
// ============================================

router.put('/:creatureId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, creatureId } = req.params;

    const parsed = UpdateCreatureSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: issueMessages(parsed.error),
      });
    }
    const data = parsed.data;

    const existing = await prisma.creatureTemplate.findUnique({
      where: { id: creatureId },
    });

    // Another campaign's creature answers as one that is not there, as the
    // GET does.
    if (!existing || !isVisibleFromCampaign(existing, campaignId)) {
      return res.status(404).json({ error: 'Not Found', message: 'Creature template not found' });
    }

    // Prevent editing SRD creatures
    if (existing.source === 'srd') {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'Cannot edit SRD creatures. Duplicate it first to create a custom version.',
      });
    }

    // Prevent editing another campaign's creatures
    if (existing.campaignId !== campaignId) {
      return res.status(403).json({ error: 'Forbidden', message: 'Cannot edit creatures from another campaign' });
    }

    const noClass = await growthRefusal(campaignId, data.statBlock, existing.statBlock);
    if (noClass) return res.status(400).json({ error: 'Validation Error', message: noClass });

    // A new picture the GM may read; the one already stored may stay.
    const nextImageUrl = data.imageUrl === undefined ? undefined : data.imageUrl ? normalizeAssetUrl(data.imageUrl, 'tokens') : null;
    if (nextImageUrl !== undefined && !(await canReferenceAsset(nextImageUrl, req.session.userId!, existing.imageUrl, campaignId))) {
      return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to that image' });
    }
    if (nextImageUrl !== undefined && !(await isTokenPicture(nextImageUrl, existing.imageUrl))) {
      return res.status(400).json({ error: 'Validation Error', message: TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE });
    }

    const updated = await prisma.creatureTemplate.update({
      where: { id: creatureId },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.gameSystem !== undefined && { gameSystem: data.gameSystem }),
        ...(data.challengeRating !== undefined && { challengeRating: data.challengeRating }),
        ...(data.creatureType !== undefined && { creatureType: data.creatureType }),
        ...(data.alignment !== undefined && { alignment: data.alignment }),
        // Empty string clears the image; anything else normalises to a full path.
        ...(nextImageUrl !== undefined && { imageUrl: nextImageUrl }),
        ...(data.statBlock !== undefined && { statBlock: toJson(data.statBlock) }),
        ...(data.size !== undefined && { size: data.size }),
        ...(data.disposition !== undefined && { disposition: data.disposition }),
        ...(data.displayMode !== undefined && { displayMode: data.displayMode }),
      },
    });

    return res.json(updated);
  } catch (error) {
    logger.error('Error updating creature template:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update creature template.' });
  }
});

// ============================================
// DELETE — DELETE /:creatureId
// GM only. Cannot delete SRD creatures.
// ============================================

router.delete('/:creatureId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, creatureId } = req.params;

    const existing = await prisma.creatureTemplate.findUnique({
      where: { id: creatureId },
    });

    if (!existing || !isVisibleFromCampaign(existing, campaignId)) {
      return res.status(404).json({ error: 'Not Found', message: 'Creature template not found' });
    }

    if (existing.source === 'srd') {
      return res.status(403).json({ error: 'Forbidden', message: 'Cannot delete SRD creatures' });
    }

    if (existing.campaignId !== campaignId) {
      return res.status(403).json({ error: 'Forbidden', message: 'Cannot delete creatures from another campaign' });
    }

    await prisma.creatureTemplate.delete({ where: { id: creatureId } });

    return res.json({ message: 'Creature template deleted' });
  } catch (error) {
    logger.error('Error deleting creature template:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to delete creature template.' });
  }
});

// ============================================
// DUPLICATE — POST /:creatureId/duplicate
// GM only. Copies any creature (including SRD) into a campaign-specific custom creature.
// ============================================

router.post('/:creatureId/duplicate', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, creatureId } = req.params;
    const userId = req.session.userId!;

    const source = await prisma.creatureTemplate.findUnique({
      where: { id: creatureId },
      omit: { dmOnly: false },
    });

    if (!source || !(await mayUse(req, source))) {
      return res.status(404).json({ error: 'Not Found', message: 'Creature template not found' });
    }

    // Duplicating an older SRD row is a chance to normalise its bare id.
    const imageUrl = normalizeAssetUrl(source.imageUrl, 'tokens');
    // The copy is a new picture, held to the rule as any other is
    // (isTokenPicture), as a token template's copy is: a creature stored
    // before the rule may hold a map picture.
    if (!(await isTokenPicture(imageUrl))) {
      return res.status(400).json({ error: 'Validation Error', message: TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE });
    }

    const duplicate = await prisma.creatureTemplate.create({
      data: {
        id: randomUUID(),
        name: `${source.name} (Custom)`,
        gameSystem: source.gameSystem,
        source: 'custom',
        challengeRating: source.challengeRating,
        creatureType: source.creatureType,
        alignment: source.alignment,
        imageUrl,
        statBlock: source.statBlock as object,
        size: source.size as object,
        disposition: source.disposition,
        displayMode: source.displayMode,
        createdById: userId,
        campaignId,
      },
    });

    return res.status(201).json(duplicate);
  } catch (error) {
    logger.error('Error duplicating creature template:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to duplicate creature template.' });
  }
});

// ============================================
// FAVORITES — GET /favorites
// Returns creature IDs that the current user has favorited in this campaign.
// ============================================

router.get('/favorites/list', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const userId = req.session.userId!;

    const rule = await dmOnlyRule(campaignId, libraryReader(req));
    const favorites = await prisma.creatureFavorite.findMany({
      // The creature filter covers rows stored before the campaign was checked
      // when they were favourited.
      where: { campaignId, userId, creature: { AND: [{ OR: [{ campaignId: null }, { campaignId }] }, rule.where] } },
      include: { creature: { omit: { dmOnly: false } } },
      orderBy: { creature: { name: 'asc' } },
    });

    return res.json({
      favoriteIds: favorites.map((f) => f.creatureId),
      creatures: favorites.map((f) => rule.told(f.creature)),
    });
  } catch (error) {
    logger.error('Error listing creature favorites:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list favorites.' });
  }
});

// ============================================
// FAVORITE — POST /:creatureId/favorite
// Toggle favorite for the current user in this campaign.
// ============================================

router.post('/:creatureId/favorite', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, creatureId } = req.params;
    const userId = req.session.userId!;

    const creature = await prisma.creatureTemplate.findUnique({
      where: { id: creatureId },
      select: { id: true, campaignId: true, source: true, dmOnly: true },
    });

    if (!creature || !(await mayUse(req, creature))) {
      return res.status(404).json({ error: 'Not Found', message: 'Creature template not found' });
    }

    // Check if already favorited
    const existing = await prisma.creatureFavorite.findUnique({
      where: {
        campaignId_userId_creatureId: { campaignId, userId, creatureId },
      },
    });

    // Each write leaves the state it means whatever another click did between
    // the read and here: a second remove finds nothing, a second add finds
    // the favourite already there. Both answered 500.
    if (existing) {
      await prisma.creatureFavorite.deleteMany({ where: { campaignId, userId, creatureId } });
      return res.json({ favorited: false });
    }
    await prisma.creatureFavorite.createMany({
      data: [{ id: randomUUID(), campaignId, userId, creatureId }],
      skipDuplicates: true,
    });
    return res.json({ favorited: true });
  } catch (error) {
    logger.error('Error toggling creature favorite:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to toggle favorite.' });
  }
});

export default router;
