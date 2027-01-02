// Added for Mistwarden on 2026-12-13.
/**
 * What the browser reads of the instance's feature mappings, mounted at
 * /api/feature-mappings. Read only; any signed-in user (writing stays with
 * PUT /api/admin/feature-mappings). The level-up, the builder and the
 * sheet's feature groups need the instance's mappings and the library's
 * origins, which a player could not read through the admin route.
 *
 * - GET /: every mapping as the re-sync reads it (kind, owner, name, mapping),
 *   but those of DM only entries (services/featureMappings.ts mappingRowsFor),
 *   which a campaign's DM is sent with that `campaignId`.
 * - GET /origins: the library rows of the names a sheet holds, in the shape
 *   inferOrigin reads (services/featureMappings.ts shapeOriginLibrary). The
 *   rows are those the library's own read routes list for the reader: with a
 *   campaign (members only, 403 otherwise) its listed sources and own rows
 *   (routes/campaignClasses.ts, campaignCharacterOptions.ts), without one the
 *   instance's alone. Only names and feature names, never texts.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { authenticated } from '../middleware/compose';
import { prisma } from '../config/database';
import { heldFirst, ownSheets, sheetForReader } from '../services/heldEntries';
import { libraryReader } from '../services/libraryText';
import type { LibraryReader } from '../services/librarySources';
import { mappingRowsFor, pickOriginRows, shapeOriginLibrary } from '../services/featureMappings';
import { listClasses } from './campaignClasses';
import { characterOptions, heldOptions } from './campaignCharacterOptions';
import { NOT_A_MEMBER_MESSAGE } from '../middleware/rbac';
import { MappingsQuerySchema, OriginsQuerySchema } from '../validators/featureMappings';
import logger from '../utils/logger';

const router = Router();

/** The reader in the campaign named, as campaignMember answers it: null for a non-member (an administrator is no exception). */
async function readerIn(req: AuthenticatedRequest, campaignId: string | undefined): Promise<LibraryReader | null> {
  if (!campaignId) return libraryReader(req);
  const member = await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId: req.session.userId!, campaignId } }, select: { role: true } });
  return member && { ...libraryReader(req), isGm: member.role === 'GM' };
}

router.get('/', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = MappingsQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid query' });
  const { campaignId } = parsed.data;
  try {
    const reader = await readerIn(req, campaignId);
    if (!reader) return res.status(403).json({ error: 'Forbidden', message: NOT_A_MEMBER_MESSAGE });
    return res.json({ mappings: await mappingRowsFor(campaignId ?? null, reader, () => ownSheets(campaignId ?? null, reader.userId)) });
  } catch (error) {
    logger.error('Error listing feature mappings:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list feature mappings.' });
  }
});

router.get('/origins', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = OriginsQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid query' });
  const { class: classes, subclass: subclasses, race, background, campaignId, characterId } = parsed.data;
  try {
    const reader = await readerIn(req, campaignId);
    if (!reader) return res.status(403).json({ error: 'Forbidden', message: NOT_A_MEMBER_MESSAGE });
    // The library's own rows for this reader, a source switched off left out, but not merged by name: a character may hold another book's than the one shown.
    const named = characterId ? await sheetForReader(characterId, reader) : null;
    // Only a 5E sheet has entries (services/heldEntries.ts).
    const sheet = named?.gameSystem === 'FIFTH_EDITION' ? named : null;
    const [held, { classes: cls, subclasses: sub }, options] = await Promise.all([sheet ? heldOptions(campaignId ?? null, reader, false, sheet.data) : null, listClasses(campaignId ?? null, reader, true, sheet?.data), characterOptions(campaignId ?? null, reader, false, true)]);
    const rows = pickOriginRows({ classes: cls, subclasses: sub, species: heldFirst(options.species, held?.species ?? []), backgrounds: heldFirst(options.backgrounds, held?.backgrounds ?? []), feats: heldFirst(options.feats, held?.feats ?? []) }, { classes, subclasses, race, background });
    return res.json({ library: shapeOriginLibrary(rows) });
  } catch (error) {
    logger.error('Error reading feature origins:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read feature origins.' });
  }
});

export default router;
