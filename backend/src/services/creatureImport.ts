/**
 * The instance's imported creatures: stat blocks read from Markdown
 * (statblockMarkdown.ts), stored with no campaign under a source tag the
 * administrator gives, as `custom:<tag>`. Every campaign's GM lists them
 * beside the SRD's; players never read the Creature Library, and a campaign
 * archive leaves them out, since they belong to no campaign (a Duplicate, and
 * a placed token's copy of the stat block, are the campaign's own).
 *
 * A creature is the same one again where its tag and its name, case and
 * punctuation aside, are (normaliseCreatureName): importing a file twice
 * updates the creatures in place, keeping their ids, favourites and pictures,
 * when asked to (replaceExisting); else it leaves them as they are (Mistwarden,
 * 2026-12-18: stored entries may have been corrected by hand), except that one
 * with no description, lair actions or regional effects is given the file's
 * (2026-12-23 and 2026-12-25); replacing one, a file with no description leaves
 * the stored one.
 * One of the SRD's name is another creature: both are kept, and the list
 * puts the imported one first.
 */

import type { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { normalizeAssetUrl } from '../utils/asset-urls';
import { issueMessages } from '../validators/issueMessages';
import { recordLibrarySource, forgetEmptySource } from './librarySources';
import { EditionSchema, SourceNameSchema } from '../validators/librarySources';
import { MAX_STAT_BLOCK_LENGTH } from '../validators/statBlock';
import { readStatBlockMarkdown, normaliseCreatureName, HeadingNotFoundError, type MarkdownBlockRow, type ReadCreature } from './statblockMarkdown';
import { GROWTH_TRAIT, noClassYetSentence, unknownGrowthClasses } from '../utils/companionGrowth';

/** What an imported creature's source starts with; the tag follows. */
export const IMPORT_SOURCE_PREFIX = 'custom:';
export const importSource = (tag: string): string => `${IMPORT_SOURCE_PREFIX}${tag}`;

/** The most a file may hold, in characters: under the request body's 1 MB (bodyParsers.ts). */
export const MAX_IMPORT_MARKDOWN_LENGTH = 900_000;

export const SourceTagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{0,31}$/, 'A source tag is 1 to 32 lower-case letters, digits and dashes, starting with a letter or digit');

/** What every book import takes beside its content: the tag, the book's edition, and optionally its display title (services/librarySources.ts). */
export const ImportSourceFields = {
  sourceTag: SourceTagSchema,
  edition: EditionSchema,
  name: SourceNameSchema.optional(),
};

/**
 * Whether an import may overwrite an entry already stored under its tag (the
 * same name). Off unless asked: an administrator may have corrected the stored
 * text or fields by hand, and a re-import would undo that. Without it such an
 * entry is reported `kept` and left as it is; one whose content is the same is
 * `unchanged`. Added for Mistwarden on 2026-12-18.
 */
export const ReplaceExistingField = { replaceExisting: z.boolean().optional() };
/** Whether the book is DM only from its first row on (services/librarySources.ts); left out, its mark stays as it is. */
export const DmOnlyField = { dmOnly: z.boolean().optional() };

/** A report row that stored a row under the tag, or found it stored: the import then records its source. */
export const storedUnder = (row: { status: string }): boolean => row.status !== 'skipped' && row.status !== 'error';

export const ImportMarkdownSchema = z.object({
  markdown: z.string().min(1, 'The file is empty').max(MAX_IMPORT_MARKDOWN_LENGTH, `A file may hold ${MAX_IMPORT_MARKDOWN_LENGTH.toLocaleString('en-US')} characters`),
  ...ImportSourceFields,
  onlyUnderHeading: z.string().max(200).optional(),
  dryRun: z.boolean().optional(),
  ...ReplaceExistingField,
  ...DmOnlyField,
});

export interface ImportOutcome {
  status: number;
  body: unknown;
}

