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
import { heldFirst, heldOnReadableSheet, heldRule, namesOnSheet } from '../services/heldEntries';
import { classRowForReader, libraryReader, readsSpellText } from '../services/libraryText';
import logger from '../utils/logger';
import { preferBookRows } from '../utils/preferBookRows';
import { nameKey, onePerName } from '../utils/onePerName';
import { campaignLibrary, dmOnlyRule, withEditions, type LibraryReader } from '../services/librarySources';

const router = Router({ mergeParams: true });

/** A campaign's rows and the instance's, or with campaignId null the instance's alone (routes/classes.ts). */
const visibleFrom = (campaignId: string | null) => (campaignId ? { OR: [{ campaignId: null }, { campaignId }] } : { campaignId: null });

/** Every field but the texts. */
const LIST_SELECT = { id: true, name: true, source: true, gameSystem: true, campaignId: true, progression: true, updatedAt: true, dmOnly: true } as const;

/**
 * The class and subclass list of a campaign (the sources it lists only), or of the instance with
 * campaignId null, without the DM only rows the reader may not see: one subclass per name of a class (utils/onePerName.ts);
 * with `all` every row. With `sheet`, one the reader may read, what it has of those rows too, in place of the rows of their names.
 */
export async function listClasses(campaignId: string | null, reader: LibraryReader, all = false, sheet?: unknown) {
  const library = campaignId ? await campaignLibrary(campaignId, reader) : null;
  const rule = library?.dmOnly ?? await dmOnlyRule(null, reader);
  const where = { AND: [visibleFrom(campaignId), library?.hidden ?? rule.where] };
  const order = [{ name: 'asc' as const }, { source: 'asc' as const }, { id: 'asc' as const }];
  const [classes, subclasses] = await Promise.all([
    prisma.classTemplate.findMany({ where, select: { ...LIST_SELECT, icon: true }, orderBy: order }),
    prisma.subclassTemplate.findMany({ where, select: { ...LIST_SELECT, className: true }, orderBy: order }),
  ]);
  const held = sheet === undefined ? { classes: [], subclasses: [] } : await keptClasses(campaignId, reader, sheet);
  // A DM only class stands beside the one players get, after it, and replaces none.
  const kept = classes.filter(rule.kept);
  const open = classes.filter((r) => !rule.kept(r));
  const listed = [...(all ? open : preferBookRows(open, library?.prefers)), ...kept];
  if (kept.length) listed.sort((a, b) => a.name.localeCompare(b.name));
  const subs = await withEditions('subclasses', subclasses.map(rule.told), library);
  return {
    classes: heldFirst(listed, held.classes).map(rule.told),
    subclasses: heldFirst(all ? subs : onePerName(subs), (await withEditions('subclasses', held.subclasses.map(rule.told), library))),
  };
}

/** The DM only classes and subclasses a sheet has (services/heldEntries.ts), as the list reads them. */
async function keptClasses(campaignId: string | null, reader: LibraryReader, sheet: unknown) {
  const names = namesOnSheet(sheet);
  const rule = await dmOnlyRule(campaignId, reader);
  const [classes, subclasses] = await Promise.all([
    names.classes.size ? prisma.classTemplate.findMany({ where: rule.marked, select: { ...LIST_SELECT, icon: true } }) : [],
    names.subclasses.size ? prisma.subclassTemplate.findMany({ where: rule.marked, select: { ...LIST_SELECT, className: true } }) : [],
  ]);
  const [keptCls, keptSub] = [classes.filter(rule.kept), subclasses.filter(rule.kept)];
  if (keptCls.length + keptSub.length === 0) return { classes: [], subclasses: [] };
  const holds = await heldRule(campaignId, rule);
  return { classes: keptCls.filter((r) => holds(sheet, 'classes', r)), subclasses: keptSub.filter((r) => holds(sheet, 'subclasses', r)) };
}

/** The same as GET /api/characters/:id/library sends them. */
export async function heldClasses(campaignId: string | null, reader: LibraryReader, sheet: unknown) {
  const [{ classes, subclasses }, rule] = await Promise.all([keptClasses(campaignId, reader, sheet), dmOnlyRule(campaignId, reader)]);
  return { classes: classes.map(rule.told), subclasses: subclasses.map(rule.told) };
}

