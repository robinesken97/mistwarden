// Added for Mistwarden on 2026-12-06.
/**
 * The instance's imported classes and subclasses, and since the character
 * builder species, backgrounds and feats: structured JSON in the libraries'
 * own shapes (validators/classes.ts, validators/characterOptions.ts), stored with no campaign
 * under a source tag the administrator gives, as `custom:<tag>`, as the spell
 * and creature imports do. A book's class chapters are prose and tables, not
 * blocks a Markdown reader could take apart safely, so they are converted to
 * this shape outside the server and sent here; the texts then fall under the
 * rule on imported texts (services/libraryText.ts).
 *
 * Each entry is checked on its own, so one that does not fit is an error row
 * in the report and the others are still stored. A class is the same one
 * again where its tag and name, case and punctuation aside, are (so are a
 * species, background and feat); a subclass where its tag, class name and
 * name are. Importing again updates in place when asked to
 * (replaceExisting); without it an entry stored under the tag whose content
 * differs is reported kept and left as stored (Mistwarden, 2026-12-18: stored
 * entries may have been corrected by hand). A class's and a subclass's texts
 * are cleaned as the Markdown readers clean theirs (markdownText.ts: page
 * comments, line-end hyphens, a paragraph printed twice). A text's first
 * paragraph "**In short:** …" is stored apart, as the feature's short line
 * (services/shortLine.ts; Mistwarden, 2026-12-25). Paragraphs that mark what a
 * feature does (services/featureMarks.ts) become its feature mapping.
 */

