// Added for Mistwarden on 2026-12-11.
/**
 * Where a species, class, background or feat of one name is stored both as an
 * SRD row and as a non-SRD one (a book's, the instance's, the campaign's),
 * the Options list shows the non-SRD row only, as long as the Source filter
 * is "All". Names match case aside. With a source chosen, the list is left
 * as it is, so the SRD filter still shows the SRD row.
 */

export function preferNonSrd<T extends { name: string; source: string }>(rows: T[], sourceFilter: string): T[] {
  if (sourceFilter !== '') return rows;
  const other = new Set(rows.filter((r) => r.source !== 'srd').map((r) => r.name.toLowerCase()));
  return rows.filter((r) => r.source !== 'srd' || !other.has(r.name.toLowerCase()));
}
