// A book's short name as the lists show it: the usual abbreviation in its own mixed case (XGtE, never XGTE).

/** The usual abbreviations, in their proper case; a stored key is matched to them without regard to case. */
const ABBREVIATIONS = [
  'PHB', 'DMG', 'MM', 'XGtE', 'TCoE', 'MToF', 'VGtM', 'SCAG', 'ERLW', 'GGR', 'EEPC', 'VRGtR', 'MPMM', 'FToD', 'SCoC', 'BGG', 'EGtW', 'AI', 'WGtE', 'TTP',
];
/** Keys the instance stores in another spelling than the usual abbreviation (Robin 14.12., live Source menu). */
const ALIASES: Record<string, string> = { scx: 'SCoC' };
const BY_KEY = new Map([...ABBREVIATIONS.map((a) => [a.toLowerCase(), a] as const), ...Object.entries(ALIASES)]);

/**
 * The abbreviation for a stored book key ("xgte" is XGtE). An unknown key in lower case is shown in capitals ("ttp" is TTP, never
 * a raw "ttp", Robin 14.12.); one an administrator wrote in mixed case ("MyBook") stays as written.
 */
export function sourceAbbreviation(key: string): string {
  const known = BY_KEY.get(key.trim().toLowerCase());
  if (known) return known;
  return key === key.toLowerCase() ? key.toUpperCase() : key;
}
