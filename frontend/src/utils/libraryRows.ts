// ============================================
// A 5E sheet's rows linked to the Item and Spell Library: the row a pick
// adds, the library row a link resolves to, whether that row changed since
// it was applied, and the row once it is applied again. The fields copied
// are the ones the server's give-item copies (backend services/itemGive.ts);
// the description stays in the library and is read from there.
// ============================================

import type { FifthEditionInventoryItem, FifthEditionSpell } from '@/types/game-systems';
import { inPieces } from '@/utils/rules/gearRules';
import { armorOf, itemRowData, sheetClassLevels } from '@/utils/rules/fifthEdition';
import { scrollSpellOf } from '@/utils/rules/itemUse';
import { listedClass } from '@/utils/rules/spellAbility';
import { chargedItemFields } from '@/utils/rules/effects/chargedItems';
import { magicNameBonus } from '@/utils/rules/effects/attacks';
import { itemMeta, libraryItemFacts, type ItemFacts, type MetaPart } from '@/utils/libraryRowContent';
import { itemStructureOf } from '@/utils/rules/effects/itemFields';
import { chargesLine } from '@/utils/sheetMechanics';
import type { DamageType } from '@/utils/rules/effects/model';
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

/** An armor row's AC in brief, its magic bonus added (mock itemvar 5, 18): "AC 17", "AC 15 + Dex" (medium armor's cap of 2 is in its details), a shield's "AC +3". */
export function armorClassPart(armor: NonNullable<FifthEditionInventoryItem['armor']>): string {
  const ac = armor.base + (armor.bonus ?? 0);
  if (armor.kind === 'shield') return `AC +${ac}`;
  return `AC ${ac}${armor.kind === 'heavy' ? '' : ' + Dex'}`;
}

/**
 * An inventory row's facts for its meta line (libraryRowContent.ts itemMeta): the row's own and not its library row's, so
 * "+1 Chain Mail" reads AC 17 where its link (Chain Mail) says 16; its charges left, its attunement, what it rolls. A row typed
 * by hand: its armor data, its charges, and the damage its notes name ("1d8 piercing").
 */
export function inventoryFacts(row: FifthEditionInventoryItem, linked: ItemSummary | null): ItemFacts {
  // A "+N" in the name counts where the row sets no bonus of its own, as the sheet's AC reads it (fifthEdition.ts armorOfRow).
  const own = !!row.armor?.bonus || !!row.acBonus;
  const armor = row.armor ? { ...row.armor, bonus: own ? row.armor.bonus : magicNameBonus(row.name) || undefined } : null;
  const base = linked ? libraryItemFacts(linked) : null;
  // The row's own copy of the library's weapon data (itemRowData), else its link's; a row typed by hand, the damage in its notes.
  const ownWeapon = row.kind ? itemStructureOf({ kind: row.kind, name: row.name, subtype: row.subtype ?? null, damage: row.damage ?? null, properties: row.properties ?? [], armorClass: null, strengthReq: null, stealthDisadvantage: false }) : null;
  const typed = !row.kind && !linked ? /^(\d+d\d+(?:\s*[+-]\s*\d+)?)\s+([a-z]+)$/i.exec(DAMAGE.exec(row.notes ?? '')?.[0] ?? '') : null;
  const kind = row.kind ?? linked?.kind ?? (armor ? (armor.kind === 'shield' ? 'shield' : 'armor') : '');
  return {
    ...base,
    kind,
    subtype: row.subtype ?? base?.subtype,
    weaponCategory: ownWeapon?.weaponCategory ?? base?.weaponCategory,
    damageDice: ownWeapon?.damageDice ?? base?.damageDice ?? typed?.[1].replace(/\s+/g, ''),
    damageType: ownWeapon?.damageType ?? base?.damageType ?? (typed?.[2].toLowerCase() as DamageType | undefined),
    armor: armor ?? base?.armor,
    useRoll: row.useRoll,
    charges: chargesLine(row),
    attunement: row.attuned ? 'attuned' : row.requiresAttunement || base?.attunement ? 'needs' : null,
  };
}

/** An inventory row's meta line (mock itemvar 18): the key facts of its kind; the weight stays in the open row, it does not fit beside the slots at 360 px. */
export const inventoryParts = (row: FifthEditionInventoryItem, linked: ItemSummary | null): MetaPart[] => itemMeta(inventoryFacts(row, linked));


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

