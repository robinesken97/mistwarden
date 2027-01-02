// Added for Mistwarden on 2027-01-02.
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { withLibraryItem } from '@/utils/libraryRows';
import { gearNamed } from '@/utils/gearNames';
import { packContentsOf } from '@/utils/rules/gearRules';

const sameText = (a: string | undefined, b: string | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/**
 * The inventory with one pack of the row at `index` taken apart (SRD 5.1, Equipment Packs; rules/gearRules.ts): a row for each
 * thing in it, from the library's `items` where a mundane one has its name (gearNames.ts), or more of a plain row that holds it already. The pack's
 * container takes the place of the last one, so no other row moves. `contained`: what is not strapped to the side is kept in the
 * container. What the pack was kept in holds the rest. The list itself where the row is no pack, or none is left.
 */
export function unpackPack(inventory: FifthEditionInventoryItem[], index: number, items: readonly ItemSummary[], contained = false): FifthEditionInventoryItem[] {
  const pack = inventory[index];
  const contents = pack ? packContentsOf(pack.name) : null;
  const packs = pack?.quantity ?? 1;
  if (!contents || packs < 1) return inventory;
  const mundane = items.filter((i) => !i.rarity);
  const rowOf = (name: string): FifthEditionInventoryItem => {
    const item = gearNamed(mundane, name);
    return item ? withLibraryItem([], item)[0] : { name };
  };
  const plain = rowOf(contents[0].name);
  const around = pack.containedIn;
  // Nothing is kept in one of its own name.
  const container: FifthEditionInventoryItem = { ...plain, quantity: 1, ...(around && !sameText(around, plain.name) && { containedIn: around }) };
  const next = inventory.map((row, i) => (i !== index ? row : packs > 1 ? { ...row, quantity: packs - 1 } : container));
  if (packs > 1) next.push(container);
  for (const { name, quantity, outside } of contents.slice(1)) {
    const keptIn = contained && !outside ? container.name : around;
    const thing = { ...rowOf(name), quantity, ...(keptIn && { containedIn: keptIn }) };
    const at = next.findIndex((row) => sameText(row.name, thing.name) && row.libraryItemId === thing.libraryItemId
      && sameText(row.containedIn, thing.containedIn) && !row.curse && !row.equipped);
    if (at >= 0) next[at] = { ...next[at], quantity: (next[at].quantity ?? 1) + quantity };
    else next.push(thing);
  }
  return next;
}

export const PACK_CHANGED = 'The inventory has changed since. Take the things out by hand.';

/**
 * Unpacking taken back: `before` and `after` are the inventory it found and left. Whatever else changed on a row stays; a row that
 * came, went or moved since, or one of the things used up, throws PACK_CHANGED.
 */
export function packedAgain(now: readonly FifthEditionInventoryItem[], before: readonly FifthEditionInventoryItem[], after: readonly FifthEditionInventoryItem[]): FifthEditionInventoryItem[] {
  const count = (row: FifthEditionInventoryItem) => row.quantity ?? 1;
  if (now.length !== after.length || now.some((row, i) => row.name !== after[i].name || (i >= before.length && count(row) !== count(after[i])))) throw new Error(PACK_CHANGED);
  return before.map((was, i) => {
    if (was.name !== after[i].name) {
      if (count(now[i]) !== count(after[i])) throw new Error(PACK_CHANGED);
      return was;
    }
    const more = count(after[i]) - count(was);
    if (more === 0) return now[i];
    if (count(now[i]) < more) throw new Error(PACK_CHANGED);
    return { ...now[i], quantity: count(now[i]) - more };
  });
}
