// Added for Mistwarden on 2027-01-02.
/**
 * Doors and wall pieces as objects one can hit (SRD 5.1, Objects): `structure` on the wall says what it is made of and its hit
 * points, a door without one is a plain wooden one, and a wall the DM gave none cannot be damaged (utils/rules/worldRules.ts
 * structureOf). Poison and psychic damage and what stays below the threshold do nothing; at 0 hit points it is broken: it
 * stands open for sight and for the way, as a door that was forced, and nobody shuts it until the DM mends it (doorLocks.ts).
 *
 * - `wall.damage`: the DM deals damage, or puts on a hit that waits for them (`strikeId`); `wall.dismiss` lets that one go.
 * - `wall.attack`: a creature attacks one, its roll and damage as `combat.request` takes them, its cost counted the same way.
 * - services/siege.ts strikes with a siege weapon through the same strikeWall.
 *
 * Whose hit goes on at once follows the campaign's automation as a creature's does: the DM's where `effects` is auto, a player's
 * where `playerResults` is apply; else the GMs are told (`wall.struck`, `applied: false`) and put it on. Players are told
 * nothing of a structure's numbers; they are sent the wall once it breaks.
 * shortcut: a hit that waits (for typed damage, for the DM) is kept in memory, and lost by a restart: the DM deals it by hand then.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import type { WallSegment } from '../types/walls';
import { toJson } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import { sightLineBlocked, blocksSight } from '../utils/raycasting';
import { attackDamageMode } from '../utils/rules/attackAutomation';
import { attackResult, keptD20 } from '../utils/rules/combatResolve';
import { critExpression } from '../utils/rules/effects/attacks';
import type { CombatAttackRequest, CombatDamageThrow } from '../utils/rules/effects/combatEvent';
import { damageByType } from '../utils/rules/effects/damageParts';
import type { DamageType } from '../utils/rules/effects/model';
import { objectHit, structureArmorClass, structureOf, type WallStructure } from '../utils/rules/worldRules';
import { playsSheet } from '../utils/standIns';
import { tokenCentre, type GridFrame } from '../utils/tokenCentre';
import { GRID_FRAME_SELECT } from '../validators/maps';
import type { WallAttack } from '../validators/walls';
import type { Token } from '../websocket/shared';
import { answeredOnce, type Repeated } from './answeredOnce';
import { markUndoable, noteWalls } from './appliedChanges';
import { triggersAfterDoorOpened } from './areaTriggers';
import { takeClaim, turnClaim } from './combatCosts';
import { withCommand } from './companionTurn';
import { readEvent, sendCombatEvent, sheetOf, type CombatMember, type CombatOutcomeOf } from './combatEvents';
import { rollForMember, rolledToken, type RollSent } from './dice';
import { announceWalls, brokenWall, isDoor, openedDoors, storedWalls } from './doorLocks';
import { seesWall } from './doorSight';
import { campaignEffectsMode } from './effects';
import { toGms } from './falls';
import { ownDiceReaders } from './forcedMove';
import { resendInitiativeState } from './initiative';
import { fireShot, giveThrownBack, offerShot } from './itemUse';
import { canControlToken } from './permissions';
import { campaignSettings, incapacitatedRefusal, surpriseRefusal } from './turnEconomy';
import { damageThrows, typedDamage } from './typedRolls';
import { getState } from '../websocket/initiativeState';
import { bestEffort } from '../websocket/utils';

const refuse = (error: string) => ({ ok: false as const, error });

export const NO_SUCH_WALL = 'Wall segment not found';
export const WALL_HAS_NO_HP = 'That wall cannot be damaged: the DM has given it no hit points';
export const BROKEN_ALREADY = 'That is broken already';
/** All a player is told of what they cannot attack: a wall without hit points, a secret door, one they do not see, one that is not there. */
export const NOTHING_TO_HIT = 'You see nothing there that you can attack';
export const WALL_TOO_FAR = 'That is out of reach';
const STRIKE_OVER = 'That hit is over: deal the damage by hand';

export type Parts = Array<{ amount: number; type: DamageType | null }>;
/** One wall's damage as it landed: what it lost, and the wall before it. */
export interface WallChange { id: string; lost: number; before: WallSegment }
export interface StructureDamaged { hp: WallStructure['hp']; amount: number; broken: boolean; reason: string | null; change: WallChange }

