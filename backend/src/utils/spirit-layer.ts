// Aliased: `Map` is also JavaScript's own, which this file uses.
import type { Map as MapRow, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { blocksSight, computeVisibility, insidePolygon, sameNumbers, sightLineBlocked, wallsInReach, type VisibilityPolygon } from './raycasting';
import { isSeenToken, carriedLightCounts, darknessBlinds, fogHides, sensesOf, tierAt, type Viewer, type Lit, type InsideFn, type RulePoint, type RulePolygon } from './visibilityRule';
import { sightTest, type AreaLight, type DarknessOutline, type FogArea } from './areaGeometry';
import { tokenCentre, type GridFrame } from './tokenCentre';
import type { WallSegment, LightSource } from '../types/walls';
import type { Side } from './rules/effects/aura';
import { tokenSentTo, hiddenByInvisibility } from './tokenMask';
import type { CharacterHpInfo } from './characterHp';
import { sceneConditionsSentTo, type SceneConditionShown } from './sceneConditions';
import { readShelteredAreas, type ShelteredArea } from './weather';
import { readTravelFrom, travelSentTo, type TravelFrom, type TravelSent } from './travelMap';
import type { SceneCondition } from '../validators/maps';
import logger from './logger';
import type { Token } from '../websocket/shared';
import { playsToken } from './standIns';

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Spirit Layer Utility Functions
 * Spirit Layer Implementation
 *
 * All spirit layer filtering happens server-side.
 * Spirit layer tokens and data are never sent to players — only GMs see them.
 */

// The token shape lives in websocket/shared.ts — this file used to keep a third
// copy of it, looser than both others (`type` and `disposition` as bare
// strings). See the note there.

/**
 * A stand-in for any player who owns and controls nothing, by a user id no account has: what the table was shown at a
 * moment, for who was not a member then (services/combatEvents.ts sendCombatEvent).
 */
export const PLAIN_PLAYER = { userId: '*', role: 'PLAYER' } as const;

/** The tokens on a map's spirit plane that are shown, out of its stored tokens JSON. */
function shownSpiritTokens(tokens: unknown): Token[] {
  return ((Array.isArray(tokens) ? tokens : []) as Token[]).filter((t) => t.layer === 'spirit' && t.visible);
}

/**
 * The spirit-layer rule itself, for one member of one campaign (see
 * getSpiritVisibility). `spiritTokens` are the shown spirit-plane tokens of
 * the campaign's current map, or null when it has none or they were not read
 * because the answer does not depend on them. Every function below decides by
 * this, so the three cannot answer differently.
 */
function seesSpiritPlane(
  role: string | undefined,
  spiritLayerEnabled: boolean,
  spiritTokens: Token[] | null,
  userId: string
): boolean {
  if (!role) return false;
  if (role === 'GM' || spiritLayerEnabled) return true;
  return role === 'PLAYER' && spiritTokens != null && spiritTokens.some((t) => playsToken(userId, t));
}

/**
 * Check if a user can see the spirit layer for a given campaign.
 *
 * Visibility rules:
 * - GM always sees the spirit layer
 * - Players see it when the GM has globally enabled it (campaign.spiritLayerEnabled), OR
 *   when the player's own token (identified by controlledBy) is currently on the spirit
 *   layer in the campaign's current map — i.e. they have personally crossed over.
 * - Spectators see it when the GM has enabled it for everyone, and never by
 *   crossing over: a token that still names them from when they were a
 *   player is nobody's (viewerIdFor), here as everywhere else
 *
 * @param campaignId - The campaign ID
 * @param userId - The user ID to check visibility for
 * @returns Whether the user can see spirit layer content
 */
export async function getSpiritVisibility(
  campaignId: string,
  userId: string,
  db: Db = prisma
): Promise<boolean> {
  // Get the user's membership and the campaign's spirit layer setting + current map
  const [membership, campaign] = await Promise.all([
    db.campaignMembership.findUnique({
      where: {
        userId_campaignId: { userId, campaignId },
      },
      select: { role: true },
    }),
    db.campaign.findUnique({
      where: { id: campaignId },
      select: { spiritLayerEnabled: true, currentMapId: true },
    }),
  ]);

  if (!membership || !campaign) {
    return false;
  }

  // The current map's tokens matter only to a player, while the plane is not
  // open to everyone: they see it once their own token has crossed over.
  let spiritTokens: Token[] | null = null;
  if (membership.role === 'PLAYER' && !campaign.spiritLayerEnabled && campaign.currentMapId) {
    const currentMap = await db.map.findUnique({
      where: { id: campaign.currentMapId },
      select: { tokens: true },
    });
    spiritTokens = currentMap ? shownSpiritTokens(currentMap.tokens) : null;
  }

  return seesSpiritPlane(membership.role, campaign.spiritLayerEnabled, spiritTokens, userId);
}

/**
 * Batch variant of {@link getSpiritVisibility} for fan-out broadcasts.
 *
 * The per-socket loops in the token/spirit/map handlers previously called
 * getSpiritVisibility() once per connected socket — each doing 2–3 DB round
 * trips — turning an O(players) event into an O(players) burst of queries.
 * This computes the same visibility for every requested user in a fixed
 * number of queries (membership roles in one query, campaign once, current-map
 * tokens at most once), then resolves each user in memory. The result is
 * behaviourally identical to calling getSpiritVisibility() per user.
 *
 * @param campaignId - The campaign ID
 * @param userIds - The user IDs to resolve (duplicates are de-duped)
 * @returns Map of userId → whether that user can see the spirit layer
 */
export async function getSpiritVisibilityBatch(
  campaignId: string,
  userIds: string[]
): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>();
  const uniqueIds = [...new Set(userIds)];
  if (uniqueIds.length === 0) return result;

  const [memberships, campaign] = await Promise.all([
    prisma.campaignMembership.findMany({
      where: { campaignId, userId: { in: uniqueIds } },
      select: { userId: true, role: true },
    }),
    prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { spiritLayerEnabled: true, currentMapId: true },
    }),
  ]);

  const roleByUser = new Map([[PLAIN_PLAYER.userId, PLAIN_PLAYER.role], ...memberships.map((m) => [m.userId, m.role] as const)]);

  // The current-map crossover check is only needed when the spirit layer is
  // globally off AND at least one requested user is a non-GM member. Fetch the
  // current map's spirit tokens at most once (not once per user).
  let spiritTokens: Token[] | null = null;
  const needsCrossover =
    campaign != null &&
    !campaign.spiritLayerEnabled &&
    campaign.currentMapId != null &&
    uniqueIds.some((id) => roleByUser.get(id) === 'PLAYER');

  if (needsCrossover && campaign?.currentMapId) {
    const currentMap = await prisma.map.findUnique({
      where: { id: campaign.currentMapId },
      select: { tokens: true },
    });
    spiritTokens = shownSpiritTokens(currentMap?.tokens);
  }

  for (const userId of uniqueIds) {
    result.set(userId, campaign ? seesSpiritPlane(roleByUser.get(userId), campaign.spiritLayerEnabled, spiritTokens, userId) : false);
  }

  return result;
}

/**
 * The other way round from getSpiritVisibilityBatch: one user, many
 * campaigns. Whether they see the spirit plane in each campaign they are a
 * member of, in a fixed number of queries (memberships and campaigns in one
 * each, the current maps' tokens at most once), however many campaigns there
 * are. A campaign they are not a member of is left out of the answer.
 *
 * @param userId - The user to resolve
 * @param campaignIds - The campaigns (duplicates are de-duped)
 * @returns Map of campaignId → whether the user sees the spirit layer there
 */
