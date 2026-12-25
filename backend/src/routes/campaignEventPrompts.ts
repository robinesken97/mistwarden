// Added for Mistwarden on 2026-12-26.
// ============================================
// The DM's event prompts (services/eventPrompts.ts), theirs alone: nobody
// else is sent the list. Read and stored whole. Mounted under /api/campaigns.
// ============================================

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { eventPromptsOf, saveEventPrompts } from '../services/eventPrompts';
import { EventPromptsSchema } from '../validators/eventPrompts';
import logger from '../utils/logger';

const router = Router();

const invalid = (res: Response, message: string) => res.status(400).json({ error: 'Validation Error', message });

const failed = (res: Response, error: unknown, what: string) => {
  logger.error(`Error: ${what} the event prompts`, { err: error });
  return res.status(500).json({ error: 'Internal Server Error', message: `Failed to ${what} the event prompts.` });
};

/** GET /api/campaigns/:campaignId/event-prompts — the list (GM only). */
router.get('/:campaignId/event-prompts', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json({ prompts: await eventPromptsOf(req.params.campaignId) });
  } catch (error) {
    return failed(res, error, 'load');
  }
});

/** PUT /api/campaigns/:campaignId/event-prompts — store the whole list. Body { prompts }; an entry without an id is given one. */
router.put('/:campaignId/event-prompts', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = EventPromptsSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message ?? 'Invalid event prompts');
    const prompts = await saveEventPrompts(req.params.campaignId, parsed.data.prompts);
    return prompts ? res.json({ prompts }) : invalid(res, 'An event prompt names a table that is not one of this campaign');
  } catch (error) {
    return failed(res, error, 'save');
  }
});

export default router;
