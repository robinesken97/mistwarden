// ============================================
// A 5E sheet's rows linked to the Item and Spell Library: the row a pick
// adds, the library row a link resolves to, whether that row changed since
// it was applied, and the row once it is applied again. The fields copied
// are the ones the server's give-item copies (backend services/itemGive.ts);
// the description stays in the library and is read from there.
// ============================================

import type { FifthEditionInventoryItem, FifthEditionSpell } from '@/types/game-systems';
import { armorOf, itemRowData } from '@/utils/rules/fifthEdition';
import { chargedItemFields } from '@/utils/rules/effects/chargedItems';
import { magicNameBonus } from '@/utils/rules/effects/attacks';
import { itemMeta } from '@/utils/libraryRowContent';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';

/** Kinds that are worn or wielded; a ring, rod, staff, wand or wondrous item is only where it needs attunement or its name says it is worn. */
const EQUIPPABLE = new Set(['weapon', 'armor', 'shield']);
const MAGIC_KINDS = new Set(['ring', 'wondrous', 'rod', 'staff', 'wand']);
const NOT_EQUIPPABLE = new Set(['gear', 'tool', 'mount', 'vehicle', 'trade', 'potion', 'scroll']);
const WORN = /\b(rings?|cloak|cape|mantle|boots|gloves?|gauntlets|bracers|amulet|necklace|periapt|brooch|helm|helmet|circlet|headband|hat|goggles|lenses|belt|robes?|vest)\b/i;
/** SRD 5.1, "Weapons": the names a hand-typed row is read by, a magic or plural form ("+1 longsword", "javelins") included. */
const SRD_WEAPON = /\b(club|dagger|greatclub|handaxe|javelin|light hammer|mace|quarterstaff|sickle|spear|(light |hand |heavy )?crossbow|dart|shortbow|sling|battleaxe|flail|glaive|greataxe|greatsword|halberd|lance|longsword|maul|morningstar|pike|rapier|scimitar|shortsword|trident|war pick|warhammer|whip|blowgun|longbow|net)s?\b/i;
const SRD_ARMOR = /\b(padded|leather|studded leather|hide|chain shirt|scale mail|breastplate|half plate|ring mail|chain mail|splint|plate|shield)( armou?r)?\b/i;
const DAMAGE = /\b\d+d\d+(?:\s*[+-]\s*\d+)?\s+(?:slashing|piercing|bludgeoning|acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder)\b/i;
const ARMOR_CLASS = /\bAC\s+\d+(?:\s*\+\s*(?:Dex|Dexterity)\s+modifier(?:\s*\(max\s*\d+\))?)?/i;
const RANGE = /\brange\s+(\d+(?:\/\d+)?)/i;

/**
 * Whether the row offers Equip. A row already equipped always does. A row
 * with no library link keeps the `equippable` flag it carries (a template's or
 * the editor's). Else: the library's kind (weapon, armor and shield; a ring or wondrous item that needs
 * attunement or is named as worn), or, for a row with no library link, the
 * armor data it carries, an attack of its name, an SRD weapon or armor name,
 * or damage or an AC in its notes. A book, scroll, potion or piece of gear is
 * not equipped.
 */
export function canEquip(row: Pick<FifthEditionInventoryItem, 'name' | 'equippable' | 'equipped' | 'armor' | 'acBonus' | 'notes' | 'requiresAttunement' | 'attuned'>, linked?: ItemSummary | null, hasAttack = false): boolean {
  // Worn or wielded now: it can always be taken off. The flag of a row linked to the library was written by the pick (or the server's give) from
  // the kind alone, so it is read again from the kind; the flag of a row with no link (a template's, the editor's) is kept.
  if (row.equipped) return true;
  if (!linked && typeof row.equippable === 'boolean') return row.equippable;
  const kind = linked?.kind;
  if (kind && EQUIPPABLE.has(kind)) return true;
  if (kind && MAGIC_KINDS.has(kind)) return !!(row.requiresAttunement || row.attuned || linked?.requiresAttunement || WORN.test(row.name));
  if (kind && NOT_EQUIPPABLE.has(kind) && !row.armor) return false;
  const attunes = !!(row.requiresAttunement || row.attuned);
  return !!(row.armor || row.acBonus || hasAttack || SRD_WEAPON.test(row.name) || SRD_ARMOR.test(row.name)
    || DAMAGE.test(row.notes ?? '') || ARMOR_CLASS.test(row.notes ?? '') || (attunes && WORN.test(row.name)));
}

