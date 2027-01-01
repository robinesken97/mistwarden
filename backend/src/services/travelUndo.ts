// Added for Mistwarden on 2027-01-01.
/**
 * Taking back the last walk on a travel map (services/travelMap.ts): all of it or nothing.
 *
 * What a walk changes lies in many places, written by many services: the map, the sheets, the effects, areas and lights whose time ran on,
 * and the tokens those touch. So nothing is listed by hand, and nothing is read that the walk does not touch: `WalkWrites` watches the statements the
 * walk itself writes with (config/writeWatch.ts) and keeps each row as it was just before the first of them. By the transaction that wrote a row
 * last (PostgreSQL's `xmin`) it tells the walk's own writes from everybody else's. Where somebody else wrote to a row of the walk's before
 * it was over, which of the two a value is from cannot be told apart any more: there is then no undo for that walk, and the DM is told.
 *
 * It goes back (`takeBackWalk`) only while every row the walk wrote, the map, the calendar and every sheet are still as the walk left them, and no
 * effect, area or clock has come or gone since: otherwise something else has happened, and all of it stays. What the DM does on another
 * map meanwhile is no hindrance. Chat lines and rolls stay in the log.
 *
 * It is kept in TravelWalk.undo, in no answer and no log line.
 */

import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { watchWrites, type Queryable, type Sql, type WriteWatcher } from '../config/writeWatch';
import { withMapsLocked } from '../utils/mapTokens';
import { holdCharacter } from '../utils/memberCharacters';
import { toJson } from '../utils/prisma-json';
import { bestEffort, emitCharacterUpdated, getSocketInstance } from '../websocket/utils';
import { sendCalendar } from './calendar';
import { afterMaps } from './effectConditions';
import { resendEffects } from './effects';
import { resendAreas } from './mapAreas';
import { withdrawRests } from './restOffers';
import { emitHitPoints } from './sheetHp';

type Db = Prisma.TransactionClient | typeof prisma;

/** Each value by a key that says where it lies: `calendar`, `character:<id>`, `map:<id>:<column>`, `row:<table>:<id>`. */
type Values = Record<string, unknown>;
/** `before`: what the walk changed, as it was; null for what was not there. `after`: a hash of all that must still be as the walk left it. */
interface Undo { before: Values; after: Record<string, string> }

/** The columns of a map a walk may write: itself, and by the time that passes. */
const MAP_COLUMNS = ['tokens', 'travel', 'fogData', 'sceneConditions', 'wallSegments'] as const;
type Column = (typeof MAP_COLUMNS)[number];
/** What is looked at of the map they walk on, whether the walk wrote it or not. */
const OWN_COLUMNS = ['tokens', 'travel', 'fogData'] as const satisfies readonly Column[];

/** The tables whose rows count time, with what names a row. */
const CLOCKED = { ActiveEffect: 'id', MapArea: 'id', TimeClock: 'key' } as const;
type Clocked = keyof typeof CLOCKED;
const ofCampaign = (table: Clocked, campaignId: string) => (table === 'MapArea'
  ? Prisma.sql`t."mapId" IN (SELECT id FROM "Map" WHERE "campaignId" = ${campaignId})`
  : Prisma.sql`t."campaignId" = ${campaignId}`);

const hashOf = (text: string): string => createHash('md5').update(text).digest('hex');

// ── While they walk ──

const TABLES = ['Character', 'Map', 'ActiveEffect', 'MapArea', 'TimeClock'] as const;
type Table = (typeof TABLES)[number];
const tableOf = (sql: string): Table | undefined => TABLES.find((table) => new RegExp(`^\\s*(?:INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+(?:"[^"]+"\\.)?"${table}"`, 'i').test(sql));
/**
 * Whether a statement picks its rows one by one: by ids it wants, and by nothing that widens that. Prisma writes an id to be left out as `NOT IN`,
 * `<>` or `NOT "id" =`, with the id among the values as any other: such a statement may write every row but that one.
 */
