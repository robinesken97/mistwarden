/**
 * The instance's imported items: read from Markdown (itemMarkdown.ts),
 * stored with no campaign under a source tag the administrator gives, as
 * `custom:<tag>`, as spellImport.ts does spells. Every campaign lists them;
 * a player is told everything but the description (libraryText.ts). They
 * cannot be edited, only imported again; a campaign changes one by its
 * override, which deleting the import leaves in place.
 *
 * An item is the same one again where its tag and its name, case and
 * punctuation aside, are: importing a file twice updates the items in place,
 * keeping their ids, and leaves one whose content is unchanged untouched, so
 * its updatedAt says when the library last changed it. Since 2026-12-18
 * (Mistwarden) one whose content differs is only overwritten with
 * replaceExisting; without it, it is reported kept and left as stored.
 */

import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { issueMessages } from '../validators/issueMessages';
import { ImportMarkdownSchema, SourceTagSchema, importSource, storedUnder, type ImportOutcome } from './creatureImport';
import { recordLibrarySource, forgetEmptySource } from './librarySources';
import { normaliseCreatureName as normaliseName } from './statblockMarkdown';
import { readItemMarkdown, type ItemBlockRow } from './itemMarkdown';
import { sameFields } from '../utils/sameFields';

const ImportItemMarkdownSchema = ImportMarkdownSchema.omit({ onlyUnderHeading: true }).extend({
  // Headings where an item's text ends: a section of rules after the last item of a list.
  stopAtHeadings: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
}).strict();
const IMPORT_WRITE_TIMEOUT_MS = 120_000;
/** Held while items are imported, by every import in every process. */
export const ITEM_IMPORT_LOCK_KEY = 703_118_2028;

type ReportRow =
  | { line: number; name: string; status: 'imported' | 'updated' | 'unchanged' | 'kept'; warnings: string[] }
  | { line: number; name: string; status: 'skipped'; reason: string }
  | { line: number; name: string; status: 'error'; errors: string[]; warnings: string[] };

const refused = (message: string): ImportOutcome => ({ status: 400, body: { error: 'Validation Error', message } });

/** Read a file's items and, unless it is a dry run, store them under the tag. */
export async function importItemMarkdown(input: unknown): Promise<ImportOutcome> {
  const parsed = ImportItemMarkdownSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { markdown, sourceTag, edition, name, dmOnly, stopAtHeadings, dryRun = false, replaceExisting = false } = parsed.data;
  const read = readItemMarkdown(markdown, { stopAtHeadings });
  const source = importSource(sourceTag);

  const run = async (db: Prisma.TransactionClient): Promise<ReportRow[]> => {
    const existing = await db.itemTemplate.findMany({ where: { source, campaignId: null } });
    const byName = new Map(existing.map((e) => [normaliseName(e.name), e]));
    const seen = new Set<string>();
    const rows: ReportRow[] = [];
    const toCreate: Prisma.ItemTemplateCreateManyInput[] = [];
    for (const row of read) {
      if (row.status !== 'item') {
        rows.push(row.status === 'skipped'
          ? { line: row.line, name: row.name, status: 'skipped', reason: row.reason }
          : { line: row.line, name: row.name, status: 'error', errors: row.errors, warnings: row.warnings });
        continue;
      }
      rows.push(await place(db, row, source, byName, seen, dryRun, replaceExisting, toCreate));
    }
    if (!dryRun && toCreate.length) await db.itemTemplate.createMany({ data: toCreate });
    return rows;
  };

  // One import at a time, in every process: two at once could both add an item.
  const rows = dryRun
    ? await run(prisma)
    : await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ITEM_IMPORT_LOCK_KEY})`;
      const rows = await run(tx);
      if (rows.some(storedUnder)) await recordLibrarySource(tx, source, edition, { name, dmOnly });
      return rows;
    }, { timeout: IMPORT_WRITE_TIMEOUT_MS, maxWait: IMPORT_WRITE_TIMEOUT_MS });

  const count = (status: ReportRow['status']) => rows.filter((r) => r.status === status).length;
  return {
    status: 200,
    body: {
      sourceTag,
      edition,
      dryRun,
      replaceExisting,
      counts: { imported: count('imported'), updated: count('updated'), unchanged: count('unchanged'), kept: count('kept'), skipped: count('skipped'), errors: count('error') },
      rows,
    },
  };
}

async function place(
  db: Prisma.TransactionClient,
  row: Extract<ItemBlockRow, { status: 'item' }>,
  source: string,
  byName: Map<string, Record<string, unknown> & { id: string }>,
  seen: Set<string>,
  dryRun: boolean,
  replaceExisting: boolean,
  toCreate: Prisma.ItemTemplateCreateManyInput[],
): Promise<ReportRow> {
  const key = normaliseName(row.name);
  if (seen.has(key)) return { line: row.line, name: row.name, status: 'skipped', reason: 'Same name as an item earlier in the file: not read twice' };
  seen.add(key);

  // An import's items are every campaign's, so never hidden.
  // Of a book's text only a marked paragraph gives effects (services/featureMarks.ts readNaturalOne): the stored ones, which somebody set, stay.
  const { effects: marked, ...read } = row.item;
  const stored = byName.get(key);
  const bare = !Array.isArray(stored?.effects) || stored.effects.length === 0;
  const fields = { ...read, hidden: false, ...(marked?.length && bare && { effects: toJson(marked) as Prisma.InputJsonValue }) };
  if (stored) {
    if (sameFields(stored, fields)) return { line: row.line, name: row.name, status: 'unchanged', warnings: row.warnings };
    // Stored entries may have been corrected by hand: overwritten only when asked (Mistwarden, 2026-12-18).
    if (!replaceExisting) return { line: row.line, name: row.name, status: 'kept', warnings: row.warnings };
    if (!dryRun) await db.itemTemplate.update({ where: { id: stored.id }, data: fields });
    return { line: row.line, name: row.name, status: 'updated', warnings: row.warnings };
  }
  toCreate.push({ ...fields, id: randomUUID(), source, campaignId: null, createdById: null });
  return { line: row.line, name: row.name, status: 'imported', warnings: row.warnings };
}

/** Delete every instance item imported under the tag; campaigns' overrides of them stay, as items of their own. */
export async function deleteImportedItems(tag: unknown): Promise<ImportOutcome> {
  const parsed = SourceTagSchema.safeParse(tag);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { count } = await prisma.itemTemplate.deleteMany({ where: { source: importSource(parsed.data), campaignId: null } });
  await forgetEmptySource(importSource(parsed.data));
  return { status: 200, body: { sourceTag: parsed.data, deleted: count } };
}
