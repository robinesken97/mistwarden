// Added for Mistwarden on 2027-01-01.
/**
 * The weather of a scene (`Map.weather`) and its sheltered areas (`Map.shelteredAreas`), boxes in map pixels no weather falls inside.
 * Wind, direction and density are numbers, so the steps the panel offers can become a slider without a migration.
 */

import { z } from 'zod';

export const WEATHER_KINDS = ['rain', 'storm', 'snow', 'mist', 'sand', 'ash', 'leaves', 'sparkles'] as const;

/** What the weather may be set to by name. `wind` was an effect of its own before 2.1.0 and now means leaves in a gale. */
export const WEATHER_NAMES = [...WEATHER_KINDS, 'wind'] as const;
export type WeatherName = (typeof WEATHER_NAMES)[number];

export const WeatherSchema = z.object({
  kind: z.enum(['none', ...WEATHER_KINDS], { error: `kind is none, ${WEATHER_KINDS.join(', ')}` }),
  /** 0 calm, 1 a gale. */
  wind: z.number({ error: 'wind is a number from 0 to 1' }).min(0, 'wind is a number from 0 to 1').max(1, 'wind is a number from 0 to 1'),
  /** Where it blows to, in degrees clockwise from the top of the map. */
  direction: z.number({ error: 'direction is a number from 0 to 359' }).min(0, 'direction is a number from 0 to 359').lt(360, 'direction is a number from 0 to 359'),
  /** 0 light, 1 heavy. */
  density: z.number({ error: 'density is a number from 0 to 1' }).min(0, 'density is a number from 0 to 1').max(1, 'density is a number from 0 to 1'),
}, { error: 'is { kind, wind, direction, density }, or null' }).strict();
export type Weather = z.infer<typeof WeatherSchema>;

export const DEFAULT_WEATHER: Weather = { kind: 'none', wind: 0.5, direction: 180, density: 0.5 };

/** The stored weather; the default, without any, for a value that cannot be read. */
export function readWeather(stored: unknown): Weather {
  const parsed = WeatherSchema.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_WEATHER;
}

/** A scene's weather set by name (a mood, the API, an effect of an older version): its wind, direction and density stay. Null clears it. */
export function weatherNamed(stored: unknown, name: WeatherName | null): Weather {
  const before = readWeather(stored);
  if (name === 'wind') return { ...before, kind: 'leaves', wind: 1, direction: 90 };
  return { ...before, kind: name ?? 'none' };
}

/** The weather of an older archive, where it lay in the campaign's settings (`atmosphereEffect`); undefined without one. */
export function weatherOfOldSettings(vibeSettings: unknown): Weather | undefined {
  const name = z.object({ atmosphereEffect: z.enum(WEATHER_NAMES) }).safeParse(vibeSettings);
  return name.success ? weatherNamed(null, name.data.atmosphereEffect) : undefined;
}

export const MAX_SHELTERED_AREAS = 100;
const coordinate = z.number({ error: 'a side is a number of map pixels' }).min(-1_000_000, 'a side is too far off the map').max(1_000_000, 'a side is too far off the map');
const length = z.number({ error: 'a side is a number of map pixels' }).min(1, 'a side is at least 1 map pixel').max(1_000_000, 'a side is too long');
const ShelteredAreaSchema = z.object({
  id: z.string({ error: 'each needs an id' }).min(1, 'each needs an id').max(64, 'an id is at most 64 characters'),
  x: coordinate, y: coordinate, width: length, height: length,
}, { error: 'each is { id, x, y, width, height }' }).strict();
export type ShelteredArea = z.infer<typeof ShelteredAreaSchema>;
export type Box = Omit<ShelteredArea, 'id'>;

/** `Map.shelteredAreas`, the whole list as the DM sets it. */
export const ShelteredAreasSchema = z.array(ShelteredAreaSchema, { error: 'must be a list' }).max(MAX_SHELTERED_AREAS, `at most ${MAX_SHELTERED_AREAS} on one map`)
  .refine((list) => new Set(list.map((a) => a.id)).size === list.length, 'each id is used once');

export function readShelteredAreas(stored: unknown): ShelteredArea[] {
  const parsed = ShelteredAreasSchema.safeParse(stored);
  return parsed.success ? parsed.data : [];
}

/** The boxes after the picture they lie on was scaled. */
export const scaledShelteredAreas = (areas: readonly ShelteredArea[], kx: number, ky: number): ShelteredArea[] =>
  areas.map((a) => ({ ...a, x: a.x * kx, y: a.y * ky, width: a.width * kx, height: a.height * ky }));

// ── What a player is sent of them ──

/** A scene's squares halved on both sides: how finely what a player saw of a sheltered area is told apart. */
export interface ShelterRaster { cols: number; rows: number; size: number }
export const shelterRaster = (map: { width: number; height: number; gridSize: number }): ShelterRaster =>
  ({ cols: map.width * 2, rows: map.height * 2, size: map.gridSize / 2 });

/** The part of a box on one cell, or null. */
function onCell(box: Box, col: number, row: number, size: number): Box | null {
  const x = Math.max(box.x, col * size);
  const y = Math.max(box.y, row * size);
  const width = Math.min(box.x + box.width, (col + 1) * size) - x;
  const height = Math.min(box.y + box.height, (row + 1) * size) - y;
  return width > 0.01 && height > 0.01 ? { x, y, width, height } : null;
}

/** The cells any of the boxes lies on, as row * cols + col. */
export function shelteredCells(boxes: readonly Box[], { cols, rows, size }: ShelterRaster): number[] {
  const cells = new Set<number>();
  for (const b of boxes) {
    for (let row = Math.max(0, Math.floor(b.y / size)); row < Math.min(rows, Math.ceil((b.y + b.height) / size)); row++) {
      for (let col = Math.max(0, Math.floor(b.x / size)); col < Math.min(cols, Math.ceil((b.x + b.width) / size)); col++) cells.add(row * cols + col);
    }
  }
  return [...cells].sort((a, b) => a - b);
}

/**
 * The boxes cut down to these cells, as plain rectangles in reading order: no id, no count and no outline of a box survives, only
 * which ground in the cells is sheltered. Boxes that overlap come out as the same rectangles in whatever order they were drawn.
 */
export function shelterInside(boxes: readonly Box[], cells: readonly number[], { cols, size }: ShelterRaster): Box[] {
  const found = new Map<string, Box>();
  for (const cell of cells) {
    for (const box of boxes) {
      const part = onCell(box, cell % cols, Math.floor(cell / cols), size);
      if (part) found.set(`${part.x} ${part.y} ${part.width} ${part.height}`, part);
    }
  }
  return joined(joined([...found.values()], 'x', 'width', 'y', 'height'), 'y', 'height', 'x', 'width');
}

/** Rectangles of one line that touch end to end and are equally wide, as one. */
function joined(parts: readonly Box[], along: 'x' | 'y', length: 'width' | 'height', across: 'x' | 'y', depth: 'width' | 'height'): Box[] {
  const out: Box[] = [];
  for (const p of [...parts].sort((a, b) => a[across] - b[across] || a[depth] - b[depth] || a[along] - b[along])) {
    const last = out.at(-1);
    if (last && last[across] === p[across] && last[depth] === p[depth] && Math.abs(last[along] + last[length] - p[along]) < 0.01) last[length] = p[along] + p[length] - last[along];
    else out.push({ ...p });
  }
  return out;
}
