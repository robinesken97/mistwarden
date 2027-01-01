// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
/**
 * The size of a map, checked the same way on every path that stores one:
 * creating and editing a map, importing a Universal VTT file, and importing
 * a campaign archive.
 *
 * Each path used to keep its own rule. The map routes accepted any whole
 * number up to 2^31-1, and fog of war is one cell per grid square, so a
 * 50,000 by 50,000 map with fog on allocated an array of 2.5 billion entries
 * and took the server down for everyone. The limits are in ./mapLimits.ts,
 * which the map dialogs share.
 */

import { z } from 'zod';
import { MAP_LIMITS, MAX_COORDINATE, MAX_FOG_CELLS } from './mapLimits';
import { ABILITY_KEYS } from '../utils/rules/fifthEdition';
import { GRID_TYPES } from '../utils/tokenCentre';
import { FolderPlaceSchema } from './folders';

export { MAP_LIMITS, MAX_COORDINATE, MAX_FOG_CELLS };

/** How many scenes a campaign's GM can pin to the top of the Scenes panel. */
export const MAX_PINNED_SCENES = 6;

const between = (what: string, min: number, max: number, unit: string) =>
  `${what} must be a whole number from ${min} to ${max}${unit}`;

/** A map's width or height, in grid squares. */
export const MapSideSchema = (what: 'Map width' | 'Map height') =>
  z
    .number(between(what, MAP_LIMITS.minSide, MAP_LIMITS.maxSide, ' squares'))
    .int(between(what, MAP_LIMITS.minSide, MAP_LIMITS.maxSide, ' squares'))
    .min(MAP_LIMITS.minSide, between(what, MAP_LIMITS.minSide, MAP_LIMITS.maxSide, ' squares'))
    .max(MAP_LIMITS.maxSide, between(what, MAP_LIMITS.minSide, MAP_LIMITS.maxSide, ' squares'));

const GRID_SIZE_MESSAGE = `Grid size must be a number from ${MAP_LIMITS.minGridSize} to ${MAP_LIMITS.maxGridSize} pixels`;
/**
 * Pixels between neighbouring cell centres. Not necessarily whole: a
 * picture's grid detected at 70.4 pixels a square lies on it only at 70.4.
 */
export const GridSizeSchema = z
  .number(GRID_SIZE_MESSAGE)
  .finite(GRID_SIZE_MESSAGE)
  .min(MAP_LIMITS.minGridSize, GRID_SIZE_MESSAGE)
  .max(MAP_LIMITS.maxGridSize, GRID_SIZE_MESSAGE);

/** A map's grid: squares, or hexes with a point or a flat side at the top (utils/tokenCentre.ts). */
export const GridTypeSchema = z.enum(GRID_TYPES, {
  error: 'gridType must be "square", "hexPointy" or "hexFlat"',
});

const GRID_OFFSET_MESSAGE = `Grid offset must be a number from -${MAP_LIMITS.maxGridOffset} to ${MAP_LIMITS.maxGridOffset} pixels`;
/** Where the grid starts, in map pixels from the frame's corner, on one axis. */
export const GridOffsetSchema = z
  .number(GRID_OFFSET_MESSAGE)
  .finite(GRID_OFFSET_MESSAGE)
  .min(-MAP_LIMITS.maxGridOffset, GRID_OFFSET_MESSAGE)
  .max(MAP_LIMITS.maxGridOffset, GRID_OFFSET_MESSAGE);

const PICTURE_SIDE_MESSAGE = `The picture's width and height must be numbers from 1 to ${MAX_COORDINATE} pixels, both or neither`;
/**
 * One side of the picture's size in map pixels (Map.pictureWidth and
 * pictureHeight): the picture laid from the frame's corner, not stretched.
 */
export const PictureSideSchema = z
  .number(PICTURE_SIDE_MESSAGE)
  .finite(PICTURE_SIDE_MESSAGE)
  .min(1, PICTURE_SIDE_MESSAGE)
  .max(MAX_COORDINATE, PICTURE_SIDE_MESSAGE);

const FEET_MESSAGE = between('Feet per square', MAP_LIMITS.minFeetPerSquare, MAP_LIMITS.maxFeetPerSquare, '');
/** Feet per grid square. */
export const FeetPerSquareSchema = z
  .number(FEET_MESSAGE)
  .int(FEET_MESSAGE)
  .min(MAP_LIMITS.minFeetPerSquare, FEET_MESSAGE)
  .max(MAP_LIMITS.maxFeetPerSquare, FEET_MESSAGE);

