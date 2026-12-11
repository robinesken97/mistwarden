// Added for Mistwarden on 2026-12-11.
/**
 * The instance's species, backgrounds and feats (no campaign's), for the
 * character builder without a campaign; texts as services/libraryText.ts says
 * outside a campaign. Mounted at /api/character-options.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { authenticated } from '../middleware/compose';
import { readsInstanceText } from '../services/libraryText';
import logger from '../utils/logger';
import { characterOptions } from './campaignCharacterOptions';

const router = Router();

router.get('/', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await characterOptions(null, await readsInstanceText(req), req.query.all === '1'));
  } catch (error) {
    logger.error('Error listing the instance character options:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list character options' });
  }
});

export default router;