/** What the file holds for a creature beside its stat block, stored or not. */
interface LoreCounts {
  /** The lines starting "- " in its lair actions, and in its regional effects. */
  lairActionItems: number;
  regionalEffectItems: number;
  /** In characters. */
  descriptionLength: number;
}

type ReportRow =
  | { line: number; name: string; status: 'imported' | 'updated' | 'kept'; warnings: string[] } & LoreCounts
  | { line: number; name: string; status: 'skipped'; reason: string }
  | { line: number; name: string; status: 'error'; errors: string[]; warnings: string[] };

/** One import at a time, in every process: two at once could both add a creature. */
const IMPORT_LOCK_KEY = 703_118_2027;
const IMPORT_WRITE_TIMEOUT_MS = 120_000;

const refused = (message: string): ImportOutcome => ({ status: 400, body: { error: 'Validation Error', message } });

/** Says which growth numbers name a class that neither the rules nor the instance's library has; the formula stays. */
function warnUnknownClasses({ creature, warnings }: Extract<MarkdownBlockRow, { status: 'creature' }>, library: readonly string[]): void {
  const names = new Set(unknownGrowthClasses(creature.statBlock, library).map(([, name]) => name));
  const trait = (creature.statBlock.traits as Array<{ name: string }> | undefined)?.find((t) => GROWTH_TRAIT.test(t.name));
  for (const name of names) warnings.push(`"${trait?.name}": ${noClassYetSentence(name)}`);
}

