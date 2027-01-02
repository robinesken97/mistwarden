// Added for Mistwarden on 2026-12-25.
// ============================================
// Request bodies of the day of travel (routes/campaignTravel.ts).
// ============================================

import { z } from 'zod';
import { MAX_EXHAUSTION_LEVEL } from '../utils/rules/fifthEdition';
import { DAYS_WITHOUT_FOOD_MAX, TRAVEL_BY } from '../utils/travelDay';
import { WATER_VEHICLES, type WaterVehicle } from '../utils/rules/dayRules';
import { EFFECT_TARGETS_MAX } from './effects';
import { CHECK_DC_MAX } from './rollRequests';

/** The most pounds or gallons one character is given for a day: more changes nothing. */
const RATION_MAX = 1000;
/** The sheet's `lastTravelDay` holds it. */
const DAY_ID_MAX = 64;

const id = z.string().min(1).max(100);
const dayId = z.string().min(1).max(DAY_ID_MAX);
const pace = z.enum(['fast', 'normal', 'slow'], { error: 'pace must be fast, normal or slow' });
const hours = z.number({ error: 'hours must be a number from 0 to 24' }).min(0, 'hours must be a number from 0 to 24').max(24, 'hours must be a number from 0 to 24');
const amount = z.number().min(0).max(RATION_MAX);
/** The miles follow the most exhausted traveller; without it exhaustion is only named. */
const slowedByExhaustion = z.boolean().optional();
const how = {
  /** On foot or in a land vehicle where left out. */
  by: z.enum(TRAVEL_BY).optional(),
  /** The ship, where `by` is ship; a sailing ship where left out. */
  vessel: z.enum(Object.keys(WATER_VEHICLES) as [WaterVehicle, ...WaterVehicle[]]).optional(),
  /** Mounted at a fast pace: one hour of the day at a gallop. */
  gallop: z.boolean().optional(),
};
const numbers = {
  exhaustionLevel: z.number().int().min(0).max(MAX_EXHAUSTION_LEVEL),
  needsExhaustion: z.number().int().min(0).max(MAX_EXHAUSTION_LEVEL),
  daysWithoutFood: z.number().min(0).max(DAYS_WITHOUT_FOOD_MAX).multipleOf(0.5),
};
const ration = z.object({ pounds: amount, gallons: amount }).strict();
export type Ration = z.infer<typeof ration>;

const day = {
  // As many as one check.request asks.
  characterIds: z.array(id).min(1, 'Nobody comes along yet. Open Travel time and pick them under Travelers.').max(EFFECT_TARGETS_MAX, `At most ${EFFECT_TARGETS_MAX} characters at once`),
  pace,
  hours,
  ...how,
  difficultTerrain: z.boolean().optional(),
  hotWeather: z.boolean().optional(),
  slowedByExhaustion,
  /** The same for everyone, or by character id. */
  perCharacter: z.union([ration, z.record(id, ration)], { error: `perCharacter must give pounds and gallons, each 0 to ${RATION_MAX}, for everyone or by character id` }),
  /** The DM's own DC: SRD 5.1 names the Wisdom (Survival) check and gives none. */
  check: z.object({ purpose: z.enum(['navigate', 'forage']), dc: z.number().int().min(1).max(CHECK_DC_MAX) }).strict().optional(),
};

/** What a character is given; undefined where the request does not say. */
export const rationOf = (perCharacter: TravelPreview['perCharacter'], characterId: string): Ration | undefined => {
  const same = ration.safeParse(perCharacter);
  if (same.success) return same.data;
  return Object.hasOwn(perCharacter, characterId) ? (perCharacter as Record<string, Ration>)[characterId] : undefined;
};
export const everyoneFed = (body: { characterIds: string[]; perCharacter: TravelPreview['perCharacter'] }) => body.characterIds.every((c) => rationOf(body.perCharacter, c) !== undefined);
export const FED = { message: 'perCharacter must give food and water for every character named' };

const previewBody = z.object(day).strict();
export type TravelPreview = z.infer<typeof previewBody>;

/** POST /api/campaigns/:campaignId/travel/preview */
export const TravelPreviewSchema = previewBody.refine(everyoneFed, FED);

/** What a request does once the levels are stored: let the hours pass, and say the miles in the chat. */
const after = { passTime: z.boolean().optional(), announce: z.boolean().optional() };

/** POST /api/campaigns/:campaignId/travel/apply */
export const TravelApplyBody = z.object({ ...day, ...after, dayId }).strict();
export const TravelApplySchema = TravelApplyBody.refine(everyoneFed, FED);
export type TravelApply = z.infer<typeof TravelApplySchema>;

/** POST /api/campaigns/:campaignId/travel/confirm: the numbers an apply answered, as they are or changed by the DM. */
export const TravelConfirmSchema = z.object({
  dayId,
  characters: z.array(z.object({
    characterId: id,
    ...numbers,
    /** The numbers these were worked out from: where the sheet holds others by now, nothing is written. */
    before: z.object(numbers).strict().optional(),
  }).strict()).min(1, 'Name at least one character').max(EFFECT_TARGETS_MAX, `At most ${EFFECT_TARGETS_MAX} characters at once`)
    .refine((list) => new Set(list.map((c) => c.characterId)).size === list.length, { message: 'Name each character once' }),
  ...after,
  pace: pace.optional(),
  hours: hours.optional(),
  ...how,
  difficultTerrain: z.boolean().optional(),
  slowedByExhaustion,
}).strict()
  .refine((body) => !body.passTime || body.hours !== undefined, { message: 'passTime needs hours' })
  .refine((body) => !body.announce || (body.hours !== undefined && body.pace !== undefined), { message: 'announce needs pace and hours' });
export type TravelConfirm = z.infer<typeof TravelConfirmSchema>;