export async function getSpiritVisibilityAcrossCampaigns(
  userId: string,
  campaignIds: string[]
): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>();
  const ids = [...new Set(campaignIds)];
  if (ids.length === 0) return result;

  const [memberships, campaigns] = await Promise.all([
    prisma.campaignMembership.findMany({
      where: { userId, campaignId: { in: ids } },
      select: { campaignId: true, role: true },
    }),
    prisma.campaign.findMany({
      where: { id: { in: ids } },
      select: { id: true, spiritLayerEnabled: true, currentMapId: true },
    }),
  ]);
  const roleIn = new Map(memberships.map((m) => [m.campaignId, m.role]));

  // Only where a player's own crossing over decides it.
  const crossoverMapIds = campaigns
    .filter((c) => roleIn.get(c.id) === 'PLAYER' && !c.spiritLayerEnabled && c.currentMapId)
    .map((c) => c.currentMapId!);
  const currentMaps = crossoverMapIds.length === 0
    ? []
    : await prisma.map.findMany({ where: { id: { in: crossoverMapIds } }, select: { id: true, tokens: true } });
  const spiritTokensOn = new Map(currentMaps.map((m) => [m.id, shownSpiritTokens(m.tokens)]));

  for (const campaign of campaigns) {
    const role = roleIn.get(campaign.id);
    if (!role) continue;
    const spiritTokens = campaign.currentMapId ? spiritTokensOn.get(campaign.currentMapId) ?? null : null;
    result.set(campaign.id, seesSpiritPlane(role, campaign.spiritLayerEnabled, spiritTokens, userId));
  }
  return result;
}

/**
 * Filter tokens based on user role and spirit layer visibility.
 *
 * 
 * - GM always sees all tokens on both layers
 * - Players/spectators only see spirit layer tokens when spirit visibility is enabled
 * - Hidden tokens (visible: false) are only visible to the GM, and so are those under the map's painted fog (`cover`)
 *
 * @param tokens - Raw token array from the map
 * @param userRole - The user's stored campaign role: `'GM'`, `'PLAYER'` or `'SPECTATOR'`
 * @param spiritVisible - Whether the spirit layer is visible to this user
 * @returns Filtered token array
 */
/**
 * A token as one non-GM recipient may see it. `filterTokensByRole` decides
 * which tokens a player is sent; this decides which fields of each one. The
 * client has a display rule for hit points (`visibleTokenHp`), but a display
 * rule protects nothing: whatever reaches the browser can be read there, so
 * what a player is not meant to know is dropped here.
 *
 * - `notes` and `statBlock` are the GM's, on every token.
 * - `hp` goes to the token's controller, and to everyone once the GM turns
 *   its bar on.
 * - `sightRadius` goes to the controller, whose client draws what they see
 *   from it; nobody needs another creature's darkvision.
 *
 * - An `obscured` token reaches anyone but its controller as a shape with no
 *   identity, unless the GM has revealed it to them (`revealedTo`).
 *
 * The rule itself lives in `tokenMask.ts` (`tokenSentTo`), byte-identical
 * with the frontend copy, so the GM's Player Preview applies the same one.
 * "Own" is `playsToken` (utils/standIns.ts), the same test `filterTokensByLighting`
 * uses. A caller that passes no `userId` is treated as controlling nothing,
 * so forgetting it can only hide too much.
 *
 * - `characterId` only where `sheetIdSent` says the sheet is theirs to know
 *   of (services/sheetHp.ts sheetIdsSentTo), and to the controller; null to
 *   anyone else. Left out, no sheet is: forgetting it can only hide too much.
 *
 * - A token whose name is hidden goes without that link (tokenSentTo), and a
 *   client reads a bound token's hit points through it. So where this
 *   recipient is shown them, they go with the token (`sheetIdSent.hpOf`), as
 *   on one that keeps its own. Mistwarden, 2026-12-25.
 */
export function tokenForRecipient(token: Token, userId: string | undefined, mountSent = false, sheetIdSent: SheetIdSent = NO_SHEET_IDS, sides?: SightFrame['sides']): Token {
  // Revealed: an obscured token the GM shows this one player as it is.
  const revealed = userId !== undefined && Array.isArray(token.revealedTo) && token.revealedTo.includes(userId);
  const own = playsToken(userId, token);
  const named = !!token.characterId && sheetIdSent(token.characterId) && (sheetIdSent.owns?.(token.characterId) ? 'owner' : true);
  const hp = !own && named !== 'owner' && token.nameHidden === true && token.characterId && (named || token.showHpBar === true) ? sheetIdSent.hpOf?.(token.characterId) : null;
  return tokenSentTo(hp ? { ...token, hp, showHpBar: true } : token, own, mountSent, revealed, named, sides);
}

/**
 * Whether one recipient may be sent a sheet's id on a token bound to it
 * (services/sheetHp.ts sheetIdsSentTo builds it for them). Asked only for a
 * token they do not control; the controller is always sent it.
 */
export interface SheetIdSent {
  (characterId: string): boolean;
  /** Whether the sheet is this recipient's own: then a hidden name does not keep the link from them. */
  owns?: (characterId: string) => boolean;
  /** The hit points of a sheet a token with a hidden name is bound to, as the players are sent them (services/sheetHp.ts tokenSheetIdsSentTo). */
  hpOf?: (characterId: string) => CharacterHpInfo | null;
}

/** No sheet's id: what a caller that names none gets. */
export const NO_SHEET_IDS: SheetIdSent = () => false;

/**
 * Whose tokens count as their own for what they are sent: a player's. A
 * spectator controls nothing, whatever `controlledBy` still says from their
 * time as a player (it is not cleared on demotion, and `canControlToken`
 * refuses them the move), so for hit points, darkvision, an obscured
 * identity and sight on a lit map they are nobody. The GM is sent everything
 * and needs no viewpoint. Every per-recipient filter asks this, so a caller
 * cannot forget the role half of the rule.
 */
export function viewerIdFor(role: string | undefined, userId: string | undefined): string | undefined {
  return role === 'PLAYER' ? userId : undefined;
}

/**
 * Whether a member may act on this token's plane: the GM anywhere, anyone
 * on the material plane, and a player on the spirit plane only while they
 * can see it. The socket move handlers and the REST token update ask this
 * before touching a token, so the two channels cannot disagree.
 */
export async function canActOnTokenPlane(
  role: string | undefined,
  token: Pick<Token, 'layer'>,
  campaignId: string,
  userId: string,
  db: Db = prisma
): Promise<boolean> {
  if (role === 'GM' || token.layer !== 'spirit') return true;
  return getSpiritVisibility(campaignId, userId, db);
}

/**
 * What a map's painted fog keeps from a member who is no GM, by where a token stands (services/fogCover.ts fogCoverOf).
 * `controller`: the member's id as a controller (viewerIdFor); `userId`: as the owner of characters. Asked first by every
 * filter below, so that no caller can leave it out unseen.
 */
export interface FogCover {
  covers(token: Pick<Token, 'position' | 'size' | 'controlledBy' | 'characterId'>, controller: string | undefined, userId: string | undefined): boolean;
  /** Whether a token is a player's character, whom the party knows wherever it stands (services/fogCover.ts partyKnown). */
  isParty?(token: Pick<Token, 'type' | 'disposition' | 'controlledBy' | 'characterId'>): boolean;
}
/** A map without painted fog, or tokens it has been asked about already. */
export const NO_COVER: FogCover = { covers: () => false };

