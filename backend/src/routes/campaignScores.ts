// ============================================
// Campaign scores: named counters the DM keeps for each member.
// Mounted at /api/campaigns/:campaignId/scores.
// ============================================
//
// The DM reads and writes every player's; a player reads their own alone; a
// spectator has none. A change is told by `scores.changed`, which carries no
// number, to the member and the GMs.

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM, campaignMember } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { prisma } from '../config/database';
import { ScoresSchema, readScores } from '../validators/scores';
import { bestEffort, broadcastToUser } from '../websocket/utils';
import { toJson } from '../utils/prisma-json';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const userId = req.session.userId!;
    const role = req.campaignMembership!.role;
    if (role === 'SPECTATOR') return res.status(200).json({ members: [] });
    const rows = await prisma.campaignMembership.findMany({
      where: { campaignId, role: 'PLAYER', ...(role !== 'GM' && { userId }) },
      select: { userId: true, scores: true, user: { select: { displayName: true } } },
      orderBy: { joinedAt: 'asc' },
    });
    return res.status(200).json({ members: rows.map((r) => ({ userId: r.userId, name: r.user.displayName, scores: readScores(r.scores) })) });
  } catch (error) {
    logger.error('Error reading campaign scores', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the scores.' });
  }
});

router.put('/:userId', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, userId } = req.params;
    const parsed = ScoresSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid scores' });
    const written = await prisma.campaignMembership.updateMany({ where: { campaignId, userId, role: 'PLAYER' }, data: { scores: toJson(parsed.data.scores) } });
    if (written.count === 0) return res.status(404).json({ error: 'Not Found', message: 'No such player in this campaign' });
    const gms = await prisma.campaignMembership.findMany({ where: { campaignId, role: 'GM' }, select: { userId: true } });
    // Saved either way: a telling that fails is only logged.
    await bestEffort('scores.changed', async () => {
      for (const to of new Set([userId, ...gms.map((g) => g.userId)])) broadcastToUser(to, 'scores.changed', { campaignId });
    });
    return res.status(200).json({ scores: parsed.data.scores });
  } catch (error) {
    logger.error('Error saving campaign scores', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to save the scores.' });
  }
});

export default router;
