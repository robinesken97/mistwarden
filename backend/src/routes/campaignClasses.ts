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
import { nameKey, onePerName } from '../utils/onePerName';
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
 * `sameNamed` has the rows of a name that stands in several books which
 * `subclasses` does not give whole, for a character that holds one of them: the
 * one it was built with stays its own, merged away or `unlisted` (its source
 * switched off) as it may be.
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
  const isOff = (s: { campaignId: string | null; source: string }) => !s.campaignId && off.has(s.source);
  const listed = onePerName(rows.filter((s) => !isOff(s)));
  const names = new Set(listed.map(nameKey));
  const unlisted = onePerName(rows.filter((s) => isOff(s) && !names.has(nameKey(s))));
  // With its own texts: one this reader may not read may stand there with the SRD's.
  const given = new Set(listed.flatMap((s) => [s, ...(s.versions ?? [])]).filter((s) => s.featureTexts !== null && !('textsOf' in s)).map((s) => s.id));
  const count = new Map<string, number>();
  for (const s of rows) count.set(nameKey(s), (count.get(nameKey(s)) ?? 0) + 1);
  const sameNamed = rows.filter((s) => count.get(nameKey(s))! > 1 && !given.has(s.id)).map((s) => ({ ...s, ...(isOff(s) && { unlisted: true as const }) }));
  return { ...classRowForReader(found, reads), subclasses: [...listed, ...unlisted], sameNamed };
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
