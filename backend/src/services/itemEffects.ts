// Added for Mistwarden on 2026-12-25.
/**
 * The effects on the items of a 5E sheet that a client saves whole (the DM's gifts store theirs themselves: itemGive.ts, loot.ts):
 * - a row that is new gets the effects the instance maps to its name (FeatureMapping, kind `item`), as a feature added does;
 * - a row that was there and comes without the field keeps the stored ones: an older client, or a page open since before they
 *   were stored, does not know of them. `effects: []` takes them off.
 * Read off the names on the sheet alone, so an item its player does not know (itemSecrets.ts) is treated as what they think it is.
 */

import { withItemEffects } from '../utils/rules/effects/resync';
import { itemKey } from '../utils/rules/itemUse';
import { mappingRows } from './featureMappings';

type Row = Record<string, unknown>;

const rowsOf = (sheet: unknown): Row[] => {
  const inventory = (sheet as { inventory?: unknown } | null | undefined)?.inventory;
  return Array.isArray(inventory) ? (inventory as Row[]) : [];
};
const keyOf = (row: Row | undefined): string | null => (typeof row?.name === 'string' ? itemKey(row.name, row.libraryItemId) : null);

/** `after` as it is stored: `before` is the sheet it replaces, null for a new one. */
export async function withEffectsOnSave<T>(before: unknown, after: T): Promise<T> {
  const [had, sent] = [rowsOf(before), rowsOf(after)];
  const bare = sent.filter((row) => row.effects === undefined);
  if (bare.length === 0) return after;
  const isNew = (row: Row) => !had.some((r) => keyOf(r) === keyOf(row));
  const mappings = bare.some(isNew) ? await mappingRows() : [];
  const inventory = sent.map((row, index) => {
    if (row.effects !== undefined) return row;
    if (isNew(row)) return withItemEffects(row, mappings);
    // Rows have no id: the one at its place, else what every row of its name has.
    const same = had.filter((r) => keyOf(r) === keyOf(row));
    const was = keyOf(had[index]) === keyOf(row) ? had[index] : same.every((r) => JSON.stringify(r.effects) === JSON.stringify(same[0].effects)) ? same[0] : undefined;
    return was?.effects === undefined ? row : { ...row, effects: was.effects };
  });
  return inventory.some((row, i) => row !== sent[i]) ? { ...after, inventory } : after;
}
