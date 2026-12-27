// Added for Mistwarden on 2026-12-25.
/**
 * Moving a grappled creature (SRD 5.1, Grappling): "When you move, you can drag or carry the grappled creature with you, but
 * your speed is halved, unless the creature is two or more sizes smaller than you."
 *
 * - Asked for with the grappler's own move (`token.move.end` `drag`), never done by itself: a move without it leaves the
 *   creature where it stands, and the grapple ends where that is out of reach (services/reactions.ts grapplesAfterMove).
 * - **Who:** whoever may move the grappler. Each creature named must be grappled by exactly that token. One a player is
 *   not sent is answered as an id that is not there; a grapple only the DM knows of as none, and so is one whose creature
 *   stands out of the grappler's reach before the move.
 * - **Where to:** the same place beside the grappler, else the nearest free one within its reach. The creature goes there in
 *   a straight line, square by square, as a push does (services/forcedMove.ts): a wall, the map's edge or another creature
 *   on the line stops it. Where no free place is reached it goes as far as the line to its own place is open, and the
 *   grapple ends out of reach.
 *   What does not occupy a place: a dead creature, one above or below it (services/movement.ts), and for a player's drag
 *   whatever that player is not shown. The DM is told where the creature ends in the space of one of those.
 *   shortcut: a straight line, as the feet are counted; a grappler that walks round a corner takes it in two moves.
 * - **How:** it is moved, it does not move: `push` in the token-moved hook, so it spends nothing and provokes nothing.
 * - **Cost:** the grappler's speed is halved, so each foot costs it double, difficult terrain and climbing included
 *   (services/movement.ts reserveMove), unless every creature it takes along is two or more sizes smaller. A size that
 *   nothing tells halves it.
 */

import type { GridFrame } from '../utils/tokenCentre';
import { isHexGrid, shiftCell, tokenCentre, hexDistance } from '../utils/tokenCentre';
import { straightPath } from '../utils/movementCost';
import { coupledIds, uncouple } from '../utils/mounts';
import { clampTokenPosition, roundTokenPosition } from '../utils/mapTokens';
import type { Token } from '../websocket/shared';
import { memberSent, overlaps, segmentCrosses, type Segment } from './forcedMove';
import { grappleRows, heldBy, reachFt, withinReach, type ReachMap } from './reactions';
// Cycles (each reaches turnEconomy.ts), used at call time only.
import { shownTo } from './bindingSources';
import { deadTokens } from './movement';
import { sameHeight } from '../utils/moveSpaces';
import { mapTokens, SIZE_ORDER, sizeOf, type EconomyActor } from './turnEconomy';

type Pt = { x: number; y: number };

/** What a drag needs besides the map under its lock (readDrag). */
export interface DragPlan {
  ids: readonly string[];
  /** Those that halve the grappler's speed. */
  heavy: ReadonlySet<string>;
  walls: readonly Segment[];
  map: ReachMap;
  frame: GridFrame;
  /** What the player who asks is shown, null for the DM: whatever else stands on the map is not there for the drag. */
  shown: ReadonlySet<string> | null;
  /** Bodies, in nobody's way. */
  dead: ReadonlySet<string>;
}

export const NOT_GRAPPLED = 'That creature is not grappled by the one you move';
const NOT_THERE = 'Token not found';

/** Check a drag asked for with the grappler's move, before the map is locked: `walls` the segments that stop a body (forcedMove.ts bodyWalls). */
export async function readDrag(actor: EconomyActor, mapId: string, grapplerId: string, ids: readonly string[], frame: GridFrame, walls: readonly Segment[]): Promise<{ refused: string } | DragPlan> {
  const player = actor.role !== 'GM';
  const map = await mapTokens(actor.campaignId, mapId);
  const grappler = map?.tokens.find((t) => t.id === grapplerId);
  if (!map || !grappler) return { refused: NOT_THERE };
  const named: Token[] = [];
  for (const id of ids) {
    const token = map.tokens.find((t) => t.id === id);
    if (!token || (player && !(await memberSent(actor.campaignId, actor, id)))) return { refused: NOT_THERE };
    named.push(token);
  }
  const rows = (await grappleRows(actor.campaignId)).filter((r) => !player || !r.hidden);
  if (named.some((t) => !rows.some((r) => heldBy(r, t, grappler)))) return { refused: NOT_GRAPPLED };
  const heavy = new Set<string>();
  for (const t of named) {
    const [own, theirs] = await Promise.all([sizeOf(actor.campaignId, grappler, t, map), sizeOf(actor.campaignId, t, grappler, map)]);
    if (!own || !theirs || SIZE_ORDER.indexOf(own) - SIZE_ORDER.indexOf(theirs) < 2) heavy.add(t.id);
  }
  const shown = player ? (await shownTo(actor.campaignId, [{ userId: actor.userId, role: actor.role ?? 'PLAYER' }], true)).get(actor.userId) ?? new Set<string>() : null;
  return { ids, heavy, walls, map, frame, shown, dead: await deadTokens(actor.campaignId, map.tokens) };
}

const sizeIn = (t: Pick<Token, 'size'>) => ({ width: t.size?.width ?? 1, height: t.size?.height ?? 1 });
/** At most this many places are tried for one creature, the nearest to its own first. */
const PLACES_TRIED = 60;

