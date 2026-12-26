// Added for Mistwarden on 2026-12-25.
// A stat block's lists are free text ("fire, cold; bludgeoning from nonmagical attacks"): read into entries for the
// check-mark menu, written back only when a check changes.

/** A part with one of these is one phrase, whatever commas it holds. */
const PHRASE = /\b(and|from|that|except)\b/i;

/** `list`: every comma outside brackets parts two entries, as in a line of senses ("darkvision 60 ft. (fog and dark), passive Perception 12"). */
export function readChecks(text = '', list = false): string[] {
  return text.split(';').flatMap((part) => (list ? part.split(/,(?![^(]*\))/) : PHRASE.test(part) ? [part] : part.split(','))).map((entry) => entry.trim()).filter(Boolean);
}

export function writeChecks(entries: string[]): string | undefined {
  return entries.join(entries.some((entry) => PHRASE.test(entry) || entry.includes(',')) ? '; ' : ', ') || undefined;
}

/** A sense carries its distance behind its word ("darkvision 60 ft."); every other entry is the word alone. */
export function holds(entry: string, word: string, distance = false): boolean {
  const said = entry.toLowerCase();
  const wanted = word.toLowerCase();
  return said === wanted || (distance && said.startsWith(`${wanted} `));
}

/** The entry's first number, the sense's distance in feet. */
export const distanceOf = (entry: string) => /\d+/.exec(entry)?.[0] ?? '';

/** The sense with another distance, or with none; what stands behind the distance stays. */
export function withDistance(entry: string, feet: string): string {
  if (!feet) return entry.replace(/\s*(\(\s*\d+\s*(ft\.?|feet)?\s*\)|\d+\s*(ft\.|ft\b|feet\b)?)/i, '');
  return /\d/.test(entry) ? entry.replace(/\d+/, feet) : entry.replace(/^\S+/, (word) => `${word} ${feet} ft.`);
}
