// Added for Mistwarden on 2027-01-02.
/**
 * Doors and wall pieces as objects one can hit (SRD 5.1, Objects): `structure` on the wall says what it is made of and its hit
 * points, a door without one is a plain wooden one, and a wall the DM gave none cannot be damaged (utils/rules/worldRules.ts
 * structureOf). Poison and psychic damage and what stays below the threshold do nothing; at 0 hit points it is broken: it
 * stands open for sight and for the way, as a door that was forced, and nobody shuts it until the DM mends it (doorLocks.ts).
 *
 * - `wall.damage`: the DM deals damage, or puts on a hit that waits for them (`strikeId`).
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
import { tokenCentre, type GridFrame } from '../utils/tokenCentre';
import { GRID_FRAME_SELECT } from '../validators/maps';
import type { WallAttack } from '../validators/walls';
import type { Token } from '../websocket/shared';
import { answeredOnce, type Repeated } from './answeredOnce';
import { triggersAfterDoorOpened } from './areaTriggers';
import { takeClaim, turnClaim } from './combatCosts';
import { sheetOf, type CombatMember, type CombatOutcomeOf } from './combatEvents';
import { rollForMember, rolledToken, type RollSent } from './dice';
import { announceDoors, brokenWall, isDoor, openedDoors, storedWalls } from './doorLocks';
import { campaignEffectsMode } from './effects';
import { toGms } from './falls';
import { playersSeeing, sightAudience } from './forcedMove';
import { resendInitiativeState } from './initiative';
import { canControlToken } from './permissions';
import { campaignSettings, incapacitatedRefusal, surpriseRefusal } from './turnEconomy';
import { damageThrows, typedDamage } from './typedRolls';
import { getState } from '../websocket/initiativeState';

const refuse = (error: string) => ({ ok: false as const, error });

export const NO_SUCH_WALL = 'Wall segment not found';
/** Said of a plain wall and, to a player, of a secret door alike. */
export const WALL_HAS_NO_HP = 'That wall cannot be damaged: the DM has given it no hit points';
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

/** One hit on a door or wall piece: written, and the table told where it broke. With the campaign's effects by hand it takes the damage as sent. */
export async function damageStructure(io: Server, campaignId: string, mapId: string, wallId: string, parts: Parts, userId: string | null): Promise<StructureDamaged | { error: string }> {
  const acts = (await campaignEffectsMode(campaignId)) !== 'manual';
  const written = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { wallSegments: true } });
    const walls = storedWalls(map?.wallSegments);
    const at = walls.findIndex((w) => w.id === wallId);
    if (at === -1) return { error: NO_SUCH_WALL };
    const before = walls[at];
    const structure = structureOf(before);
    if (!structure) return { error: before.broken ? 'That is broken already' : WALL_HAS_NO_HP };
    const met = objectHit(parts, structure.damageThreshold);
    const amount = acts ? met.amount : parts.reduce((sum, p) => sum + p.amount, 0);
    const current = Math.max(0, structure.hp.current - amount);
    const after = current === 0 ? brokenWall({ ...before, structure }) : amount > 0 ? { ...before, structure: { ...structure, hp: { ...structure.hp, current } } } : before;
    if (after !== before) {
      walls[at] = after;
      await tx.map.update({ where: { id: mapId }, data: { wallSegments: toJson(walls) } });
    }
    return { before, after, hp: { ...structure.hp, current }, amount, lost: structure.hp.current - current, reason: acts ? met.reason : null };
  });
  if ('error' in written) return { error: written.error! };
  const { before, after, hp, amount, lost, reason } = written;
  if (after !== before) {
    await announceDoors(io, campaignId, mapId, [{ before, after }]);
    // A glyph on a door that is broken open goes off, as on one that is forced. A wall is no door, though what is left of it stands open.
    if (isDoor(before)) await triggersAfterDoorOpened(io, campaignId, mapId, openedDoors([before], [after]), userId);
  }
  return { hp, amount, broken: after.broken === true, reason, change: { id: wallId, lost, before } };
}