import type { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { prisma } from '../config/database';
import { issueMessages } from '../validators/issueMessages';
import { CreateClassSchema, CreateSubclassSchema } from '../validators/classes';
import { CreateBackgroundSchema, CreateFeatSchema, CreateSpeciesSchema } from '../validators/characterOptions';
import { ImportSourceFields, ReplaceExistingField, DmOnlyField, SourceTagSchema, importSource, storedUnder, type ImportOutcome } from './creatureImport';
import { cleanText, docWords } from './markdownText';
import { withShorts } from './shortLine';
import { storeMarks, type MarkedFeature } from './featureMarks';
import { recordLibrarySource, forgetEmptySource } from './librarySources';
import { normaliseCreatureName as normaliseName } from './statblockMarkdown';
import { CLASS_SEED_LOCK_KEY } from './classSeed';
import { OPTION_SEED_LOCK_KEY } from './characterOptionSeed';
import { toJson } from '../utils/prisma-json';
import { sameFields } from '../utils/sameFields';

/** Entries in one request; a book's chapter fits, and the request body's 1 MB is the real bound. */
const MAX_ENTRIES = 100;
const IMPORT_WRITE_TIMEOUT_MS = 120_000;

const ImportClassesSchema = z.object({
  ...ImportSourceFields,
  dryRun: z.boolean().optional(),
  ...ReplaceExistingField,
  ...DmOnlyField,
  classes: z.array(z.unknown()).max(MAX_ENTRIES).default([]),
  subclasses: z.array(z.unknown()).max(MAX_ENTRIES).default([]),
  species: z.array(z.unknown()).max(MAX_ENTRIES).default([]),
  backgrounds: z.array(z.unknown()).max(MAX_ENTRIES).default([]),
  feats: z.array(z.unknown()).max(MAX_ENTRIES).default([]),
}).strict();

/** A character option's table, as the three share one shape. */
type OptionTable = 'speciesTemplate' | 'backgroundTemplate' | 'featTemplate';
const OPTION_KINDS = [
  { kind: 'species', field: 'species', table: 'speciesTemplate', schema: CreateSpeciesSchema },
  { kind: 'background', field: 'backgrounds', table: 'backgroundTemplate', schema: CreateBackgroundSchema },
  { kind: 'feat', field: 'feats', table: 'featTemplate', schema: CreateFeatSchema },
] as const satisfies ReadonlyArray<{ kind: string; field: string; table: OptionTable; schema: unknown }>;

type Kind = 'class' | 'subclass' | 'species' | 'background' | 'feat';
type Stored = 'imported' | 'updated' | 'unchanged' | 'kept';
type ReportRow =
  | { kind: Kind; index: number; name: string; className?: string; status: Stored; warnings: string[] }
  | { kind: Kind; index: number; name: string; className?: string; status: 'skipped'; reason: string }
  | { kind: Kind; index: number; name: string; className?: string; status: 'error'; errors: string[] };

const refused = (message: string): ImportOutcome => ({ status: 400, body: { error: 'Validation Error', message } });
const nameOf = (entry: unknown, key = 'name'): string =>
  entry && typeof entry === 'object' && typeof (entry as Record<string, unknown>)[key] === 'string' ? String((entry as Record<string, unknown>)[key]) : '';
// Through JSON, as the column stores it: an undefined key is no key, so a second import finds it unchanged.
const stored = (value: unknown) => toJson(JSON.parse(JSON.stringify(value)));

/** A class's or subclass's texts cleaned (markdownText.ts) by the words of every text in the request; what was dropped goes to `warnings`. Added for Mistwarden on 2026-12-18. */
function cleanTexts<T extends { description: string; featureTexts: Record<string, string> }>(entry: T, words: Set<string>, warnings: string[]): T {
  const clean = (label: string | null, text: string) => {
    const out = cleanText(text, words);
    warnings.push(...out.warnings.map((w) => (label ? `"${label}": ${w}` : w)));
    return out.text;
  };
  return {
    ...entry,
    description: clean(null, entry.description),
    featureTexts: Object.fromEntries(Object.entries(entry.featureTexts).map(([k, v]) => [k, clean(k, v)])),
  };
}

/** What an entry found under the tag becomes: unchanged when the same, else overwritten only when asked. */
const storedStatus = (found: unknown, same: boolean, replaceExisting: boolean): Stored =>
  !found ? 'imported' : same ? 'unchanged' : replaceExisting ? 'updated' : 'kept';

/** A species row with numbers of its own, not only subraces for one. */
const fullSpecies = (data: unknown) => {
  const d = data as { size?: unknown; speed?: unknown } | undefined;
  return !!(d?.size || d?.speed);
};

/** The features of a species, background or feat with their texts: a subspecies' trait is the subspecies', a feat's text its description. */
function markedIn(kind: 'species' | 'background' | 'feat', d: { name: string; description: string; data: unknown; featureTexts: Record<string, string> }): MarkedFeature[] {
  if (kind === 'feat') return [{ kind, owner: d.name, name: d.name, text: d.description }];
  const subspecies = (d.data as { subspecies?: Array<{ name: string; traits: string[] }> }).subspecies ?? [];
  return Object.entries(d.featureTexts).map(([name, text]) => ({ kind, owner: subspecies.find((s) => s.traits.includes(name))?.name ?? d.name, name, text }));
}

/** Check every entry and, unless it is a dry run, store those that fit under the tag. */
export async function importClasses(input: unknown): Promise<ImportOutcome> {
  const parsed = ImportClassesSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { sourceTag, edition, name, dmOnly, dryRun = false, replaceExisting = false, classes, subclasses } = parsed.data;
  const lists = parsed.data;
  const source = importSource(sourceTag);
  const textWords = docWords(JSON.stringify([classes, subclasses]).replace(/\\n/g, '\n')).words;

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
      const warnings: string[] = [];
      const d = withShorts(cleanTexts(check.data, textWords, warnings), false, warnings);
      const key = normaliseName(d.name);
      if (seen.has(key)) { rows.push({ kind: 'class', index, name: d.name, status: 'skipped', reason: 'Same name as a class earlier in the request' }); continue; }
      seen.add(key);
      knownClasses.add(key);
      const data = { name: d.name, gameSystem: d.gameSystem, description: d.description, progression: stored(d.progression), featureTexts: stored(d.featureTexts), shorts: stored(d.shorts) };
      const found = storedClasses.get(key);
      const status = storedStatus(found, !!found && sameFields(found, data), replaceExisting);
      if (status === 'updated' && !dryRun) await db.classTemplate.update({ where: { id: found!.id }, data });
      else if (status === 'imported' && !dryRun) await db.classTemplate.create({ data: { ...data, id: randomUUID(), source, campaignId: null, createdById: null } });
      if (status !== 'kept') warnings.push(...await storeMarks(db, source, Object.entries(d.featureTexts).map(([feature, text]) => ({ kind: 'class', owner: d.name, name: feature, text, className: d.name })), dryRun));
      rows.push({ kind: 'class', index, name: d.name, status, warnings });
    }

    for (const [index, entry] of subclasses.entries()) {
      const check = CreateSubclassSchema.safeParse(entry);
      if (!check.success) {
        rows.push({ kind: 'subclass', index, name: nameOf(entry), className: nameOf(entry, 'className'), status: 'error', errors: issueMessages(check.error).split('; ') });
        continue;
      }
      const cleaned: string[] = [];
      const d = withShorts(cleanTexts(check.data, textWords, cleaned), false, cleaned);
      const key = `${normaliseName(d.className)}\n${normaliseName(d.name)}`;
      if (seen.has(key)) { rows.push({ kind: 'subclass', index, name: d.name, className: d.className, status: 'skipped', reason: 'Same class and name as a subclass earlier in the request' }); continue; }
      seen.add(key);
      const warnings = [...cleaned, ...(knownClasses.has(normaliseName(d.className)) ? [] : [`No class "${d.className}" in the library yet: the subclass is stored, and shows once the class is`])];
      const data = { name: d.name, className: d.className, gameSystem: d.gameSystem, description: d.description, progression: stored(d.progression), featureTexts: stored(d.featureTexts), shorts: stored(d.shorts) };
      const found = storedSubclasses.get(key);
      const status = storedStatus(found, !!found && sameFields(found, data), replaceExisting);
      if (status === 'updated' && !dryRun) await db.subclassTemplate.update({ where: { id: found!.id }, data });
      else if (status === 'imported' && !dryRun) await db.subclassTemplate.create({ data: { ...data, id: randomUUID(), source, campaignId: null, createdById: null } });
      if (status !== 'kept') warnings.push(...await storeMarks(db, source, Object.entries(d.featureTexts).map(([feature, text]) => ({ kind: 'subclass', owner: d.name, name: feature, text, className: d.className })), dryRun));
      rows.push({ kind: 'subclass', index, name: d.name, className: d.className, status, warnings });
    }

    for (const { kind, field, table, schema } of OPTION_KINDS) {
      // The three tables share one shape; Prisma's delegates do not share one type.
      const delegate = db[table] as unknown as {
        findMany(args: object): Promise<Array<Record<string, unknown> & { id: string; name: string }>>;
        update(args: object): Promise<unknown>;
        create(args: object): Promise<unknown>;
      };
      const storedRows = new Map((await delegate.findMany({ where: { source, campaignId: null } })).map((e) => [normaliseName(e.name), e]));
      const seenHere = new Set<string>();
      for (const [index, entry] of lists[field].entries()) {
        const check = schema.safeParse(entry);
        if (!check.success) { rows.push({ kind, index, name: nameOf(entry), status: 'error', errors: issueMessages(check.error).split('; ') }); continue; }
        const warnings: string[] = [];
        const d = withShorts(check.data, kind === 'feat', warnings);
        const key = normaliseName(d.name);
        if (seenHere.has(key)) { rows.push({ kind, index, name: d.name, status: 'skipped', reason: `Same name as a ${kind} earlier in the request` }); continue; }
        seenHere.add(key);
        const data = { name: d.name, gameSystem: d.gameSystem, description: d.description, data: stored(d.data), featureTexts: stored(d.featureTexts), shorts: stored(d.shorts) };
        const found = storedRows.get(key);
        // Subraces alone never take a full species' place, asked to or not.
        const spare = kind === 'species' && !fullSpecies(d.data) && !!(d.data as { subspecies?: unknown[] }).subspecies?.length && fullSpecies(found?.data);
        const status = storedStatus(found, !!found && sameFields(found, data), replaceExisting && !spare);
        if (status === 'updated' && !dryRun) await delegate.update({ where: { id: found!.id }, data });
        else if (status === 'imported' && !dryRun) await delegate.create({ data: { ...data, id: randomUUID(), source, campaignId: null, createdById: null } });
        if (status !== 'kept') warnings.push(...await storeMarks(db, source, markedIn(kind, d), dryRun));
        rows.push({ kind, index, name: d.name, status, warnings });
      }
    }
    return rows;
  };

  // One import or SRD seed at a time, in every process: two at once could both add a row. Class lock first, as the seed route takes them.
  const rows = dryRun
    ? await run(prisma)
    : await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CLASS_SEED_LOCK_KEY})`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${OPTION_SEED_LOCK_KEY})`;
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

/** Delete every class, subclass, species, background and feat imported under the tag. */
export async function deleteImportedClasses(tag: unknown): Promise<ImportOutcome> {
  const parsed = SourceTagSchema.safeParse(tag);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const source = importSource(parsed.data);
  const where = { where: { source, campaignId: null } };
  const [subclasses, classes, species, backgrounds, feats] = await prisma.$transaction([
    prisma.subclassTemplate.deleteMany(where),
    prisma.classTemplate.deleteMany(where),
    prisma.speciesTemplate.deleteMany(where),
    prisma.backgroundTemplate.deleteMany(where),
    prisma.featTemplate.deleteMany(where),
  ]);
  await forgetEmptySource(source);
  return {
    status: 200,
    body: { sourceTag: parsed.data, deleted: { classes: classes.count, subclasses: subclasses.count, species: species.count, backgrounds: backgrounds.count, feats: feats.count } },
  };
}
