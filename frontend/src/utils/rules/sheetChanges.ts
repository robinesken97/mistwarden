// Added for Mistwarden on 2026-12-25.
/**
 * The fields of a sheet changed, by leaf: what a level-up entry holds and Undo reverses (utils/levelUp.ts, and the
 * server's for the choices a level-up brings, services/characterChoices.ts).
 */

/** One change: a dotted path, and what stood there before and after, or what a list gained. */
export interface SheetChange { path: string; before?: unknown; after?: unknown; added?: unknown[] }

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The fields from `before` to `after`, by leaf; a list that only grew is recorded as what was appended. */
export function sheetChanges(before: unknown, after: unknown, path = ''): SheetChange[] {
  if (equal(before, after)) return [];
  const at = (k: string | number) => (path ? `${path}.${k}` : String(k));
  // A spell row as a whole: the list may change meanwhile, and a field alone would then be written, or undone, on another spell's row.
  const inPlace = (v: unknown, i: number, to: readonly unknown[]): SheetChange[] =>
    (path === 'spellcasting.spells' ? (equal(v, to[i]) ? [] : [{ path: at(i), before: v, after: to[i] }]) : sheetChanges(v, to[i], at(i)));
  if (Array.isArray(before) && Array.isArray(after)) {
    if (after.length > before.length && before.every((v, i) => equal(v, after[i]))) return [{ path, added: after.slice(before.length) }];
    if (after.length === before.length) return before.flatMap((v, i) => inPlace(v, i, after));
    // Entries changed in place and more added (a feature's count raised beside new features): each change, then the added.
    if (after.length > before.length) return [...before.flatMap((v, i) => inPlace(v, i, after)), { path, added: after.slice(before.length) }];
  } else if (isObject(before) && isObject(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((k) => sheetChanges(before[k], after[k], at(k)));
  }
  return [{ path, before, after }];
}
