// Added for Mistwarden on 2026-12-14. Duplicated directory: see model.ts.
/**
 * Magic variants of a mundane Item Library row, as the GM gives them
 * (services/itemGive.ts): "+2 Chain Mail" from Chain Mail and a bonus, and
 * the SRD 5.1 entries that stand for a whole family of such items.
 *
 * A generic family entry is one of the four SRD 5.1 rows "Armor, +1, +2, or
 * +3", "Weapon, +1, +2, or +3", "Shield, +1, +2, or +3" (in the SRD it is
 * "+1, +2, or +3 Shield"; both orders count) and "Ammunition, +1, +2, or +3".
 * It is no item of its own: the list leaves it out, and it is given only
 * with a base item. Its type line names the rarity per bonus ("uncommon
 * (+1), rare (+2), or very rare (+3)"; the Markdown import keeps that text
 * in the subtype and stores the rarity as varies), and its cost, where the
 * library sets one, is the variant's price.
 *
 * A base-dependent entry (Adamantine Armor, Armor of Resistance, a Flame
 * Tongue's "Weapon (any sword)") is a magic armor or weapon row with no
 * stats of its own: it is given on a base item, with no bonus.
 */

import { magicNameBonus } from './attacks';

export type ItemFamily = 'armor' | 'weapon' | 'shield' | 'ammunition';

/** The bonuses a variant may have. */
export const VARIANT_BONUSES = [1, 2, 3] as const;
export type VariantBonus = (typeof VARIANT_BONUSES)[number];

const RARITY_WORDS = ['very rare', 'uncommon', 'common', 'rare', 'legendary', 'artifact'] as const;

/** What the variant code reads of an Item Library row (ItemTemplate in schema.prisma). */
export interface VariantSource {
  name: string;
  kind: string;
  subtype: string | null;
  rarity?: string | null;
  armorClass?: string | null;
  damage?: string | null;
}

/** The generic family a row's name names, or null: "Armor, +1, +2, or +3" → armor; "Wand of the War Mage, +1, +2, or +3" → null. */
export function itemFamilyOf(name: string): ItemFamily | null {
  // magicNameBonus reads a name with more than one "+N" as a family; it gives 0 for those.
  if ((name.match(/\+[1-3]\b/g) ?? []).length < 2 || magicNameBonus(name) !== 0) return null;
  const plain = name.replace(/\+[1-3]\b/g, '').replace(/\bor\b/gi, '').replace(/[,\s]+/g, ' ').trim().toLowerCase();
  return (['armor', 'weapon', 'shield', 'ammunition'] as const).find((f) => plain === f) ?? null;
}

/** Whether a row is a generic family entry, which the library list and a plain give leave out. */
export const isItemFamily = (name: string): boolean => itemFamilyOf(name) !== null;

/** A row of ammunition: the SRD's Arrows, Crossbow bolts, Sling bullets and Blowgun needles, or any row whose subtype says so. */
export function isAmmunition(item: Pick<VariantSource, 'name' | 'kind' | 'subtype'>): boolean {
  if (item.kind !== 'gear' && item.kind !== 'weapon') return false;
  return /\bammunition\b/i.test(item.subtype ?? '') || /^(arrows?|crossbow bolts?|sling bullets?|blowgun needles?)\b/i.test(item.name.trim());
}

/** Magic ammunition with no stats of its own (Arrow of Slaying, "Weapon (arrow)"): it stands on arrows. */
const isArrowEntry = (item: VariantSource): boolean => item.kind === 'weapon' && !item.damage?.trim() && detailOf(item.subtype) === 'arrow';

/** A magic shield, which takes no bonus: it has a rarity, or a magic item's type line. */
const isMagicShield = (item: VariantSource): boolean => !!item.rarity || /^armor \(shield\)/i.test(item.subtype?.trim() ?? '');

