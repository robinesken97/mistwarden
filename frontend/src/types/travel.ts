// Added for Mistwarden on 2026-12-25.
// A day of travel as the server takes and answers it (backend validators/travel.ts, services/travelDay.ts). The DM only.
import type { CheckRequest } from './tableCards';
import type { WaterVehicle } from '@/utils/rules/dayRules';

export type TravelPace = 'fast' | 'normal' | 'slow';
/** Left out: on foot or in a land vehicle. */
export type TravelBy = 'foot' | 'mount' | 'ship' | 'swim';
export interface TravelRoute { by?: TravelBy; vessel?: WaterVehicle; /** One hour at a gallop, mounted at a fast pace. */ gallop?: boolean }
export interface Ration { pounds: number; gallons: number }
export interface TravelNumbers { exhaustionLevel: number; needsExhaustion: number; daysWithoutFood: number }

/** POST .../travel/preview. */
export interface TravelRequest extends TravelRoute {
  characterIds: string[];
  pace: TravelPace;
  hours: number;
  difficultTerrain?: boolean;
  /** Left out, the scene the table is on decides. */
  hotWeather?: boolean;
  /** For everyone, or by character id. */
  perCharacter: Ration | Record<string, Ration>;
  check?: { purpose: 'navigate' | 'forage'; dc: number };
}
/** What follows the first store of a day. */
export interface TravelAfter { passTime?: boolean; announce?: boolean }
export type TravelApplyRequest = TravelRequest & TravelAfter & { dayId: string };
export interface TravelConfirmRequest extends TravelAfter, TravelRoute {
  dayId: string;
  characters: Array<TravelNumbers & { characterId: string; before?: TravelNumbers }>;
  pace?: TravelPace;
  hours?: number;
  difficultTerrain?: boolean;
}

export interface TravelSave { for: 'march' | 'swim' | 'water'; hour?: number; ability: 'con'; dc: number }
interface FoodDay { daysWithoutFood: number; exhaustionLevels: number; reason: string }
interface WaterDay { save: { ability: 'con'; dc: number } | null; exhaustionLevels: number; reason: string }
/** What holds for the whole group. `check.request` is a ready `check.request`, null with nobody to ask. */
export interface TravelJourney {
  miles: number;
  hotWeather: boolean;
  pace: { name: TravelPace; milesPerHour: number; milesPerDay: number; passivePerceptionModifier: number; canUseStealth: boolean; reasons: string[] };
  check?: { purpose: 'navigate' | 'forage'; request: CheckRequest | null };
}

interface NotWorkedOut { characterId: string; name?: string; status: 'by-hand' | 'dead' | 'not-found'; reasons: string[] }
export interface TravelForecast {
  characterId: string;
  name: string;
  status: 'ready';
  saves: TravelSave[];
  food: FoodDay | null;
  water: WaterDay | null;
  waterIfMarchFails: WaterDay | null;
  before: TravelNumbers;
  /** Every save succeeds, every save fails. */
  best: TravelNumbers;
  worst: TravelNumbers;
  reasons: string[];
  rations: Array<{ name: string; quantity: number }>;
}
export type TravelPreview = TravelJourney & { characters: Array<TravelForecast | NotWorkedOut> };

export interface TravelResult {
  characterId: string;
  name?: string;
  status: 'applied' | 'waiting' | 'changed' | 'already-applied' | 'by-hand' | 'dead' | 'not-found';
  reasons: string[];
  /** Absent where nothing was rolled for it, and in a confirm's answer. */
  saves?: Array<TravelSave & { total: number | null; passed: boolean }>;
  food?: FoodDay | null;
  water?: WaterDay | null;
  before?: TravelNumbers;
  after?: TravelNumbers;
  /** The sheet's numbers now, where they are not the ones the day was worked out from. */
  present?: TravelNumbers;
}
export type TravelApplied = TravelJourney & { dayId: string; mode: 'auto' | 'suggest' | 'manual'; characters: TravelResult[]; timePassed: boolean };
export interface TravelConfirmed { dayId: string; characters: TravelResult[]; timePassed: boolean }
