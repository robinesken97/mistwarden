// Added for Mistwarden on 2027-01-02.
/**
 * Random weather for a scene: three d20, for the sky, the wind and the temperature, on small tables of our own by climate and
 * season. Pure: what comes up is a proposal. The DM keeps it or changes it, and the scene is set as by hand (PUT …/maps/:id
 * with `weather` and `sceneConditions`).
 */

import { z } from 'zod';
import { MAX_SCENE_CONDITIONS, type SceneCondition, type SceneEffect } from '../validators/maps';
import { readSceneConditions } from './sceneConditions';
import type { Season } from './calendar';
import type { Weather } from './weather';

export const CLIMATES = ['arctic', 'temperate', 'coastal', 'mountain', 'desert', 'tropical'] as const;
export type Climate = (typeof CLIMATES)[number];
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'] as const satisfies readonly Season[];

export const RollWeatherSchema = z.object({
  climate: z.enum(CLIMATES, { error: `climate is ${CLIMATES.join(', ')}` }), season: z.enum(SEASONS, { error: `season is ${SEASONS.join(', ')}` }),
}, { error: 'Name a climate and a season' }).strict();

const HARD_TO_SEE: SceneEffect[] = ['sightPerceptionDisadvantage'];
const HARD_TO_SEE_AND_HEAR: SceneEffect[] = ['sightPerceptionDisadvantage', 'hearingPerceptionDisadvantage'];
/** A sky: how the scene shows it, and what it does to rolls. */
const SKIES = {
  clear: { words: 'Clear sky', kind: 'none', density: 0.5, effects: [] },
  clouds: { words: 'Clouds', kind: 'none', density: 0.5, effects: [] },
  rain: { words: 'Rain', kind: 'rain', density: 0.35, effects: [] },
  downpour: { words: 'Heavy rain', kind: 'rain', density: 0.9, effects: HARD_TO_SEE_AND_HEAR },
  storm: { words: 'Thunderstorm', kind: 'storm', density: 0.9, effects: HARD_TO_SEE_AND_HEAR },
  snow: { words: 'Snow', kind: 'snow', density: 0.35, effects: [] },
  blizzard: { words: 'Heavy snow', kind: 'snow', density: 1, effects: HARD_TO_SEE },
  mist: { words: 'Mist', kind: 'mist', density: 0.7, effects: HARD_TO_SEE },
  dust: { words: 'Driving sand', kind: 'sand', density: 0.9, effects: HARD_TO_SEE },
} as const satisfies Record<string, { words: string; kind: Weather['kind']; density: number; effects: SceneEffect[] }>;
type Sky = keyof typeof SKIES;
const WINDS = { calm: { words: 'no wind', wind: 0 }, breeze: { words: 'a breeze', wind: 0.4 }, strong: { words: 'strong wind', wind: 0.9 } } as const;
type Wind = keyof typeof WINDS;
const TEMPERATURES = {
  freezing: { words: 'freezing cold', label: 'Extreme cold', effect: 'extremeCold' }, cold: { words: 'cold' }, mild: { words: 'mild' },
  hot: { words: 'hot', label: 'Hot weather', effect: 'hotWeather' }, scorching: { words: 'scorching heat', label: 'Extreme heat', effect: 'extremeHeat' },
} as const satisfies Record<string, { words: string; label?: string; effect?: SceneEffect }>;
type Temperature = keyof typeof TEMPERATURES;

/** What a d20 shows: each name up to the number beside it, the last one up to 20. */
type Table<T extends string> = ReadonlyArray<readonly [upTo: number, what: T]>;
interface Zone { sky: Table<Sky>; wind: Table<Wind>; temperature: Table<Temperature> }

const STILL: Table<Wind> = [[10, 'calm'], [18, 'breeze'], [20, 'strong']];
const FRESH: Table<Wind> = [[5, 'calm'], [15, 'breeze'], [20, 'strong']];
const WILD: Table<Wind> = [[2, 'calm'], [11, 'breeze'], [20, 'strong']];
const MILD: Table<Temperature> = [[4, 'cold'], [20, 'mild']];

