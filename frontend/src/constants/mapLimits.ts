/**
 * The limits on a map's size and on what it holds.
 *
 * The server enforces them and the map dialogs offer nothing outside them.
 * This file exists twice, as backend/src/validators/mapLimits.ts and
 * frontend/src/constants/mapLimits.ts, and a test keeps the two copies
 * identical, so the dialogs never offer a size the server refuses.
 */
export const MAP_LIMITS = {
  /** Width and height, in grid squares. */
  minSide: 1,
  maxSide: 500,
  /** Grid size: pixels between neighbouring cell centres, not necessarily whole. */
  minGridSize: 10,
  maxGridSize: 500,
  /** How far the grid may start from the map's corner, in pixels, either way. */
  maxGridOffset: 500,
  /** Feet per grid square. */
  minFeetPerSquare: 1,
  /** 30 miles: a travel map's square or hex. */
  maxFeetPerSquare: 158400,
  /** The most on a battle map. A map over it is a travel map: no second setting that could say otherwise. */
  maxBattleFeetPerSquare: 100,
  /** Tokens on one map. */
  maxTokens: 1000,
  /** Wall segments on one map, doors and windows included. */
  maxWallSegments: 5000,
  /** Light sources on one map. */
  maxLightSources: 200,
  /** Characters in a map's name. */
  maxNameLength: 200,
  /** How opaque the grid is drawn, from faint to solid. */
  minGridOpacity: 0.1,
  maxGridOpacity: 1,
  /** The grid's line width on screen, in pixels: 1 thin, 2 medium, 3 thick. */
  minGridLineWidth: 1,
  maxGridLineWidth: 3,
} as const;

/**
 * What a wall or light past the map's cap answers, from a whole list and
 * from an add, over the socket and the REST routes alike; the map's wall
 * and light tools say the same before they send one.
 */
export const TOO_MANY_WALLS_MESSAGE = `Maximum ${MAP_LIMITS.maxWallSegments} wall segments per map`;
export const TOO_MANY_LIGHTS_MESSAGE = `Maximum ${MAP_LIMITS.maxLightSources} light sources per map`;

/**
 * The most fog cells one map may have: one per grid square of the largest
 * map, 500 by 500. Fog is stored as one entry per cell, explored areas as
 * bits per cell, so this bounds what loading either can allocate.
 */
export const MAX_FOG_CELLS = MAP_LIMITS.maxSide * MAP_LIMITS.maxSide;

/** The most numbers one report of what a player's vision covered may hold, two a run (utils/exploredParts.ts). */
export const MAX_EXPLORATION_REPORT_NUMBERS = 20000;

/**
 * The most bytes one live-table message may hold, as the server reads it.
 * A longer one never reaches its handler, so a fog operation or a report of
 * explored ground that would be longer is sent in parts.
 */
export const MAX_SOCKET_MESSAGE_BYTES = 1000000;

/**
 * The furthest any wall end or light may be from the map's corner, in
 * pixels, either way: the far side of the largest map at the largest grid
 * size (500 squares of 500 pixels).
 */
export const MAX_COORDINATE = MAP_LIMITS.maxSide * MAP_LIMITS.maxGridSize;
