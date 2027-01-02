/**
 * Who reads the text of a library row imported from Markdown: the campaign's
 * GM and an administrator. An imported book's text is the GM's to read, not
 * the table's, so anyone else gets the row with its description null. One
 * rule for the Spell and the Item Library; loosening it is this file. A
 * campaign's GM may let its members read imported texts
 * (playersReadImportedTexts): it covers spells and, since 2026-12-06, class
 * and subclass texts (Mistwarden), and species, background and feat texts;
 * never creatures or items.
 */

import type { AuthenticatedRequest } from '../middleware/rbac';
import { prisma } from '../config/database';
import { IMPORT_SOURCE_PREFIX } from './creatureImport';
import type { LibraryReader } from './librarySources';
import { getSystemSettings } from './systemSettings';

export const readsLibraryText = (req: AuthenticatedRequest): boolean =>
  req.campaignMembership?.role === 'GM' || req.session.platformRole === 'ADMIN';

/** Who asks, for the rule of DM only rows (services/librarySources.ts). */
export const libraryReader = (req: AuthenticatedRequest): LibraryReader => ({
  userId: req.session.userId!, isGm: req.campaignMembership?.role === 'GM', isAdmin: req.session.platformRole === 'ADMIN',
});

/** As readsLibraryText, and for a member of a campaign whose GM lets players read imported texts (spells, classes, subclasses): that campaign's flag alone, from the route's campaignId the member was checked against. */
export async function readsSpellText(req: AuthenticatedRequest): Promise<boolean> {
  if (readsLibraryText(req)) return true;
  if (!req.campaignMembership) return false;
  const campaign = await prisma.campaign.findUnique({ where: { id: req.params.campaignId }, select: { playersReadImportedTexts: true } });
  return campaign?.playersReadImportedTexts === true;
}

/**
 * Outside any campaign (the instance's library, routes/classes.ts and
 * routes/spells.ts): an administrator, or any signed-in user while the
 * instance lets users read imported texts (SystemSettings.usersReadImportedTexts,
 * off by default). Covers what the campaign flag covers; never items or
 * creatures. Added for Mistwarden on 2026-12-11.
 */
export async function readsInstanceText(req: AuthenticatedRequest): Promise<boolean> {
  if (req.session.platformRole === 'ADMIN') return true;
  return (await getSystemSettings()).usersReadImportedTexts;
}

/** The row as this reader may read it. */
export function libraryRowForReader<T extends { source: string; description: string }>(
  row: T,
  readsText: boolean,
): T | (Omit<T, 'description'> & { description: null }) {
  return !readsText && row.source.startsWith(IMPORT_SOURCE_PREFIX) ? { ...row, description: null } : row;
}

/** A class or subclass as this reader may read it: an imported one without its texts and its features' short lines, its numbers kept. Added for Mistwarden on 2026-12-06. */
export function classRowForReader<T extends { source: string; description: string; featureTexts: unknown; shorts: unknown }>(
  row: T,
  readsText: boolean,
): T | (Omit<T, 'description' | 'featureTexts' | 'shorts'> & { description: null; featureTexts: null; shorts: null }) {
  return !readsText && row.source.startsWith(IMPORT_SOURCE_PREFIX) ? { ...row, description: null, featureTexts: null, shorts: null } : row;
}