export function filterTokensByRole(
  cover: FogCover,
  tokens: unknown,
  userRole: string,
  spiritVisible: boolean,
  userId?: string,
  /** Whose sheets' ids the tokens may carry (tokenForRecipient); left out, none. Callers that only ask whether a token is sent need not. */
  sheetIdSent: SheetIdSent = NO_SHEET_IDS,
  /** The map's (SightFrame), for whom invisibility hides a creature from: needed where the tokens' sight is asked next (filterTokensByLighting, playerSightOnLitMap). Left out, too much is hidden. */
  sides?: SightFrame['sides']
): Token[] {
  const tokensArray = (Array.isArray(tokens) ? tokens : []) as Token[];

  // GM sees everything (including notes)
  if (userRole === 'GM') {
    return tokensArray;
  }

  // Only the fields this recipient may see of each; a spectator is
  // nobody's controller, whatever the tokens say.
  const viewer = viewerIdFor(userRole, userId);
  // A creature an effect took to another plane sees the world it left near it (services/planes.ts).
  const travellers = spiritVisible && viewer ? tokensArray.filter((t) => t.layer === 'spirit' && t.away && playsToken(viewer, t)) : [];
  // shortcut: squares counted as the king moves, on a hex map too, where it may show a hex more or less at the edge.
  const nearAway = (token: Token): boolean => travellers.some((t) => Math.max(Math.abs(t.position.x - token.position.x), Math.abs(t.position.y - token.position.y)) <= t.away!.sees);
  const visibleTokens = tokensArray.filter((token) => {
    // Players only see tokens on their currently active layer:
    // - Spirit layer visible (player is in spirit realm): only spirit tokens
    // - Spirit layer hidden (player is on material plane): only material tokens
    if (spiritVisible && token.layer !== 'spirit' && !nearAway(token)) return false;
    if (!spiritVisible && token.layer !== 'token') return false;

    // Filter out hidden tokens (only GM can see invisible tokens)
    if (!token.visible) {
      return false;
    }

    // And one under the map's painted fog, as if it were hidden.
    return !cover.covers(token, viewer, userId);
  });

  // A rider names its mount only to those sent the mount as well.
  const sent = new Set(visibleTokens.map((token) => token.id));
  return visibleTokens.map((token) => tokenForRecipient(token, viewer, !!token.mountedOn && sent.has(token.mountedOn), sheetIdSent, sides));
}

/**
 * Filter tokens by dynamic lighting visibility for a non-GM player.
 *
 * When lightingEnabled is true on a map, players should only
 * receive tokens that are within their character's line of sight.
 *
 * @param tokens         Tokens already filtered by role/spirit rules
 * @param playerUserId   The player's user ID, from `viewerIdFor`: undefined for
 *                       a spectator, who controls no token and so sees nothing
 * @param walls          Map wall segments (for raycasting)
 * @param map            The map's frame and grid (to convert position to map-space);
 *                       every field required, so a read that left out the grid
 *                       type cannot judge a hex map as squares
 * @param lightingEnabled Whether dynamic lighting is active
 * @returns Tokens visible to this player
 */
export function filterTokensByLighting(
  tokens: Token[],
  playerUserId: string | undefined,
  walls: unknown,
  map: SightFrame,
  lightingEnabled: boolean,
  lights?: unknown,
  /**
   * Everything in line of sight counts as lit. Trailing and defaulted, because
   * a required parameter cannot follow an optional one; the default errs safe.
   * A caller that forgets it can only hide too much, never send too much,
   * the opposite of what a forgotten `userId` once did to `filterMapData`.
   */
  globalIllumination = false
): Token[] {
  if (!lightingEnabled) return tokens;
  return inSight(tokens, playerSightOnLitMap(tokens, playerUserId, walls, map, lights, globalIllumination));
}

/** The tokens a sight on a lit map sees, each as it is sent then. */
function inSight(tokens: Token[], sight: PlayerSight): Token[] {
  const seen = tokens.filter((t) => sight.seesToken(t));
  // A rider in sight whose mount is not names no mount, as in filterTokensByRole.
  const seenIds = new Set(seen.map((t) => t.id));
  return seen.map((t) => {
    if (!t.mountedOn || seenIds.has(t.mountedOn)) return t;
    const { mountedOn: _unseen, mountActs: _acts, ...rest } = t;
    return rest;
  });
}

/**
 * What each light reaches, by the map read it came from. A fan-out asks for
 * every player's sight from one read of the map, and the lights' reach does
 * not depend on the player, so it is raycast once per read and not once per
 * player. Keyed on the read's own wall and light arrays, so a later read, or
 * a change, never sees an old answer, and nothing is kept once they go.
 */
const litCache = new WeakMap<object, WeakMap<object, { key: string; lits: Lit[] }>>();

/**
 * What is seen from a place, a light's reach or a token's line of sight, kept
 * from one read of the map to the next. Every token move reads the map again
 * several times, with the same walls and lights, and raycasting each light
 * and each player's sight afresh was most of what a move cost on a lit map.
 * Kept by everything it is worked out from: the walls' ends and which of them
 * block sight, in order (wallsNow), the map's size, the place and the radius,
 * so a changed wall or a moved light is worked out again. What has a radius
 * is kept through a change of walls that are all out of its reach
 * (raycasting.ts wallsInReach). The REACHES_KEPT used most recently are kept,
 * and fewer when together they pass LIGHT_REACH_POINTS_KEPT points: a wide
 * view on a map of thousands of walls has tens of thousands of points, at
 * about 80 bytes a point, so the bound holds the cache near 80 MB. A reach of
 * more points than that alone is never kept.
 */
const REACHES_KEPT = 512;
export const LIGHT_REACH_POINTS_KEPT = 1_000_000;
interface Reach { polygon: VisibilityPolygon; place: string; /** The walls within its radius; absent without one. */ near?: Float64Array }
const reaches = new Map<string, Reach>();
/** The key in `reaches` last used for a place and radius, whatever the walls were. */
const reachAt = new Map<string, string>();
let reachPoints = 0;

function forgetReach(key: string): void {
  const reach = reaches.get(key);
  if (!reach) return;
  reaches.delete(key);
  reachPoints -= reach.polygon.points.length;
  if (reachAt.get(reach.place) === key) reachAt.delete(reach.place);
}

/** One set of walls as sight has them: two reads of the same walls are the same one. */
interface Walls { id: number; list: WallSegment[]; ends: Float64Array; /** Those of `list` that block sight, once asked for. */ blocking?: WallSegment[] }
/** The sets last asked about, the newest first: a few maps in play, and a door both ways. */
const wallSets: Walls[] = [];
const WALL_SETS_KEPT = 8;
let wallSetsMade = 0;
const wallsOfRead = new WeakMap<WallSegment[], Walls>();

/** The walls of a read, as the set they are: compared with the last ones once per read, however many lights and players ask. */
function wallsNow(list: WallSegment[]): Walls {
  const known = wallsOfRead.get(list);
  if (known) return known;
  const ends = new Float64Array(list.length * 5);
  list.forEach((w, i) => { ends[i * 5] = blocksSight(w) ? 1 : 0; ends[i * 5 + 1] = w.x1; ends[i * 5 + 2] = w.y1; ends[i * 5 + 3] = w.x2; ends[i * 5 + 4] = w.y2; });
  const at = wallSets.findIndex((set) => sameNumbers(set.ends, ends));
  const set = at >= 0 ? wallSets.splice(at, 1)[0] : { id: ++wallSetsMade, list, ends };
  wallSets.unshift(set);
  wallSets.length = Math.min(wallSets.length, WALL_SETS_KEPT);
  wallsOfRead.set(list, set);
  return set;
}

/** What one light reaches and how brightly, for the visibility rule. */
function litOf(
  light: Pick<LightSource, 'x' | 'y' | 'brightRadius' | 'dimRadius'>,
  walls: Walls,
  mapWidthPx: number,
  mapHeightPx: number,
  gridSize: number
): Lit {
  const lit = brightnessOf(light, gridSize);
  return { ...lit, reach: reachFrom(light, lit.dimPx, walls, mapWidthPx, mapHeightPx) };
}

