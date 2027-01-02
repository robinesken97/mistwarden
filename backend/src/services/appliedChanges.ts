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
 * A concentration save belongs to the hit it is for, whenever it is answered: what its failure ends is kept with that event too (`recordLater`,
 * services/concentrationHits.ts).
 *
 * `landsOn`: the target the work is for. Without one a change is the target's whose row it is, else the whole event's.
 */

import { AsyncLocalStorage } from 'async_hooks';
import { isDeepStrictEqual } from 'util';
import type { GameSystem, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { unwatched, watchWrites, type Queryable, type Sql } from '../config/writeWatch';
import { toJson } from '../utils/prisma-json';
import { absorbs } from '../utils/rules/effects/buffers';
import { collectModifiers, hpMaxBonus } from '../utils/rules/effects/evaluate';
import { readEffects } from '../utils/rules/effects/model';
import { effectiveMaxHitPoints } from '../utils/rules/hitPoints';
import { exhaustionRuleOf, poolRemaining, readFeaturePool } from '../utils/rules/fifthEdition';
import { change as changePools, differences, type Difference, type HpChange, type HpLink, type Pools, type Saves, type WardLeft } from '../utils/takeBack';
import type { PendingConcentrationSave } from '../utils/concentrationSaves';
import type { WallSegment } from '../types/walls';
import type { CombatEvent } from '../utils/rules/effects/combatEvent';
import { getState } from '../websocket/initiativeState';
import { wardOf } from './pointWards';

type Plain = Record<string, unknown>;
export type ChangeKind = 'sheet' | 'token' | 'effect' | 'area' | 'hitPoints' | 'reaction' | 'ward' | 'wall' | 'ranOn';
/**
 * AppliedChange.change, by its kind: the differences of a sheet, a token or an effect that went on (`kept`: those an undo left alone); a whole
 * token, effect or area that came (`was` null) or went (`is` null), an effect with the fight's round then; a link of the hit points' chain,
 * of a sheet or a token; the turn a reaction belongs to. A `ward` is the row of one that damage used up: no change to take back by itself, as the chain
 * says what is left of a ward, but what it is made of again. A `wall` is what a door or wall piece lost to the event (services/structures.ts), and how it was. A `ranOn` changed nothing of the event's: it names what stays (`ranOnLater`).
 */
export type Change =
  | { differences: Difference[]; kept?: Difference[] }
  | { was: Plain | null; is: Plain | null; round?: number }
  | (HpLink & { of: 'sheet' | 'token' })
  | { turnsBegun: number }
  | { lost: number; before: WallSegment }
  | { says: string };

interface Recording { campaignId: string; eventId: string; targets: ReadonlyArray<{ tokenId: string; characterId?: string }>; on?: string; spent?: true; /** Of a sheet, its concentration alone: the rest of a save of the whole sheet is its writer's. */ concentrationOnly?: true; whole: { over?: true; did?: Said; /** The wards whose rows the chain looks after: those of the last hit. */ wards?: ReadonlySet<string> } }
interface Said { rowId: string; change: Extract<HpChange, { amount: number }>; /** The effects that are wards, as they stood before; null where wards do not count. */ wards: WardLeft[] | null; saves: boolean }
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

/** Work done after the event was applied that is its own all the same, for this one of its targets. */
export const recordLater = <T>(campaignId: string, { eventId, targetId }: { eventId: string; targetId: string | null }, work: () => Promise<T>, concentrationOnly = false): Promise<T> =>
  record({ campaignId, eventId, targets: [], ...(targetId && { on: targetId }), ...(concentrationOnly && { concentrationOnly: true as const }), whole: {} }, work);

/** Whether what is done now is kept for an Undo: work it would leave running is to be waited for. */
export const isRecording = (): boolean => { const now = recordings.getStore(); return !!now && !now.whole.over; };
/** Work that an event sets off and that finds its own event, if any (a creature's concentration save). */
export const notRecorded = <T>(work: () => Promise<T>): Promise<T> => recordings.run(undefined as unknown as Recording, () => unwatched(work));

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

/**
 * Said right before the hit points of this sheet or token are written: what is done to them, all of it, also what a ward takes and what goes past 0 or the
 * maximum (`max`, the one in force). `wards`: as the damage found them, null where it meets none; `saves`: the app counts its death saves.
 */
export function noteHitPoints(rowId: string, change: Said['change'], { wards = null, saves = false }: { wards?: WardLeft[] | null; saves?: boolean } = {}): void {
  const now = recordings.getStore();
  if (now && !now.whole.over) now.whole.did = { rowId, change, wards, saves };
}

// ── Each statement ──

const TABLES = { Character: 'sheet', Map: 'token', ActiveEffect: 'effect', MapArea: 'area' } as const;
type Table = keyof typeof TABLES;
const tableOf = (sql: string): Table | undefined => (Object.keys(TABLES) as Table[]).find((t) => new RegExp(`^\\s*(?:INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+(?:"[^"]+"\\.)?"${t}"`, 'i').test(sql));
interface Row { value: unknown; mine: boolean }
export interface Seen { table: Table; rows: Map<string, Row> }

const TEXT = { scalarType: 'string', arity: 'scalar' } as const;
const ask = async (db: Queryable, sql: string, args: string[]) => (await db.queryRaw({ sql, args, argTypes: args.map(() => TEXT) })).rows;
const MINE = 't.xmin = pg_current_xact_id()::xid';

/** The rows a statement may write, as they are now: of sheets and maps the ones it names, of effects and areas the campaign's. */
export async function look(db: Queryable, write: Sql, campaignId: string): Promise<Seen | null> {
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
  const didTo = (id: string): Said | undefined => {
    const { did } = now.whole;
    if (did?.rowId !== id) return undefined;
    delete now.whole.did;
    now.whole.wards = new Set(did.wards?.map((w) => w.id));
    return did;
  };
  const store = (kind: ChangeKind, rowId: string, change: Change, of: { characterId?: unknown; tokenId?: unknown }, mapId: string | null = null) => ask(db,
    `INSERT INTO "AppliedChange" ("campaignId", "eventId", "targetId", "kind", "rowId", "mapId", "change", "spent") VALUES ($1, $2, NULLIF($3, ''), $4, $5, NULLIF($6, ''), $7::jsonb, $8::boolean)`,
    [now.campaignId, now.eventId, now.on ?? now.targets.find((t) => t.tokenId === of.tokenId || (!!t.characterId && t.characterId === of.characterId))?.tokenId ?? '', kind, rowId, mapId ?? '', JSON.stringify(change), String(now.spent === true)]);

  if (table === 'Character') {
    for (const [id, { value }] of is) {
      const [before, after] = [was.get(id)?.value, value] as Array<{ system: string | null; data: Plain } | undefined>;
      if (!before || !after) continue;
      const link = now.concentrationOnly ? null : linkOf(sheetPools(before.system, before.data), sheetPools(after.system, after.data), didTo(id), before.data, after.data);
      if (!link?.before.wards) delete now.whole.wards;
      if (link) await store('hitPoints', id, { of: 'sheet', ...link, ...owedOf(before.data, after.data) }, { characterId: id });
      const rest = differences(before.data, after.data, sheetPools(before.system, before.data) ? NOT_OF_A_SHEET : CONDITIONS)
        .filter((d) => !now.concentrationOnly || d.path[0] === 'concentration' || d.path[0] === 'activeEffects')
        .filter((d) => !(link && isSaveOwed(d)) && !(link?.before.saves && d.path[0] === 'deathSaves') && !(link?.before.wards && isPoolOfWard(before.data, d)));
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
        const link = !!a.turned === !!b.turned ? linkOf(tokenPools(a), tokenPools(b), didTo(id)) : null;
        if (link && !link.before.wards) delete now.whole.wards;
        if (link) await store('hitPoints', id, { of: 'token', ...link, ...owedOf(a, b) }, of, mapId);
        const rest = differences(a, b, !!a.turned === !!b.turned && tokenPools(a) ? NOT_OF_A_TOKEN : CONDITIONS);
        // To another plane and back it goes with the effect that takes it there, as conditions do (services/planes.ts): to a free place, not into who stands there now.
        const crossed = rest.some((d) => d.path[0] === 'away') && rest.some((d) => d.path[0] === 'layer');
        const kept = rest.filter((d) => !(link && isSaveOwed(d)) && !(crossed && (d.path[0] === 'away' || d.path[0] === 'layer')));
        if (kept.length > 0) await store('token', id, { differences: kept }, of, mapId);
      }
    }
    return;
  }
  /** The effects on each sheet as the rows of this statement are gone through, for what each does to the maximum. */
  const on = new Map<string, Map<string, unknown>>();
  const deletes = /^\s*DELETE/i.test(write.sql);
  const kind = TABLES[table];
  for (const id of new Set([...was.keys(), ...is.keys()])) {
    const [a, b] = [was.get(id), is.get(id)];
    const row = (a ?? b)!.value as Plain;
    const of = { tokenId: row.targetTokenId ?? undefined, characterId: row.targetCharacterId ?? undefined };
    const mapId = typeof row.mapId === 'string' ? row.mapId : null;
    if (b && !b.mine) continue;
    if (a && !b && !(deletes && goesBy(write, id))) continue;
    const fight = getState(now.campaignId);
    const whole = { was: (a?.value ?? null) as Plain | null, is: (b?.value ?? null) as Plain | null, ...(fight.active && { round: fight.round }) };
    // What a hit took of a ward is in the hit's own link; of one it used up the row is kept, to be made of again.
    const byHit = kind === 'effect' && now.whole.wards?.has(id) === true;
    if (byHit && !b) await store('ward', id, whole, of);
    else if (!a || !b) {
      await store(kind, id, whole, of, mapId);
      const counts = kind === 'effect' ? await effectLink(db, now.campaignId, was, on, id, row, !b) : null;
      if (counts) await store('hitPoints', String(row.targetCharacterId ?? row.targetTokenId), { of: row.targetCharacterId ? 'sheet' : 'token', ...counts }, of);
    } else {
      // The conditions a row set come and go with the row (services/effectConditions.ts).
      const rest = differences(a.value, b.value, new Set(['setConditions', ...(byHit ? ['effect.absorbed'] : [])]));
      if (rest.length > 0) await store(kind, id, { differences: rest }, of, mapId);
    }
  }
}
/** Whether a DELETE meant this row: by its id, or by something else than ids. */
export const goesBy = (write: Sql, id: string): boolean => (write.args as unknown[]).flat().includes(id) || !/"id"/i.test(/\bWHERE\b([\s\S]*)$/i.exec(write.sql)?.[1] ?? '');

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
  const form = hp.form as Plain | undefined;
  return { current, temp: Math.max(0, num(hp.temporary) ?? 0), form: num(form?.current), max: null, wards: null, saves: null, ...(num(form?.current) !== null && { shape: String(form!.effectId ?? form!.name) }) };
}
const formMax = (sheet: unknown) => num(((sheet as { hp?: Plain } | null)?.hp?.form as Plain | undefined)?.maximum) ?? undefined;