/** The wall as something this member can hit: a shut secret door is the wall it is to a player. */
export function hittable(wall: WallSegment, role: string | undefined): WallStructure | null {
  if (role !== 'GM' && wall.secret && wall.type !== 'door-open' && !wall.structure) return null;
  return structureOf(wall);
}

/** Why this member may not attack this wall, or null: a player only one they see, by the rule their hand on a door follows (doorSight.ts). */
export async function strikeProblem(member: CombatMember, mapId: string, wall: WallSegment | undefined): Promise<string | null> {
  const gm = member.role === 'GM';
  if (!wall) return gm ? NO_SUCH_WALL : NOTHING_TO_HIT;
  if (!(await seesWall(member, mapId, wall))) return NOTHING_TO_HIT;
  if (wall.broken) return BROKEN_ALREADY;
  return hittable(wall, member.role) ? null : gm ? WALL_HAS_NO_HP : NOTHING_TO_HIT;
}

/** One hit on doors or wall pieces, an area's on all it touches: written and sent at once, and the table told where one broke. With the campaign's effects by hand each takes the damage as sent. */
export async function damageStructures(io: Server, campaignId: string, mapId: string, wallIds: readonly string[], parts: Parts, userId: string | null, /** The combat event whose damage it is: taken back with it. */ eventId?: string): Promise<Array<StructureDamaged | { error: string }>> {
  const acts = (await campaignEffectsMode(campaignId)) !== 'manual';
  const written = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { wallSegments: true } });
    const before = storedWalls(map?.wallSegments);
    const after = [...before];
    const done = wallIds.map((id): StructureDamaged | { error: string } => {
      const at = before.findIndex((w) => w.id === id);
      if (at === -1) return { error: NO_SUCH_WALL };
      const wall = after[at];
      const structure = structureOf(wall);
      if (!structure) return { error: wall.broken ? BROKEN_ALREADY : WALL_HAS_NO_HP };
      const met = objectHit(parts, structure.damageThreshold);
      const amount = acts ? met.amount : parts.reduce((sum, p) => sum + p.amount, 0);
      const current = Math.max(0, structure.hp.current - amount);
      if (amount > 0 || current === 0) after[at] = current === 0 ? brokenWall({ ...wall, structure }) : { ...wall, structure: { ...structure, hp: { ...structure.hp, current } } };
      return { hp: { ...structure.hp, current }, amount, broken: after[at].broken === true, reason: acts ? met.reason : null, change: { id, lost: structure.hp.current - current, before: wall } };
    });
    if (after.some((w, i) => w !== before[i])) await tx.map.update({ where: { id: mapId }, data: { wallSegments: toJson(after) } });
    if (eventId) await noteWalls(tx, campaignId, eventId, mapId, done.flatMap((d) => ('error' in d ? [] : [d.change])));
    return { before, after, done };
  });
  const { before, after, done } = written;
  await announceWalls(io, campaignId, mapId, before, after);
  // A glyph on a door that is broken open goes off, as on one that is forced. A wall is no door, though what is left of it stands open.
  const doors = before.filter(isDoor);
  const opened = openedDoors(doors, after);
  if (opened.length > 0) await triggersAfterDoorOpened(io, campaignId, mapId, opened, userId);
  // An event that is applied already has something to take back only now: the DM's card says so.
  if (eventId) await bestEffort('structures.undoable', async () => {
    const event = await readEvent(campaignId, eventId);
    if (!event || event.undoable) return;
    const was = { ...event };
    await markUndoable(event);
    // Against what it was: a player, whose copy says nothing of it, would else be sent the same twice as a wall they may not see was hit.
    if (event.undoable) await sendCombatEvent(io, campaignId, event, false, false, was);
  });
  return done;
}

/**
 * A wall with what one hit took of it given back: whole again in its old type where nothing else keeps it broken. Never above its maximum.
 * shortcut: the hit gives back what it took, so after a later one that went past 0 the wall has a little more than without the first; keep each hit's whole amount once a table minds.
 */
