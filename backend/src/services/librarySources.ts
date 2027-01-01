// Added for Mistwarden on 2026-12-11.
/**
 * The library's sources and which of them a campaign lists.
 *
 * A source is the `source` tag the instance's template rows carry: "srd"
 * (seeded, built in) or "custom:<tag>" (a book an administrator imported).
 * Imports and seeds record one (recordLibrarySource) with its edition, 2014
 * or 2024. Homebrew ("custom") and a campaign's own rows have no source row
 * and are always listed.
 *
 * What a campaign lists follows its content policy (Campaign.contentPolicy):
 * "2014-only" lists 2014 sources and never a 2024 one; "2024-strict" lists
 * 2024 sources, and a 2014 one only where its GM allows it; "2024-legacy-
 * fallback" lists both, and where two sources define one name the 2024 row
 * wins (newest print wins, preferBookRows) and the 2014 row serves only
 * where there is none. A GM may turn any listed source off. Only a choice
 * that differs from the policy's default is stored (CampaignSource), so a
 * newly imported book is listed wherever the policy says. The rule is worked
 * out when a list is read, so a campaign that changes its policy is never
 * left with a choice the rule refuses.
 *
 * The filter applies to lists and searches only: a row read by its id
 * answers whatever its source, so sheets and tokens that use it keep working.
 */

import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/database';
import { issueMessages } from '../validators/issueMessages';
import { preferBookRows } from '../utils/preferBookRows';
import { EditionSchema, SourceNameSchema, type Edition } from '../validators/librarySources';
import { CONTENT_POLICIES, type ContentPolicy } from '../validators/campaigns';


const asEdition = (value: string): Edition => (value === '2024' ? '2024' : '2014');
const asPolicy = (value: string): ContentPolicy => (CONTENT_POLICIES as readonly string[]).includes(value) ? (value as ContentPolicy) : '2014-only';
/** The edition whose rows a policy prefers where two sources define one name. */
const preferredEdition = (policy: ContentPolicy): Edition => (policy === '2014-only' ? '2014' : '2024');

export interface Outcome {
  status: number;
  body: unknown;
}

const refused = (message: string): Outcome => ({ status: 400, body: { error: 'Validation Error', message } });
const SOURCE_NOT_FOUND: Outcome = { status: 404, body: { error: 'Not Found', message: 'Library source not found' } };

/**
 * Record a source after an import or seed has written rows under it: its
 * edition (an import's say; a built-in source keeps the one it has) and the
 * time. A name is set only when one is given, never cleared.
 */
export async function recordLibrarySource(
  db: Prisma.TransactionClient,
  tag: string,
  edition: Edition,
  options: { builtIn?: boolean; name?: string } = {},
): Promise<void> {
  await db.librarySource.upsert({
    where: { tag },
    create: { tag, edition, builtIn: options.builtIn ?? false, name: options.name ?? null },
    update: { importedAt: new Date(), ...(options.builtIn ? {} : { edition }), ...(options.name ? { name: options.name } : {}) },
  });
}

/** Whether a campaign lists a source: see the file's comment. `override` is the campaign's stored choice, if any. */
export function sourceAllowed(source: Edition, policy: ContentPolicy, override?: boolean): boolean {
  if (source === '2024' && policy === '2014-only') return false;
  return override ?? (source === '2014' ? policy !== '2024-strict' : true);
}

export interface CampaignLibrary {
  edition: Edition;
  policy: ContentPolicy;
  /** The sources it does not list. */
  off: string[];
  /** AND this into a library list's `where`: it leaves out the instance's rows of a source the campaign does not list. */
  hidden: { NOT: { campaignId: null; source: { in: string[] } } };
  /** A row preferBookRows keeps over a same-named one of the other edition: the campaign's own, or one of the policy's preferred edition (newest print wins). */
  prefers: (row: { source: string; campaignId?: string | null }) => boolean;
}