const shapeOf = (turned: unknown): Pick<Pools, 'shape'> => (turned ? { shape: String((turned as Plain).effectId) } : {});

/** A token's own hit points; those of the form a spell gave it while it is in one. */
export function tokenPools(token: unknown): Pools | null {
  const hp = (token as { hp?: Plain | null } | null)?.hp;
  const current = num(hp?.current);
  return current === null ? null : { current, temp: Math.max(0, num(hp!.temp) ?? 0), form: null, max: num(hp!.max), wards: null, saves: null, ...shapeOf((token as Plain).turned) };
}

/** The pools of a sheet's features that damage meets as wards (rules/effects/buffers.ts), each as `pool:` and the feature's name. */
export function poolWards(sheet: unknown): WardLeft[] {
  const features = (sheet as { featuresAndTraits?: unknown } | null)?.featuresAndTraits;
  return (Array.isArray(features) ? features as Plain[] : []).flatMap((entry) => {
    const pool = entry && absorbs(entry) ? readFeaturePool(entry.pool) : undefined;
    if (!pool) return [];
    const left = poolRemaining(pool, sheet);
    return [{ id: `pool:${String(entry.name)}`, left, max: left + pool.used, stays: true as const }];
  });
}
const isPoolOfWard = (sheet: unknown, { path }: Difference): boolean => path[0] === 'featuresAndTraits' && path[2] === 'pool' && path[3] === 'used'
  && typeof path[1] === 'object' && poolWards(sheet).some((w) => w.id.slice('pool:'.length) === (path[1] as { named: string }).named || (sheet as { featuresAndTraits: Plain[] }).featuresAndTraits[(path[1] as { at: number }).at]?.name === w.id.slice('pool:'.length));