/** Where a light stands and how far it shines, in px. */
const brightnessOf = (light: Pick<LightSource, 'x' | 'y' | 'brightRadius' | 'dimRadius'>, gridSize: number): Omit<Lit, 'reach'> => ({
  cx: light.x, cy: light.y, brightPx: (light.brightRadius ?? 0) * gridSize, dimPx: (light.dimRadius ?? light.brightRadius ?? 3) * gridSize,
});

/** What is seen from a place as far as `radiusPx`, or as far as the walls let it with 0. */
function reachFrom({ x, y }: RulePoint, radiusPx: number, walls: Walls, mapWidthPx: number, mapHeightPx: number): VisibilityPolygon {
  const place = `${mapWidthPx},${mapHeightPx},${x},${y},${radiusPx}`;
  const key = `${walls.id}:${place}`;
  const kept = reaches.get(key);
  if (kept) {
    // Most recently used goes last, so the first is the one to let go.
    reaches.delete(key);
    reaches.set(key, kept);
    reachAt.set(place, key);
    return kept.polygon;
  }
  const near = radiusPx > 0 ? wallsInReach({ x, y }, walls.list, mapWidthPx, mapHeightPx, radiusPx) : undefined;
  // The same walls within its radius as when it was last worked out: another wall changed.
  const beforeKey = near && reachAt.get(place);
  const before = beforeKey === undefined ? undefined : reaches.get(beforeKey);
  const polygon = near && before?.near && sameNumbers(near, before.near)
    ? before.polygon
    : computeVisibility({ x, y }, walls.list, mapWidthPx, mapHeightPx, radiusPx);
  if (polygon === before?.polygon) forgetReach(beforeKey!);
  if (polygon.points.length > LIGHT_REACH_POINTS_KEPT) return polygon;
  reaches.set(key, { polygon, place, ...(near && { near }) });
  reachAt.set(place, key);
  reachPoints += polygon.points.length;
  while (reaches.size > REACHES_KEPT || reachPoints > LIGHT_REACH_POINTS_KEPT) {
    const oldest = reaches.keys().next().value;
    if (oldest === undefined) break;
    forgetReach(oldest);
  }
  return polygon;
}

function litsFor(
  walls: unknown,
  lights: unknown,
  wallSegs: WallSegment[],
  enabledLights: LightSource[],
  mapWidthPx: number,
  mapHeightPx: number,
  gridSize: number
): Lit[] {
  const key = `${mapWidthPx}x${mapHeightPx}@${gridSize}`;
  const byWalls = Array.isArray(lights) && Array.isArray(walls) ? litCache.get(lights) : undefined;
  const hit = byWalls?.get(walls as object);
  if (hit && hit.key === key) return hit.lits;
  // Light positions are already in map-space pixels (Y=0 at top), so no flip
  // is needed.
  const lits: Lit[] = enabledLights.map((light) => litOf(light, wallsNow(wallSegs), mapWidthPx, mapHeightPx, gridSize));
  if (Array.isArray(lights) && Array.isArray(walls)) {
    const entry = litCache.get(lights) ?? new WeakMap<object, { key: string; lits: Lit[] }>();
    entry.set(walls, { key, lits });
    litCache.set(lights, entry);
  }
  return lits;
}

/** What a player's tokens make out on a lit map, built once and asked many times. */
export interface PlayerSight {
  /**
   * Whether a token is seen where it stands: always one the player controls,
   * otherwise when the visibility rule says its centre is seen. A drag asks
   * it of the carried token at each frame's position.
   */
  seesToken(token: Pick<Token, 'id' | 'position' | 'size' | 'controlledBy' | 'characterId' | 'summon' | 'light'> & { conditions?: string[] }): boolean;
  /**
   * Whether one of the player's tokens makes out a point in map pixels, such
   * as a door's middle. Each viewer tests the point nudged 2 px toward
   * itself, as the client's door filter does: a closed door lies on the edge
   * of the sight it blocks.
   */
  seesPoint(x: number, y: number): boolean;
}

/**
 * A map's frame, and the magical darkness a player is sent on it
 * (services/areaZones.ts withAreaWalls): darkvision and light do not work in it.
 * `areaLights` are the lights its spell areas shed (Light, Daylight; areaGeometry.ts
 * areaLights), counted as map lights; the browser reads the same from the areas it holds.
 * `heavilyObscured` is the fog no line of sight crosses (areaGeometry.ts fogAreas).
 * `borneAt` gives the darkness and the fog with the areas that follow this token about another place, or null where none
 * does: a token asked about where a drag has it takes its cloud along. `bearers`: the tokens whose darkness and fog
 * count, where that is not the tokens handed in: what the server decides for itself knows of hidden ones too.
 * `sides`: those of invisible creatures whose token does not say it (services/sides.ts sidesForSight).
 */
export type SightAreas = { magicalDarkness?: readonly DarknessOutline[]; heavilyObscured?: readonly FogArea[] };
export type SightFrame = GridFrame & SightAreas & { borneAt?: (tokenId: string, centre: RulePoint) => SightAreas | null; bearers?: ReadonlySet<string>; areaLights?: readonly AreaLight[]; sides?: ReadonlyMap<string, Side> };

