// Added for Mistwarden on 2026-12-26.
// ============================================
// The administrator stores the random tables of a library source
// (services/libraryTables.ts). Mounted at /api/admin/library-tables.
// ============================================

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { adminOnly } from '../middleware/compose';
import { importLibraryTables } from '../services/libraryTables';
import { writeAdminLog } from '../services/systemLog';
import logger from '../utils/logger';

const router = Router();

/** PUT /api/admin/library-tables: all tables of one source, in place of those stored. Body { sourceTag, edition, name?, dryRun?, tables }. */
router.put('/', adminOnly, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const outcome = await importLibraryTables(req.body);
    const body = outcome.body as { source?: string; dryRun?: boolean; counts?: Record<string, number> };
    if (outcome.status === 200 && !body.dryRun) await writeAdminLog(req.session.userId!, `Stored the random tables of ${body.source}`, 'INFO', { counts: body.counts! });
    return res.status(outcome.status).json(outcome.body);
  } catch (error) {
    logger.error('Error storing library tables', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to store the tables.' });
  }
});

export default router;