/** A concentration save that came with damage: the chain's (utils/takeBack.ts savesOwed). Those that went at 0 hit points are a difference as any. */
const isSaveOwed = (d: Difference): boolean => d.path.at(-1) === 'pendingSaves' && d.path.at(-2) === 'concentration' && 'came' in d && d.gone.length === 0;
/** What the save noted last says besides its numbers, where this change noted one. */
function owedOf(before: unknown, after: unknown): Pick<HpLink, 'owed' | 'cast'> {
  type Kept = { spell?: unknown; startedAt?: unknown; pendingSaves?: unknown };
  const heldBy = (holder: unknown) => { const h = holder as { concentration?: Kept; creatureState?: { concentration?: Kept } } | null | undefined; return h?.concentration ?? h?.creatureState?.concentration; };
  const savesOn = (holder: unknown) => { const list = heldBy(holder)?.pendingSaves; return Array.isArray(list) ? list as PendingConcentrationSave[] : []; };
  const [was, is] = [savesOn(before), savesOn(after)];
  const last = is.at(-1);
  const { spell, startedAt } = heldBy(after) ?? {};
  return is.length > was.length && last ? { cast: { spell, startedAt }, owed: { ...(last.hidden && { hidden: true as const }), ...(last.disadvantage && { disadvantage: true as const }) } } : {};
}

