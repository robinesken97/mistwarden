// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1's rules of the passing days as pure functions: food and water, one long rest a day, downtime, lifestyles,
 * hirelings and spellcasting services, mounts and vehicles, and what a Tiny creature carries. Results are data; nothing here rolls a die, keeps a
 * date or changes a creature. Travel pace and the forced march are in worldRules.ts.
 *
 * Money is in copper pieces (1 sp = 10 cp, 1 gp = 100 cp), so that no price is a fraction.
 *
 * The same file, byte for byte, in backend/src/utils/rules and frontend/src/utils/rules (dayRules.test.ts).
 */

import { carryingCapacity } from './fifthEdition';
import type { CreatureSize } from './targetContext';

/** A number that is none where it is missing, negative or no number. */
const amount = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);
/** A whole number of days, creatures and the like. */
const whole = (value: number): number => Math.floor(amount(value));

// ---------------------------------------------------------------------------
// Food and water
// ---------------------------------------------------------------------------

/** SRD 5.1, Food and Water. It gives no amounts by size. */
export const FOOD_POUNDS_PER_DAY = 1;
export const WATER_GALLONS_PER_DAY = 1;
export const WATER_GALLONS_PER_HOT_DAY = 2;
export const HALF_WATER_SAVE_DC = 15;

export const waterNeededGallons = (hotWeather = false): number => (hotWeather ? WATER_GALLONS_PER_HOT_DAY : WATER_GALLONS_PER_DAY);

/** SRD 5.1, Food: 3 + Constitution modifier days without food, at least 1. */
export function daysWithoutFoodLimit(constitutionModifier: number): number {
  return Math.max(1, 3 + constitutionModifier);
}

export interface FoodDay {
  /** The count after this day; it may end in a half. */
  daysWithoutFood: number;
  /** Levels of exhaustion gained at the end of this day. */
  exhaustionLevels: number;
  reason: 'Ate enough' | 'Within the days without food' | 'Too long without food';
}

/**
 * SRD 5.1, Food: the end of one day. A pound resets the count, half a pound or more counts as half a day without food,
 * less as a whole one. A level comes with each whole day the count goes beyond the limit.
 */
export function foodDay(day: { pounds: number; daysWithoutFood: number; constitutionModifier: number }): FoodDay {
  const pounds = amount(day.pounds);
  if (pounds >= FOOD_POUNDS_PER_DAY) return { daysWithoutFood: 0, exhaustionLevels: 0, reason: 'Ate enough' };
  const before = amount(day.daysWithoutFood);
  const after = before + (pounds >= FOOD_POUNDS_PER_DAY / 2 ? 0.5 : 1);
  const limit = daysWithoutFoodLimit(day.constitutionModifier);
  const beyond = (count: number) => Math.max(0, Math.floor(count - limit));
  const exhaustionLevels = beyond(after) - beyond(before);
  return { daysWithoutFood: after, exhaustionLevels, reason: after > limit ? 'Too long without food' : 'Within the days without food' };
}

export interface WaterDay {
  /** The save that avoids the levels; null where they come, or do not, without one. */
  save: { ability: 'con'; dc: number } | null;
  /** Levels of exhaustion at the end of this day; with a save, what failing it costs. */
  exhaustionLevels: 0 | 1 | 2;
  reason: 'Drank enough' | 'Half water' | 'Less than half water';
}

/**
 * SRD 5.1, Water: the end of one day. `exhaustionLevel` is what the creature had before this day's food and water:
 * with a level or more, going short costs two.
 */
export function waterDay(day: { gallons: number; hotWeather?: boolean; exhaustionLevel?: number }): WaterDay {
  const needed = waterNeededGallons(day.hotWeather);
  const gallons = amount(day.gallons);
  if (gallons >= needed) return { save: null, exhaustionLevels: 0, reason: 'Drank enough' };
  const exhaustionLevels = amount(day.exhaustionLevel ?? 0) >= 1 ? 2 : 1;
  if (gallons >= needed / 2) return { save: { ability: 'con', dc: HALF_WATER_SAVE_DC }, exhaustionLevels, reason: 'Half water' };
  return { save: null, exhaustionLevels, reason: 'Less than half water' };
}