/** Read a file's stat blocks and, unless it is a dry run, store them under the tag. */
export async function importCreatureMarkdown(input: unknown): Promise<ImportOutcome> {
  const parsed = ImportMarkdownSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { markdown, sourceTag, edition, name, dmOnly, onlyUnderHeading, dryRun = false, replaceExisting = false } = parsed.data;

  let read: ReturnType<typeof readStatBlockMarkdown>;
  try {
    read = readStatBlockMarkdown(markdown, { onlyUnderHeading });
  } catch (error) {
    if (error instanceof HeadingNotFoundError) return refused(error.message);
    throw error;
  }
  const source = importSource(sourceTag);
  // The library is asked only for a growth that names a class the rules do not have.
  const named = read.rows.filter((row): row is Extract<MarkdownBlockRow, { status: 'creature' }> => row.status === 'creature' && unknownGrowthClasses(row.creature.statBlock, []).length > 0);
  if (named.length) {
    const library = (await prisma.classTemplate.findMany({ where: { campaignId: null }, select: { name: true } })).map((c) => c.name);
    for (const row of named) warnUnknownClasses(row, library);
  }

  const run = async (db: Prisma.TransactionClient): Promise<ReportRow[]> => {
    const existing = await db.creatureTemplate.findMany({ where: { source, campaignId: null }, select: { id: true, name: true } });
    const byName = new Map(existing.map((e) => [normaliseCreatureName(e.name), e.id]));
    const seen = new Set<string>();
    const rows: ReportRow[] = [];
    const toCreate: Prisma.CreatureTemplateCreateManyInput[] = [];
    for (const row of read.rows) {
      const out = await place(db, row, source, byName, seen, dryRun, replaceExisting, toCreate);
      rows.push(out);
    }
    if (!dryRun && toCreate.length) await db.creatureTemplate.createMany({ data: toCreate });
    return rows;
  };

  const rows = dryRun
    ? await run(prisma)
    : await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${IMPORT_LOCK_KEY})`;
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
      armorClassLines: read.armorClassLines,
      replaceExisting,
      counts: {
        imported: count('imported'), updated: count('updated'), kept: count('kept'), skipped: count('skipped'), errors: count('error'),
        // For how many creatures the file holds a description (the report's rows are the file's, in order).
        descriptions: read.rows.filter((r, i) => r.status === 'creature' && !!r.creature.statBlock.description && rows[i].status !== 'skipped').length,
      },
      rows,
    },
  };
}

const itemsOf = (entries: Array<{ description: string }> | undefined): number =>
  (entries ?? []).reduce((sum, e) => sum + e.description.split('\n').filter((l) => l.startsWith('- ')).length, 0);

/** One block's row in the report, written unless this is a dry run. */
async function place(
  db: Prisma.TransactionClient,
  row: MarkdownBlockRow,
  source: string,
  byName: Map<string, string>,
  seen: Set<string>,
  dryRun: boolean,
  replaceExisting: boolean,
  toCreate: Prisma.CreatureTemplateCreateManyInput[],
): Promise<ReportRow> {
  if (row.status === 'skipped') return { line: row.line, name: row.name, status: 'skipped', reason: row.reason };
  if (row.status === 'error') return { line: row.line, name: row.name, status: 'error', errors: row.errors, warnings: row.warnings };

  const key = normaliseCreatureName(row.name);
  if (seen.has(key)) return { line: row.line, name: row.name, status: 'skipped', reason: 'Same name as a stat block earlier in the file: not read twice' };
  seen.add(key);

  const c = row.creature;
  const report = (status: 'imported' | 'updated' | 'kept', warnings: string[]): ReportRow => ({
    line: row.line, name: row.name, status, warnings,
    lairActionItems: itemsOf(c.statBlock.lairActions),
    regionalEffectItems: itemsOf(c.statBlock.regionalEffects),
    descriptionLength: c.statBlock.description?.length ?? 0,
  });
  const fields = {
    name: c.name,
    gameSystem: c.gameSystem ?? null,
    challengeRating: c.challengeRating ?? null,
    creatureType: c.creatureType ?? null,
    alignment: c.alignment ?? null,
    statBlock: toJson(c.statBlock),
    size: toJson(c.size),
  };
  const id = byName.get(key);
  if (id && !replaceExisting) {
    const added = await addMissingLore(db, id, c.statBlock, dryRun);
    return added.length
      ? report('updated', [...row.warnings, `Added ${new Intl.ListFormat('en', { style: 'long' }).format(added)}; the rest stays as stored`])
      : report('kept', row.warnings);
  }
  if (id) {
    const warnings = [...row.warnings];
    // A file with no description leaves the stored one, as it may have been written by hand.
    if (c.statBlock.description === undefined) {
      const stored = await db.creatureTemplate.findUnique({ where: { id }, select: { statBlock: true } });
      const description = (stored?.statBlock as { description?: unknown } | null | undefined)?.description;
      if (typeof description === 'string') {
        const kept = { ...c.statBlock, description };
        if (fits(kept)) fields.statBlock = toJson(kept);
        else warnings.push('Left out the stored description: with it the stat block is too large');
      }
    }
    // The picture, placement defaults and favourites stay as they are.
    if (!dryRun) await db.creatureTemplate.update({ where: { id }, data: fields });
    return report('updated', warnings);
  }
  toCreate.push({ ...fields, id: randomUUID(), source, campaignId: null, createdById: null, imageUrl: null, disposition: 'hostile', displayMode: 'pog' });
  return report('imported', row.warnings);
}

const fits = (statBlock: object): boolean => JSON.stringify(statBlock).length <= MAX_STAT_BLOCK_LENGTH;

const LORE_FIELDS = [['description', 'the description'], ['lairActions', 'the lair actions'], ['regionalEffects', 'the regional effects']] as const;

/**
 * Give a stored creature the description, lair actions and regional effects it has none of, and touch nothing else;
 * says which it gave. A field it holds, an emptied one too, was written or cleared by someone and stays.
 */
async function addMissingLore(db: Prisma.TransactionClient, id: string, read: ReadCreature['statBlock'], dryRun: boolean): Promise<string[]> {
  if (!LORE_FIELDS.some(([field]) => read[field]?.length)) return [];
  // Read here, not with the names, so that a correction saved meanwhile is what gets written back.
  const stored = await db.creatureTemplate.findUnique({ where: { id }, select: { statBlock: true } });
  let block = stored?.statBlock as Record<string, unknown> | null | undefined;
  if (!block) return [];
  const added: string[] = [];
  for (const [field, label] of LORE_FIELDS) {
    if (!read[field]?.length || block[field] !== undefined) continue;
    const filled: Record<string, unknown> = { ...block, [field]: read[field] };
    if (!fits(filled)) continue;
    block = filled;
    added.push(label);
  }
  if (added.length && !dryRun) await db.creatureTemplate.update({ where: { id }, data: { statBlock: toJson(block) } });
  return added;
}

/** Delete every creature imported under the tag. */
export async function deleteImportedCreatures(tag: unknown): Promise<ImportOutcome> {
  const parsed = SourceTagSchema.safeParse(tag);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { count } = await prisma.creatureTemplate.deleteMany({ where: { source: importSource(parsed.data), campaignId: null } });
  await forgetEmptySource(importSource(parsed.data));
  return { status: 200, body: { sourceTag: parsed.data, deleted: count } };
}

const MatchSchema = z.object({ sourceTag: SourceTagSchema.optional() });

/**
 * Give each imported creature with no picture the server's token picture of
 * its name (normaliseCreatureName), where there is one; one with none keeps
 * the symbol of its creature type. Only shared (global) token pictures: a
 * creature every campaign lists cannot show one person's picture, which the
 * other GMs could not place. Where several have the name, the oldest. Run
 * again after uploading more.
 */
export async function matchTokenPictures(input: unknown): Promise<ImportOutcome> {
  const parsed = MatchSchema.safeParse(input ?? {});
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { sourceTag } = parsed.data;

  const [creatures, pictures] = await Promise.all([
    prisma.creatureTemplate.findMany({
      where: {
        campaignId: null,
        imageUrl: null,
        source: sourceTag ? importSource(sourceTag) : { startsWith: IMPORT_SOURCE_PREFIX },
      },
      select: { id: true, name: true, source: true },
      orderBy: { name: 'asc' },
    }),
    prisma.asset.findMany({
      where: { type: 'TOKEN', scope: 'GLOBAL' },
      select: { id: true, name: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);
  const byName = new Map<string, { id: string; name: string; others: number }>();
  for (const p of pictures) {
    const key = normaliseCreatureName(p.name);
    const found = byName.get(key);
    if (found) found.others++;
    else byName.set(key, { id: p.id, name: p.name, others: 0 });
  }

  const matched: Array<{ creature: string; sourceTag: string; picture: string; otherPicturesOfTheName: number }> = [];
  for (const c of creatures) {
    const picture = byName.get(normaliseCreatureName(c.name));
    if (!picture) continue;
    await prisma.creatureTemplate.updateMany({ where: { id: c.id, imageUrl: null }, data: { imageUrl: normalizeAssetUrl(picture.id, 'tokens') } });
    matched.push({ creature: c.name, sourceTag: c.source.slice(IMPORT_SOURCE_PREFIX.length), picture: picture.name, otherPicturesOfTheName: picture.others });
  }
  return { status: 200, body: { matched, withoutPicture: creatures.length - matched.length } };
}

const PictureSchema = z.object({ assetId: z.string().uuid() });

/**
 * Give one imported creature a picture, or replace the one it has. A shared
 * (global) token picture, for the reason matchTokenPictures gives.
 */
export async function setImportedPicture(creatureId: string, input: unknown): Promise<ImportOutcome> {
  const parsed = PictureSchema.safeParse(input ?? {});
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const asset = await prisma.asset.findFirst({ where: { id: parsed.data.assetId, type: 'TOKEN', scope: 'GLOBAL' }, select: { id: true } });
  if (!asset) return refused('The picture of an imported creature is a global token picture: every campaign lists the creature.');
  const imageUrl = normalizeAssetUrl(asset.id, 'tokens');
  const { count } = await prisma.creatureTemplate.updateMany({
    where: { id: creatureId, campaignId: null, source: { startsWith: IMPORT_SOURCE_PREFIX } },
    data: { imageUrl },
  });
  if (count === 0) return { status: 404, body: { error: 'Not Found', message: 'No imported creature has this id' } };
  return { status: 200, body: { id: creatureId, imageUrl } };
}