/** Each row with its book's edition, and `otherEdition` on one the campaign prefers another edition to: what utils/onePerName.ts merges by. Without a campaign no edition is preferred. */
export async function withEditions<T extends { source: string; campaignId: string | null }>(rows: T[], library: CampaignLibrary | null): Promise<Array<T & { edition: string; otherEdition?: true }>> {
  const sources = await prisma.librarySource.findMany({ select: { tag: true, edition: true } });
  const editionOf = new Map(sources.map((s) => [s.tag, s.edition]));
  const own = library ? preferredEdition(library.policy) : '2014';
  return rows.map((r) => ({ ...r, edition: (!r.campaignId && editionOf.get(r.source)) || own, ...(library && !library.prefers(r) && { otherEdition: true as const }) }));
}

/** What a campaign's library lists, for its list and search routes. */
export async function campaignLibrary(campaignId: string): Promise<CampaignLibrary> {
  const [campaign, sources, overrides] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { edition: true, contentPolicy: true } }),
    prisma.librarySource.findMany({ select: { tag: true, edition: true } }),
    prisma.campaignSource.findMany({ where: { campaignId }, select: { tag: true, allowed: true } }),
  ]);
  const edition = asEdition(campaign?.edition ?? '2014');
  const policy = asPolicy(campaign?.contentPolicy ?? '2014-only');
  const preferred = preferredEdition(policy);
  const chosen = new Map(overrides.map((o) => [o.tag, o.allowed]));
  const editionOf = new Map(sources.map((s) => [s.tag, asEdition(s.edition)]));
  const disallowed = sources.filter((s) => !sourceAllowed(asEdition(s.edition), policy, chosen.get(s.tag))).map((s) => s.tag);
  return {
    edition,
    policy,
    off: disallowed,
    hidden: { NOT: { campaignId: null, source: { in: disallowed } } },
    prefers: (row) => !!row.campaignId || (editionOf.get(row.source) ?? preferred) === preferred,
  };
}

const KINDS = ['creatures', 'spells', 'items', 'classes', 'subclasses', 'species', 'backgrounds', 'feats', 'tables'] as const;
type Kind = (typeof KINDS)[number];
export type SourceCounts = Record<Kind, number>;
const noCounts = (): SourceCounts => Object.fromEntries(KINDS.map((k) => [k, 0])) as SourceCounts;

/** How many of the instance's rows each source has, per kind. */
async function sourceCounts(): Promise<Map<string, SourceCounts>> {
  const query = { by: 'source' as const, where: { campaignId: null }, _count: { _all: true as const } };
  const groups = await Promise.all([
    prisma.creatureTemplate.groupBy(query),
    prisma.spellTemplate.groupBy(query),
    prisma.itemTemplate.groupBy(query),
    prisma.classTemplate.groupBy(query),
    prisma.subclassTemplate.groupBy(query),
    prisma.speciesTemplate.groupBy(query),
    prisma.backgroundTemplate.groupBy(query),
    prisma.featTemplate.groupBy(query),
    // Library tables are the instance's alone: no campaign on the row.
    prisma.libraryTable.groupBy({ by: 'source' as const, _count: { _all: true as const } }),
  ]);
  const counts = new Map<string, SourceCounts>();
  groups.forEach((rows, i) => {
    for (const row of rows) {
      const entry = counts.get(row.source) ?? noCounts();
      entry[KINDS[i]] = row._count._all;
      counts.set(row.source, entry);
    }
  });
  return counts;
}

/** The instance's rows of one source in every kind, in KINDS order. */
type Rows = { count(args: object): Promise<number>; deleteMany(args: object): Promise<{ count: number }> };
const sourceRows = (db: Prisma.TransactionClient, tag: string): Array<{ count(): Promise<number>; deleteAll(): Promise<{ count: number }> }> => [
  ...templates(db).map((t) => {
    const args = { where: { source: tag, campaignId: null } };
    return { count: () => t.count(args), deleteAll: () => t.deleteMany(args) };
  }),
  { count: () => db.libraryTable.count({ where: { source: tag } }), deleteAll: () => db.libraryTable.deleteMany({ where: { source: tag } }) },
];

