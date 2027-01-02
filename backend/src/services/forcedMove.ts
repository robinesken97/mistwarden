// Added for Mistwarden on 2026-12-18 (D2).
/**
 * Forced movement (`token.push`): a token pushed away from, or pulled toward,
 * a creature or a point by a set number of feet (SRD 5.1: Thunderwave
 * "pushed 10 feet away from you", Shoving a Creature "push it 5 feet away
 * from you"; an invocation or a feature that pushes or pulls, by the DM's
 * mapping).
 *
 * - **Line:** the straight line from the origin's centre through the token's
 *   centre (away) or back toward the origin (toward), walked square by square
 *   (straightPath: a diagonal one square, 5E), its longer axis taking one
 *   square for each 5 feet, so a push along a diagonal moves as many squares
 *   as along a row.
 * - **Stops** before a square it cannot enter: past the map's edge, across a
 *   wall or closed or locked door or window (Map.wallSegments), across a wall
 *   area that blocks movement (Wall of Force, Wall of Stone), or into another
 *   creature's space (a token on the same plane that is no object). A pull
 *   stops where the next square would bring it no nearer the origin.
 * - **No movement, no opportunity attack:** the move goes through the
 *   token-moved hook as `kind: 'push'` with the squares it crossed as its
 *   `path`. It costs the token none of its speed (services/movement.ts counts
 *   only the acting combatant's own drop) and provokes no opportunity attack
 *   (services/reactions.ts; SRD 5.1, Opportunity Attacks). An area it is
 *   pushed through acts as for any move (Spike Growth, services/areaZones.ts).
 * - **Who:** the DM any token. A player while the session is live, for a
 *   token they can see, from a creature they control (`fromTokenId`): the
 *   caster or the shover; with a grant (`eventId`) only, unless the campaign's
 *   table rule `playersPushFreely` is on (P8).
 * - **Log:** a system message in the chat says who was moved how far, and
 *   what stopped it: to the players only where every one of them is sent the
 *   token before and after it, else to the GM alone. A pusher some player is not sent is "a point"
 *   to them, and a secret event's spell and caster are left out of their line.
 * - **Unseen creature:** a creature that stops it still stops it (it is
 *   there), but one a player is not sent is neither named nor called a
 *   creature to them: that player's preview and answer say only that it
 *   stopped early (`'early'`), and so does the chat line unless every player
 *   of the campaign is sent it. The GM's chat line says what stopped it
 *   (sendSystemMessage's `gmContent`).
 * - **Granted** (`eventId`, services/pushGrants.ts): a resolved Thunderwave,
 *   Gust of Wind or Repelling Blast event, or a feature's save. The push must go away from the
 *   event's caster, at most the feet the spell grants, once per target, until
 *   the caster's next turn begins (services/pushGrants.ts); a player sends it for the
 *   caster they control, as above. One that moves no square keeps its grant.
 * - A rider or a mount that is pushed lets go of the other, as a teleport
 *   does (utils/mounts.ts uncouple); the rider's save to stay on is the DM's.
 *
 * Square grids only: a hex map's push is moved by hand.
 */

import { asHidden } from './fogCover';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked, clampTokenPosition } from '../utils/mapTokens';
import { cellOnMap, isHexGrid, tokenCentre, type GridFrame } from '../utils/tokenCentre';
import { straightPath } from '../utils/movementCost';
import { moveCoupled, uncouple } from '../utils/mounts';
import { areaWalls } from '../utils/areaGeometry';
import { canActOnTokenPlane } from '../utils/spirit-layer';
import { tokenPublicName } from '../utils/tokenDisplayName';
import type { WallSegment } from '../types/walls';
import { canControlToken, canMoveTokensNow, canReadMap, PAUSED_MOVE_REFUSAL } from './permissions';
import { afterTokenMoved, changedPositions } from './tokenMoved';
// A cycle (it reaches this file through riding.ts), used at call time only.
import { askToStay } from './unseating';
import { tableRulesOf } from '../utils/rules/tableRules';
import { frameOf } from './areaZones';
import { broadcastMapData, type Token } from '../websocket/shared';
import { bestEffort, sendSystemMessage } from '../websocket/utils';
import { mayName, nameKept, seenBy, type Seen } from './effects';
import { sheetReadByAll } from './sheetHp';
import type { NamedTo } from './dice';
import type { RollAudience } from '../utils/logVisibility';
import type { ForcedMoveRequest } from '../validators/movement';
import type { EconomyActor } from './turnEconomy';
import { markPushMade, pushMade, readGrant, unmarkPush, type PushGrant } from './pushGrants';

