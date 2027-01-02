// Added for Mistwarden on 2026-12-26.
/**
 * The random tables of the instance's library, and the roll both kinds of
 * table share (services/randomTables.ts has the rules).
 *
 * An administrator stores tables under a source (custom:<tag>), all of the
 * source in one request that replaces the ones before it; the app ships none.
 * Every DM reads and rolls them and copies one into a campaign, but in a
 * practice campaign those of a DM only source (tablesShown). A campaign's
 * row may name a library table by source and key; a library table names
 * library tables only. The reference is no foreign key: it stays while the
 * table is gone, and a roll says that it is missing.
 */

import { randomUUID } from 'crypto';
import type { LibraryTable } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/database';
import { issueMessages } from '../validators/issueMessages';
import { LibraryKeySchema, MAX_TABLES, TableSchema, type ApplyResult, type LibraryRef } from '../validators/randomTables';
import { MAX_CHAT_MESSAGE_LENGTH } from '../validators/chatLimits';
import { escapeLikePattern } from '../utils/likePattern';
import { toJson } from '../utils/prisma-json';
import { isItemFamily } from '../utils/rules/effects/itemVariants';
import { sameFields } from '../utils/sameFields';
import { getSocketInstance } from '../websocket/utils';
import { answeredOnce } from './answeredOnce';
import { sendChatMessage } from './chat';
import logger from '../utils/logger';
import { campaignEffectsMode } from './effects';
import { ImportSourceFields, importSource, type ImportOutcome } from './creatureImport';
import { campaignItems } from './itemLinks';
import { campaignLibrary, dmOnlyRule, forgetEmptySource, recordLibrarySource, type LibraryReader } from './librarySources';
import {
  libraryRefs, MAX_TABLE_DEPTH, prepareRows, refKey, rollFrom, tableIds, totalRange, type StoredTable, type TableResult, type TableRow,
} from './randomTables';
import { applyResult, type AppliedTo } from './tableResults';

const IMPORT_LOCK_KEY = 703_118_2034;

const ImportTablesSchema = z.object({
  ...ImportSourceFields,
  dryRun: z.boolean({ error: 'dryRun must be true or false' }).optional(),
  /** All tables of the source: one left out is deleted, and an empty list deletes them all. */
  tables: z.array(TableSchema.extend({ key: LibraryKeySchema }), { error: 'tables must be a list' }).max(MAX_TABLES, { error: `A source holds at most ${MAX_TABLES} tables` }),
}).strict();

const refused = (message: string): ImportOutcome => ({ status: 400, body: { error: 'Validation Error', message } });

const refOf = ({ source, key }: LibraryRef): LibraryRef => ({ source, key });
const storedLibrary = (t: LibraryTable): StoredTable => ({ id: t.id, name: t.name, die: t.die, rows: t.rows as unknown as TableRow[], library: refOf(t) });

/** The library tables of these references that are stored. */
const findLibraryTables = async (refs: readonly LibraryRef[]): Promise<LibraryTable[]> => {
  const bySource = new Map<string, Set<string>>();
  for (const { source, key } of refs) bySource.set(source, (bySource.get(source) ?? new Set()).add(key));
  return bySource.size === 0 ? [] : prisma.libraryTable.findMany({ where: { OR: [...bySource].map(([source, keys]) => ({ source, key: { in: [...keys] } })) } });
};

