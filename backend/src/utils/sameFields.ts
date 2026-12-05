/**
 * Whether a stored row already holds what an import would write, so the
 * import leaves it alone and its updatedAt does not move: a sheet compares
 * updatedAt to tell whether the library changed since it copied a row.
 * Only the fields given are compared; one left undefined is one the write
 * would not touch. JSON is compared by value, key order aside, and the
 * database's null for a JSON column is null.
 */

import { Prisma } from '@prisma/client';

const canonical = (value: unknown): unknown => {
  if (value === Prisma.DbNull || value === Prisma.JsonNull || value === undefined) return null;
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical((value as Record<string, unknown>)[k])]));
  }
  return value;
};

export function sameFields(stored: Record<string, unknown>, fields: Record<string, unknown>): boolean {
  return Object.entries(fields).every(([key, value]) =>
    value === undefined || JSON.stringify(canonical(stored[key])) === JSON.stringify(canonical(value)));
}