/** The family a mundane base row takes a bonus from, or null for a row that takes none. Armor must have an AC the sheet reads. */
export function familyOfBase(item: VariantSource): ItemFamily | null {
  if (magicNameBonus(item.name) !== 0 || isItemFamily(item.name) || isArrowEntry(item)) return null;
  if (isAmmunition(item)) return 'ammunition';
  if (item.kind === 'shield') return !isMagicShield(item) && /^\+\d$/.test(item.armorClass?.trim() ?? '') ? 'shield' : null;
  if (item.kind === 'armor') return /^(light|medium|heavy) armor$/i.test(item.subtype?.trim() ?? '') && !!item.armorClass?.trim() ? 'armor' : null;
  if (item.kind === 'weapon') return item.damage?.trim() ? 'weapon' : null;
  return null;
}

/**
 * Whether a row is a base-dependent magic entry: armor or a weapon, no
 * family, no bonus in its name, and none of the stats a base gives (an
 * armor's AC, a weapon's damage).
 */
export function isBaseDependent(item: VariantSource): boolean {
  if (isItemFamily(item.name) || magicNameBonus(item.name) !== 0) return false;
  if (item.kind === 'armor') return !item.armorClass?.trim();
  if (item.kind === 'weapon') return !item.damage?.trim();
  return false;
}

/** The detail of a type-line subtype: "Armor (medium or heavy, but not hide)" → "medium or heavy, but not hide". */
const detailOf = (subtype: string | null): string => /\(([^)]*)\)/.exec(subtype ?? '')?.[1]?.toLowerCase() ?? '';

/**
 * Whether a base-dependent entry may stand on this base: of its kind, and
 * for armor of a weight class its subtype names ("medium or heavy") and not
 * one it rules out ("but not hide"). A weapon entry's "any sword" is not
 * read: the GM picks the base.
 */
export function baseFits(entry: VariantSource, base: VariantSource): boolean {
  if (isArrowEntry(entry)) return familyOfBase(base) === 'ammunition' && /^arrows?\b/i.test(base.name.trim());
  if (entry.kind === 'weapon') return familyOfBase(base) === 'weapon';
  if (entry.kind !== 'armor' || familyOfBase(base) !== 'armor') return false;
  const detail = detailOf(entry.subtype);
  const weight = /^(light|medium|heavy) armor$/i.exec(base.subtype?.trim() ?? '')?.[1].toLowerCase() ?? '';
  const named = (['light', 'medium', 'heavy'] as const).filter((w) => new RegExp(`\\b${w}\\b`).test(detail));
  if (named.length && !named.includes(weight as 'light')) return false;
  const not = /\bbut not ([a-z ,]+)$/.exec(detail)?.[1];
  return !(not && not.split(/,|\bor\b/).map((s) => s.trim()).filter(Boolean).some((n) => base.name.toLowerCase().startsWith(n)));
}

/**
 * The rarity a family row names for a bonus: "rare" for +2 in "uncommon
 * (+1), rare (+2), or very rare (+3)", read from its subtype (where the
 * import keeps the book's rarities) and its rarity. A family row with one
 * rarity of its own (not varies) gives that for every bonus. Null where
 * neither names one.
 */
export function familyRarity(family: Pick<VariantSource, 'subtype' | 'rarity'>, bonus: number): string | null {
  const own = family.rarity?.trim().toLowerCase();
  if (own && own !== 'varies' && (RARITY_WORDS as readonly string[]).includes(own)) return own;
  const text = `${family.subtype ?? ''} ${family.rarity ?? ''}`.toLowerCase();
  const m = new RegExp(`\\b(${RARITY_WORDS.join('|')})\\s*\\(\\s*\\+${bonus}\\s*\\)`).exec(text);
  return m ? m[1] : null;
}

/** "+2 Chain Mail": the name of a base row's variant. */
export const variantName = (baseName: string, bonus: number): string => `+${bonus} ${baseName.trim()}`;

/** "Adamantine Armor (Chain Mail)": the name of a base-dependent entry given on a base. */
export const dependentName = (entryName: string, baseName: string): string => `${entryName.trim()} (${baseName.trim()})`;