/** What these tokens look through on a map, and the lights that count for them: the geometry playerSightOnLitMap and tokenSightOnLitMap share. */
function sightScene(looking: Token[], tokens: Token[], walls: unknown, map: SightFrame, lights: unknown, lines = false) {
  const { width: mapWidth, height: mapHeight, gridSize } = map;
  const wallSegs = (Array.isArray(walls) ? walls : []) as unknown as WallSegment[];
  const lightSources = (Array.isArray(lights) ? lights : []) as unknown as LightSource[];
  const enabledLights = lightSources.filter((l) => l.enabled);
  const mapWidthPx = mapWidth * gridSize;
  const mapHeightPx = mapHeight * gridSize;

  /**
   * One line-of-sight polygon per controlled token, deliberately **unbounded**
   * by the token's sight radius.
   *
   * The radius governs how far you can make something out in the dark, not how
   * far away you can notice something that is lit — you can see a bonfire
   * across a field. So the radius is applied as a distance test below rather
   * than baked into the polygon, and the polygon answers only "is there a wall
   * in the way".
   */
  const lookAlong = new Map<RulePolygon, { eye: RulePoint; asked: Map<RulePoint, boolean> }>();
  // The same list for every viewer of these walls, so that it is filed by place once (sightLineBlocked).
  const set = lines ? wallsNow(wallSegs) : undefined;
  const blocking = set ? (set.blocking ??= set.list.filter(blocksSight)) : [];
  /** With `lines` nobody draws a polygon and few places are asked, so this stands in its place: `inside` below answers by the straight line from `eye`. */
  const alongLines = (eye: RulePoint): RulePolygon => {
    const reach = { points: [] };
    lookAlong.set(reach, { eye, asked: new Map() });
    return reach;
  };
  const viewers: Viewer[] = looking.map((t) => {
    // Token grid coords use Y=0 at bottom (VTT standard); wall pixel coords use
    // Y=0 at top. tokenCentre puts both in the same pixel space, at the point
    // the client draws sight from.
    const w = t.size?.width ?? 1;
    const h = t.size?.height ?? 1;
    const { x: cx, y: cy } = tokenCentre(t, map);
    const sight = lines ? alongLines({ x: cx, y: cy }) : reachFrom({ x: cx, y: cy }, 0, wallsNow(wallSegs), mapWidthPx, mapHeightPx);
    return {
      cx,
      cy,
      sight,
      // Its senses (visibilityRule.ts sensesOf). 0 means none: a token with no
      // sight radius makes nothing out in the dark and relies on light (or
      // global illumination). Darkvision is the farther of its own and what
      // its effects give (a Darkvision spell).
      ...sensesOf(t, gridSize),
      selfPx: (Math.max(w, h) / 2) * gridSize,
    };
  });

  // What each light reaches, bounded by its own walls: the same for every
  // player, so worked out once per map read (litsFor).
  const inside: InsideFn = (p, poly) => {
    const along = lookAlong.get(poly);
    if (!along) return insidePolygon(p, poly);
    // One place is asked about several times in a row, for the walls and for each light.
    let clear = along.asked.get(p);
    if (clear === undefined) along.asked.set(p, clear = !sightLineBlocked(along.eye, p, blocking));
    return clear;
  };
  // Darkness and fog on a token these viewers may not have at all (hidden, or on the other plane) are never sent to them,
  // so they hide nothing from them either. On one they only do not see, the bearer inside its own cloud, they still count.
  const counts = (a: { follows?: string }) => !a.follows || (map.bearers ? map.bearers.has(a.follows) : tokens.some((t) => t.id === a.follows));
  const darkOf = (areas: SightAreas) => sightTest((areas.magicalDarkness ?? []).filter(counts), (areas.heavilyObscured ?? []).filter(counts));
  const dark = darkOf(map);
  /** The same for a token asked about at a place of its own, its darkness and fog with it. */
  const darkFor = (tokenId: string, centre: RulePoint) => {
    const borne = map.borneAt?.(tokenId, centre);
    return borne ? darkOf(borne) : dark;
  };
  const lit = (light: Parameters<typeof litOf>[0]): Lit =>
    lines ? { ...brightnessOf(light, gridSize), reach: alongLines(light) } : litOf(light, wallsNow(wallSegs), mapWidthPx, mapHeightPx, gridSize);
  const mapLits = lines ? enabledLights.map(lit) : litsFor(walls, lights, wallSegs, enabledLights, mapWidthPx, mapHeightPx, gridSize);

  // Lights the tokens carry, at their centres. Which count differs from one
  // player to the next (carriedLightCounts: their own, and those whose bearer
  // they have in line of sight, the bearers they are sent), so these are
  // never put through litsFor, whose answer every player of a read shares.
  // `tokens` are the role-filtered ones, so a hidden or other-plane bearer
  // never shines. One pass: whether a bearer counts needs walls only.
  const carriedLits: Lit[] = [];
  for (const t of tokens) {
    if (t.light?.enabled !== true) continue;
    const at = tokenCentre(t, map);
    // "Own" as the client counts it: a bearer that looks through something.
    if (!carriedLightCounts(looking.includes(t), at, viewers, inside, hiddenByInvisibility(t, map.sides), dark)) continue;
    carriedLits.push(lit({ ...t.light, ...at }));
  }
  // Lights spell areas shed: at a place of their own, so every viewer counts them as a map light.
  for (const l of map.areaLights ?? []) carriedLits.push(lit(l));
  const lits = carriedLits.length > 0 ? [...mapLits, ...carriedLits] : mapLits;
  return { viewers, lits, inside, dark, darkFor };
}

/**
 * The sight `filterTokensByLighting` applies, kept so it can be asked again:
 * the line-of-sight polygons are the expensive part, and a drag tests sixty
 * positions a second against the same ones. `tokens` are the tokens the
 * player may have at all (`filterTokensByRole`); the ones they control are
 * the viewers.
 */
export function playerSightOnLitMap(
  tokens: Token[],
  playerUserId: string | undefined,
  walls: unknown,
  map: SightFrame,
  lights: unknown,
  globalIllumination: boolean
): PlayerSight {
  // Find all tokens controlled by this player. Nobody's viewpoint matches
  // nothing, not the tokens that carry no controller at all. A token whose
  // vision the GM turned off (a familiar, a mount, someone unconscious) is
  // theirs but looks through nothing.
  const myTokens = playerUserId ? tokens.filter((t) => playsToken(playerUserId, t) && t.visionEnabled !== false) : [];

  // Nobody on the map to look through: nothing is seen, so nothing is sent
  // but the player's own tokens. Lights deliberately do not help here — a
  // light is not a viewer, and a token-less player receiving every visible
  // token was a position leak.
  if (myTokens.length === 0) {
    return { seesToken: (t) => playsToken(playerUserId, t), seesPoint: () => false };
  }

  const startMs = Date.now();
  const { viewers, lits, inside, dark, darkFor } = sightScene(myTokens, tokens, walls, map, lights);
  const elapsed = Date.now() - startMs;
  if (elapsed > 50) {
    logger.warn(`[lighting] filterTokensByLighting took ${elapsed}ms for userId=${playerUserId} (${myTokens.length} tokens, ${lits.length} lights)`);
  }

  // The rule itself lives in visibilityRule.ts, shared byte for byte with the
  // client, so what is sent and what is drawn can never disagree. Walls first,
  // always: a light reveals what you could already have seen; it never sees on
  // your behalf. Then Global Illumination, darkvision, the token's own square,
  // and light.
  return {
    // A bearer is seen by its own light wherever it is in sight. Asked
    // outright, since a drag asks at each frame's position while `lits`
    // hold the light where the token stood.
    // Not in magical darkness: a torch there is smothered (visibilityRule.ts).
    // The torch of a bearer invisibility hides counts only for the viewers that perceive it (an ally's for everyone).
    seesToken: (t) => {
      if (playsToken(playerUserId, t)) return true;
      const at = tokenCentre(t, map);
      const there = darkFor(t.id, at);
      return (t.light?.enabled === true && !there?.(at) && carriedLightCounts(false, at, viewers, inside, hiddenByInvisibility(t, map.sides), there))
        || isSeenToken(at, hiddenByInvisibility(t, map.sides), viewers, lits, globalIllumination, inside, there);
    },
    seesPoint: (x, y) => viewers.some((v) => {
      const dx = v.cx - x;
      const dy = v.cy - y;
      const d = Math.hypot(dx, dy) || 1;
      return isSeenToken({ x: x + (dx / d) * 2, y: y + (dy / d) * 2 }, false, [v], lits, globalIllumination, inside, dark);
    }),
  };
}

/**
 * How well one creature makes out a place (SRD 5.1, Vision and Light): `clear`; `dim`, lightly obscured to it; `dark`, heavily
 * obscured, for want of light it can use, by magical darkness or by fog on the way; `blocked`, a wall in between, which says nothing of the light there.
 */
export type PlaceSeen = 'clear' | 'dim' | 'dark' | 'blocked';

/**
 * How ONE token, a DM's creature too, sees places on a lit map: the rule, the walls and the lights of playerSightOnLitMap, asked of
 * this viewer alone, since several are pooled. Its line of sight is worked out once and asked many times. `tokens` are those whose
 * carried lights may count. Whether its player looks through it (`visionEnabled`) is not asked.
 *
 * Darkvision is in the answer (darkness is `dim`, dim light `clear`). A place within its blindsight, or within its truesight and in
 * sight, is `clear`: the rule gives it as dim however dark it is, but neither sense is hindered by light. The viewer's own square is
 * judged as any other: that it always counts as dim on the map is for drawing where you stand.
 *
 * `tokens` holds the viewer itself, the same object: what it carries is its own. `normalInDark` is how far, in squares, it sees
 * normally in darkness, magical too (Devil's Sight); dim light stays dim to it. `ownDarkness`: the magical darkness it
 * stands in keeps it from seeing out (visibilityRule.ts darknessBlinds). `lines`: for many viewers with few places each, the straight
 * line to every place in place of the whole line of sight, which on a map of thousands of walls costs far more. The answers are the same but
 * for slivers at the edge of a shadow, where the polygon is drawn from rays past the walls' ends.
 */
