// Added for Mistwarden on 2026-12-18.
// ============================================
// A save sent without the version it was made from
//
// PUT /api/characters/:id and PUT /api/character-templates/:id take the
// `updatedAt` the caller loaded and refuse a save made from an older version
// (409). A request without one is still saved over whatever is stored, so a
// tab open from before that check, or a script, keeps working. Every client
// in this repository sends it; a request without one is said in the log,
// once per route while the server runs, so it shows whether any remain
// before the field is made required.
// ============================================

import logger from './logger';

const said = new Set<string>();

/** Logs, the first time for `route` only, that a save came without `updatedAt`. True when it logged. */
export function noteUnversionedWrite(route: string, details: { userId: string; userAgent?: string }): boolean {
  if (said.has(route)) return false;
  said.add(route);
  logger.warn('A save came without updatedAt and was written over the stored version (logged once per route)', {
    route,
    userId: details.userId,
    userAgent: details.userAgent?.slice(0, 200),
  });
  return true;
}

/** For tests: forget which routes have been logged. */
export function resetUnversionedWritesForTests(): void {
  said.clear();
}
