// Added for Mistwarden on 2026-12-06.
/**
 * The instance's class library: the SRD import (services/classSeed.ts), for
 * platform admins only, as the spell import is. A campaign's members read the
 * classes through campaignClasses.ts. Mounted at /api/classes. No limiter of
 * its own, for the reason routes/spells.ts gives.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { adminOnly, authenticated } from '../middleware/compose';
import { prisma } from '../config/database';
import { seedSrdClasses, getClassSeedStatus } from '../services/classSeed';
import { SeedSourceError } from '../services/creatureSeed';
import logger from '../utils/logger';

const router = Router();

/** Whether this process is running the import; a second one answers 409 at once. */
let seedInProgress = false;

router.get('/seed/status', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const status = await getClassSeedStatus(prisma);
    return res.json({ ...status, seedInProgress, canSeed: req.session.platformRole === 'ADMIN' });
  } catch (error) {
    logger.error('Error checking class seed status:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to check class seed status' });
  }
});

router.post('/seed', adminOnly, async (_req: AuthenticatedRequest, res: Response) => {
  if (seedInProgress) {
    return res.status(409).json({ error: 'Conflict', message: 'The SRD classes are being imported already. Please wait.' });
  }
  seedInProgress = true;
  try {
    const result = await seedSrdClasses(prisma);
    return res.json({ message: 'SRD class import complete', ...result });
  } catch (error) {
    if (error instanceof SeedSourceError) {
      logger.warn('SRD class import stopped', { reason: error.message });
      return res.status(502).json({ error: 'Bad Gateway', message: error.message });
    }
    logger.error('Error seeding SRD classes:', error);
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to import the SRD classes. Check that the server can reach api.open5e.com.',
    });
  } finally {
    seedInProgress = false;
  }
});

export default router;
