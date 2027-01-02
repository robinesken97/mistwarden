// Added for Mistwarden on 2027-01-02.
/**
 * What each member is sent of a chase (`chase.state`, whole each time, `chase` null for none), the one way out of it.
 *
 * - The GMs: all of it, with what waits, what is coming, their notes, and the step that would be taken back.
 * - A player: who takes part as far as they know of them (knows), and the distance between two they see both (sees). Of their own
 *   creatures the speed, what is left of the turn, the sprints and the exhaustion too. Of a turn nobody they know has, only that it is no one's.
 *   A player who knows of nobody in it is told of no chase.
 * - A spectator as a player with no creature.
 *
 * Who is known: the DM's word (`shown`) where there is one. Without it a player's character, and a token each player it is sent to
 * (services/effects.ts seenBy), from then on, until the DM hides the token or it is gone. Anybody else without a token stays the DM's. A name
 * the token hides stays hidden when it is gone.
 *
 * Whether the chase is over is not said: who else is in it would tell. Nobody but a GM is sent a state that says what they have already: a message more would tell that something they do not know of has changed.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { feetLeft, isIn, isOver, participantOf, sprintsOwed, type Chase, type ChaseDistance, type ChaseParticipant, type ChaseSide, type ChaseState, type ChaseStep, type ChaseTurn } from '../utils/chase';
import { readTokens } from '../utils/prisma-json';
import { playsSheet, playsToken } from '../utils/standIns';
import { UNKNOWN_CREATURE } from '../utils/tokenDisplayName';
import type { AuthenticatedFields } from '../websocket/auth';
import type { Token } from '../websocket/shared';
import { bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import { seenOn, stepsLeftOf, writeChase, type HeldChase } from './chaseState';
import { nameKept, seenBy, type Seen } from './effects';
import { characterSheets } from './sides';

/** The stored tokens and sheets of those who take part, by participant id. */
export interface CastMember { /** Whether its token, or for a sheet without one any token bound to it, hides its name; null where there is none. */ masked: boolean | null; token: Token | null; mapId: string | null; sheet: { id: string; userId: string; npc: boolean | null; name: string; gameSystem: string | null; data: unknown } | null }
export interface Cast { of: Map<string, CastMember>; currentMapId: string | null; /** The sheets that are players' characters. */ characters: ReadonlySet<string> }

const NOBODY: CastMember = { masked: null, token: null, mapId: null, sheet: null };
export const castOf = (cast: Cast, p: Pick<ChaseParticipant, 'id'>): CastMember => cast.of.get(p.id) ?? NOBODY;

export async function readCast(campaignId: string, participants: ReadonlyArray<Pick<ChaseParticipant, 'id' | 'tokenId' | 'characterId'>>): Promise<Cast> {
  const ids = participants.flatMap((p) => p.characterId ?? []);
  const [campaign, maps, sheets] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
    participants.length > 0 ? prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } }) : [],
    ids.length > 0 ? prisma.character.findMany({ where: { campaignId, id: { in: ids } }, select: { id: true, userId: true, npc: true, name: true, gameSystem: true, data: true } }) : [],
  ]);
  const placed = new Map(maps.flatMap((m) => readTokens(m.tokens).map((token) => [token.id, { token, mapId: m.id }] as const)));
  return {
    of: new Map(participants.map((p) => {
      const at = p.tokenId ? placed.get(p.tokenId) : undefined;
      const bound = at ? [at.token] : [...placed.values()].flatMap(({ token }) => (p.characterId && token.characterId === p.characterId ? [token] : []));
      return [p.id, { masked: bound.length > 0 ? bound.some((t) => t.nameHidden === true) : null, token: at?.token ?? null, mapId: at?.mapId ?? null, sheet: sheets.find((s) => s.id === p.characterId) ?? null }];
    })),
    currentMapId: campaign?.currentMapId ?? null, characters: await characterSheets(campaignId, sheets),
  };
}

/** Whether this member plays it: the sheet's owner or stand-in, or who controls its token and is sent it. */
export function plays(userId: string, { token, sheet }: CastMember, seen: Seen | undefined): boolean {
  if (sheet && playsSheet(userId, sheet)) return true;
  return !!token && playsToken(userId, token) && seen?.tokenIds.has(token.id) === true;
}

