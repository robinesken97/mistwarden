/**
 * U+0000, the null character, which PostgreSQL cannot store: a text column
 * refuses it, and so does a jsonb column, in a value or in a key, and the
 * write that carries one fails.
 *
 * One rule keeps it out. A request holding one anywhere is refused before a
 * route reads it (middleware/nulCharacter.ts, once the JSON body is parsed
 * and again once an upload's form is), and so is a live-table event
 * (websocket/events.ts). A campaign archive's data files are read without
 * it (services/campaignImporter.ts), as text too long for its field is cut
 * to fit, so one stray character costs nothing else.
 *
 * Half of a surrogate pair standing alone is refused in the same two places,
 * with its own message: no UTF-8 can hold it, so it fails the same write.
 */

const NUL = '\u0000';

/** What a request or an event holding U+0000 is answered. */
export const NUL_REFUSAL = 'Text cannot contain the null character (U+0000).';

/**
 * Half of a UTF-16 surrogate pair standing alone (JSON's "\ud800"), which no UTF-8 can hold: a jsonb column refuses
 * it and a text column cannot take it either. Refused where U+0000 is (Mistwarden, 2026-12-20).
 */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** What a request or an event holding a lone surrogate is answered. */
export const LONE_SURROGATE_REFUSAL = 'Text cannot contain half of a surrogate pair (U+D800 to U+DFFF alone).';

/**
 * An object as JSON or a form gives one, and so walked into. Any other
 * object, a Buffer an event carries or a Date, holds no text.
 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** What may hold text further in: a list or a plain object. */
function holdsMore(value: unknown): boolean {
  return Array.isArray(value) || isPlainRecord(value);
}

/**
 * Whether any text in `value`, a key included, holds U+0000. Walked with a
 * list of its own, so data nested however deeply costs no stack.
 */
export function holdsNulCharacter(value: unknown): boolean {
  return holdsText(value, (text) => text.includes(NUL));
}

/** Whether any text in `value`, a key included, holds a lone surrogate. Walked as holdsNulCharacter is. */
export function holdsLoneSurrogate(value: unknown): boolean {
  return holdsText(value, (text) => LONE_SURROGATE.test(text));
}

/** What a request or an event holding text the database cannot store is answered: null where it holds none. */
export function unstorableTextRefusal(value: unknown): string | null {
  return holdsNulCharacter(value) ? NUL_REFUSAL : holdsLoneSurrogate(value) ? LONE_SURROGATE_REFUSAL : null;
}

/** Whether any text in `value`, a key included, is `bad`. */
function holdsText(value: unknown, bad: (text: string) => boolean): boolean {
  if (typeof value === 'string') return bad(value);
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const holder = pending.pop();
    if (Array.isArray(holder)) {
      for (const item of holder) {
        if (typeof item === 'string') {
          if (bad(item)) return true;
        } else if (holdsMore(item)) {
          pending.push(item);
        }
      }
    } else if (isPlainRecord(holder)) {
      for (const key of Object.keys(holder)) {
        if (bad(key)) return true;
        const item = holder[key];
        if (typeof item === 'string') {
          if (bad(item)) return true;
        } else if (holdsMore(item)) {
          pending.push(item);
        }
      }
    }
  }
  return false;
}

/**
 * `value` with U+0000 taken out of every text in it, keys included, and how
 * many were taken out. Lists and objects are changed in place; text given on
 * its own is returned changed. Walked as holdsNulCharacter is.
 */
export function removeNulCharacters(value: unknown): { value: unknown; removed: number } {
  let removed = 0;
  const clean = (text: string): string => {
    const kept = text.replaceAll(NUL, '');
    removed += text.length - kept.length;
    return kept;
  };
  if (typeof value === 'string') return { value: value.includes(NUL) ? clean(value) : value, removed };

  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const holder = pending.pop();
    if (Array.isArray(holder)) {
      for (let i = 0; i < holder.length; i++) {
        const item: unknown = holder[i];
        if (typeof item === 'string') {
          if (item.includes(NUL)) holder[i] = clean(item);
        } else if (holdsMore(item)) {
          pending.push(item);
        }
      }
    } else if (isPlainRecord(holder)) {
      for (const key of Object.keys(holder)) {
        const item = holder[key];
        let kept = item;
        if (typeof item === 'string') {
          if (item.includes(NUL)) kept = clean(item);
        } else if (holdsMore(item)) {
          pending.push(item);
        }
        if (key.includes(NUL)) {
          delete holder[key];
          // Defined, never assigned: a key that reads `__proto__` once
          // cleaned stays a key, and does not become the object's prototype.
          Object.defineProperty(holder, clean(key), { value: kept, enumerable: true, writable: true, configurable: true });
        } else if (kept !== item) {
          holder[key] = kept;
        }
      }
    }
  }
  return { value, removed };
}
