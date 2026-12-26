// Added for Mistwarden on 2026-12-25.
// ============================================
// A day of travel for the group (GM only).
// Mounted at /api/campaigns/:campaignId/travel.
// ============================================
//
// `preview` works the day out, `apply` rolls it and writes it where the
// campaign's effects are automatic, `confirm` writes the DM's numbers
// (services/travelDay.ts).

import { Router, Response } from 'express';
import type { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { prisma } from '../config/database';
import { applyTravel, confirmTravel, previewTravel } from '../services/travelDay';
import { TravelApplySchema, TravelConfirmSchema, TravelPreviewSchema } from '../validators/travel';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

/** One route: the body read by its schema, a 5E campaign asked for, the answer sent. */
const answer = <T>(schema: z.ZodType<T>, work: (campaignId: string, userId: string, body: T) => Promise<object | null>) =>
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { campaignId } = req.params;
      const refuse = (message: string) => res.status(400).json({ error: 'Validation Error', message });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Invalid request');
      const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { gameSystem: true } });
      if (campaign.gameSystem !== 'FIFTH_EDITION') return refuse('A day of travel is worked out here in a 5E campaign only.');
      const done = await work(campaignId, req.session.userId!, parsed.data);
      if (!done) return res.status(409).json({ error: 'Conflict', message: 'That dayId was already rolled with other hours, weather or food. Send the same day again, or a new dayId.' });
      return res.status(200).json(done);
    } catch (error) {
      logger.error('A day of travel failed', { err: error });
      return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to work out the day of travel.' });
    }
  };

router.post('/preview', campaignGM, gmActionLimiter, answer(TravelPreviewSchema, (campaignId, _userId, body) => previewTravel(campaignId, body)));
router.post('/apply', campaignGM, gmActionLimiter, answer(TravelApplySchema, applyTravel));
router.post('/confirm', campaignGM, gmActionLimiter, answer(TravelConfirmSchema, confirmTravel));

export default router;