/** The colour a map drawn in the app was made in, as #rrggbb. */
export const DrawnBackgroundSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

// ── How the grid is drawn, the same for everyone at the table ──────────────

/** The grid's colour, as #rrggbb: black (#000000) and white (#ffffff) are the two the map controls offered per device. */
export const GridColorSchema = z.string('gridColor must be a colour as #rrggbb').regex(/^#[0-9a-fA-F]{6}$/, 'gridColor must be a colour as #rrggbb');

const GRID_OPACITY_MESSAGE = `gridOpacity must be a number from ${MAP_LIMITS.minGridOpacity} to ${MAP_LIMITS.maxGridOpacity}`;
export const GridOpacitySchema = z
  .number(GRID_OPACITY_MESSAGE)
  .finite(GRID_OPACITY_MESSAGE)
  .min(MAP_LIMITS.minGridOpacity, GRID_OPACITY_MESSAGE)
  .max(MAP_LIMITS.maxGridOpacity, GRID_OPACITY_MESSAGE);

const GRID_LINE_WIDTH_MESSAGE = `gridLineWidth must be ${MAP_LIMITS.minGridLineWidth} (thin), 2 (medium) or ${MAP_LIMITS.maxGridLineWidth} (thick)`;
/** On-screen pixels, whatever the zoom. */
export const GridLineWidthSchema = z
  .number(GRID_LINE_WIDTH_MESSAGE)
  .int(GRID_LINE_WIDTH_MESSAGE)
  .min(MAP_LIMITS.minGridLineWidth, GRID_LINE_WIDTH_MESSAGE)
  .max(MAP_LIMITS.maxGridLineWidth, GRID_LINE_WIDTH_MESSAGE);

/**
 * What a map name over MAP_LIMITS.maxNameLength answers, on every path that
 * names a map. A campaign archive import shortens one instead.
 */
export const MAP_NAME_TOO_LONG_MESSAGE = `A map name can be at most ${MAP_LIMITS.maxNameLength} characters.`;

/**
 * What POST /maps/:id/duplicate takes: a name for the copy (else
 * "<name> (copy)"), and whether it takes the tokens, the fog and the
 * drawings, each yes unless sent as false.
 */
export const DuplicateMapSchema = z
  .object({
    name: z
      .string('name must be a string')
      .trim()
      .min(1, 'Map name must be a non-empty string')
      .max(MAP_LIMITS.maxNameLength, MAP_NAME_TOO_LONG_MESSAGE)
      .optional(),
    tokens: z.boolean('tokens must be a boolean').default(true),
    fog: z.boolean('fog must be a boolean').default(true),
    drawings: z.boolean('drawings must be a boolean').default(true),
    // The copy's folder (the source's by default) and place there.
    ...FolderPlaceSchema.shape,
  })
  .strict();

/** What the map routes answer for a picture or spirit layer that is not an asset uploaded as a map picture. */
export const MAP_IMAGE_NOT_A_MAP_PICTURE_MESSAGE = 'The map image must be a map picture from the asset library.';
export const SPIRIT_LAYER_NOT_A_MAP_PICTURE_MESSAGE = 'The spirit layer image must be a map picture from the asset library.';
export const NIGHT_PICTURE_NOT_A_MAP_PICTURE_MESSAGE = 'The night picture must be a map picture from the asset library.';

/** Width, height and grid size together, as every path that stores a map has them. */
export const MapDimensionsSchema = z.object({
  width: MapSideSchema('Map width'),
  height: MapSideSchema('Map height'),
  gridSize: GridSizeSchema,
});

/** The first problem with a value sent for one of a map's dimensions, or null. */
export function dimensionProblem(schema: z.ZodType, value: unknown): string | null {
  const parsed = schema.safeParse(value);
  return parsed.success ? null : (parsed.error.issues[0]?.message ?? 'Invalid map size');
}

/**
 * The picture's size as the map routes take it: both sides, or both null for
 * the picture stretched across the frame. One alone is refused. Null when fine.
 */
export function pictureSizeProblem(width: unknown, height: unknown): string | null {
  if (width === undefined && height === undefined) return null;
  if (width === null && height === null) return null;
  return dimensionProblem(PictureSideSchema, width) ?? dimensionProblem(PictureSideSchema, height);
}

// ── Where walls and lights may be ───────────────────────────────────────────

const COORDINATE_MESSAGE = `Coordinates must be within ${MAX_COORDINATE.toLocaleString('en-US')} pixels of the map's corner`;
/**
 * A wall end's or a light's x or y, in map pixels, within MAX_COORDINATE
 * (./mapLimits.ts) of the map's corner.
 *
 * Coordinates had no bound at all. Sight on a map with more than 200 walls
 * walks a grid over every wall's extent, so one wall reaching ten million
 * pixels froze the server for every table.
 */
export const CoordinateSchema = z
  .number()
  .finite()
  .min(-MAX_COORDINATE, COORDINATE_MESSAGE)
  .max(MAX_COORDINATE, COORDINATE_MESSAGE);

/**
 * How far outside a map its walls and lights may reach, in its own grid
 * squares: as far as the largest map is wide. Generous on purpose. A
 * Universal VTT export can carry walls well past its picture, and a GM can
 * draw past the edge; this only refuses geometry nowhere near the map.
 */
export const GEOMETRY_MARGIN_SQUARES = MAP_LIMITS.maxSide;

export const WALL_OUTSIDE_MAP_MESSAGE =
  `A wall reaches too far outside the map. Walls can extend up to ${GEOMETRY_MARGIN_SQUARES} squares past its edges.`;
export const LIGHT_OUTSIDE_MAP_MESSAGE =
  `A light is too far outside the map. Lights can be placed up to ${GEOMETRY_MARGIN_SQUARES} squares past its edges.`;

export interface MapExtent { width: number; height: number; gridSize: number }

/**
 * The columns that place a map's cells in its frame (utils/tokenCentre.ts
 * GridFrame), as a Prisma select: a read that places tokens takes all six,
 * so a hex map is never judged as squares.
 */
export const GRID_FRAME_SELECT = {
  width: true, height: true, gridSize: true, gridType: true, gridOffsetX: true, gridOffsetY: true,
} as const;
interface WallLike { id: string; x1: number; y1: number; x2: number; y2: number }
interface LightLike { id: string; x: number; y: number }

/** The box, in map pixels, that a map's walls and lights must lie in. */
export function geometryRegion(map: MapExtent): { minX: number; minY: number; maxX: number; maxY: number } {
  const margin = GEOMETRY_MARGIN_SQUARES * map.gridSize;
  return {
    minX: Math.max(-MAX_COORDINATE, -margin),
    minY: Math.max(-MAX_COORDINATE, -margin),
    maxX: Math.min(MAX_COORDINATE, map.width * map.gridSize + margin),
    maxY: Math.min(MAX_COORDINATE, map.height * map.gridSize + margin),
  };
}

function pointInRegion(x: number, y: number, r: ReturnType<typeof geometryRegion>): boolean {
  return x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY;
}

/** Whether both ends of a wall lie in the region its map's walls may reach. */
export function wallWithinMap(wall: WallLike, map: MapExtent): boolean {
  const region = geometryRegion(map);
  return pointInRegion(wall.x1, wall.y1, region) && pointInRegion(wall.x2, wall.y2, region);
}

/** Whether a light lies in the region its map's lights may reach. */
export function lightWithinMap(light: LightLike, map: MapExtent): boolean {
  return pointInRegion(light.x, light.y, geometryRegion(map));
}

const wallKey = (w: WallLike) => `${w.id}|${w.x1}|${w.y1}|${w.x2}|${w.y2}`;
const lightKey = (l: LightLike) => `${l.id}|${l.x}|${l.y}`;

/**
 * The first wall that lies outside the map's region, or undefined. A wall
 * that is already stored, unchanged, is let through: one put there before
 * this bound existed must not stop the GM saving the rest of the list.
 */
export function wallOutsideMap(walls: WallLike[], map: MapExtent, stored: unknown = []): WallLike | undefined {
  const region = geometryRegion(map);
  const kept = new Set((Array.isArray(stored) ? (stored as WallLike[]) : []).map(wallKey));
  return walls.find((w) =>
    !(pointInRegion(w.x1, w.y1, region) && pointInRegion(w.x2, w.y2, region)) && !kept.has(wallKey(w))
  );
}

/** The first light outside the map's region, or undefined; as wallOutsideMap. */
export function lightOutsideMap(lights: LightLike[], map: MapExtent, stored: unknown = []): LightLike | undefined {
  const region = geometryRegion(map);
  const kept = new Set((Array.isArray(stored) ? (stored as LightLike[]) : []).map(lightKey));
  return lights.find((l) => !pointInRegion(l.x, l.y, region) && !kept.has(lightKey(l)));
}

// ── Tokens on a map ─────────────────────────────────────────────────────────

/**
 * What adding tokens past MAP_LIMITS.maxTokens answers. A map's tokens are
 * one JSON column that every token write, drag and map fetch reads whole, so
 * the count bounds what each of those costs.
 */
export function tooManyTokensMessage(count: number): string {
  return `A map can hold ${MAP_LIMITS.maxTokens.toLocaleString('en-US')} tokens, and this would make ${count.toLocaleString('en-US')}. ` +
    'Remove some from the map first, or put them on another map.';
}

// ── The scene's conditions (Mistwarden, 2026-12-26) ──

/**
 * What a condition of the scene does: disadvantage on ranged attacks, on Perception checks by sight or by hearing, and heat
 * that doubles the water a day of travel asks (services/travelDay.ts). Optional scene rules: a strong wind hinders
 * shots and hearing (utils/sceneConditions.ts), extreme heat and extreme cold ask a save every hour
 * (services/sceneSaves.ts), and at high altitude an hour of travel counts as two toward a forced march.
 */
export const SCENE_EFFECTS = ['rangedDisadvantage', 'sightPerceptionDisadvantage', 'hearingPerceptionDisadvantage', 'hotWeather', 'strongWind', 'extremeHeat', 'extremeCold', 'highAltitude'] as const;
/** The effects that ask their own save every hour. */
export const SCENE_HAZARDS = ['extremeHeat', 'extremeCold'] as const;
export type SceneHazard = (typeof SCENE_HAZARDS)[number];
export type SceneEffect = (typeof SCENE_EFFECTS)[number];
export const MAX_SCENE_CONDITIONS = 5;
const SCENE_LABEL_MAX = 60;

/** A save a condition asks for every so many minutes (services/sceneSaves.ts): the numbers are the DM's own. */
const SceneSaveSchema = z.object({
  ability: z.enum(ABILITY_KEYS, { error: 'the ability of a save is str, dex, con, int, wis or cha' }),
  dc: z.int('the DC of a save is a whole number from 1 to 30').min(1, 'the DC of a save is a whole number from 1 to 30').max(30, 'the DC of a save is a whole number from 1 to 30'),
  everyMinutes: z.int('a save comes every 1 to 1440 minutes').min(1, 'a save comes every 1 to 1440 minutes').max(1440, 'a save comes every 1 to 1440 minutes'),
}, { error: 'a save is { ability, dc, everyMinutes }' }).strict();

const SceneConditionSchema = z.object({
  id: z.string({ error: 'each needs an id' }).min(1, 'each needs an id').max(64, 'an id is at most 64 characters'),
  label: z.string({ error: 'each needs a label' }).trim().min(1, 'each needs a label').max(SCENE_LABEL_MAX, `a label is at most ${SCENE_LABEL_MAX} characters`),
  /** False: the DM's alone. */
  shown: z.boolean({ error: 'shown must be true or false' }),
  effects: z.array(z.enum(SCENE_EFFECTS, { error: `an effect is one of ${SCENE_EFFECTS.join(', ')}` }), { error: 'effects must be a list' })
    .refine((list) => new Set(list).size === list.length, 'an effect is named once'),
  save: SceneSaveSchema.optional(),
  /** Minutes since its last save, the server's own count: one sent is ignored (utils/sceneConditions.ts keptMinutes), whatever it is. */
  passedMinutes: z.int().min(0).optional().catch(undefined),
}, { error: 'each is { id, label, shown, effects, save? }' }).strict()
  .refine((c) => SCENE_HAZARDS.filter((h) => c.effects.includes(h)).length <= 1, 'extreme heat and extreme cold are two conditions')
  .refine((c) => !c.save || !SCENE_HAZARDS.some((h) => c.effects.includes(h)), 'extreme heat and cold ask their own save: add another condition for yours');
export type SceneCondition = z.infer<typeof SceneConditionSchema>;

/** `Map.sceneConditions`, the whole list as the DM sets it. */
export const SceneConditionsSchema = z.array(SceneConditionSchema, { error: 'must be a list' }).max(MAX_SCENE_CONDITIONS, `at most ${MAX_SCENE_CONDITIONS} on one map`)
  .refine((list) => new Set(list.map((c) => c.id)).size === list.length, 'each id is used once');