/**
 * SRD 5.1, Food and Water: whether exhaustion that came from hunger or thirst has to stay. It cannot be removed until
 * the creature has eaten and drunk the full amount, here on the same day.
 */
export function needsExhaustionLocked(day: { pounds: number; gallons: number; hotWeather?: boolean }): boolean {
  return amount(day.pounds) < FOOD_POUNDS_PER_DAY || amount(day.gallons) < waterNeededGallons(day.hotWeather);
}

// ---------------------------------------------------------------------------
// Long rests
// ---------------------------------------------------------------------------

export const LONG_REST_EVERY_HOURS = 24;
export const STRENUOUS_HOURS_THAT_BREAK_A_REST = 1;

/**
 * SRD 5.1, Long Rest: a creature benefits from no more than one in 24 hours, and the benefit comes at a rest's end.
 * `hoursBetweenRestEnds` counts from the end of the last long rest to the end of the new one (asked before it starts:
 * the hours since the last one ended plus the new one's length); null where there was none. The 24 hours are the normal
 * rule: under the rest variants a long rest lasts 1 or 168 hours (restMinutes, tableRules.ts) and this does not speak
 * for them.
 */
export function longRestAllowed(hoursBetweenRestEnds: number | null): { allowed: boolean; reason: 'One long rest in 24 hours' | null } {
  const allowed = hoursBetweenRestEnds === null || hoursBetweenRestEnds >= LONG_REST_EVERY_HOURS;
  return { allowed, reason: allowed ? null : 'One long rest in 24 hours' };
}

/**
 * When a character last finished a long rest, kept with its sheet (`longRest`) in the time the campaign passed since: no
 * calendar stands behind it. `passed` once any time was passed after it; without it nothing is known of the time between,
 * as at a table that lets none pass, and nothing is said.
 */
export interface LastLongRest { minutes: number; passed?: true }

/** The stored value, or null where the sheet has none that can be read. */
export function lastLongRestOf(sheet: unknown): LastLongRest | null {
  const last = (sheet as { longRest?: unknown } | null | undefined)?.longRest as { minutes?: unknown; passed?: unknown } | null | undefined;
  return last && typeof last === 'object' && typeof last.minutes === 'number' && last.minutes >= 0 ? { minutes: last.minutes, ...(last.passed === true && { passed: true as const }) } : null;
}

/** The hours since the last long rest where one that begins now, `restMinutes` long, would end within 24 hours of it; null where it may be had. */
export function longRestTooSoon(last: LastLongRest | null, restMinutes: number): number | null {
  if (!last?.passed || longRestAllowed((last.minutes + restMinutes) / 60).allowed) return null;
  return Math.floor(last.minutes / 60);
}

/**
 * The value after `minutes` of the campaign's time; null where a day is over and it need not be kept. A long rest the DM
 * passes right after the sheet took it (`rest`) is that rest's own time.
 */
export function longRestAfter(last: LastLongRest, minutes: number, rest: boolean): LastLongRest | null {
  const since = last.minutes + (rest && !last.passed ? 0 : minutes);
  return since >= LONG_REST_EVERY_HOURS * 60 ? null : { minutes: since, passed: true };
}

/** "the last one ended 9 hours ago", for whoever may rest anyway. */
export const longRestSince = (hours: number): string => `the last one ended ${hours < 1 ? 'less than an hour' : hours === 1 ? 'an hour' : `${hours} hours`} ago`;

/** SRD 5.1, Long Rest: an hour or more of walking, fighting, casting or similar strain, and the rest begins again. */
export function longRestInterrupted(strenuousHours: number): { restart: boolean; reason: 'Strenuous activity' | null } {
  const restart = amount(strenuousHours) >= STRENUOUS_HOURS_THAT_BREAK_A_REST;
  return { restart, reason: restart ? 'Strenuous activity' : null };
}

