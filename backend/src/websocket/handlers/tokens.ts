// ============================================
// Token movement handlers
// token.move.start / token.move (throttled) / token.move.end
// ============================================

import { Server } from 'socket.io';
import { throttle } from '../../utils/throttle';
import { AuthenticatedSocket } from '../auth';
import { prisma } from '../../config/database';
import { moveJudge, storedWalls, wallsStopPlayersOn } from '../../services/doorLocks';
import {
  canActOnTokenPlane, getSpiritVisibilityBatch, filterTokensByRole, filterTokensByLighting, playerSightOnLitMap,
  TIME_OF_DAY_SELECT, tokenForRecipient, viewerIdFor, NO_COVER, type FogCover, type SheetIdSent, type SightFrame,
} from '../../utils/spirit-layer';
import { effectiveGlobalIllumination, type TimeOfDay } from '../../utils/lightsDecide';
import type { Map as MapRow } from '@prisma/client';
import type { WallSegment } from '../../types/walls';
import logger from '../../utils/logger';
import { lockedDoorRefusal } from './walls';
import { Token, tokenMoveLimiter, limiterKey, withinCeiling, resendSightAfterChange, broadcastMapData, sendWholeMap } from '../shared';
import { readTokens, toJson } from '../../utils/prisma-json';
import { writeThenSend, isOnSnapStep, mayPlaceFreely, roundTokenPosition, clampTokenPosition, type SendTurn } from '../../utils/mapTokens';
import { moveCoupled } from '../../utils/mounts';
import { fogCoverOf, FOG_SELECT } from '../../services/fogCover';
import { fogVersionOf } from '../../services/fogChange';
import { afterTokenMoved, changedPositions } from '../../services/tokenMoved';
import { moveSight, releaseMove, reserveMove, tellMove, type MoveNotice, type WalkedWay, type ReservedMove } from '../../services/movement';
import { closerToFear, fearOnMove, tellFear } from '../../services/bindingSources';
import { dragAlong, readDrag } from '../../services/drag';
import { tellGms } from '../../services/falls';
import { bodyWalls } from '../../services/forcedMove';
import { tokenDisplayName } from '../../utils/tokenDisplayName';
import { DragSchema } from '../../validators/movement';
import { resendInitiativeState } from '../../services/initiative';
import { ChangedOnly } from '../changedOnly';
import { getState as getCombatState } from '../initiativeState';
import { sightMapReader, withMagicalDarkness } from '../../services/areaZones';
import { tokenSheetIdsSentTo } from '../../services/sheetHp';
import { cellOnMap, isHexGrid, shiftCell, tokenCentre } from '../../utils/tokenCentre';
import { GRID_FRAME_SELECT } from '../../validators/maps';
import { canControlToken, canMoveTokensNow, canReadMap, PAUSED_MOVE_REFUSAL } from '../../services/permissions';
import { bestEffort, campaignSockets, stillInCampaign } from '../utils';
import { inBackground } from '../../utils/backgroundWork';
import { createTurnQueue } from '../../utils/turnQueue';
import { playsToken } from '../../utils/standIns';

/** How one member is sent a dragged token. */
interface FrameRecipient {
  /** Whether they may see the token where it is put: not under the painted fog, and on a lit map in their sight. */
  sees: (token: Token) => boolean;
  /** The token as they are sent it, with only the fields they may have. */
  shown: (token: Token) => Token;
}

/** Who a drag's frames may reach, and which of them have the token now. */
interface DragAudience {
  recipients: Map<string, FrameRecipient>;
  holding: Set<string>;
  /** Who is sent the token itself again with the next frame that shows it: the fog changed, which may have taken it from their page. */
  again: Set<string>;
  /** The state of the map's fog it was decided by (services/fogChange.ts fogVersionOf). */
  fog: number;
}

/** Why a socket may not move a token, in the words the client already shows. */
const moveRefusal = (role: string | undefined): string =>
  role === 'SPECTATOR' ? 'Spectators cannot move tokens' : 'You do not have permission to move this token';

/** The map a drop was written to, as read under its lock. */
type DroppedOn = Pick<MapRow, 'lightingEnabled' | 'wallSegments' | 'lights' | 'globalIllumination' | 'width' | 'height' | 'gridSize' | 'gridType' | 'gridOffsetX' | 'gridOffsetY' | 'feetPerSquare' | 'fogEnabled' | 'fogData'>
  & { tokens: Token[]; campaign: { currentMapId: string | null } & TimeOfDay };

/** One token of a drop and the square it is put on. */
interface Drop { tokenId: string; x: number; y: number }

/** The most tokens dropped along with one (token.move.end `with`). */
export const DROPPED_WITH_MAX = 200;

/** The other tokens of a drop, each once, or null where the list is not one the client sends. */
function droppedWith(raw: unknown, lead: string): Drop[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > DROPPED_WITH_MAX) return null;
  const drops = new Map<string, Drop>();
  for (const d of raw as Array<Partial<Drop> | null>) {
    if (!d || typeof d.tokenId !== 'string' || !d.tokenId || !Number.isFinite(d.x) || !Number.isFinite(d.y)) return null;
    if (d.tokenId !== lead) drops.set(d.tokenId, { tokenId: d.tokenId, x: d.x!, y: d.y! });
  }
  return [...drops.values()];
}

/**
 * How long a drag's decision of who may see the token is reused, at most,
 * lit map or not. On a lit map the decision includes each player's line of
 * sight, which on a map of a thousand walls takes tens of milliseconds per
 * player token and per light, and every frame is tested against it, so it
 * is worked out again no more often than this.
 */
export const DRAG_DECISION_MS = 1000;