/** UI text has no semicolons (and no middle dots): the library writes "1d8 slashing; Versatile (1d10)", the sheet "1d8 slashing, Versatile (1d10)". */
export const noSemicolons = (text: string) => text.replace(/\s*;\s*/g, ', ');

/**
 * The grey line of a row as whole parts: a weapon's damage and range (["1d8 piercing", "150/600 ft"]), or an armor's AC. The other
 * properties (ammunition, heavy, two-handed) are for the row's details. Text with neither (an item typed by hand, a plain item) is one part,
 * as written.
 */
export function shortParts(text: string): string[] {
  const damage = DAMAGE.exec(text)?.[0];
  const range = RANGE.exec(text)?.[1];
  const ac = ARMOR_CLASS.exec(text)?.[0];
  if (!damage && !ac) return text.trim() ? [noSemicolons(text.trim())] : [];
  return [damage ?? ac!, damage && range ? `${range} ft` : null].filter((part): part is string => !!part);
}

/** An armor row's AC in brief, its magic bonus added (mock itemvar 5, 18): "AC 17", "AC 15 + Dex" (medium armor's cap of 2 is in its details), a shield's "AC +3". */
export function armorClassPart(armor: NonNullable<FifthEditionInventoryItem['armor']>): string {
  const ac = armor.base + (armor.bonus ?? 0);
  if (armor.kind === 'shield') return `AC +${ac}`;
  return `AC ${ac}${armor.kind === 'heavy' ? '' : ' + Dex'}`;
}

/** The key values of an armor in brief: its weight class and AC ("Medium", "AC 14 + Dex"), a shield its AC; null for no armor. */
export function armorParts(armor: FifthEditionInventoryItem['armor']): string[] | null {
  if (!armor) return null;
  return armor.kind === 'shield' ? [armorClassPart(armor)] : [capitalWord(armor.kind), armorClassPart(armor)];
}

/**
 * An inventory row's meta line (mock itemvar 18): only its key values, the row's own and not its library row's, so "+1 Chain Mail"
 * reads AC 17 where its link (Chain Mail) says 16. Armor: its weight class and AC; a shield its AC; a weapon its kind (Martial) and
 * its "+N to hit", else its damage and range; anything else the Library's kind words and the dice it rolls (a potion's 2d4+2). A row
 * typed by hand: what its notes say (shortParts).
 */
export function inventoryParts(row: FifthEditionInventoryItem, linked: ItemSummary | null): string[] {
  // A "+N" in the name counts where the row sets no bonus of its own, as the sheet's AC reads it (fifthEdition.ts armorOfRow).
  const own = !!row.armor?.bonus || !!row.acBonus;
  const armor = armorParts(row.armor && { ...row.armor, bonus: own ? row.armor.bonus : magicNameBonus(row.name) || undefined });
  if (armor) return armor;
  const text = (linked && itemSummary(linked)) || row.notes || '';
  const bonus = row.libraryBonus ?? magicNameBonus(row.name);
  if (linked?.kind === 'weapon' || (!linked && DAMAGE.test(text))) {
    const [damage, range] = shortParts(text);
    // "Martial", "Simple": the kind, without melee or ranged (mock itemvar 18).
    const kind = /^(simple|martial)\b/i.exec(linked?.subtype ?? '')?.[1];
    return [kind ? capitalWord(kind.toLowerCase()) : null, ...(bonus ? [`+${bonus} to hit`] : [damage, range])].filter((part): part is string => !!part);
  }
  if (!linked) return shortParts(text);
  return [...itemMeta(linked), row.useRoll ?? ''].filter(Boolean);
}

