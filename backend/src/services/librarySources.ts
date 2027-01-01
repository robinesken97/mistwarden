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
 *
 * DM only (Mistwarden, 2027-01-01): an administrator keeps a source
 * (LibrarySource.dmOnly), what is imported into it later included, or one row
 * (its own dmOnly, which goes before its source's) from players. dmOnlyRule is
 * the one place that decides it. An administrator and the DM of the campaign
 * asked about see such a row; anyone else does not, by its id either, unless
 * that DM shows it there (CampaignShownEntry; an item by the campaign's own
 * version, services/itemLinks.ts) or a sheet they may read has it
 * (services/heldEntries.ts). It is left out by the query, before rows of one
 * name are merged or preferred, so it never stands behind another row.
 */

import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/database';
import { issueMessages } from '../validators/issueMessages';
import { escapeLikePattern } from '../utils/likePattern';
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

/** Leaves the DM only rows out of a query. Every alternative is stated, so a row nothing is known of stays out. */
type WithoutDmOnly = { OR: Array<{ campaignId: { not: null } } | { dmOnly: false } | { dmOnly: null; source: { notIn: string[] } } | { id: { in: string[] } }> };
type Markable = { id: string; campaignId: string | null; source: string; dmOnly?: boolean | null };
/** What an administrator and the campaign's DM are told of a DM only row; a player is told nothing. */
export interface DmOnlyTold { dmOnly?: true; shownToPlayers?: boolean }

/** Who asks for library rows, and whether they run the campaign asked about. */
export interface LibraryReader {
  userId: string;
  isGm: boolean;
  isAdmin?: boolean;
}
/** The server itself, working a rule out: what it finds is sent to nobody. */
export const SERVER = 'server';

export interface DmOnlyRule {
  /** Whether the reader sees DM only rows. */
  sees: boolean;
  /** AND this into the reader's query: without the DM only rows they may not see. */
  where: WithoutDmOnly | Record<string, never>;
  /** The same for a player, whoever reads. */
  without: WithoutDmOnly;
  /** Finds the rows that may be DM only: every other is open. */
  marked: { campaignId: null; OR: Array<{ dmOnly: true } | { source: { in: string[] } }> };
  /** Whether a row, read with its `dmOnly`, is DM only, shown in the campaign or not. */
  is(row: Markable): boolean;
  /** Whether it is kept from the campaign's players. */
  kept(row: Markable): boolean;
  /** The row as the reader is sent it, without the stored mark. */
  told<T extends Markable>(row: T): Omit<T, 'dmOnly'> & DmOnlyTold;
  /** Of rows of one name the ones the players may see, all of them where there is none: no DM only row stands in for another in what the server works out. */
  open<T extends Markable>(rows: T[]): T[];
}

/**
 * Whether the reader sees the campaign's DM only rows: an administrator, or
 * its DM. The practice campaign does not count: everybody may have one.
 */
async function seesDmOnly(campaignId: string | null, reader: LibraryReader | typeof SERVER): Promise<boolean> {
  if (reader === SERVER || reader.isAdmin) return true;
  if (!reader.isGm || !campaignId) return false;
  return (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { isPractice: true } }))?.isPractice === false;
}

/** Which of the instance's rows are DM only, and which of them the campaign's DM shows (none without a campaign). */
export async function dmOnlyRule(campaignId: string | null, reader: LibraryReader | typeof SERVER): Promise<DmOnlyRule> {
  const [sees, sources, entries] = await Promise.all([
    seesDmOnly(campaignId, reader),
    prisma.librarySource.findMany({ where: { dmOnly: true }, select: { tag: true } }),
    campaignId ? prisma.campaignShownEntry.findMany({ where: { campaignId }, select: { entryId: true } }) : [],
  ]);
  const tags = sources.map((s) => s.tag);
  const shown = new Set(entries.map((e) => e.entryId));
  const is = (row: Markable) => row.campaignId === null && (row.dmOnly ?? tags.includes(row.source));
  const kept = (row: Markable) => is(row) && !shown.has(row.id);
  const without: WithoutDmOnly = { OR: [{ campaignId: { not: null } }, { dmOnly: false }, { dmOnly: null, source: { notIn: tags } }, { id: { in: [...shown] } }] };
  return {
    sees,
    where: sees ? {} : without,
    marked: { campaignId: null, OR: [{ dmOnly: true }, { source: { in: tags } }] },
    without,
    is,
    kept,
    told: (row) => {
      const { dmOnly: _mark, ...rest } = row;
      return sees && is(row) ? { ...rest, dmOnly: true, shownToPlayers: shown.has(row.id) } : rest;
    },
    open: (rows) => {
      const open = rows.filter((row) => !kept(row));
      return open.length > 0 ? open : rows;
    },
  };
}