export function registerTokenHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * Who is sent a token's drag frames: the GM's sockets, and the players the
   * map fetch would send the token to where each frame puts it. On a lit map
   * that means their tokens can see that position, so a token carried out of
   * a player's sight stops reaching them, and they are told it has gone, at
   * the frame that takes it out; one carried into their sight is sent to
   * them there. Frames arrive up to sixty times a second, so the expensive
   * part (who may have the token at all, and each player's line of sight) is
   * decided once, on the start event or the first frame, and each frame only
   * tests its position against it. The decision is reused until
   * token.move.end clears it, or until the token is hidden, shown or moved to
   * the other plane mid-drag or the map's fog changes, which changes who may
   * see it and so decides again. Who may see it also turns on each player's plane, their role, the
   * map on screen, and on a lit map the walls, lights and their own tokens,
   * which can change mid-drag without touching the token, so the decision is
   * made again at least every DRAG_DECISION_MS as well.
   */
  const drags = new Map<string, { seenAs: string; fog: number; at: number; mapId: string; deciding: Promise<DragAudience> }>();
  const seenAs = (token: Pick<Token, 'visible' | 'layer'>) => `${token.visible !== false}|${token.layer}`;
  /**
   * This connection's token.move.start and token.move.end take turns, by
   * token, in the order they arrive. An arrow key sends the two back to back,
   * and each awaits its own reads, so a drop handled beside its pick-up would
   * be judged before the drag is recorded: refused then, it would be put back
   * only on the mover's screen, and the pick-up would record a drag that
   * nothing ends. Another token's events do not wait.
   */
  const moveTurns = createTurnQueue();
  /**
   * The way the token in hand has been carried, one point a frame, for the
   * drop's locked-door check. Every frame, so before the throttle; written
   * and taken as the events arrive, before any await, so a drop reads the
   * frames sent ahead of it and no later drag's.
   */
  let trail: { tokenId: string; mapId: string; points: Array<{ x: number; y: number }> } | null = null;
  function dragAudienceFor(mapId: string, token: Token): Promise<DragAudience> {
    const cached = drags.get(token.id);
    const now = Date.now();
    const sameSight = cached !== undefined && cached.seenAs === seenAs(token);
    const fog = fogVersionOf(mapId);
    const sameFog = cached?.fog === fog;
    if (sameSight && sameFog && now - cached.at < DRAG_DECISION_MS) return cached.deciding;
    // The promise is cached, not its result, so frames that arrive while the
    // first one is still being decided wait for it instead of deciding again.
    // Decided again for the same drag, who has the token is what the frames
    // so far have left them with; a change of visibility or plane has its own
    // fan-out, so who has it then starts again from where it stands.
    const previous = sameSight ? cached.deciding : null;
    const deciding = decideDragAudience(mapId, token.id).then(async (audience) => {
      const before = previous ? await previous.catch(() => null) : null;
      if (!before) return audience;
      // The fog's own send gave or took it by where it stands (services/fogChange.ts): whoever may have it now is told either way.
      if (!sameFog) audience.again = new Set(audience.recipients.keys());
      audience.holding = sameFog ? before.holding : new Set([...before.holding, ...audience.holding]);
      return audience;
    });
    drags.set(token.id, { seenAs: seenAs(token), fog, at: now, mapId, deciding });
    return deciding;
  }
  async function decideDragAudience(mapId: string, tokenId: string): Promise<DragAudience> {
    const audience: DragAudience = { recipients: new Map(), holding: new Set(), again: new Set(), fog: fogVersionOf(mapId) };
    const campaignId = socket.campaignId;
    if (!campaignId) return audience;
    const map = await prisma.map.findUnique({
      where: { id: mapId },
      include: { campaign: { select: { currentMapId: true, ...TIME_OF_DAY_SELECT } } },
    });
    // The frame's own check of the map was against the campaign the socket
    // was in then; one that waited while the socket joined another is sent
    // to nobody there.
    if (!map || map.campaignId !== campaignId) return audience;
    const sightMap = await withMagicalDarkness(map);
    const tokens = (Array.isArray(map.tokens) ? map.tokens : []) as unknown as Token[];
    const token = tokens.find((t) => t.id === tokenId);
    if (!token) return audience;
    const members = await campaignSockets(io, campaignId);
    const playerIds = members
      .map((s) => s as unknown as AuthenticatedSocket)
      .filter((a) => a.role !== 'GM' && a.userId)
      .map((a) => a.userId as string);
    const spiritVisibility = await getSpiritVisibilityBatch(campaignId, playerIds);
    const sheetIdsOf = await tokenSheetIdsSentTo(campaignId, members.map((s) => s as unknown as AuthenticatedSocket), tokens);
    const cover = await fogCoverOf(campaignId, map);
    for (const s of stillInCampaign(members, campaignId)) {
      if (s.id === socket.id) continue;
      const recipient = frameRecipient(cover, s as unknown as AuthenticatedSocket, sightMap, tokens, tokenId, spiritVisibility, sheetIdsOf(s as unknown as AuthenticatedSocket));
      if (!recipient) continue;
      audience.recipients.set(s.id, recipient);
      if (recipient.sees(token)) audience.holding.add(s.id);
    }
    return audience;
  }

  /**
   * How one member is sent a token while it is dragged, or null when they
   * may not have it wherever it goes: every GM, and a player for whom the
   * role filter keeps it (visible, on their plane), with what the painted fog
   * covers for them and the line of sight their tokens have on a lit map. A map the GM is preparing is theirs
   * until they switch to it. A token's sheet is named to them as the map
   * names it (`sheetIdSent`, services/sheetHp.ts sheetIdsSentTo).
   */
  function frameRecipient(
    cover: FogCover,
    member: AuthenticatedSocket,
    map: MapRow & Pick<SightFrame, 'sides'> & { campaign: { currentMapId: string | null } & TimeOfDay },
    tokens: Token[],
    tokenId: string,
    spiritVisibility: Map<string, boolean>,
    sheetIdSent: SheetIdSent
  ): FrameRecipient | null {
    if (!canReadMap(member.role, map.id, map.campaign.currentMapId)) return null;
    if (member.role === 'GM') return { sees: () => true, shown: (t) => t };
    if (!member.userId) return null;
    const forRole = (under: FogCover) => filterTokensByRole(under, tokens, member.role ?? 'PLAYER', spiritVisibility.get(member.userId!) ?? false, member.userId, undefined, map.sides);
    if (!forRole(NO_COVER).some((t) => t.id === tokenId)) return null;
    const viewer = viewerIdFor(member.role, member.userId);
    const shown = (t: Token) => tokenForRecipient(t, viewer, false, sheetIdSent, map.sides);
    const open = (t: Token) => !cover.covers(t, viewer, member.userId);
    if (!map.lightingEnabled) return { sees: open, shown };
    // Worked out when first asked for, and not for their own token, which is always in their sight: a refused drop is mostly the mover's.
    let sight: ReturnType<typeof playerSightOnLitMap> | undefined;
    const sightNow = () => (sight ??= playerSightOnLitMap(
      forRole(cover), viewer, map.wallSegments as unknown as WallSegment[],
      map, map.lights, effectiveGlobalIllumination(map.globalIllumination, map.campaign)
    ));
    return { sees: (t) => open(t) && (playsToken(viewer, t) || sightNow().seesToken(t)), shown };
  }

  /**
   * Who a recipient is told moved the token. An obscured token's controller
   * is part of what obscuring hides (the roster maps the id to a name), so
   * while a token is obscured only the GM and the mover's own screens learn
   * who moved it; anyone else is told null.
   */
  function moverShownTo(token: Token, recipient: AuthenticatedSocket): string | null {
    const mover = socket.userId ?? null;
    if (token.obscured !== true) return mover;
    return recipient.role === 'GM' || recipient.userId === socket.userId ? mover : null;
  }

  /**
   * A move event on a map without lighting or fog, to everyone the map
   * fetch would send this token to: every GM, and a player for whom the role filter keeps it (visible, on their
   * plane). One path for every token, so a hidden token and a spirit-plane
   * token get the same treatment moving that they get when the map is
   * opened; the four branches this replaced (spirit, hidden, lit, unlit)
   * each applied a different subset of those rules. A map the GM is
   * preparing reaches only GMs, as its fetch does. Each recipient is told
   * of the mover what they may know.
   */
  async function emitMoveToVisibleSockets(
    event: string,
    token: Token,
    mapId: string,
    currentMapId: string | null,
    payload: Record<string, unknown>,
    includeSender: boolean,
    turn?: SendTurn
  ): Promise<void> {
    const campaignId = socket.campaignId!;
    const members = await campaignSockets(io, campaignId);
    const playerIds = members
      .map((s) => s as unknown as AuthenticatedSocket)
      .filter((a) => a.role !== 'GM' && a.userId)
      .map((a) => a.userId as string);
    const spiritVisibility = await getSpiritVisibilityBatch(campaignId, playerIds);
    // Its turn is gone: where the token stood then may be older than what the pages have (tellDrop sends the map instead).
    if (turn?.lost) return;
    for (const s of stillInCampaign(members, campaignId)) {
      if (!includeSender && s.id === socket.id) continue;
      const recipient = s as unknown as AuthenticatedSocket;
      if (!canReadMap(recipient.role, mapId, currentMapId)) continue;
      if (recipient.role !== 'GM') {
        if (!recipient.userId) continue;
        const sent = filterTokensByRole(NO_COVER, [token], recipient.role ?? 'PLAYER', spiritVisibility.get(recipient.userId) ?? false, recipient.userId);
        if (sent.length === 0) continue;
      }
      s.emit(event, { ...payload, movedBy: moverShownTo(token, recipient) });
    }
  }

  /**
   * The start of a drag, to the members decided for it who have the token
   * where it stands.
   */
  async function emitDragStart(token: Token, mapId: string): Promise<void> {
    const audience = await dragAudienceFor(mapId, token);
    // Decided once for the whole drag, so each event goes only to those of
    // them still in this campaign: a socket that authenticated into another
    // since is not sent its old table's token positions. Reading the room
    // is in memory, with no database work per frame.
    for (const s of await campaignSockets(io, socket.campaignId!)) {
      if (audience.holding.has(s.id)) {
        s.emit('token.move.start', { tokenId: token.id, mapId, movedBy: moverShownTo(token, s as unknown as AuthenticatedSocket) });
      }
    }
  }

  /**
   * One drag frame. Each member decided for the drag is tested at the
   * frame's position: one who sees it there is sent the frame, and first the
   * token itself if they do not have it; one who had it and no longer sees
   * it is told it has gone, and sent nothing more until it comes back.
   * `currentMapId` is the campaign's as this frame read it: the audience is
   * kept for up to DRAG_DECISION_MS, and a map the table has left since is
   * the GM's again from the next frame on.
   */
  async function emitDragFrame(token: Token, mapId: string, currentMapId: string | null, x: number, y: number): Promise<void> {
    const audience = await dragAudienceFor(mapId, token);
    const there: Token = { ...token, position: { x, y } };
    for (const s of await campaignSockets(io, socket.campaignId!)) {
      const recipient = audience.recipients.get(s.id);
      if (!recipient) continue;
      // Their page is on the new map, and holds nothing of this one to put back.
      if (!canReadMap((s as unknown as AuthenticatedSocket).role, mapId, currentMapId)) {
        audience.holding.delete(s.id);
        continue;
      }
      if (recipient.sees(there)) {
        const again = audience.again.delete(s.id);
        if (again || !audience.holding.has(s.id)) {
          s.emit('token:appeared', { token: recipient.shown(there), mapId });
          audience.holding.add(s.id);
        }
        s.emit('token.moved', { tokenId: token.id, mapId, x, y, dragging: true, movedBy: moverShownTo(token, s as unknown as AuthenticatedSocket) });
      } else if (audience.holding.delete(s.id)) {
        s.emit('token:disappeared', { tokenId: token.id, mapId });
      }
    }
  }

  /**
   * The carrier is gone from `campaignId`: every token it was carrying there
   * goes back where it stands on the screens its frames reached. Putting it
   * down or letting it go is the carrier's to send, so a tab that closed, a
   * connection that dropped mid-hold, a carrier taken out of the campaign
   * (whose connection stays open, refused everything there) and one whose
   * connection joined another campaign each left the token drawn at the
   * last frame on everyone else's screen.
   *
   * A drag let go without a drop stays recorded until now, and the GM may
   * since have hidden the token and moved it somewhere secret, so who is
   * told is decided again from the map as it is, as for a refused drop: a
   * screen the map would not give the token to now is told it has gone.
   */
  function releaseHeldTokens(campaignId: string): void {
    const held = [...drags.entries()];
    drags.clear();
    for (const [tokenId, drag] of held) {
      inBackground('a token let go when its carrier left', () => bestEffort('token drag release', async () => {
        const audience = await drag.deciding;
        const map = await prisma.map.findUnique({
          where: { id: drag.mapId },
          include: { campaign: { select: { currentMapId: true } } },
        });
        if (!map || map.campaignId !== campaignId) return;
        const sightMap = await withMagicalDarkness(map);
        const tokens = readTokens(map.tokens);
        const token = tokens.find((t) => t.id === tokenId);
        if (!token) return;
        // Everyone decided for the drag, not only those still holding it: a
        // frame may have carried it out of someone's sight, and they are
        // given it back if it stands in their view.
        const told = stillInCampaign(await campaignSockets(io, campaignId), campaignId).filter((s) => audience.recipients.has(s.id));
        const playerIds = told
          .map((s) => s as unknown as AuthenticatedSocket)
          .filter((a) => a.role !== 'GM' && a.userId)
          .map((a) => a.userId as string);
        const spiritVisibility = await getSpiritVisibilityBatch(campaignId, playerIds);
        const sheetIdsOf = await tokenSheetIdsSentTo(campaignId, told.map((s) => s as unknown as AuthenticatedSocket), [token]);
        const cover = await fogCoverOf(campaignId, map);
        const back = { tokenId, mapId: drag.mapId, x: token.position.x, y: token.position.y, movedBy: null };
        for (const s of told) {
          // A map the table has left since is the GM's again: nothing of it,
          // the token going included, goes to anyone else.
          if (!canReadMap((s as unknown as AuthenticatedSocket).role, map.id, map.campaign.currentMapId)) continue;
          const recipient = frameRecipient(cover, s as unknown as AuthenticatedSocket, sightMap, tokens, tokenId, spiritVisibility, sheetIdsOf(s as unknown as AuthenticatedSocket));
          const holds = audience.holding.has(s.id);
          if (recipient?.sees(token)) {
            if (!holds || audience.fog !== fogVersionOf(drag.mapId)) s.emit('token:appeared', { token: recipient.shown(token), mapId: drag.mapId });
            s.emit('token.moved', back);
          } else if (holds) {
            s.emit('token:disappeared', { tokenId, mapId: drag.mapId });
          }
        }
      }));
    }
  }
  // For the helpers that take the socket out of its campaign
  // (clearCampaignFromLiveSockets, and `authenticate` into another one).
  socket.releaseHeldTokens = releaseHeldTokens;

  socket.on('disconnect', () => {
    if (socket.campaignId) releaseHeldTokens(socket.campaignId);
    else drags.clear();
  });

  /**
   * TOKEN.MOVE.START - User begins dragging a token
   * Validates permission and broadcasts to campaign
   */
  socket.on('token.move.start', async (data: { tokenId: unknown; mapId: unknown }) => {
    trail = typeof data?.tokenId === 'string' && typeof data.mapId === 'string' ? { tokenId: data.tokenId, mapId: data.mapId, points: [] } : null;
    let done: (() => void) | undefined;
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }

      // Flood ceiling, before any work: a start reads the whole map before
      // any of its refusals, and on a lit map decides line of sight for the
      // drag. A drag sends one, so it has a budget of its own, apart from
      // the frames.
      if (!withinCeiling(socket, 'token.move.start')) return;

      const { tokenId, mapId } = data;

      if (typeof tokenId !== 'string' || !tokenId || typeof mapId !== 'string' || !mapId) {
        socket.emit('error', { message: 'tokenId and mapId required' });
        return;
      }

      // After this token's last drop has been judged, which reads the drag.
      done = await moveTurns.turnFor(tokenId);

      // A new drag: whoever this token's frames went to last time is decided
      // afresh, in case the last drag never reached token.move.end. Cleared
      // before the first read, so frames sent right behind this event share
      // the one decision instead of making one this then throws away.
      drags.delete(tokenId);

      // Fetch the map, with the campaign's status for the pause rule below
      // and its current map: a map the GM is preparing is not a player's to
      // touch until it is shown (canReadMap, the rule its fetch applies)
      const map = await prisma.map.findUnique({
        where: { id: mapId },
        include: { campaign: { select: { status: true, currentMapId: true } } },
      });

      if (!map || map.campaignId !== socket.campaignId || !canReadMap(socket.role, mapId, map.campaign.currentMapId)) {
        socket.emit('error', { message: 'Map not found' });
        return;
      }

      // Get tokens array
      const tokensArray = (Array.isArray(map.tokens) ? map.tokens : []) as unknown as Token[];
      const token = tokensArray.find((t) => t.id === tokenId);

      if (!token) {
        socket.emit('error', { message: 'Token not found' });
        return;
      }

      // The same rule the REST update route applies, so the channels cannot
      // drift: the GM, or a player (never a spectator) who controls it.
      if (!canControlToken(socket.role, token, socket.userId)) {
        socket.emit('error', { message: moveRefusal(socket.role) });
        return;
      }

      // The same plane rule the REST update route applies.
      if (!(await canActOnTokenPlane(socket.role, token, socket.campaignId, socket.userId!))) {
        socket.emit('error', { message: 'You cannot interact with spirit layer tokens' });
        return;
      }

      // And the same session rule: a player's drag waits for the session.
      if (!canMoveTokensNow(socket.role, map.campaign.status)) {
        socket.emit('error', { message: PAUSED_MOVE_REFUSAL });
        return;
      }

      await emitDragStart(token, mapId);

      logger.debug('token.move.start', { tokenId, userId: socket.userId, mapId });
    } catch (error) {
      logger.error('token.move.start failed', { err: error });
      socket.emit('error', { message: 'Failed to start token movement.' });
    } finally {
      done?.();
    }
  });

  /**
   * TOKEN.MOVE - Position updates during drag (throttled to 60/s)
   * Validates coordinates and broadcasts to campaign
   */
  const handleTokenMove = throttle(async (socket: AuthenticatedSocket, data: { tokenId: string; mapId: string; x: number; y: number }) => {
    try {
      if (!socket.campaignId) {
        return; // Silently ignore if not authenticated
      }

      // Flood ceiling: drop excess frames silently — the 16ms throttle
      // already paces legitimate drags well under this limit. Frames have
      // this budget to themselves; the start and the drop have their own.
      if (!tokenMoveLimiter.check(limiterKey(socket), 150, 1000)) {
        return;
      }

      const { tokenId, mapId, x, y } = data;

      // Finite numbers only: NaN or Infinity would be broadcast as they came.
      if (!tokenId || !mapId || !Number.isFinite(x) || !Number.isFinite(y)) {
        return; // Silently ignore invalid data during rapid updates
      }

      // Single fetch covers bounds validation AND the spirit-layer check below
      // (this handler fires up to ~60×/s during a drag, so one query per frame
      // instead of two is the meaningful per-frame win).
      const map = await prisma.map.findUnique({
        where: { id: mapId },
        select: { ...GRID_FRAME_SELECT, snapTokens: true, campaignId: true, tokens: true, campaign: { select: { status: true, currentMapId: true } } },
      });

      if (!map || map.campaignId !== socket.campaignId || !canReadMap(socket.role, mapId, map.campaign.currentMapId)) {
        return; // Silently ignore invalid map during rapid updates
      }

      // Validate coordinates are within map bounds: a cell of its grid (utils/tokenCentre.ts)
      if (!cellOnMap({ x, y }, map)) {
        socket.emit('error', { message: 'Token position out of bounds' });
        return;
      }

      // Get the token to check if it's a spirit layer token
      const movingTokens = (Array.isArray(map.tokens) ? map.tokens : []) as unknown as Token[];
      const movingToken = movingTokens.find((t) => t.id === tokenId);

      // Who may move this token, the same checks token.move.start makes.
      // Nothing server-side ties a start event to the moves that follow it,
      // so this cannot lean on that one. Refusals are silent because this
      // fires up to 60 times a second and an error per frame would be its own
      // problem; token.move.end answers properly.
      if (!movingToken) {
        return;
      }

      // Between squares only where the drop would be taken (utils/mapTokens.ts
      // mayPlaceFreely), or back to where it stands: a cancelled hold of a
      // token the GM placed between squares sends that.
      const home = x === movingToken.position.x && y === movingToken.position.y;
      if (!home && !isOnSnapStep({ x, y }, movingToken.size ?? { width: 1, height: 1 }) && !mayPlaceFreely(socket.role, map)) {
        return;
      }

      if (!canControlToken(socket.role, movingToken, socket.userId)) {
        return;
      }

      // The plane rule, as on the start and the drop. It reads the database
      // only for a spirit-layer token moved by someone other than the GM.
      if (!(await canActOnTokenPlane(socket.role, movingToken, socket.campaignId, socket.userId!))) {
        return;
      }

      // A player's frames are dropped through a pause too, or the token
      // would still wander on everyone else's screen.
      if (!canMoveTokensNow(socket.role, map.campaign.status)) {
        return;
      }

      // To those decided for the drag who can see this position (on a lit
      // map; everyone decided for it otherwise). Marked as a frame: a page
      // draws the token where it is being carried but leaves where it
      // stands, which decides sight and explored memory, until the drop, so
      // carrying a player's token about reveals nothing on the way.
      const at = roundTokenPosition({ x, y });
      await emitDragFrame(movingToken, mapId, map.campaign.currentMapId, at.x, at.y);
    } catch (error) {
      logger.error('token.move failed', { err: error });
    }
  }, 16); // 16ms = ~60fps (1000ms / 60fps = 16.67ms)

  socket.on('token.move', (data: { tokenId: string; mapId: string; x: number; y: number }) => {
    if (trail && data?.tokenId === trail.tokenId && data.mapId === trail.mapId && Number.isFinite(data.x) && Number.isFinite(data.y)) {
      const last = trail.points[trail.points.length - 1];
      // shortcut: a drag of more than 5000 points is judged by its straight line; raise it if long free-placement drags come to it.
      if (trail.points.length >= 5000) trail = null;
      else if (last?.x !== data.x || last.y !== data.y) trail.points.push({ x: data.x, y: data.y });
    }
    handleTokenMove(socket, data);
  });

  /**
   * TOKEN.MOVE.END - User finishes dragging (final position)
   * Updates database and broadcasts to campaign
   *
   * `with` names the other tokens dropped in the same action (several
   * selected), each with its own square: they are written with it or, where
   * any one is refused, none is. On the acting combatant's turn the move is
   * held to its speed (services/movement.ts reserveMove); the GM may send it
   * again with `placeAnyway`, which puts the tokens there without counting.
   * `drag` names the creatures the first token grapples and takes along
   * (services/drag.ts): halved speed, and each ends beside it.
   */
  socket.on('token.move.end', async (data: { tokenId: unknown; mapId: unknown; x: number; y: number; with?: unknown; placeAnyway?: unknown; drag?: unknown }) => {
    let done: Array<() => void> = [];
    let reserved: ReservedMove | null = null;
    const carried = trail && trail.tokenId === data?.tokenId && trail.mapId === data.mapId ? trail.points : null;
    if (carried) trail = null;
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }

      // Flood ceiling, before any work: each drop is a write under the
      // map's lock and, on a lit map, line of sight for every player. A drag
      // ends with one, so the drops have a budget of their own; the frames
      // keep theirs.
      if (!withinCeiling(socket, 'token.move.end')) return;

      const { tokenId, mapId, x: dropX, y: dropY } = data;

      // Finite numbers; whether one may lie between squares is decided from
      // the map under its lock, below.
      if (typeof tokenId !== 'string' || !tokenId || typeof mapId !== 'string' || !mapId || !Number.isFinite(dropX) || !Number.isFinite(dropY)) {
        socket.emit('error', { message: 'Invalid token move data' });
        return;
      }
      const besides = droppedWith(data.with, tokenId);
      if (!besides) {
        socket.emit('error', { message: 'Invalid token move data' });
        return;
      }
      const drops = [{ tokenId, x: dropX, y: dropY }, ...besides];
      const dragging = data.drag === undefined ? null : DragSchema.safeParse(data.drag);
      if (dragging && (!dragging.success || drops.some((d) => dragging.data.includes(d.tokenId)))) {
        socket.emit('error', { message: 'Invalid token move data' });
        return;
      }

      // After these tokens' pick-ups, so the drag each began is recorded. The
      // places in line are taken at once, so two drops never wait on each other.
      done = await Promise.all([...drops.map((d) => d.tokenId), ...(dragging?.data ?? [])].map((id) => moveTurns.turnFor(id)));

      // Fetch the map, with the campaign's status for the pause rule below
      // and its current map, for whether this socket may move tokens on it
      // and who is told
      const map = await prisma.map.findUnique({
        where: { id: mapId },
        include: { campaign: { select: { status: true, currentMapId: true, gameSystem: true } } },
      });

      if (!map || map.campaignId !== socket.campaignId || !canReadMap(socket.role, mapId, map.campaign.currentMapId)) {
        socket.emit('error', { message: 'Map not found' });
        return;
      }

      // Get tokens array
      const tokensArray = (Array.isArray(map.tokens) ? map.tokens : []) as unknown as Token[];
      // One of the others may have been deleted meanwhile: the rest still move.
      const picked = drops.flatMap((d) => tokensArray.find((t) => t.id === d.tokenId) ?? []);
      if (picked[0]?.id !== tokenId) {
        socket.emit('error', { message: 'Token not found' });
        return;
      }

      // The drag is over; the next one is decided afresh. Who its frames
      // went to is kept for a refused drop, below.
      const sawTheDrags = new Map(drops.map((d) => [d.tokenId, drags.get(d.tokenId)?.deciding]));
      for (const d of drops) drags.delete(d.tokenId);
      const campaignId = socket.campaignId;

      // The tokens of the request: those dropped, and those the first would drag along.
      const asked = [...drops.map((d) => d.tokenId), ...(dragging?.data ?? [])];

      /**
       * A refused drop: the mover's screen has already drawn it, and if the
       * drag began here with frames this socket was allowed to send
       * (`sawTheDrag`), the frames reached everyone the drag went to. Tell
       * them where the token is; the correction names no mover, since nobody
       * moved it. The mover is told even with no drag recorded: its pick-up
       * was refused too, or never sent, and its screen has the token where
       * it was dropped. Only a screen that opening the map now would give the
       * token to: the drag may be long over (a cancelled hold sends no
       * token.move.end), and the GM may since have hidden the token and moved
       * it somewhere secret. On a lit map a frame may have taken the token
       * from a screen, or given it one that cannot see where it stands; each
       * is put back in step. Every token of the drop goes back, where `now`
       * has it, and so does every one it would have dragged along: the map as read above, or as read since under its lock.
       */
      const putBack = async (now: Token[] = tokensArray) => {
        const members = stillInCampaign(await campaignSockets(io, campaignId), campaignId);
        const playerIds = members
          .map((s) => s as unknown as AuthenticatedSocket)
          .filter((a) => a.role !== 'GM' && a.userId)
          .map((a) => a.userId as string);
        const spiritVisibility = await getSpiritVisibilityBatch(campaignId, playerIds);
        const sightMap = (await sightMapReader(map))(now);
        const sheetIdsOf = await tokenSheetIdsSentTo(campaignId, members.map((s) => s as unknown as AuthenticatedSocket), now.filter((t) => asked.includes(t.id)));
        // The fog as it is now: it may have changed since the map was read.
        const fogNow = await prisma.map.findUnique({ where: { id: mapId }, select: FOG_SELECT });
        const cover = await fogCoverOf(campaignId, fogNow && { ...fogNow, tokens: now });
        for (const id of asked) {
          const token = now.find((t) => t.id === id);
          if (!token) continue;
          const sawTheDrag = sawTheDrags.get(id);
          const audience = sawTheDrag ? await sawTheDrag : null;
          const back = { tokenId: id, mapId, x: token.position.x, y: token.position.y, movedBy: null };
          for (const s of members) {
            if (s.id !== socket.id && !audience?.recipients.has(s.id)) continue;
            const recipient = frameRecipient(cover, s as unknown as AuthenticatedSocket, sightMap, now, id, spiritVisibility, sheetIdsOf(s as unknown as AuthenticatedSocket));
            const holds = s.id === socket.id || audience === null || audience.holding.has(s.id);
            if (recipient && recipient.sees(token)) {
              if (!holds || (audience && audience.fog !== fogVersionOf(mapId))) s.emit('token:appeared', { token: recipient.shown(token), mapId });
              s.emit('token.moved', back);
            } else if (holds && s.id !== socket.id && recipient) {
              s.emit('token:disappeared', { tokenId: id, mapId });
            }
          }
        }
      };

      // See token.move.start: one rule, shared with the REST update route.
      // Control can be taken away mid-drag (a demotion, a new controller).
      if (picked.some((token) => !canControlToken(socket.role, token, socket.userId))) {
        socket.emit('error', { message: moveRefusal(socket.role) });
        await putBack();
        return;
      }

      // The same plane rule the REST update route applies.
      for (const token of picked) {
        if (await canActOnTokenPlane(socket.role, token, socket.campaignId, socket.userId!)) continue;
        socket.emit('error', { message: 'You cannot interact with spirit layer tokens' });
        await putBack();
        return;
      }

      // Past the speed is the GM's alone.
      const placeAnyway = data.placeAnyway === true;
      if (placeAnyway && socket.role !== 'GM') {
        socket.emit('error', { message: 'Only the DM can place a token past its speed' });
        await putBack();
        return;
      }

      // And the same session rule: a player's move waits for the session.
      // A pause can land after the token was picked up.
      if (!canMoveTokensNow(socket.role, map.campaign.status)) {
        socket.emit('error', { message: PAUSED_MOVE_REFUSAL });
        await putBack();
        return;
      }

      // Update token position, in the list as it is under the map's lock: a
      // GM's add or delete landing during the drag used to be written away.
      // The drop is checked against the map's size there, and kept whole on
      // it by the token's size then, the rule the client applies before it
      // sends a drop; everyone, the mover included, is told where it went.
      // Judged by the map read before the lock, a token the GM grew or a map
      // the GM shrank meanwhile was left hanging off the edge. Who is told,
      // and on a lit map what each player sees, is judged by the token and
      // the map as they are there too: a token the GM hid, a map the GM lit
      // or a door the GM closed meanwhile was judged as it had been. The
      // current map is read there as well, for who may read this one.
      // Who is sent the creatures in the way, read before the lock (services/movement.ts moveSight).
      const sight = placeAnyway ? null : await moveSight(campaignId, mapId, { userId: socket.userId, role: socket.role }, drops.map((d) => d.tokenId));
      let told: MoveNotice | undefined;
      let way: WalkedWay | undefined;
      const actor = { campaignId, userId: socket.userId!, role: socket.role };
      // What frightens them, and whom the first takes along, read before the lock too (services/bindingSources.ts, drag.ts).
      const fear = placeAnyway ? null : await fearOnMove(actor, mapId, drops.map((d) => d.tokenId));
      const plan = dragging?.data ? await readDrag(actor, mapId, tokenId, dragging.data, map, await bodyWalls(mapId, map, map.campaign.gameSystem)) : null;
      if (plan && 'refused' in plan) {
        socket.emit('error', { message: plan.refused });
        await putBack();
        return;
      }
      // The move may spend the turn's movement: a member is sent the order only where their own copy of it changes, so that
      // moving a hidden creature tells a player nothing. The copies as they stand before it.
      const unchanged = new ChangedOnly();
      if (!placeAnyway && getCombatState(campaignId).active) await unchanged.prime(() => resendInitiativeState(io, campaignId, unchanged));
      let spent = false;
      /** The drop to every page, in the map's turn to send. */
      const tellDrop = async ({ moved, before, stored }: { moved: Token[]; before: Token[]; stored: DroppedOn }, turn: SendTurn): Promise<void> => {
        if (turn.owed) return void await sendWholeMap(io, campaignId, mapId, turn);
        const updatedTokens = stored.tokens;
        const movedIds = new Set(moved.map((t) => t.id));
        const currentMapId = stored.campaign.currentMapId;

        if (stored.lightingEnabled || stored.fogEnabled) {
          // Dynamic lighting and painted fog: per-player visibility filtering. The
          // plane, fog and hidden-token rules (filterTokensByRole, the same call the map fetch
          // makes) come first, then line of sight, so a player is never sent a
          // token here that opening the map would not have given them, and the
          // payloads carry no GM notes.
          const members = await campaignSockets(io, campaignId);
          const playerIds = members
            .map((s) => s as unknown as AuthenticatedSocket)
            .filter((a) => a.role !== 'GM' && a.userId)
            .map((a) => a.userId as string);
          const [spiritVisibility, sightMapWith, cover, sheetIdsOf] = await Promise.all([
            getSpiritVisibilityBatch(campaignId, playerIds),
            // Darkness and fog on a token that moved stand where it stands now, and stood where it stood.
            sightMapReader({ ...stored, id: mapId }),
            fogCoverOf(campaignId, stored),
            // A token's sheet named to a player only where it is theirs to know of (services/sheetHp.ts sheetIdsSentTo).
            tokenSheetIdsSentTo(campaignId, members.map((s) => s as unknown as AuthenticatedSocket), updatedTokens),
          ]);
          const sightMap = sightMapWith(updatedTokens);
          // On a map with fog, only who had a token is told that it has gone, or a move inside the cloud would tell that
          // something is there. Without fog every token out of sight is named, as before.
          const quiet = stored.fogEnabled || (sightMap.heavilyObscured?.length ?? 0) > 0;
          const dragged = new Map(await Promise.all(moved.map(async (t) => [t.id, await sawTheDrags.get(t.id)?.catch(() => null)] as const)));
          // The fog changed since the drag's last frame, and its own send gave or took the token by where it stood: what the frames left is not all a page holds.
          const staleDrag = (id: string): boolean => { const audience = dragged.get(id); return !!audience && audience.fog !== fogVersionOf(mapId); };
          let bearerSeen = false;
          // Newer than this may have gone out since: the map as it is now goes in its place.
          if (turn.lost) return broadcastMapData(io, campaignId, { id: mapId });
          for (const s of stillInCampaign(members, campaignId)) {
            const authedSocket = s as unknown as AuthenticatedSocket;
            if (authedSocket.role === 'GM') {
              for (const t of moved) s.emit('token.moved', { tokenId: t.id, mapId, x: t.position.x, y: t.position.y, movedBy: socket.userId });
              continue;
            }
            if (!authedSocket.userId) continue;
            if (!canReadMap(authedSocket.role, mapId, currentMapId)) continue;

            const viewer = viewerIdFor(authedSocket.role, authedSocket.userId);
            const forRole = (under: FogCover, list = updatedTokens) => filterTokensByRole(
              under,
              list,
              authedSocket.role ?? 'PLAYER',
              spiritVisibility.get(authedSocket.userId!) ?? false,
              authedSocket.userId,
              sheetIdsOf(authedSocket),
              sightMap.sides
            );
            const inSight = (list: Token[], on = sightMap) => filterTokensByLighting(
              list,
              viewer,
              stored.wallSegments as unknown as WallSegment[],
              on,
              stored.lightingEnabled,
              stored.lights,
              effectiveGlobalIllumination(stored.globalIllumination, stored.campaign)
            );
            const visible = inSight(forRole(cover));
            let sentBefore: Map<string, Token> | undefined;
            /** The tokens as this player was sent them before the drop. */
            const beforeById = () => (sentBefore ??= new Map(inSight(forRole(cover, before), sightMapWith(before)).map((t) => [t.id, t])));
            /** Whether the token is another to them than its new place: a rider names its mount only beside it. */
            const changedFor = (shown: Token): boolean => {
              const { position: _was, ...old } = beforeById().get(shown.id) ?? { position: null };
              const { position: _is, ...now } = shown;
              return JSON.stringify(old) !== JSON.stringify(now);
            };
            /** Whether their page may hold this token: it was sent before the drop, or a frame of the drag gave it. */
            const had = (id: string): boolean => {
              if (!quiet) return true;
              // The drag's last frame that reached them says it, where one did.
              const audience = dragged.get(id);
              if (audience?.recipients.has(s.id) && (audience.holding.has(s.id) || !staleDrag(id))) return audience.holding.has(s.id);
              return beforeById().has(id);
            };
            const visibleById = new Map(visible.map((t) => [t.id, t]));
            // Only a token this player may have at all is ever named to them:
            // hidden and off-plane tokens are not among these, so no
            // token:disappeared carries their ids; one under the fog goes by `had`.
            const role = forRole(NO_COVER);
            const mayHave = new Set(role.map((t) => t.id));

            // The dropped token and every token coupled with it, each as this
            // player may have it.
            for (const t of moved) {
              const shown = visibleById.get(t.id);
              if (shown) {
                // Visible: position update AND the full token (frontend deduplicates),
                // in case this player did not have it yet; without lighting that is known, and it is sent only then.
                s.emit('token.moved', { tokenId: t.id, mapId, x: t.position.x, y: t.position.y, movedBy: moverShownTo(t, authedSocket) });
                if (stored.lightingEnabled || !had(t.id) || staleDrag(t.id) || changedFor(shown)) s.emit('token:appeared', { token: shown, mapId });
                bearerSeen ||= t.light?.enabled === true;
              } else if (mayHave.has(t.id) && had(t.id)) {
                bearerSeen ||= t.light?.enabled === true;
                s.emit('token:disappeared', { tokenId: t.id, mapId });
              }
            }

            // If one of this player's OWN tokens moved (a horse the GM moved
            // carries their rider), their view changed: re-sync all OTHER
            // tokens so those that left or entered view go at once.
            if (viewer && stored.lightingEnabled && moved.some((t) => playsToken(viewer, t))) {
              for (const otherToken of role) {
                if (movedIds.has(otherToken.id)) continue; // already handled above
                // Skip own tokens — always included by filterTokensByLighting
                if (playsToken(viewer, otherToken as Token)) continue;
                const other = visibleById.get(otherToken.id);
                if (other) {
                  s.emit('token:appeared', { token: other, mapId });
                } else if (had(otherToken.id)) {
                  s.emit('token:disappeared', { tokenId: otherToken.id, mapId });
                }
              }
            }
          }
          // A light the token carries moved with it, which changes what every
          // player sees, not just its controller. A hidden bearer's light counts
          // for no player, and re-sending them the map would tell them it moved.
          // Nor does one that fog kept from every player before and after.
          if (stored.lightingEnabled && moved.some((t) => t.light?.enabled === true && t.visible !== false) && (!quiet || bearerSeen)) {
            resendSightAfterChange(io, campaignId, mapId);
          }
        } else {
          // The sender included, as confirmation that the write went through.
          for (const t of moved) {
            await emitMoveToVisibleSockets(
              'token.moved', t, mapId, currentMapId, { tokenId: t.id, mapId, x: t.position.x, y: t.position.y }, true, turn
            );
          }
          if (turn.lost) return broadcastMapData(io, campaignId, { id: mapId });
        }
      };
      const dropped = await writeThenSend(mapId, async (tx) => {
        const fresh = await tx.map.findUniqueOrThrow({
          where: { id: mapId },
          select: {
            tokens: true, ...FOG_SELECT, feetPerSquare: true, snapTokens: true,
            lightingEnabled: true, wallSegments: true, lights: true, globalIllumination: true,
            campaign: { select: { currentMapId: true, rules: true, ...TIME_OF_DAY_SELECT } },
          },
        });
        // Whole squares unless the map lets this mover place freely: a
        // player's drop on a map whose tokens snap, or anyone's on a hex map.
        const tokens = readTokens(fresh.tokens);
        // Where each stood before the drop, for a walk through a locked door or a wall below.
        const stood = new Map(tokens.map((t) => [t.id, { x: t.position.x, y: t.position.y }]));
        let next = tokens;
        const moved: Token[] = [];
        /** Those put down themselves: the others of `moved` are their mounts and riders. */
        const leads = new Set<string>();
        for (const { tokenId: id, x, y } of drops) {
          const token = tokens.find((t) => t.id === id);
          if (token && !isOnSnapStep({ x, y }, token.size) && !mayPlaceFreely(socket.role, fresh)) {
            return { refused: 'Invalid token move data', putBack: true };
          }
          if (!cellOnMap({ x, y }, fresh)) return { refused: 'Token position out of bounds' };
          if (!token && id === tokenId) return { refused: 'Token not found' };
          if (!token) continue;
          // Its mount and riders move with it, the group kept on the map as one; one of them named too has moved already.
          if (moved.some((t) => t.id === id)) continue;
          const step = moveCoupled(next, id, { x, y }, fresh);
          next = step.tokens;
          moved.push(...step.moved);
          leads.add(id);
        }
        // A player walks no token through a locked door, nor through a wall where the table rule says so; the GM may (services/doorLocks.ts).
        if (socket.role !== 'GM') {
          const wallsStop = wallsStopPlayersOn(fresh, fresh.campaign.rules);
          const judge = moveJudge(storedWalls(fresh.wallSegments), fresh, wallsStop);
          // A drag sends where it carried the token; the others dropped with it went the same way, shifted.
          const held = tokens.find((t) => t.id === tokenId);
          const centreAt = (t: Token, position: { x: number; y: number }) => tokenCentre({ ...t, position }, fresh);
          for (const t of moved) {
            const was = stood.get(t.id);
            if (!was) continue;
            // A mount or a rider goes where the token put down goes, and nothing stops a token on the spirit layer.
            if (wallsStop && (!leads.has(t.id) || t.layer === 'spirit')) continue;
            let way: Array<{ x: number; y: number }> | null = null;
            const origin = held && stood.get(held.id)!;
            if (held && origin && carried?.length) {
              // No way round off the map, judged by the carried token's centre. One dragged beside it went the same way, shifted and kept on the map.
              const half = isHexGrid(fresh) ? { x: 0, y: 0 } : { x: (held.size?.width ?? 1) / 2, y: (held.size?.height ?? 1) / 2 };
              if (carried.every((p) => cellOnMap({ x: p.x + half.x, y: p.y + half.y }, fresh))) {
                way = carried.map((p) => centreAt(t, clampTokenPosition(shiftCell(was, origin, p, fresh), t.size ?? { width: 1, height: 1 }, fresh)));
              }
            }
            const refusal = judge(centreAt(t, was), tokenCentre(t, fresh), way);
            if (refusal) return { ...refusal, putBack: true };
          }
        }
        const taken = plan && dragAlong(plan, tokens, next, tokenId);
        if (taken && 'refused' in taken) return { refused: taken.refused, putBack: true };
        if (taken) {
          next = taken.tokens;
          moved.push(...taken.dragged.map((d) => d.token));
        }
        // After the drag, so a source taken along is judged where it ends.
        const closer = closerToFear(fear, tokens, next);
        if ('refused' in closer) return { refused: closer.refused, putBack: true };
        // Judged and counted before anything is written, so a move past the speed sets nothing off.
        if (!placeAnyway) {
          const speed = await reserveMove(tx, campaignId, mapId, tokens, next, sight, plan && taken ? { ids: plan.ids, halved: taken.halved } : undefined);
          if ('refused' in speed) return { refused: speed.refused, putBack: true, pastSpeed: true, standing: tokens };
          ({ reserved, told, way } = { told: undefined, way: undefined, ...speed });
        }
        await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(next) } });
        return { written: moved[0], moved, taken, frightened: closer.told, before: tokens, stored: { ...fresh, tokens: next } };
      }, async (dropped, turn) => {
        if ('refused' in dropped) return;
        // Written: the feet are spent, whatever the sends below do.
        spent = reserved !== null;
        reserved = null;
        await tellDrop(dropped, turn);
      });
      if ('refused' in dropped && 'pastSpeed' in dropped) {
        // The GM is asked on a card of their own (Place anyway sends the same drop again), a player reads why.
        if (socket.role === 'GM') socket.emit('token.move.refused', { tokenId, mapId, x: dropX, y: dropY, ...(besides.length > 0 && { with: besides }), ...(plan && { drag: plan.ids }), reason: dropped.refused });
        else socket.emit('error', { message: dropped.refused });
        await putBack(dropped.standing);
        return;
      }
      if ('refused' in dropped) {
        // TODO(play): a drop refused here for its bounds (the GM shrank the map during the drag) is put back
        // on no screen, so the mover and those the frames reached keep the token where it was carried. Put it
        // back as the refusals above do, judged from the map as read under the lock.
        const door = 'door' in dropped ? dropped.door : undefined;
        socket.emit('error', { message: door ? await lockedDoorRefusal(mapId, campaignId, socket.role, socket.userId!, door) : dropped.refused });
        if ('putBack' in dropped) await putBack();
        return;
      }
      const { written, moved, taken, frightened, before } = dropped;

      // Stored and told; a mount's riders move with it, each its own move.
      const changed = changedPositions(before, moved);
      const group = changed.map((c) => c.token.id);
      const groupFrom = new Map(changed.map((c) => [c.token.id, c.from]));
      const pulled = new Map(taken?.dragged.map((d) => [d.token.id, d.path]));
      for (const { token: t, from } of changed) {
        const path = pulled.get(t.id);
        // Dragged, it is moved: no walk of its own.
        if (path) {
          await afterTokenMoved({ campaignId, mapId, tokenId: t.id, from, to: t.position, path, byUserId: socket.userId, kind: 'push', group, groupFrom });
          continue;
        }
        // Placed anyway is a correction or a shove: areas notice it, no reach is left by it (services/reactions.ts).
        await afterTokenMoved({ campaignId, mapId, tokenId: t.id, from, to: t.position, ...(way?.tokenId === t.id && { path: way.path }), byUserId: socket.userId, kind: placeAnyway ? 'drop' : 'move', group, groupFrom });
      }
      if (spent) await resendInitiativeState(io, campaignId, unchanged);
      await tellMove(campaignId, told);
      await tellFear(frightened);
      for (const { token: t, others } of taken?.over ?? []) await tellGms(campaignId, 'Grappled', `${tokenDisplayName(t)} is dragged into the space of ${others.map((o) => tokenDisplayName(o)).join(', ')}, which the player who drags it does not see.`, t.id);
      for (const t of taken?.left ?? []) await tellGms(campaignId, 'Grappled', `${tokenDisplayName(t)} could not be dragged along: it is out of reach, and the grapple ends.`, t.id);

      logger.debug('token.move.end', { tokenId, x: written.position.x, y: written.position.y, userId: socket.userId });
    } catch (error) {
      releaseMove(reserved);
      logger.error('token.move.end failed', { err: error });
      socket.emit('error', { message: 'Failed to finalize token movement.' });
    } finally {
      for (const free of done) free();
    }
  });
}
