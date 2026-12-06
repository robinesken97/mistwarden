/**
 * The instance's Item Library: the Markdown import by source tag
 * (services/itemImport.ts) and the instance's own items, which every
 * campaign lists (campaignItems.ts). Platform admins only, as the spell
 * import is. Mounted at /api/items. No limiter of its own, for the reason
 * routes/spells.ts gives.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { adminOnly } from '../middleware/compose';
import { createItem, updateItem, deleteItem } from '../services/itemLibrary';
import { importItemMarkdown, deleteImportedItems } from '../services/itemImport';
import { sendSpellOutcome as sendOutcome } from './spells';

const router = Router();

router.post('/import-markdown', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => importItemMarkdown(req.body), 'Failed to import the items'));

router.delete('/imported/:sourceTag', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => deleteImportedItems(req.params.sourceTag), 'Failed to delete the imported items'));

// The instance's own items: no campaign, source custom.
router.post('/', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => createItem(null, req.session.userId!, req.body), 'Failed to save the item'));

router.put('/:itemId', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => updateItem(null, req.params.itemId, req.body), 'Failed to save the item'));

router.delete('/:itemId', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => deleteItem(null, req.params.itemId), 'Failed to delete the item'));

export default router;
