// Added for Mistwarden on 2026-12-11.
/**
 * The sheet's own log lines ("Mira casts Fireball (4th level) · 9d6 = 31")
 * and how a log draws them in parts: who in the accent, what (the spell, the
 * item, the roll) in ink and bold, the filler muted (ui-design-rules.md,
 * "Log and feed lines"). The text stays one plain sentence, so the table's
 * chat shows it as it is; a log that knows the pattern sets it apart.
 */

/** The verbs a sheet line starts with after the name. */
const VERBS = ['casts', 'uses', 'drinks', 'ends concentration on', 'rolls', 'replaces the d20 with', 'regains'] as const;

export type LogPart = { kind: 'who' | 'filler' | 'what'; text: string };

/** "9d6 = 31", or "9d6" when the total is not known (a secret roll, no roll path). */
export const rollText = (expression: string, total: number | null): string => (total === null ? expression : `${expression} = ${total}`);

/** `<verb> <what>` with the filler `(...)` and the roll after it: "uses Wand of Fire (5 of 7 charges left) · 1d4+1 = 3". */
export function lineText(verb: (typeof VERBS)[number], what: string, filler?: string | null, roll?: string | null): string {
  return `${verb} ${what}${filler ? ` (${filler})` : ''}${roll ? ` · ${roll}` : ''}`;
}

const LINE = new RegExp(`^(${VERBS.join('|')})\\s+(.+?)(\\s+\\([^()]*\\))?(?:\\s+·\\s+(.+))?$`);

/**
 * A line in parts, or null for one that is not a sheet line (older or
 * foreign text), which the log shows plain. `who` is the name the line
 * starts with.
 */
export function logParts(text: string, who?: string): LogPart[] | null {
  if (!who || !text.startsWith(who)) return null;
  const m = text.slice(who.length).trim().match(LINE);
  if (!m) return null;
  const [, verb, what, filler, roll] = m;
  return [
    { kind: 'who', text: who },
    { kind: 'filler', text: ` ${verb} ` },
    { kind: 'what', text: what },
    ...(filler ? [{ kind: 'filler' as const, text: filler }] : []),
    ...(roll ? [{ kind: 'filler' as const, text: ' · ' }, { kind: 'what' as const, text: roll }] : []),
  ];
}
