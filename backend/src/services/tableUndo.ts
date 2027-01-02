// Added for Mistwarden on 2027-01-02.
/**
 * The table's Undo: what a member did by hand, taken back or done again by that member alone (`undo.take`).
 *
 * An act is run through `recordAct` (`undoable` for a route, `undoableEvent` for a socket event), which watches the statements the act itself writes
 * with (config/writeWatch.ts) and keeps what each changed of sheets, tokens, effects and areas, and the initiative order around it. A move on the map
 * says it itself (`moveDone`), with the feet it cost. The page that acted is sent `undo.step` with the step's id and its words; nobody else hears of it.
 *
 * Taking a step back is an ordinary change by that member, judged by what they may do now. It is all or nothing: where anything of it is no longer as
 * the act left it, nothing is written and they are told so. A player is never told about a creature they are not sent: they get one sentence that
 * says nothing (GONE), and such a creature that only came along with a move stays where it is.
 *
 * Nothing is set off by it (TokenMovedEvent `undo`), fog that was explored stays so, and the feet of a move come back while its turn runs.
 * shortcut: kept in memory, so a restart of the server forgets them, as a reload of the page does; store them once a table misses them.
 * What hangs on a concentration (an effect, an area, a summoned creature) comes back only while its holder still has the one it had as it went; else it is
 * left out, for Redo too, and the answer says so. A move by who is no DM goes back only in the turn it was made in, or while there is still no fight.
 * shortcut: the order is compared before and after the act, so a change to the same combatant by somebody else within that moment counts as the act's.
 */

import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import type { NextFunction, Response } from 'express';
import { Prisma, type ActiveEffect } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { watchWrites, type Queryable, type Sql } from '../config/writeWatch';
import type { AuthenticatedRequest } from '../middleware/rbac';
import logger from '../utils/logger';
import { withMapsLocked } from '../utils/mapTokens';
import { untangleMounts } from '../utils/mounts';
import { holdOwnerCreates } from '../utils/ownerLimit';
import { readTokens, toJson } from '../utils/prisma-json';
import { canActOnTokenPlane } from '../utils/spirit-layer';
import { playsSheet } from '../utils/standIns';
import { fightTurned, orderChanged, wordsOf, type FightChange, type RowChange, type StepWords } from '../utils/tableUndo';
import { sameConcentration } from '../utils/concentrationSaves';
import { differences, turnBack } from '../utils/takeBack';
import { tokenDisplayName, UNKNOWN_CREATURE } from '../utils/tokenDisplayName';
import { isTravelMap } from '../utils/travelMap';
import { MAP_LIMITS } from '../validators/mapLimits';
import { GRID_FRAME_SELECT, tooManyTokensMessage } from '../validators/maps';
import type { AuthenticatedSocket } from '../websocket/auth';
import { economyOf, getState, setState, turnIdNow, type TurnEconomy } from '../websocket/initiativeState';
import { broadcastMapData, type Token } from '../websocket/shared';
import { bestEffort, emitCharacterUpdated, getSocketInstance } from '../websocket/utils';
import { goesBy, look, type Seen } from './appliedChanges';
import { endedConcentration } from './concentrationHits';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { dropStaleCrossings } from './areaTriggers';
import { syncZones } from './areaZones';
import { oneAtATime } from './combatEvents';
import { playerMoveRefused } from './doorLocks';
import { mayEnd, resendEffects, seenBy, startAuras, type EffectMember } from './effects';
import { nextTurn, previousTurn, resendInitiativeState } from './initiative';
import { areaSentTo, resendAreas } from './mapAreas';
import { releaseMove, straightFt, turnOf, type ReservedMove } from './movement';
import { canControlToken, canMoveTokensNow, canReadMap, PAUSED_MOVE_REFUSAL } from './permissions';
import { dropMootOpportunities, grapplesOutOfReach, grappleRows, sidesOfGrapple } from './reactions';
import { readConditionSource } from './areaConditions';
import { emitHitPoints, hitPointsSent, resendSheetHp, sheetControlChanged, sheetHpReaders, tokenNamesSentTo } from './sheetHp';
import { primeCopies } from './takeBack';
import { afterTokenMoved, changedPositions } from './tokenMoved';
import { openPlaces } from './travelMap';
import { changeEconomy } from './turnEconomy';
import { viewsBefore } from './turnUndead';

type Plain = Record<string, unknown>;
/** Plain data as it is stored: a key without a value is no difference. */
const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
type Tx = Prisma.TransactionClient;
type Pt = { x: number; y: number };
/** Whom an act is about, by its ids. */
export interface About { tokenId?: string; characterId?: string }
/** Who did it, from which page. */
interface Page { campaignId: string; userId: string; role: string; socketId: string }

interface Step extends StepWords {
  id: string;
  /** What they did it as: a DM's act is a DM's to take back. */
  role: string;
  about: About;
  name: string;
  changes: RowChange[];
  fight?: FightChange;
  move?: { leads: readonly string[]; held: string; carried: readonly Pt[] | null; reserved: ReservedMove | null; /** The turn it was made in (moveTurn). */ turn: string | null; /** The grapples it ended. */ grapplesEnded: readonly ActiveEffect[]; /** Its turn's economy as the undo found it and as it left it. */ counted?: { before: TurnEconomy; after: TurnEconomy; turn: string } };
  /** A turn passed on: the turn that began by it. */
  turn?: { id: string; before: string };
  undone: boolean;
  /** What each holder concentrated on as something that hung on it went, by sheet or token. */
  held: ReadonlyMap<string, unknown>;
}

/** `gone`: it can never be taken back any more. */
export type UndoAnswer = { ok: true; said: string } | { ok: false; error: string; gone?: true };

const STEPS_MAX = 30;
/** What is said where it may not be told what stands in the way. */
export const GONE = 'That cannot be taken back any more.';
class Stopped extends Error { constructor(message: string, readonly gone = true) { super(message); } }

const steps = new Map<string, Step[]>();
const keyOf = ({ campaignId, userId }: Pick<Page, 'campaignId' | 'userId'>) => `${campaignId}:${userId}`;

/** How many steps are kept of this member. */
export const stepsHeld = (campaignId: string, userId: string): number => steps.get(keyOf({ campaignId, userId }))?.length ?? 0;
/** Forget the steps of a member who left, of a campaign that is deleted, or all (a restore replaces everything). */
export function forgetSteps(campaignId?: string, userId?: string): void {
  for (const key of steps.keys()) if (campaignId === undefined || key === `${campaignId}:${userId ?? ''}` || (userId === undefined && key.startsWith(`${campaignId}:`))) steps.delete(key);
}

