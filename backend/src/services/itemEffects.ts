// Added for Mistwarden on 2026-12-25.
/**
 * The effects on the items of a 5E sheet that a client saves whole (the DM's gifts store theirs themselves: itemGive.ts, loot.ts):
 * - a row that is new gets the effects the instance maps to its name (FeatureMapping, kind `item`), as a feature added does;
 * - a row that was there and comes without the field keeps the stored ones: an older client, or a page open since before they
 *   were stored, does not know of them. `effects: []` takes them off, and leaves the instance's mapping where the row was
 *   brought up to a library item that has none (a new `librarySyncedAt`).
 * Read off the names on the sheet alone, so an item its player does not know (itemSecrets.ts) is treated as what they think it is.
 */

import { isDeepStrictEqual } from 'util';
import { withItemEffects } from '../utils/rules/effects/resync';
import { itemKey } from '../utils/rules/itemUse';
import { mappingRows } from './featureMappings';

type Row = Record<string, unknown>;

const rowsOf = (sheet: unknown): Row[] => {
  const inventory = (sheet as { inventory?: unknown } | null | undefined)?.inventory;
  return Array.isArray(inventory) ? (inventory as Row[]) : [];
};
const keyOf = (row: Row | undefined): string | null => (typeof row?.name === 'string' ? itemKey(row.name, row.libraryItemId) : null);

/** Whether two rows say the same, whatever their effects. */
const alike = ({ effects: _a, ...a }: Row, { effects: _b, ...b }: Row): boolean => isDeepStrictEqual(a, b);
/** Whether they are of one library item, brought up to it at the same state. */
const sameState = (a: Row, b: Row): boolean => a.librarySyncedAt === b.librarySyncedAt && (typeof a.libraryItemId === 'string' ? a.libraryItemId === b.libraryItemId : keyOf(a) === keyOf(b));

/** For each row sent the stored one it was, each stored row once: rows have no id, and one deleted before them moves their places. */
function pairs(had: readonly Row[], sent: readonly Row[], tests: ReadonlyArray<(a: Row, b: Row) => boolean>): Array<Row | undefined> {
  const left = new Set(had);
  const out: Array<Row | undefined> = sent.map(() => undefined);
  for (const test of tests) {
    sent.forEach((row, i) => {
      const was = out[i] ?? [...left].find((r) => test(r, row));
      if (was) left.delete(was);
      out[i] = was;
    });
  }
  return out;
}

/** `after` as it is stored: `before` is the sheet it replaces, null for a new one. `mapped`: the mappings its writer may have (services/featureMappings.ts mappingRowsFor). */
export async function withEffectsOnSave<T>(before: unknown, after: T, mapped: () => Promise<Awaited<ReturnType<typeof mappingRows>>> = mappingRows): Promise<T> {
  const [had, sent] = [rowsOf(before), rowsOf(after)];
  const bare = sent.filter((row) => row.effects === undefined);
  const emptied = (row: Row) => Array.isArray(row.effects) && row.effects.length === 0 && row.librarySyncedAt !== undefined;
  // A row of the state it was in before was not brought up to anything.
  const kept = sent.some(emptied) ? pairs(had, sent, [alike, sameState]) : [];
  const applied = (row: Row, index: number) => emptied(row) && !kept[index];
  if (bare.length === 0 && !sent.some(applied)) return after;
  const isNew = (row: Row) => !had.some((r) => keyOf(r) === keyOf(row));
  const mappings = bare.some(isNew) || sent.some(applied) ? await mapped() : [];
  // No row came, went or changed its place: then a row's place tells which it was.
  const inPlace = had.length === sent.length && had.every((r, i) => keyOf(r) === keyOf(sent[i]));
  const inventory = sent.map((row, index) => {
    if (applied(row, index)) return withItemEffects(row, mappings);
    if (row.effects !== undefined) return row;
    if (isNew(row)) return withItemEffects(row, mappings);
    // The rows that say the same, else those of its name. Where they have different effects its place tells which it was, and
    // where rows came, went or moved, their order among rows that say the same while their number stands; else it stays without
    // effects rather than get another's.
    const named = had.filter((r) => keyOf(r) === keyOf(row));
    const equal = named.filter((r) => alike(r, row));
    const could = equal.length > 0 ? equal : named;
    // As many rows that say the same as there were: taken in their order.
    const twins = equal.length > 0 ? sent.filter((r) => r.effects === undefined && alike(r, row)) : [];
    const was = could.every((r) => isDeepStrictEqual(r.effects, could[0].effects)) ? could[0]
      : inPlace && could.includes(had[index]) ? had[index]
        : twins.length === equal.length ? equal[twins.indexOf(row)] : undefined;
    return was?.effects === undefined ? row : { ...row, effects: was.effects };
  });
  return inventory.some((row, i) => row !== sent[i]) ? { ...after, inventory } : after;
}