const picksRows = (sql: string): boolean => {
  const where = (/\bWHERE\b([\s\S]*)$/i.exec(sql)?.[1] ?? '').replace(/\bIS\s+NOT\s+NULL\b/gi, '');
  return where !== '' && !/\bNOT\b|<>|!=|\bOR\b/i.test(where);
};
const keyOf = (table: Table, id: string) => (table === 'Character' ? `character:${id}` : table === 'Map' ? `map:${id}` : `row:${table}:${id}`);

/** Who wrote each row last: one line a row of the campaign, `mine` where it is this very transaction. */
const WRITTEN_BY = `
  SELECT 'character:' || id AS key, xmin::text AS by, xmin = pg_current_xact_id()::xid AS mine FROM "Character" WHERE "campaignId" = $1
  UNION ALL SELECT 'map:' || id, xmin::text, xmin = pg_current_xact_id()::xid FROM "Map" WHERE "campaignId" = $1
  UNION ALL SELECT 'row:ActiveEffect:' || id, xmin::text, xmin = pg_current_xact_id()::xid FROM "ActiveEffect" WHERE "campaignId" = $1
  UNION ALL SELECT 'row:MapArea:' || a.id, a.xmin::text, a.xmin = pg_current_xact_id()::xid FROM "MapArea" a JOIN "Map" m ON m.id = a."mapId" WHERE m."campaignId" = $1
  UNION ALL SELECT 'row:TimeClock:' || key, xmin::text, xmin = pg_current_xact_id()::xid FROM "TimeClock" WHERE "campaignId" = $1`;

const TEXT = { scalarType: 'string', arity: 'scalar' } as const;
/** One of the ids in the first argument, a JSON list. */
const AMONG = (column: string) => `${column} IN (SELECT jsonb_array_elements_text($1::jsonb))`;
const ask = async (db: Queryable, sql: string, args: string[]): Promise<unknown[][]> => (await db.queryRaw({ sql, args, argTypes: args.map(() => TEXT) })).rows;

/** What one walk writes, and whether it was alone in it. */
export class WalkWrites {
  /** Each value the walk wrote, or was about to, as it was before, as JSON text; null for a row it made. */
  private readonly kept = new Map<string, string | null>();
  /** The rows of `kept`: a map's values have a key for each column. */
  private readonly rows = new Set<string>();
  /** Every state of a row met so far or made by the walk, so that one rolled back is known again. */
  private readonly met = new Set<string>();
  private there: ReadonlySet<string> = new Set();
  /** Rows the walk deleted. */
  private readonly gone = new Set<string>();
  /** Somebody else wrote to a row of the walk's. */
  private disturbed = false;
  private over = false;

  constructor(private readonly campaignId: string, private readonly mapId: string) {}

  /** Do a part of the walk: what it writes is the walk's. */
  run<T>(work: () => Promise<T>): Promise<T> {
    const watcher: WriteWatcher = {
      before: async (db, write) => { if (!this.over) await this.beforeWrite(db, write); },
      after: async (db, write) => { if (!this.over) await this.afterWrite(db, write); },
    };
    return watchWrites(watcher, work);
  }

  private keep(row: string, key: string, text: string | null): void {
    this.rows.add(row);
    if (!this.kept.has(key)) this.kept.set(key, text);
  }

  /** Every row's last writer. A new state the walk did not write is somebody else's; that matters where the row is one of the walk's. */
  private async look(db: Queryable, deletes: boolean): Promise<Map<string, boolean>> {
    const found = new Map<string, boolean>();
    for (const [name, by, own] of await ask(db, WRITTEN_BY, [this.campaignId])) {
      const [key, mine] = [String(name), own === true];
      found.set(key, mine);
      if (!mine && this.rows.has(key) && !this.met.has(`${key} ${String(by)}`)) this.disturbed = true;
      this.met.add(`${key} ${String(by)}`);
    }
    for (const key of this.there) {
      if (found.has(key)) continue;
      if (deletes) this.gone.add(key);
      else if (!this.gone.has(key) && this.rows.has(key)) this.disturbed = true;
    }
    return found;
  }

