// Added for Mistwarden on 2026-12-11.
/**
 * The sheet's own log lines ("Mira casts Fireball (4th level) · 9d6 = 31")
 * and how a log draws them in parts: who in the accent, what (the spell, the
 * item, the roll) in ink and bold, the filler muted (ui-design-rules.md,
 * "Log and feed lines"). The text stays one plain sentence, so the table's
 * chat shows it as it is; a log that knows the pattern sets it apart.
 */

/** The verbs a sheet line starts with after the name. */
const VERBS = ['casts', 'uses', 'drinks', 'ends concentration on', 'rolls', 'replaces the d20 with', 'regains', 'is now', 'is revived with'] as const;

export type LogPart = { kind: 'who' | 'filler' | 'what'; text: string };

/** "9d6 = 31", or "9d6" when the total is not known (a secret roll, no roll path). */
export const rollText = (expression: string, total: number | null): string => (total === null ? expression : `${expression} = ${total}`);

/** `<verb> <what>` with the filler `(...)` and the roll after it: "uses Wand of Fire (5 of 7 charges left) · 1d4+1 = 3". */
export function lineText(verb: (typeof VERBS)[number], what: string, filler?: string | null, roll?: string | null): string {
  return `${verb} ${what}${filler ? ` (${filler})` : ''}${roll ? ` · ${roll}` : ''}`;
}

const LINE = new RegExp(`^(${VERBS.join('|')})\\s+(.+?)(\\s+\\([^()]*\\))?(?:\\s+·\\s+(.+))?$`);
/** What a roll's text starts with ("1d4 = 2", "heals 3d8+12 = 25"): a " · " before it ends the thing's name; one before anything else is part of the name. */
const HEAD = new RegExp(`^(${VERBS.join('|')})\\s+(.+?)(\\s+\\([^()]*\\))?$`);
const ROLL_START = /^(?:heals\s+)?\d*d\d/;

/** The mark a stored line has before a roll and between two rolls; the log draws a hairline for it. */
export const ROLL_MARK = ' · ';

/**
 * A line in parts, or null for one that is not a sheet line (older or
 * foreign text), which the log shows plain. `who` is the name the line
 * starts with.
 */
export function logParts(text: string, who?: string): LogPart[] | null {
  if (!who || !text.startsWith(who)) return null;
  const body = text.slice(who.length).trim();
  // The first " · " that starts a roll; a name holding one ("Orb · Lesser") stays whole. Without one, the old rule: the first " · " starts the roll.
  let cut = -1;
  for (let i = body.indexOf(' · '); i >= 0; i = body.indexOf(' · ', i + 1)) {
    if (ROLL_START.test(body.slice(i + 3).trimStart())) { cut = i; break; }
  }
  const m = cut < 0 ? body.match(LINE) : body.slice(0, cut).match(HEAD);
  if (!m) return null;
  const [, verb, what, filler] = m;
  const roll = cut < 0 ? m[4] : body.slice(cut + 3).trim();
  return [
    { kind: 'who', text: who },
    { kind: 'filler', text: ` ${verb} ` },
    { kind: 'what', text: what },
    ...(filler ? [{ kind: 'filler' as const, text: filler }] : []),
    ...(roll ? [{ kind: 'filler' as const, text: ROLL_MARK }, { kind: 'what' as const, text: roll }] : []),
  ];
}