/** The counters of a sheet's death saves. */
export const savesOf = (sheet: unknown): Saves => {
  const { successes, failures } = ((sheet as { deathSaves?: Plain } | null)?.deathSaves ?? {}) as Plain;
  return { successes: num(successes) ?? 0, failures: num(failures) ?? 0 };
};

/**
 * What an effect that came, or went, is to the hit points of its creature: a ward, another maximum; null for neither. On a sheet with how it stood
 * right then, the maximum worked out from all effects on it: a second Aid raises nothing. A token's maximum is its own number, whatever effects say.
 */
async function effectLink(db: Queryable, campaignId: string, was: Seen['rows'], on: Map<string, Map<string, unknown>>, id: string, row: Plain, gone: boolean): Promise<HpLink | null> {
  if (row.pending === true) return null;
  const ward = wardOf({ id, effect: row.effect, createdAt: String(row.createdAt) }) ?? undefined;
  const sheetId = typeof row.targetCharacterId === 'string' ? row.targetCharacterId : null;
  const link = (max: number) => ({ effect: id, ...(ward && { ward }), ...(max && { max }), ...(gone && { gone: true as const }) });
  if (!sheetId) return ward ? { before: null, after: null, did: link(0) } : null;
  const held = on.get(sheetId) ?? new Map([...was].flatMap(([key, { value }]) => { const r = value as Plain; return r.targetCharacterId === sheetId && r.pending !== true ? [[key, r.effect] as const] : []; }));
  on.set(sheetId, held);
  const [[system, text, rules] = []] = await ask(db, `SELECT c."gameSystem"::text, c.data::text, g.rules::text FROM "Character" c JOIN "Campaign" g ON g.id = c."campaignId" WHERE c.id = $1 AND g.id = $2`, [sheetId, campaignId]);
  const data = sheetAsRead(system as GameSystem | null, JSON.parse(String(text ?? 'null')) as Prisma.JsonValue);
  const maximum = () => hpMaxBonus(data, collectModifiers({ sheet: data, applied: [...held.values()].flatMap((e) => readEffects([e]) ?? []) }), exhaustionRuleOf(JSON.parse(String(rules ?? 'null'))));
  const before = maximum();
  if (gone) held.delete(id); else held.set(id, row.effect);
  const by = maximum() - before;
  const pools = sheetPools(system as string | null, data);
  const stored = num((data as { hp?: Plain } | null)?.hp?.maximum);
  if (!pools || stored === null || (!ward && !by)) return null;
  const max = effectiveMaxHitPoints(stored, before);
  const start = { ...pools, max, current: Math.min(pools.current, max) };
  // `gone` takes off what it had given.
  const did = link(gone ? -by : by);
  return { before: start, after: changePools(start, did), did };
}

