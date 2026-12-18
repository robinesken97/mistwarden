/**
 * The instance's Item Library: the Markdown import by source tag
 * (services/itemImport.ts) and the instance's own items, which every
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
import { sendSpellOutcome as sendOutcome } from './spells';

const router = Router();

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
    return res.json(withFamily(libraryRowForReader(item, readsLibraryText(req))));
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
