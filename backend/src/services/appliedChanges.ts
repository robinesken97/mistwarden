// Added for Mistwarden on 2027-01-02.
/**
 * What applying a combat event changes, kept for the DM's Undo (services/takeBack.ts).
 *
 * An event lands through many services: hit points, temporary ones and forms, death saves, a concentration that ends with the effects and areas
 * it held, conditions, wards, states that are over. None of them is listed here. `recordApplied` watches the statements the work itself
 * writes with (config/writeWatch.ts) and stores beside each, in the same transaction, what it changed (AppliedChange): both stand or neither
 * does, and what somebody else writes meanwhile is never in it. As the row is locked by then, the ids count up in the order of the changes to one creature.
 *
 * Hit points are kept as what was dealt or healed, with what stood before and after (utils/takeBack.ts). The writers say how much it was
 * (`noteHitPoints`), since a blow past 0 cannot be read off the numbers; where none says so, it is the difference.
 *
 * `landsOn`: the target the work is for. Without one a change is the target's whose row it is, else the whole event's.
 */

import { AsyncLocalStorage } from 'async_hooks';
import { isDeepStrictEqual } from 'util';
import { prisma } from '../config/database';
import { watchWrites, type Queryable, type Sql } from '../config/writeWatch';
import { toJson } from '../utils/prisma-json';
import { change as changePools, differences, type Difference, type HpChange, type HpLink, type Pools } from '../utils/takeBack';
import type { CombatEvent } from '../utils/rules/effects/combatEvent';
import { getState } from '../websocket/initiativeState';

type Plain = Record<string, unknown>;
export type ChangeKind = 'sheet' | 'token' | 'effect' | 'area' | 'hitPoints' | 'reaction';
/**
 * AppliedChange.change, by its kind: the differences of a sheet, a token or an effect that went on (`kept`: those an undo left alone); a whole
 * token, effect or area that came (`was` null) or went (`is` null), an effect with the fight's round then; a link of the hit points' chain,
 * of a sheet or a token; the turn a reaction belongs to.
 */
export type Change =
  | { differences: Difference[]; kept?: Difference[] }
  | { was: Plain | null; is: Plain | null; round?: number }
  | (HpLink & { of: 'sheet' | 'token' })
  | { turnsBegun: number };

interface Recording { campaignId: string; eventId: string; targets: ReadonlyArray<{ tokenId: string; characterId?: string }>; on?: string; spent?: true; whole: { over?: true; did?: { rowId: string } & { change: HpChange } } }
const recordings = new AsyncLocalStorage<Recording>();

/** Do the work of applying `event`, keeping what it changes. */
export function recordApplied<T>(campaignId: string, event: Pick<CombatEvent, 'id' | 'targets'>, work: () => Promise<T>): Promise<T> {
  return record({ campaignId, eventId: event.id, targets: event.targets.map((t) => t.creature), whole: {} }, work);
}

/** What one of the event's targets pays for a reaction against it, before the event is applied: taken back with the rest. Anybody else's is not kept. */
export async function recordSpent<T>(campaignId: string, event: Pick<CombatEvent, 'id' | 'targets'> | null, tokenId: string, work: () => Promise<T>): Promise<T> {
  if (!event?.targets.some((t) => t.creature.tokenId === tokenId)) return work();
  return record({ campaignId, eventId: event.id, targets: event.targets.map((t) => t.creature), on: tokenId, spent: true, whole: {} }, work);
}

async function record<T>(recording: Recording, work: () => Promise<T>): Promise<T> {
  // By the statement: two of them may be under way on two connections.
  const seen = new WeakMap<Sql, Seen>();
  try {
    return await recordings.run(recording, () => watchWrites({
      before: async (db, write) => {
        const was = recording.whole.over ? null : await look(db, write, recording.campaignId);
        if (was) seen.set(write, was);
      },
      after: async (db, write) => {
        const was = seen.get(write);
        if (was) await keep(db, write, was, recordings.getStore() ?? recording);
      },
    }, work));
  } finally {
    // What the work left running goes its own way: it ran on from the event.
    recording.whole.over = true;
  }
}

/** The part of the work that is for this target (a token id). */
export function landsOn<T>(tokenId: string, work: () => Promise<T>): Promise<T> {
  const now = recordings.getStore();
  return now ? recordings.run({ ...now, on: tokenId }, work) : work();
}

/** Said right before the hit points of this sheet or token are written: what is done to them, all of it, also what goes past 0 or the maximum. */
export function noteHitPoints(rowId: string, change: HpChange): void {
  const now = recordings.getStore();
  if (now && !now.whole.over) now.whole.did = { rowId, change };
}

// ── Each statement ──

const TABLES = { Character: 'sheet', Map: 'token', ActiveEffect: 'effect', MapArea: 'area' } as const;
type Table = keyof typeof TABLES;
const tableOf = (sql: string): Table | undefined => (Object.keys(TABLES) as Table[]).find((t) => new RegExp(`^\\s*(?:INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+(?:"[^"]+"\\.)?"${t}"`, 'i').test(sql));
interface Row { value: unknown; mine: boolean }
interface Seen { table: Table; rows: Map<string, Row> }