/** The library item's own data a row keeps (rules/fifthEdition.ts itemRowData, its effects); its kind is one the server's validators/items.ts allows. */
// An SRD wand or staff also takes its charges and per-charge roll by name (effects/chargedItems.ts), as a row the GM gives does (backend services/itemGive.ts).
export const libraryRowData = (item: ItemSummary) => ({ ...itemRowData(item), ...chargedItemFields({ name: item.name }), ...(item.effects?.length && { effects: item.effects, libraryEffects: true }) }) as Pick<FifthEditionInventoryItem, 'effects' | 'kind' | 'subtype' | 'damage' | 'properties' | 'bonus' | 'charges' | 'useRoll' | 'useRollPerCharge' | 'useRollType'>;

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

/**
 * Whether a row linked to the item goes by a name of its own: the player renamed it, or the DM named it for a player who does
 * not know what it is (backend services/itemSecrets.ts); the sheet cannot tell which. A row without the library's `kind` was
 * linked before rows kept it (2026-12-14), so it is no such item, and is treated as it always was.
 */
const ownNamed = (row: FifthEditionInventoryItem, item: Pick<ItemSummary, 'name'>): boolean => row.kind !== undefined && row.name !== item.name;

/** The spell picked onto a scroll (`scroll`) where the row's name does not say it: what the sheet and the print add beside the name. */
export const pickedScrollSpell = ({ name, subtype, charges, scroll }: FifthEditionInventoryItem): string | undefined => (
  scroll && scrollSpellOf({ name, subtype, charges })?.spell?.toLowerCase() !== scroll.spell.toLowerCase() ? scroll.spell : undefined
);

/** The inventory with one of the item added, ammunition sold by the bundle by the piece (rules/gearRules.ts inPieces): one more on the row already linked to it under its name, or a new row. More of an item is not cursed, and holds no spell picked for another scroll: a row with a curse or a picked spell takes none. */
export function withLibraryItem(inventory: readonly FifthEditionInventoryItem[], sold: ItemSummary): FifthEditionInventoryItem[] {
  const { item, pieces } = inPieces(sold);
  const root = item.baseItemId ?? item.id;
  // A magic variant the GM gave ("+2 Chain Mail", Adamantine Armor on a base) is another item than the plain one it links to.
  const at = inventory.findIndex((row) => row.libraryItemId === root && !row.libraryBonus && !row.libraryBaseItemId && !row.curse && !row.scroll && !ownNamed(row, item) && (pieces === 1 || row.name === item.name));
  if (at >= 0) return inventory.map((row, i) => (i === at ? { ...row, quantity: (row.quantity ?? 1) + pieces } : row));
  return [...inventory, { ...itemFields(item), quantity: pieces, notes: itemSummary(item), equipped: false, attuned: false }];
}

/** The row with the library's fields copied again; quantity, equipped, attuned, notes and a name of its own stay. */
export const appliedItem = (row: FifthEditionInventoryItem, sold: ItemSummary): FifthEditionInventoryItem => {
  // A row that holds the bundle itself ("Arrows (20)", added before rows held pieces) keeps the bundle's numbers.
  const item = row.name === sold.name ? sold : inPieces(sold).item;
  const fields = itemFields(item);
  // A magic variant (libraryBonus, libraryBaseItemId) keeps what makes it one: its name, price, weight and attunement are not the linked row's.
  const variant = row.libraryBonus || row.libraryBaseItemId
    ? { name: row.name, value: row.value, weight: row.weight, requiresAttunement: row.requiresAttunement, equippable: row.equippable, effects: row.effects, ...(row.armor && !fields.armor ? { armor: row.armor } : {}) }
    : {};
  // Effects that came with the item and that it no longer has are taken off: left out, the server would keep the row's (backend services/itemEffects.ts). Those set by hand stay.
  if (!fields.effects && row.libraryEffects && row.effects?.length && !('name' in variant)) fields.effects = [];
  // A magic bonus the player set stays theirs; else the library item's own (armorOf).
  return { ...row, ...fields, ...(fields.armor && row.armor?.bonus ? { armor: { ...fields.armor, bonus: row.armor.bonus } } : {}), ...(ownNamed(row, item) && { name: row.name }), ...variant };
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

/**
 * The spells with the library spell added, unprepared; a spell already linked is not added twice. It is the spell of
 * the character's one class (`sheet`) that has it on its list, or else on what a feature adds to it; several, or none, name no class.
 * `forClass`, where the picker asked for which class, stands.
 */
export function withLibrarySpell(spells: readonly FifthEditionSpell[], spell: SpellSummary & { forClass?: string }, sheet?: unknown): FifthEditionSpell[] {
  if (spells.some((row) => row.librarySpellId === spell.id)) return [...spells];
  const own = spell.forClass ?? listedClass(sheet, sheetClassLevels(sheet).map((c) => c.name), spell);
  return [...spells, { ...spellFields(spell), prepared: false, ...(own && { class: own }) }];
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
