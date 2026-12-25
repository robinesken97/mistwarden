// Added for Mistwarden on 2026-12-25.
/**
 * The three fields a day of travel keeps on a 5E sheet (services/travelDay.ts): the days without food, how many of the
 * exhaustion levels come from hunger or thirst, and the id of the last day applied. They are the owner's and the DM's to
 * read, on a sheet every member reads too.
 */

import type { Prisma } from '@prisma/client';
import { exhaustionLevel } from './rules/fifthEdition';

const TRAVEL_FIELDS = ['daysWithoutFood', 'needsExhaustion', 'lastTravelDay'] as const;

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The sheet with no more levels from hunger or thirst than it has: a level lowered by hand takes them down with it, so an old number does not come back. */
export function withinExhaustion<T>(sheet: T): T {
  if (!isPlainObject(sheet) || typeof sheet.needsExhaustion !== 'number') return sheet;
  const level = exhaustionLevel(sheet.exhaustionLevel);
  return sheet.needsExhaustion > level ? { ...sheet, needsExhaustion: level } : sheet;
}

/** What a save stores: each field it does not name stays as stored, and one it names is taken as sent; then withinExhaustion. */
export function sheetKeepingTravelFields(incoming: unknown, stored: unknown): unknown {
  if (!isPlainObject(incoming) || !isPlainObject(stored)) return withinExhaustion(incoming);
  const kept = TRAVEL_FIELDS.filter((field) => incoming[field] === undefined && stored[field] !== undefined);
  return withinExhaustion(kept.length ? { ...incoming, ...Object.fromEntries(kept.map((field) => [field, stored[field]])) } : incoming);
}

/** The character without these fields, for a reader who is neither its owner nor the DM. */
export function sheetHidingTravel<C extends { data: Prisma.JsonValue }>(character: C, readerId: string): C {
  const { data } = character;
  if ((character as { userId?: unknown }).userId === readerId || !isPlainObject(data) || !TRAVEL_FIELDS.some((field) => field in data)) return character;
  const { daysWithoutFood: _food, needsExhaustion: _needs, lastTravelDay: _day, ...rest } = data as Prisma.JsonObject;
  return { ...character, data: rest as Prisma.JsonObject };
}
