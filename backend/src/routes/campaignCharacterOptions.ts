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
import { preferBookRows } from '../utils/preferBookRows';
import { campaignLibrary, dmOnlyRule, type LibraryReader } from '../services/librarySources';

const router = Router({ mergeParams: true });

const SELECT = { id: true, name: true, source: true, gameSystem: true, campaignId: true, data: true, description: true, featureTexts: true, shorts: true, dmOnly: true } as const;

/** The species, backgrounds and feats of a campaign (the sources it lists only), or with campaignId null of the instance alone (routes/classes.ts), as this reader may read them; without the DM only rows they may not see; with `all`, a book's row of an SRD row's name keeps both. */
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
  const forReader = <T extends { id: string; name: string; source: string; campaignId: string | null; dmOnly: boolean | null; description: string; featureTexts: unknown; shorts: unknown }>(rows: T[]) => (all ? rows : preferBookRows(rows, library?.prefers)).map((r) => classRowForReader(rule.told(r), readsText));
  return { species: forReader(species), backgrounds: forReader(backgrounds), feats: forReader(feats) };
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
    return res.json(await characterOptions(req.params.campaignId, libraryReader(req), await readsSpellText(req), req.query.all === '1'));
  } catch (error) {
    logger.error('Error listing character options:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list character options.' });
  }
});

export default router;