// ---------------------------------------------------------------------------
// Coins
// ---------------------------------------------------------------------------

/** SRD 5.1, "Standard Exchange Rates" table, the least valuable first. */
export const COIN_CP = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 } as const;
type Coin = keyof typeof COIN_CP;
const COINS = Object.keys(COIN_CP) as Coin[];
export type Purse = Record<Coin, number>;

/** A sheet's coins, each a whole number and none where it says nothing. */
export const purseOf = (currency: unknown): Purse =>
  Object.fromEntries(COINS.map((coin) => [coin, whole((currency as Partial<Record<Coin, number>> | null | undefined)?.[coin] ?? 0)])) as Purse;

/** What the coins are worth together. */
export const purseCp = (purse: Purse): number => COINS.reduce((sum, coin) => sum + purse[coin] * COIN_CP[coin], 0);

/** The purse with `gainCp` more, in gold, silver and copper. */
export const purseWith = (purse: Purse, gainCp: number): Purse => {
  const more = { ...purse };
  let left = Math.floor(amount(gainCp));
  for (const coin of ['gp', 'sp', 'cp'] as const) {
    more[coin] += Math.floor(left / COIN_CP[coin]);
    left %= COIN_CP[coin];
  }
  return more;
};

/** The purse after paying `costCp`: the small coins first, then one larger coin broken, its change in gold, silver and copper; null where it holds too little. */
export function payFrom(purse: Purse, costCp: number): Purse | null {
  if (purseCp(purse) < costCp) return null;
  const left = { ...purse };
  let owed = Math.ceil(amount(costCp));
  for (const coin of COINS) {
    const count = Math.min(left[coin], Math.floor(owed / COIN_CP[coin]));
    left[coin] -= count;
    owed -= count * COIN_CP[coin];
  }
  if (owed === 0) return left;
  const broken = COINS.find((coin) => left[coin] > 0)!;
  left[broken] -= 1;
  let change = COIN_CP[broken] - owed;
  for (const coin of ['gp', 'sp', 'cp'] as const) {
    left[coin] += Math.floor(change / COIN_CP[coin]);
    change %= COIN_CP[coin];
  }
  return left;
}

/** "12 gp 5 sp", "0 gp" for nothing. */
export function coinWords(cp: number): string {
  const parts = ([['gp', Math.floor(cp / 100)], ['sp', Math.floor((cp % 100) / 10)], ['cp', cp % 10]] as const).filter(([, n]) => n > 0);
  return parts.length > 0 ? parts.map(([coin, n]) => `${n} ${coin}`).join(' ') : '0 gp';
}

// ---------------------------------------------------------------------------
// Lifestyles and hirelings
// ---------------------------------------------------------------------------

export const LIFESTYLES = ['wretched', 'squalid', 'poor', 'modest', 'comfortable', 'wealthy', 'aristocratic'] as const;
export type Lifestyle = (typeof LIFESTYLES)[number];

/** SRD 5.1, "Lifestyle Expenses" table, per day. Aristocratic is the minimum. */
export const LIFESTYLE_CP_PER_DAY: Readonly<Record<Lifestyle, number>> = {
  wretched: 0, squalid: 10, poor: 20, modest: 100, comfortable: 200, wealthy: 400, aristocratic: 1000,
};

export interface Cost {
  costCp: number;
  /** The SRD gives the least it costs, not what it costs. */
  isMinimum: boolean;
}

/** SRD 5.1, Lifestyle Expenses: what `days` of a lifestyle cost. */
export function lifestyleCost(lifestyle: Lifestyle, days = 1): Cost {
  return { costCp: LIFESTYLE_CP_PER_DAY[lifestyle] * whole(days), isMinimum: lifestyle === 'aristocratic' };
}

export type Hireling = 'skilled' | 'untrained';

/** SRD 5.1, "Services" table, per hireling and day; the skilled pay is the minimum. */
export const HIRELING_CP_PER_DAY: Readonly<Record<Hireling, number>> = { skilled: 200, untrained: 20 };