/** The turn a move is made in; null while there is no fight. */
export const moveTurn = (campaignId: string): string | null => { const state = getState(campaignId); return state.active ? state.turnId ?? turnOf(state) : null; };

// ── What hangs on a concentration ──

type WholeRow = Extract<RowChange, { was: Plain | null }>;
/** Whose concentration this row hangs on: a sheet or a token without one. Null for none. */
function holderOf({ table }: Pick<RowChange, 'table'>, row: Plain): string | null {
  const summon = row.summon as { casterCharacterId: string; concentration?: boolean; released?: boolean } | null | undefined;
  const id = table === 'token' ? (summon?.concentration && !summon.released ? summon.casterCharacterId : null) : row.concentrationOf;
  return typeof id === 'string' ? id : null;
}
/** What a sheet or a token without one concentrates on. */
const heldIn = (data: Plain | null | undefined): unknown => data?.concentration ?? (data?.creatureState as Plain | null | undefined)?.concentration ?? null;
/** The sheet or token of this id as it stands, a copy. */
async function holderNow(db: Tx, campaignId: string, id: string): Promise<Plain | undefined> {
  const sheet = await db.character.findFirst({ where: { id, campaignId }, select: { data: true } });
  const found = sheet?.data ?? (await db.map.findMany({ where: { campaignId }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens)).find((t) => t.id === id);
  return found ? copyOf(found) as unknown as Plain : undefined;
}
/** What the holders concentrated on as what hung on them went with the act. */
async function heldBefore(campaignId: string, changes: readonly RowChange[]): Promise<Map<string, unknown>> {
  const held = new Map<string, unknown>();
  for (const c of changes) {
    const id = 'was' in c && c.was && !c.is ? holderOf(c, c.was) : null;
    if (!id || held.has(id)) continue;
    const own = changes.filter((o) => o.rowId === id);
    const ended = own.flatMap((o) => ('differences' in o ? endedConcentration(o)?.was ?? [] : []))[0];
    const went = own.find((o): o is WholeRow => 'was' in o && !!o.was && !o.is);
    held.set(id, ended ?? heldIn(went ? went.was : await holderNow(prisma, campaignId, id)));
  }
  return held;
}
/** What an effect takes off or puts on its creature besides itself: nothing to take back where the effect is not. */
const WITH_EFFECTS: ReadonlySet<string> = new Set(['conditions', 'hiddenConditions', 'size', 'elevation', 'mountedOn', 'creatureState']);
const listed = (names: readonly string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(''));

// ── What was done ──

/** What an act is about that changes the initiative order and may change nothing else: the order as a whole, or the place of its own token. */
type OfOrder = 'whole' | 'own';
/** Do an act of this page's member, keeping what it changes. `done`: whether it was carried out, `keep`: whether what it changed is a step. */
export async function recordAct<T>(page: Page, about: About, work: () => Promise<T>, { done, keep, order }: { done?: () => boolean; keep?: (changes: readonly RowChange[]) => boolean; order?: OfOrder } = {}): Promise<T> {
  const { campaignId } = page;
  const changes: RowChange[] = [];
  const seen = new WeakMap<Sql, Seen>();
  /** What was written in transactions that are still open: one that is rolled back wrote nothing. */
  const open = new Map<Queryable, RowChange[]>();
  const was = copyOf(getState(campaignId));
  let over = false;
  let out: T;
  try {
    out = await watchWrites({
      before: async (db, write) => { const rows = over ? null : await look(db, write, campaignId); if (rows) seen.set(write, rows); },
      after: async (db, write) => { const rows = seen.get(write); if (rows) open.set(db, [...(open.get(db) ?? []), ...changesOf(write, rows, (await look(db, write, campaignId))!, campaignId)]); },
      settled: (db, held) => { if (held && !over) changes.push(...(open.get(db) ?? [])); open.delete(db); },
    }, work);
  } finally {
    // What the act left running goes its own way.
    over = true;
  }
  if (done?.() === false || keep?.(changes) === false) return out;
  await bestEffort('undo.step', async () => {
    const is = copyOf(getState(campaignId));
    // A token that was added is known by what was written.
    const added = changes.find((c) => c.table === 'token' && 'was' in c && c.was === null);
    const whom = about.tokenId || about.characterId ? about : added ? { tokenId: added.rowId } : targetOf(changes);
    // The order is the DM's. Of any other act only its own tokens count: what else moved in it was somebody else's doing meanwhile.
    const ids = order === 'whole' ? undefined : [...new Set([whom.tokenId, ...changes.map((c) => (c.table === 'token' ? c.rowId : undefined))])].filter((id): id is string => !!id);
    const fight = page.role === 'GM' && (order || changes.length > 0) && orderChanged(was, is, ids) ? { was, is, ...(ids && { ids }) } : undefined;
    if (changes.length === 0 && !fight) return;
    await keepStep(page, whom, changes, fight);
  });
  return out;
}

/** Whom the effects of an act are on, each once. */
function targetsOf(changes: readonly RowChange[]): About[] {
  const on = changes.flatMap((c) => (c.table === 'effect' && 'was' in c ? [(c.is ?? c.was)!] : []));
  return [...new Map(on.map((r): [string, About] => (r.targetTokenId ? [String(r.targetTokenId), { tokenId: String(r.targetTokenId) }] : [String(r.targetCharacterId), { characterId: String(r.targetCharacterId) }]))).values()];
}
/** Whom they are on, where that is one creature. */
const targetOf = (changes: readonly RowChange[]): About => { const on = targetsOf(changes); return on.length === 1 ? on[0] : {}; };
/** How many of them the author is sent: a creature a player knows nothing of is not counted. */
async function targetsSent(page: Page, changes: readonly RowChange[]): Promise<number> {
  const on = targetsOf(changes);
  if (page.role === 'GM' || on.length < 2) return on.length;
  const seen = (await seenBy(page.campaignId, [page])).get(page.userId);
  return on.filter((o) => (o.tokenId ? seen?.sent.has(o.tokenId) : [...seen?.sent ?? []].some((id) => seen!.raw.get(id)?.characterId === o.characterId))).length;
}
/** How far these tokens were moved, where all went as far; null else, and on a travel map, whose squares are miles. */
async function feetMoved(ids: readonly string[], changes: readonly RowChange[]): Promise<number | null> {
  const moves = changes.flatMap((c) => (c.table === 'token' && ids.includes(c.rowId) && 'differences' in c ? c.differences.filter((d) => d.path[0] === 'position').map((d) => ({ mapId: c.mapId!, ...(d as unknown as { was: Pt; is: Pt }) })) : []));
  const map = moves.length > 0 ? await prisma.map.findUnique({ where: { id: moves[0].mapId }, select: { ...GRID_FRAME_SELECT, feetPerSquare: true, diagonalRule: true } }) : null;
  if (!map || isTravelMap(map)) return null;
  const feet = new Set(moves.map(({ was, is }) => straightFt(was, is, map)));
  return feet.size === 1 ? [...feet][0] : null;
}

/** What one statement changed. */
function changesOf(write: Sql, { table, rows: was }: Seen, { rows: is }: Seen, campaignId: string): RowChange[] {
  const ids = new Set([...was.keys(), ...is.keys()]);
  if (table === 'Character') {
    return [...ids].flatMap((rowId) => {
      const [a, b] = [was, is].map((rows) => (rows.get(rowId)?.value as { data: Plain } | undefined)?.data);
      const list = a && b ? differences(a, b) : [];
      return list.length > 0 ? [{ table: 'sheet' as const, rowId, differences: list }] : [];
    });
  }
  if (table === 'Map') {
    return [...ids].flatMap((mapId) => {
      const [before, after] = [was, is].map((rows) => (Array.isArray(rows.get(mapId)?.value) ? rows.get(mapId)!.value as Plain[] : []));
      return tokenChanges(mapId, before, after);
    });
  }
  const fight = getState(campaignId);
  const deletes = /^\s*DELETE/i.test(write.sql);
  const of = table === 'ActiveEffect' ? 'effect' as const : 'area' as const;
  return [...ids].flatMap((rowId): RowChange[] => {
    const [a, b] = [was.get(rowId), is.get(rowId)];
    if ((b && !b.mine) || (a && !b && !(deletes && goesBy(write, rowId)))) return [];
    if (of === 'effect' && zoneHeld((a ?? b)!.value)) return [];
    if (!a || !b) return [{ table: of, rowId, was: (a?.value ?? null) as Plain | null, is: (b?.value ?? null) as Plain | null, ...(fight.active && { round: fight.round }) }];
    const list = differences(a.value, b.value, CLOCKS);
    return list.length > 0 ? [{ table: of, rowId, differences: list }] : [];
  });
}
/** What an area or aura puts on those within comes and goes by itself (services/areaZones.ts): no part of any step. */
function zoneHeld(row: unknown): boolean {
  const source = (row as { effect?: { source?: { kind?: string; id?: string } } | null }).effect?.source;
  return source?.kind === 'area' && !(source.id && readConditionSource(source.id));
}
/** What the turn clock counts on an effect: nobody's act. */
const CLOCKS: ReadonlySet<string> = new Set(['remainingRounds', 'controlRounds']);

function tokenChanges(mapId: string, before: readonly Plain[], after: readonly Plain[]): RowChange[] {
  const [a, b] = [before, after].map((list) => new Map(list.map((t, at) => [String(t.id), { t, at }])));
  return [...new Set([...a.keys(), ...b.keys()])].flatMap((rowId): RowChange[] => {
    const [was, is] = [a.get(rowId), b.get(rowId)];
    if (!was || !is) return [{ table: 'token', rowId, mapId, was: was?.t ?? null, is: is?.t ?? null, at: (was ?? is)!.at }];
    const list = differences(was.t, is.t);
    // A place is one value: a square is never half the one and half the other.
    const moved = list.some((d) => d.path[0] === 'position');
    const own = [...list.filter((d) => d.path[0] !== 'position'), ...(moved ? [{ path: ['position'], was: was.t.position, is: is.t.position }] : [])];
    return own.length > 0 ? [{ table: 'token', rowId, mapId, differences: own }] : [];
  });
}

/** A drop on the map, with all that went along. `reserved`: the feet it cost, `carried`: the squares the drag took the one in hand over. */
export async function moveDone(page: Page, mapId: string, before: readonly Token[], after: readonly Token[], move: NonNullable<Step['move']>): Promise<void> {
  const changes = tokenChanges(mapId, before as unknown as Plain[], after as unknown as Plain[]);
  if (changes.length > 0) await bestEffort('undo.step', () => keepStep(page, { tokenId: move.held }, changes, undefined, { move }));
}

/** The DM passed the turn on: whose turn it was, with its id. A stop for a lair is no turn to go back to. */
export async function turnPassed(page: Page, before: { id: string | undefined; tokenId: string | null; lair: boolean }): Promise<void> {
  const state = getState(page.campaignId);
  const now = turnIdNow(state);
  const { id, tokenId } = before;
  if (!id || !tokenId || !now || now === id || before.lair || state.lairStop) return;
  await bestEffort('undo.step', () => keepStep(page, { tokenId }, [], undefined, { turn: { id: now, before: id } }));
}

async function keepStep(page: Page, about: About, changes: RowChange[], fight?: FightChange, more: Partial<Step> = {}): Promise<void> {
  // Gone from the table meanwhile: nobody is left to take it back.
  if ((getSocketInstance().sockets.sockets.get(page.socketId) as AuthenticatedSocket | undefined)?.campaignId !== page.campaignId) return;
  const token = about.tokenId ? await tokenNamed(page.campaignId, about.tokenId, changes) : undefined;
  const characterId = about.characterId ?? (token?.characterId || undefined);
  const sheet = about.tokenId || !characterId ? null : await prisma.character.findFirst({ where: { id: characterId, campaignId: page.campaignId }, select: { id: true, userId: true, name: true } });
  const own = page.role === 'GM' || (token ? canControlToken(page.role, token, page.userId) : playsSheet(page.userId, sheet));
  // A player's effect may be on a creature of another: it is called as they are sent it, and not at all where they are sent none.
  const sentName = own || (!token && !characterId) ? '' : (await tokenNamesSentTo(page.campaignId, [page], characterId ?? '', { tokenId: token?.id })).get(page.userId);
  const name = !own ? (sentName === UNKNOWN_CREATURE ? '' : sentName ?? '') : token ? tokenDisplayName(token) : sheet?.name ?? '';
  // What the DM hides is not named to a player.
  const told = page.role === 'GM' ? changes : changes.filter((c) => !(c.table === 'effect' && 'was' in c && (c.is ?? c.was)!.hidden));
  const words: StepWords = more.turn
    ? { sign: { kind: 'turn' }, label: `${name}'s turn ended`, back: `It is ${name}'s turn again. What the turns set off stays.`, again: `${name}'s turn is over again.` }
    : wordsOf({ rowId: about.tokenId ?? characterId ?? '', name, count: more.move ? more.move.leads.length : await targetsSent(page, told), feet: await feetMoved(more.move?.leads ?? [about.tokenId ?? ''], changes),
      hpUnsaid: page.role !== 'GM' && !!characterId && await hpCapped(page.campaignId, characterId) }, told, fight);
  const step: Step = { id: randomUUID(), role: page.role, about: { ...about, ...(characterId && { characterId }) }, name, changes, undone: false, held: await heldBefore(page.campaignId, changes), ...(fight && { fight }), ...words, ...more };
  steps.set(keyOf(page), [...(steps.get(keyOf(page)) ?? []), step].slice(-STEPS_MAX));
  getSocketInstance().to(page.socketId).emit('undo.step', { id: step.id, label: step.label, sign: step.sign });
}

/** Whether players are told other hit points of this sheet than it keeps, as a hidden effect raises its maximum (sheetHp.ts hitPointsSent). */
async function hpCapped(campaignId: string, characterId: string): Promise<boolean> {
  const sheet = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { id: true, gameSystem: true, data: true } });
  if (!sheet) return false;
  const sent = await hitPointsSent(campaignId, [sheet]);
  return !isDeepStrictEqual(sent(characterId, true), sent(characterId, false));
}

