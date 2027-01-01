// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1, Casting Time, Longer Casting Times: how many turns' actions a casting time of a minute or more takes in a fight,
 * and which spell is the one that is held meanwhile.
 *
 * The same file, byte for byte, in backend/src/utils/rules and frontend/src/utils/rules (castingTime.test.ts).
 */

/** A round is 6 seconds. */
const ROUNDS = { minute: 10, hour: 600 } as const;
/** SRD 5.1, Rituals: "10 minutes longer". */
const RITUAL_ROUNDS = 100;

/**
 * The turns in a row whose action a casting time takes ("1 minute": 10, "1 hour": 600); a ritual's 10 minutes come on top,
 * of a spell cast with an action too. Null for a casting time of the turn itself, and for one that names no time.
 */
export function castingRounds(castingTime: string | null | undefined, ritual = false): number | null {
  const found = /^\s*(\d+|an?|one)\s+(minute|hour)s?\b/i.exec(castingTime ?? '');
  const count = found ? (/^\d+$/.test(found[1]) ? Number(found[1]) : 1) * ROUNDS[found[2].toLowerCase() as keyof typeof ROUNDS] : 0;
  const rounds = count + (ritual ? RITUAL_ROUNDS : 0);
  return rounds > 0 ? rounds : null;
}

/** Whether a casting time is 1 action, with nothing else asked of it: what Quickened Spell and a feature's bonus action cast take. */
export const isOneAction = (castingTime: string | null | undefined): boolean => /^1\s*action$/i.test((castingTime ?? '').trim());

/** Whether two mentions mean the same spell: by the library's id where both have one, else by the name (a linked row may be renamed on the sheet). */
export const sameSpell = (a: { id?: string | null; name: string }, b: { id?: string | null; name: string }): boolean =>
  (!!a.id && !!b.id ? a.id === b.id : a.name.trim().toLowerCase() === b.name.trim().toLowerCase());
