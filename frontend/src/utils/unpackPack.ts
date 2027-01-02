// Added for Mistwarden on 2027-01-02.
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { withLibraryItem } from '@/utils/libraryRows';
import { gearKey, packContentsOf } from '@/utils/rules/gearRules';

/** "Rope, hempen (50 feet)" and "Hempen rope" are one thing: the words of a name, its bracket aside, in any order. */
const gearWords = (name: string) => gearKey(name).split(/[\s,]+/).filter(Boolean).sort().join(' ');
const sameText = (a: string | undefined, b: string | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/**
 * The inventory with one pack of the row at `index` taken apart (SRD 5.1, Equipment Packs; rules/gearRules.ts): a row for each
 * thing in it, from the library's `items` where one has its name, or more of a plain row that holds it already. The pack's
 * container takes the place of the last one, so no other row moves. `contained`: what is not strapped to the side is kept in the
 * container. The list itself where the row is no pack, or none is left.
 */
export function unpackPack(inventory: FifthEditionInventoryItem[], index: number, items: readonly ItemSummary[], contained = false): FifthEditionInventoryItem[] {
  const pack = inventory[index];
  const contents = pack ? packContentsOf(pack.name) : null;
  const packs = pack?.quantity ?? 1;
  if (!contents || packs < 1) return inventory;
  const listed = new Map(items.filter((i) => !i.sameAs && !i.rarity).map((i) => [gearWords(i.name), i]));
  const rowOf = (name: string): FifthEditionInventoryItem => {
    const item = listed.get(gearWords(name));
    return item ? withLibraryItem([], item)[0] : { name };
  };
  const container: FifthEditionInventoryItem = { ...rowOf(contents[0].name), quantity: 1 };
  const next = inventory.map((row, i) => (i !== index ? row : packs > 1 ? { ...row, quantity: packs - 1 } : container));
  if (packs > 1) next.push(container);
  for (const { name, quantity, outside } of contents.slice(1)) {
    const thing = { ...rowOf(name), quantity, ...(contained && !outside && { containedIn: container.name }) };
    const at = next.findIndex((row) => sameText(row.name, thing.name) && row.libraryItemId === thing.libraryItemId
      && sameText(row.containedIn, thing.containedIn) && !row.curse && !row.equipped);
    if (at >= 0) next[at] = { ...next[at], quantity: (next[at].quantity ?? 1) + quantity };
    else next.push(thing);
  }
  return next;
}
