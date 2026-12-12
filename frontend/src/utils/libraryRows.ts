// ============================================
// A 5E sheet's rows linked to the Item and Spell Library: the row a pick
// adds, the library row a link resolves to, whether that row changed since
// it was applied, and the row once it is applied again. The fields copied
// are the ones the server's give-item copies (backend services/itemGive.ts);
// the description stays in the library and is read from there.
// ============================================

import type { FifthEditionInventoryItem, FifthEditionSpell } from '@/types/game-systems';
import { armorOf } from '@/utils/rules/fifthEdition';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';

const EQUIPPABLE = new Set(['weapon', 'armor', 'shield']);

/** "1d8 slashing; Versatile (1d10)", "AC 11 + Dex modifier": what the row says without the library. */
export function itemSummary(item: ItemSummary): string {
  return [
    item.damage,
    item.properties.length ? item.properties.join(', ') : null,
    item.armorClass ? `AC ${item.armorClass}` : null,
  ].filter(Boolean).join('; ');
}

/** The library's fields as the row holds them, and the link to the row they came from. */
function itemFields(item: ItemSummary) {
  return {
    name: item.name,
    weight: item.weightLb ?? undefined,
    // The sheet's value is in gold pieces, the library's cost in copper.
    value: item.costCp !== null ? item.costCp / 100 : undefined,
    equippable: EQUIPPABLE.has(item.kind),
    requiresAttunement: item.requiresAttunement,
    ...(armorOf(item) ? { armor: armorOf(item) } : {}),
    libraryItemId: item.baseItemId ?? item.id,
    libraryAppliedId: item.id,
    librarySyncedAt: item.updatedAt,
  };
}

/** The inventory with one of the item added: one more on the row already linked to it, or a new row. */
export function withLibraryItem(inventory: readonly FifthEditionInventoryItem[], item: ItemSummary): FifthEditionInventoryItem[] {
  const root = item.baseItemId ?? item.id;
  const at = inventory.findIndex((row) => row.libraryItemId === root);
  if (at >= 0) return inventory.map((row, i) => (i === at ? { ...row, quantity: (row.quantity ?? 1) + 1 } : row));
  return [...inventory, { ...itemFields(item), quantity: 1, notes: itemSummary(item), equipped: false, attuned: false }];
}

/** The row with the library's fields copied again; quantity, equipped, attuned and notes stay the player's. */
export const appliedItem = (row: FifthEditionInventoryItem, item: ItemSummary): FifthEditionInventoryItem => {
  const fields = itemFields(item);
  // The magic bonus is the player's: the library's text does not carry one.
  return { ...row, ...fields, ...(fields.armor && row.armor?.bonus ? { armor: { ...fields.armor, bonus: row.armor.bonus } } : {}) };
};

/**
 * The library row an inventory row links to, as the campaign's list shows
 * it: by its root, which the list answers with the campaign's override where
 * there is one; else the row applied (an override whose base was deleted).
 */
export function linkedItem(items: readonly ItemSummary[], row: FifthEditionInventoryItem): ItemSummary | null {
  if (!row.libraryItemId && !row.libraryAppliedId) return null;
  return items.find((i) => (i.baseItemId ?? i.id) === row.libraryItemId)
    ?? items.find((i) => i.id === row.libraryAppliedId)
    ?? null;
}

/** A spell row copied from the library, linked to it. */
function spellFields(spell: SpellSummary) {
  return {
    name: spell.name,
    level: spell.level,
    ritual: spell.ritual,
    concentration: spell.concentration,
    librarySpellId: spell.id,
    libraryAppliedId: spell.id,
    librarySyncedAt: spell.updatedAt,
  };
}

/** The spells with the library spell added, unprepared; a spell already linked is not added twice. */
export function withLibrarySpell(spells: readonly FifthEditionSpell[], spell: SpellSummary): FifthEditionSpell[] {
  if (spells.some((row) => row.librarySpellId === spell.id)) return [...spells];
  return [...spells, { ...spellFields(spell), prepared: false }];
}

/** The row with the library's fields copied again; prepared stays the player's. */
export const appliedSpell = (row: FifthEditionSpell, spell: SpellSummary): FifthEditionSpell => ({ ...row, ...spellFields(spell) });

export const linkedSpell = (spells: readonly SpellSummary[], row: Pick<FifthEditionSpell, 'librarySpellId'>): SpellSummary | null =>
  (row.librarySpellId ? spells.find((s) => s.id === row.librarySpellId) ?? null : null);

/**
 * Whether the library row a link resolves to changed since the sheet's row
 * was copied from it: another row now stands for it (an override made or
 * removed), or it was saved after librarySyncedAt.
 */
export function libraryChanged(
  row: { libraryAppliedId?: string; librarySyncedAt?: string },
  resolved: { id: string; updatedAt: string },
): boolean {
  if (resolved.id !== row.libraryAppliedId) return true;
  const synced = Date.parse(row.librarySyncedAt ?? '');
  return Number.isNaN(synced) || Date.parse(resolved.updatedAt) > synced;
}