export function wallGivenBack(now: WallSegment, { lost, before }: Pick<WallChange, 'lost' | 'before'>): WallSegment {
  if (!now.structure || lost <= 0) return now;
  const { was: _was, ...structure } = now.structure;
  const { broken, ...rest } = now;
  const mended = broken ? { type: before.type, ...(before.stuck && { stuck: true as const }) } : {};
  const back: WallSegment = { ...rest, ...mended, structure: { ...structure, hp: { ...structure.hp, current: Math.min(structure.hp.max, structure.hp.current + lost) } } };
  // A door nobody had described is nobody's business again once it is whole.
  if (!before.structure && back.structure!.hp.current === back.structure!.hp.max) delete back.structure;
  return back;
}

/** The same hit put on again. */
export function wallHitAgain(now: WallSegment, { lost }: Pick<WallChange, 'lost'>): WallSegment {
  const structure = structureOf(now);
  if (!structure) return now;
  const current = Math.max(0, structure.hp.current - lost);
  return current === 0 ? brokenWall({ ...now, structure }) : { ...now, structure: { ...structure, hp: { ...structure.hp, current } } };
}

/** Give back what walls lost to a strike that is no combat event's; an event's go with it (takeBack.ts). Nothing for one that is gone. */
export async function restoreStructures(io: Server, campaignId: string, mapId: string, changes: readonly WallChange[]): Promise<void> {
  if (changes.length === 0) return;
  const written = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { wallSegments: true } });
    const stood = storedWalls(map?.wallSegments);
    const after = stood.map((now) => { const change = changes.find((c) => c.id === now.id); return change ? wallGivenBack(now, change) : now; });
    if (after.some((w, i) => w !== stood[i])) await tx.map.update({ where: { id: mapId }, data: { wallSegments: toJson(after) } });
    return { stood, after };
  });
  await announceWalls(io, campaignId, mapId, written.stood, written.after);
}

/** The point of a wall nearest to another, a hair short of it where asked, and how far it is from there in map pixels. */
export function nearestOnWall(wall: Pick<WallSegment, 'x1' | 'y1' | 'x2' | 'y2'>, from: { x: number; y: number }): { x: number; y: number; px: number } {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const along = Math.max(0, Math.min(1, ((from.x - wall.x1) * dx + (from.y - wall.y1) * dy) / (dx * dx + dy * dy || 1)));
  const x = wall.x1 + along * dx;
  const y = wall.y1 + along * dy;
  return { x, y, px: Math.hypot(from.x - x, from.y - y) };
}

/** Feet from a token's edge to a point of the map. */
export const feetToPoint = (token: Token, px: number, frame: GridFrame, feetPerSquare: number): number =>
  Math.max(0, px / frame.gridSize - Math.max(token.size.width, 1) / 2) * feetPerSquare;

/** Whether something that blocks sight stands between a point and the nearest point of a wall, the wall itself aside. */
export function wallBetween(from: { x: number; y: number }, to: { x: number; y: number }, walls: readonly WallSegment[], but?: string): boolean {
  // A look that ends just short: a wall that joins it is not between (as doorTry.ts reachOfDoor).
  const short = { x: to.x + (from.x - to.x) * 0.05, y: to.y + (from.y - to.y) * 0.05 };
  return sightLineBlocked(from, short, walls.filter((w) => w.id !== but && blocksSight(w)));
}

/** Whether a member's hit on this wall goes on at once, by the campaign's automation; else it waits for the DM, as a player's on a door the DM gave no hit points always does. */
async function landsAtOnce(campaignId: string, role: string | undefined): Promise<(wall: WallSegment) => boolean> {
  const mode = await campaignEffectsMode(campaignId);
  if (role === 'GM') return () => mode === 'auto';
  const applies = mode !== 'manual' && (await campaignSettings(campaignId)).automation.playerResults === 'apply';
  return (wall) => applies && !!wall.structure;
}

