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
import { heldRule, namesOnSheet } from '../services/heldEntries';
import { classRowForReader, libraryReader, readsSpellText } from '../services/libraryText';
import logger from '../utils/logger';
import { nameKey, onePerName } from '../utils/onePerName';
import { campaignLibrary, dmOnlyRule, withEditions, type LibraryReader } from '../services/librarySources';

const router = Router({ mergeParams: true });

const SELECT = { id: true, name: true, source: true, gameSystem: true, campaignId: true, data: true, description: true, featureTexts: true, shorts: true, dmOnly: true } as const;

/** The species, backgrounds and feats of a campaign (the sources it lists only), or with campaignId null of the instance alone (routes/classes.ts), as this reader may read them, without the DM only rows they may not see: one row per name (utils/onePerName.ts), or with `all` every row. */
export async function characterOptions(campaignId: string | null, reader: LibraryReader, readsText: boolean, all = false) {
  const library = campaignId ? await campaignLibrary(campaignId, reader) : null;
  const rule = library?.dmOnly ?? await dmOnlyRule(null, reader);
  const where = library ? { AND: [{ OR: [{ campaignId: null }, { campaignId }] }, library.hidden] } : { AND: [{ campaignId: null }, rule.where] };
  const query = { where, select: SELECT, orderBy: [{ name: 'asc' as const }, { source: 'asc' as const }, { id: 'asc' as const }] };
  // Species and feats carry the symbol an administrator picked; backgrounds have no such column.
  const withIcon = { ...query, select: { ...SELECT, icon: true } as const };
  const [species, backgrounds, feats] = await Promise.all([
    prisma.speciesTemplate.findMany(withIcon),
    prisma.backgroundTemplate.findMany(query),
    prisma.featTemplate.findMany(withIcon),
  ]);
  // Masked before they are merged: a subspecies carries the texts of the row it came from.
  const forReader = async <T extends { id: string; name: string; source: string; campaignId: string | null; dmOnly: boolean | null; description: string; featureTexts: unknown; shorts: unknown }>(kind: 'species' | 'backgrounds' | 'feats', rows: T[]) => {
    const read = (await withEditions(kind, rows.map(rule.told), library)).map((r) => classRowForReader(r, readsText));
    return all ? read : onePerName(read);
  };
  const [s, b, f] = await Promise.all([forReader('species', species), forReader('backgrounds', backgrounds), forReader('feats', feats)]);
  return { species: s, backgrounds: b, feats: f };
}

/**
 * The species and backgrounds a sheet's defaults are read from (frontend utils/sheetDefaults.ts): every book's row, numbers
 * only, without the texts. Of a name the campaign lists also the row of a switched-off book, `unlisted`: a character made
 * with it is not offered another book's numbers as its own. Without the DM only rows the reader may not see. The same rows readClass gives as `sameNamed`.
 */
export async function optionNumbers(campaignId: string | null, reader: LibraryReader) {
  const library = campaignId ? await campaignLibrary(campaignId, reader) : null;
  const rule = library?.dmOnly ?? await dmOnlyRule(null, reader);
  const query = { where: { AND: [{ OR: [{ campaignId: null }, ...(campaignId ? [{ campaignId }] : [])] }, rule.where] }, select: { id: true, name: true, source: true, campaignId: true, data: true } as const };
  const [species, backgrounds] = await Promise.all([prisma.speciesTemplate.findMany(query), prisma.backgroundTemplate.findMany(query)]);
  const off = new Set(library?.off);
  const isOff = (r: { campaignId: string | null; source: string }) => !r.campaignId && off.has(r.source);
  const rows = <T extends { name: string; source: string; campaignId: string | null }>(all: T[]) => {
    const listed = new Set(all.filter((r) => !isOff(r)).map(nameKey));
    return all.filter((r) => listed.has(nameKey(r))).map((r) => ({ ...r, ...(isOff(r) && { unlisted: true as const }), ...(library && !library.prefers(r) && { otherEdition: true as const }) }));
  };
  return { species: rows(species), backgrounds: rows(backgrounds), feats: [] };
}

/** The DM only species, backgrounds and feats a sheet has (services/heldEntries.ts), as this reader of the sheet may read them. */
export async function heldOptions(campaignId: string | null, reader: LibraryReader, readsText: boolean, sheet: unknown) {
  const names = namesOnSheet(sheet);
  const rule = await dmOnlyRule(campaignId, reader);
  const where = { campaignId: null, OR: [{ dmOnly: true }, { dmOnly: null }] };
  const withIcon = { where, select: { ...SELECT, icon: true } as const };
  const [species, backgrounds, feats] = await Promise.all([
    names.species.size ? prisma.speciesTemplate.findMany(withIcon) : [],
    names.backgrounds.size ? prisma.backgroundTemplate.findMany({ where, select: SELECT }) : [],
    names.feats.size ? prisma.featTemplate.findMany(withIcon) : [],
  ]);
  const kept = { species: species.filter(rule.kept), backgrounds: backgrounds.filter(rule.kept), feats: feats.filter(rule.kept) };
  if (kept.species.length + kept.backgrounds.length + kept.feats.length === 0) return { species: [], backgrounds: [], feats: [] };
  const holds = await heldRule(campaignId, rule);
  return {
    species: kept.species.filter((r) => holds(sheet, 'species', r)).map((r) => classRowForReader(rule.told(r), readsText)),
    backgrounds: kept.backgrounds.filter((r) => holds(sheet, 'backgrounds', r)).map((r) => classRowForReader(rule.told(r), readsText)),
    feats: kept.feats.filter((r) => holds(sheet, 'feats', r)).map((r) => classRowForReader(rule.told(r), readsText)),
  };
}

router.get('/', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (req.query.numbers === '1') return res.json(await optionNumbers(req.params.campaignId, libraryReader(req)));
    return res.json(await characterOptions(req.params.campaignId, libraryReader(req), await readsSpellText(req), req.query.all === '1'));
  } catch (error) {
    logger.error('Error listing character options:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list character options.' });
  }
});

export default router;
