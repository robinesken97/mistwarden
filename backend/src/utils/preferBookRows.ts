// Added for Mistwarden on 2026-12-06.
/**
 * Where a book's version of a library row (any source but "srd") has the
 * same name as an SRD row, lists and pickers show the book's only; the SRD
 * row stays stored and reachable by id. Names match case and punctuation aside (utils/onePerName.ts); a subclass
 * matches on its class name too, so it attaches to the class shown.
 *
 * In a campaign (Mistwarden, 2026-12-11), `prefers` says which rows are of
 * its edition (services/librarySources.ts campaignLibrary): where one of a
 * name is, the others of that name are left out too.
 */

import { nameKey } from './onePerName';

export function preferBookRows<T extends { name: string; source: string; className?: string }>(rows: T[], prefers?: (row: T) => boolean): T[] {
  const book = new Set(rows.filter((r) => r.source !== 'srd').map(nameKey));
  const kept = rows.filter((r) => r.source !== 'srd' || !book.has(nameKey(r)));
  if (!prefers) return kept;
  const preferred = new Set(kept.filter(prefers).map(nameKey));
  return kept.filter((r) => prefers(r) || !preferred.has(nameKey(r)));
}