const capitalWord = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "1d8 slashing; Versatile (1d10)", "AC 11 + Dex modifier": what the row says without the library. */
export function itemSummary(item: ItemSummary): string {
  // A weapon's damage and properties, an armor's or shield's AC: an item whose type changed keeps the other kind's text unseen.
  const weapon = item.kind === 'weapon';
  return [
    weapon && item.damage,
    weapon && item.properties.length ? item.properties.join(', ') : null,
    (item.kind === 'armor' || item.kind === 'shield') && item.armorClass ? `AC ${item.armorClass}` : null,
  ].filter(Boolean).join('; ');
}

/** The library item's own data a row keeps (rules/fifthEdition.ts itemRowData); its kind is one the server's validators/items.ts allows. */
// An SRD wand or staff also takes its charges and per-charge roll by name (effects/chargedItems.ts), as a row the GM gives does (backend services/itemGive.ts).
export const libraryRowData = (item: ItemSummary) => ({ ...itemRowData(item), ...chargedItemFields({ name: item.name }) }) as Pick<FifthEditionInventoryItem, 'kind' | 'subtype' | 'damage' | 'properties' | 'bonus' | 'charges' | 'useRoll' | 'useRollPerCharge' | 'useRollType'>;

/** The library's fields as the row holds them, and the link to the row they came from. */
function itemFields(item: ItemSummary) {
  return {
    name: item.name,
    weight: item.weightLb ?? undefined,
    // The sheet's value is in gold pieces, the library's cost in copper.
    value: item.costCp !== null ? item.costCp / 100 : undefined,
    equippable: canEquip({ name: item.name, requiresAttunement: item.requiresAttunement, armor: armorOf(item) }, item),
    requiresAttunement: item.requiresAttunement,
    ...(armorOf(item) ? { armor: armorOf(item) } : {}),
    ...libraryRowData(item),
    libraryItemId: item.baseItemId ?? item.id,
    libraryAppliedId: item.id,
    librarySyncedAt: item.updatedAt,
  };
}

/** The inventory with one of the item added: one more on the row already linked to it, or a new row. */
export function withLibraryItem(inventory: readonly FifthEditionInventoryItem[], item: ItemSummary): FifthEditionInventoryItem[] {
  const root = item.baseItemId ?? item.id;
  // A magic variant the GM gave ("+2 Chain Mail", Adamantine Armor on a base) is another item than the plain one it links to.
  const at = inventory.findIndex((row) => row.libraryItemId === root && !row.libraryBonus && !row.libraryBaseItemId);
  if (at >= 0) return inventory.map((row, i) => (i === at ? { ...row, quantity: (row.quantity ?? 1) + 1 } : row));
  return [...inventory, { ...itemFields(item), quantity: 1, notes: itemSummary(item), equipped: false, attuned: false }];
}

/** The row with the library's fields copied again; quantity, equipped, attuned and notes stay the player's. */
export const appliedItem = (row: FifthEditionInventoryItem, item: ItemSummary): FifthEditionInventoryItem => {
  const fields = itemFields(item);
  // A magic variant (libraryBonus, libraryBaseItemId) keeps what makes it one: its name, price, weight and attunement are not the linked row's.
  const variant = row.libraryBonus || row.libraryBaseItemId
    ? { name: row.name, value: row.value, weight: row.weight, requiresAttunement: row.requiresAttunement, equippable: row.equippable, ...(row.armor && !fields.armor ? { armor: row.armor } : {}) }
    : {};
  // A magic bonus the player set stays theirs; else the library item's own (armorOf).
  return { ...row, ...fields, ...(fields.armor && row.armor?.bonus ? { armor: { ...fields.armor, bonus: row.armor.bonus } } : {}), ...variant };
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
