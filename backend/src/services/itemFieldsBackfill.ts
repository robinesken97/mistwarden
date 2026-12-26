// Added for Mistwarden on 2026-12-14.
/**
 * Fills the item editor's structured columns of items stored before they
 * existed (material, weapon category and range, damage dice and type, hands,
 * armor category and base AC, a shield's AC), read from each item's text
 * fields (utils/rules/effects/itemFields.ts itemStructureOf). Only empty
 * columns are written (null, or material "none"), so a value given or filled
 * before is kept and a second run writes nothing. The text fields and
 * updatedAt are kept: nothing a sheet copies changed.
 */

import { prisma } from '../config/database';
import { EMPTY_STRUCTURE, itemStructureOf, type ItemStructure, type ItemText } from '../utils/rules/effects/itemFields';

export interface ItemFieldsCounts {
  total: number;
  /** Items this run wrote (or would, in a dry run). */
  written: number;
}

type StoredStructure = { [K in keyof ItemStructure]: unknown };

/** The structured columns an item's text gives that it does not hold yet. */
export function missingItemFields(row: ItemText & StoredStructure): Partial<ItemStructure> {
  const read = itemStructureOf(row);
  const patch: Partial<ItemStructure> = {};
  for (const key of Object.keys(EMPTY_STRUCTURE) as Array<keyof ItemStructure>) {
    const empty = row[key] === null || row[key] === undefined || row[key] === EMPTY_STRUCTURE[key];
    if (empty && read[key] !== EMPTY_STRUCTURE[key]) (patch as Record<string, unknown>)[key] = read[key];
  }
  return patch;
}

/** Counts by source tag: "srd", "custom", "custom:<tag>". */
export async function backfillItemFields({ dryRun = false } = {}): Promise<Record<string, ItemFieldsCounts>> {
  const rows = await prisma.itemTemplate.findMany({
    select: {
      id: true, source: true, updatedAt: true, name: true, kind: true, subtype: true, damage: true, properties: true, armorClass: true, strengthReq: true, stealthDisadvantage: true,
      material: true, weaponCategory: true, weaponRange: true, rangeNormal: true, rangeLong: true, damageDice: true, damageType: true,
      hands: true, versatileDie: true, armorCategory: true, baseAc: true, shieldAc: true,
    },
    orderBy: [{ source: 'asc' }, { name: 'asc' }],
  });
  const counts: Record<string, ItemFieldsCounts> = {};
  for (const row of rows) {
    const patch = missingItemFields(row);
    const c = (counts[row.source] ??= { total: 0, written: 0 });
    c.total++;
    if (Object.keys(patch).length === 0) continue;
    // Only the row as read: one edited meanwhile is left to the next run, and not counted.
    if (!dryRun && (await prisma.itemTemplate.updateMany({ where: { id: row.id, updatedAt: row.updatedAt }, data: { ...patch, updatedAt: row.updatedAt } })).count === 0) continue;
    c.written++;
  }
  return counts;
}
