// Added for Mistwarden on 2026-12-06.
/**
 * A campaign's class library, read-only: the SRD's classes and subclasses,
 * the instance's own and the campaign's own, never another campaign's (a book's class of an SRD class's name hides the SRD's, unless ?all=1 asks for both). The
 * list carries numbers and feature names only; one class is read with its
 * texts and its subclasses'. An imported row's texts reach the GM and an
 * administrator only, unless the GM lets the players read imported texts
 * (services/libraryText.ts), as for spells. Mounted at
 * /api/campaigns/:campaignId/classes.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignMember } from '../middleware/compose';
import { prisma } from '../config/database';
import { classRowForReader, readsSpellText } from '../services/libraryText';
import logger from '../utils/logger';
import { preferBookRows } from '../utils/preferBookRows';

const router = Router({ mergeParams: true });

const visibleFrom = (campaignId: string) => ({ OR: [{ campaignId: null }, { campaignId }] });

/** Every field but the texts. */
const LIST_SELECT = { id: true, name: true, source: true, gameSystem: true, campaignId: true, progression: true, updatedAt: true } as const;

router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const where = visibleFrom(req.params.campaignId);
    const order = [{ name: 'asc' as const }, { source: 'asc' as const }, { id: 'asc' as const }];
    const [classes, subclasses] = await Promise.all([
      prisma.classTemplate.findMany({ where, select: { ...LIST_SELECT, icon: true }, orderBy: order }),
      prisma.subclassTemplate.findMany({ where, select: { ...LIST_SELECT, className: true }, orderBy: order }),
    ]);
    return res.json({ classes: req.query.all === '1' ? classes : preferBookRows(classes), subclasses: preferBookRows(subclasses) });
  } catch (error) {
    logger.error('Error listing classes:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list classes' });
  }
});

router.get('/:classId', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const where = visibleFrom(req.params.campaignId);
    const found = await prisma.classTemplate.findFirst({ where: { id: req.params.classId, ...where } });
    if (!found) return res.status(404).json({ error: 'Not Found', message: 'Class not found' });
    const subclasses = await prisma.subclassTemplate.findMany({
      where: { className: found.name, ...where },
      orderBy: [{ name: 'asc' }, { source: 'asc' }, { id: 'asc' }],
    });
    const readsText = await readsSpellText(req);
    return res.json({ ...classRowForReader(found, readsText), subclasses: preferBookRows(subclasses).map((s) => classRowForReader(s, readsText)) });
  } catch (error) {
    logger.error('Error reading a class:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the class' });
  }
});

export default router;
