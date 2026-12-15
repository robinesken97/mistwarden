// Added for Mistwarden on 2026-12-14 (inventory sort, approved mock invsort).
// ============================================
// The sheet's inventory in the order the Sort field asks for. What is in use stays in its group: the equipment places above
// the inventory list it (EquipmentPlaces.tsx), and a check on the row's symbol says so (Robin 15.12.).
//   type    one group per kind of item, in a fixed order, by name inside; an item with no kind is in "Other", last.
//   name    one group, A to Z.
//   weight  one group, the heaviest row total first (weight x quantity); only where the campaign tracks encumbrance.
//   recent  one group in the order the items were added (the order of the list).
// The sort is kept per device and sheet (useInventorySort).
// ============================================

import { useState } from 'react';
import { optionalStorage } from '@/utils/optionalStorage';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { itemDisplayName } from '@/utils/libraryRowContent';

export const INVENTORY_SORTS = ['type', 'name', 'weight', 'recent'] as const;
export type InventorySort = (typeof INVENTORY_SORTS)[number];

/** The kind groups in their fixed order: what is carried to fight, then what is used up, then the rest. */
const KIND_GROUPS: Array<{ label: string; kinds: string[] }> = [
  { label: 'Weapons', kinds: ['weapon'] },
  { label: 'Armor', kinds: ['armor', 'shield'] },
  { label: 'Potions', kinds: ['potion'] },
  { label: 'Scrolls', kinds: ['scroll'] },
  { label: 'Wands, rods, staffs', kinds: ['wand', 'rod', 'staff'] },
  { label: 'Rings', kinds: ['ring'] },
  { label: 'Wondrous items', kinds: ['wondrous'] },
  { label: 'Tools', kinds: ['tool'] },
  { label: 'Gear', kinds: ['gear'] },
  { label: 'Mounts', kinds: ['mount'] },
  { label: 'Vehicles', kinds: ['vehicle'] },
  { label: 'Trade goods', kinds: ['trade'] },
];
const OTHER = KIND_GROUPS.length;

export interface InventoryEntry {
  item: FifthEditionInventoryItem;
  /** The place in the sheet's list: what a tap writes to. */
  index: number;
  linked: ItemSummary | null;
}

export interface InventoryGroup {
  label: string;
  /** A group of one kind of item: its rows leave the kind word out of their grey line. All items and Other do not. */
  byKind: boolean;
  entries: InventoryEntry[];
}

/** The kind a row has: its own copy of the library's (Mistwarden, 2026-12-14), else its link's; undefined for one typed by hand. */
export const entryKind = ({ item, linked }: Pick<InventoryEntry, 'item' | 'linked'>): string | undefined => item.kind ?? linked?.kind;

const kindGroupOf = (entry: InventoryEntry) => {
  const kind = entryKind(entry);
  const at = KIND_GROUPS.findIndex((group) => !!kind && group.kinds.includes(kind));
  return at < 0 ? OTHER : at;
};

// By the shown name, so "+2 Longsword" (shown "Longsword +2") sorts under L.
const byName = (a: InventoryEntry, b: InventoryEntry) => itemDisplayName(a.item.name).localeCompare(itemDisplayName(b.item.name), undefined, { sensitivity: 'base', numeric: true }) || a.index - b.index;
const rowWeight = ({ item }: InventoryEntry) => (item.weight ?? 0) * (item.quantity ?? 1);

/** Whether Weight is offered: the campaign tracks encumbrance. Without it a kept "weight" reads as Type. */
export const effectiveSort = (sort: InventorySort, showWeight: boolean): InventorySort => (sort === 'weight' && !showWeight ? 'type' : sort);

export function groupInventory(entries: InventoryEntry[], sort: InventorySort, showWeight: boolean): InventoryGroup[] {
  const mode = effectiveSort(sort, showWeight);
  const order = {
    type: (a: InventoryEntry, b: InventoryEntry) => kindGroupOf(a) - kindGroupOf(b) || byName(a, b),
    name: byName,
    weight: (a: InventoryEntry, b: InventoryEntry) => rowWeight(b) - rowWeight(a) || byName(a, b),
    recent: (a: InventoryEntry, b: InventoryEntry) => a.index - b.index,
  }[mode];
  const sorted = [...entries].sort(order);
  if (mode !== 'type') return sorted.length ? [{ label: 'All items', byKind: false, entries: sorted }] : [];
  const groups = [...KIND_GROUPS.map(({ label }) => label), 'Other'].map((label, at) => ({ label, byKind: at !== OTHER, entries: sorted.filter((entry) => kindGroupOf(entry) === at) }));
  return groups.filter((group) => group.entries.length > 0);
}

/** Where a sheet's sort is kept: per device (a viewer who cannot edit the sheet keeps one too), per sheet. */
export const inventorySortKey = (sheetId: string) => `mistwarden.inventorySort.${sheetId}`;

/** The sort in force and how to set it; kept per device where the sheet has an id. */
export function useInventorySort(sheetId: string | null | undefined): [InventorySort, (sort: InventorySort) => void] {
  const [sort, setSort] = useState<InventorySort>(() => {
    const kept = sheetId ? optionalStorage.getItem(inventorySortKey(sheetId)) : null;
    return INVENTORY_SORTS.find((s) => s === kept) ?? 'type';
  });
  return [sort, (to) => {
    if (sheetId) optionalStorage.setItem(inventorySortKey(sheetId), to);
    setSort(to);
  }];
}