  private async beforeWrite(db: Queryable, write: Sql): Promise<void> {
    const table = tableOf(write.sql);
    if (!table) return;
    const found = await this.look(db, false);
    this.there = new Set(found.keys());
    const prefix = keyOf(table, '');
    const ids = [...found.keys()].filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
    const named = new Set((write.args as unknown[]).flat().filter((arg): arg is string => typeof arg === 'string'));
    const hit = ids.filter((id) => named.has(id));
    const inserts = /^\s*INSERT/i.test(write.sql);
    // A change that does not pick its rows may write any of them; a new row is known by being there afterwards.
    const wanted = inserts || (hit.length > 0 && picksRows(write.sql)) ? hit : ids;
    if (wanted.length === 0) return;
    const list = JSON.stringify(wanted);
    if (table === 'Map') {
      // Only the columns the statement writes: a walk that opens no door reads no walls.
      for (const column of MAP_COLUMNS.filter((c) => write.sql.includes(`"${c}"`))) {
        const lacking = wanted.filter((id) => !this.kept.has(`map:${id}:${column}`));
        if (lacking.length === 0) continue;
        for (const [id, text] of await ask(db, `SELECT id, COALESCE("${column}"::text, 'null') FROM "Map" WHERE ${AMONG('id')}`, [JSON.stringify(lacking)])) this.keep(`map:${String(id)}`, `map:${String(id)}:${column}`, String(text));
      }
      return;
    }
    if (wanted.every((id) => this.kept.has(keyOf(table, id)))) return;
    const [by, value] = table === 'Character' ? ['id', 't.data::text'] : [CLOCKED[table], 'to_jsonb(t)::text'];
    const own = table === 'TimeClock' ? ` AND t."campaignId" = $2` : '';
    for (const [id, text] of await ask(db, `SELECT t."${by}", ${value} FROM "${table}" t WHERE ${AMONG(`t."${by}"`)}${own}`, [list, ...(own ? [this.campaignId] : [])])) this.keep(keyOf(table, String(id)), keyOf(table, String(id)), String(text));
  }

  private async afterWrite(db: Queryable, write: Sql): Promise<void> {
    const table = tableOf(write.sql);
    if (!table) return;
    const found = await this.look(db, /^\s*DELETE/i.test(write.sql));
    const counts = table !== 'Map' || MAP_COLUMNS.some((column) => write.sql.includes(`"${column}"`));
    for (const [key, mine] of found) {
      if (!mine || this.rows.has(key) || !key.startsWith(keyOf(table, ''))) continue;
      // A row that was not there before is the walk's own. One that was, and was not foreseen, cannot be given back: better no undo than half of one.
      if (!this.there.has(key)) this.keep(key, key, null);
      else if (counts) this.disturbed = true;
    }
    this.there = new Set(found.keys());
  }

  /** The walk is over: what takes it back, or null where it was not alone. `calendar`: as it was, and as the walk left it. Under the map's lock. */
  async undo(tx: Prisma.TransactionClient, calendar: { was: unknown; left: unknown }): Promise<Undo | null> {
    this.over = true;
    if (!this.kept.has(`map:${this.mapId}:travel`)) return null;
    const maps = [...new Set([...OWN_COLUMNS.map((column) => `map:${this.mapId}:${column}`), ...[...this.kept.keys()].filter((key) => key.startsWith('map:'))])];
    const after = await fingerprints(tx, this.campaignId, maps);
    // Asked after the hashes are read: what somebody else wrote until then is in them, and is seen here.
    await this.look({ queryRaw: async ({ sql, args }) => ({ columnNames: [], columnTypes: [], rows: (await tx.$queryRawUnsafe<Array<Record<string, unknown>>>(sql, ...args)).map((row) => Object.values(row)) }) }, false);
    if (this.disturbed) return null;
    if (after.calendar !== await hashInDb(tx, calendar.left)) return null;
    const changed = [...this.kept].filter(([key, text]) => (text === null ? key in after : after[key] !== hashOf(text)));
    return {
      before: { ...(JSON.stringify(calendar.was) !== JSON.stringify(calendar.left) && { calendar: calendar.was ?? null }), ...Object.fromEntries(changed.map(([key, text]) => [key, text === null ? null : JSON.parse(text) as unknown])) },
      after,
    };
  }
}

