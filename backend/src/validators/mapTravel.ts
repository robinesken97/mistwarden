// Added for Mistwarden on 2027-01-01.
// ============================================
// Request bodies of the travel map's routes (routes/mapTravel.ts).
// ============================================

import { z } from 'zod';
import { ROUTE_CELLS_MAX } from '../utils/travelMap';
import { EFFECT_TARGETS_MAX } from './effects';
import { MAP_LIMITS } from './mapLimits';
import { TravelApplyBody, everyoneFed, FED } from './travel';

const cell = z.number().int().min(-MAP_LIMITS.maxSide).max(2 * MAP_LIMITS.maxSide);
const ROUTE = `route must be the cells from the party on, at least two and at most ${ROUTE_CELLS_MAX}, each { x, y, hard? }`;

/** POST /api/campaigns/:campaignId/maps/:mapId/travel: a day as /travel/apply takes it, along a route. */
export const MapTravelSchema = TravelApplyBody.extend({
  route: z.array(z.object({ x: cell, y: cell, hard: z.boolean().optional() }).strict(), { error: ROUTE }).min(2, ROUTE).max(ROUTE_CELLS_MAX, ROUTE),
  /** They sleep first, and the walk begins the next morning. */
  rest: z.literal('long').optional(),
}).strict().refine(everyoneFed, FED);
export type MapTravelRequest = z.infer<typeof MapTravelSchema>;

/** The most creatures one encounter puts on a scene, of all kinds together. */
export const MET_CREATURES_MAX = 100;

/** POST /api/campaigns/:campaignId/maps/:mapId/travel/scene */
export const TravelSceneSchema = z.object({
  sceneId: z.uuid().optional(),
  templateId: z.uuid().optional(),
  characterIds: z.array(z.uuid()).max(EFFECT_TARGETS_MAX, `At most ${EFFECT_TARGETS_MAX} characters at once`),
  creatures: z.array(z.object({ name: z.string().trim().min(1).max(200), count: z.number().int().min(0).max(MET_CREATURES_MAX) }).strict()).max(20).optional(),
}).strict()
  .refine((body) => (body.sceneId === undefined) !== (body.templateId === undefined), { message: 'Name either a sceneId or a templateId' })
  .refine((body) => (body.creatures ?? []).reduce((sum, c) => sum + c.count, 0) <= MET_CREATURES_MAX, { message: `At most ${MET_CREATURES_MAX} creatures at once` });
export type TravelSceneRequest = z.infer<typeof TravelSceneSchema>;