const TEXT = { scalarType: 'string', arity: 'scalar' } as const;
const ask = async (db: Queryable, sql: string, args: string[]) => (await db.queryRaw({ sql, args, argTypes: args.map(() => TEXT) })).rows;
const MINE = 't.xmin = pg_current_xact_id()::xid';

/** The rows a statement may write, as they are now: of sheets and maps the ones it names, of effects and areas the campaign's. */
async function look(db: Queryable, write: Sql, campaignId: string): Promise<Seen | null> {
  const table = tableOf(write.sql);
  if (!table || (table === 'Map' && !write.sql.includes('"tokens"'))) return null;
  const named = JSON.stringify((write.args as unknown[]).flat().filter((a) => typeof a === 'string' && a.length <= 64));
  const rows = table === 'Character' ? await ask(db, `SELECT t.id, jsonb_build_object('system', t."gameSystem", 'data', t.data)::text, ${MINE} FROM "Character" t WHERE t."campaignId" = $1 AND t.id IN (SELECT jsonb_array_elements_text($2::jsonb))`, [campaignId, named])
    : table === 'Map' ? await ask(db, `SELECT t.id, t.tokens::text, ${MINE} FROM "Map" t WHERE t."campaignId" = $1 AND t.id IN (SELECT jsonb_array_elements_text($2::jsonb))`, [campaignId, named])
      : table === 'ActiveEffect' ? await ask(db, `SELECT t.id, to_jsonb(t)::text, ${MINE} FROM "ActiveEffect" t WHERE t."campaignId" = $1`, [campaignId])
        : await ask(db, `SELECT t.id, to_jsonb(t)::text, ${MINE} FROM "MapArea" t JOIN "Map" m ON m.id = t."mapId" WHERE m."campaignId" = $1`, [campaignId]);
  return { table, rows: new Map(rows.map(([id, text, mine]) => [String(id), { value: JSON.parse(String(text ?? 'null')) as unknown, mine: mine === true }])) };
}

async function keep(db: Queryable, write: Sql, { table, rows: was }: Seen, now: Recording): Promise<void> {
  const is = (await look(db, write, now.campaignId))!.rows;
  const didTo = (id: string): HpChange | undefined => {
    const { did } = now.whole;
    if (did?.rowId !== id) return undefined;
    delete now.whole.did;
    return did.change;
  };
  const store = (kind: ChangeKind, rowId: string, change: Change, of: { characterId?: unknown; tokenId?: unknown }, mapId: string | null = null) => ask(db,
    `INSERT INTO "AppliedChange" ("campaignId", "eventId", "targetId", "kind", "rowId", "mapId", "change", "spent") VALUES ($1, $2, NULLIF($3, ''), $4, $5, NULLIF($6, ''), $7::jsonb, $8::boolean)`,
    [now.campaignId, now.eventId, now.on ?? now.targets.find((t) => t.tokenId === of.tokenId || (!!t.characterId && t.characterId === of.characterId))?.tokenId ?? '', kind, rowId, mapId ?? '', JSON.stringify(change), String(now.spent === true)]);

  if (table === 'Character') {
    for (const [id, { value }] of is) {
      const [before, after] = [was.get(id)?.value, value] as Array<{ system: string | null; data: Plain } | undefined>;
      if (!before || !after) continue;
      const pools = linkOf(sheetPools(before.system, before.data), sheetPools(after.system, after.data), didTo(id), formMax(before.data));
      if (pools) await store('hitPoints', id, { of: 'sheet', ...pools }, { characterId: id });
      const rest = differences(before.data, after.data, sheetPools(before.system, before.data) ? NOT_OF_A_SHEET : CONDITIONS);
      if (rest.length > 0) await store('sheet', id, { differences: rest }, { characterId: id });
    }
    return;
  }
  if (table === 'Map') {
    for (const [mapId, { value }] of is) {
      const [before, after] = [was.get(mapId)?.value, value].map((list) => new Map((Array.isArray(list) ? list as Plain[] : []).map((t) => [String(t.id), t])));
      for (const id of new Set([...before.keys(), ...after.keys()])) {
        const [a, b] = [before.get(id), after.get(id)];
        const of = { tokenId: id, characterId: (a ?? b)!.characterId };
        if (!a || !b) { await store('token', id, { was: a ?? null, is: b ?? null }, of, mapId); continue; }
        const pools = !!a.turned === !!b.turned ? linkOf(tokenPools(a), tokenPools(b), didTo(id)) : null;
        if (pools) await store('hitPoints', id, { of: 'token', ...pools }, of, mapId);
        const rest = differences(a, b, !!a.turned === !!b.turned && tokenPools(a) ? NOT_OF_A_TOKEN : CONDITIONS);
        // An effect that changes the size settles it itself (services/effectSize.ts); a form that came or went is the token's own.
        const ownSize = rest.some((d) => d.path[0] === 'turned' || d.path[0] === 'imageUrl');
        const kept = ownSize ? rest : rest.filter((d) => d.path[0] !== 'size');
        if (kept.length > 0) await store('token', id, { differences: kept }, of, mapId);
      }
    }
    return;
  }
  const deletes = /^\s*DELETE/i.test(write.sql);
  const kind = TABLES[table];
  for (const id of new Set([...was.keys(), ...is.keys()])) {
    const [a, b] = [was.get(id), is.get(id)];
    const row = (a ?? b)!.value as Plain;
    const of = { tokenId: row.targetTokenId ?? undefined, characterId: row.targetCharacterId ?? undefined };
    const mapId = typeof row.mapId === 'string' ? row.mapId : null;
    if (b && !b.mine) continue;
    if (a && !b && !(deletes && goesBy(write, id))) continue;
    const whole = { was: (a?.value ?? null) as Plain | null, is: (b?.value ?? null) as Plain | null };
    if (!a || !b) await store(kind, id, { ...whole, ...(getState(now.campaignId).active && { round: getState(now.campaignId).round }) }, of, mapId);
    else {
      // The conditions a row set come and go with the row (services/effectConditions.ts).
      const rest = differences(a.value, b.value, new Set(['setConditions']));
      if (rest.length > 0) await store(kind, id, { differences: rest }, of, mapId);
    }
  }
}
/** Whether a DELETE meant this row: by its id, or by something else than ids. */
const goesBy = (write: Sql, id: string): boolean => (write.args as unknown[]).flat().includes(id) || !/"id"/i.test(/\bWHERE\b([\s\S]*)$/i.exec(write.sql)?.[1] ?? '');