export function hirelingCost(kind: Hireling, hirelings = 1, days = 1): Cost {
  return { costCp: HIRELING_CP_PER_DAY[kind] * whole(hirelings) * whole(days), isMinimum: kind === 'skilled' };
}

/**
 * SRD 5.1, Spellcasting Services: what a relatively common spell of 1st or 2nd level might cost in a city or town, the
 * price of any expensive material components on top. No rates are established for other levels: null.
 */
export function spellcastingServiceCost(level: number): { minCp: number; maxCp: number; plusExpensiveMaterials: true } | null {
  return level === 1 || level === 2 ? { minCp: 1000, maxCp: 5000, plusExpensiveMaterials: true } : null;
}

// ---------------------------------------------------------------------------
// Downtime
// ---------------------------------------------------------------------------

export const CRAFT_VALUE_CP_PER_DAY = 500;

export interface Crafting {
  /** Days until the item is done; null with nobody to make it. */
  days: number | null;
  /** The raw materials: half the market value. */
  materialCp: number;
  reason: 'No crafter' | null;
}

/** SRD 5.1, Crafting: 5 gp of market value a day for each crafter, material worth half the value. */
export function crafting(marketValueCp: number, crafters = 1): Crafting {
  const value = amount(marketValueCp);
  const hands = whole(crafters);
  const materialCp = Math.ceil(value / 2);
  if (hands === 0) return { days: null, materialCp, reason: 'No crafter' };
  return { days: Math.ceil(value / (CRAFT_VALUE_CP_PER_DAY * hands)), materialCp, reason: null };
}

/** SRD 5.1, Crafting: a modest lifestyle is free meanwhile, a comfortable one half price; the others cost what they cost. */
export function craftingLifestyleCost(lifestyle: Lifestyle, days = 1): Cost {
  const { costCp, isMinimum } = lifestyleCost(lifestyle, days);
  const share = lifestyle === 'modest' ? 0 : lifestyle === 'comfortable' ? 0.5 : 1;
  return { costCp: costCp * share, isMinimum };
}

export interface ProfessionLifestyle {
  /** The lifestyle the work pays for, for as long as it goes on. */
  lifestyle: 'modest' | 'comfortable' | 'wealthy';
  reason: 'Working' | 'Member of an organization' | 'Performing';
}

/** SRD 5.1, Practicing a Profession. `performance`: proficient in Performance and putting it to use. */
export function professionLifestyle(worker: { organization?: boolean; performance?: boolean } = {}): ProfessionLifestyle {
  if (worker.performance) return { lifestyle: 'wealthy', reason: 'Performing' };
  if (worker.organization) return { lifestyle: 'comfortable', reason: 'Member of an organization' };
  return { lifestyle: 'modest', reason: 'Working' };
}

export const RECUPERATING_DAYS = 3;
export const RECUPERATING_SAVE_DC = 15;

/** What a successful save lets the player choose, one of these. */
export type RecuperatingChoice =
  | { end: 'effect that prevents regaining hit points' }
  | { advantageOnSavesAgainst: 'one disease or poison'; hours: 24 };

export interface Recuperating {
  save: { ability: 'con'; dc: number } | null;
  /** Empty without a save. */
  onSuccess: RecuperatingChoice[];
  reason: 'Fewer than 3 days' | null;
}

/** SRD 5.1, Recuperating: after three days, a DC 15 Constitution saving throw. */
export function recuperating(days: number): Recuperating {
  if (whole(days) < RECUPERATING_DAYS) return { save: null, onSuccess: [], reason: 'Fewer than 3 days' };
  return {
    save: { ability: 'con', dc: RECUPERATING_SAVE_DC },
    onSuccess: [{ end: 'effect that prevents regaining hit points' }, { advantageOnSavesAgainst: 'one disease or poison', hours: 24 }],
    reason: null,
  };
}

