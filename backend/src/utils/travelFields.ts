// Added for Mistwarden on 2026-12-25.
/**
 * What the passing days keep on a 5E sheet: of a day of travel (services/travelDay.ts) the days without food, how many of the
 * exhaustion levels come from hunger or thirst, how many from a chase (services/chase.ts), and the id of the last day applied; when the last long rest ended
 * (services/longRest.ts); of the days between adventures (services/downtime.ts) the training, crafting and other work under way. They are the owner's and the DM's to
 * read, on a sheet every member reads too.
 */

import type { Prisma } from '@prisma/client';
import { exhaustionLevel } from './rules/fifthEdition';
import { playsSheet } from './standIns';

const TRAVEL_FIELDS = ['daysWithoutFood', 'needsExhaustion', 'chaseExhaustion', 'lastTravelDay', 'longRest', 'downtime'] as const;

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The sheet with no more levels from hunger or thirst than it has: a level lowered by hand takes them down with it, so an old number does not come back. */
export function withinExhaustion<T>(sheet: T): T {
  if (!isPlainObject(sheet)) return sheet;
  const level = exhaustionLevel(sheet.exhaustionLevel);
  const over = (['needsExhaustion', 'chaseExhaustion'] as const).filter((field) => typeof sheet[field] === 'number' && sheet[field] > level);
  return over.length > 0 ? { ...sheet, ...Object.fromEntries(over.map((field) => [field, level])) } : sheet;
}

/** The sheet after a rest: the levels a chase brought are gone with it, by the campaign's `chaseExhaustionRest`. Read off the stored sheet, as the one sent may not know of them. */
export function restedFromChase<T>(sent: T, stored: unknown, rest: 'short' | 'long' | undefined, from: 'short' | 'long'): T {
  const levels = isPlainObject(stored) ? exhaustionLevel(stored.chaseExhaustion) : 0;
  if (!rest || levels === 0 || (rest === 'short' && from === 'long') || !isPlainObject(sent)) return sent;
  const level = exhaustionLevel(sent.exhaustionLevel);
  // No rest takes off what came from hunger or thirst.
  const kept = Math.min(level, exhaustionLevel(sent.needsExhaustion ?? (stored as Record<string, unknown>).needsExhaustion));
  return { ...sent, exhaustionLevel: Math.max(kept, level - levels), chaseExhaustion: 0 };
}

/** What a save stores: each field it does not name stays as stored, and one it names is taken as sent; then withinExhaustion. */
export function sheetKeepingTravelFields(incoming: unknown, stored: unknown): unknown {
  if (!isPlainObject(incoming) || !isPlainObject(stored)) return withinExhaustion(incoming);
  const kept = TRAVEL_FIELDS.filter((field) => incoming[field] === undefined && stored[field] !== undefined);
  return withinExhaustion(kept.length ? { ...incoming, ...Object.fromEntries(kept.map((field) => [field, stored[field]])) } : incoming);
}

/** A save that is not the DM's keeps the stored days between adventures, whatever it sent: only their routes write them (services/downtime.ts). */
export function sheetKeepingDowntime(incoming: unknown, stored: unknown): unknown {
  if (!isPlainObject(incoming)) return incoming;
  const { downtime: _sent, ...sheet } = incoming;
  const kept = isPlainObject(stored) ? stored.downtime : undefined;
  return kept === undefined ? sheet : { ...sheet, downtime: kept };
}

/** The sheet without unfinished level training, which was the campaign's it leaves; null where it holds none. */
export function withoutLevelTraining(sheet: unknown): Record<string, unknown> | null {
  if (!isPlainObject(sheet) || !isPlainObject(sheet.downtime) || !Array.isArray(sheet.downtime.projects)) return null;
  const { projects, ...downtime } = sheet.downtime;
  const kept = projects.filter((p) => !isPlainObject(p) || p.kind !== 'level');
  return kept.length === projects.length ? null : { ...sheet, downtime: { ...downtime, ...(kept.length > 0 && { projects: kept }) } };
}

/** The character without these fields, for a reader who is neither its owner nor the DM. */
export function sheetHidingTravel<C extends { data: Prisma.JsonValue }>(given: C, readerId: string): C {
  if (playsSheet(readerId, given as unknown as { id: string; userId: string })) return given;
  // The level trained for says how far the training got: the row's, not the sheet's.
  const { trainedForLevel: _trained, ...rest } = given as C & { trainedForLevel?: unknown };
  const character = ('trainedForLevel' in given ? rest : given) as C;
  const { data } = character;
  if (!isPlainObject(data) || !TRAVEL_FIELDS.some((field) => field in data)) return character;
  return { ...character, data: Object.fromEntries(Object.entries(data).filter(([key]) => !(TRAVEL_FIELDS as readonly string[]).includes(key))) as Prisma.JsonObject };
}

/** What another reader is told in place of a held spell's name. */
export const HELD_SPELL = 'A held spell';

/**
 * The character with the name of a spell it holds left out (`concentration.holding`: readied, or its casting under way,
 * services/heldSpells.ts), for a reader who is neither its owner nor the DM: the table sees that it concentrates, not what
 * for, as the turn order tells nobody else what an action was readied for.
 */
export function sheetHidingHeldSpell<C extends { data: Prisma.JsonValue }>(character: C, readerId: string): C {
  const { data } = character;
  const held = isPlainObject(data) ? data.concentration : null;
  if (playsSheet(readerId, character as unknown as { id: string; userId: string }) || !isPlainObject(held) || held.holding === undefined) return character;
  return { ...character, data: { ...(data as Prisma.JsonObject), concentration: { spell: HELD_SPELL } } };
}
