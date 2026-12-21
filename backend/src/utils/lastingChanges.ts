// Added for Mistwarden on 2026-12-21.
/**
 * The DM's lasting changes on a sheet (rules/effects/lasting.ts) where a sheet
 * is saved or its hit points are sent:
 *
 * - `keepLasting`: only the DM gives or removes one, so a save by anyone else
 *   keeps those stored, as it keeps the GM's Notes (gmNotes.ts).
 * - `sheetHpNow`: the hit points of a sheet with a lowered maximum.
 */

import { extractCharacterHp, type CharacterHpInfo } from './characterHp';
import { FIFTH_EDITION_ACTIVE_EFFECTS_MAX } from '../validators/game-systems/sheetLimits';
import type { Effect } from './rules/effects/model';
import { hpMaxLoweredBy, isLasting, lastingChanges, type LastingEntry } from './rules/effects/lasting';

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/**
 * `sent`, a whole 5E sheet saved by someone who is not the DM, with exactly
 * the lasting changes `stored` holds: one left out or changed is put back as
 * stored, one it adds is dropped. `longRest`: the save is a long rest, which
 * ends those that end with one and no other. The same sheet where neither
 * holds any. A list that would grow past what a sheet keeps loses the
 * player's own last entries, never a lasting change.
 */
export function keepLasting<T>(stored: unknown, sent: T, longRest = false): T {
  const all = lastingChanges(stored);
  const kept = new Map<unknown, LastingEntry>(all.filter((e) => !(longRest && e.lasting.ends === 'longRest')).map((e) => [e.id, e]));
  const list = rec(sent).activeEffects;
  const own: unknown[] = Array.isArray(list) ? list : [];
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

/**
 * A sheet's hit points (characterHp.ts) with the maximum as a drain lowers
 * it: the sheet's own effects, and the table's on it where `applied` names them.
 */
export function sheetHpNow(gameSystem: string | null, data: Record<string, unknown> | null | undefined, applied?: readonly Effect[]): CharacterHpInfo | null {
  const hp = extractCharacterHp(gameSystem, data);
  if (!hp || gameSystem !== 'FIFTH_EDITION') return hp;
  const lowered = hpMaxLoweredBy(data, applied);
  if (lowered === 0) return hp;
  const max = Math.max(0, hp.max + lowered);
  return { ...hp, max, current: Math.min(hp.current, max) };
}
