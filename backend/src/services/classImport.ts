// Added for Mistwarden on 2026-12-06.
/**
 * The instance's imported classes and subclasses: structured JSON in the
 * class library's own shape (validators/classes.ts), stored with no campaign
 * under a source tag the administrator gives, as `custom:<tag>`, as the spell
 * and creature imports do. A book's class chapters are prose and tables, not
 * blocks a Markdown reader could take apart safely, so they are converted to
 * this shape outside the server and sent here; the texts then fall under the
 * rule on imported texts (services/libraryText.ts).
 *
 * Each entry is checked on its own, so one that does not fit is an error row
 * in the report and the others are still stored. A class is the same one
 * again where its tag and name, case and punctuation aside, are; a subclass
 * where its tag, class name and name are. Importing again updates in place.
 */

import type { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { prisma } from '../config/database';
import { issueMessages } from '../validators/issueMessages';
import { CreateClassSchema, CreateSubclassSchema } from '../validators/classes';
import { SourceTagSchema, importSource, type ImportOutcome } from './creatureImport';
import { normaliseCreatureName as normaliseName } from './statblockMarkdown';
import { CLASS_SEED_LOCK_KEY } from './classSeed';
import { toJson } from '../utils/prisma-json';
import { sameFields } from '../utils/sameFields';

/** Entries in one request; a book's chapter fits, and the request body's 1 MB is the real bound. */
const MAX_ENTRIES = 100;
const IMPORT_WRITE_TIMEOUT_MS = 120_000;

const ImportClassesSchema = z.object({
  sourceTag: SourceTagSchema,
  dryRun: z.boolean().optional(),
  classes: z.array(z.unknown()).max(MAX_ENTRIES).default([]),
  subclasses: z.array(z.unknown()).max(MAX_ENTRIES).default([]),
}).strict();

type ReportRow =
  | { kind: 'class' | 'subclass'; index: number; name: string; className?: string; status: 'imported' | 'updated' | 'unchanged'; warnings: string[] }
  | { kind: 'class' | 'subclass'; index: number; name: string; className?: string; status: 'skipped'; reason: string }
  | { kind: 'class' | 'subclass'; index: number; name: string; className?: string; status: 'error'; errors: string[] };

const refused = (message: string): ImportOutcome => ({ status: 400, body: { error: 'Validation Error', message } });
const nameOf = (entry: unknown, key = 'name'): string =>
  entry && typeof entry === 'object' && typeof (entry as Record<string, unknown>)[key] === 'string' ? String((entry as Record<string, unknown>)[key]) : '';
// Through JSON, as the column stores it: an undefined key is no key, so a second import finds it unchanged.
const stored = (value: unknown) => toJson(JSON.parse(JSON.stringify(value)));

/** Check every entry and, unless it is a dry run, store those that fit under the tag. */
export async function importClasses(input: unknown): Promise<ImportOutcome> {
  const parsed = ImportClassesSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { sourceTag, dryRun = false, classes, subclasses } = parsed.data;
  const source = importSource(sourceTag);

  const run = async (db: Prisma.TransactionClient): Promise<ReportRow[]> => {
    const rows: ReportRow[] = [];
    const storedClasses = new Map((await db.classTemplate.findMany({ where: { source, campaignId: null } })).map((e) => [normaliseName(e.name), e]));
    const storedSubclasses = new Map((await db.subclassTemplate.findMany({ where: { source, campaignId: null } }))
      .map((e) => [`${normaliseName(e.className)}\n${normaliseName(e.name)}`, e]));
    // A subclass's class: one in this request, or one every campaign already lists.
    const knownClasses = new Set((await db.classTemplate.findMany({ where: { campaignId: null }, select: { name: true } })).map((c) => normaliseName(c.name)));

    const seen = new Set<string>();
    for (const [index, entry] of classes.entries()) {
      const check = CreateClassSchema.safeParse(entry);
      if (!check.success) { rows.push({ kind: 'class', index, name: nameOf(entry), status: 'error', errors: issueMessages(check.error).split('; ') }); continue; }
      const d = check.data;
      const key = normaliseName(d.name);
      if (seen.has(key)) { rows.push({ kind: 'class', index, name: d.name, status: 'skipped', reason: 'Same name as a class earlier in the request' }); continue; }
      seen.add(key);
      knownClasses.add(key);
      const data = { name: d.name, gameSystem: d.gameSystem, description: d.description, progression: stored(d.progression), featureTexts: stored(d.featureTexts) };
      const found = storedClasses.get(key);
      let status: 'imported' | 'updated' | 'unchanged' = 'imported';
      if (found && sameFields(found, data)) status = 'unchanged';
      else if (found) { status = 'updated'; if (!dryRun) await db.classTemplate.update({ where: { id: found.id }, data }); }
      else if (!dryRun) await db.classTemplate.create({ data: { ...data, id: randomUUID(), source, campaignId: null, createdById: null } });
      rows.push({ kind: 'class', index, name: d.name, status, warnings: [] });
    }

    for (const [index, entry] of subclasses.entries()) {
      const check = CreateSubclassSchema.safeParse(entry);
      if (!check.success) {
        rows.push({ kind: 'subclass', index, name: nameOf(entry), className: nameOf(entry, 'className'), status: 'error', errors: issueMessages(check.error).split('; ') });
        continue;
      }
      const d = check.data;
      const key = `${normaliseName(d.className)}\n${normaliseName(d.name)}`;
      if (seen.has(key)) { rows.push({ kind: 'subclass', index, name: d.name, className: d.className, status: 'skipped', reason: 'Same class and name as a subclass earlier in the request' }); continue; }
      seen.add(key);
      const warnings = knownClasses.has(normaliseName(d.className)) ? [] : [`No class "${d.className}" in the library yet: the subclass is stored, and shows once the class is`];
      const data = { name: d.name, className: d.className, gameSystem: d.gameSystem, description: d.description, progression: stored(d.progression), featureTexts: stored(d.featureTexts) };
      const found = storedSubclasses.get(key);
      let status: 'imported' | 'updated' | 'unchanged' = 'imported';
      if (found && sameFields(found, data)) status = 'unchanged';
      else if (found) { status = 'updated'; if (!dryRun) await db.subclassTemplate.update({ where: { id: found.id }, data }); }
      else if (!dryRun) await db.subclassTemplate.create({ data: { ...data, id: randomUUID(), source, campaignId: null, createdById: null } });
      rows.push({ kind: 'subclass', index, name: d.name, className: d.className, status, warnings });
    }
    return rows;
  };

  // One import or SRD seed at a time, in every process: two at once could both add a class.
  const rows = dryRun
    ? await run(prisma)
    : await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CLASS_SEED_LOCK_KEY})`;
      return run(tx);
    }, { timeout: IMPORT_WRITE_TIMEOUT_MS, maxWait: IMPORT_WRITE_TIMEOUT_MS });

  const count = (status: ReportRow['status']) => rows.filter((r) => r.status === status).length;
  return {
    status: 200,
    body: {
      sourceTag,
      dryRun,
      counts: { imported: count('imported'), updated: count('updated'), unchanged: count('unchanged'), skipped: count('skipped'), errors: count('error') },
      rows,
    },
  };
}

/** Delete every class and subclass imported under the tag. */
export async function deleteImportedClasses(tag: unknown): Promise<ImportOutcome> {
  const parsed = SourceTagSchema.safeParse(tag);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const source = importSource(parsed.data);
  const [subclasses, classes] = await prisma.$transaction([
    prisma.subclassTemplate.deleteMany({ where: { source, campaignId: null } }),
    prisma.classTemplate.deleteMany({ where: { source, campaignId: null } }),
  ]);
  return { status: 200, body: { sourceTag: parsed.data, deleted: { classes: classes.count, subclasses: subclasses.count } } };
}