export const RESEARCH_CP_PER_DAY = 100;

/** SRD 5.1, Researching: 1 gp a day on top of the lifestyle; the DM says how many days it takes. */
export function researchingCost(days: number, lifestyle: Lifestyle): Cost {
  const living = lifestyleCost(lifestyle, days);
  return { costCp: living.costCp + RESEARCH_CP_PER_DAY * whole(days), isMinimum: living.isMinimum };
}

export const TRAINING_DAYS = 250;
export const TRAINING_CP_PER_DAY = 100;

/** SRD 5.1, Training: 250 days at 1 gp a day for a language or a tool. */
export function training(daysTrained = 0): { daysLeft: number; costLeftCp: number; learned: boolean } {
  const daysLeft = Math.max(0, TRAINING_DAYS - whole(daysTrained));
  return { daysLeft, costLeftCp: daysLeft * TRAINING_CP_PER_DAY, learned: daysLeft === 0 };
}

/** SRD 5.1, Wizard: for each level of the spell, 2 hours and 50 gp into the spellbook; 1 hour and 10 gp for one's own spell into another book. */
export const SPELL_COPY = { new: { hours: 2, cp: 5000 }, own: { hours: 1, cp: 1000 } } as const;
/** SRD 5.1, Downtime Activities: a day of downtime is at least 8 hours of the activity; so many count here. */
export const DOWNTIME_HOURS_PER_DAY = 8;
export const SPELL_SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation'] as const;
export type SpellSchool = (typeof SPELL_SCHOOLS)[number];
/** What copying takes; `savant`: the feature of the spell's school halves the gold and the time (SRD 5.1, Evocation Savant). */
export function spellCopying(level: number, { own = false, savant = false } = {}): { hours: number; costCp: number } {
  const per = SPELL_COPY[own ? 'own' : 'new'];
  const share = savant ? 0.5 : 1;
  return { hours: per.hours * whole(level) * share, costCp: per.cp * whole(level) * share };
}

// ---------------------------------------------------------------------------
// Mounts and vehicles
// ---------------------------------------------------------------------------

/** SRD 5.1, "Mounts and Other Animals" table. */
export const MOUNT_ANIMALS = {
  camel: { costCp: 5000, speedFt: 50, carryLb: 480 },
  donkeyOrMule: { costCp: 800, speedFt: 40, carryLb: 420 },
  elephant: { costCp: 20000, speedFt: 40, carryLb: 1320 },
  draftHorse: { costCp: 5000, speedFt: 40, carryLb: 540 },
  ridingHorse: { costCp: 7500, speedFt: 60, carryLb: 480 },
  mastiff: { costCp: 2500, speedFt: 40, carryLb: 195 },
  pony: { costCp: 3000, speedFt: 40, carryLb: 225 },
  warhorse: { costCp: 40000, speedFt: 60, carryLb: 540 },
} as const;
export type MountAnimal = keyof typeof MOUNT_ANIMALS;

export const PULL_FACTOR = 5;

/** SRD 5.1, "Tack, Harness, and Drawn Vehicles" table: the drawn ones. The SRD gives them no speed. */
export const LAND_VEHICLES = {
  carriage: { costCp: 10000, weightLb: 600 },
  cart: { costCp: 1500, weightLb: 200 },
  chariot: { costCp: 25000, weightLb: 100 },
  sled: { costCp: 2000, weightLb: 300 },
  wagon: { costCp: 3500, weightLb: 400 },
} as const;
export type LandVehicle = keyof typeof LAND_VEHICLES;

/**
 * SRD 5.1, Mounts and Vehicles: animals pulling a vehicle move up to five times their carrying capacity, added
 * together, the vehicle's own weight included. `loadLb` is what is left for the load.
 */
export function pullingCapacity(animals: readonly MountAnimal[], vehicle?: LandVehicle): { totalLb: number; loadLb: number } {
  const totalLb = animals.reduce((sum, animal) => sum + MOUNT_ANIMALS[animal].carryLb * PULL_FACTOR, 0);
  return { totalLb, loadLb: Math.max(0, totalLb - (vehicle ? LAND_VEHICLES[vehicle].weightLb : 0)) };
}

