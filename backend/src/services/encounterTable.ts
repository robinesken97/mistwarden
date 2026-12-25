// Added for Mistwarden on 2026-12-26.
/** The instance's one encounter table: read, replaced as a whole, deleted (routes/admin.ts). */

import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { EncounterTableSchema, type EncounterTableData } from '../validators/encounter';

/** What a rating and a delete answer without a table. */
export const NO_ENCOUNTER_TABLE = 'No encounter table is stored';

const ROW = { id: 'instance' } as const;

export interface StoredEncounterTable { table: EncounterTableData; updatedAt: Date }

/** The stored table; null where there is none, or one that no longer reads. */
export async function readEncounterTable(): Promise<StoredEncounterTable | null> {
  const row = await prisma.encounterTable.findUnique({ where: ROW });
  const parsed = row && EncounterTableSchema.safeParse(row.table);
  return parsed?.success ? { table: parsed.data, updatedAt: row!.updatedAt } : null;
}

export async function storeEncounterTable(table: EncounterTableData): Promise<StoredEncounterTable> {
  const row = await prisma.encounterTable.upsert({ where: ROW, create: { ...ROW, table: toJson(table) }, update: { table: toJson(table) } });
  return { table, updatedAt: row.updatedAt };
}

/** Whether there was one to delete. */
export async function deleteEncounterTable(): Promise<boolean> {
  return (await prisma.encounterTable.deleteMany({ where: ROW })).count > 0;
}
