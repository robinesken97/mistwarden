// Added for Mistwarden on 2026-12-14.
/**
 * Copies the Item Library's own data onto 5E inventory rows given before rows
 * kept it (rules/fifthEdition.ts itemRowData): kind, subtype, damage,
 * properties and a weapon's bonus, and an armor's stealth disadvantage. The
 * rules then read the item, not its name: equipment slots, two-handed and
 * versatile, weapon category, Stealth.
 *
 * A row is read from the library row it links to: the base for a variant or a
 * base-dependent entry (`libraryBaseItemId`, whose weapon and armor data are
 * the base's, as itemGive.ts dependentRowFrom copies them), else the row
 * applied, else the root. A link to no row (deleted) leaves the row alone.
 * Only missing fields are filled, so a second run writes nothing.
 */

import type { ItemTemplate } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { itemRowData } from '../utils/rules/fifthEdition';

type Template = Pick<ItemTemplate, 'id' | 'kind' | 'subtype' | 'damage' | 'properties' | 'bonus' | 'stealthDisadvantage'>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** The library ids a row is read from, first found wins: the base of a variant or dependent entry, the row applied, the root. */
const sourceIds = (row: Record<string, unknown>): string[] =>
  [idOf(row.libraryBaseItemId), idOf(row.libraryAppliedId), idOf(row.libraryItemId)].filter((id): id is string => !!id);

/** The row with the library's data it lacks; the row itself where nothing is missing or its link finds no row. */
export function backfillInventoryRow(row: Record<string, unknown>, templates: ReadonlyMap<string, Template>): Record<string, unknown> {
  const template = sourceIds(row).map((id) => templates.get(id)).find((t) => t !== undefined);
  if (!template) return row;
  const patch: Record<string, unknown> = {};
  if (typeof row.kind !== 'string') {
    Object.assign(patch, itemRowData(template));
    // A "+N" weapon variant's bonus is its own, not its base's.
    if (typeof row.libraryBonus === 'number' && !row.armor && template.kind !== 'armor' && template.kind !== 'shield') patch.bonus = row.libraryBonus;
  }
  // SRD 5.1, Mithral Armor: no disadvantage on Stealth, whatever its base.
  const armor = row.armor;
  if (isObject(armor) && template.stealthDisadvantage && armor.stealthDisadvantage !== true && !/\bmithral\b/i.test(String(row.name ?? ''))) {
    patch.armor = { ...armor, stealthDisadvantage: true };
  }
  return Object.keys(patch).length ? { ...row, ...patch } : row;
}

/** The sheet with its inventory rows backfilled, and how many changed; the sheet itself where none did. */
export function backfillSheetInventory(data: unknown, templates: ReadonlyMap<string, Template>): { data: unknown; changed: number } {
  if (!isObject(data) || !Array.isArray(data.inventory)) return { data, changed: 0 };
  let changed = 0;
  const inventory = data.inventory.map((raw: unknown) => {
    if (!isObject(raw)) return raw;
    const row = backfillInventoryRow(raw, templates);
    if (row !== raw) changed++;
    return row;
  });
  return changed ? { data: { ...data, inventory }, changed } : { data, changed: 0 };
}

export interface InventoryBackfillCounts { characters: number; written: number; rows: number }

export async function backfillInventoryLibraryData({ dryRun = false } = {}): Promise<InventoryBackfillCounts> {
  const characters = await prisma.character.findMany({ where: { gameSystem: 'FIFTH_EDITION' }, select: { id: true, data: true } });
  const ids = [...new Set(characters.flatMap((c) => (isObject(c.data) && Array.isArray(c.data.inventory) ? c.data.inventory.flatMap((r: unknown) => (isObject(r) ? sourceIds(r) : [])) : [])))];
  const rows = await prisma.itemTemplate.findMany({
    where: { id: { in: ids } },
    select: { id: true, kind: true, subtype: true, damage: true, properties: true, bonus: true, stealthDisadvantage: true },
  });
  const templates = new Map(rows.map((t) => [t.id, t]));
  const counts: InventoryBackfillCounts = { characters: characters.length, written: 0, rows: 0 };
  for (const character of characters) {
    const { data, changed } = backfillSheetInventory(character.data, templates);
    if (!changed) continue;
    counts.written++;
    counts.rows += changed;
    if (!dryRun) await prisma.character.update({ where: { id: character.id }, data: { data: toJson(data) } });
  }
  return counts;
}
