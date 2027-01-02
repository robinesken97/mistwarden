import { z } from 'zod';
import { CoordinateSchema } from './maps';
import { MAP_LIMITS, MAX_EXPLORATION_REPORT_NUMBERS, MAX_FOG_CELLS, TOO_MANY_WALLS_MESSAGE, TOO_MANY_LIGHTS_MESSAGE } from './mapLimits';
import { byHandFields } from './typedRoll';
import { OBJECT_ARMOR_CLASS, type ObjectSubstance } from '../utils/rules/worldRules';
import { combatAttackFields } from './combatEvent';
import { HitPartsSchema } from './effects';
import { MAX_EXPLORED_PARTS } from '../utils/exploredParts';

/** A door lock's limits: a DC as a save DC's, the creatures an Arcane Lock names, Knock's 10 minutes in rounds. */
export const DOOR_LOCK_LIMITS = { minDc: 1, maxDc: 30, maxPasses: 20, knockRounds: 100 } as const;

/** What an add answers when the id it names is already on the map. */
export const DUPLICATE_WALL_ID_MESSAGE = 'A wall segment with that id is already on this map';
export const DUPLICATE_LIGHT_ID_MESSAGE = 'A light source with that id is already on this map';

const WALL_TYPES = ['wall', 'door-closed', 'door-open', 'door-locked', 'window'] as const;

export const WallSegmentSchema = z.object({
  id: z.string().uuid(),
  // Bounded (validators/maps.ts); where on the map is the route's check.
  x1: CoordinateSchema,
  y1: CoordinateSchema,
  x2: CoordinateSchema,
  y2: CoordinateSchema,
  type: z.enum(WALL_TYPES),
  // A door's lock (services/doorLocks.ts): read on doors only.
  lockDc: z.number().int().min(DOOR_LOCK_LIMITS.minDc).max(DOOR_LOCK_LIMITS.maxDc).optional(),
  arcaneLock: z.boolean().optional(),
  lockPasses: z.array(z.string().min(1).max(100)).max(DOOR_LOCK_LIMITS.maxPasses).optional(),
  lockSuppressedRounds: z.number().int().min(1).max(DOOR_LOCK_LIMITS.knockRounds).optional(),
  // A secret door and the DCs to find and to force a door: absent, never false.
  secret: z.literal(true).optional(),
  findDc: z.number().int().min(DOOR_LOCK_LIMITS.minDc).max(DOOR_LOCK_LIMITS.maxDc).optional(),
  breakDc: z.number().int().min(DOOR_LOCK_LIMITS.minDc).max(DOOR_LOCK_LIMITS.maxDc).optional(),
  stuck: z.literal(true).optional(),
  // What it is made of and its hit points (services/structures.ts), and whether they are gone.
  structure: z.strictObject({
    substance: z.enum(Object.keys(OBJECT_ARMOR_CLASS) as [ObjectSubstance, ...ObjectSubstance[]]),
    hp: z.strictObject({ current: z.number().int().min(0).max(99_999), max: z.number().int().min(1).max(99_999) }).refine((hp) => hp.current <= hp.max, { error: 'The hit points are not above their maximum' }),
    ac: z.number().int().min(1).max(50).optional(),
    damageThreshold: z.number().int().min(0).max(100).optional(),
    was: z.enum(WALL_TYPES).optional(),
  }).optional(),
  broken: z.literal(true).optional(),
});

/** `door.knock`: Knock cast on one door of a map (services/doorLocks.ts). */
export const DoorKnockSchema = z.object({ mapId: z.uuid({ error: 'Map not found' }), doorId: z.uuid({ error: 'Wall segment not found' }) }, { error: 'Map not found' });

/** `wall.damage`: the DM's damage to a door or wall piece (services/structures.ts), or `strikeId`, a hit that waits for them (`wall.struck`), put on. */
export const WallDamageSchema = z.object({
  mapId: z.uuid({ error: 'Map not found' }), wallId: z.uuid({ error: 'Wall segment not found' }), parts: HitPartsSchema.optional(), strikeId: z.uuid().optional(),
}, { error: 'Map not found' }).strict().refine((d) => d.parts || d.strikeId, { error: 'Say how much damage it takes' });
/** `wall.dismiss`: a hit that waits for the DM let go. */
export const WallDismissSchema = z.object({ strikeId: z.uuid({ error: 'That hit is over' }) }, { error: 'That hit is over' }).strict();
/** `wall.attack`: a creature's attack on a door or wall piece: an attack of `combat.request` with `wallId` in place of its target. No spell, no reaction. */
export const WallAttackSchema = combatAttackFields.omit({ targetTokenId: true, spell: true, casting: true, groupId: true, goesOn: true, castFrom: true, reaction: true, sweep: true, cover: true }).extend({ wallId: z.uuid({ error: 'Wall segment not found' }) }).strict();
export type WallAttack = z.infer<typeof WallAttackSchema>;
/** `wall.attack.damage`: what the dice of a hit showed, one total for each part with dice, its d20 typed before (`strikeId`). */
export const WallAttackDamageSchema = z.object({ strikeId: z.uuid({ error: 'That hit is over' }), typed: z.array(z.number().int().min(-10_000).max(10_000)).min(1).max(8) }).strict();

/** `door.try`: a locked door of the current map forced or picked (services/doorTry.ts), with real dice where `typed` is the total thrown; `ask` only answers what would be rolled. */
export const DoorTrySchema = z.object({
  doorId: z.uuid({ error: 'Wall segment not found' }),
  how: z.enum(['force', 'pick'], { error: 'A door is forced or picked' }),
  requestId: z.string().min(1).max(100).optional(),
  ...byHandFields,
}, { error: 'Wall segment not found' }).strict();
export type DoorTry = z.infer<typeof DoorTrySchema>;