/** Spring, summer, autumn and winter of each climate. */
const TABLES: Record<Climate, readonly [Zone, Zone, Zone, Zone]> = {
  arctic: [
    { sky: [[6, 'clear'], [11, 'clouds'], [16, 'snow'], [18, 'mist'], [20, 'blizzard']], wind: FRESH, temperature: [[7, 'freezing'], [20, 'cold']] },
    { sky: [[8, 'clear'], [13, 'clouds'], [16, 'rain'], [18, 'snow'], [20, 'mist']], wind: FRESH, temperature: [[14, 'cold'], [20, 'mild']] },
    { sky: [[4, 'clear'], [9, 'clouds'], [15, 'snow'], [17, 'mist'], [20, 'blizzard']], wind: WILD, temperature: [[9, 'freezing'], [20, 'cold']] },
    { sky: [[4, 'clear'], [7, 'clouds'], [14, 'snow'], [20, 'blizzard']], wind: WILD, temperature: [[16, 'freezing'], [20, 'cold']] },
  ],
  temperate: [
    { sky: [[6, 'clear'], [11, 'clouds'], [16, 'rain'], [18, 'downpour'], [19, 'mist'], [20, 'storm']], wind: FRESH, temperature: MILD },
    { sky: [[10, 'clear'], [14, 'clouds'], [17, 'rain'], [18, 'downpour'], [20, 'storm']], wind: STILL, temperature: [[14, 'mild'], [20, 'hot']] },
    { sky: [[4, 'clear'], [10, 'clouds'], [14, 'rain'], [16, 'downpour'], [19, 'mist'], [20, 'storm']], wind: FRESH, temperature: [[8, 'cold'], [20, 'mild']] },
    { sky: [[5, 'clear'], [11, 'clouds'], [13, 'rain'], [17, 'snow'], [18, 'mist'], [20, 'blizzard']], wind: FRESH, temperature: [[2, 'freezing'], [18, 'cold'], [20, 'mild']] },
  ],
  coastal: [
    { sky: [[5, 'clear'], [10, 'clouds'], [14, 'rain'], [17, 'mist'], [19, 'downpour'], [20, 'storm']], wind: WILD, temperature: MILD },
    { sky: [[10, 'clear'], [14, 'clouds'], [16, 'rain'], [18, 'mist'], [20, 'storm']], wind: FRESH, temperature: [[16, 'mild'], [20, 'hot']] },
    { sky: [[3, 'clear'], [8, 'clouds'], [12, 'rain'], [15, 'mist'], [17, 'downpour'], [20, 'storm']], wind: WILD, temperature: MILD },
    { sky: [[4, 'clear'], [10, 'clouds'], [14, 'rain'], [16, 'snow'], [18, 'mist'], [20, 'storm']], wind: WILD, temperature: [[16, 'cold'], [20, 'mild']] },
  ],
  mountain: [
    { sky: [[6, 'clear'], [10, 'clouds'], [13, 'rain'], [16, 'snow'], [18, 'mist'], [20, 'storm']], wind: WILD, temperature: [[13, 'cold'], [20, 'mild']] },
    { sky: [[9, 'clear'], [13, 'clouds'], [15, 'rain'], [17, 'mist'], [20, 'storm']], wind: FRESH, temperature: [[5, 'cold'], [20, 'mild']] },
    { sky: [[4, 'clear'], [9, 'clouds'], [12, 'rain'], [16, 'snow'], [19, 'mist'], [20, 'blizzard']], wind: WILD, temperature: [[2, 'freezing'], [16, 'cold'], [20, 'mild']] },
    { sky: [[5, 'clear'], [9, 'clouds'], [15, 'snow'], [20, 'blizzard']], wind: WILD, temperature: [[10, 'freezing'], [20, 'cold']] },
  ],
  desert: [
    { sky: [[13, 'clear'], [16, 'clouds'], [17, 'rain'], [20, 'dust']], wind: FRESH, temperature: [[8, 'mild'], [18, 'hot'], [20, 'scorching']] },
    { sky: [[16, 'clear'], [17, 'clouds'], [20, 'dust']], wind: FRESH, temperature: [[10, 'hot'], [20, 'scorching']] },
    { sky: [[13, 'clear'], [16, 'clouds'], [17, 'downpour'], [20, 'dust']], wind: FRESH, temperature: [[8, 'mild'], [18, 'hot'], [20, 'scorching']] },
    { sky: [[12, 'clear'], [16, 'clouds'], [18, 'rain'], [20, 'dust']], wind: FRESH, temperature: [[6, 'cold'], [18, 'mild'], [20, 'hot']] },
  ],
  tropical: [
    { sky: [[5, 'clear'], [9, 'clouds'], [13, 'rain'], [17, 'downpour'], [18, 'mist'], [20, 'storm']], wind: STILL, temperature: [[10, 'mild'], [20, 'hot']] },
    { sky: [[3, 'clear'], [6, 'clouds'], [10, 'rain'], [16, 'downpour'], [20, 'storm']], wind: FRESH, temperature: [[4, 'mild'], [17, 'hot'], [20, 'scorching']] },
    { sky: [[5, 'clear'], [9, 'clouds'], [13, 'rain'], [16, 'downpour'], [18, 'mist'], [20, 'storm']], wind: FRESH, temperature: [[8, 'mild'], [20, 'hot']] },
    { sky: [[10, 'clear'], [14, 'clouds'], [17, 'rain'], [19, 'mist'], [20, 'storm']], wind: STILL, temperature: [[12, 'mild'], [20, 'hot']] },
  ],
};

