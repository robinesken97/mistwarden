// Added for Mistwarden on 2026-12-21.
/**
 * The DM's lasting changes on a sheet (rules/effects/lasting.ts) where a sheet
 * is saved: only the DM gives or removes one, so a save by anyone else keeps
 * those stored, as it keeps the GM's Notes (gmNotes.ts).
 */

import { FIFTH_EDITION_ACTIVE_EFFECTS_MAX } from '../validators/game-systems/sheetLimits';
import { endedByRest, isLasting, lastingChanges, type LastingEntry } from './rules/effects/lasting';

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/**
 * `sent`, a whole 5E sheet saved by someone who is not the DM, with exactly
 * the lasting changes `stored` holds: one left out or changed is put back as
 * stored, one it adds is dropped. `rest`: the save is that rest, which may
 * leave out those it ends and no other. The same sheet where neither
 * holds any. A list that would grow past what a sheet keeps loses the
 * player's own last entries, never a lasting change.
 */
export function keepLasting<T>(stored: unknown, sent: T, rest?: 'short' | 'long'): T {
  const all = lastingChanges(stored);
  const list = rec(sent).activeEffects;
  const own: unknown[] = Array.isArray(list) ? list : [];
  const over = (e: LastingEntry) => !!rest && endedByRest(e, rest) && !own.some((o) => rec(o).id === e.id);
  const kept = new Map<unknown, LastingEntry>(all.filter((e) => !over(e)).map((e) => [e.id, e]));
  if (all.length === 0 && !own.some(isLasting)) return sent;
  const ids = new Set<unknown>(all.map((e) => e.id));
  let room = FIFTH_EDITION_ACTIVE_EFFECTS_MAX - kept.size;
  const next = own.flatMap((entry): unknown[] => {
    const id = rec(entry).id;
    const held = kept.get(id);
    if (held) return kept.delete(id) ? [held] : [];
    if (ids.has(id) || isLasting(entry) || room <= 0) return [];
    room -= 1;
    return [entry];
  });
  return { ...rec(sent), activeEffects: [...next, ...kept.values()] } as T;
}