/**
 * One class with its subclasses as this reader may read them, or null for one
 * not in the scope. Read by id, so a source the campaign does not list still
 * answers: a sheet's level-up reads its subclass's texts from here. The listed
 * sources merge first, as the list does; an unlisted one only adds names.
 * `sameNamed` has the rows of a name that stands in several books which
 * `subclasses` does not give whole, for a character that holds one of them: the
 * one it was built with stays its own, merged away or `unlisted` (its source
 * switched off) as it may be. A DM only
 * one answers a player only where a sheet they may read has it, and is merged
 * with no other: beside one of its name it is in `sameNamed`.
 */
export async function readClass(campaignId: string | null, classId: string, reader: LibraryReader, readsText: () => Promise<boolean>) {
  const where = visibleFrom(campaignId);
  const withMark = { omit: { dmOnly: false } } as const;
  const rule = await dmOnlyRule(campaignId, reader);
  const mayRead = async (kind: 'classes' | 'subclasses', row: Parameters<typeof rule.kept>[0] & { name: string }) => {
    if (rule.sees || !rule.kept(row)) return true;
    const holds = await heldRule(campaignId, rule);
    return heldOnReadableSheet(campaignId, reader, (sheet) => holds(sheet, kind, row));
  };
  const found = await prisma.classTemplate.findFirst({ where: { id: classId, ...where }, ...withMark });
  if (!found || !(await mayRead('classes', found))) return null;
  const ofClass = await prisma.subclassTemplate.findMany({
    where: { className: found.name, ...where },
    orderBy: [{ name: 'asc' }, { source: 'asc' }, { id: 'asc' }],
    ...withMark,
  });
  const allowed = await Promise.all(ofClass.map((row) => mayRead('subclasses', row)));
  const subclasses = ofClass.filter((_, i) => allowed[i]);
  const reads = await readsText();
  const library = campaignId ? await campaignLibrary(campaignId, reader) : null;
  const held = new Set(rule.sees ? [] : subclasses.filter(rule.kept).map((s) => s.id));
  const rows = (await withEditions('subclasses', subclasses.map(rule.told), library)).map((s) => classRowForReader(s, reads));
  const open = rows.filter((s) => !held.has(s.id));
  const off = new Set(library?.off);
  const isOff = (s: { campaignId: string | null; source: string }) => !s.campaignId && off.has(s.source);
  const listed = onePerName(open.filter((s) => !isOff(s)));
  const names = new Set(listed.map(nameKey));
  const unlisted = onePerName(open.filter((s) => isOff(s) && !names.has(nameKey(s))));
  const taken = new Set([...listed, ...unlisted].map(nameKey));
  const alone: typeof listed = rows.filter((s) => held.has(s.id) && !taken.has(nameKey(s)));
  // With its own texts: one this reader may not read may stand there with the SRD's.
  const given = new Set([...listed, ...alone].flatMap((s) => [s, ...(s.versions ?? [])]).filter((s) => s.featureTexts !== null && !('textsOf' in s)).map((s) => s.id));
  const count = new Map<string, number>();
  for (const s of rows) count.set(nameKey(s), (count.get(nameKey(s)) ?? 0) + 1);
  const sameNamed = rows.filter((s) => count.get(nameKey(s))! > 1 && !given.has(s.id)).map((s) => ({ ...s, ...(isOff(s) && { unlisted: true as const }) }));
  return { ...classRowForReader(rule.told(found), reads), subclasses: [...listed, ...unlisted, ...alone], sameNamed };
}

router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await listClasses(req.params.campaignId, libraryReader(req), req.query.all === '1'));
  } catch (error) {
    logger.error('Error listing classes:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list classes.' });
  }
});

router.get('/:classId', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const found = await readClass(req.params.campaignId, req.params.classId, libraryReader(req), () => readsSpellText(req));
    if (!found) return res.status(404).json({ error: 'Not Found', message: 'Class not found' });
    return res.json(found);
  } catch (error) {
    logger.error('Error reading a class:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the class.' });
  }
});

export default router;