/** The token an act was about, as it stands or as it went. */
async function tokenNamed(campaignId: string, id: string, changes: readonly RowChange[]): Promise<Token | undefined> {
  const went = changes.find((c) => c.rowId === id && 'was' in c && !c.is);
  if (went && 'was' in went) return went.was as unknown as Token;
  return (await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens)).find((t) => t.id === id);
}

// ── The acts ──

export const pageOf = (socket: AuthenticatedSocket): Page => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role!, socketId: socket.id });

type Act = (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<unknown>;
/**
 * A route on one token whose change its page may take back. The page says which it is (`X-Socket-Id`); a request without one (a script, MCP) keeps no step.
 * shortcut: a player's own token put somewhere by its form, not dragged, keeps none: only a drag knows the way it came and the feet it cost.
 */
export const undoable = (act: Act): Act => async (req, res, next) => {
  const { campaignId, tokenId } = req.params;
  const page = pageOfRequest(req);
  const placed = page?.role !== 'GM' && ['position', 'mountedOn', 'elevation'].some((key) => key in ((req.body ?? {}) as object));
  if (!page || page.campaignId !== campaignId || placed) return act(req, res, next);
  return recordAct(page, { tokenId }, () => act(req, res, next), { done: () => res.statusCode < 400 });
};

/** What a save of a sheet may change to be a step: hit points, conditions and XP set by hand. Its other edits are the sheet's own, and a rest is none to take back. */
const BY_HAND: ReadonlySet<string> = new Set(['hp', 'conditions', 'exhaustionLevel', 'deathSaves', 'concentration', 'experiencePoints']);
/** The save of a sheet (`PUT /api/characters/:id`), see `undoable`. */
export const undoableSheet = (act: Act): Act => async (req, res, next) => {
  const page = pageOfRequest(req);
  const { rest, castEventId } = (req.body ?? {}) as { rest?: unknown; castEventId?: unknown };
  // A cast has the Undo of its event.
  if (!page || rest !== undefined || castEventId !== undefined) return act(req, res, next);
  return recordAct(page, { characterId: req.params.id }, () => act(req, res, next), {
    done: () => res.statusCode < 400,
    keep: (changes) => changes.some((c) => c.table === 'sheet') && changes.every((c) => c.table !== 'sheet' || ('differences' in c && c.differences.every((d) => BY_HAND.has(String(d.path[0]))))),
  });
};

/** The page a request came from: the socket it names, where that is signed in as the same member. */
function pageOfRequest(req: AuthenticatedRequest): Page | null {
  const id = req.get('X-Socket-Id');
  const socket = id ? (getSocketInstance().sockets.sockets.get(id) as AuthenticatedSocket | undefined) : undefined;
  return socket?.campaignId && socket.role && socket.userId === req.session.userId ? pageOf(socket) : null;
}

/** A socket event whose change its page may take back; `about` says null for one that is no step of its own. An act that answers false, or its page with `ok: false`, was refused and is none. */
export function undoableEvent<A extends unknown[]>(socket: AuthenticatedSocket, about: (...args: A) => About | null, act: (...args: A) => Promise<boolean | void>, order?: OfOrder): (...args: A) => Promise<void> {
  return async (...args) => {
    if (!socket.campaignId || !socket.userId || !socket.role) return void await act(...args);
    const whom = about(...args);
    if (!whom) return void await act(...args);
    // What the page sent is checked by the act; here it is only looked up.
    const { tokenId, characterId } = whom;
    let refused = false;
    const heard = args.map((arg: unknown) => (typeof arg !== 'function' ? arg : (...answer: unknown[]) => {
      if ((answer[0] as { ok?: unknown } | null | undefined)?.ok === false) refused = true;
      return arg(...answer) as unknown;
    })) as unknown as A;
    await recordAct(pageOf(socket), { ...(typeof tokenId === 'string' && { tokenId }), ...(typeof characterId === 'string' && { characterId }) }, async () => { if ((await act(...heard)) === false) refused = true; }, { done: () => !refused, order });
  };
}

// ── Taken back, and done again ──

/** One press of Undo, or of Redo (`again`). */
export async function takeStep(io: Server, socket: AuthenticatedSocket, { id, again = false }: { id: string; again?: boolean }): Promise<UndoAnswer> {
  const { campaignId, userId } = pageOf(socket);
  const step = steps.get(`${campaignId}:${userId}`)?.find((s) => s.id === id);
  if (!step) return { ok: false, error: GONE, gone: true };
  return oneAtATime(`undo:${campaignId}`, async () => {
    if (step.undone !== again) return { ok: false, error: again ? 'That is done again already.' : 'That is taken back already.', gone: true };
    // As they sit at the table now: who only watches does nothing there, and so takes nothing back.
    const role = (await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId, campaignId } }, select: { role: true } }))?.role;
    if (!role || role === 'SPECTATOR' || (step.role === 'GM' && role !== 'GM')) return { ok: false, error: GONE, gone: true };
    let leftOut: string | null = null;
    try {
      if (step.turn) await turnTurn(io, step, { campaignId, userId, role }, again);
      else leftOut = await new Taking(io, { campaignId, userId, role }, step, again).run();
    } catch (error) {
      if (!(error instanceof Stopped)) throw error;
      return { ok: false, error: error.message, ...(error.gone && { gone: true as const }) };
    }
    step.undone = !again;
    return { ok: true, said: [again ? step.again : step.back, ...(leftOut ? [leftOut] : [])].join(' ') };
  });
}