/**
 * Ids are unique within a map's list: an edit, a delete and sight all find a
 * wall or light by id, and two sharing one were each handled as the other.
 */
function refuseRepeatedIds(what: 'wall segments' | 'light sources') {
  return (items: Array<{ id: string }>, ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    items.forEach((item, i) => {
      if (seen.has(item.id)) {
        ctx.addIssue({ code: 'custom', message: `Two ${what} have the same id (${item.id})`, path: [i, 'id'] });
      }
      seen.add(item.id);
    });
  };
}

/** Most wall segments, doors included, one map holds. */
export const MAX_WALL_SEGMENTS = MAP_LIMITS.maxWallSegments;
/** Most light sources one map holds. */
export const MAX_LIGHT_SOURCES = MAP_LIMITS.maxLightSources;

// What a wall or light past the map's cap answers (validators/mapLimits.ts).
export { TOO_MANY_WALLS_MESSAGE, TOO_MANY_LIGHTS_MESSAGE };

export const WallSegmentsArraySchema = z
  .array(WallSegmentSchema)
  .max(MAX_WALL_SEGMENTS, TOO_MANY_WALLS_MESSAGE)
  .superRefine(refuseRepeatedIds('wall segments'));

// ── Light Sources ────────────────────────────────────────────────────────────

/** A light's reach in feet: the widest one on the coarsest map. */
const LightFeet = z.number().min(0).max(100 * MAP_LIMITS.maxFeetPerSquare);
/** Base shape for a light source (without cross-field refinement). */
const LightSourceBaseShape = z.object({
  id: z.string().uuid(),
  x: CoordinateSchema,
  y: CoordinateSchema,
  brightRadius: z.number().min(0).max(100),
  dimRadius: z.number().min(0.5).max(100),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  enabled: z.boolean(),
  flicker: z.boolean().optional(),
  // What a change of the map's scale kept (utils/rules/gearRules.ts lightAtScale).
  reach: z.object({ brightFt: LightFeet, dimFt: LightFeet, bright: LightFeet, dim: LightFeet }).optional(),
});

/** A light a token carries (types/walls.ts CarriedLight): a light source's limits, without a place. */
export const CarriedLightSchema = LightSourceBaseShape
  .pick({ brightRadius: true, dimRadius: true, color: true, enabled: true, flicker: true, reach: true })
  .refine((obj) => obj.dimRadius >= obj.brightRadius, { message: 'dimRadius must be >= brightRadius' });

export const LightSourceSchema = LightSourceBaseShape.refine(
  (obj) => obj.dimRadius >= obj.brightRadius,
  { message: 'dimRadius must be >= brightRadius' }
);

export const LightSourcesArraySchema = z
  .array(LightSourceBaseShape)
  .max(MAX_LIGHT_SOURCES, TOO_MANY_LIGHTS_MESSAGE)
  .superRefine((lights, ctx) => {
    for (let i = 0; i < lights.length; i++) {
      if (lights[i].dimRadius < lights[i].brightRadius) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Light at index ${i}: dimRadius must be >= brightRadius`,
          path: [i, 'dimRadius'],
        });
      }
    }
  })
  .superRefine(refuseRepeatedIds('light sources'));

/** Partial schema for PATCH updates — all fields optional except id. */
export const LightSourceUpdateSchema = z.object({
  x: CoordinateSchema.optional(),
  y: CoordinateSchema.optional(),
  brightRadius: z.number().min(0).max(100).optional(),
  dimRadius: z.number().min(0.5).max(100).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  enabled: z.boolean().optional(),
  flicker: z.boolean().optional(),
}).refine(obj => Object.keys(obj).length > 0, { message: 'At least one field must be provided' });

// ── Fog Operations ───────────────────────────────────────────────────────────

/**
 * What a reveal or hide naming more cells than the largest map has answers.
 * A cell is a grid square, so no box on any map names more.
 */
export const TOO_MANY_FOG_CELLS_MESSAGE =
  `A fog operation can name at most ${MAX_FOG_CELLS.toLocaleString('en-US')} cells. Use reveal_all or hide_all for the whole map.`;

const FogCellsSchema = z.array(z.number().int().nonnegative()).max(MAX_FOG_CELLS, TOO_MANY_FOG_CELLS_MESSAGE);

export const FogOperationSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('reveal'),
    cells: FogCellsSchema,
  }),
  z.object({
    op: z.literal('hide'),
    cells: FogCellsSchema,
  }),
  z.object({ op: z.literal('reveal_all') }),
  z.object({ op: z.literal('hide_all') }),
]);

// ── Explored memory ──────────────────────────────────────────────────────────

/**
 * A player's vision covered these parts of the map's raster, as runs
 * (utils/exploredParts.ts). Bounded so a client cannot push a whole large map
 * every frame; the handler checks the map is still laid out as it was
 * (`frame`, memoryFrame) and unions the parts with what is stored.
 */
export const ExplorationRevealSchema = z.object({
  mapId: z.string().uuid(),
  frame: z.string().max(200),
  runs: z.array(z.number().int().nonnegative().max(MAX_EXPLORED_PARTS)).max(MAX_EXPLORATION_REPORT_NUMBERS),
  /** Whose memory to write. Only a GM may name someone else (Player Preview). */
  userId: z.string().uuid().optional(),
});
