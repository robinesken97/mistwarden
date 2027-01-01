// Added for Mistwarden on 2026-12-11.
/**
 * Which library sources a campaign lists (services/librarySources.ts): every
 * member reads the list, its GM changes one. And the DM only entries its DM
 * shows the players there. Mounted at
 * /api/campaigns/:campaignId/sources.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM, campaignMember } from '../middleware/compose';
import { libraryReader } from '../services/libraryText';
import { listCampaignSources, setCampaignSource, setShownEntry } from '../services/librarySources';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await listCampaignSources(req.params.campaignId, libraryReader(req)));
  } catch (error) {
    logger.error('Error listing a campaign\'s library sources:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list the library sources.' });
  }
});

router.put('/:tag', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const outcome = await setCampaignSource(req.params.campaignId, libraryReader(req), req.params.tag, req.body);
    return res.status(outcome.status).json(outcome.body);
  } catch (error) {
    logger.error('Error saving a campaign\'s library source:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to save the library source.' });
  }
});

// A DM only entry of the server's library shown to this campaign's players, or hidden again.
router.put('/entries/shown', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const outcome = await setShownEntry(req.params.campaignId, libraryReader(req), req.body);
    return res.status(outcome.status).json(outcome.body);
  } catch (error) {
    logger.error('Error showing a library entry to a campaign\'s players:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to show or hide the entry.' });
  }
});

export default router;
