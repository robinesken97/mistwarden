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
import { onePerName } from '../utils/onePerName';
import { campaignLibrary, withEditions } from '../services/librarySources';

const router = Router({ mergeParams: true });

/** A campaign's rows and the instance's, or with campaignId null the instance's alone (routes/classes.ts). */
const visibleFrom = (campaignId: string | null) => (campaignId ? { OR: [{ campaignId: null }, { campaignId }] } : { campaignId: null });

/** Every field but the texts. */
const LIST_SELECT = { id: true, name: true, source: true, gameSystem: true, campaignId: true, progression: true, updatedAt: true } as const;

/**
 * The class and subclass list of a campaign (the sources it lists only), or of the instance with
 * campaignId null: one subclass per name of a class (utils/onePerName.ts); with `all` every row.
 */
export async function listClasses(campaignId: string | null, all = false) {
  const library = campaignId ? await campaignLibrary(campaignId) : null;
  const where = library ? { AND: [visibleFrom(campaignId), library.hidden] } : visibleFrom(campaignId);
  const order = [{ name: 'asc' as const }, { source: 'asc' as const }, { id: 'asc' as const }];
  const [classes, subclasses] = await Promise.all([
    prisma.classTemplate.findMany({ where, select: { ...LIST_SELECT, icon: true }, orderBy: order }),
    prisma.subclassTemplate.findMany({ where, select: { ...LIST_SELECT, className: true }, orderBy: order }),
  ]);
  const subs = await withEditions('subclasses', subclasses, library);
  return { classes: all ? classes : preferBookRows(classes, library?.prefers), subclasses: all ? subs : onePerName(subs) };
}

/**
 * One class with its subclasses as this reader may read them, or null for one
 * not in the scope. Read by id, so a source the campaign does not list still
 * answers: a sheet's level-up reads its subclass's texts from here. The listed
 * sources merge first, as the list does; an unlisted one only adds names.
 */
export async function readClass(campaignId: string | null, classId: string, readsText: () => Promise<boolean>) {
  const where = visibleFrom(campaignId);
  const found = await prisma.classTemplate.findFirst({ where: { id: classId, ...where } });
  if (!found) return null;
  const subclasses = await prisma.subclassTemplate.findMany({
    where: { className: found.name, ...where },
    orderBy: [{ name: 'asc' }, { source: 'asc' }, { id: 'asc' }],
  });
  const reads = await readsText();
  const library = campaignId ? await campaignLibrary(campaignId) : null;
  const rows = (await withEditions('subclasses', subclasses, library)).map((s) => classRowForReader(s, reads));
  const off = new Set(library?.off);
  const listed = onePerName(rows.filter((s) => s.campaignId || !off.has(s.source)));
  const names = new Set(listed.map((s) => s.name.toLowerCase()));
  const unlisted = onePerName(rows.filter((s) => !s.campaignId && off.has(s.source) && !names.has(s.name.toLowerCase())));
  return { ...classRowForReader(found, reads), subclasses: [...listed, ...unlisted] };
}

router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await listClasses(req.params.campaignId, req.query.all === '1'));
  } catch (error) {
    logger.error('Error listing classes:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list classes.' });
  }
});

router.get('/:classId', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const found = await readClass(req.params.campaignId, req.params.classId, () => readsSpellText(req));
    if (!found) return res.status(404).json({ error: 'Not Found', message: 'Class not found' });
    return res.json(found);
  } catch (error) {
    logger.error('Error reading a class:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the class.' });
  }
});

export default router;
