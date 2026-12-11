// Added for Mistwarden on 2026-12-06.
/**
 * A campaign's character options, read-only, for the character builder: the
 * SRD's species, backgrounds and feats, the instance's own and the
 * campaign's own, never another campaign's. The lists are short, so each row
 * comes with its texts; an imported row's texts only for the GM and an
 * administrator, unless the GM lets the players read imported texts
 * (services/libraryText.ts), as for classes. Mounted at
 * /api/campaigns/:campaignId/character-options.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignMember } from '../middleware/compose';
import { prisma } from '../config/database';
import { classRowForReader, readsSpellText } from '../services/libraryText';
import logger from '../utils/logger';
import { preferBookRows } from '../utils/preferBookRows';

const router = Router({ mergeParams: true });

const SELECT = { id: true, name: true, source: true, gameSystem: true, campaignId: true, data: true, description: true, featureTexts: true } as const;

router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const query = { where: { OR: [{ campaignId: null }, { campaignId: req.params.campaignId }] }, select: SELECT, orderBy: [{ name: 'asc' as const }, { source: 'asc' as const }, { id: 'asc' as const }] };
    const [species, backgrounds, feats, readsText] = await Promise.all([
      prisma.speciesTemplate.findMany(query),
      prisma.backgroundTemplate.findMany(query),
      prisma.featTemplate.findMany(query),
      readsSpellText(req),
    ]);
    const forReader = <T extends { name: string; source: string; description: string; featureTexts: unknown }>(rows: T[]) => (req.query.all === '1' ? rows : preferBookRows(rows)).map((r) => classRowForReader(r, readsText));
    return res.json({ species: forReader(species), backgrounds: forReader(backgrounds), feats: forReader(feats) });
  } catch (error) {
    logger.error('Error listing character options:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list character options' });
  }
});

export default router;
