// Added for Mistwarden on 2027-01-01.
/**
 * The campaign's in-game date: a day counted from 1 January of year 1 and the minute of that day, in a year of 365 days
 * with no leap days. The month, season and moon phase are read from the day. Pure.
 *
 * The same file, byte for byte, in backend/src/utils and frontend/src/utils.
 */

export interface GameDate { day: number; minute: number }

export const MINUTES_PER_DAY = 1440;
export const YEAR_DAYS = 365;
export const YEAR_MAX = 99999;
export const DAY_MAX = YEAR_MAX * YEAR_DAYS - 1;
/** Days from one new moon to the next; day 0 is a new moon. */
export const MOON_DAYS = 29.5;

export const MONTHS = [
  ['January', 31], ['February', 28], ['March', 31], ['April', 30], ['May', 31], ['June', 30],
  ['July', 31], ['August', 31], ['September', 30], ['October', 31], ['November', 30], ['December', 31],
] as const;

export const MOON_PHASES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'] as const;
export type Season = 'Spring' | 'Summer' | 'Autumn' | 'Winter';

const within = (value: unknown, most: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= most;

/** A stored date, or null where the campaign keeps none. */
export function gameDateOf(stored: unknown): GameDate | null {
  const { day, minute } = (stored && typeof stored === 'object' ? stored : {}) as Partial<GameDate>;
  return within(day, DAY_MAX) && within(minute, MINUTES_PER_DAY - 1) ? { day, minute } : null;
}

export function advanceDate(date: GameDate, minutes: number): GameDate {
  const total = date.minute + Math.max(0, Math.floor(minutes));
  return { day: Math.min(DAY_MAX, date.day + Math.floor(total / MINUTES_PER_DAY)), minute: total % MINUTES_PER_DAY };
}

/** The year, month (1 to 12) and day of the month of a day count. */
export function datePartsOf(day: number): { year: number; month: number; date: number } {
  let left = day % YEAR_DAYS;
  let month = 0;
  while (left >= MONTHS[month]![1]) left -= MONTHS[month++]![1];
  return { year: Math.floor(day / YEAR_DAYS) + 1, month: month + 1, date: left + 1 };
}

/** The day count of a date; a day past its month's end is its last. */
export function dayOf(year: number, month: number, date: number): number {
  const y = Math.min(YEAR_MAX, Math.max(1, Math.floor(year) || 1));
  const m = Math.min(12, Math.max(1, Math.floor(month) || 1));
  const before = MONTHS.slice(0, m - 1).reduce((sum: number, [, days]) => sum + days, 0);
  return (y - 1) * YEAR_DAYS + before + Math.min(MONTHS[m - 1]![1], Math.max(1, Math.floor(date) || 1)) - 1;
}

export function seasonOf(day: number): Season {
  const { month } = datePartsOf(day);
  return month >= 3 && month <= 5 ? 'Spring' : month >= 6 && month <= 8 ? 'Summer' : month >= 9 && month <= 11 ? 'Autumn' : 'Winter';
}

export const moonPhaseOf = (day: number): (typeof MOON_PHASES)[number] => MOON_PHASES[Math.round(((day % MOON_DAYS) / MOON_DAYS) * 8) % 8]!;

const two = (n: number) => String(n).padStart(2, '0');
export const clockOf = (minute: number): string => `${two(Math.floor(minute / 60))}:${two(minute % 60)}`;

/** "14 March 1203, 09:00". */
export function dateWords({ day, minute }: GameDate): string {
  const { year, month, date } = datePartsOf(day);
  return `${date} ${MONTHS[month - 1]![0]} ${year}, ${clockOf(minute)}`;
}