/** Give back what a wall lost: whole again in its old type where that hit broke it. Nothing where it is gone. */
export async function restoreStructure(io: Server, campaignId: string, mapId: string, { id, lost, before }: WallChange): Promise<void> {
  const changed = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { wallSegments: true } });
    const walls = storedWalls(map?.wallSegments);
    const at = walls.findIndex((w) => w.id === id);
    const now = walls[at];
    if (!now?.structure || lost <= 0) return null;
    const { was: _was, ...structure } = now.structure;
    const { broken, ...rest } = now;
    const mended = broken ? { type: before.type, ...(before.stuck && { stuck: true as const }) } : {};
    const after: WallSegment = { ...rest, ...mended, structure: { ...structure, hp: { ...structure.hp, current: Math.min(structure.hp.max, structure.hp.current + lost) } } };
    // A door nobody had described is nobody's business again once it is whole.
    if (!before.structure && after.structure!.hp.current === after.structure!.hp.max) delete after.structure;
    walls[at] = after;
    await tx.map.update({ where: { id: mapId }, data: { wallSegments: toJson(walls) } });
    return { before: now, after };
  });
  if (changed) await announceDoors(io, campaignId, mapId, [changed]);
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

/** Whether a member's hit goes on at once, by the campaign's automation; else it waits for the DM. */
export async function landsAtOnce(campaignId: string, role: string | undefined): Promise<boolean> {
  const mode = await campaignEffectsMode(campaignId);
  if (role === 'GM') return mode === 'auto';
  return mode !== 'manual' && (await campaignSettings(campaignId)).automation.playerResults === 'apply';
}