/** What is rolled for a creature at a wall, to who is sent that creature (forcedMove.ts ownDiceReaders): the DMs alone for a hidden one, and without the weapon's name where somebody is sent only its shape. */
export async function rollSeen(io: Server, member: CombatMember, placed: { token: Token; mapId: string; secret?: boolean }, data: Record<string, unknown> & { kind: 'attack' | 'damage' }): Promise<RollSent | string> {
  const { secret, audience, named } = placed.secret ? { secret: true, audience: undefined, named: true } : await ownDiceReaders(member.campaignId, placed.token);
  const plain = data.kind === 'attack' ? 'Attack' : 'Damage';
  const rolled = await rollForMember(io, member, {
    ...data, ...(!named && { purpose: plain, label: plain }), characterName: placed.token.name, tokenId: placed.token.id, mapId: placed.mapId, ...(secret && { secret: true }),
  }, undefined, undefined, undefined, audience);
  return rolled.ok ? rolled.roll : rolled.error;
}

interface Strike {
  mapId: string;
  wall: WallSegment;
  /** Who strikes, and with what; `secret`: for the DMs alone. */
  token: Token;
  name: string;
  secret?: boolean;
  expression: string;
  typed?: number[];
  damage?: NonNullable<CombatAttackRequest['damage']>;
  /** The siege weapon's step it belongs to (services/siege.ts), and what to do with the damage as it lands. */
  step?: string;
  /** The combat event whose damage it is (an area's): what it does to the wall goes with that event. */
  eventId?: string;
  landed?: (changes: WallChange[]) => Promise<void>;
}
/** A hit whose damage is not on yet: `throws` waits for the dice of who threw the d20, `parts` for the DM. */
interface Waiting extends Strike { member: CombatMember; critical: boolean; throws?: CombatDamageThrow[]; parts?: Parts }
export interface Struck {
  outcome: 'hit' | 'miss';
  critical?: true;
  total: number;
  /** Real dice: what to throw for the damage, answered with `wall.attack.damage`. */
  strikeId?: string;
  throws?: CombatDamageThrow[];
  /** The hit is on; absent where the DM decides, or no damage was rolled. */
  applied?: true;
  broken?: true;
}

/** The hits that wait, by campaign, each with the timer that ends it. */
const waiting = new Map<string, Map<string, { strike: Waiting; timer: NodeJS.Timeout }>>();
/** The most a campaign keeps: past it its oldest is over. */
export const WAITING_MAX = 50;
const WAITING_MS = 24 * 3_600_000;
/** One that waits no more, whatever became of it: the card the DMs have of it closes (`wall.struck.over`). One that still waits for its dice has none. */
function forget(campaignId: string, id: string): void {
  const own = waiting.get(campaignId);
  const gone = own?.get(id);
  clearTimeout(gone?.timer);
  if (gone?.strike.parts) void toGms(campaignId, 'wall.struck.over', (s) => s.emit('wall.struck.over', { mapId: gone.strike.mapId, wallId: gone.strike.wall.id, strikeId: id }));
  own?.delete(id);
  if (own?.size === 0) waiting.delete(campaignId);
}
function wait(strike: Waiting, id: string = randomUUID()): string {
  const { campaignId } = strike.member;
  const own = waiting.get(campaignId) ?? new Map<string, { strike: Waiting; timer: NodeJS.Timeout }>();
  if (own.size >= WAITING_MAX) forget(campaignId, own.keys().next().value!);
  waiting.set(campaignId, own.set(id, { strike, timer: setTimeout(() => forget(campaignId, id), WAITING_MS).unref() }));
  return id;
}
const waitingStrike = (campaignId: string, id: string): Waiting | undefined => waiting.get(campaignId)?.get(id)?.strike;
/** The hits that wait of a siege weapon's step, or of a combat event, are over: it was taken back. */
export function dropStrikes(campaignId: string, of: string): void {
  for (const [id, { strike }] of [...waiting.get(campaignId) ?? []]) if (strike.step === of || strike.eventId === of) forget(campaignId, id);
}