const hashInDb = async (tx: Prisma.TransactionClient, value: unknown): Promise<string> =>
  (await tx.$queryRaw<Array<{ hash: string }>>`SELECT md5(${JSON.stringify(value ?? null)}::jsonb::text) AS hash`)[0]!.hash;

/** A hash of everything a walk may not find changed: the calendar, every sheet, every row that counts time, and these values of maps. */
async function fingerprints(db: Db, campaignId: string, maps: readonly string[]): Promise<Record<string, string>> {
  type Row = { key: string; hash: string };
  const rows = [
    ...await db.$queryRaw<Row[]>`SELECT 'calendar' AS key, md5(COALESCE(calendar::text, 'null')) AS hash FROM "Campaign" WHERE id = ${campaignId}`,
    ...await db.$queryRaw<Row[]>`SELECT 'character:' || id AS key, md5(data::text) AS hash FROM "Character" WHERE "campaignId" = ${campaignId}`,
  ];
  for (const table of Object.keys(CLOCKED) as Clocked[]) {
    rows.push(...await db.$queryRaw<Row[]>`SELECT ${`row:${table}:`} || t.${Prisma.raw(`"${CLOCKED[table]}"`)} AS key, md5(to_jsonb(t)::text) AS hash FROM ${Prisma.raw(`"${table}"`)} t WHERE ${ofCampaign(table, campaignId)}`);
  }
  for (const column of MAP_COLUMNS) {
    const ids = maps.filter((key) => key.endsWith(`:${column}`)).map((key) => key.split(':')[1]!);
    if (ids.length > 0) rows.push(...await db.$queryRaw<Row[]>`SELECT 'map:' || id || ${`:${column}`} AS key, md5(COALESCE(${Prisma.raw(`"${column}"`)}::text, 'null')) AS hash FROM "Map" WHERE id = ANY(${ids}::text[])`);
  }
  return Object.fromEntries(rows.map(({ key, hash }) => [key, hash]));
}

/** As fingerprints has the journey of a map. */
export const travelHash = async (tx: Prisma.TransactionClient, mapId: string): Promise<string> => (await tx.$queryRaw<Array<{ hash: string }>>`SELECT md5("travel"::text) AS hash FROM "Map" WHERE id = ${mapId}`)[0]!.hash;

// ── Taking it back ──

const stillAsLeft = ({ after }: Undo, now: Record<string, string>): boolean =>
  Object.entries(after).every(([key, hash]) => now[key] === hash) && Object.keys(now).every((key) => !key.startsWith('row:') || key in after);

/** The last walk on this map can be taken back no more: the fight has begun, or its numbers were confirmed by hand. */
export async function dropUndo(campaignId: string, mapId: string, db: Db = prisma): Promise<void> {
  await db.travelWalk.updateMany({ where: { campaignId, mapId }, data: { undo: Prisma.DbNull } });
  await db.$executeRaw`UPDATE "Map" SET "travel" = jsonb_set("travel", '{canTakeBack}', 'false') WHERE id = ${mapId} AND "travel" IS NOT NULL`;
}

const stored = (value: unknown) => (value === null || value === undefined ? Prisma.DbNull : toJson(value));