export interface CampaignLibrary {
  edition: Edition;
  policy: ContentPolicy;
  /** AND this into a library list's `where`: it leaves out the instance's rows of a source the campaign does not list, and for a reader who may not see them the DM only ones. */
  hidden: { AND: Array<{ NOT: { campaignId: null; source: { in: string[] } } } | DmOnlyRule['where']> };
  /** The sources the campaign does not list. */
  unlisted: string[];
  dmOnly: DmOnlyRule;
  /** A row preferBookRows keeps over a same-named one of the other edition: the campaign's own, or one of the policy's preferred edition (newest print wins). */
  prefers: (row: { source: string; campaignId?: string | null }) => boolean;
}

/** What a campaign's library lists, for its list and search routes. */
export async function campaignLibrary(campaignId: string, reader: LibraryReader | typeof SERVER): Promise<CampaignLibrary> {
  const [dmOnly, campaign, sources, overrides] = await Promise.all([
    dmOnlyRule(campaignId, reader),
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
    hidden: { AND: [{ NOT: { campaignId: null, source: { in: disallowed } } }, dmOnly.where] },
    unlisted: disallowed,
    dmOnly,
    prefers: (row) => !!row.campaignId || (editionOf.get(row.source) ?? preferred) === preferred,
  };
}

const KINDS = ['creatures', 'spells', 'items', 'classes', 'subclasses', 'species', 'backgrounds', 'feats', 'tables'] as const;
type Kind = (typeof KINDS)[number];
export type SourceCounts = Record<Kind, number>;
const noCounts = (): SourceCounts => Object.fromEntries(KINDS.map((k) => [k, 0])) as SourceCounts;

/** How many of the instance's rows each source has, per kind; with `without`, of those it leaves. */
async function sourceCounts(without?: WithoutDmOnly): Promise<Map<string, SourceCounts>> {
  const query = { by: 'source' as const, where: { campaignId: null, ...without }, _count: { _all: true as const } };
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
 * instance row of any kind carries its tag. A built-in source stays, and so
 * does a DM only one: its mark covers what is imported under the tag next.
 */
export async function forgetEmptySource(tag: string): Promise<void> {
  const counts = await Promise.all(sourceRows(prisma, tag).map((rows) => rows.count()));
  if (counts.every((n) => n === 0)) await prisma.librarySource.deleteMany({ where: { tag, builtIn: false, dmOnly: false } });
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
    ...(s.dmOnly && { dmOnly: true }),
    counts: counts.get(s.tag) ?? noCounts(),
  }));
}

/** The sources as a campaign's players are told of them: counts of what they may see, and no source of which nothing is left. */
async function sourcesForPlayers(rule: DmOnlyRule) {
  const sources = await sourcesWithCounts();
  const left = await sourceCounts(rule.without);
  const entries = (counts: SourceCounts) => KINDS.reduce((n, kind) => n + (kind === 'tables' ? 0 : counts[kind]), 0);
  return sources.flatMap(({ dmOnly, counts, ...source }) => {
    const seen = left.get(source.tag) ?? noCounts();
    if (entries(seen) === 0 && (dmOnly || entries(counts) > 0)) return [];
    return [{ ...source, counts: dmOnly ? { ...seen, tables: 0 } : seen }];
  });
}

/** GET /api/campaigns/:campaignId/sources: every source the reader may know of, whether the campaign lists it, and whether that is the default. */
export async function listCampaignSources(campaignId: string, reader: LibraryReader) {
  const rule = await dmOnlyRule(campaignId, reader);
  const [campaign, sources, overrides] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { edition: true, contentPolicy: true } }),
    rule.sees ? sourcesWithCounts() : sourcesForPlayers(rule),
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
  dmOnly: z.boolean({ error: 'dmOnly must be true or false' }).optional(),
}).strict();

/** PATCH /api/admin/library/:tag: a source's display title, its edition and whether it is DM only. */
export async function updateLibrarySource(tag: string, input: unknown): Promise<Outcome> {
  const parsed = UpdateLibrarySourceSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  if (!(await prisma.librarySource.findUnique({ where: { tag }, select: { tag: true } }))) return SOURCE_NOT_FOUND;
  const updated = await prisma.librarySource.update({ where: { tag }, data: parsed.data });
  return { status: 200, body: { ...updated, edition: asEdition(updated.edition) } };
}

/** The kinds a mark can be set on. A random table is the DMs' alone already. */
const ENTRY_KINDS = ['creatures', 'spells', 'items', 'classes', 'subclasses', 'species', 'backgrounds', 'feats'] as const;
type EntryKind = (typeof ENTRY_KINDS)[number];
type EntryRow = Markable & { name: string; className?: string; updatedAt: Date };
interface Entries {
  findMany(args: object): Promise<EntryRow[]>;
  findFirst(args: object): Promise<EntryRow | null>;
  updateMany(args: object): Promise<{ count: number }>;
}
const entriesOf = (kind: EntryKind): Entries => (templates(prisma) as unknown as Entries[])[ENTRY_KINDS.indexOf(kind)];
const entrySelect = (kind: EntryKind) => ({ id: true, name: true, source: true, campaignId: true, dmOnly: true, updatedAt: true, ...(kind === 'subclasses' && { className: true }) });
const EntryKindSchema = z.enum(ENTRY_KINDS, { error: `kind must be one of ${ENTRY_KINDS.join(', ')}` });

