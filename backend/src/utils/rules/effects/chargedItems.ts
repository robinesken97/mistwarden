// Added for Mistwarden on 2026-12-14. Duplicated directory: see model.ts.
/**
 * SRD 5.1 wands and staffs with charges, as a 5E inventory row keeps them:
 * the charges (how many, regained at dawn by `rechargeRoll`), and for an item
 * whose one spell grows with each charge spent, what one charge rolls
 * (`useRoll`), what each charge past the first adds (`useRollPerCharge`, the
 * spell cast one slot level higher) and its damage type. The Item Library
 * keeps no charges, so a row is given these by the item's name
 * (services/itemGive.ts) and older rows are backfilled
 * (scripts/backfillChargedItems.ts). The sheet's Spend charges die reads them
 * (frontend ChargeSpend, sheetMechanics chargedUseRoll).
 *
 * shortcut: Staff of Healing's Cure Wounds adds the spellcasting ability modifier, which the row cannot know; the roll is the dice, the modifier is added by hand.
 * A staff whose spells cost different charges (Staff of Fire) has its charges here and no roll: one row holds one roll.
 * Its spells, and every listed item's, are in rules/itemUse.ts (SRD_ITEM_SPELLS), which spends these charges.
 */

import type { DamageType } from './model';

export interface ChargedItem {
  charges: { max: number; recharge: 'dawn'; rechargeRoll: string };
  useRoll?: string;
  useRollPerCharge?: string;
  useRollType?: DamageType;
}

/** What a row takes from the table: its charges with none spent, and the roll. */
export interface ChargedRowFields { charges?: ChargedItem['charges'] & { used: number }; useRoll?: string; useRollPerCharge?: string; useRollType?: DamageType }

/** By name, lower case. */
export const SRD_CHARGED_ITEMS: Readonly<Record<string, ChargedItem>> = {
  // Magic Missile, 1st level for 1 charge: three darts of 1d4 + 1 force; one more dart for each charge past the first.
  'wand of magic missiles': { charges: { max: 7, recharge: 'dawn', rechargeRoll: '1d6+1' }, useRoll: '3d4+3', useRollPerCharge: '1d4+1', useRollType: 'force' },
  // Fireball, 3rd level for 1 charge: 8d6 fire (save DC 15); 1d6 more for each charge past the first.
  'wand of fireballs': { charges: { max: 7, recharge: 'dawn', rechargeRoll: '1d6+1' }, useRoll: '8d6', useRollPerCharge: '1d6', useRollType: 'fire' },
  // Lightning Bolt, 3rd level for 1 charge: 8d6 lightning (save DC 15); 1d6 more for each charge past the first.
  'wand of lightning bolts': { charges: { max: 7, recharge: 'dawn', rechargeRoll: '1d6+1' }, useRoll: '8d6', useRollPerCharge: '1d6', useRollType: 'lightning' },
  // Cure Wounds, 1 charge per spell level: 1d8 a level, plus the spellcasting ability modifier (added by hand).
  'staff of healing': { charges: { max: 10, recharge: 'dawn', rechargeRoll: '1d6+4' }, useRoll: '1d8', useRollPerCharge: '1d8' },
  // Charges only: one use is one charge, with nothing to roll.
  'wand of web': { charges: { max: 7, recharge: 'dawn', rechargeRoll: '1d6+1' } },
  'wand of paralysis': { charges: { max: 7, recharge: 'dawn', rechargeRoll: '1d6+1' } },
  'wand of magic detection': { charges: { max: 3, recharge: 'dawn', rechargeRoll: '1d3' } },
  'wand of secrets': { charges: { max: 3, recharge: 'dawn', rechargeRoll: '1d3' } },
  // Mistwarden (2026-12-18, C4): charges only; their spells are in rules/itemUse.ts.
  'wand of polymorph': { charges: { max: 7, recharge: 'dawn', rechargeRoll: '1d6+1' } },
  'wand of binding': { charges: { max: 7, recharge: 'dawn', rechargeRoll: '1d6+1' } },
  'staff of fire': { charges: { max: 10, recharge: 'dawn', rechargeRoll: '1d6+4' } },
  'staff of frost': { charges: { max: 10, recharge: 'dawn', rechargeRoll: '1d6+4' } },
  'staff of charming': { charges: { max: 10, recharge: 'dawn', rechargeRoll: '1d8+2' } },
  'staff of swarming insects': { charges: { max: 10, recharge: 'dawn', rechargeRoll: '1d6+4' } },
  'staff of the woodlands': { charges: { max: 10, recharge: 'dawn', rechargeRoll: '1d6+4' } },
  'staff of power': { charges: { max: 20, recharge: 'dawn', rechargeRoll: '2d8+4' } },
  'staff of the magi': { charges: { max: 50, recharge: 'dawn', rechargeRoll: '4d6+2' } },
};

/** SRD 5.1 healing potions, by name: what drinking one rolls. They have no charges; a row takes the roll as it does a wand's. */
export const SRD_POTION_ROLLS: Readonly<Record<string, string>> = {
  'potion of healing': '2d4+2', 'potion of greater healing': '4d4+4', 'potion of superior healing': '8d4+8', 'potion of supreme healing': '10d4+20',
};

/** The SRD charges and roll of an item by its name, or undefined for one not in the table. */
export const srdChargedItem = (name: string): ChargedItem | undefined => SRD_CHARGED_ITEMS[name.trim().toLowerCase()];

/**
 * The fields a 5E inventory row takes from the table: all of them for a new row; for a stored row only those it
 * lacks, so a row whose charges were changed by hand keeps them (and its charges spent). Empty where the name is
 * in neither table or nothing is missing.
 */
export function chargedItemFields(row: { name?: unknown; charges?: unknown; useRoll?: unknown; useRollPerCharge?: unknown; useRollType?: unknown }): ChargedRowFields {
  const item = typeof row.name === 'string' ? srdChargedItem(row.name) : undefined;
  if (!item) {
    const potion = typeof row.name === 'string' ? SRD_POTION_ROLLS[row.name.trim().toLowerCase()] : undefined;
    return potion && row.useRoll == null ? { useRoll: potion } : {};
  }
  const out: ChargedRowFields = {};
  if (row.charges == null) out.charges = { ...item.charges, used: 0 };
  // The per-charge roll goes with the base roll: a row with a roll of its own keeps it, and takes no per-charge roll meant for another.
  if (row.useRoll == null && item.useRoll) {
    out.useRoll = item.useRoll;
    if (row.useRollPerCharge == null && item.useRollPerCharge) out.useRollPerCharge = item.useRollPerCharge;
    if (row.useRollType == null && item.useRollType) out.useRollType = item.useRollType;
  } else if (row.useRoll === item.useRoll) {
    if (row.useRollPerCharge == null && item.useRollPerCharge) out.useRollPerCharge = item.useRollPerCharge;
    if (row.useRollType == null && item.useRollType) out.useRollType = item.useRollType;
  }
  return out;
}
