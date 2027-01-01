// Added for Mistwarden on 2026-12-13.
/**
 * What the browser reads of the instance's feature mappings, mounted at
 * /api/feature-mappings. Read only; any signed-in user (writing stays with
 * PUT /api/admin/feature-mappings). The level-up, the builder and the
 * sheet's feature groups need the instance's mappings and the library's
 * origins, which a player could not read through the admin route.
 *
 * - GET /: every mapping as the re-sync reads it (kind, owner, name, mapping).
 * - GET /origins: the library rows of the names a sheet holds, in the shape
 *   inferOrigin reads (services/featureMappings.ts shapeOriginLibrary). The
 *   rows are those the library's own read routes list for the reader: with a
 *   campaign (members only, 403 otherwise) its listed sources and own rows
 *   (routes/campaignClasses.ts, campaignCharacterOptions.ts), without one the
 *   instance's alone. Only names and feature names, never texts.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { authenticated } from '../middleware/compose';
import { prisma } from '../config/database';
import { mappingRows, pickOriginRows, shapeOriginLibrary } from '../services/featureMappings';
import { listClasses } from './campaignClasses';
import { characterOptions } from './campaignCharacterOptions';
import { rowVersions } from '../utils/onePerName';
import { NOT_A_MEMBER_MESSAGE } from '../middleware/rbac';
import { OriginsQuerySchema } from '../validators/featureMappings';
import logger from '../utils/logger';

const router = Router();

router.get('/', authenticated, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json({ mappings: await mappingRows() });
  } catch (error) {
    logger.error('Error listing feature mappings:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list feature mappings.' });
  }
});

router.get('/origins', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = OriginsQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid query' });
  const { class: classes, subclass: subclasses, race, background, campaignId } = parsed.data;
  try {
    if (campaignId) {
      const member = await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId: req.session.userId!, campaignId } }, select: { userId: true } });
      // As campaignMember answers a non-member (an administrator is no exception).
      if (!member) return res.status(403).json({ error: 'Forbidden', message: NOT_A_MEMBER_MESSAGE });
    }
    // The lists the library's own routes give this reader: same rows, so a source switched off or a row a book's replaces stays out here too.
    const [{ classes: cls, subclasses: sub }, options] = await Promise.all([listClasses(campaignId ?? null), characterOptions(campaignId ?? null, false)]);
    // Every version of a name: a character may hold another than the one listed first.
    const rows = pickOriginRows({ classes: cls, subclasses: sub.flatMap((r) => rowVersions(r)), species: options.species.flatMap((r) => rowVersions(r)), backgrounds: options.backgrounds.flatMap((r) => rowVersions(r)), feats: options.feats }, { classes, subclasses, race, background });
    return res.json({ library: shapeOriginLibrary(rows) });
  } catch (error) {
    logger.error('Error reading feature origins:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read feature origins.' });
  }
});

export default router;