type Pt = { x: number; y: number };
export interface Segment { x1: number; y1: number; x2: number; y2: number }

/**
 * What stopped a push short of its feet: the map's edge, a wall, a creature,
 * or (a pull) the origin reached; `'early'` to a player not sent the creature
 * that stopped it.
 */
export type PushStop = 'edge' | 'wall' | 'creature' | 'origin' | 'early' | null;

export interface PushResult {
  /** Where the token stands after it. */
  to: Pt;
  /** The squares it crossed, `to` last; empty where it could not move. */
  path: Pt[];
  /** Feet it was moved: the squares crossed times the map's feet per square. */
  movedFt: number;
  stoppedBy: PushStop;
}

/** A walk as the server knows it: also which creature stopped it, sent to nobody. */
export type PushWalked = PushResult & { blocker: string | null };

export type ForcedMoveOutcome = { ok: true; result: PushResult; moved: boolean } | { ok: false; error: string };

/** A refusal as a sentence: ending with a period. */
export const asSentence = (words: string): string => (/[.!?]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`);

const refuse = (error: string): ForcedMoveOutcome => ({ ok: false, error: asSentence(error) });

/** Wall types a body cannot pass: a wall, a closed or locked door, a window. An open door lets it through. */
export const BLOCKS_BODY = new Set(['wall', 'door-closed', 'door-locked', 'window']);

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Whether the segment a–b meets the wall segment, touching included. */
export function segmentCrosses(a: Pt, b: Pt, w: Segment): boolean {
  const p = { x: w.x1, y: w.y1 };
  const q = { x: w.x2, y: w.y2 };
  const d1 = cross(p, q, a);
  const d2 = cross(p, q, b);
  const d3 = cross(a, b, p);
  const d4 = cross(a, b, q);
  const EPS = 1e-9;
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true;
  const on = (o: Pt, s: Pt, e: Pt, d: number) => Math.abs(d) <= EPS && Math.min(s.x, e.x) - EPS <= o.x && o.x <= Math.max(s.x, e.x) + EPS && Math.min(s.y, e.y) - EPS <= o.y && o.y <= Math.max(s.y, e.y) + EPS;
  return on(a, p, q, d1) || on(b, p, q, d2) || on(p, a, b, d3) || on(q, a, b, d4);
}

const sizeOf = (t: Pick<Token, 'size'>) => ({ width: t.size?.width ?? 1, height: t.size?.height ?? 1 });

/** Whether two footprints share a square. */
export function overlaps(a: Pt, as: { width: number; height: number }, b: Pt, bs: { width: number; height: number }): boolean {
  return a.x < b.x + bs.width && b.x < a.x + as.width && a.y < b.y + bs.height && b.y < a.y + as.height;
}

/** Whether a token of `size` at `to` stands wholly on the map. */
function fitsOnMap(to: Pt, size: { width: number; height: number }, frame: GridFrame): boolean {
  const kept = clampTokenPosition(to, size, frame);
  return cellOnMap({ x: Math.floor(to.x), y: Math.floor(to.y) }, frame) && kept.x === to.x && kept.y === to.y;
}

/**
 * Walk a push or pull, square by square, and stop where the head of this file
 * says. `origin` in map pixels; `walls` the segments that stop a body (the
 * map's and the areas' that block movement); `others` the creatures in the way.
 */
export function walkPush(
  token: Token,
  origin: Pt,
  feet: number,
  direction: 'away' | 'toward',
  frame: GridFrame & { feetPerSquare: number },
  walls: readonly Segment[],
  others: ReadonlyArray<Pick<Token, 'id' | 'position' | 'size'>>,
): PushWalked | { error: string } {
  const start = token.position;
  const centre = tokenCentre(token, frame);
  const vx = centre.x - origin.x;
  const vy = centre.y - origin.y;
  if (Math.hypot(vx, vy) < 1e-6) return { error: 'The token stands on the point it would be pushed from: pick another' };
  const sign = direction === 'away' ? 1 : -1;
  const squares = Math.floor(feet / (frame.feetPerSquare || 5));
  // Scaled so the longer axis takes `squares` steps: a diagonal square is one square's feet (5E). Map pixels run down, cells up.
  const along = Math.max(Math.abs(vx), Math.abs(vy));
  const end = { x: Math.round((sign * vx / along) * squares), y: Math.round((-sign * vy / along) * squares) };
  const size = sizeOf(token);
  const path: Pt[] = [];
  let at = start;
  let stoppedBy: PushStop = null;
  let blocker: string | null = null;
  for (const step of straightPath({ x: 0, y: 0 }, end)) {
    const next = { x: start.x + step.x, y: start.y + step.y };
    const from = tokenCentre({ ...token, position: at }, frame);
    const to = tokenCentre({ ...token, position: next }, frame);
    if (direction === 'toward' && Math.hypot(to.x - origin.x, to.y - origin.y) >= Math.hypot(from.x - origin.x, from.y - origin.y) - 1e-6) { stoppedBy = 'origin'; break; }
    if (!fitsOnMap(next, size, frame)) { stoppedBy = 'edge'; break; }
    if (walls.some((w) => segmentCrosses(from, to, w))) { stoppedBy = 'wall'; break; }
    const hit = others.find((o) => overlaps(next, size, o.position, sizeOf(o)));
    if (hit) { stoppedBy = 'creature'; blocker = hit.id; break; }
    path.push(next);
    at = next;
  }
  return { to: at, path, movedFt: path.length * (frame.feetPerSquare || 5), stoppedBy, blocker };
}

/** The segments that stop a body on this map: its walls, and its areas' walls that block movement. */
export async function bodyWalls(mapId: string, map: GridFrame & { feetPerSquare: number; wallSegments: unknown }, gameSystem: string | null | undefined): Promise<Segment[]> {
  const stored = (Array.isArray(map.wallSegments) ? map.wallSegments : []) as WallSegment[];
  const areas = await prisma.mapArea.findMany({ where: { mapId, kind: 'area', blocksMovement: true } });
  const fromAreas = areaWalls(areas, frameOf(map, gameSystem)).filter((w) => w.blocksMovement);
  return [...stored.filter((w) => BLOCKS_BODY.has(w.type)), ...fromAreas];
}

const STOPPED_WORDS: Record<Exclude<PushStop, null | 'early'>, string> = {
  edge: 'the edge of the map', wall: 'a wall', creature: 'another creature', origin: 'where it was pulled to',
};

/** Whether this member is sent the token on the table's map and has it drawn (effects.ts seenBy): the GM always. */
export async function memberSees(campaignId: string, member: { userId: string; role?: string }, tokenId: string): Promise<boolean> {
  if (member.role === 'GM') return true;
  return (await seenBy(campaignId, [{ userId: member.userId, role: member.role ?? 'SPECTATOR' }])).get(member.userId)?.tokenIds.has(tokenId) === true;
}

/** Whether this member is sent the token at all, as a shape if it is obscured (seenBy `sent`, the rule combatEvents.ts finds tokens by): the GM always. */
export async function memberSent(campaignId: string, member: { userId: string; role?: string }, tokenId: string): Promise<boolean> {
  if (member.role === 'GM') return true;
  return (await seenBy(campaignId, [{ userId: member.userId, role: member.role ?? 'SPECTATOR' }])).get(member.userId)?.sent.has(tokenId) ?? false;
}

/**
 * Which players of the campaign, connected or not, are sent the token on the table's map and have it drawn (effects.ts seenBy): `full` those who are
 * sent it whole, `unnamed` those of them its name is hidden from, `shape` those sent only its shape (obscured), `every` whether all of them are sent it whole. One sight
 * pass; `seen` is what it read, for a caller that needs more of it.
 */
export async function playersSeeing(campaignId: string, tokenId: string): Promise<{ every: boolean; full: string[]; unnamed: string[]; shape: string[]; seen: Map<string, Seen> }> {
  const players = await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } });
  const seen = await seenBy(campaignId, players);
  const full = players.filter((p) => seen.get(p.userId)?.tokenIds.has(tokenId)).map((p) => p.userId);
  const shape = players.filter((p) => !full.includes(p.userId) && seen.get(p.userId)?.sent.has(tokenId)).map((p) => p.userId);
  return { every: full.length === players.length, full, unnamed: full.filter((userId) => nameKept(seen.get(userId), tokenId)), shape, seen };
}

/** The roll's audience for these players (utils/logVisibility.ts RollAudience), none where no player is sent the creature. One its name is hidden from reads no name, as one sent its shape. */
export function sightAudience(sight: { full: string[]; unnamed: string[]; shape: string[] }): RollAudience | undefined {
  return sight.full.length + sight.shape.length > 0 ? { sentTo: [...sight.full, ...sight.shape], shapeOnly: [...sight.shape, ...sight.unnamed] } : undefined;
}

/**
 * Who reads dice the server rolls for a creature by a feature or a reaction of its own (moments.ts rolled, combatEvents.ts rollReaction): everybody
 * where every player is sent the creature, else the GMs, who rolls and who is sent it. `named`: whether the roll may say which feature it is, which one sent
 * only a shape is not told. A character with no token has nothing to be sent: its roll is open, and named where every member reads its sheet.
 */
export async function ownDiceReaders(campaignId: string, token: Token): Promise<{ secret: boolean; audience?: RollAudience; named: boolean }> {
  if (!token.id) {
    const character = token.characterId ? await prisma.character.findFirst({ where: { id: token.characterId, campaignId } }) : null;
    return { secret: false, named: !character || (await sheetReadByAll(campaignId, character)) };
  }
  if (token.visible === false) return { secret: true, named: true };
  const sight = await playersSeeing(campaignId, token.id);
  return sight.every ? { secret: false, named: true } : { secret: true, audience: sightAudience(sight), named: sight.shape.length === 0 };
}

/** Who may read the name on a roll everybody is sent and that itself names only the creature's sheet (a character's save); undefined where its name is hidden from nobody. */
export const sightNamed = (sight: { full: string[]; unnamed: string[] } | null): NamedTo | undefined =>
  (sight && sight.unnamed.length > 0 ? { list: sight.full.filter((id) => !sight.unnamed.includes(id)), all: false } : undefined);

/** Whether every player of the campaign, connected or not, is sent the token on the table's map and has it drawn: a stored chat line is read later too. */
export async function everyPlayerSees(campaignId: string, tokenId: string): Promise<boolean> {
  return (await playersSeeing(campaignId, tokenId)).every;
}

/** A walk as a reader is sent it: no blocker, and a creature the reader is not sent stops it `'early'`. */
export function pushSent(walked: PushWalked, seesBlocker: boolean): PushResult {
  const { blocker, ...result } = walked;
  return blocker && !seesBlocker ? { ...result, stoppedBy: 'early' } : result;
}

/** Push or pull a token (the head of this file says the rules). `kept`: a combat event's own push, whose `source` the players' line leaves out, and with `from` who pushed too. */
export async function forceMove(io: Server, actor: EconomyActor, data: ForcedMoveRequest, kept?: { from: boolean }): Promise<ForcedMoveOutcome> {
  const gm = actor.role === 'GM';
  const map = await prisma.map.findUnique({
    where: { id: data.mapId },
    include: { campaign: { select: { status: true, currentMapId: true, gameSystem: true, rules: true } } },
  });
  if (!map || map.campaignId !== actor.campaignId || !canReadMap(actor.role, map.id, map.campaign.currentMapId)) return refuse('Map not found');
  if (isHexGrid(map)) return refuse('Forced movement is counted on square grids: move the token by hand on a hex map');
  // For reading: what is written below is read again under the lock.
  const tokens = await asHidden(actor.campaignId, map, readTokens(map.tokens));
  const token = tokens.find((t) => t.id === data.tokenId);
  // A token the player is not sent (hidden, under the painted fog, or out of their sight on a lit map) is one that is not there: no preview, no push.
  const nameable = await mayName(actor, data.tokenId);
  if (!token || !nameable) return refuse('Token not found');
  if (!(await canActOnTokenPlane(actor.role, token, actor.campaignId, actor.userId))) return refuse('You cannot interact with spirit layer tokens');
  const source = data.fromTokenId ? tokens.find((t) => t.id === data.fromTokenId) : undefined;
  if (data.fromTokenId && (!source || (!gm && source.visible === false))) return refuse('The creature it is pushed from is not on this map');
  if (!gm && !(source && canControlToken(actor.role, source, actor.userId))) return refuse('Push or pull from a creature you control');
  // The table rule playersPushFreely (utils/rules/tableRules.ts): off, a player pushes only where a spell grants it (SRD: forced movement comes from an effect).
  if (!gm && !data.eventId && !tableRulesOf(map.campaign.rules).playersPushFreely) return refuse('Players push or pull a creature only when a spell lets them. The DM can turn on free pushing in the Rules tab.');
  if (source?.id === token.id) return refuse('A creature cannot push itself');
  if (!data.preview && !canMoveTokensNow(actor.role, map.campaign.status)) return refuse(PAUSED_MOVE_REFUSAL);
  let grant: PushGrant | null = null;
  if (data.eventId) {
    const read = await readGrant(actor.campaignId, data.eventId, token.id, map.id);
    if (typeof read === 'string') return refuse(read);
    if (data.fromTokenId !== read.fromTokenId) return refuse(`${read.source} pushes away from its caster.`);
    if (read.direction !== 'either' && data.direction !== read.direction) return refuse(`${read.source} pushes ${read.direction === 'away' ? 'away, it does not pull' : 'toward, it does not push away'}.`);
    if (data.feet > read.feet) return refuse(`${read.source} pushes at most ${read.feet} ft.`);
    if (pushMade(read)) return refuse('That push is already made.');
    grant = read;
  }
  const named = { ...data, source: data.source ?? grant?.source };

  const frame = { ...frameOf(map, map.campaign.gameSystem), wallSegments: map.wallSegments };
  const walls = await bodyWalls(map.id, frame, map.campaign.gameSystem);
  const originOf = (all: readonly Token[]) => {
    const from = data.fromTokenId ? all.find((t) => t.id === data.fromTokenId) : undefined;
    return from ? tokenCentre(from, frame) : data.from ?? null;
  };
  const othersOf = (all: readonly Token[], self: Token) => all.filter((t) => t.id !== self.id && t.type !== 'object' && t.layer === self.layer && t.mountedOn !== self.id && self.mountedOn !== t.id);

  if (data.preview) {
    const origin = originOf(tokens);
    if (!origin) return refuse('The creature it is pushed from is not on this map');
    const walked = walkPush(token, origin, data.feet, data.direction, frame, walls, othersOf(tokens, token));
    if ('error' in walked) return refuse(walked.error);
    const sees = !walked.blocker || await memberSees(actor.campaignId, actor, walked.blocker);
    return { ok: true, result: pushSent(walked, sees), moved: false };
  }

  const sentBefore = await everyPlayerSees(actor.campaignId, token.id);
  // Marked before the move, so two pushes of one grant cannot both go; given back if it is refused.
  if (grant && !markPushMade(grant)) return refuse('That push is already made.');
  const fifth = (map.campaign.gameSystem ?? 'FIFTH_EDITION') === 'FIFTH_EDITION';
  let carried: ReturnType<typeof changedPositions> = [];
  const written = await withMapsLocked([map.id], async (tx) => {
    const fresh = await tx.map.findUniqueOrThrow({ where: { id: map.id }, select: { tokens: true } });
    const all = readTokens(fresh.tokens);
    const self = all.find((t) => t.id === token.id);
    const origin = originOf(all);
    if (!self) return { refused: 'Token not found' };
    if (!origin) return { refused: 'The creature it is pushed from is not on this map' };
    const walked = walkPush(self, origin, data.feet, data.direction, frame, walls, othersOf(all, self));
    if ('error' in walked) return { refused: walked.error };
    if (walked.path.length === 0) return { walked, from: self.position, row: null };  // a granted push stays open (below)
    // A mount moved against its will carries its riders, who may fall off (services/unseating.ts); a rider is moved off its mount.
    const seated = fifth && !self.mountedOn && all.some((t) => t.mountedOn === self.id);
    const next = seated ? moveCoupled(all, self.id, walked.to, frame).tokens : uncouple(all, self.id).map((t) => (t.id === self.id ? { ...t, position: walked.to } : t));
    carried = seated ? changedPositions(all, next).filter(({ token: t }) => t.id !== self.id) : [];
    const row = await tx.map.update({ where: { id: map.id }, data: { tokens: toJson(next) } });
    return { walked, from: self.position, row };
  }).catch((error: unknown) => {
    if (grant) unmarkPush(grant);
    throw error;
  });
  if ('refused' in written) {
    if (grant) unmarkPush(grant);
    return refuse(written.refused ?? 'That did not work');
  }

  const { walked, row } = written;
  // A push that moved no square does not use its grant up: it may be tried again once the way is clear.
  if (grant && !row) unmarkPush(grant);
  if (row) {
    await broadcastMapData(io, actor.campaignId, row);
    await afterTokenMoved({ campaignId: actor.campaignId, mapId: map.id, tokenId: token.id, from: written.from, to: walked.to, path: walked.path, byUserId: actor.userId, kind: 'push' });
    for (const { token: rider, from } of carried) await afterTokenMoved({ campaignId: actor.campaignId, mapId: map.id, tokenId: rider.id, from, to: rider.position, byUserId: actor.userId, kind: 'push' });
    if (carried.length > 0) await bestEffort('unseating.push', () => askToStay(io, actor.campaignId, map.id, token, carried.map((c) => c.token), 'pushed'));
  }
  // The DM's line names them as they are, whatever the fog keeps from the players.
  const asStored = readTokens(map.tokens);
  const full = pushMessage(asStored.find((t) => t.id === token.id) ?? token, source && asStored.find((t) => t.id === source.id), named, walked);
  // Sent to them where it stood and where it stands: one pushed into their sight was no creature of theirs when the spell met it.
  const toPlayers = sentBefore && await everyPlayerSees(actor.campaignId, token.id);
  if (!toPlayers) {
    await sendSystemMessage(actor.campaignId, null, { action: 'token.push', tokenId: token.id }, full);
  } else {
    const seesBlocker = !walked.blocker || await everyPlayerSees(actor.campaignId, walked.blocker);
    const from = source && !grant?.secret && !kept?.from && await everyPlayerSees(actor.campaignId, source.id) ? source : undefined;
    const plain = pushMessage(token, from, grant?.secret || kept ? { ...named, source: undefined } : named, pushSent(walked, seesBlocker));
    await sendSystemMessage(actor.campaignId, plain, { action: 'token.push', tokenId: token.id }, plain === full ? undefined : full);
  }
  const sees = !walked.blocker || await memberSees(actor.campaignId, actor, walked.blocker);
  return { ok: true, result: pushSent(walked, sees), moved: !!row };
}

/** The chat's line for a push: "Goblin is pushed 10 ft away from Ilse (Thunderwave)." and what stopped it. */
export function pushMessage(token: Token, source: Token | undefined, data: Pick<ForcedMoveRequest, 'feet' | 'direction' | 'source'>, walked: PushResult): string {
  const who = tokenPublicName(token);
  const from = source && source.visible !== false ? tokenPublicName(source) : 'a point';
  const verb = data.direction === 'away' ? 'pushed' : 'pulled';
  const how = data.direction === 'away' ? `away from ${from}` : `toward ${from}`;
  const why = data.source ? ` (${data.source})` : '';
  const by = walked.stoppedBy;
  if (walked.movedFt === 0) return by === 'early' ? `${who} is not ${verb}${why}: it is stopped at once.` : `${who} is not ${verb}${why}: ${STOPPED_WORDS[by ?? 'edge']} is in the way.`;
  const stop = walked.movedFt < data.feet && walked.stoppedBy
    ? (walked.stoppedBy === 'early' ? ', stopped early' : `, stopped by ${STOPPED_WORDS[walked.stoppedBy]}`)
    : '';
  return `${who} is ${verb} ${walked.movedFt} ft ${how}${why}${stop}.`;
}
