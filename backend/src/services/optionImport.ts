// Added for Mistwarden on 2026-12-11.
/**
 * The instance's species, backgrounds and feats imported from a book's
 * Markdown (services/optionMarkdown.ts), under a source tag as
 * `custom:<tag>`, with the book's edition and a dry run, as the creature,
 * spell and item imports take them. What is read is checked and stored as
 * the JSON class import stores it (services/classImport.ts): each entry on
 * its own, the same name under the same tag updated in place when asked
 * (replaceExisting, else kept as stored), the source recorded
 * (services/librarySources.ts).
 */

import { prisma } from '../config/database';
import { issueMessages } from '../validators/issueMessages';
import { ImportMarkdownSchema, SourceTagSchema, importSource, type ImportOutcome } from './creatureImport';
import { HeadingNotFoundError } from './statblockMarkdown';
import { importClasses } from './classImport';
import { marksItsFeats, readOptionMarkdown, type OptionKind } from './optionMarkdown';
import { forgetEmptySource } from './librarySources';

const ImportOptionMarkdownSchema = ImportMarkdownSchema.strict();
const FIELD: Record<OptionKind, 'species' | 'backgrounds' | 'feats'> = { species: 'species', background: 'backgrounds', feat: 'feats' };

const refused = (message: string): ImportOutcome => ({ status: 400, body: { error: 'Validation Error', message } });

type Row = { line: number; name: string; status: string; warnings?: string[]; errors?: string[]; reason?: string };

/** Read a file's species, backgrounds or feats and, unless it is a dry run, store them under the tag. */
export async function importOptionMarkdown(kind: OptionKind, input: unknown): Promise<ImportOutcome> {
  const parsed = ImportOptionMarkdownSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { markdown, onlyUnderHeading, ...source } = parsed.data;
  let read: ReturnType<typeof readOptionMarkdown>;
  try {
    read = readOptionMarkdown(kind, markdown, { onlyUnderHeading, edition: source.edition });
  } catch (error) {
    if (error instanceof HeadingNotFoundError) return refused(error.message);
    throw error;
  }
  const entries = read.flatMap((r) => (r.status === 'entry' ? [r] : []));
  const stored = await importClasses({ ...source, [FIELD[kind]]: entries.map((e) => e.entry) });
  if (stored.status !== 200) return stored;
  const body = stored.body as { rows: Array<{ index: number; status: string; warnings?: string[]; errors?: string[]; reason?: string }> } & Record<string, unknown>;
  // The stored rows in the file's order, with their lines and what the reader warned of.
  const rows: Row[] = read.map((r) => {
    if (r.status !== 'entry') return r;
    const { index: _index, ...out } = body.rows[entries.indexOf(r)] as { index: number; status: string; warnings?: string[] };
    return { ...out, line: r.line, name: r.name, ...(out.status === 'error' ? {} : { warnings: [...r.warnings, ...(out.warnings ?? [])] }) };
  });
  const count = (status: string) => rows.filter((r) => r.status === status).length;
  return {
    status: 200,
    body: {
      sourceTag: source.sourceTag,
      edition: source.edition,
      dryRun: source.dryRun ?? false,
      replaceExisting: source.replaceExisting ?? false,
      // Its feats are certain: the file marks each, and no other heading was taken for one.
      ...(kind === 'feat' && marksItsFeats(read) && { marked: true }),
      counts: { imported: count('imported'), updated: count('updated'), unchanged: count('unchanged'), kept: count('kept'), skipped: count('skipped'), errors: count('error') },
      rows,
    },
  };
}

const TABLE = { species: 'speciesTemplate', background: 'backgroundTemplate', feat: 'featTemplate' } as const;

/** Delete every species, background or feat imported under the tag; the tag's other kinds stay. */
export async function deleteImportedOptions(kind: OptionKind, tag: unknown): Promise<ImportOutcome> {
  const parsed = SourceTagSchema.safeParse(tag);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const where = { where: { source: importSource(parsed.data), campaignId: null } };
  const { count } = await (prisma[TABLE[kind]] as unknown as { deleteMany(args: object): Promise<{ count: number }> }).deleteMany(where);
  await forgetEmptySource(importSource(parsed.data));
  return { status: 200, body: { sourceTag: parsed.data, deleted: count } };
}
