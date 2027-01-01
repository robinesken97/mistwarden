// Added for Mistwarden on 2027-01-01.
// The weather of a scene and its sheltered areas, as the server stores and sends them (backend/src/utils/weather.ts).

export const WEATHER_KINDS = ['rain', 'storm', 'snow', 'mist', 'sand', 'ash', 'leaves', 'sparkles'] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];

export const WEATHER_LABELS: Record<WeatherKind, string> = {
  rain: 'Rain', storm: 'Storm', snow: 'Snow', mist: 'Mist', sand: 'Sand', ash: 'Ash', leaves: 'Leaves', sparkles: 'Sparkles',
};

export interface Weather {
  kind: WeatherKind | 'none';
  /** 0 calm, 1 a gale. */
  wind: number;
  /** Where it blows to, in degrees clockwise from the top of the map. */
  direction: number;
  /** 0 light, 1 heavy. */
  density: number;
}

export const hasWeather = (weather: Weather): weather is Weather & { kind: WeatherKind } => weather.kind !== 'none';

/** A box in map pixels. */
export interface Box { x: number; y: number; width: number; height: number }
export interface ShelteredArea extends Box { id: string }

/** `Map.shelteredAreas` holds at most this many (backend MAX_SHELTERED_AREAS). */
export const MAX_SHELTERED_AREAS = 100;