// ── Hit points ──

const CONDITIONS: ReadonlySet<string> = new Set(['conditions', 'hiddenConditions']);
const NOT_OF_A_SHEET: ReadonlySet<string> = new Set([...CONDITIONS, 'hp.current', 'hp.temporary', 'hp.form.current']);
const NOT_OF_A_TOKEN: ReadonlySet<string> = new Set([...CONDITIONS, 'hp.current', 'hp.temp']);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A 5E or Fantasy d20 sheet's hit points; null for one that keeps them elsewhere, whose numbers go as any other value. */
export function sheetPools(system: string | null, sheet: unknown): Pools | null {
  const hp = (sheet as { hp?: Plain } | null)?.hp;
  const current = num(hp?.current);
  if ((system !== 'FIFTH_EDITION' && system !== 'FANTASY_D20') || !hp || current === null) return null;
  return { current, temp: Math.max(0, num(hp.temporary) ?? 0), form: num((hp.form as Plain | undefined)?.current) };
}
const formMax = (sheet: unknown) => num(((sheet as { hp?: Plain } | null)?.hp?.form as Plain | undefined)?.maximum) ?? undefined;

/** A token's own hit points; those of the form a spell gave it while it is in one. */
export function tokenPools(token: unknown): Pools | null {
  const hp = (token as { hp?: Plain | null } | null)?.hp;
  const current = num(hp?.current);
  return current === null ? null : { current, temp: Math.max(0, num(hp!.temp) ?? 0), form: null };
}

function linkOf(before: Pools | null, after: Pools | null, said: HpChange | undefined, formMaximum?: number): HpLink | null {
  if (!before || !after) return null;
  const all = (p: Pools) => p.current + p.temp + (p.form ?? 0);
  // A hit that changed nothing because nothing was left is a link too: it counts once an earlier one is taken back.
  if (!said && isDeepStrictEqual(before, after)) return null;
  const did: HpChange = said ? { ...said, ...('amount' in said && formMaximum !== undefined && { formMax: formMaximum }) }
    : after.current === before.current && after.form === before.form && after.temp > before.temp ? { grant: after.temp }
      : { amount: all(after) - all(before), max: Math.max(before.current, after.current), ...(formMaximum !== undefined && { formMax: formMaximum }) };
  // What was said and what happened must be the same thing, or playing it again would not be.
  const fits = changePools(before, did);
  return { before, after, did: isDeepStrictEqual(fits, after) ? did : { amount: all(after) - all(before), max: Math.max(before.current, after.current) } };
}

// ── With the event ──

/** One of the event's targets spent its reaction against it. Kept in the fight's memory, so no statement tells of it. */
export async function noteReaction(campaignId: string, event: Pick<CombatEvent, 'id' | 'targets'>, tokenId: string): Promise<void> {
  if (!event.targets.some((t) => t.creature.tokenId === tokenId)) return;
  const change: Change = { turnsBegun: getState(campaignId).turnsBegun?.[tokenId] ?? 0 };
  await prisma.appliedChange.create({ data: { campaignId, eventId: event.id, targetId: tokenId, kind: 'reaction', rowId: tokenId, change: toJson(change), spent: true } });
}

/** An applied event that changed something says so, for the DM's card. */
export async function markUndoable(event: CombatEvent): Promise<void> {
  if (event.stage !== 'applied' || event.undoable || (await prisma.appliedChange.count({ where: { eventId: event.id, spent: false } })) === 0) return;
  await prisma.$executeRaw`UPDATE "CombatEvent" SET "data" = "data" || '{"undoable": true}'::jsonb WHERE id = ${event.id}`;
  event.undoable = true;
}
