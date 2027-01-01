// Added for Mistwarden on 2026-12-06.
/**
 * A campaign's character options, read-only, for the character builder: the
 * SRD's species, backgrounds and feats, the instance's own and the
 * campaign's own, never another campaign's. The lists are short, so each row
 * comes with its texts; an imported row's texts only for the GM and an
 * administrator, unless the GM lets the players read imported texts
 * (services/libraryText.ts), as for classes. Mounted at
 * /api/campaigns/:campaignId/character-options; the instance's alone, for
 * the builder without a campaign, in routes/instanceCharacterOptions.ts.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignMember } from '../middleware/compose';
import { prisma } from '../config/database';
import { classRowForReader, readsSpellText } from '../services/libraryText';
import logger from '../utils/logger';
import { nameKey, onePerName } from '../utils/onePerName';
import { campaignLibrary, withEditions } from '../services/librarySources';

const router = Router({ mergeParams: true });

const SELECT = { id: true, name: true, source: true, gameSystem: true, campaignId: true, data: true, description: true, featureTexts: true, shorts: true } as const;

/** The species, backgrounds and feats of a campaign (the sources it lists only), or with campaignId null of the instance alone (routes/classes.ts), as this reader may read them: one row per name (utils/onePerName.ts), or with `all` every row. */
export async function characterOptions(campaignId: string | null, readsText: boolean, all = false) {
  const library = campaignId ? await campaignLibrary(campaignId) : null;
  const where = library ? { AND: [{ OR: [{ campaignId: null }, { campaignId }] }, library.hidden] } : { campaignId: null };
  const query = { where, select: SELECT, orderBy: [{ name: 'asc' as const }, { source: 'asc' as const }, { id: 'asc' as const }] };
  // Species and feats carry the symbol an administrator picked; backgrounds have no such column.
  const withIcon = { ...query, select: { ...SELECT, icon: true } as const };
  const [species, backgrounds, feats] = await Promise.all([
    prisma.speciesTemplate.findMany(withIcon),
    prisma.backgroundTemplate.findMany(query),
    prisma.featTemplate.findMany(withIcon),
  ]);
  // Masked before they are merged: a subspecies carries the texts of the row it came from.
  const forReader = async <T extends { id: string; name: string; source: string; campaignId: string | null; description: string; featureTexts: unknown; shorts: unknown }>(kind: 'species' | 'backgrounds' | 'feats', rows: T[]) => {
    const read = (await withEditions(kind, rows, library)).map((r) => classRowForReader(r, readsText));
    return all ? read : onePerName(read);
  };
  const [s, b, f] = await Promise.all([forReader('species', species), forReader('backgrounds', backgrounds), forReader('feats', feats)]);
  return { species: s, backgrounds: b, feats: f };
}

/**
 * The species and backgrounds a sheet's defaults are read from (frontend utils/sheetDefaults.ts): every book's row, numbers
 * only, without the texts. Of a name the campaign lists also the row of a switched-off book, `unlisted`: a character made
 * with it is not offered another book's numbers as its own. The same rows readClass gives as `sameNamed`.
 */
export async function optionNumbers(campaignId: string | null) {
  const library = campaignId ? await campaignLibrary(campaignId) : null;
  const query = { where: campaignId ? { OR: [{ campaignId: null }, { campaignId }] } : { campaignId: null }, select: { id: true, name: true, source: true, campaignId: true, data: true } as const };
  const [species, backgrounds] = await Promise.all([prisma.speciesTemplate.findMany(query), prisma.backgroundTemplate.findMany(query)]);
  const off = new Set(library?.off);
  const isOff = (r: { campaignId: string | null; source: string }) => !r.campaignId && off.has(r.source);
  const rows = <T extends { name: string; source: string; campaignId: string | null }>(all: T[]) => {
    const listed = new Set(all.filter((r) => !isOff(r)).map(nameKey));
    return all.filter((r) => listed.has(nameKey(r))).map((r) => ({ ...r, ...(isOff(r) && { unlisted: true as const }), ...(library && !library.prefers(r) && { otherEdition: true as const }) }));
  };
  return { species: rows(species), backgrounds: rows(backgrounds), feats: [] };
}

router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (req.query.numbers === '1') return res.json(await optionNumbers(req.params.campaignId));
    return res.json(await characterOptions(req.params.campaignId, await readsSpellText(req), req.query.all === '1'));
  } catch (error) {
    logger.error('Error listing character options:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list character options.' });
  }
});

export default router;
