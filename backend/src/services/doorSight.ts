// Moved out of websocket/handlers/walls.ts for Mistwarden on 2027-01-02.
/** Whether a player sees a door or a wall: the one rule their toggle (`wall:update`), `door.try` and an attack on it answer by. */

import { prisma } from '../config/database';
import type { FogState, WallSegment } from '../types/walls';
import { doorBesideRevealed } from '../utils/doorFog';
import { effectiveGlobalIllumination } from '../utils/lightsDecide';
import { filterTokensByRole, getSpiritVisibility, playerSightOnLitMap, TIME_OF_DAY_SELECT, viewerIdFor, type PlayerSight } from '../utils/spirit-layer';
import { squareOrigin } from '../utils/tokenCentre';
import { GRID_FRAME_SELECT } from '../validators/maps';
import { FogTooLargeError, loadFogState } from '../websocket/shared';
import { withMagicalDarkness } from './areaZones';
import { fogCoverOf, FOG_SELECT } from './fogCover';
import { canReadMap } from './permissions';

/** What is read of a map to check a wall of it: whose it is, and its extent. */
export const EXTENT = { campaignId: true, ...GRID_FRAME_SELECT } as const;

/**
 * Whether a door on a map with manual fog is beside a revealed square
 * (utils/doorFog.ts). A map too large for fog has none revealed: its players
 * are sent no revealed squares, so their whole screen is covered.
 */
function doorBesideRevealedFog(
  door: WallSegment,
  map: { width: number; height: number; gridSize: number; gridOffsetX: number; gridOffsetY: number; fogData: unknown }
): boolean {
  let fog: FogState;
  try {
    fog = loadFogState(map, map.fogData as FogState | null);
  } catch (error) {
    if (error instanceof FogTooLargeError) return false;
    throw error;
  }
  const origin = squareOrigin(map);
  return doorBesideRevealed(door, { ...fog, originX: origin.x, originY: origin.y }, (cell) => fog.revealed[cell] === true);
}

/** Whether a player sees a door, given their sight of a lit map (doorSightFor): the rule their toggle answers by. */
export function seesDoor(door: WallSegment, map: Parameters<typeof doorBesideRevealedFog>[1] & { lightingEnabled: boolean; fogEnabled: boolean }, sight: PlayerSight | null): boolean {
  // On a lit map one of their tokens sees it, by the rule the map shows doors by; with no sight worked out, no door is seen yet.
  if (map.lightingEnabled && !(sight?.seesPoint((door.x1 + door.x2) / 2, (door.y1 + door.y2) / 2) ?? false)) return false;
  // Under manual fog, only a door beside a revealed square: one wholly under fog is covered on their screen.
  return !map.fogEnabled || doorBesideRevealedFog(door, map);
}

/**
 * What a player's tokens can see of a lit map, for which doors they may open
 * or close: null on a map without dynamic lighting, where every door is
 * theirs to try, and on one they may not read, which the toggle then refuses.
 * Read without the map's lock: it reads the player's plane, which is a
 * database read of its own, and casts rays from each of their tokens, and a
 * player can send forty toggles a second.
 */
export async function doorSightFor(
  mapId: string,
  campaignId: string,
  role: string | undefined,
  userId: string
): Promise<PlayerSight | null> {
  const map = await prisma.map.findUnique({
    where: { id: mapId },
    select: {
      ...EXTENT, ...FOG_SELECT, id: true, feetPerSquare: true, wallSegments: true, tokens: true, lightingEnabled: true, lights: true, globalIllumination: true,
      campaign: { select: { currentMapId: true, ...TIME_OF_DAY_SELECT } },
    },
  });
  if (!map || map.campaignId !== campaignId || !map.lightingEnabled) return null;
  if (!canReadMap(role, mapId, map.campaign.currentMapId)) return null;
  const [spiritVisible, cover] = await Promise.all([getSpiritVisibility(campaignId, userId), fogCoverOf(campaignId, map)]);
  const sightMap = await withMagicalDarkness(map);
  return playerSightOnLitMap(
    filterTokensByRole(cover, map.tokens, role ?? 'PLAYER', spiritVisible, userId, undefined, sightMap.sides), viewerIdFor(role, userId), map.wallSegments,
    sightMap, map.lights, effectiveGlobalIllumination(map.globalIllumination, map.campaign)
  );
}

/** seesDoor asked anew, for who attacks a door or a wall piece: the DM sees every one. */
export async function seesWall({ campaignId, userId, role }: { campaignId: string; userId: string; role: string | undefined }, mapId: string, wall: WallSegment): Promise<boolean> {
  if (role === 'GM') return true;
  const sight = await doorSightFor(mapId, campaignId, role, userId);
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: { ...EXTENT, ...FOG_SELECT, lightingEnabled: true } });
  return !!map && seesDoor(wall, map, sight);
}
