/**
 * Whether a character is proficient with what they equip (SRD 5.1, "Armor"
 * and "Weapons"). Only ever a warning ("Fine if your GM allows it"): the
 * equip goes through. Read from the sheet's Armor and Weapons proficiency
 * text, free text matched case-insensitively and singular or plural:
 * "Light armor", "Medium armor", "Heavy armor", "Shields", "Simple weapons",
 * "Martial weapons", or an item by name ("Daggers", "Light crossbows").
 * Where the text is blank the sheet has no proficiencies filled in and
 * nothing is said. An armor's kind comes from its `armor` data, the library or
 * the SRD table; a weapon's category from the library's subtype or the SRD
 * table by name; an item of neither is not checked.
 */

import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { armorOf, srdArmorByName } from '@/utils/rules/fifthEdition';

const SIMPLE = ['club', 'dagger', 'greatclub', 'handaxe', 'javelin', 'light hammer', 'mace', 'quarterstaff', 'sickle', 'spear', 'light crossbow', 'dart', 'shortbow', 'sling'];
const MARTIAL = ['battleaxe', 'flail', 'glaive', 'greataxe', 'greatsword', 'halberd', 'lance', 'longsword', 'maul', 'morningstar', 'pike', 'rapier', 'scimitar', 'shortsword', 'trident', 'war pick', 'warhammer', 'whip', 'blowgun', 'hand crossbow', 'heavy crossbow', 'longbow', 'net'];

export interface EquipProficiency {
  what: 'armor' | 'weapon';
  /** "heavy armor", "martial weapon": what the character lacks when `proficient` is false. */
  category: string;
  proficient: boolean;
  /** The SRD's effect of wearing or wielding it without proficiency, for the row's details. Shown, never applied. */
  effect: string;
}

export const ARMOR_EFFECT = 'Without armor proficiency: disadvantage on Strength and Dexterity checks, saves and attacks, and no spellcasting.';
export const WEAPON_EFFECT = 'Without weapon proficiency: no proficiency bonus on its attacks.';

/** "Light Armour", "daggers" → "light armor", "dagger": lower case, the American spelling, singular. */
const plain = (text: string) => text.trim().toLowerCase().replace(/armour/g, 'armor').replace(/\s+/g, ' ').replace(/([a-z])s$/, '$1');
const tokens = (text: string) => text.split(/[,;/\n]|\band\b/i).map(plain).filter(Boolean);
/** The item's name as the table lists it: "+1 Longsword", "Longswords" → "longsword". */
const baseName = (name: string) => plain(name.replace(/^\s*(an?|the)\s+/i, '').replace(/^\+\d+\s*/, ''));

export function equipProficiency(
  row: Pick<FifthEditionInventoryItem, 'name' | 'armor'>,
  linked: ItemSummary | null | undefined,
  text: { armor: string; weapons: string },
): EquipProficiency | null {
  const name = baseName(row.name);
  const kind = row.armor?.kind ?? (linked ? armorOf(linked)?.kind : undefined) ?? srdArmorByName(row.name)?.kind;
  if (kind) {
    if (!text.armor.trim()) return null;
    const have = tokens(text.armor);
    const category = kind === 'shield' ? 'shield' : `${kind} armor`;
    const proficient = have.some((t) => t === category || t === 'all armor' || t === 'armor' || t === name || (kind === 'shield' && t === 'shields'));
    return { what: 'armor', category, proficient, effect: ARMOR_EFFECT };
  }
  const subtype = (linked?.kind === 'weapon' ? linked.subtype ?? '' : '').toLowerCase();
  const category = subtype.includes('martial') ? 'martial' : subtype.includes('simple') ? 'simple' : MARTIAL.includes(name) ? 'martial' : SIMPLE.includes(name) ? 'simple' : null;
  if (!category) return null;
  if (!text.weapons.trim()) return null;
  const have = tokens(text.weapons);
  const proficient = have.some((t) => t === `${category} weapon` || t === category || t === 'all weapon' || t === 'weapon' || t === name);
  return { what: 'weapon', category: `${category} weapon`, proficient, effect: WEAPON_EFFECT };
}
