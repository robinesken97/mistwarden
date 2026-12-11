// Added for Mistwarden on 2026-12-06.
/**
 * A campaign's character options, read-only, for the character builder: the
 * SRD's species, backgrounds and feats, the instance's own and the
 * campaign's own, never another campaign's. The lists are short, so each row
 * comes with its texts; an imported row's texts only for the GM and an
 * administrator, unless the GM lets the players read imported texts
 * (services/libraryText.ts), as for classes. Mounted at
 * /api/campaigns/:campaignId/character-options; the instance's alone, for
 * the builder without a campaign, at /api/character-options (instanceRouter,
 * Mistwarden 2026-12-11), with texts as services/libraryText.ts says outside a
 * campaign.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { authenticated, campaignMember } from '../middleware/compose';
import { prisma } from '../config/database';
import { classRowForReader, readsInstanceText, readsSpellText } from '../services/libraryText';
import logger from '../utils/logger';
import { preferBookRows } from '../utils/preferBookRows';

const router = Router({ mergeParams: true });

const SELECT = { id: true, name: true, source: true, gameSystem: true, campaignId: true, data: true, description: true, featureTexts: true } as const;

/** The species, backgrounds and feats of a campaign, or with campaignId null of the instance alone (routes/classes.ts), as this reader may read them. */
export async function characterOptions(campaignId: string | null, readsText: boolean) {
  const where = campaignId ? { OR: [{ campaignId: null }, { campaignId }] } : { campaignId: null };
  const query = { where, select: SELECT, orderBy: [{ name: 'asc' as const }, { source: 'asc' as const }, { id: 'asc' as const }] };
  const [species, backgrounds, feats] = await Promise.all([
    prisma.speciesTemplate.findMany(query),
    prisma.backgroundTemplate.findMany(query),
    prisma.featTemplate.findMany(query),
  ]);
  const forReader = <T extends { name: string; source: string; description: string; featureTexts: unknown }>(rows: T[]) => preferBookRows(rows).map((r) => classRowForReader(r, readsText));
  return { species: forReader(species), backgrounds: forReader(backgrounds), feats: forReader(feats) };
}

router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await characterOptions(req.params.campaignId, await readsSpellText(req)));
  } catch (error) {
    logger.error('Error listing character options:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list character options' });
  }
});

export const instanceRouter = Router();

instanceRouter.get('/', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await characterOptions(null, await readsInstanceText(req)));
  } catch (error) {
    logger.error('Error listing the instance character options:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list character options' });
  }
});

export default router;
