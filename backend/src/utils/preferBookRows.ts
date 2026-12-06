// Added for Mistwarden on 2026-12-06.
/**
 * Where a book's version of a library row (any source but "srd") has the
 * same name as an SRD row, lists and pickers show the book's only; the SRD
 * row stays stored and reachable by id. Names match case aside; a subclass
 * matches on its class name too, so it attaches to the class shown.
 */

export function preferBookRows<T extends { name: string; source: string; className?: string }>(rows: T[]): T[] {
  const key = (r: T) => `${(r.className ?? '').toLowerCase()}\n${r.name.toLowerCase()}`;
  const book = new Set(rows.filter((r) => r.source !== 'srd').map(key));
  return rows.filter((r) => r.source !== 'srd' || !book.has(key(r)));
}
