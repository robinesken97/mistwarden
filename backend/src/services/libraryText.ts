/**
 * Who reads the text of a library row imported from Markdown: the campaign's
 * GM and an administrator. An imported book's text is the GM's to read, not
 * the table's, so anyone else gets the row with its description null. One
 * rule for the Spell and the Item Library; loosening it is this file.
 */

import type { AuthenticatedRequest } from '../middleware/rbac';
import { IMPORT_SOURCE_PREFIX } from './creatureImport';

export const readsLibraryText = (req: AuthenticatedRequest): boolean =>
  req.campaignMembership?.role === 'GM' || req.session.platformRole === 'ADMIN';

/** The row as this reader may read it. */
export function libraryRowForReader<T extends { source: string; description: string }>(
  row: T,
  readsText: boolean,
): T | (Omit<T, 'description'> & { description: null }) {
  return !readsText && row.source.startsWith(IMPORT_SOURCE_PREFIX) ? { ...row, description: null } : row;
}
