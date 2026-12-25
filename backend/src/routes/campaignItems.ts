/**
 * A campaign's Item Library: what its members may read (the instance's items
 * and the campaign's own, overrides in place of what they override, hidden
 * ones only as services/itemLinks.ts says), its GM's own items and
 * overrides. An imported item is read without its description by anyone but
 * the GM and an administrator (services/libraryText.ts). Mounted at
 * /api/campaigns/:campaignId/items; giving an item is campaignInventory.ts.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM, campaignMember } from '../middleware/compose';
import { campaignItem, campaignItems, listedItems, withFamily, type ItemReader } from '../services/itemLinks';
import { createItem, updateItem, deleteItem, overrideItem, ITEM_NOT_FOUND } from '../services/itemLibrary';
import { libraryRowForReader, readsLibraryText } from '../services/libraryText';
import { srdCurse, withoutCurseText } from '../services/srdCurses';
import { sendSpellOutcome as sendOutcome } from './spells';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

const readerOf = (req: AuthenticatedRequest): ItemReader => ({
  userId: req.session.userId!,
  isGm: req.campaignMembership?.role === 'GM',
});

// Every item the reader may see in the campaign, of the sources it lists, without descriptions, by name; no family entry (itemLinks.ts listedItems).
router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json({ items: listedItems(await campaignItems(req.params.campaignId, readerOf(req), true)) });
  } catch (error) {
    logger.error('Error listing items:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list items.' });
  }
});

router.get('/:itemId', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const item = await campaignItem(req.params.campaignId, readerOf(req), req.params.itemId);
    if (!item) return res.status(404).json({ error: 'Not Found', message: ITEM_NOT_FOUND });
    // The DM is told the curse the item comes with when given; a player reads its text without one (services/srdCurses.ts).
    if (req.campaignMembership?.role === 'GM') {
      const curse = srdCurse(item);
      return res.json({ ...withFamily(item), ...(curse && { curse }) });
    }
    const readsText = readsLibraryText(req);
    const read = libraryRowForReader(item, readsText);
    return res.json(withFamily(readsText ? read : await withoutCurseText(read, req.session.userId!, req.params.campaignId)));
  } catch (error) {
    logger.error('Error reading an item:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the item.' });
  }
});

router.post('/', campaignGM, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => createItem(req.params.campaignId, req.session.userId!, req.body), 'Failed to save the item'));

router.post('/:itemId/override', campaignGM, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => overrideItem(req.params.campaignId, req.session.userId!, req.params.itemId, req.body), 'Failed to save the item'));

router.put('/:itemId', campaignGM, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => updateItem(req.params.campaignId, req.params.itemId, req.body), 'Failed to save the item'));

router.delete('/:itemId', campaignGM, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => deleteItem(req.params.campaignId, req.params.itemId), 'Failed to delete the item'));

export default router;