/** An attack roll against a door or wall piece, and its damage by the campaign's automation. */
export async function strikeWall(io: Server, member: CombatMember, strike: Strike): Promise<CombatOutcomeOf<Struck>> {
  const structure = structureOf(strike.wall);
  if (!structure) return refuse(BROKEN_ALREADY);
  const expression = strike.typed ? typedD20(strike.expression, strike.typed) : strike.expression;
  const roll = await rollSeen(io, member, strike, { expression, kind: 'attack', purpose: `${strike.name} Attack${strike.typed ? ' (typed)' : ''}`, label: strike.name });
  if (typeof roll === 'string') return refuse(roll);
  const face = strike.typed ? keptFace(strike.expression, strike.typed) : keptD20(roll.breakdown);
  const { outcome, critical } = attackResult({ total: roll.result, face }, structureArmorClass(structure));
  if (outcome !== 'hit') return { ok: true, outcome: 'miss', total: roll.result };
  const hit = { ok: true as const, outcome: 'hit' as const, ...(critical && { critical: true as const }), total: roll.result };
  const mode = attackDamageMode((await campaignSettings(member.campaignId)).automation);
  if (!strike.damage || mode === 'manual') {
    await tellStruck(member.campaignId, strike, { applied: false });
    return hit;
  }
  const held: Waiting = { ...strike, member, critical };
  const throws = strike.typed ? damageThrows(strike.damage, critical) : null;
  if (throws?.some((t) => t.dice)) {
    const strikeId = wait({ ...held, throws });
    return { ...hit, strikeId, throws };
  }
  const twice = (e: string) => (critical ? critExpression(e) : e);
  const done = await rollOn(io, held, { expression: twice(strike.damage.expression), ...(strike.damage.parts && { parts: strike.damage.parts.map((p) => ({ ...p, expression: twice(p.expression) })) }) });
  return done.ok ? { ...hit, ...done } : done;
}

/** The d20s as typed, in place of those of the expression: the kept one with the rest of the roll. */
const keptFace = (expression: string, faces: readonly number[]): number =>
  (/d20kl/i.test(expression) ? Math.min(...faces) : Math.max(...faces));
const typedD20 = (expression: string, faces: readonly number[]): string => expression.replace(/^\s*\d*d20(?:k[hl]1)?/i, String(keptFace(expression, faces)));
/** How many d20s an attack roll throws. */
export const d20sOf = (expression: string): number => Number(/^\s*(\d*)d20/i.exec(expression)?.[1] || 1);

/** Roll a hit's damage and put it on, or leave it to the DM. */
async function rollOn(io: Server, strike: Waiting, damage: { expression: string; parts?: Array<{ expression: string; type: DamageType | null }>; typed?: true }): Promise<CombatOutcomeOf<Pick<Struck, 'applied' | 'broken'>>> {
  const roll = await rollSeen(io, strike.member, strike, {
    expression: damage.expression, ...(damage.parts && { damageParts: damage.parts }), kind: 'damage', label: strike.name,
    purpose: `${strike.name} damage${strike.critical ? ' (Critical)' : ''}${damage.typed ? ' (typed)' : ''}`,
  });
  if (typeof roll === 'string') return refuse(roll);
  const parts = damagePartsOf(roll);
  return putOn(io, { ...strike, parts }, parts);
}

/** A damage roll by type, never below 0. */
export const damagePartsOf = (roll: Pick<RollSent, 'result' | 'breakdown'>): Parts =>
  (damageByType({ result: roll.result, kind: 'damage', breakdown: roll.breakdown }) ?? [{ amount: roll.result, type: null }]).map((p) => ({ amount: Math.max(0, p.amount), type: p.type ?? null }));

type Blow = Omit<Waiting, 'wall' | 'expression' | 'critical'> & Partial<Pick<Waiting, 'expression' | 'critical'>>;
/** Damage for one wall, by who deals it: on at once, or offered to the DM. */
async function putOn(io: Server, { wall, ...blow }: Blow & { wall: WallSegment }, parts: Parts): Promise<CombatOutcomeOf<Pick<Struck, 'applied' | 'broken'>>> {
  const [done] = await putOnWalls(io, blow, [wall], parts);
  if (!done) return { ok: true };
  return 'error' in done ? refuse(done.error) : { ok: true, applied: true, ...(done.broken && { broken: true as const }) };
}