/** The 8 template tables' delegates, in KINDS order, for what every one of them takes. */
const templates = (db: Prisma.TransactionClient): Rows[] => [
  db.creatureTemplate, db.spellTemplate, db.itemTemplate, db.classTemplate,
  db.subclassTemplate, db.speciesTemplate, db.backgroundTemplate, db.featTemplate,
] as unknown as Rows[];

/**
 * After a per-kind delete of imported rows: the source's row goes too once no
 * instance row of any kind carries its tag. A built-in source stays.
 */
export async function forgetEmptySource(tag: string): Promise<void> {
  const counts = await Promise.all(sourceRows(prisma, tag).map((rows) => rows.count()));
  if (counts.every((n) => n === 0)) await prisma.librarySource.deleteMany({ where: { tag, builtIn: false } });
}

/**
 * DELETE /api/admin/library/:tag: every instance row of the source, of every
 * kind, and the source with its campaigns' choices, in one transaction. As
 * the per-kind deletes do, rows are simply deleted: a sheet or token keeps
 * what it copied and its link to the row, which then finds nothing; a
 * campaign's override of a deleted item stays as an item of its own.
 */
export async function deleteLibrarySource(tag: string): Promise<Outcome> {
  if (tag === 'custom') return refused('Homebrew ("custom") is not a library source and cannot be deleted here');
  const source = await prisma.librarySource.findUnique({ where: { tag } });
  if (!source) return SOURCE_NOT_FOUND;
  if (source.builtIn) return refused('A built-in source cannot be deleted');
  const counts = await prisma.$transaction(async (tx) => {
    const deleted: number[] = [];
    for (const rows of sourceRows(tx, tag)) deleted.push((await rows.deleteAll()).count);
    await tx.librarySource.delete({ where: { tag } });
    return deleted;
  });
  return { status: 200, body: { tag, deleted: Object.fromEntries(KINDS.map((k, i) => [k, counts[i]])) } };
}

/** Every source as the admin page and a campaign's page list it, oldest import first. */
async function sourcesWithCounts() {
  const [sources, counts] = await Promise.all([
    prisma.librarySource.findMany({ orderBy: [{ importedAt: 'asc' }, { tag: 'asc' }] }),
    sourceCounts(),
  ]);
  return sources.map((s) => ({
    tag: s.tag, name: s.name, edition: asEdition(s.edition), builtIn: s.builtIn, importedAt: s.importedAt,
    counts: counts.get(s.tag) ?? noCounts(),
  }));
}

/** GET /api/campaigns/:campaignId/sources: every source, whether the campaign lists it, and whether that is the default. */
export async function listCampaignSources(campaignId: string) {
  const [campaign, sources, overrides] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { edition: true, contentPolicy: true } }),
    sourcesWithCounts(),
    prisma.campaignSource.findMany({ where: { campaignId }, select: { tag: true, allowed: true } }),
  ]);
  const edition = asEdition(campaign?.edition ?? '2014');
  const policy = asPolicy(campaign?.contentPolicy ?? '2014-only');
  const chosen = new Map(overrides.map((o) => [o.tag, o.allowed]));
  return {
    edition,
    contentPolicy: policy,
    sources: sources.map((s) => {
      const allowed = sourceAllowed(s.edition, policy, chosen.get(s.tag));
      return { ...s, allowed, isDefault: allowed === sourceAllowed(s.edition, policy) };
    }),
  };
}

const SetCampaignSourceSchema = z.object({ allowed: z.boolean({ error: 'allowed must be true or false' }) }).strict();