export function tokenSightOnLitMap(viewer: Token, tokens: Token[], walls: unknown, map: SightFrame, lights: unknown, globalIllumination: boolean, normalInDark = 0, ownDarkness = true, lines = false): (place: RulePoint) => PlaceSeen {
  const { viewers: [own], lits, inside, dark } = sightScene([viewer], tokens, walls, map, lights, lines);
  const looking: Viewer = { ...own, selfPx: -1 };
  return (place) => {
    const away = Math.hypot(place.x - looking.cx, place.y - looking.cy);
    if (looking.blindsightPx && away <= looking.blindsightPx) return 'clear';
    if (!inside(place, looking.sight)) return 'blocked';
    // Before truesight and sight in darkness: neither sees through fog.
    if (fogHides(looking, place, dark)) return 'dark';
    if (looking.truesightPx && away <= looking.truesightPx) return 'clear';
    const tierWith = (v: Viewer) => tierAt(place, [v], lits, globalIllumination, inside, dark);
    const inDark = normalInDark > 0 && away <= normalInDark * map.gridSize;
    if (ownDarkness && !inDark && darknessBlinds(looking, place, dark)) return 'dark';
    if (inDark && tierWith({ ...looking, darkvisionPx: 0 }) === 'dark') return 'clear';
    const tier = tierWith(looking);
    return tier === 'bright' ? 'clear' : tier;
  };
}

/**
 * A wall as a member is sent it. Every wall reaches every member who may read
 * the map, since their browser works out its own sight from them, but a
 * door's lock is the GM's to reveal: anyone else is sent a locked door as a
 * closed one, which blocks sight the same way, and a secret door that is shut
 * as a plain wall.
 */
export function wallSentTo(role: string | undefined, wall: WallSegment): WallSegment {
  return role === 'GM' ? wall : playersWall(wall);
}

/** A wall as anyone but the GM is sent it: a locked door as a closed one, a secret door that is shut as a wall, and nothing of either (services/doorLocks.ts). */
function playersWall(wall: WallSegment): WallSegment {
  const { lockDc: _dc, arcaneLock: _arcane, lockPasses: _passes, lockSuppressedRounds: _knock, secret, findDc: _find, breakDc: _break, stuck: _stuck, structure: _structure, ...seen } = wall;
  if (secret && (seen.type === 'door-closed' || seen.type === 'door-locked')) return { ...seen, type: 'wall' };
  return seen.type === 'door-locked' ? { ...seen, type: 'door-closed' } : seen;
}

/** Whether two walls match in every field a member is sent. The lock's, a secret door's and the structure's fields are the GM's alone, so a player's copies have none. */
function sameWall(a: WallSegment, b: WallSegment): boolean {
  return a.id === b.id && a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2 && a.type === b.type
    && a.lockDc === b.lockDc && a.arcaneLock === b.arcaneLock && a.lockPasses === b.lockPasses && a.lockSuppressedRounds === b.lockSuppressedRounds
    && a.secret === b.secret && a.findDc === b.findDc && a.breakDc === b.breakDc && a.stuck === b.stuck
    && a.broken === b.broken && a.structure === b.structure;
}

/**
 * Whether a wall changing from `before` to `after` changes the copy anyone
 * but the GM has. A closed door locked or unlocked does not. Such a change is
 * sent to the GM alone, and players are not sent the map again for it
 * (resendSightAfterChange), since either would tell them something had just
 * been done there.
 */
export function wallChangeReachesPlayers(before: WallSegment, after: WallSegment): boolean {
  return !sameWall(playersWall(before), playersWall(after));
}

/**
 * What a member is told of one wall changing from `before` to `after`: the
 * GM `wall:updated`; anyone else the wall as they are sent it (wallSentTo),
 * and nothing when that is the wall they have already
 * (wallChangeReachesPlayers). `extra` (an operation id) rides on the event.
 */
export function wallChangeSentTo(
  role: string | undefined,
  mapId: string,
  before: WallSegment,
  after: WallSegment,
  extra: Record<string, unknown> = {}
): { event: string; data: Record<string, unknown> } | null {
  if (role !== 'GM' && !wallChangeReachesPlayers(before, after)) return null;
  return { event: 'wall:updated', data: { mapId, segment: wallSentTo(role, after), ...extra } };
}

/** A stored JSON list (a map's walls or lights), or an empty one for anything else. */
function storedList<T>(value: unknown): T[] {
  return (Array.isArray(value) ? value : []) as unknown as T[];
}

/** A map's walls as a member is sent them (wallSentTo). */
export function wallsSentTo(role: string | undefined, walls: unknown): WallSegment[] {
  const list = storedList<WallSegment>(walls);
  return role === 'GM' ? list : list.map(playersWall);
}

/** wallsSentTo for a map just read and sent, which nobody writes to: the players' list is made once for all of them. */
function wallsOfMapSentTo(role: string, walls: unknown): WallSegment[] {
  if (role === 'GM' || !Array.isArray(walls)) return wallsSentTo(role, walls);
  const made = playersWalls.get(walls) ?? wallsSentTo(role, walls);
  playersWalls.set(walls, made);
  return made;
}
const playersWalls = new WeakMap<object, WallSegment[]>();

/**
 * Whether a map's walls replaced, from the stored list `before` to `after`,
 * changes the list anyone but the GM has. It does not when every wall they
 * are sent stays as it was, in the same order, as when the Walls panel's
 * Change type locks or unlocks closed doors.
 */
export function wallListChangeReachesPlayers(before: unknown, after: unknown): boolean {
  return !sameWallList(storedList<WallSegment>(before).map(playersWall), storedList<WallSegment>(after).map(playersWall));
}

/** Whether two lists hold the same walls in the same order, in every field a member is sent. */
export const sameWallList = (a: readonly WallSegment[], b: readonly WallSegment[]): boolean =>
  a === b || (a.length === b.length && a.every((wall, i) => sameWall(wall, b[i])));

/** The same of two lists of lights. */
export const sameLightList = (a: readonly LightSource[], b: readonly LightSource[]): boolean =>
  a === b || (a.length === b.length && a.every((light, i) => sameLight(light, b[i])));

/**
 * What a member is told of a map's walls replaced, from the stored list
 * `before` to `after`: the GM `walls:replaced`; anyone else the walls as
 * they are sent them, and nothing when that is the list they have already
 * (wallListChangeReachesPlayers). `extra` (an operation id) rides on the event.
 */
export function wallsReplacedSentTo(
  role: string | undefined,
  mapId: string,
  before: unknown,
  after: unknown,
  extra: Record<string, unknown> = {}
): { event: string; data: Record<string, unknown> } | null {
  if (role !== 'GM' && !wallListChangeReachesPlayers(before, after)) return null;
  return { event: 'walls:replaced', data: { mapId, segments: wallsSentTo(role, after), ...extra } };
}

/**
 * A map's lights as a member is sent them: the GM every one, anyone else only
 * those that are on. A light that is off lights nothing anyone can see, the
 * rule `filterTokensByLighting` applies, so nobody but the GM needs to know
 * where it is.
 */
export function lightsSentTo(role: string | undefined, lights: unknown): LightSource[] {
  const list = storedList<LightSource>(lights);
  return role === 'GM' ? list : list.filter(lightReachesPlayers);
}

/**
 * Whether anyone but the GM is sent this light: only while it is on. A light
 * that is off, added, changed while it stays off, or deleted, is sent to the
 * GM alone, and players are not sent the map again for it
 * (resendSightAfterChange).
 */
export function lightReachesPlayers(light: LightSource | undefined): boolean {
  return light?.enabled === true;
}

/**
 * Whether a light changing from `before` to `after` changes the copy anyone
 * but the GM has. A light set to the values it already has changes nothing.
 */
export function lightChangeReachesPlayers(before: LightSource, after: LightSource): boolean {
  if (sameLight(before, after)) return false;
  return lightReachesPlayers(before) || lightReachesPlayers(after);
}