/** One damage roll for several walls, an area's (services/siege.ts): those it goes on at once are written together. Answers what came of those. */
export async function putOnWalls(io: Server, blow: Blow, walls: readonly WallSegment[], parts: Parts): Promise<Array<StructureDamaged | { error: string }>> {
  const { member, mapId } = blow;
  const lands = await landsAtOnce(member.campaignId, member.role);
  const now = walls.filter(lands);
  for (const wall of walls.filter((w) => !now.includes(w))) {
    const strikeId = wait({ expression: '', critical: false, ...blow, wall, parts });
    await tellStruck(member.campaignId, { ...blow, wall }, { applied: false, strikeId, parts });
  }
  if (now.length === 0) return [];
  const done = await damageStructures(io, member.campaignId, mapId, now.map((w) => w.id), parts, member.userId, blow.eventId);
  const hit = done.flatMap((d, i) => ('error' in d ? [] : [{ wall: now[i], d }]));
  if (hit.length > 0) await blow.landed?.(hit.map(({ d }) => d.change));
  for (const { wall, d } of hit) await tellStruck(member.campaignId, { ...blow, wall }, { applied: true, parts, ...toldGm(d) });
  return done;
}

const toldGm = ({ hp, amount, broken, reason }: StructureDamaged) => ({ hp, amount, broken, ...(reason && { reason }) });
/** `wall.struck`, to the GMs alone: who hit which wall with what, and what came of it or waits for them. */
export const tellStruck = (campaignId: string, { mapId, wall, token, name }: Pick<Strike, 'mapId' | 'wall' | 'token' | 'name'>, more: object): Promise<void> =>
  toGms(campaignId, 'wall.struck', (s) => s.emit('wall.struck', { mapId, wallId: wall.id, by: { tokenId: token.id, name: token.name }, with: name, ...more }));

/** `wall.attack.damage`: what the dice of a hit showed, by who threw its d20 or the DM. */
export async function typedStrikeDamage(io: Server, member: CombatMember, { strikeId, typed }: { strikeId: string; typed: number[] }): Promise<CombatOutcomeOf<Pick<Struck, 'applied' | 'broken'>>> {
  const strike = waitingStrike(member.campaignId, strikeId);
  if (!strike?.throws || (member.role !== 'GM' && strike.member.userId !== member.userId)) return refuse(STRIKE_OVER);
  const damage = typedDamage(strike.throws, typed);
  if (typeof damage === 'string') return refuse(damage);
  forget(member.campaignId, strikeId);
  const done = await rollOn(io, strike, damage);
  if (!done.ok) wait(strike, strikeId);
  return done;
}

/** `wall.damage`, the DM's: damage by hand, or a hit that waits for them put on. */
export async function dealWallDamage(io: Server, member: CombatMember, data: { mapId: string; wallId: string; parts?: Array<{ amount: number; type?: DamageType }>; strikeId?: string }): Promise<CombatOutcomeOf<object>> {
  const strike = data.strikeId ? waitingStrike(member.campaignId, data.strikeId) : undefined;
  if (data.strikeId && (!strike || strike.mapId !== data.mapId || strike.wall.id !== data.wallId)) return refuse(STRIKE_OVER);
  const parts = data.parts?.map((p) => ({ amount: p.amount, type: p.type ?? null })) ?? strike?.parts;
  if (!parts) return refuse('Say how much damage it takes');
  // Gone before the write, so that two presses put it on once.
  if (data.strikeId) forget(member.campaignId, data.strikeId);
  const [done] = await damageStructures(io, member.campaignId, data.mapId, [data.wallId], parts, member.userId, strike?.eventId);
  if ('error' in done) return refuse(done.error);
  await strike?.landed?.([done.change]);
  return { ok: true, ...toldGm(done) };
}

/** `wall.dismiss`, the DM's: a hit that waits for them let go; nothing of it lands. */
export function dismissStrike(member: CombatMember, { strikeId }: { strikeId: string }): CombatOutcomeOf<object> {
  if (!waitingStrike(member.campaignId, strikeId)?.parts) return refuse('That hit is over');
  forget(member.campaignId, strikeId);
  return { ok: true };
}

/** `ammo`: the piece the shot takes, offered as combat.request's answer offers it. */
type WallAttacked = CombatOutcomeOf<Struck & { warning?: string; ammo?: unknown }>;
const once = answeredOnce<WallAttacked>();
/** `wall.attack`: a creature's own attack on a door or wall piece. Sent again with its `requestId`, the first answer stands. */
export const attackWall = (io: Server, member: CombatMember, data: WallAttack): Promise<WallAttacked & Repeated> =>
  once(member, data.requestId, () => attackWallNow(io, member, data));

