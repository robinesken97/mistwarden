// Added for Mistwarden on 2026-12-11.
/**
 * Moves on a 5E sheet during play: spell slots, concentration, an item's
 * charges, using one up, equipping and attuning. Pure functions over the
 * sheet, as featureUses.ts's are; the sheet saves what they return through
 * the normal character update. A move the sheet cannot make (no slot left,
 * a fourth attunement) throws, with a message the player can be shown.
 */

import type {
  FifthEditionCharacterData,
  FifthEditionConcentration,
  FifthEditionInventoryItem,
  FifthEditionSpellSlot,
} from '@/types/game-systems/fifthEdition';
import { readFeatureUses } from '@/utils/featureEntries';

export { spellCostKind, type SpellCostKind } from '@/utils/rules/fifthEdition';

/** Items attuned at once (SRD 5.1, "Attunement"); the inventory shows the same three. */
export const ATTUNEMENT_MAX = 3;

type Sheet = FifthEditionCharacterData;
type SlotLevel = keyof NonNullable<NonNullable<Sheet['spellcasting']>['slots']>;

const slotOf = (sheet: Sheet, level: number): FifthEditionSpellSlot | undefined =>
  sheet.spellcasting?.slots?.[String(level) as SlotLevel];

/** Slots of a level not yet spent; 0 for a level the sheet has none of. */
export function remainingSlots(sheet: Sheet, level: number): number {
  const slot = slotOf(sheet, level);
  return slot ? Math.max(0, slot.total - slot.expended) : 0;
}

function withSlots(sheet: Sheet, changed: Record<string, FifthEditionSpellSlot>): Sheet {
  const spellcasting = sheet.spellcasting!;
  return { ...sheet, spellcasting: { ...spellcasting, slots: { ...spellcasting.slots!, ...changed } } };
}

/** The sheet with one slot of the level spent. Throws when none is left. */
export function spendSlot(sheet: Sheet, level: number): Sheet {
  if (remainingSlots(sheet, level) < 1) throw new Error(`No level ${level} spell slot left.`);
  const slot = slotOf(sheet, level)!;
  return withSlots(sheet, { [level]: { ...slot, expended: slot.expended + 1 } });
}

/**
 * The sheet with one spent slot back for each level listed, as Arcane
 * Recovery gives them: `[1, 1, 2]` is two of 1st level and one of 2nd. A
 * level with none spent stays as it is.
 */
export function restoreSlots(sheet: Sheet, levels: readonly number[]): Sheet {
  const changed: Record<string, FifthEditionSpellSlot> = {};
  for (const level of levels) {
    const slot = changed[level] ?? slotOf(sheet, level);
    if (slot && slot.expended > 0) changed[level] = { ...slot, expended: slot.expended - 1 };
  }
  return Object.keys(changed).length ? withSlots(sheet, changed) : sheet;
}

/**
 * The sheet with no concentration, and the one it held. Effects that last
 * while the character concentrates end with it.
 */
export function endConcentration(sheet: Sheet): { sheet: Sheet; dropped: FifthEditionConcentration | null } {
  const dropped = sheet.concentration ?? null;
  if (!dropped) return { sheet, dropped };
  const out: Sheet = { ...sheet, concentration: null };
  if (sheet.activeEffects) out.activeEffects = sheet.activeEffects.filter((e) => e.until !== 'concentration');
  return { sheet: out, dropped };
}

/** The sheet concentrating on the spell, and the concentration it dropped for it (or null). */
export function startConcentration(sheet: Sheet, spell: FifthEditionConcentration): { sheet: Sheet; dropped: FifthEditionConcentration | null } {
  const ended = endConcentration(sheet);
  return { sheet: { ...ended.sheet, concentration: spell }, dropped: ended.dropped };
}

function item(sheet: Sheet, index: number): FifthEditionInventoryItem {
  const row = sheet.inventory?.[index];
  if (!row) throw new Error('The inventory changed meanwhile. Open the sheet again.');
  return row;
}

const withItem = (sheet: Sheet, index: number, row: FifthEditionInventoryItem): Sheet =>
  ({ ...sheet, inventory: sheet.inventory!.map((r, i) => (i === index ? row : r)) });

/** The sheet with `n` of the item's charges spent. Throws for an item without charges, or with fewer than `n` left. */
export function useItemCharge(sheet: Sheet, index: number, n = 1): Sheet {
  const row = item(sheet, index);
  const uses = readFeatureUses(row.charges);
  if (!uses || !row.charges) throw new Error(`${row.name} has no charges.`);
  if (!Number.isInteger(n) || n < 1) throw new Error('Spend one charge or more.');
  if (uses.max - uses.used < n) throw new Error(`${row.name} has ${uses.max - uses.used} charge(s) left.`);
  return withItem(sheet, index, { ...row, charges: { ...row.charges, used: uses.used + n } });
}

/** The sheet with one of the item used up: the quantity one less, the row gone at none. */
export function consumeItem(sheet: Sheet, index: number): Sheet {
  const row = item(sheet, index);
  const left = (row.quantity ?? 1) - 1;
  if (left > 0) return withItem(sheet, index, { ...row, quantity: left });
  return { ...sheet, inventory: sheet.inventory!.filter((_, i) => i !== index) };
}

/** The sheet with the item equipped, or taken off. */
export function toggleEquip(sheet: Sheet, index: number): Sheet {
  const row = item(sheet, index);
  return withItem(sheet, index, { ...row, equipped: !row.equipped });
}

/** The sheet with the item attuned, or no longer. Throws on attuning a fourth. */
export function toggleAttune(sheet: Sheet, index: number): Sheet {
  const row = item(sheet, index);
  if (!row.attuned && (sheet.inventory ?? []).filter((r) => r.attuned).length >= ATTUNEMENT_MAX) {
    throw new Error(`A character can be attuned to at most ${ATTUNEMENT_MAX} items.`);
  }
  return withItem(sheet, index, { ...row, attuned: !row.attuned });
}