/** Whether two lights match in every field that shows: not in `reach`, which only a change of the map's scale reads. */
function sameLight(a: LightSource, b: LightSource): boolean {
  return a.id === b.id && a.x === b.x && a.y === b.y && a.brightRadius === b.brightRadius
    && a.dimRadius === b.dimRadius && a.color === b.color && a.enabled === b.enabled && a.flicker === b.flicker;
}

/**
 * Whether a map's lights replaced, from the stored list `before` to `after`,
 * changes the list anyone but the GM has. It does not when every light that
 * is on stays as it was, in the same order, whatever happens to those that
 * are off, as when Clear All in the Lights panel removes only lights that
 * are off.
 */
export function lightListChangeReachesPlayers(before: unknown, after: unknown): boolean {
  return !sameLightList(storedList<LightSource>(before).filter(lightReachesPlayers), storedList<LightSource>(after).filter(lightReachesPlayers));
}

/**
 * What a member is told of a map's lights replaced, from the stored list
 * `before` to `after`: the GM `lights:replaced`; anyone else the lights that
 * are on, and nothing when that is the list they have already
 * (lightListChangeReachesPlayers). `extra` (an operation id) rides on the event.
 */
export function lightsReplacedSentTo(
  role: string | undefined,
  mapId: string,
  before: unknown,
  after: unknown,
  extra: Record<string, unknown> = {}
): { event: string; data: Record<string, unknown> } | null {
  if (role !== 'GM' && !lightListChangeReachesPlayers(before, after)) return null;
  return { event: 'lights:replaced', data: { mapId, lights: lightsSentTo(role, after), ...extra } };
}

/**
 * What a member is told of one light changing from `before` to `after`: the
 * GM `light:updated`; anyone else, who has only the lights that are on, the
 * light appearing (`light:added`) when it comes on, going (`light:removed`)
 * when it goes off, `light:updated` while it stays on, and nothing while it
 * stays off. `extra` (an operation id) rides on every event.
 */
export function lightChangeSentTo(
  role: string | undefined,
  mapId: string,
  before: LightSource,
  after: LightSource,
  extra: Record<string, unknown> = {}
): { event: string; data: Record<string, unknown> } | null {
  if (role !== 'GM' && !lightChangeReachesPlayers(before, after)) return null;
  if (role === 'GM' || (lightReachesPlayers(before) && lightReachesPlayers(after))) {
    return { event: 'light:updated', data: { mapId, light: after, ...extra } };
  }
  if (lightReachesPlayers(after)) return { event: 'light:added', data: { mapId, light: after, ...extra } };
  return { event: 'light:removed', data: { mapId, lightId: after.id, ...extra } };
}

/**
 * What a member is told of the light `lightId` deleted, given the light as
 * it was (`removed`, undefined when the map had no light by that id): the GM
 * `light:removed`; anyone else only when the light was on
 * (lightReachesPlayers), since one that was off, or never there, is not a
 * light they have. `extra` (an operation id) rides on the event.
 */
export function lightRemovalSentTo(
  role: string | undefined,
  mapId: string,
  lightId: string,
  removed: LightSource | undefined,
  extra: Record<string, unknown> = {}
): { event: string; data: Record<string, unknown> } | null {
  if (role !== 'GM' && !lightReachesPlayers(removed)) return null;
  return { event: 'light:removed', data: { mapId, lightId, ...extra } };
}

/**
 * What a member is sent of a map, decided column by column. filterMapData
 * builds the map from these three lists and nothing else, so a column in none
 * of them reaches nobody; the map list and the campaign fetch select the first
 * (MAP_SELECT_SENT_TO_EVERYONE). Every column of the Map model is in exactly
 * one, and keepInStep.test.ts fails otherwise, so a column added later fails
 * the suite until someone decides who may see it and puts it in one.
 *
 * Sent to everyone, as stored: what every member needs to draw the map.
 */
export const MAP_FIELDS_SENT_TO_EVERYONE = [
  'id', 'campaignId', 'name', 'imageUrl', 'baseLayerUrl', 'width', 'height', 'gridSize', 'gridType', 'gridOffsetX', 'gridOffsetY', 'pictureWidth', 'pictureHeight', 'feetPerSquare', 'diagonalRule', 'snapTokens',
  'drawnBackground', 'gridColor', 'gridOpacity', 'gridLineWidth', 'gridLinesHidden', 'lightingEnabled', 'fogEnabled', 'globalIllumination', 'explorationEnabled', 'isTemplate', 'createdAt', 'updatedAt',
  // Every member draws it at night, so every member is sent it (a player only ever gets the table's map).
  'nightImageUrl',
  // Difficult terrain: every member's path costs count it (Mistwarden, C-p08).
  'difficultCells',
  // Every member draws the weather of the scene they are on (services/sceneWeather.ts).
  'weather',
] as const satisfies readonly (keyof MapRow)[];

/** Decided for each recipient by filterMapData; MapFieldsDecided says what each may be. */
export const MAP_FIELDS_DECIDED_PER_RECIPIENT = [
  'tokens', 'wallSegments', 'lights', 'fogData', 'spiritLayerUrl', 'annotations', 'folder', 'sortIndex', 'pinnedAt',
  'sceneConditions', 'shelteredAreas', 'travel', 'travelFrom',
] as const satisfies readonly (keyof MapRow)[];

/**
 * Never sent to a member. This describes the map members are sent
 * (filterMapData, and the selects built from the first list). Seven replies to
 * the GM alone return the stored row whole:
 * `POST /maps`, `POST /maps/import-uvtt`, `PUT /maps/:id`,
 * `POST /maps/:id/duplicate`, `POST /maps/:id/save-as-template`,
 * `POST /maps/:id/create-from-template` and `POST /maps/:id/tokens`.
 */
export const MAP_FIELDS_NEVER_SENT = [] as const satisfies readonly (keyof MapRow)[];

type MapFieldSentToEveryone = (typeof MAP_FIELDS_SENT_TO_EVERYONE)[number];
type MapFieldDecidedPerRecipient = (typeof MAP_FIELDS_DECIDED_PER_RECIPIENT)[number];

/**
 * The columns sent to everyone, as a Prisma select. The map list and the
 * campaign fetch read each map's metadata with it, leaving out its tokens,
 * walls, lights and fog, and decide the spirit layer address themselves.
 */
export const MAP_SELECT_SENT_TO_EVERYONE = Object.fromEntries(
  MAP_FIELDS_SENT_TO_EVERYONE.map((field) => [field, true])
) as { [K in MapFieldSentToEveryone]: true } satisfies Prisma.MapSelect;

/** Each field decided for a recipient, as it is sent. */
interface MapFieldsDecided {
  /** The GM's every token; anyone else's as filterTokensByRole and, on a lit map, filterTokensByLighting leave them. */
  tokens: Token[];
  /** Every wall; for anyone but the GM a locked door as a closed one (wallsSentTo). */
  wallSegments: WallSegment[];
  /** Every light for the GM; only those that are on for anyone else (lightsSentTo). */
  lights: LightSource[];
  /** The GM's alone; anyone else is sent the revealed cells by their own event. */
  fogData: MapRow['fogData'];
  /** Null for anyone who cannot see the spirit layer. */
  spiritLayerUrl: string | null;
  /** Empty for everyone: nothing reads them, and a campaign import stores whatever its archive held. */
  annotations: [];
  /** The GM's alone: a folder's name can say what is still to come. Null for anyone else. */
  folder: string | null;
  /** Its place in the GM's Scenes panel; null for anyone else. */
  sortIndex: number | null;
  /** When the GM pinned it to the top of their Scenes panel; null for anyone else. */
  pinnedAt: Date | null;
  /** The GM's as stored; anyone else's the entries shown, without the word that there are others (utils/sceneConditions.ts). */
  sceneConditions: SceneCondition[] | SceneConditionShown[];
  /** The GM's; empty for anyone else, who is sent what they see of them by weather:state (services/sceneWeather.ts). */
  shelteredAreas: ShelteredArea[];
  /** A travel map's journey: the DM's whole, for anyone else the trail alone (utils/travelMap.ts). Null on any other map. */
  travel: TravelSent | null;
  /** The travel map the scene was opened from; left out for anyone but the DM. */
  travelFrom: TravelFrom | null | undefined;
}

