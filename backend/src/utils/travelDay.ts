// Added for Mistwarden on 2026-12-25.
/**
 * One character's day of travel by SRD 5.1 (Movement, "Forced March"; Environment, "Food and Water"), put together from
 * utils/rules/worldRules.ts and dayRules.ts. No database and no dice: the caller answers each save.
 *
 * The order within the day: the forced march hour by hour, each failed level counting for the next save, then food, then
 * water. What going short of water costs depends on the level after the march, before this day's food.
 */

import { daysWithoutFoodLimit, foodDay, needsExhaustionLocked, waterDay, type FoodDay, type WaterDay } from './rules/dayRules';
import { exhaustionLevel, MAX_EXHAUSTION_LEVEL } from './rules/fifthEdition';
import { diedOfExhaustion } from './rules/hitPoints';
import { forcedMarchSaves } from './rules/worldRules';

/** How the group travels. Left out: on foot, or in a land vehicle, which travels at the pace (SRD 5.1, Mounts and Vehicles). */
export const TRAVEL_BY = ['foot', 'mount', 'ship', 'swim'] as const;
export type TravelBy = (typeof TRAVEL_BY)[number];

/** The DC of the save after each hour of swimming without a swimming speed. */
export const SWIM_DC = 10;

/** What the sheet keeps and a day changes. */
export interface TravelNumbers { exhaustionLevel: number; needsExhaustion: number; daysWithoutFood: number }

export interface Traveller extends TravelNumbers {
  constitutionModifier: number;
  /** Why it cannot be exhausted, or null. */
  immune: string | null;
  /** It has a swimming speed, so swimming tires it no more than walking. */
  swimSpeed?: boolean;
}

export interface TravelSave { for: 'march' | 'swim' | 'water'; /** The hour of travel at whose end a march save is made. */ hour?: number; ability: 'con'; dc: number }
export interface SaveAnswer { total: number | null; passed: boolean }
/** Answers a save made at this exhaustion level; null where nobody but the DM can. */
export type AskSave = (save: TravelSave, level: number) => Promise<SaveAnswer | null> | SaveAnswer | null;

export interface TravelOutcome {
  saves: Array<TravelSave & SaveAnswer>;
  /** Null for a character the march killed. */
  food: FoodDay | null;
  water: WaterDay | null;
  before: TravelNumbers;
  after: TravelNumbers;
  reasons: string[];
}

/** The most the sheet's `daysWithoutFood` holds. */
export const DAYS_WITHOUT_FOOD_MAX = 1000;
const halves = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(DAYS_WITHOUT_FOOD_MAX, Math.max(0, Math.round(value * 2) / 2)) : 0);

/** A sheet's numbers, each absent one 0. Where hunger and thirst were said to give more levels than are left, the lower number counts. */
export function travelNumbers(sheet: unknown): TravelNumbers {
  const s = (sheet ?? {}) as Record<string, unknown>;
  const level = exhaustionLevel(s.exhaustionLevel);
  return { exhaustionLevel: level, needsExhaustion: Math.min(level, exhaustionLevel(s.needsExhaustion)), daysWithoutFood: halves(s.daysWithoutFood) };
}

