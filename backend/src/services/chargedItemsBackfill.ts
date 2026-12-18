// Added for Mistwarden on 2026-12-14.
/**
 * Gives 5E inventory rows of an SRD wand or staff the charges and per-charge
 * roll its name has in utils/rules/effects/chargedItems.ts, where the row was
 * given or typed before rows kept them: without them the sheet's Spend
 * charges die never shows (frontend ChargeSpend).
 *
 * Only missing fields are filled (chargedItemFields), so a row whose charges
 * or roll were set by hand keeps them, and a second run writes nothing.
 */

import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { chargedItemFields } from '../utils/rules/effects/chargedItems';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The row with the table's fields it lacks; the row itself where its name is not in the table or nothing is missing. */
export function backfillChargedRow(row: Record<string, unknown>): Record<string, unknown> {
  const patch = chargedItemFields(row);
  return Object.keys(patch).length ? { ...row, ...patch } : row;
}

/** The sheet with its rows backfilled, and how many changed; the sheet itself where none did. */
export function backfillSheetCharges(data: unknown): { data: unknown; changed: number } {
  if (!isObject(data) || !Array.isArray(data.inventory)) return { data, changed: 0 };
  let changed = 0;
  const inventory = data.inventory.map((raw: unknown) => {
    if (!isObject(raw)) return raw;
    const row = backfillChargedRow(raw);
    if (row !== raw) changed++;
    return row;
  });
  return changed ? { data: { ...data, inventory }, changed } : { data, changed: 0 };
}

export interface ChargedBackfillCounts { characters: number; written: number; rows: number }

export async function backfillChargedItems({ dryRun = false } = {}): Promise<ChargedBackfillCounts> {
  const characters = await prisma.character.findMany({ where: { gameSystem: 'FIFTH_EDITION' }, select: { id: true, data: true } });
  const counts: ChargedBackfillCounts = { characters: characters.length, written: 0, rows: 0 };
  for (const character of characters) {
    const { data, changed } = backfillSheetCharges(character.data);
    if (!changed) continue;
    counts.written++;
    counts.rows += changed;
    if (!dryRun) await prisma.character.update({ where: { id: character.id }, data: { data: toJson(data) } });
  }
  return counts;
}