/** The turn goes back as by Previous turn, which undoes nothing of what the turns did, and on again as by Next. */
async function turnTurn(io: Server, step: Step, actor: { campaignId: string; userId: string; role: string }, again: boolean): Promise<void> {
  const turnId = again ? step.turn!.before : step.turn!.id;
  if (turnIdNow(getState(actor.campaignId)) !== turnId) throw new Stopped('The turn has passed on since.');
  const outcome = await (again ? nextTurn : previousTurn)(io, actor, { turnId });
  if (!outcome.ok) throw new Stopped(outcome.error, false);
  // The turn it goes to may have a new id.
  const now = turnIdNow(getState(actor.campaignId))!;
  if (again) step.turn!.id = now; else step.turn!.before = now;
}

class Taking {
  private readonly tokens = new Map<string, Token[]>();
  private readonly stood = new Map<string, Token[]>();
  private readonly sheets = new Map<string, Plain>();
  private readonly areasOf = new Set<string>();
  private readonly back: string[] = [];
  private readonly gone: Token[] = [];
  private readonly came: Token[] = [];
  private readonly put = new Set<string>();
  private effects = false;
  /** The tokens this member is sent; null for a DM, who is sent all. */
  private sent: ReadonlySet<string> | null = null;
  /** What of the step is turned: all of it, but for what hung on a concentration that is over. */
  private changes: RowChange[];
  private fight: FightChange | undefined;
  /** The effects that hung on one, whose conditions and size go with them. */
  private readonly leftOut: WholeRow[] = [];
  private readonly held: Map<string, unknown>;