/** The day of one traveller, or null where a save was left to the DM. */
export async function travelDay(who: Traveller, day: { hours: number; hotWeather?: boolean; /** Each hour of travel counts as two toward the forced march. */ highAltitude?: boolean; pounds: number; gallons: number; by?: TravelBy; /** A part of a day: the hours walked before it today. */ walkedBefore?: number; /** Had this day's food and water already. */ fed?: boolean }, ask: AskSave): Promise<TravelOutcome | null> {
  const before: TravelNumbers = { exhaustionLevel: who.exhaustionLevel, needsExhaustion: who.needsExhaustion, daysWithoutFood: who.daysWithoutFood };
  const saves: TravelOutcome['saves'] = [];
  const reasons: string[] = who.immune ? [`Immune to exhaustion (${who.immune})`] : [];
  let level = before.exhaustionLevel;
  const gain = (levels: number) => { if (!who.immune) level = Math.min(MAX_EXHAUSTION_LEVEL, level + levels); };
  const save = async (asked: TravelSave): Promise<SaveAnswer | null> => {
    const { total, passed } = await ask(asked, level) ?? {};
    if (passed === undefined) return null;
    const answer = { total: total ?? null, passed };
    saves.push({ ...asked, ...answer });
    return answer;
  };

  // A ship carries its passengers: nobody marches. A swimmer without a swimming speed saves after every hour.
  const tiring = day.by === 'swim' && !who.swimSpeed ? 'swim' : 'march';
  // A day walked in parts adds up fractions: an hour that lacks a hair of it is whole.
  const whole = (hours: number) => Math.round(hours * 1e4) / 1e4;
  const thin = day.highAltitude ? 2 : 1;
  const [earlier, inAll] = [whole(day.walkedBefore ?? 0), whole((day.walkedBefore ?? 0) + day.hours)];
  const asked = who.immune || day.by === 'ship' ? []
    : tiring === 'swim' ? Array.from({ length: Math.floor(inAll) }, (_, i) => ({ hour: i + 1, ability: 'con' as const, dc: SWIM_DC, exhaustionLevels: 1 })).slice(Math.floor(earlier))
      // The march is the whole day's: the saves of the hours walked before were made then.
      : forcedMarchSaves(inAll * thin).slice(forcedMarchSaves(earlier * thin).length);
  for (const { hour, ability, dc, exhaustionLevels } of asked) {
    if (diedOfExhaustion(level)) break;
    const made = await save({ for: tiring, hour, ability, dc });
    if (!made) return null;
    if (!made.passed) gain(exhaustionLevels);
  }
  if (saves.length && day.highAltitude && tiring === 'march') reasons.push('High altitude: each hour of travel counts as two toward the forced march');
  if (saves.length) reasons.push(`${tiring === 'swim' ? 'Long swimming' : 'Forced march'}: ${saves.filter((s) => !s.passed).length} of ${saves.length} saves failed`);
  if (diedOfExhaustion(level)) {
    return { saves, food: null, water: null, before, after: { ...before, exhaustionLevel: level }, reasons: [...reasons, 'Exhaustion 6: death'] };
  }
  // Food and water are the calendar day's, not each walk's.
  if (day.fed) return { saves, food: null, water: null, before, after: { ...before, exhaustionLevel: level }, reasons };
  const marched = level;

  const food = foodDay({ pounds: day.pounds, daysWithoutFood: before.daysWithoutFood, constitutionModifier: who.constitutionModifier });
  gain(food.exhaustionLevels);
  reasons.push(food.daysWithoutFood > 0 ? `${food.reason}: ${food.daysWithoutFood} of ${daysWithoutFoodLimit(who.constitutionModifier)} days` : food.reason);

  const water = waterDay({ gallons: day.gallons, hotWeather: day.hotWeather, exhaustionLevel: marched });
  if (water.exhaustionLevels > 0 && !who.immune && !diedOfExhaustion(level)) {
    const made = water.save ? await save({ for: 'water', ...water.save }) : null;
    if (water.save && !made) return null;
    if (!made?.passed) gain(water.exhaustionLevels);
  }
  reasons.push(water.reason);
  if (diedOfExhaustion(level)) reasons.push('Exhaustion 6: death');

  const locked = needsExhaustionLocked(day);
  const needs = locked ? Math.min(level, before.needsExhaustion + (level - marched)) : 0;
  if (needs > 0) reasons.push('Exhaustion from hunger or thirst stays until a day with full food and water');
  return { saves, food, water, before, after: { exhaustionLevel: level, needsExhaustion: needs, daysWithoutFood: Math.min(DAYS_WITHOUT_FOOD_MAX, food.daysWithoutFood) }, reasons };
}