/** PUT /api/campaigns/:campaignId/sources/:tag: the GM's choice, stored only where it differs from the default. */
export async function setCampaignSource(campaignId: string, tag: string, input: unknown): Promise<Outcome> {
  const parsed = SetCampaignSourceSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { allowed } = parsed.data;
  const [campaign, source] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { contentPolicy: true } }),
    prisma.librarySource.findUnique({ where: { tag } }),
  ]);
  if (!campaign || !source) return SOURCE_NOT_FOUND;
  const policy = asPolicy(campaign.contentPolicy);
  const sourceEdition = asEdition(source.edition);
  if (allowed && sourceEdition === '2024' && policy === '2014-only') {
    return refused('A 2024 source cannot be allowed in a 2014 campaign');
  }
  const isDefault = allowed === sourceAllowed(sourceEdition, policy);
  if (isDefault) {
    await prisma.campaignSource.deleteMany({ where: { campaignId, tag } });
  } else {
    await prisma.campaignSource.upsert({
      where: { campaignId_tag: { campaignId, tag } },
      create: { campaignId, tag, allowed },
      update: { allowed },
    });
  }
  return { status: 200, body: { tag, edition: sourceEdition, allowed, isDefault } };
}

/**
 * Names in two or more sources of one kind (the instance's rows), and the
 * sources a list shows: for classes, subclasses, species, backgrounds and
 * feats the book's over the SRD's (preferBookRows); creatures, spells and
 * items list every one. Random tables are left out: a row names one by its source and key.
 * shortcut: reads every instance row's name; fine for a library of tens of
 * thousands, else group in SQL.
 */
async function duplicateGroups() {
  const select = { name: true, source: true } as const;
  const where = { campaignId: null };
  const lists = await Promise.all([
    prisma.creatureTemplate.findMany({ where, select }),
    prisma.spellTemplate.findMany({ where, select }),
    prisma.itemTemplate.findMany({ where, select }),
    prisma.classTemplate.findMany({ where, select }),
    prisma.subclassTemplate.findMany({ where, select: { ...select, className: true } }),
    prisma.speciesTemplate.findMany({ where, select }),
    prisma.backgroundTemplate.findMany({ where, select }),
    prisma.featTemplate.findMany({ where, select }),
  ]);
  const deduped: ReadonlySet<Kind> = new Set(['classes', 'subclasses', 'species', 'backgrounds', 'feats']);
  return lists.flatMap((rows: Array<{ name: string; source: string; className?: string }>, i) => {
    const kind = KINDS[i];
    const byKey = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = `${(row.className ?? '').toLowerCase()}\n${row.name.toLowerCase()}`;
      byKey.set(key, [...(byKey.get(key) ?? []), row]);
    }
    return [...byKey.values()]
      .filter((group) => new Set(group.map((r) => r.source)).size > 1)
      .map((group) => ({
        kind,
        name: group[0].name,
        ...(group[0].className ? { className: group[0].className } : {}),
        sources: [...new Set(group.map((r) => r.source))].sort(),
        shown: [...new Set((deduped.has(kind) ? preferBookRows(group) : group).map((r) => r.source))].sort(),
      }));
  });
}

/** GET /api/admin/library. */
export async function adminLibrary() {
  const [sources, duplicates] = await Promise.all([sourcesWithCounts(), duplicateGroups()]);
  return { sources, duplicates };
}

const UpdateLibrarySourceSchema = z.object({
  name: SourceNameSchema.nullable().optional(),
  edition: EditionSchema.optional(),
}).strict();

/** PATCH /api/admin/library/:tag: a source's display title and edition. */
export async function updateLibrarySource(tag: string, input: unknown): Promise<Outcome> {
  const parsed = UpdateLibrarySourceSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  if (!(await prisma.librarySource.findUnique({ where: { tag }, select: { tag: true } }))) return SOURCE_NOT_FOUND;
  const updated = await prisma.librarySource.update({ where: { tag }, data: parsed.data });
  return { status: 200, body: { ...updated, edition: asEdition(updated.edition) } };
}