/** What is rolled for a creature at a wall, sent to who is sent that creature: nobody but the DMs for a hidden one. */
export async function rollSeen(io: Server, member: CombatMember, placed: { token: Token; mapId: string; secret?: boolean }, data: Record<string, unknown>): Promise<RollSent | string> {
  const sight = placed.secret || placed.token.visible === false ? null : await playersSeeing(member.campaignId, placed.token.id);
  const kept = !sight?.every;
  const rolled = await rollForMember(io, member, {
    ...data, characterName: placed.token.name, tokenId: placed.token.id, mapId: placed.mapId, ...(kept && { secret: true }),
  }, undefined, undefined, undefined, kept && sight ? sightAudience(sight) : undefined);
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
  landed?: (change: WallChange) => Promise<void>;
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

const waiting = new Map<string, Waiting>();
const WAITING_MAX = 500;
const WAITING_MS = 24 * 3_600_000;
function wait(strike: Waiting): string {
  const id = randomUUID();
  if (waiting.size >= WAITING_MAX) waiting.delete(waiting.keys().next().value!);
  waiting.set(id, strike);
  setTimeout(() => waiting.delete(id), WAITING_MS).unref();
  return id;
}
/** The hits of a siege weapon's step taken back are over. */
export function dropStrikes(step: string): void {
  for (const [id, strike] of waiting) if (strike.step === step) waiting.delete(id);
}

/** An attack roll against a door or wall piece, and its damage by the campaign's automation. */
export async function strikeWall(io: Server, member: CombatMember, strike: Strike): Promise<CombatOutcomeOf<Struck>> {
  const structure = hittable(strike.wall, member.role);
  if (!structure) return refuse(strike.wall.broken ? 'That is broken already' : WALL_HAS_NO_HP);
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

/** Damage for one wall, by who deals it: on at once, or offered to the DM. Also an area's, which has no attack roll (services/siege.ts). */
export async function putOn(io: Server, strike: Omit<Waiting, 'expression' | 'critical'> & Partial<Pick<Waiting, 'expression' | 'critical'>>, parts: Parts): Promise<CombatOutcomeOf<Pick<Struck, 'applied' | 'broken'>>> {
  const { member, mapId, wall } = strike;
  if (!(await landsAtOnce(member.campaignId, member.role))) {
    const strikeId = wait({ expression: '', critical: false, ...strike, parts });
    await tellStruck(member.campaignId, strike, { applied: false, strikeId, parts });
    return { ok: true };
  }
  const done = await damageStructure(io, member.campaignId, mapId, wall.id, parts, member.userId);
  if ('error' in done) return refuse(done.error);
  await strike.landed?.(done.change);
  await tellStruck(member.campaignId, strike, { applied: true, parts, ...toldGm(done) });
  return { ok: true, applied: true, ...(done.broken && { broken: true as const }) };
}

const toldGm = ({ hp, amount, broken, reason }: StructureDamaged) => ({ hp, amount, broken, ...(reason && { reason }) });
/** `wall.struck`, to the GMs alone: who hit which wall with what, and what came of it or waits for them. */
export const tellStruck = (campaignId: string, { mapId, wall, token, name }: Pick<Strike, 'mapId' | 'wall' | 'token' | 'name'>, more: object): Promise<void> =>
  toGms(campaignId, 'wall.struck', (s) => s.emit('wall.struck', { mapId, wallId: wall.id, by: { tokenId: token.id, name: token.name }, with: name, ...more }));

/** `wall.attack.damage`: what the dice of a hit showed, by who threw its d20 or the DM. */
export async function typedStrikeDamage(io: Server, member: CombatMember, { strikeId, typed }: { strikeId: string; typed: number[] }): Promise<CombatOutcomeOf<Pick<Struck, 'applied' | 'broken'>>> {
  const strike = waiting.get(strikeId);
  if (!strike?.throws || strike.member.campaignId !== member.campaignId || (member.role !== 'GM' && strike.member.userId !== member.userId)) return refuse(STRIKE_OVER);
  const damage = typedDamage(strike.throws, typed);
  if (typeof damage === 'string') return refuse(damage);
  waiting.delete(strikeId);
  const done = await rollOn(io, strike, damage);
  if (!done.ok) waiting.set(strikeId, strike);
  return done;
}

/** `wall.damage`, the DM's: damage by hand, or a hit that waits for them put on. */
export async function dealWallDamage(io: Server, member: CombatMember, data: { mapId: string; wallId: string; parts?: Array<{ amount: number; type?: DamageType }>; strikeId?: string }): Promise<CombatOutcomeOf<object>> {
  const strike = data.strikeId ? waiting.get(data.strikeId) : undefined;
  if (data.strikeId && (!strike || strike.member.campaignId !== member.campaignId || strike.mapId !== data.mapId || strike.wall.id !== data.wallId)) return refuse(STRIKE_OVER);
  const parts = data.parts?.map((p) => ({ amount: p.amount, type: p.type ?? null })) ?? strike?.parts;
  if (!parts) return refuse('Say how much damage it takes');
  // Gone before the write, so that two presses put it on once.
  if (data.strikeId) waiting.delete(data.strikeId);
  const done = await damageStructure(io, member.campaignId, data.mapId, data.wallId, parts, member.userId);
  if ('error' in done) return refuse(done.error);
  await strike?.landed?.(done.change);
  return { ok: true, ...toldGm(done) };
}

const once = answeredOnce<CombatOutcomeOf<Struck & { warning?: string }>>();
/** `wall.attack`: a creature's own attack on a door or wall piece. Sent again with its `requestId`, the first answer stands. */
export const attackWall = (io: Server, member: CombatMember, data: WallAttack): Promise<CombatOutcomeOf<Struck & { warning?: string }> & Repeated> =>
  once(member, data.requestId, () => attackWallNow(io, member, data));

async function attackWallNow(io: Server, member: CombatMember, data: WallAttack): Promise<CombatOutcomeOf<Struck & { warning?: string }>> {
  const { campaignId, role, userId } = member;
  const { wallId, ...rest } = data;
  const request: CombatAttackRequest & Omit<WallAttack, 'wallId'> = { ...rest, targetTokenId: wallId };
  const token = (await rolledToken(member, request.actorTokenId, request.mapId))?.token;
  if (!token) return refuse('Token not found');
  if (!canControlToken(role, token, userId)) return refuse('Only the creature\'s player or the DM can act with it');
  const map = await prisma.map.findFirst({ where: { id: request.mapId, campaignId }, select: { ...GRID_FRAME_SELECT, feetPerSquare: true, wallSegments: true, campaign: { select: { gameSystem: true } } } });
  const walls = storedWalls(map?.wallSegments);
  const wall = walls.find((w) => w.id === wallId);
  if (!map || !wall) return refuse(NO_SUCH_WALL);
  if (!hittable(wall, role)) return refuse(wall.broken ? 'That is broken already' : WALL_HAS_NO_HP);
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
  const claim = await turnClaim({ campaignId, role, gameSystem: map.campaign.gameSystem }, request, token, {
    sheet: (await sheetOf(campaignId, token))?.data ?? null, spellRow: async () => null, groupId: null, rayOfThisTurn: false, settings, sent: null,
  });
  // Nothing an attack on a wall sets off: a feature that answers a hit is about creatures.
  if (claim) { claim.hooks = []; claim.frenzy = false; }
  const counted: ReturnType<typeof takeClaim> = claim ? takeClaim(campaignId, token.id, randomUUID(), claim) : { ok: true, warnings: [], undo: null };
  if (!counted.ok) return refuse(counted.error);
  const struck = await strikeWall(io, member, {
    mapId: request.mapId, wall, token, name: request.weapon?.name ?? 'Attack', expression: request.roll.expression,
    ...(request.typed && { typed: request.typed }), ...(request.damage && { damage: request.damage }), ...(role === 'GM' && request.secret && { secret: true }),
  });
  if (!struck.ok) counted.undo?.();
  if (counted.undo) await resendInitiativeState(io, campaignId);
  const said = [warning, ...counted.warnings].filter(Boolean);
  return struck.ok && said.length > 0 ? { ...struck, warning: said.join('. ') } : struck;
}