/** SRD 5.1, Barding: any armor, at four times its price and twice its weight. */
export function barding(armorCostCp: number, armorWeightLb: number): { costCp: number; weightLb: number } {
  return { costCp: amount(armorCostCp) * 4, weightLb: amount(armorWeightLb) * 2 };
}

/** SRD 5.1, the saddles of the "Tack, Harness, and Drawn Vehicles" table. */
export const SADDLES = {
  exotic: { costCp: 6000, weightLb: 40 },
  military: { costCp: 2000, weightLb: 30 },
  pack: { costCp: 500, weightLb: 15 },
  riding: { costCp: 1000, weightLb: 25 },
} as const;
export type Saddle = keyof typeof SADDLES;

/** SRD 5.1, Saddles: a military saddle gives advantage on checks to remain mounted. */
export const staysMountedWithAdvantage = (saddle: Saddle | null): boolean => saddle === 'military';

/** SRD 5.1, Saddles: a flying or aquatic mount is ridden with an exotic saddle only. */
export function saddleSuits(saddle: Saddle, mount: { flying?: boolean; aquatic?: boolean }): boolean {
  return saddle === 'exotic' || (!mount.flying && !mount.aquatic);
}

/** SRD 5.1, "Waterborne Vehicles" table, and which of them Rowed Vessels names. */
export const WATER_VEHICLES = {
  galley: { costCp: 3000000, speedMph: 4, rowed: false },
  keelboat: { costCp: 300000, speedMph: 1, rowed: true },
  longship: { costCp: 1000000, speedMph: 3, rowed: false },
  rowboat: { costCp: 5000, speedMph: 1.5, rowed: true },
  sailingShip: { costCp: 1000000, speedMph: 2, rowed: false },
  warship: { costCp: 2500000, speedMph: 2.5, rowed: false },
} as const;
export type WaterVehicle = keyof typeof WATER_VEHICLES;

/** SRD 5.1, Rowed Vessels: a rowboat carried over land. */
export const ROWBOAT_WEIGHT_LB = 100;
/** SRD 5.1, Rowed Vessels: a typical current. */
export const TYPICAL_CURRENT_MPH = 3;

/**
 * SRD 5.1, Rowed Vessels: a keelboat or rowboat adds the current going downstream and cannot be rowed against a
 * significant one (null; draft animals on the shore can pull it). `currentMph` is a significant current, 0 for none.
 * The other vessels go at the table's speed.
 */
export function waterSpeed(vehicle: WaterVehicle, currentMph = 0, heading: 'downstream' | 'upstream' = 'downstream'): { mph: number | null; reason: 'Cannot be rowed against the current' | null } {
  const { speedMph, rowed } = WATER_VEHICLES[vehicle];
  const current = amount(currentMph);
  if (!rowed || current === 0) return { mph: speedMph, reason: null };
  if (heading === 'upstream') return { mph: null, reason: 'Cannot be rowed against the current' };
  return { mph: speedMph + current, reason: null };
}

// ---------------------------------------------------------------------------
// Carrying by size
// ---------------------------------------------------------------------------

/** The sizes above Medium that each double what is carried. */
const SIZES_LARGER: Readonly<Record<CreatureSize, number>> = { Tiny: 0, Small: 0, Medium: 0, Large: 1, Huge: 2, Gargantuan: 3 };

/** SRD 5.1, Lifting and Carrying, Size and Strength: doubled for each size above Medium, halved for Tiny. */
export function carryingCapacityOfSize(strengthScore: number, size: CreatureSize): { carry: number; pushDragLift: number } {
  const { carry, pushDragLift } = carryingCapacity(strengthScore, SIZES_LARGER[size]);
  return size === 'Tiny' ? { carry: carry / 2, pushDragLift: pushDragLift / 2 } : { carry, pushDragLift };
}
