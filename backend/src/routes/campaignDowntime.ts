// Added for Mistwarden on 2026-12-25.
// ============================================
// The days between adventures (GM only).
// Mounted at /api/campaigns/:campaignId/downtime.
// ============================================
//
// `preview` works out what the days cost and bring, `apply` takes it from the
// purses and lets the days pass (services/downtime.ts).

import { Router, Response } from 'express';
import type { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { prisma } from '../config/database';
import { applyDowntime, previewDowntime } from '../services/downtime';
import { DowntimeApplySchema, DowntimePreviewSchema } from '../validators/downtime';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

/** One route: the body read by its schema, a 5E campaign asked for, the answer sent. */
const answer = <T>(schema: z.ZodType<T>, work: (campaignId: string, userId: string, body: T) => Promise<object>) =>
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { campaignId } = req.params;
      const refuse = (message: string) => res.status(400).json({ error: 'Validation Error', message });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Invalid request');
      const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { gameSystem: true } });
      if (campaign.gameSystem !== 'FIFTH_EDITION') return refuse('The days between adventures are worked out here in a 5E campaign only.');
      return res.status(200).json(await work(campaignId, req.session.userId!, parsed.data));
    } catch (error) {
      logger.error('The days between adventures failed', { err: error });
      return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to work out the days between adventures.' });
    }
  };

router.post('/preview', campaignGM, gmActionLimiter, answer(DowntimePreviewSchema, (campaignId, _userId, body) => previewDowntime(campaignId, body)));
router.post('/apply', campaignGM, gmActionLimiter, answer(DowntimeApplySchema, applyDowntime));

export default router;