/** The climates as the tests walk them. */
export const weatherTables = TABLES;

/** What begins the id of a condition a roll made: the next roll takes its place, and the DM's own stay. */
const ROLLED = 'weather-';

export interface RolledWeather {
  climate: Climate;
  season: Season;
  /** The three d20. */
  dice: { sky: number; wind: number; temperature: number };
  /** "Heavy rain, strong wind, cold". */
  words: string;
  /** What `PUT …/maps/:id` takes, to keep it: the scene's weather and its whole list of conditions. */
  weather: Weather;
  sceneConditions: SceneCondition[];
  /** Conditions the scene's list has no room for. */
  leftOut: string[];
}

const at = <T extends string>(table: Table<T>, die: number): T => table.find(([upTo]) => die <= upTo)![1];

/** A roll for a scene with these conditions (`stored`). `random`: from 0 to below 1. */
export function rollWeather(climate: Climate, season: Season, stored: unknown, random: () => number): RolledWeather {
  const d20 = () => Math.floor(random() * 20) + 1;
  const dice = { sky: d20(), wind: d20(), temperature: d20() };
  const tables = TABLES[climate][SEASONS.indexOf(season)];
  const sky = SKIES[at(tables.sky, dice.sky)];
  // Sand is in the air because it blows.
  const wind = WINDS[sky.kind === 'sand' ? 'strong' : at(tables.wind, dice.wind)];
  const temperature: { words: string; label?: string; effect?: SceneEffect } = TEMPERATURES[at(tables.temperature, dice.temperature)];
  const made: SceneCondition[] = [
    ...(sky.effects.length > 0 ? [{ id: `${ROLLED}sky`, label: sky.words, shown: true, effects: [...sky.effects] }] : []),
    ...(wind === WINDS.strong ? [{ id: `${ROLLED}wind`, label: 'Strong wind', shown: true, effects: ['strongWind' as const] }] : []),
    // Named after what it is, so that the hours of the same heat go on (sceneConditions.ts keptMinutes).
    ...(temperature.effect ? [{ id: `${ROLLED}${temperature.effect}`, label: temperature.label!, shown: true, effects: [temperature.effect] }] : []),
  ];
  const own = readSceneConditions(stored).filter((c) => !c.id.startsWith(ROLLED));
  const room = Math.max(0, MAX_SCENE_CONDITIONS - own.length);
  return {
    climate, season, dice, words: `${sky.words}, ${wind.words}, ${temperature.words}`,
    weather: { kind: sky.kind, wind: wind.wind, direction: Math.floor(random() * 8) * 45, density: sky.density },
    sceneConditions: [...own, ...made.slice(0, room)], leftOut: made.slice(room).map((c) => c.label),
  };
}