/** What a GM is sent. */
export interface ChaseForGm extends Chase { /** What the GM's events name, so that a second press does nothing. */ stepsLeft: number; over: boolean; /** Where the sprints' checks stand: how many the turn now owes. */ owed: number; /** The step `chase.undo` takes back, and how many there are. */ undo: { what: string; stepsLeft: number } | null }
/** A participant as a player is sent it; from `speed` on of their own alone. */
export interface ChaseParticipantSent {
  id: string; side: ChaseSide; name: string; state: ChaseState; tokenId?: string; complication?: string; mine?: true;
  speed?: ChaseParticipant['speed']; speeds?: ChaseParticipant['speeds']; turn?: ChaseTurn; feetLeft?: number | null; freeSprints?: number; sprints?: number; exhaustion?: number; initiative?: number | null; owed?: number; searched?: true;
}
export interface ChaseForPlayer {
  id: string; round: number; linked?: true; currentId: string | null;
  /** On their own creature's turn: what `chase.move` and `chase.endTurn` name. */
  turnId?: string;
  participants: ChaseParticipantSent[];
  distances: ChaseDistance[];
  /** They moved on this turn of theirs: `chase.undo` takes it back, where nothing has happened since. */
  undo?: true;
}
export type ChaseStateSent = { chase: ChaseForGm | ChaseForPlayer | null };

const forGm = (held: HeldChase): ChaseForGm => {
  const { now, back } = held;
  const acting = participantOf(now, now.currentId);
  return { ...now, stepsLeft: stepsLeftOf(held), over: isOver(now), owed: acting ? sprintsOwed(acting) : 0, undo: back.length > 0 ? { what: back[back.length - 1].what, stepsLeft: stepsLeftOf(held) } : null };
};

/** Whether what the DM set or the map shows lets this player know of it. Who was sent it is added to `knownTo` by the caller. */
function knows(p: ChaseParticipant, { token, sheet }: CastMember, cast: Cast, userId: string, seen: Seen | undefined): boolean {
  if (p.shown !== undefined) return p.shown;
  if (token) return token.visible !== false && ((seen?.tokenIds.has(token.id) ?? false) || p.knownTo?.includes(userId) === true);
  return !!sheet && cast.characters.has(sheet.id);
}

function forPlayer(now: Chase, cast: Cast, { userId, role }: { userId: string; role: string | undefined }, seen: Seen | undefined): ChaseForPlayer | null {
  const mine = (p: ChaseParticipant) => role === 'PLAYER' && plays(userId, castOf(cast, p), seen);
  const own = new Set(now.participants.filter(mine).map((p) => p.id));
  const known = now.participants.filter((p) => own.has(p.id) || knows(p, castOf(cast, p), cast, userId, seen));
  if (known.length === 0) return null;
  const sides = new Set(now.participants.filter((p) => own.has(p.id)).map((p) => p.side));
  /** In their sight: a token as it is sent, and so on no other scene than the one shown; one without a token unless the DM says that it is out of the hunters' sight and they hunt it. */
  const sees = (p: ChaseParticipant): boolean => {
    if (own.has(p.id)) return true;
    const { token } = castOf(cast, p);
    if (p.side === 'flees' && p.sight === 'unseen' && !sides.has('flees')) return false;
    return !token || seen?.tokenIds.has(token.id) === true;
  };
  const inSight = new Set(known.filter(sees).map((p) => p.id));
  const currentId = known.some((p) => p.id === now.currentId) ? now.currentId : null;
  const acting = participantOf(now, currentId);
  return {
    id: now.id, round: now.round, ...(now.linked && { linked: true }), currentId,
    ...(currentId && own.has(currentId) && { turnId: now.turnId }),
    participants: known.map((p): ChaseParticipantSent => {
      const { token } = castOf(cast, p);
      const onMap = !!token && seen?.tokenIds.has(token.id) === true;
      return {
        id: p.id, side: p.side, state: p.state,
        name: p.masked && !own.has(p.id) && (!onMap || nameKept(seen, token.id)) ? UNKNOWN_CREATURE : token?.name || p.name,
        ...(onMap && { tokenId: token.id }), ...(p.complication && inSight.has(p.id) && { complication: p.complication }),
        ...(own.has(p.id) && {
          mine: true as const, speed: p.speed, speeds: p.speeds, turn: p.turn, feetLeft: feetLeft(p), freeSprints: p.freeSprints, sprints: p.sprints, exhaustion: p.exhaustion, initiative: p.initiative,
          owed: sprintsOwed(p), ...(p.searched !== undefined && { searched: true as const }),
        }),
      };
    }),
    distances: now.distances.filter((d) => inSight.has(d.flees) && inSight.has(d.follows)),
    ...(acting && own.has(acting.id) && acting.turn.moved + acting.turn.sprints > 0 && { undo: true as const }),
  };
}

