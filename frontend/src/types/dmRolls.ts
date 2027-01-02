// Added for Mistwarden on 2027-01-02.
/** What the server rolls for the DM to keep or leave: a scene's weather and a hoard. */

import type { CampaignMap } from '@/types';
import type { Weather } from '@/utils/weather';

export const CLIMATES = ['arctic', 'temperate', 'coastal', 'mountain', 'desert', 'tropical'] as const;
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;
/** `POST …/maps/:id/weather/roll`. */
export interface WeatherRollRequest { climate: (typeof CLIMATES)[number]; season: (typeof SEASONS)[number] }
/** Its answer. Nothing is stored: `weather` and `sceneConditions` go back with `PUT …/maps/:id` once the DM agrees. */
export interface RolledWeather extends WeatherRollRequest {
  dice: { sky: number; wind: number; temperature: number };
  words: string;
  weather: Weather;
  sceneConditions: NonNullable<CampaignMap['sceneConditions']>;
  /** Conditions the scene's list has no room for. */
  leftOut: string[];
}

/** One thing of a hoard: a gem or an art object with its value in gold pieces, or a magic item of the library. */
export interface HoardItem { kind: 'gem' | 'art' | 'magic'; name: string; quantity: number; value?: number; itemId?: string; rarity?: string }
/** `POST …/loot/hoard`'s answer: given to nobody yet. `missing`: magic items that came up and the library has none of. */
export interface Hoard {
  challengeRating: number;
  coins: Partial<Record<'cp' | 'sp' | 'ep' | 'gp' | 'pp', number>>;
  items: HoardItem[];
  missing: Array<{ rarity: string; count: number }>;
}
/** A hoard's item as `POST …/loot/give` takes it. */
export const asLoot = ({ itemId, name, quantity, value }: HoardItem) => (itemId ? { itemId, quantity } : { name, quantity, ...(value !== undefined && { value }) });
