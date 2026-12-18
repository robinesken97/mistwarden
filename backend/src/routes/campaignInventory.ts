/**
 * The GM giving a character of the campaign an Item Library item
 * (services/itemGive.ts). Mounted at
 * /api/campaigns/:campaignId/characters/:characterId/inventory.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { giveItem } from '../services/itemGive';
import { emitCharacterUpdated } from '../websocket/utils';
import { characterForReader } from '../utils/gmNotes';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

// The GM gives a character of the campaign an item: { itemId, quantity }.
router.post('/', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, characterId } = req.params;
    const given = await giveItem(campaignId, characterId, req.body);
    if (!('character' in given)) return res.status(given.status).json(given.body);
    try {
      await emitCharacterUpdated(campaignId, given.character, { characterId, userId: req.session.userId!, tokensChanged: false });
    } catch (error) {
      logger.error('Failed to broadcast a given item; the item stands', { err: error });
    }
    return res.status(200).json({ ...given.body, character: characterForReader(given.character, true) });
  } catch (error) {
    logger.error('Error giving an item:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to give the item.' });
  }
});

export default router;