/** As text with each object's keys in one order: the database gives them back in an order of its own, and a state that says the same must not go out again. */
const asText = (state: ChaseStateSent): string => JSON.stringify(state, (_key, value: unknown) =>
  (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value));

/** What each socket was last sent, by its id. */
const lastSent = new Map<string, string>();
export const forgetChaseSent = (socketId: string): void => { lastSent.delete(socketId); };

/** Send it to the table, or to `only` one member who asked, who is always answered, or (`looked`) to those who have it already or were told of none, as what they see changes. Within inChase, as who was sent a token is kept in the chase. Never throws. */
export async function sendChase(io: Server, campaignId: string, held: HeldChase | null, only?: { id: string } | null, looked = false): Promise<void> {
  await bestEffort('chase.state', async () => {
    const sockets = stillInCampaign(await campaignSockets(io, campaignId), campaignId).filter((s) => !only || s.id === only.id);
    const readers = sockets.map((socket) => { const { role, userId } = socket as unknown as AuthenticatedFields; return { socket, role, userId }; });
    const others = [...new Map(readers.flatMap((r) => (r.userId && r.role && r.role !== 'GM' ? [[r.userId, r.role] as const] : [])))].map(([userId, role]) => ({ userId, role }));
    const [cast, seen] = held ? await Promise.all([
      readCast(campaignId, held.now.participants), seenBy(campaignId, others),
    ]) : [null, new Map<string, Seen>()];
    if (held && cast) seenOn(campaignId, [cast.currentMapId, ...[...cast.of.values()].map((m) => m.mapId)].filter((id) => id !== null));
    if (held && cast && keepKnown(held.now, cast, others.map((o) => o.userId), seen)) await writeChase(campaignId, held);
    for (const { socket, role, userId } of readers) {
      const state: ChaseStateSent = { chase: !held || !cast ? null : role === 'GM' ? forGm(held) : userId ? forPlayer(held.now, cast, { userId, role }, seen.get(userId)) : null };
      const copy = asText(state);
      const had = lastSent.get(socket.id);
      // A page that has not asked yet will.
      if (looked && had === undefined) continue;
      lastSent.set(socket.id, copy);
      // One that was sent nothing has no chase on its page.
      if (!only && copy === (had ?? '{"chase":null}')) continue;
      socket.emit('chase.state', state);
    }
  });
}

/** Who was sent a token now knows of its creature from here on, and whether its name is hidden is kept beside it. True where something is new. */
function keepKnown(chase: Chase, cast: Cast, userIds: readonly string[], seen: ReadonlyMap<string, Seen>): boolean {
  let changed = false;
  for (const p of chase.participants) {
    const { token, masked } = castOf(cast, p);
    // Without any token that says it, as it was said last.
    if (masked !== null && masked !== (p.masked === true)) {
      if (masked) p.masked = true; else delete p.masked;
      changed = true;
    }
    const fresh = token ? userIds.filter((id) => seen.get(id)?.tokenIds.has(token.id) && !p.knownTo?.includes(id)) : [];
    if (fresh.length === 0) continue;
    p.knownTo = [...(p.knownTo ?? []), ...fresh];
    changed = true;
  }
  return changed;
}

/** The steps of a chase that are still of use: those of who is in it. */
export const openSteps = (chase: Chase): ChaseStep[] => chase.steps.filter((s) => isIn(participantOf(chase, s.for)));
