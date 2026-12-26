// Added for Mistwarden on 2026-12-26.
/**
 * The loop of a backfill that rewrites stored 5E sheets (chargedItemsBackfill.ts,
 * inventoryLibraryBackfill.ts). A sheet is written whole, so it is read again
 * under its row's lock, as every writer of a sheet does: a save made while the
 * backfill runs stands.
 */

import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';

export interface SheetBackfillCounts { characters: number; written: number; rows: number }

/** Every 5E sheet `change` alters, written unless `dryRun`, counted with the inventory rows it says it changed. */
export async function backfillSheets(
  change: (data: unknown) => { data: unknown; changed: number },
  dryRun: boolean,
  characters?: Array<{ id: string; data: unknown }>,
): Promise<SheetBackfillCounts> {
  const sheets = characters ?? await prisma.character.findMany({ where: { gameSystem: 'FIFTH_EDITION' }, select: { id: true, data: true } });
  const counts: SheetBackfillCounts = { characters: sheets.length, written: 0, rows: 0 };
  for (const sheet of sheets) {
    let { changed } = change(sheet.data);
    if (changed && !dryRun) {
      changed = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${sheet.id} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: sheet.id }, select: { data: true } });
        const next = fresh ? change(fresh.data) : null;
        if (next?.changed) await tx.character.update({ where: { id: sheet.id }, data: { data: toJson(next.data) } });
        return next?.changed ?? 0;
      });
    }
    if (!changed) continue;
    counts.written++;
    counts.rows += changed;
  }
  return counts;
}
