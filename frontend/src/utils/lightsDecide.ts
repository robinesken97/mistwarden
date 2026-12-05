// ============================================
// Whether a map's Global light is in force, given the time of day.
//
// DUPLICATED FILE — these two copies must stay byte-for-byte identical:
//   backend/src/utils/lightsDecide.ts
//   frontend/src/utils/lightsDecide.ts
// backend/src/utils/__tests__/visionParity.test.ts fails while they differ.
// The server sends a player the tokens they see by it; the client draws
// their sight by it, and shows the GM why Global light is off.
//
// A time-of-day period may say "lights decide": while it is the period in
// force, Global light is off on every map, so only lights and darkvision
// decide what players see. The map's own setting is left as stored. Only a
// flag stored as true counts: a period without one, whatever its name, leaves
// Global light as the map has it.
// ============================================

/** The campaign's time of day as stored: its vibe settings and the period in force. */
export interface TimeOfDay {
  vibeSettings?: unknown;
  currentVibe?: string | null;
}

/**
 * The name of the period in force when it says lights decide, else null.
 * The period is the one named `currentVibe`, matched exactly, as its tint
 * and its map picture are.
 */
export function lightsDecidingPeriod(timeOfDay: TimeOfDay | null | undefined): string | null {
  const name = timeOfDay?.currentVibe;
  if (!name) return null;
  const settings = timeOfDay.vibeSettings;
  const periods = settings && typeof settings === 'object' ? (settings as { periods?: unknown }).periods : undefined;
  if (!Array.isArray(periods)) return null;
  const period: unknown = periods.find((p) => !!p && typeof p === 'object' && (p as { name?: unknown }).name === name);
  return period && (period as { lightsDecide?: unknown }).lightsDecide === true ? name : null;
}

/** A map's Global light as it applies now: its own setting, off while a period has lights decide. */
export function effectiveGlobalIllumination(globalIllumination: boolean, timeOfDay: TimeOfDay | null | undefined): boolean {
  return globalIllumination && lightsDecidingPeriod(timeOfDay) === null;
}