type Known = HpLink & { before: Pools; after: Pools };
const numbers = ({ current, temp, form }: Pools) => ({ current, temp, form });

function linkOf(before: Pools | null, after: Pools | null, said: Said | undefined, sheetBefore?: unknown, sheetAfter?: unknown): Known | null {
  if (!before || !after) return null;
  const formMaximum = formMax(sheetBefore);
  if (said) {
    const max = said.change.max ?? before.max;
    const did: HpChange = { ...said.change, ...(formMaximum !== undefined && { formMax: formMaximum }) };
    const start: Pools = { ...before, current: max === null ? before.current : Math.min(before.current, max), max, wards: said.wards && [...said.wards, ...poolWards(sheetBefore)], saves: said.saves ? savesOf(sheetBefore) : null };
    const end = changePools(start, did);
    // What was said and what happened must be the same thing, or playing it again would not be.
    if (isDeepStrictEqual(numbers(end), numbers(after))) {
      const counted = !said.saves || isDeepStrictEqual(end.saves, savesOf(sheetAfter));
      return { before: counted ? start : { ...start, saves: null }, after: counted ? end : { ...end, saves: null }, did };
    }
  } else if (isDeepStrictEqual(before, after)) return null;
  const all = (p: Pools) => p.current + p.temp + (p.form ?? 0);
  const did: HpChange = after.current === before.current && after.form === before.form && after.temp > before.temp ? { grant: after.temp }
    : { amount: all(after) - all(before), max: Math.max(before.current, after.current), ...(formMaximum !== undefined && { formMax: formMaximum }) };
  return { before, after, did };
}

// ── With the event ──

/** One of the event's targets spent its reaction against it. Kept in the fight's memory, so no statement tells of it. */
export async function noteReaction(campaignId: string, event: Pick<CombatEvent, 'id' | 'targets'>, tokenId: string): Promise<void> {
  if (!event.targets.some((t) => t.creature.tokenId === tokenId)) return;
  const change: Change = { turnsBegun: getState(campaignId).turnsBegun?.[tokenId] ?? 0 };
  await prisma.appliedChange.create({ data: { campaignId, eventId: event.id, targetId: tokenId, kind: 'reaction', rowId: tokenId, change: toJson(change), spent: true } });
}

/** What doors and wall pieces lost to the event, in the transaction that wrote it: of the event as a whole. */
export async function noteWalls(tx: Prisma.TransactionClient, campaignId: string, eventId: string, mapId: string, changes: ReadonlyArray<{ id: string; lost: number; before: WallSegment }>): Promise<void> {
  const hit = changes.filter((c) => c.lost > 0);
  if (hit.length > 0) await tx.appliedChange.createMany({ data: hit.map(({ id, lost, before }) => ({ campaignId, eventId, kind: 'wall', rowId: id, mapId, change: toJson({ lost, before }) })) });
}

/**
 * For what the event being applied sets off that goes its own way, a card or a save of its own: keeps its name, for the DM's line when the event is
 * taken back. Null outside an event. To be asked for while it lands; the answer may be used long after.
 */
export function ranOnLater(): ((says: string) => Promise<void>) | null {
  const now = recordings.getStore();
  if (!now || now.whole.over) return null;
  const { campaignId, eventId, on } = now;
  return async (says) => { await prisma.appliedChange.create({ data: { campaignId, eventId, targetId: on ?? null, kind: 'ranOn', rowId: eventId, change: toJson({ says: says.slice(0, 200) }), spent: true } }); };
}

/** An applied event that changed something says so, for the DM's card. */
export async function markUndoable(event: CombatEvent): Promise<void> {
  if (event.stage !== 'applied' || event.undoable || (await prisma.appliedChange.count({ where: { eventId: event.id, spent: false } })) === 0) return;
  await prisma.$executeRaw`UPDATE "CombatEvent" SET "data" = "data" || '{"undoable": true}'::jsonb WHERE id = ${event.id}`;
  event.undoable = true;
}