/** `tokens`: the map's with the dragged creatures moved; `dragged`: those that changed place, with the squares each crossed; `left`: those out of the grappler's reach now; `over`: those that end in the space of a creature the player is not shown. */
export interface Dragged { tokens: Token[]; dragged: Array<{ token: Token; path: Pt[] }>; left: Token[]; over: Array<{ token: Token; others: Token[] }>; halved: boolean }

/** Take the creatures along: `before` the map's tokens under its lock, `after` the same with the grappler moved. */
export function dragAlong({ ids, heavy, walls, map, frame, shown, dead }: DragPlan, before: readonly Token[], after: readonly Token[], grapplerId: string): Dragged | { refused: string } {
  const from = before.find((t) => t.id === grapplerId);
  const grappler = after.find((t) => t.id === grapplerId);
  const named = ids.map((id) => before.find((t) => t.id === id));
  if (!from || !grappler || named.some((t) => !t || (shown && t.visible === false))) return { refused: NOT_THERE };
  const reach = reachFt(grappler);
  if ((named as Token[]).some((t) => !withinReach(from, t, reach, map))) return { refused: NOT_GRAPPLED };
  const hex = isHexGrid(frame);
  const step = { x: grappler.position.x - from.position.x, y: grappler.position.y - from.position.y };
  const group = new Set(coupledIds(after, grapplerId));
  // The one in front goes first, so the next can take the place it leaves.
  const ahead = (t: Token) => t.position.x * step.x + t.position.y * step.y;
  const waiting = (named as Token[]).filter((t) => !group.has(t.id)).sort((a, b) => ahead(b) - ahead(a));
  const meets = (a: Token, at: Pt, b: Token) => (hex ? hexDistance(at, b.position, frame) === 0 : overlaps(at, sizeIn(a), b.position, sizeIn(b)));

  let tokens = [...after];
  const out: Dragged = { tokens, dragged: [], left: [], over: [], halved: false };
  while (waiting.length > 0) {
    const self = waiting.shift()!;
    const size = sizeIn(self);
    const standing = tokens.filter((t) => t.id !== self.id && t.type !== 'object' && t.layer === self.layer && t.mountedOn !== self.id && !dead.has(t.id) && sameHeight(self, t, map.feetPerSquare || 5));
    const known = (t: Token) => !shown || group.has(t.id) || ids.includes(t.id) || (t.visible !== false && shown.has(t.id));
    const near = standing.filter(known);
    // On the way: whoever is not part of this move. At its end: they, the grappler and the others it takes along too.
    const inTheWay = near.filter((t) => !group.has(t.id) && !ids.includes(t.id));
    const onMap = (at: Pt) => { const kept = clampTokenPosition(at, size, frame); return kept.x === at.x && kept.y === at.y; };
    const free = (at: Pt) => onMap(at) && !near.some((t) => meets(self, at, t));
    /** The squares to `end` as far as they are open. */
    const walk = (end: Pt): { path: Pt[]; open: boolean } => {
      const by = { x: end.x - self.position.x, y: end.y - self.position.y };
      const way = hex ? [end] : straightPath({ x: 0, y: 0 }, by).map((s) => ({ x: self.position.x + s.x, y: self.position.y + s.y }));
      if (by.x === 0 && by.y === 0) return { path: [], open: true };
      way[Math.max(0, way.length - 1)] = end;
      const path: Pt[] = [];
      for (const next of way) {
        const [a, b] = [path.at(-1) ?? self.position, next].map((position) => tokenCentre({ ...self, position }, frame));
        if (!onMap(next) || walls.some((w) => segmentCrosses(a, b, w)) || inTheWay.some((t) => meets(self, next, t))) return { path, open: false };
        path.push(next);
      }
      return { path, open: true };
    };
    const holds = (at: Pt) => withinReach(grappler, { ...self, position: at }, reach, map);
    const own = roundTokenPosition(shiftCell(self.position, from.position, grappler.position, frame));
    const across = Math.ceil(reach / (map.feetPerSquare || 5));
    const gsize = sizeIn(grappler);
    const places: Pt[] = [];
    for (let i = -across - size.width; i <= across + gsize.width; i++) {
      for (let j = -across - size.height; j <= across + gsize.height; j++) {
        // On squares its own place shifted by whole squares, as a freely placed token may stand between two.
        places.push(hex ? { x: grappler.position.x + i, y: grappler.position.y + j }
          : { x: own.x + Math.round(grappler.position.x - own.x) + i, y: own.y + Math.round(grappler.position.y - own.y) + j });
      }
    }
    const away = (p: Pt) => (hex ? hexDistance(p, own, frame) : Math.hypot(p.x - own.x, p.y - own.y));
    const place = [own, ...places.filter((p) => holds(p)).sort((a, b) => away(a) - away(b)).slice(0, PLACES_TRIED)]
      .find((p) => holds(p) && free(p) && walk(p).open);
    let { path } = walk(place ?? own);
    // Stopped on the way, it does not end in another's space either.
    if (!place) while (path.length > 0 && !free(path.at(-1)!)) path = path.slice(0, -1);
    const end = path.at(-1) ?? self.position;
    if (path.length > 0) {
      tokens = uncouple(tokens, self.id).map((t) => (t.id === self.id ? { ...t, position: end } : t));
      out.dragged.push({ token: tokens.find((t) => t.id === self.id)!, path });
      if (heavy.has(self.id)) out.halved = true;
    }
    if (!holds(end)) out.left.push(self);
    const others = standing.filter((t) => !known(t) && meets(self, end, t));
    if (path.length > 0 && others.length > 0) out.over.push({ token: self, others });
  }
  return { ...out, tokens };
}
