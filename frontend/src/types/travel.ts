// Added for Mistwarden on 2026-12-25.
// A day of travel as the server takes and answers it (backend validators/travel.ts, services/travelDay.ts). The DM only.
import type { CheckRequest } from './tableCards';
import type { WaterVehicle } from '@/utils/rules/dayRules';
import type { GameDate } from '@/utils/calendar';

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

// ── The journey on a travel map (a map measured in miles; the party's token carries it) ──
type Place = { x: number; y: number };
/** What the party has stopped at. The DM's alone: a player is never sent it. */
export interface TravelStop {
  /** What the campaign's encounter table gave, in its words. `roll` is the table's own die. */
  encounter?: {
    name: string; table: string; roll: number; icon?: import('@/utils/tokenIcons').TokenIcon;
    /** What the table's row gives as creatures (types/rollTables.ts): they are put into the fight's scene. */
    creatures?: Array<{ name: string; count: number }>;
    /** The table has been to the fight's scene and is back. */
    fought?: boolean;
  };
  /** The token of the place they have reached. */
  placeTokenId?: string;
  /** The day's march ended here, short of the route's end. */
  night?: boolean;
  /** Beside `night`: the hours the DM chose, the day's eight, or a forced march's own past them. */
  why?: 'chosen' | 'day' | 'forced';
  /** The calendar as they stopped: a fight takes its time. */
  at?: GameDate;
}
export interface MapTravel {
  /** Every cell they have walked, oldest first: everyone who sees the map sees it. */
  trail: Place[];
  /** Where they slept on it, and the calendar day each night began on: for everyone too. */
  nights?: Array<Place & { day?: number }>;
  /** The way still ahead, from where the party stands. The DM's alone, as is `stop`. */
  route?: Array<Place & { hard?: boolean }>;
  stop?: TravelStop | null;
  /** What is walked of the calendar day they are on. */
  today?: { hours: number; miles: number; /** When they set out. */ began?: GameDate };
  /** The last walk can still be taken back: nothing it wrote has changed since. The DM's alone. */
  canTakeBack?: boolean;
  /** The scene a fight on the way was last played in, offered first. The DM's alone. */
  lastSceneId?: string;
}
/** Walk the route as far as today goes, or until something stops them; the day is the travel day's own. */
export type MapTravelRequest = Omit<TravelRequest, 'difficultTerrain'> & TravelAfter & {
  dayId: string; route: NonNullable<MapTravel['route']>;
  /** They sleep first: a long rest, and the walk begins the next morning. */
  rest?: 'long';
};
/** The party, and what has come to it, put into a scene: the characters as they are, the creatures hidden. A template makes a new scene. */
export interface TravelSceneRequest { sceneId?: string; templateId?: string; characterIds: string[]; creatures?: Array<{ name: string; count: number }> }