async function putBack(tx: Prisma.TransactionClient, campaignId: string, before: Values): Promise<void> {
  const columns = new Map<string, Partial<Record<Column, unknown>>>();
  for (const [key, value] of Object.entries(before)) {
    const [kind, name = '', rest = ''] = [key.split(':')[0], key.split(':')[1], key.split(':').slice(2).join(':')];
    if (kind === 'calendar') await tx.campaign.update({ where: { id: campaignId }, data: { calendar: stored(value) }, select: { id: true } });
    else if (kind === 'character') await tx.character.update({ where: { id: name }, data: { data: toJson(value) }, select: { id: true } });
    else if (kind === 'map') columns.set(name, { ...columns.get(name), [rest]: value });
    else {
      const table = name as Clocked;
      const [into, by] = [Prisma.raw(`"${table}"`), Prisma.raw(`"${CLOCKED[table]}"`)];
      await tx.$executeRaw`DELETE FROM ${into} t WHERE t.${by} = ${rest} AND ${ofCampaign(table, campaignId)}`;
      if (value) await tx.$executeRaw`INSERT INTO ${into} SELECT * FROM jsonb_populate_record(NULL::${into}, ${JSON.stringify(value)}::jsonb)`;
    }
  }
  for (const [id, { travel, fogData, ...lists }] of columns) {
    await tx.map.update({
      where: { id },
      data: {
        ...Object.fromEntries(Object.entries(lists).map(([column, value]) => [column, toJson(value)])),
        ...(fogData !== undefined && { fogData: stored(fogData) }),
        // The walk before this one is no longer kept.
        ...(travel !== undefined && { travel: stored(travel && { ...travel, canTakeBack: false }) }),
      },
      select: { id: true },
    });
  }
}

/** The last walk on this map undone, for who has the campaign's turn (services/travelDay.ts inTurn). False, with nothing changed, where something else has happened since. */
export async function takeBackWalk(campaignId: string, userId: string, mapId: string): Promise<boolean> {
  const walk = await prisma.travelWalk.findFirst({ where: { campaignId, mapId, undo: { not: Prisma.DbNull } }, orderBy: { createdAt: 'desc' } });
  if (!walk) return false;
  const undo = walk.undo as unknown as Undo;
  const idsOf = (kind: string) => [...new Set(Object.keys(undo.before).filter((key) => key.startsWith(`${kind}:`)).map((key) => key.split(':')[1]!))].sort();
  const [maps, characters] = [idsOf('map'), idsOf('character')];
  const back = await withMapsLocked([...maps, mapId], async (tx) => {
    // The one order of every writer here: the maps, the sheets, the campaign. An effect's row locks its campaign's key after the sheet too.
    for (const id of characters) await holdCharacter(tx, id);
    await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
    if (!stillAsLeft(undo, await fingerprints(tx, campaignId, Object.keys(undo.after).filter((key) => key.startsWith('map:'))))) return false;
    await putBack(tx, campaignId, undo.before);
    await tx.travelWalk.delete({ where: { campaignId_dayId: { campaignId, dayId: walk.dayId } } });
    return true;
  });
  if (!back) {
    await dropUndo(campaignId, mapId);
    return false;
  }
  // A rest that was offered with the night before the walk is offered no more.
  await bestEffort('rest cards after a walk was taken back', () => withdrawRests(getSocketInstance(), campaignId, walk.createdAt));
  if ('calendar' in undo.before) sendCalendar(campaignId, undo.before.calendar);
  await bestEffort('sheets after a walk was taken back', async () => {
    for (const character of await prisma.character.findMany({ where: { id: { in: characters } } })) {
      await emitCharacterUpdated(campaignId, character, { characterId: character.id, userId, tokensChanged: false });
      await emitHitPoints(getSocketInstance(), campaignId, character.id);
    }
  });
  if (Object.keys(undo.before).some((key) => key.startsWith('row:'))) {
    await resendEffects(campaignId);
    for (const id of maps) await bestEffort('areas after a walk was taken back', () => resendAreas(campaignId, id));
  }
  // The map they walked on goes with its fog (services/travelMap.ts).
  await bestEffort('maps after a walk was taken back', () => afterMaps(campaignId, maps.filter((id) => id !== mapId)));
  return true;
}