  constructor(private readonly io: Server, private readonly actor: { campaignId: string; userId: string; role: string }, private readonly step: Step, private readonly again: boolean) {
    [this.changes, this.fight, this.held] = [step.changes, step.fight, new Map(step.held)];
  }

  /** What the act made of a row, and what it is to be: the other way round for Redo. */
  private sides = (c: { was: Plain | null; is: Plain | null }) => (this.again ? { from: c.was, to: c.is } : { from: c.is, to: c.was });

  /** Something is not as the act left it. Named only where this member may know whose it is. */
  private changed(c: RowChange, name?: string, what = 'changed'): never {
    const own = c.rowId === this.step.about.tokenId || c.rowId === this.step.about.characterId;
    if (this.actor.role !== 'GM' && !own) throw new Stopped(GONE);
    throw new Stopped(`${(own ? this.step.name : name) || this.step.name || 'That'} has ${what === 'position' ? 'been moved' : 'changed'} since.`);
  }

  /** Turn it, all or nothing. Answers what is said of what was left out. */
  async run(): Promise<string | null> {
    const { io, step, actor, again } = this;
    const { campaignId, userId, role } = actor;
    if (role !== 'GM') this.sent = (await seenBy(campaignId, [{ userId, role }])).get(userId)?.sent ?? new Set();
    const of = (table: RowChange['table']) => step.changes.filter((c) => c.table === table);
    const mapIds = [...new Set(of('token').map((c) => c.mapId!))];
    const sheetIds = [...new Set(of('sheet').map((c) => c.rowId))].sort();
    const comesOrGoes = [...new Set(of('token').flatMap((c) => ('was' in c ? [(c.was ?? c.is)!.characterId] : [])))].filter((id): id is string => typeof id === 'string');
    const readers = new Map(await Promise.all(comesOrGoes.map(async (id) => [id, await sheetHpReaders(io, campaignId, id)] as const)));
    const holders = step.changes.flatMap((c) => ('was' in c ? holderOf(c, (c.was ?? c.is)!) ?? [] : []));
    let said: string | null = null;
    const told = await viewsBefore(io, campaignId);
    await primeCopies(io, told, campaignId, userId, new Set(sheetIds), new Set(of('area').map((c) => c.mapId ?? String((('was' in c && (c.was ?? c.is)) || {} as Plain).mapId)).filter((id) => id !== 'undefined')));
    await told.during(async () => {
      await withMapsLocked(mapIds, async (tx) => {
        for (const m of await tx.map.findMany({ where: { id: { in: mapIds }, campaignId }, select: { id: true, tokens: true } })) {
          this.tokens.set(m.id, readTokens(m.tokens));
          // A list of its own: the other one is changed below.
          this.stood.set(m.id, [...readTokens(m.tokens)]);
        }
        await holdOwnerCreates(tx, 'activeEffect', campaignId);
        for (const id of [...new Set([...sheetIds, ...holders])].sort()) {
          const [row] = await tx.$queryRaw<Array<{ data: Plain }>>`SELECT data FROM "Character" WHERE id = ${id} AND "campaignId" = ${campaignId} FOR UPDATE`;
          if (row && sheetIds.includes(id)) this.sheets.set(id, row.data);
        }
        await this.allowed(tx);
        said = await this.hanging(tx);
        for (const c of again ? this.changes : [...this.changes].reverse()) {
          if (c.table === 'token') await this.token(tx, c);
          else if (c.table === 'sheet') this.sheet(c);
          else await this.row(tx, c);
        }
        if (this.fight && !fightTurned(getState(campaignId), this.fight, again)) throw new Stopped(this.fight.ids ? `${step.name}'s initiative has changed since.` : 'The order has changed since.');
        for (const id of mapIds) await this.seat(tx, id);
        for (const [id, data] of this.sheets) await tx.character.update({ where: { id }, data: { data: toJson(data) } });
        for (const [id, list] of this.tokens) await tx.map.update({ where: { id }, data: { tokens: toJson(list) }, select: { id: true } });
      });
      if (this.fight) {
        const fight = fightTurned(getState(campaignId), this.fight, again);
        if (fight) setState(campaignId, fight);
      }
      this.feet();
      await this.withoutLeftOut();
      // So goes the next press: what was left out is no part of it any more.
      [step.changes, step.fight, step.held] = [this.changes, this.fight, this.held];
      await this.tell(readers);
    });
    return [said, await this.grapples()].filter(Boolean).join(' ') || null;
  }

