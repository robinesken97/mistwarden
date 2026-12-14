/**
 * Whether a character is proficient with what they equip (SRD 5.1, "Armor"
 * and "Weapons"). Only ever a warning ("Fine if your GM allows it"): the
 * equip goes through. Read from the sheet's Armor and Weapons proficiency
 * text, free text matched case-insensitively and singular or plural:
 * "Light armor", "Medium armor", "Heavy armor", "Shields", "Simple weapons",
 * "Martial weapons", or an item by name ("Daggers", "Light crossbows").
 * Where the text is blank the sheet has no proficiencies filled in and
 * nothing is said. An armor's kind comes from its `armor` data, the library or
 * the SRD table; a weapon's category from the library's subtype, the row's own
 * (copied from the library, rules/fifthEdition.ts itemRowData) or the SRD
 * table by name; an item of neither is not checked.
 *
 * Worn armor without proficiency is applied, not only shown (Mistwarden,
 * 2026-12-14): its roll disadvantages are effect modifiers (effects/evaluate.ts
 * armorRollModifiers) and it blocks casting (fifthEdition.ts unproficientArmor).
 */

import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { armorOf, armorProficient, proficiencyItemName, proficiencyWords, srdArmorByName } from '@/utils/rules/fifthEdition';

const SIMPLE = ['club', 'dagger', 'greatclub', 'handaxe', 'javelin', 'light hammer', 'mace', 'quarterstaff', 'sickle', 'spear', 'light crossbow', 'dart', 'shortbow', 'sling'];
const MARTIAL = ['battleaxe', 'flail', 'glaive', 'greataxe', 'greatsword', 'halberd', 'lance', 'longsword', 'maul', 'morningstar', 'pike', 'rapier', 'scimitar', 'shortsword', 'trident', 'war pick', 'warhammer', 'whip', 'blowgun', 'hand crossbow', 'heavy crossbow', 'longbow', 'net'];

export interface EquipProficiency {
  what: 'armor' | 'weapon';
  /** "heavy armor", "martial weapon": what the character lacks when `proficient` is false. */
  category: string;
  proficient: boolean;
  /** The SRD's effect of wearing or wielding it without proficiency, for the row's details. */
  effect: string;
}

export const ARMOR_EFFECT = 'Without armor proficiency: disadvantage on Strength and Dexterity checks, saves and attacks, and no spellcasting.';
export const WEAPON_EFFECT = 'Without weapon proficiency: no proficiency bonus on its attacks.';

export function equipProficiency(
  row: Pick<FifthEditionInventoryItem, 'name' | 'armor' | 'kind' | 'subtype'>,
  linked: ItemSummary | null | undefined,
  text: { armor: string; weapons: string },
): EquipProficiency | null {
  const name = proficiencyItemName(row.name);
  const kind = row.armor?.kind ?? (linked ? armorOf(linked)?.kind : undefined) ?? srdArmorByName(row.name)?.kind;
  if (kind) {
    const proficient = armorProficient(kind, row.name, text.armor);
    if (proficient === null) return null;
    return { what: 'armor', category: kind === 'shield' ? 'shield' : `${kind} armor`, proficient, effect: ARMOR_EFFECT };
  }
  // The one that names a category: a base-dependent weapon links to its entry ("Weapon (any sword)"), its row keeps the base's.
  const subtype = [linked?.kind === 'weapon' ? linked.subtype : null, row.kind === 'weapon' ? row.subtype : null]
    .map((s) => (s ?? '').toLowerCase()).find((s) => /\b(simple|martial)\b/.test(s)) ?? '';
  const category = subtype.includes('martial') ? 'martial' : subtype.includes('simple') ? 'simple' : MARTIAL.includes(name) ? 'martial' : SIMPLE.includes(name) ? 'simple' : null;
  if (!category) return null;
  if (!text.weapons.trim()) return null;
  const have = proficiencyWords(text.weapons);
  const proficient = have.some((t) => t === `${category} weapon` || t === category || t === 'all weapon' || t === 'weapon' || t === name);
  return { what: 'weapon', category: `${category} weapon`, proficient, effect: WEAPON_EFFECT };
}
