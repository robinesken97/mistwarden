// ============================================
// The Item Library, as the server sends it (backend/src/routes/campaignItems.ts
// and services/itemLinks.ts).
// ============================================

import type { DmOnlyMark } from '@/types/dmOnly';
import type { GameSystem } from '@/types';
import type { Effect } from '@/utils/rules/effects/model';
import type { ItemStructure } from '@/utils/rules/effects/itemFields';

/**
 * An item as a campaign's list sends it: every field but the description. The
 * item editor's structured fields (ItemStructure: material, weapon, armor and
 * shield) come with the text fields the server writes from them.
 */
export interface ItemSummary extends ItemStructure, DmOnlyMark {
  id: string;
  name: string;
  /** "custom:<tag>" for one imported from Markdown (and an override of one), "custom" for every other. */
  source: string;
  gameSystem: GameSystem | null;
  /** Null for the server's item, the campaign's id for its own. */
  campaignId: string | null;
  /** weapon, armor, shield, gear, tool, mount, vehicle, trade, wondrous, potion, ring, rod, scroll, staff, wand */
  kind: string;
  subtype: string | null;
  /** common … artifact, or varies; null for a mundane item. */
  rarity: string | null;
  requiresAttunement: boolean;
  attunementNote: string | null;
  /** In copper pieces; a 5E sheet's value is gp (costCp / 100). */
  costCp: number | null;
  weightLb: number | null;
  damage: string | null;
  properties: string[];
  armorClass: string | null;
  strengthReq: number | null;
  /** A magic item's bonus, -5 to +5 ("+1 Longsword"); null for none or not known. */
  bonus: number | null;
  stealthDisadvantage: boolean;
  hidden: boolean;
  /** What it does while in use, as a sheet's inventory row holds it; null or absent for nothing of its own. */
  effects?: Effect[] | null;
  /** The server item this campaign item overrides in the campaign. */
  baseItemId: string | null;
  updatedAt: string;
  /**
   * A generic family entry ("Armor, +1, +2, or +3"), worked out from the name
   * on the server: the list leaves these out, and one is given only on a base
   * item (api.giveItem's baseItemId). Absent on rows not read from the server.
   */
  family?: boolean;
  /** Gear or a tool another listed entry of its name stands for, by that one's id: lists leave it out, a sheet's link still finds it. */
  sameAs?: string;
}

/** One item in full. */
export interface ItemTemplate extends ItemSummary {
  /** Null for an imported item read by anyone but the GM or an administrator. */
  description: string | null;
}

/** What a campaign's GM writes in Library › Items; the server's validators/items.ts checks it and writes the text fields from the structure. */
export interface ItemInput extends ItemStructure {
  name: string;
  kind: string;
  rarity: string | null;
  /** The magic bonus (Base: null). */
  bonus: number | null;
  /** The weapon property pills, and any other entry the item had. */
  properties: string[];
  strengthReq: number | null;
  stealthDisadvantage: boolean;
  requiresAttunement: boolean;
  attunementNote: string | null;
  costCp: number | null;
  weightLb: number | null;
  description: string;
  hidden: boolean;
  /** All of them; an empty list for none. */
  effects: Effect[];
}

/** As the server's validators/items.ts lists them. */
export const ITEM_KINDS = [
  'weapon', 'armor', 'shield', 'gear', 'tool', 'mount', 'vehicle', 'trade',
  'wondrous', 'potion', 'ring', 'rod', 'scroll', 'staff', 'wand',
] as const;
export const ITEM_RARITIES = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact', 'varies'] as const;