  /**
   * What is to come back and hung on a concentration its holder has no more, as this press leaves them, stays out of it, with all that hung on that.
   * Answers it in a sentence; where nothing else is left of the step, nothing is turned.
   */
  private async hanging(tx: Tx): Promise<string | null> {
    const { campaignId } = this.actor;
    const ended = await this.letGoSince(tx);
    const ordered = this.again ? this.changes : [...this.changes].reverse();
    const whole = ordered.filter((c): c is WholeRow => 'was' in c);
    const stands = new Map<string, unknown>();
    for (const c of whole) {
      const id = holderOf(c, (c.was ?? c.is)!);
      if (!id || stands.has(id)) continue;
      let data = await holderNow(tx, campaignId, id);
      const before = heldIn(data);
      for (const own of ordered.filter((o) => o.rowId === id)) {
        if ('was' in own) data = copyOf(this.sides(own).to) ?? undefined;
        else if (data) turnBack(data, own.differences, this.again);
      }
      stands.set(id, heldIn(data));
      if (this.sides(c).from) this.held.set(id, before);
    }
    const over = whole.filter((c) => { const { to } = this.sides(c); const id = to && holderOf(c, to); return !!id && !sameConcentration(stands.get(id), this.step.held.get(id)); });
    if (over.length === 0 && ended.length === 0) return null;
    const out = new Set(over.map((c) => c.rowId));
    // And what was on a creature that stays away, or hung on its own concentration.
    for (const c of whole) { const row = (c.was ?? c.is)!; if (c.table !== 'token' && [row.targetTokenId, row.concentrationOf, row.followTokenId].some((id) => typeof id === 'string' && out.has(id))) out.add(c.rowId); }
    this.changes = this.changes.filter((c) => !out.has(c.rowId));
    if (this.fight?.ids) { const ids = this.fight.ids.filter((id) => !out.has(id)); this.fight = ids.length > 0 ? { ...this.fight, ids } : undefined; }
    for (const c of over) if (!(await this.maySay(tx, c))) throw new Stopped(GONE);
    const names = [...new Set(over.map(({ table, was, is }) => { const row = (was ?? is)!; return String((table === 'effect' ? (row.effect as { name?: unknown } | null)?.name : table === 'area' ? row.label : row.name) || 'Something'); }))];
    // One that held nothing of the step is named itself.
    for (const { rowId, spell } of ended) if (!over.some((c) => holderOf(c, this.sides(c).to!) === rowId) && !names.includes(spell)) names.push(spell);
    const sentence = (what: string) => `${listed(names)} ${what}, ${names.length > 1 ? 'their' : 'its'} caster no longer concentrates on ${names.length > 1 ? 'them' : 'it'}.`;
    if (!this.fight && this.changes.every((c) => 'differences' in c && c.differences.every((d) => WITH_EFFECTS.has(String(d.path[0]))))) throw new Stopped(sentence('cannot come back'));
    this.leftOut.push(...over.filter((c) => c.table === 'effect'));
    return sentence(names.length > 1 ? 'were left out' : 'was left out');
  }

  /**
   * The concentrations the act ended that do not come back, as their holder has another by now: taken out of the step, with what the sheet kept by them, so that
   * the rest of it goes back beside the one held now. Of a sheet or a token that stands; the rows they held follow in `hanging`.
   */
  private async letGoSince(tx: Tx): Promise<Array<{ rowId: string; spell: string }>> {
    if (this.again) return [];
    const ended = this.changes.flatMap((c) => { const d = 'differences' in c ? endedConcentration(c) : undefined; return d ? [{ c, d, spell: String(d.was.spell) }] : []; });
    const gone: typeof ended = [];
    for (const e of ended) {
      const now = await holderNow(tx, this.actor.campaignId, e.c.rowId);
      if (now && turnBack(now, [e.d], false).length > 0) gone.push(e);
    }
    this.changes = this.changes.flatMap((c) => {
      const d = gone.find((e) => e.c === c)?.d;
      if (!d || !('differences' in c)) return [c];
      const differences = c.differences.filter((o) => o !== d && o.path[0] !== 'activeEffects');
      return differences.length > 0 ? [{ ...c, differences }] : [];
    });
    return gone.map(({ c, spell }) => ({ rowId: c.rowId, spell }));
  }

  /** Whether this member may be told that it hung on a concentration: they are shown it, and know who held that, by a token they are sent or a sheet they play. */
  private async maySay(tx: Tx, c: WholeRow): Promise<boolean> {
    if (!this.sent) return true;
    const row = this.sides(c).to!;
    const shown = c.table === 'token' ? row.visible !== false : c.table === 'area' ? areaSentTo(this.actor.role, row as { audience: string; hiddenFromPlayers: boolean }) : !row.hidden && (typeof row.targetTokenId !== 'string' || this.sent.has(row.targetTokenId));
    if (!shown) return false;
    const { campaignId, userId } = this.actor;
    const holder = holderOf(c, row)!;
    if (this.sent.has(holder) || playsSheet(userId, await tx.character.findFirst({ where: { id: holder, campaignId }, select: { id: true, userId: true } }))) return true;
    return (await tx.map.findMany({ where: { campaignId }, select: { tokens: true } })).some((m) => readTokens(m.tokens).some((t) => t.characterId === holder && this.sent!.has(t.id)));
  }

  /** A move taken back or done again begins no grapple and ends none: said of one that would be otherwise by where they stand now. To a player only of what they are shown. */
  private async grapples(): Promise<string | null> {
    if (this.put.size === 0) return null;
    const { campaignId } = this.actor;
    const told = (rows: readonly ActiveEffect[], tokens: readonly Token[]) => rows.some((r) => {
      const { held, by } = sidesOfGrapple(r, tokens);
      return held.length > 0 && by.length > 0 && (!this.sent || (!r.hidden && [held, by].every((side) => side.some((t) => this.sent!.has(t.id)))));
    });
    for (const [mapId, tokens] of this.tokens) if (told(await grapplesOutOfReach(campaignId, mapId, [...this.put]), tokens)) return 'The grapple stays as it is.';
    const ended = this.again ? [] : this.step.move?.grapplesEnded ?? [];
    if (ended.length === 0) return null;
    // Taken hold of again since: there is one.
    const now = await grappleRows(campaignId);
    const pair = (r: ActiveEffect) => JSON.stringify([r.targetTokenId, r.targetCharacterId, r.sourceTokenId, r.sourceCharacterId]);
    const gone = ended.filter((r) => !now.some((n) => pair(n) === pair(r)));
    return told(gone, [...this.tokens.values()].flat()) ? 'The grapple that ended with the move does not come back.' : null;
  }

