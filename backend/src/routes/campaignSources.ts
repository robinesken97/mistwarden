// Added for Mistwarden on 2026-12-11.
/**
 * Which library sources a campaign lists (services/librarySources.ts): every
 * member reads the list, its GM changes one. Mounted at
 * /api/campaigns/:campaignId/sources.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM, campaignMember } from '../middleware/compose';
import { listCampaignSources, setCampaignSource } from '../services/librarySources';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await listCampaignSources(req.params.campaignId));
  } catch (error) {
    logger.error('Error listing a campaign\'s library sources:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list the library sources.' });
  }
});

router.put('/:tag', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const outcome = await setCampaignSource(req.params.campaignId, req.params.tag, req.body);
    return res.status(outcome.status).json(outcome.body);
  } catch (error) {
    logger.error('Error saving a campaign\'s library source:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to save the library source.' });
  }
});

export default router;
