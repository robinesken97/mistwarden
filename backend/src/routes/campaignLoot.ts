// Added for Mistwarden on 2026-12-26.
// ============================================
// The DM gives coins and items to several characters at once (services/loot.ts),
// and rolls a hoard to give (services/hoards.ts).
// Mounted at /api/campaigns/:campaignId/loot.
// ============================================

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { giveLoot } from '../services/loot';
import { rollHoard } from '../services/hoards';
import { GiveLootSchema, RollHoardSchema } from '../validators/loot';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

/** POST …/loot/give: body { requestId, gives: [{ characterId, coins?, items? }] }. All of it, or nothing. */
router.post('/give', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = GiveLootSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    const answer = await giveLoot(req.params.campaignId, req.session.userId!, parsed.data);
    return res.status(answer.status).json(answer.body);
  } catch (error) {
    logger.error('Error giving loot', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to give it.' });
  }
});

/** POST …/loot/hoard: body { challengeRating }. 200 { challengeRating, coins, items, missing }, rolled and given to nobody yet. */
router.post('/hoard', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = RollHoardSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    return res.json(await rollHoard(req.params.campaignId, req.session.userId!, parsed.data.challengeRating));
  } catch (error) {
    logger.error('Error rolling a hoard', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to roll the hoard.' });
  }
});

export default router;