  /** What an effect that stays away had put on its creature goes again with it, and a token that came is kept as it stands without it. */
  private async withoutLeftOut(): Promise<void> {
    if (this.leftOut.length === 0) return;
    const { campaignId } = this.actor;
    await bestEffort('undo.leftOut', async () => {
      const rows = this.leftOut.map((c) => { const row = this.sides(c).to!; return { ...row, createdAt: new Date(String(row.createdAt)) } as unknown as EndedRow; });
      await clearEffectConditions(rows, { endHooks: false, concentration: false, undone: true });
      const now = new Map((await prisma.map.findMany({ where: { campaignId, id: { in: [...this.tokens.keys()] } }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens)).map((t) => [t.id, t as unknown as Plain]));
      this.changes = this.changes.map((c) => {
        const stands = now.get(c.rowId);
        return c.table === 'token' && 'was' in c && stands && this.sides(c).to ? { ...c, ...(this.again ? { is: stands } : { was: stands }) } : c;
      });
    });
  }

  /** What the act asked of its member, asked again: they may have lost it since. */
  private async allowed(tx: Tx): Promise<void> {
    const { campaignId, userId, role } = this.actor;
    if (role === 'GM') return;
    // The order is the DM's.
    if (this.step.fight) throw new Stopped(GONE);
    const { move } = this.step;
    const campaign = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { status: true, currentMapId: true, rules: true } });
    for (const id of this.sheets.keys()) {
      if (!playsSheet(userId, await tx.character.findUnique({ where: { id }, select: { id: true, userId: true } }))) throw new Stopped(GONE);
    }
    for (const tokenId of move ? move.leads : this.step.changes.flatMap((c) => (c.table === 'token' ? [c.rowId] : []))) {
      const found = [...this.tokens].flatMap(([mapId, list]) => list.filter((t) => t.id === tokenId).map((token) => ({ mapId, token })))[0];
      if (!found || !this.sent!.has(tokenId) || !canReadMap(role, found.mapId, campaign.currentMapId) || !canControlToken(role, found.token, userId) || !(await canActOnTokenPlane(role, found.token, campaignId, userId, tx))) throw new Stopped(GONE);
    }
    for (const c of this.step.changes) {
      if (c.table !== 'effect') continue;
      const row = (await tx.activeEffect.findFirst({ where: { id: c.rowId, campaignId } })) ?? ('was' in c ? (c.was ?? c.is) as unknown as ActiveEffect : null);
      if (row && !(await mayEnd(this.actor as EffectMember, row, tx))) throw new Stopped(GONE);
    }
    if (!move) return;
    if (!canMoveTokensNow(role, campaign.status)) throw new Stopped(PAUSED_MOVE_REFUSAL, false);
    // What was done about it since, by who acted after it, would be for nothing.
    if (move.turn !== moveTurn(campaignId)) throw new Stopped(move.turn === null ? 'A fight has started since.' : 'That turn is over.');
    if (this.again && move.counted && !isDeepStrictEqual(this.economy(), move.counted.after)) throw new Stopped(`${this.step.name} has used its turn otherwise since.`);
  }

  private economy(): TurnEconomy | undefined {
    const entry = getState(this.actor.campaignId).combatants.find((c) => c.tokenId === this.step.move?.reserved?.tokenId);
    return entry && copyOf(economyOf(entry));
  }

  private sheet(c: RowChange): void {
    const data = this.sheets.get(c.rowId);
    if (!data || !('differences' in c) || turnBack(data, c.differences, this.again).length > 0) this.changed(c);
  }

  private async token(tx: Tx, c: RowChange): Promise<void> {
    const list = this.tokens.get(c.mapId!);
    const at = list?.findIndex((t) => t.id === c.rowId) ?? -1;
    const now = at === -1 ? undefined : list![at];
    if ('differences' in c) {
      const next = now && copyOf(now) as unknown as Plain;
      const left = next ? turnBack(next, c.differences, this.again) : c.differences;
      if (left.length > 0) {
        // One that only came along, and that this player is not sent: it stays, and they are told nothing.
        if (this.step.move && this.sent && !this.step.move.leads.includes(c.rowId) && !this.sent.has(c.rowId)) return;
        this.changed(c, now && tokenDisplayName(now), String(left[0].path[0]));
      }
      if (c.differences.some((d) => d.path[0] === 'position')) this.put.add(c.rowId);
      list![at] = next as unknown as Token;
      return;
    }
    const { from, to } = this.sides(c);
    if (!list || (from ? !now || !isDeepStrictEqual(now, from) : now)) this.changed(c, String((c.was ?? c.is)!.name ?? ''));
    if (!to) {
      await this.untouched(tx, c);
      this.gone.push(now!);
      list!.splice(at, 1);
      return;
    }
    const token = to as unknown as Token;
    if (list!.length >= MAP_LIMITS.maxTokens) throw new Stopped(tooManyTokensMessage(list!.length + 1), false);
    const elsewhere = (await tx.map.findMany({ where: { campaignId: this.actor.campaignId, id: { not: c.mapId! } }, select: { tokens: true } })).some((m) => readTokens(m.tokens).some((t) => t.id === c.rowId));
    if (elsewhere || (token.characterId && (await tx.character.count({ where: { id: token.characterId, campaignId: this.actor.campaignId } })) === 0)) this.changed(c, token.name);
    list!.splice(c.at ?? list!.length, 0, token);
    this.came.push(token);
  }

  /** A token that is to go has nothing on it that came since: that would be lost with it. */
  private async untouched(tx: Tx, c: RowChange): Promise<void> {
    const { campaignId } = this.actor;
    const own = new Set(this.step.changes.flatMap((e) => (e.table === 'effect' ? [e.rowId] : [])));
    const on = await tx.activeEffect.findMany({ where: { campaignId, targetTokenId: c.rowId }, select: { id: true, effect: true } });
    const since = on.some((e) => !own.has(e.id) && !zoneHeld(e));
    if (since || (!this.fight && getState(campaignId).combatants.some((e) => e.tokenId === c.rowId))) this.changed(c);
  }

  /** An effect or an area. */
  private async row(tx: Tx, c: RowChange): Promise<void> {
    const { campaignId } = this.actor;
    const isEffect = c.table === 'effect';
    const table = Prisma.raw(isEffect ? '"ActiveEffect"' : '"MapArea"');
    const own = isEffect ? Prisma.sql`t."campaignId" = ${campaignId}` : Prisma.sql`t."mapId" IN (SELECT id FROM "Map" WHERE "campaignId" = ${campaignId})`;
    const [found] = await tx.$queryRaw<Array<{ row: Plain }>>`SELECT to_jsonb(t) AS row FROM ${table} t WHERE t.id = ${c.rowId} AND ${own} FOR UPDATE`;
    const now = found?.row;
    const done = (row: Plain) => { if (isEffect) this.effects = true; else this.areasOf.add(String(row.mapId)); };
    if ('differences' in c) {
      if (!now || turnBack(now, c.differences, this.again).length > 0) this.changed(c);
      const columns = [...new Set(c.differences.map((d) => String(d.path[0])))].filter((name) => /^\w+$/.test(name));
      const set = Prisma.raw(columns.map((name) => `"${name}" = n."${name}"`).join(', '));
      await tx.$executeRaw`UPDATE ${table} t SET ${set} FROM jsonb_populate_record(NULL::${table}, ${JSON.stringify(now)}::jsonb) n WHERE t.id = ${c.rowId}`;
      return done(now);
    }
    const { from, to } = this.sides(c);
    // One whose clock ran out since is over either way.
    const ranOut = from && !now && this.clocked(from, c.round) === null;
    if (!ranOut && (from ? !now || differences(now, from, CLOCKS).length > 0 : now)) this.changed(c);
    if (now) await tx.$executeRaw`DELETE FROM ${table} t WHERE t.id = ${c.rowId}`;
    const row = to && this.clocked(to, c.round);
    if (row) {
      await tx.$executeRaw`INSERT INTO ${table} SELECT * FROM jsonb_populate_record(NULL::${table}, ${JSON.stringify(row)}::jsonb)`;
      if (isEffect) this.back.push(c.rowId);
    }
    done((from ?? to)!);
  }

  /** A row as its clock has it now, null once it is over. */
  private clocked(row: Plain, round: number | undefined): Plain | null {
    const fight = getState(this.actor.campaignId);
    const gone = fight.active && round !== undefined ? Math.max(0, fight.round - round) : 0;
    if (typeof row.remainingRounds !== 'number' || gone === 0) return row;
    return row.remainingRounds > gone ? { ...row, remainingRounds: row.remainingRounds - gone } : null;
  }

  /** Who got on a mount since goes with it; a rider and a mount that are apart by this are no pair any more. And a player's token takes no way back that it may not walk. */
  private async seat(tx: Tx, mapId: string): Promise<void> {
    const { actor, step } = this;
    let list = this.tokens.get(mapId)!;
    const placeOf = (id: string | null | undefined) => list.find((t) => t.id === id)?.position;
    list = list.map((t) => (t.mountedOn && this.put.has(t.mountedOn) && !this.put.has(t.id) && isDeepStrictEqual(t.position, this.stood.get(mapId)!.find((m) => m.id === t.mountedOn)?.position) ? { ...t, position: { ...placeOf(t.mountedOn)! } } : t));
    list = untangleMounts(list).map((t) => (t.mountedOn && (this.put.has(t.id) || this.put.has(t.mountedOn)) && !isDeepStrictEqual(t.position, placeOf(t.mountedOn)) ? { ...t, mountedOn: null } : t));
    this.tokens.set(mapId, list);
    if (actor.role === 'GM' || !step.move) return;
    const map = await tx.map.findUniqueOrThrow({ where: { id: mapId }, include: { campaign: { select: { rules: true } } } });
    const before = this.stood.get(mapId)!;
    const { leads, held, carried } = step.move;
    const way = this.again ? carried : carried && [...carried].reverse();
    const refused = playerMoveRefused(map, map.campaign.rules, { moved: changedPositions(before, list).map((c) => c.token), before, put: new Set(leads), held, carried: way });
    if (refused) throw new Stopped(refused, false);
  }

  /** The feet of a move come back with it, and are spent with it again, within its turn. */
  private feet(): void {
    const { move } = this.step;
    const turn = turnOf(getState(this.actor.campaignId));
    if (!move?.reserved) return;
    if (!this.again) {
      const before = this.economy();
      delete move.counted;
      if (!before || move.reserved.turn !== turn) return;
      releaseMove(move.reserved);
      move.counted = { before, after: this.economy()!, turn };
    } else if (move.counted?.turn === turn && isDeepStrictEqual(this.economy(), move.counted.after)) {
      const { before } = move.counted;
      changeEconomy(this.actor.campaignId, move.reserved.tokenId, () => before);
    }
  }

  /** What changed, to everyone who may read it, by the paths that send it always. */
  private async tell(readers: ReadonlyMap<string, Set<string>>): Promise<void> {
    const { io, step, fight } = this;
    const { campaignId, userId } = this.actor;
    if (this.effects) await bestEffort('undo.effects', () => resendEffects(campaignId, io));
    await startAuras(io, campaignId, this.back);
    for (const id of this.sheets.keys()) {
      await bestEffort('undo.sheet', async () => {
        const row = await prisma.character.findUnique({ where: { id } });
        if (!row) return;
        await emitCharacterUpdated(campaignId, row, { characterId: id, userId, tokensChanged: false });
        await emitHitPoints(io, campaignId, id);
      });
    }
    for (const mapId of this.tokens.keys()) await bestEffort('undo.map', () => broadcastMapData(io, campaignId, { id: mapId }));
    for (const mapId of this.areasOf) await bestEffort('undo.areas', () => resendAreas(campaignId, mapId));
    for (const [mapId, tokens] of this.tokens) {
      const moved = changedPositions(this.stood.get(mapId)!, tokens);
      const [group, groupFrom] = [moved.map((c) => c.token.id), new Map(moved.map((c) => [c.token.id, c.from]))];
      for (const { token, from, fromElevation } of moved) {
        await afterTokenMoved({ campaignId, mapId, tokenId: token.id, from, to: token.position, ...(fromElevation !== undefined && { fromElevation }), byUserId: userId, kind: 'undo', group, groupFrom, tokens });
      }
      await bestEffort('undo.places', () => openPlaces(campaignId, mapId, this.gone));
    }
    for (const mapId of new Set([...this.tokens.keys(), ...this.areasOf])) await bestEffort('undo.zones', async () => { await syncZones(io, campaignId, mapId); });
    for (const token of [...this.gone, ...this.came]) {
      const { characterId, controlledBy } = token;
      if (!characterId) continue;
      const left = this.gone.includes(token);
      await bestEffort('undo.sheetHp', () => resendSheetHp(io, campaignId, characterId, readers.get(characterId), left ? [token] : []));
      if (controlledBy) await bestEffort('undo.sheetReaders', () => sheetControlChanged(io, campaignId, characterId, left ? controlledBy : null));
    }
    if (this.gone.length > 0 || fight) {
      await dropMootOpportunities(campaignId);
      await bestEffort('undo.crossings', () => dropStaleCrossings(io, campaignId));
    }
    await resendInitiativeState(io, campaignId);
    logger.debug('undo.take', { step: step.id, again: this.again });
  }
}