async function attackWallNow(io: Server, member: CombatMember, data: WallAttack): Promise<WallAttacked> {
  const { campaignId, role, userId } = member;
  const { wallId, ...rest } = data;
  const request: CombatAttackRequest & Omit<WallAttack, 'wallId'> = { ...rest, targetTokenId: wallId };
  const token = (await rolledToken(member, request.actorTokenId, request.mapId))?.token;
  if (!token) return refuse('Token not found');
  if (!canControlToken(role, token, userId)) return refuse('Only the creature\'s player or the DM can act with it');
  const map = await prisma.map.findFirst({ where: { id: request.mapId, campaignId }, select: { ...GRID_FRAME_SELECT, feetPerSquare: true, wallSegments: true, campaign: { select: { gameSystem: true } } } });
  const walls = storedWalls(map?.wallSegments);
  const wall = walls.find((w) => w.id === wallId);
  const problem = await strikeProblem(member, request.mapId, wall);
  if (!map || !wall || problem) return refuse(problem ?? NO_SUCH_WALL);
  if (request.typed && request.typed.length !== d20sOf(request.roll.expression)) return refuse('Type each d20 of the roll');

  // The reach is the asker's word, as on a creature; the DM's stands whatever it is.
  const centre = tokenCentre(token, map);
  const near = nearestOnWall(wall, centre);
  const range = Math.max(5, request.weaponAttack?.range ?? 5);
  if (role !== 'GM' && (feetToPoint(token, near.px, map, map.feetPerSquare) > range + 0.05 * map.feetPerSquare || wallBetween(centre, near, walls, wall.id))) return refuse(WALL_TOO_FAR);

  const settings = await campaignSettings(campaignId);
  const state = getState(campaignId);
  const surprised = surpriseRefusal(state.active ? state.combatants.find((c) => c.tokenId === token.id) : undefined, settings.rules, 'act');
  if (surprised) return refuse(surprised);
  const { refusal, warning } = await incapacitatedRefusal(campaignId, role, token);
  if (refusal) return refuse(refusal);
  const sheet = await sheetOf(campaignId, token);
  const claim = await turnClaim({ campaignId, role, gameSystem: map.campaign.gameSystem }, request, token, {
    sheet: sheet?.data ?? null, spellRow: async () => null, groupId: null, rayOfThisTurn: false, settings, sent: null,
  });
  // Nothing an attack on a wall sets off: a feature that answers a hit is about creatures.
  if (claim) { claim.hooks = []; claim.frenzy = false; }
  const act = randomUUID();
  const taken: ReturnType<typeof takeClaim> = claim ? takeClaim(campaignId, token.id, act, claim) : { ok: true, warnings: [], undo: null };
  const counted = taken.ok ? await withCommand(campaignId, role, token, settings, request.spend, act, taken) : taken;
  if (!counted.ok) return refuse(counted.error);
  // A weapon that fires ammunition fires it at a door too, by the same rule (itemUse.ts fireShot).
  const shot = sheet && request.weapon && !request.weaponAttack?.thrown ? await fireShot(member, sheet.id, request.weapon.name, request.weaponAttack?.properties) : null;
  if (shot && !shot.ok) {
    counted.undo?.();
    return refuse(shot.error);
  }
  const struck = await strikeWall(io, member, {
    mapId: request.mapId, wall, token, name: request.weapon?.name ?? 'Attack', expression: request.roll.expression,
    ...(request.typed && { typed: request.typed }), ...(request.damage && { damage: request.damage }), ...(role === 'GM' && request.secret && { secret: true }),
  });
  if (!struck.ok) {
    counted.undo?.();
    if (shot?.piece) await bestEffort('wall.ammo', () => giveThrownBack(member, shot.piece!));
  }
  if (counted.undo) await resendInitiativeState(io, campaignId);
  if (!struck.ok) return struck;
  // Who does not read the sheet learns nothing of its ammunition (as combat.request).
  const reads = role === 'GM' || playsSheet(userId, sheet);
  if (shot?.offer && !reads) void bestEffort('ammo.offer', () => offerShot(io, campaignId, shot.offer!));
  const said = [warning, ...counted.warnings, reads ? shot?.warning : undefined].filter(Boolean);
  return { ...struck, ...(shot?.offer && reads && { ammo: shot.offer }), ...(said.length > 0 && { warning: said.join('. ') }) };
}
