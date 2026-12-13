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
 *   inferOrigin reads (services/featureMappings.ts originLibraryOf). A
 *   campaign's own rows only for its members.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { authenticated } from '../middleware/compose';
import { prisma } from '../config/database';
import { mappingRows, originLibraryOf } from '../services/featureMappings';
import { OriginsQuerySchema } from '../validators/featureMappings';
import logger from '../utils/logger';

const router = Router();

router.get('/', authenticated, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json({ mappings: await mappingRows() });
  } catch (error) {
    logger.error('Error listing feature mappings:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list feature mappings' });
  }
});

router.get('/origins', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = OriginsQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid query' });
  const { class: classes, subclass: subclasses, race, background, campaignId } = parsed.data;
  try {
    if (campaignId) {
      const member = await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId: req.session.userId!, campaignId } }, select: { userId: true } });
      // Answered as if the campaign were not there.
      if (!member) return res.status(404).json({ error: 'Not Found', message: 'Campaign not found' });
    }
    return res.json({ library: await originLibraryOf({ classes, subclasses, race, background }, campaignId ?? null) });
  } catch (error) {
    logger.error('Error reading feature origins:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read feature origins' });
  }
});

export default router;
