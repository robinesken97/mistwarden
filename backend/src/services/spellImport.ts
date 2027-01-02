/**
 * The instance's imported spells: read from Markdown (spellMarkdown.ts),
 * stored with no campaign under a source tag the administrator gives, as
 * `custom:<tag>`, as creatureImport.ts does creatures. Every campaign lists
 * them; a player is told everything but the description, which only the GM
 * and an administrator read (routes/campaignSpells.ts), since an imported
 * book's text is not the SRD's to share. No campaign archive carries them:
 * they belong to no campaign. They cannot be edited, only imported again.
 *
 * A spell is the same one again where its tag and its name, case and
 * punctuation aside, are: importing a file twice updates the spells in
 * place, keeping their ids. One of an SRD spell's name is another spell:
 * both are kept, and a name means the imported one (resolveSpellByName).
 * Since 2026-12-18 (Mistwarden) a stored spell whose content differs is only
 * overwritten with replaceExisting; without it, it is reported kept.
 */

import type { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { prisma } from '../config/database';
import { issueMessages } from '../validators/issueMessages';
import { ImportMarkdownSchema, SourceTagSchema, importSource, storedUnder, type ImportOutcome } from './creatureImport';
import { recordLibrarySource, forgetEmptySource } from './librarySources';
import { normaliseCreatureName as normaliseName } from './statblockMarkdown';
import { readSpellMarkdown, type SpellBlockRow } from './spellMarkdown';
import { SPELL_SEED_LOCK_KEY, spellAreaJson } from './spellSeed';
import { withSpellMechanics } from './spellMechanics';
import { sameFields } from '../utils/sameFields';

const ImportSpellMarkdownSchema = ImportMarkdownSchema.omit({ onlyUnderHeading: true }).strict();
const IMPORT_WRITE_TIMEOUT_MS = 120_000;

type ReportRow =
  | { line: number; name: string; status: 'imported' | 'updated' | 'unchanged' | 'kept'; warnings: string[] }
  | { line: number; name: string; status: 'skipped'; reason: string }
  | { line: number; name: string; status: 'error'; errors: string[]; warnings: string[] };

const refused = (message: string): ImportOutcome => ({ status: 400, body: { error: 'Validation Error', message } });

/** Read a file's spells and, unless it is a dry run, store them under the tag. */
export async function importSpellMarkdown(input: unknown): Promise<ImportOutcome> {
  const parsed = ImportSpellMarkdownSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { markdown, sourceTag, edition, name, dmOnly, dryRun = false, replaceExisting = false } = parsed.data;
  const read = readSpellMarkdown(markdown);
  const source = importSource(sourceTag);

  const run = async (db: Prisma.TransactionClient): Promise<ReportRow[]> => {
    const existing = await db.spellTemplate.findMany({ where: { source, campaignId: null } });
    const byName = new Map(existing.map((e) => [normaliseName(e.name), e]));
    const seen = new Set<string>();
    const rows: ReportRow[] = [];
    const toCreate: Prisma.SpellTemplateCreateManyInput[] = [];
    for (const row of read.rows) rows.push(await place(db, row, source, byName, seen, dryRun, replaceExisting, toCreate));
    if (!dryRun && toCreate.length) await db.spellTemplate.createMany({ data: toCreate });
    return rows;
  };

  // One import or SRD seed at a time, in every process: two at once could both add a spell.
  const rows = dryRun
    ? await run(prisma)
    : await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SPELL_SEED_LOCK_KEY})`;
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
      castingTimeLines: read.castingTimeLines,
      replaceExisting,
      counts: { imported: count('imported'), updated: count('updated'), unchanged: count('unchanged'), kept: count('kept'), skipped: count('skipped'), errors: count('error') },
      rows,
    },
  };
}

/** One block's row in the report, written unless this is a dry run. */
async function place(
  db: Prisma.TransactionClient,
  row: SpellBlockRow,
  source: string,
  byName: Map<string, Record<string, unknown> & { id: string }>,
  seen: Set<string>,
  dryRun: boolean,
  replaceExisting: boolean,
  toCreate: Prisma.SpellTemplateCreateManyInput[],
): Promise<ReportRow> {
  if (row.status === 'skipped') return { line: row.line, name: row.name, status: 'skipped', reason: row.reason };
  if (row.status === 'error') return { line: row.line, name: row.name, status: 'error', errors: row.errors, warnings: row.warnings };

  const key = normaliseName(row.name);
  if (seen.has(key)) return { line: row.line, name: row.name, status: 'skipped', reason: 'Same name as a spell earlier in the file: not read twice' };
  seen.add(key);

  const fields = { ...withSpellMechanics(row.spell), area: spellAreaJson(row.spell.area) };
  // A spell on no class's list is offered to none: said, as the file may only have lost the line.
  const read = row.spell.classes?.length ? row.warnings : [...row.warnings, 'No classes: the spell is on no class\'s list'];
  // Said, not guessed in silence: a null saveEffect halves (combatEvents.ts spellSaveEffect). Not for a kept row, which may say it.
  const warnings = fields.saveAbility && fields.damage && !fields.saveEffect
    ? [...read, "What a passed save does to the damage was not read: it halves it unless the spell's entry says otherwise"]
    : read;
  const stored = byName.get(key);
  if (stored) {
    // Left alone when nothing changed, so its updatedAt says when the library last did.
    if (sameFields(stored, fields)) return { line: row.line, name: row.name, status: 'unchanged', warnings };
    // Stored entries may have been corrected by hand: overwritten only when asked (Mistwarden, 2026-12-18).
    if (!replaceExisting) return { line: row.line, name: row.name, status: 'kept', warnings: row.warnings };
    if (!dryRun) await db.spellTemplate.update({ where: { id: stored.id }, data: fields });
    return { line: row.line, name: row.name, status: 'updated', warnings };
  }
  toCreate.push({ ...fields, id: randomUUID(), source, campaignId: null, createdById: null });
  return { line: row.line, name: row.name, status: 'imported', warnings };
}

/** Delete every spell imported under the tag. */
export async function deleteImportedSpells(tag: unknown): Promise<ImportOutcome> {
  const parsed = SourceTagSchema.safeParse(tag);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { count } = await prisma.spellTemplate.deleteMany({ where: { source: importSource(parsed.data), campaignId: null } });
  await forgetEmptySource(importSource(parsed.data));
  return { status: 200, body: { sourceTag: parsed.data, deleted: count } };
}