/** An entry as the administrator's list shows it: whether it is DM only, and whether by a mark of its own. */
const adminEntry = (kind: EntryKind, row: EntryRow, rule: DmOnlyRule) => ({
  kind, id: row.id, name: row.name, source: row.source, ...(row.className && { className: row.className }), dmOnly: rule.is(row), ownMark: typeof row.dmOnly === 'boolean',
});

/** The most entries one answer lists; a search narrows them. */
const ENTRIES_LISTED = 50;
const EntriesQuerySchema = z.object({ search: z.string({ error: 'search must be one text' }).trim().max(200).optional() });

/** GET /api/admin/library/entries: the instance's entries with a name like `search`; without one, those with a mark of their own. */
export async function adminLibraryEntries(query: unknown): Promise<Outcome> {
  const parsed = EntriesQuerySchema.safeParse(query);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { search } = parsed.data;
  const where = { campaignId: null, ...(search ? { name: { contains: escapeLikePattern(search), mode: 'insensitive' } } : { dmOnly: { not: null } }) };
  const orderBy = [{ name: 'asc' }, { source: 'asc' }, { id: 'asc' }];
  const [rule, ...lists] = await Promise.all([
    dmOnlyRule(null, SERVER),
    ...ENTRY_KINDS.map(async (kind) => (await entriesOf(kind).findMany({ where, select: entrySelect(kind), orderBy, take: ENTRIES_LISTED + 1 })).map((row) => ({ kind, row }))),
  ]);
  const found = lists.flat().sort((a, b) => a.row.name.localeCompare(b.row.name) || a.row.source.localeCompare(b.row.source) || a.row.id.localeCompare(b.row.id));
  return { status: 200, body: { entries: found.slice(0, ENTRIES_LISTED).map(({ kind, row }) => adminEntry(kind, row, rule)), more: found.length > ENTRIES_LISTED } };
}

const EntryMarkSchema = z.object({ dmOnly: z.boolean({ error: 'dmOnly must be true or false' }) }).strict();
const ENTRY_NOT_FOUND: Outcome = { status: 404, body: { error: 'Not Found', message: 'Library entry not found' } };

/** PUT /api/admin/library/entries/:kind/:id: one entry's mark, kept only where it differs from its source's. */
export async function setEntryDmOnly(kindGiven: string, id: string, input: unknown): Promise<Outcome> {
  const kind = EntryKindSchema.safeParse(kindGiven);
  if (!kind.success) return refused(issueMessages(kind.error));
  const parsed = EntryMarkSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const [row, rule] = await Promise.all([
    entriesOf(kind.data).findFirst({ where: { id, campaignId: null }, select: entrySelect(kind.data) }),
    dmOnlyRule(null, SERVER),
  ]);
  if (!row) return ENTRY_NOT_FOUND;
  const dmOnly = parsed.data.dmOnly === rule.is({ ...row, dmOnly: null }) ? null : parsed.data.dmOnly;
  // updatedAt stays: the entry reads as before, and a sheet linked to it would say that the library changed.
  await entriesOf(kind.data).updateMany({ where: { id, campaignId: null }, data: { dmOnly, updatedAt: row.updatedAt } });
  return { status: 200, body: adminEntry(kind.data, { ...row, dmOnly }, rule) };
}

const ShownEntrySchema = z.object({
  kind: EntryKindSchema.exclude(['items'], { error: 'kind must be a kind of library entry other than items, which are shown by the campaign\'s own version' }),
  id: z.string().min(1).max(100),
  shown: z.boolean({ error: 'shown must be true or false' }),
}).strict();

/** PUT /api/campaigns/:campaignId/sources/entries/shown: the DM shows a DM only entry to the campaign's players, or hides it again. */
export async function setShownEntry(campaignId: string, input: unknown): Promise<Outcome> {
  const parsed = ShownEntrySchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { kind, id, shown } = parsed.data;
  const [row, rule] = await Promise.all([
    entriesOf(kind).findFirst({ where: { id, campaignId: null }, select: entrySelect(kind) }),
    dmOnlyRule(campaignId, SERVER),
  ]);
  if (!row) return ENTRY_NOT_FOUND;
  if (shown && !rule.is(row)) return refused('Players may see this entry already');
  if (shown) await prisma.campaignShownEntry.createMany({ data: [{ campaignId, entryId: id }], skipDuplicates: true });
  else await prisma.campaignShownEntry.deleteMany({ where: { campaignId, entryId: id } });
  return { status: 200, body: { kind, id, shown } };
}
