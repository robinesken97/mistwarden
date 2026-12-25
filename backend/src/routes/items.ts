/**
 * The instance's Item Library: the SRD import (services/itemSeed.ts), the
 * Markdown import by source tag (services/itemImport.ts) and the instance's own items, which every
 * campaign lists (campaignItems.ts). Platform admins only, as the spell
 * import is. Any signed-in user reads the instance's items (no campaign's)
 * here, for the builder without a campaign (2026-12-11); an imported item's
 * description an administrator only, as in a campaign (services/libraryText.ts).
 * Mounted at /api/items. No limiter of its own, for the reason
 * routes/spells.ts gives.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { adminOnly, authenticated } from '../middleware/compose';
import { createItem, updateItem, deleteItem, ITEM_NOT_FOUND } from '../services/itemLibrary';
import { campaignItem, campaignItems, listedItems, withFamily } from '../services/itemLinks';
import { libraryRowForReader, readsLibraryText } from '../services/libraryText';
import logger from '../utils/logger';
import { importItemMarkdown, deleteImportedItems } from '../services/itemImport';
import { withoutCurseText } from '../services/srdCurses';
import { sendSpellOutcome as sendOutcome } from './spells';
import { prisma } from '../config/database';
import { seedSrdItems, getItemSeedStatus } from '../services/itemSeed';
import { SeedSourceError } from '../services/creatureSeed';

const router = Router();

/** Whether this process is running the SRD import; a second one answers 409 at once. */
let seedInProgress = false;

router.get('/seed/status', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const status = await getItemSeedStatus(prisma);
    return res.json({ ...status, seedInProgress, canSeed: req.session.platformRole === 'ADMIN' });
  } catch (error) {
    logger.error('Error checking item seed status:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to check item seed status.' });
  }
});

router.post('/seed', adminOnly, async (_req: AuthenticatedRequest, res: Response) => {
  if (seedInProgress) {
    return res.status(409).json({ error: 'Conflict', message: 'The SRD items are being imported already. Please wait.' });
  }
  seedInProgress = true;
  try {
    const result = await seedSrdItems(prisma);
    return res.json({ message: 'SRD item import complete', ...result });
  } catch (error) {
    if (error instanceof SeedSourceError) {
      logger.warn('SRD item import stopped', { reason: error.message });
      return res.status(502).json({ error: 'Bad Gateway', message: error.message });
    }
    logger.error('Error seeding SRD items:', error);
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to import the SRD items. Check that the server can reach api.open5e.com.',
    });
  } finally {
    seedInProgress = false;
  }
});

router.post('/import-markdown', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => importItemMarkdown(req.body), 'Failed to import the items'));

router.delete('/imported/:sourceTag', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => deleteImportedItems(req.params.sourceTag), 'Failed to delete the imported items'));

// The instance's items, no campaign's, to read: the list without descriptions, and one item.
router.get('/', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json({ items: listedItems(await campaignItems(null, { userId: req.session.userId!, isGm: false })) });
  } catch (error) {
    logger.error('Error listing the instance items:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list items.' });
  }
});

router.get('/:itemId', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const item = await campaignItem(null, { userId: req.session.userId!, isGm: false }, req.params.itemId);
    if (!item) return res.status(404).json({ error: 'Not Found', message: ITEM_NOT_FOUND });
    const readsText = readsLibraryText(req);
    const read = libraryRowForReader(item, readsText);
    return res.json(withFamily(readsText ? read : await withoutCurseText(read, req.session.userId!, null)));
  } catch (error) {
    logger.error('Error reading an instance item:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the item.' });
  }
});

// The instance's own items: no campaign, source custom.
router.post('/', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => createItem(null, req.session.userId!, req.body), 'Failed to save the item'));

router.put('/:itemId', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => updateItem(null, req.params.itemId, req.body), 'Failed to save the item'));

router.delete('/:itemId', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => deleteItem(null, req.params.itemId), 'Failed to delete the item'));

export default router;