/** The fields decided for one recipient, every one of the list's and nothing else. */
type DecidedForRecipient = { [K in MapFieldDecidedPerRecipient]: MapFieldsDecided[K] };

/** A map as one member is sent it: the columns sent to everyone, and those decided for them. */
export type MapSent = Pick<MapRow, MapFieldSentToEveryone> & DecidedForRecipient;

function mapFieldsSentToEveryone(map: MapRow): Pick<MapRow, MapFieldSentToEveryone> {
  return Object.fromEntries(MAP_FIELDS_SENT_TO_EVERYONE.map((field) => [field, map[field]])) as Pick<MapRow, MapFieldSentToEveryone>;
}

/**
 * The campaign's time of day, read with a map wherever a player's sight is
 * worked out from it: a period may turn the map's Global light off
 * (effectiveGlobalIllumination in utils/lightsDecide.ts). Read each time,
 * never kept, so a switch counts from the next read on.
 */
export const TIME_OF_DAY_SELECT = { vibeSettings: true, currentVibe: true } as const satisfies Prisma.CampaignSelect;

/**
 * What a map's tokens and lighting are: all that decides which of its tokens
 * a member is sent. `globalIllumination` is the one in force, the time of day
 * counted (effectiveGlobalIllumination in utils/lightsDecide.ts).
 */
export type MapTokenSight = Pick<
  MapRow,
  'tokens' | 'lightingEnabled' | 'wallSegments' | 'width' | 'height' | 'gridSize' | 'gridType' | 'gridOffsetX' | 'gridOffsetY' | 'lights' | 'globalIllumination'
> & Pick<SightFrame, 'magicalDarkness' | 'heavilyObscured' | 'sides'>;

/**
 * The tokens of a map one member is sent: those the role filter keeps for
 * them, and on a lit map, for anyone but the GM, those in their sight. A
 * spectator has no viewpoint (`viewerIdFor`), so a lit map sends them
 * nothing, like a player with no token on it. The map's own copy
 * (filterMapData) and anything that names what the map sends, such as the
 * initiative order's characters, ask this.
 */
export function tokensSentTo(
  cover: FogCover,
  map: MapTokenSight,
  userRole: string,
  spiritVisible: boolean,
  userId: string | undefined,
  /** As filterTokensByRole's. */
  sheetIdSent: SheetIdSent = NO_SHEET_IDS
): Token[] {
  return tokensSentUnder([cover], map, userRole, spiritVisible, userId, sheetIdSent)[0];
}

/**
 * tokensSentTo for one map under several states of its fog, a member's sight worked out once for each set of tokens it depends on.
 * What sightScene reads of the token list, all of it: the member's own (never covered), those that carry a light, and those an area
 * of darkness or fog follows, which counts only for who has its bearer. Walls, doors, map lights and the lights of areas come from the
 * map; the plane is judged by the role filter, the same under each; height plays no part. Anything new it reads belongs in the key.
 */
export function tokensSentUnder(
  covers: readonly FogCover[],
  map: MapTokenSight,
  userRole: string,
  spiritVisible: boolean,
  userId: string | undefined,
  sheetIdSent: SheetIdSent = NO_SHEET_IDS
): Token[][] {
  const forRole = covers.map((cover) => filterTokensByRole(cover, map.tokens, userRole, spiritVisible, userId, sheetIdSent, map.sides));
  if (userRole === 'GM' || !map.lightingEnabled || !userId) return forRole;
  const viewer = viewerIdFor(userRole, userId);
  const sights = new Map<string, PlayerSight>();
  const followed = new Set([...(map.magicalDarkness ?? []), ...(map.heavilyObscured ?? [])].flatMap((a) => (a.follows ? [a.follows] : [])));
  return forRole.map((tokens) => {
    const key = JSON.stringify(tokens.filter((t) => t.light?.enabled === true || followed.has(t.id)).map((t) => t.id));
    const sight = sights.get(key) ?? playerSightOnLitMap(tokens, viewer, map.wallSegments, map, map.lights, map.globalIllumination);
    sights.set(key, sight);
    return inSight(tokens, sight);
  });
}

/**
 * A map as one member is sent it, built from the lists above: the columns
 * everyone is sent as stored, then each one decided for this recipient.
 *
 * - CRITICAL: Never send spirit layer data to non-privileged users
 *
 * @param mapData - The stored map row, read whole
 * @param userRole - The user's campaign role
 * @param spiritVisible - Whether the spirit layer is visible to this user
 * @returns The map safe to send to this user
 */
export function filterMapData(
  cover: FogCover,
  mapData: MapRow & Pick<SightFrame, 'sides'>,
  userRole: string,
  spiritVisible: boolean,
  /**
   * Who is asking. Required — pass `undefined` deliberately if there is
   * genuinely no user, never by leaving it off.
   *
   * This gates the dynamic lighting filter below, and while it was optional one
   * of the three call sites simply omitted it: the REST map fetch handed a
   * player every token on a lit map, silently, because a missing argument reads
   * exactly like "this user has no lighting restrictions".
   */
  userId: string | undefined,
  /**
   * The map's Global light as it applies now: effectiveGlobalIllumination
   * (utils/lightsDecide.ts) of the stored flag and the campaign's time of
   * day, read with the map. Which tokens are sent goes by it; the map is
   * still sent with its stored flag, so the GM's setting is never written
   * back as the period's. Required, for the reason `userId` is.
   */
  globalLightNow: boolean,
  /** Whose sheets' ids the tokens may carry (services/sheetHp.ts sheetIdsSentTo); left out, none. */
  sheetIdSent: SheetIdSent = NO_SHEET_IDS
): MapSent {
  const decided: DecidedForRecipient = {
    tokens: tokensSentTo(cover, { ...mapData, globalIllumination: globalLightNow }, userRole, spiritVisible, userId, sheetIdSent),
    // Remove spirit layer URL if user shouldn't see it
    spiritLayerUrl: (userRole === 'GM' || spiritVisible) ? mapData.spiritLayerUrl : null,
    // Wall segments are sent to all roles (players need them for visibility
    // rendering), a locked door to anyone but the GM as a closed one
    wallSegments: wallsOfMapSentTo(userRole, mapData.wallSegments),
    // Light sources that are on are sent to all roles (players need them for
    // visibility rendering); the GM also gets those that are off
    lights: lightsSentTo(userRole, mapData.lights),
    // Fog data is GM-only (full state); players receive derived revealed-cells via WebSocket
    fogData: userRole === 'GM' ? mapData.fogData : null,
    annotations: [],
    folder: userRole === 'GM' ? mapData.folder : null,
    sortIndex: userRole === 'GM' ? mapData.sortIndex : null,
    pinnedAt: userRole === 'GM' ? mapData.pinnedAt : null,
    sceneConditions: sceneConditionsSentTo(userRole, mapData.sceneConditions),
    shelteredAreas: userRole === 'GM' ? readShelteredAreas(mapData.shelteredAreas) : [],
    travel: travelSentTo(userRole, mapData.travel, (Array.isArray(mapData.tokens) ? mapData.tokens : []) as unknown as Token[]),
    travelFrom: userRole === 'GM' ? readTravelFrom(mapData.travelFrom) : undefined,
  };
  return { ...mapFieldsSentToEveryone(mapData), ...decided };
}