/** Store a source's tables: checked first, all of them, and written together or not at all. A dry run answers the same counts. */
export async function importLibraryTables(input: unknown): Promise<ImportOutcome> {
  const parsed = ImportTablesSchema.safeParse(input);
  if (!parsed.success) return refused(issueMessages(parsed.error));
  const { sourceTag, edition, name, dryRun = false } = parsed.data;
  const source = importSource(sourceTag);
  const tables: Array<{ key: string; name: string; die: string; rows: TableRow[] }> = [];
  for (const { key, name: title, die, rows } of parsed.data.tables) {
    if (tables.some((t) => t.key === key)) return refused(`Two tables have the key "${key}"`);
    const prepared = prepareRows(die, rows);
    if (!prepared.ok) return refused(`Table "${key}": ${prepared.error}`);
    if (tableIds(prepared.rows).length > 0) return refused(`Table "${key}": a library table names library tables only, by libraryTable`);
    tables.push({ key, name: title, die, rows: prepared.rows });
  }

  const stored = await prisma.librarySource.findUnique({ where: { tag: source }, select: { edition: true } });
  // As every import does, this one sets the source's edition, for all its rows.
  const warnings = stored && stored.edition !== edition && tables.length > 0
    ? [`${source} is stored as a ${stored.edition} source: this import makes everything of it ${edition}`] : [];

  const counts = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${IMPORT_LOCK_KEY})`;
    const before = new Map((await tx.libraryTable.findMany({ where: { source } })).map((t) => [t.key, t]));
    const done = { imported: 0, updated: 0, unchanged: 0, deleted: 0 };
    for (const { key, ...table } of tables) {
      const held = before.get(key);
      before.delete(key);
      const same = held && sameFields({ name: held.name, die: held.die, rows: held.rows }, { ...table, rows: toJson(table.rows) });
      done[!held ? 'imported' : same ? 'unchanged' : 'updated'] += 1;
      if (dryRun || same) continue;
      const data = { ...table, rows: toJson(table.rows) };
      await (held ? tx.libraryTable.update({ where: { id: held.id }, data }) : tx.libraryTable.create({ data: { source, key, ...data } }));
    }
    done.deleted = before.size;
    if (dryRun) return done;
    if (before.size > 0) await tx.libraryTable.deleteMany({ where: { id: { in: [...before.values()].map((t) => t.id) } } });
    if (tables.length > 0) await recordLibrarySource(tx, source, edition, { name });
    return done;
  }, { timeout: 60_000 });
  if (!dryRun && tables.length === 0) await forgetEmptySource(source);

  // Named, but neither in this list nor stored under another source: a roll there says so.
  const own = new Set(tables.map((t) => refKey({ source, key: t.key })));
  const named = new Map(tables.flatMap((t) => libraryRefs(t.rows)).filter((ref) => !own.has(refKey(ref))).map((ref) => [refKey(ref), ref]));
  const elsewhere = new Set((await findLibraryTables([...named.values()])).filter((t) => t.source !== source).map(refKey));
  const missing = [...named].filter(([key]) => !elsewhere.has(key)).map(([, ref]) => ref);
  return { status: 200, body: { sourceTag, source, edition, dryRun, counts, missing, warnings } };
}

const heading = (t: Pick<LibraryTable, 'source' | 'key' | 'name' | 'die'>) => {
  const range = totalRange(t.die);
  return { source: t.source, key: t.key, name: t.name, die: t.die, ...(range.ok && { min: range.min, max: range.max }) };
};

/**
 * Whether this DM may know of a source's tables: not of a DM only source's in a practice campaign, which everybody may have
 * (services/librarySources.ts). A table has no mark of its own.
 */
async function tablesShown(campaignId: string, reader: LibraryReader): Promise<(source: string) => boolean> {
  const rule = await dmOnlyRule(campaignId, reader);
  return (source) => rule.sees || !rule.is({ id: '', campaignId: null, source, dmOnly: null });
}

/** The tables of the sources the campaign lists and this DM may know of, without their rows. */
export async function listLibraryTables(campaignId: string, reader: LibraryReader) {
  const [{ off }, shown] = await Promise.all([campaignLibrary(campaignId, reader), tablesShown(campaignId, reader)]);
  const tables = await prisma.libraryTable.findMany({
    where: { source: { notIn: off } }, select: { source: true, key: true, name: true, die: true }, orderBy: [{ source: 'asc' }, { name: 'asc' }, { key: 'asc' }],
  });
  return tables.filter((t) => shown(t.source)).map(heading);
}

/** One table by its reference, whether the campaign lists its source or not; null for none, and for one this DM may not know of. */
export async function libraryTable(campaignId: string, reader: LibraryReader, ref: LibraryRef): Promise<LibraryTable | null> {
  const shown = await tablesShown(campaignId, reader);
  return shown(ref.source) ? prisma.libraryTable.findUnique({ where: { source_key: refOf(ref) } }) : null;
}
export const libraryTableView = (t: LibraryTable) => ({ ...heading(t), rows: t.rows });

/** The library tables a roll from `start` can come to, by refKey: read step by step, one deeper than a roll goes, so that a table past the limit is refused and not said to be missing. One that is not `shown` is as one that is gone. */
async function reachable(start: StoredTable, own: ReadonlyMap<string, StoredTable>, shown: (source: string) => boolean): Promise<Map<string, StoredTable>> {
  const library = new Map<string, StoredTable>(start.library ? [[refKey(start.library), start]] : []);
  const seen = new Set<StoredTable>([start]);
  let next = [start];
  for (let depth = 1; depth <= MAX_TABLE_DEPTH && next.length > 0; depth++) {
    const rows = next.flatMap((t) => t.rows);
    const found = (await findLibraryTables(libraryRefs(rows).filter((ref) => shown(ref.source) && !library.has(refKey(ref))))).map(storedLibrary);
    for (const t of found) library.set(refKey(t.library!), t);
    next = [...found, ...tableIds(rows).flatMap((id) => own.get(id) ?? [])].filter((t) => !seen.has(t));
    next.forEach((t) => seen.add(t));
  }
  return library;
}

/** The first of `rows` for each name, case aside: the campaign's own before the library's. */
function byName<T extends { name: string; campaignId: string | null }>(rows: readonly T[]): Map<string, T> {
  const found = new Map<string, T>();
  for (const row of [...rows].sort((a, b) => Number(b.campaignId !== null) - Number(a.campaignId !== null))) {
    const name = row.name.trim().toLowerCase();
    if (!found.has(name)) found.set(name, row);
  }
  return found;
}

/** The creatures of the campaign's library with these names, case aside, by the name in lower case: the campaign's own before the instance's. */
export async function creaturesNamed(campaignId: string, userId: string, names: readonly string[]) {
  return byName(names.length === 0 ? [] : await prisma.creatureTemplate.findMany({
    where: { AND: [
      { OR: [{ campaignId: null }, { campaignId }] },
      (await campaignLibrary(campaignId, { userId, isGm: true })).hidden,
      { OR: names.map((name) => ({ name: { equals: escapeLikePattern(name), mode: 'insensitive' as const } })) },
    ] },
    select: { id: true, name: true, campaignId: true, challengeRating: true },
    orderBy: [{ source: 'asc' }, { id: 'asc' }],
  }));
}

/** The result's items and creatures with the id of the library row of their name, where the campaign lists one. */
async function withLinks(campaignId: string, userId: string, result: TableResult) {
  const wanted = result.items?.some((i) => i.value === undefined);
  // A family entry ("Armor, +1, +2, or +3") is no item of its own: its name stays text.
  const items = wanted ? byName((await campaignItems(campaignId, { userId, isGm: true }, true)).filter((i) => !isItemFamily(i.name))) : null;
  const names = result.creatures?.map((c) => c.name) ?? [];
  const creatures = await creaturesNamed(campaignId, userId, names);
  return {
    ...result,
    ...(result.items && { items: result.items.map((item) => {
      const row = item.value === undefined ? items!.get(item.name.toLowerCase()) : undefined;
      return row ? { ...item, name: row.name, itemId: row.id } : item;
    }) }),
    ...(result.creatures && { creatures: result.creatures.map((creature) => {
      const row = creatures.get(creature.name.toLowerCase());
      return row ? { ...creature, name: row.name, creatureId: row.id, challengeRating: row.challengeRating } : creature;
    }) }),
  };
}

/**
 * Roll on a table for the DM, and with `share` send the table the rolled
 * texts as a chat message of theirs, under the campaign's chat cooldown; a
 * refused message leaves the roll answered. A roll over a limit throws
 * TableLimitError, with nothing sent. `targets`: appliedAtOnce; one whose result was
 * done at once is answered again for the same `requestId`, whichever DM asks, and not rolled anew.
 */
export async function rollForGm(campaignId: string, userId: string, start: StoredTable, own: ReadonlyMap<string, StoredTable>, share: boolean, targets?: ApplyResult['targets'], requestId?: string) {
  if (!targets || (await campaignEffectsMode(campaignId)) !== 'auto') return rollNow(campaignId, userId, start, own, share);
  const answer = await doneOnce({ campaignId, userId: '' }, requestId, async () => {
    const roll = await rollNow(campaignId, userId, start, own, share, targets);
    return { ok: !!roll.applied, roll };
  });
  return answer.roll;
}

/** The rolls that were done at once. Kept past a lost answer's time: a reminder card stays open until a DM closes it. shortcut: a restart forgets them. */
const doneOnce = answeredOnce<{ ok: boolean; roll: Awaited<ReturnType<typeof rollNow>> }>(null);

async function rollNow(campaignId: string, userId: string, start: StoredTable, own: ReadonlyMap<string, StoredTable>, share: boolean, targets?: ApplyResult['targets']): Promise<TableResult & { rollId: string; applied?: AppliedTo[]; applyError?: string; shared: boolean; shareError?: string }> {
  const shown = await tablesShown(campaignId, { userId, isGm: true });
  const rolled = await withLinks(campaignId, userId, rollFrom(start, own, await reachable(start, own, shown)));
  const result = { rollId: randomUUID(), ...rolled, ...(targets && (await appliedAtOnce(campaignId, userId, rolled, targets))) };
  if (!share) return { ...result, shared: false };
  const content = result.steps.map((step) => step.result).join('\n').slice(0, MAX_CHAT_MESSAGE_LENGTH);
  // The roll stands, and so does what it did to its targets: a message that fails is told beside it.
  const outcome = await sendChatMessage(getSocketInstance(), { campaignId, userId, role: 'GM' }, { content, type: 'GM' }).catch((error: unknown) => {
    logger.error('A table\'s roll could not be shared; the roll stands', { err: error, campaignId });
    return { ok: false as const, error: 'The message could not be sent' };
  });
  return { ...result, shared: outcome.ok, ...(!outcome.ok && { shareError: outcome.error }) };
}

export const rollLibraryTable = (campaignId: string, userId: string, table: LibraryTable, share: boolean, targets?: ApplyResult['targets'], requestId?: string) =>
  rollForGm(campaignId, userId, storedLibrary(table), new Map(), share, targets, requestId);

/** What the result does to the targets named with the roll, done at once: the campaign's effects are on Automatic. */
async function appliedAtOnce(campaignId: string, userId: string, { damage, healing, effects }: TableResult, targets: ApplyResult['targets']): Promise<{ applied?: AppliedTo[]; applyError?: string }> {
  if (!damage && !healing && !effects) return {};
  const done = await applyResult(getSocketInstance(), { campaignId, userId }, { requestId: randomUUID(), targets, damage, healing, effects });
  return done.ok ? { applied: done.applied } : { applyError: done.error };
}
