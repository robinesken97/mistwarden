// Added for Mistwarden on 2026-12-06.
/**
 * The instance's class library: the SRD import (services/classSeed.ts, and
 * since stage 3 services/characterOptionSeed.ts: species, backgrounds, feats), for
 * platform admins only, as the spell import is. A campaign's members read the
 * classes through campaignClasses.ts; any signed-in user reads the instance's
 * own (no campaign's) here, for the builder without a campaign (2026-12-11). Mounted at /api/classes. No limiter of
 * its own, for the reason routes/spells.ts gives.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { adminOnly, authenticated } from '../middleware/compose';
import { prisma } from '../config/database';
import { seedSrdClasses, getClassSeedStatus } from '../services/classSeed';
import { seedSrdCharacterOptions, getCharacterOptionSeedStatus } from '../services/characterOptionSeed';
import { SeedSourceError } from '../services/creatureSeed';
import { ClassIconSchema } from '../validators/classes';
import { libraryReader, readsInstanceText } from '../services/libraryText';
import { listClasses, readClass } from './campaignClasses';
import logger from '../utils/logger';
import { importClasses, deleteImportedClasses } from '../services/classImport';
import type { ImportOutcome } from '../services/creatureImport';

const router = Router();

/** Whether this process is running the import; a second one answers 409 at once. */
let seedInProgress = false;

router.get('/seed/status', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const [status, options] = await Promise.all([getClassSeedStatus(prisma), getCharacterOptionSeedStatus(prisma)]);
    return res.json({ ...status, ...options, seedInProgress, canSeed: req.session.platformRole === 'ADMIN' });
  } catch (error) {
    logger.error('Error checking class seed status:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to check class seed status.' });
  }
});

router.post('/seed', adminOnly, async (_req: AuthenticatedRequest, res: Response) => {
  if (seedInProgress) {
    return res.status(409).json({ error: 'Conflict', message: 'The SRD classes are being imported already. Please wait.' });
  }
  seedInProgress = true;
  try {
    // The classes, then the species, backgrounds and feat: the SRD character options, in one action.
    const classes = await seedSrdClasses(prisma);
    const options = await seedSrdCharacterOptions(prisma);
    const sum = (key: keyof typeof classes) => classes[key] + options[key];
    return res.json({
      message: 'SRD character options import complete',
      fetched: sum('fetched'), created: sum('created'), updated: sum('updated'), unchanged: sum('unchanged'), rejected: sum('rejected'),
    });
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

/** Send an import's outcome, or a 500 for what went wrong in the server. */
async function send(res: Response, write: () => Promise<ImportOutcome>, failure: string): Promise<void> {
  try {
    const outcome = await write();
    res.status(outcome.status).json(outcome.body);
  } catch (error) {
    logger.error(`${failure}:`, error);
    res.status(500).json({ error: 'Internal Server Error', message: failure });
  }
}

// A book's classes and subclasses, converted to the library's JSON shape, under a source tag (custom:<tag>), with a dry run.
router.post('/import', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  send(res, () => importClasses(req.body), 'Failed to import the classes'));

router.delete('/imported/:sourceTag', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  send(res, () => deleteImportedClasses(req.params.sourceTag), 'Failed to delete the imported classes'));

// The symbol a class row wears in the Library: one of the known keys, or null for the name's own.
router.patch('/:classId/icon', adminOnly, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = ClassIconSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Bad Request', message: 'Unknown class icon' });
  try {
    const updated = await prisma.classTemplate.updateMany({ where: { id: req.params.classId }, data: { icon: parsed.data.icon } });
    if (updated.count === 0) return res.status(404).json({ error: 'Not Found', message: 'Class not found' });
    return res.json({ id: req.params.classId, icon: parsed.data.icon });
  } catch (error) {
    logger.error('Error setting a class icon:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to set the class icon.' });
  }
});

// The instance's classes and subclasses, no campaign's: numbers and feature names; one class with the texts this reader may read.
router.get('/', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await listClasses(null, libraryReader(req), req.query.all === '1'));
  } catch (error) {
    logger.error('Error listing the instance classes:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list classes.' });
  }
});

router.get('/:classId', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const found = await readClass(null, req.params.classId, libraryReader(req), () => readsInstanceText(req));
    if (!found) return res.status(404).json({ error: 'Not Found', message: 'Class not found' });
    return res.json(found);
  } catch (error) {
    logger.error('Error reading an instance class:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the class.' });
  }
});

export default router;
