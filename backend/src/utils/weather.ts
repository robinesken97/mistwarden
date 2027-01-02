// Added for Mistwarden on 2027-01-01.
/**
 * The weather of a scene (`Map.weather`) and its sheltered areas (`Map.shelteredAreas`), boxes in map pixels no weather falls inside.
 * Wind, direction and density are numbers, so the steps the panel offers can become a slider without a migration.
 */

import { z } from 'zod';
import { emptyParts, hasPart } from './exploredParts';
import { squareOrigin, type GridFrame } from './tokenCentre';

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
/** A change of it: the fields it names, the others stay as they are stored. */
export const WeatherChangeSchema = WeatherSchema.partial();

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

/**
 * A change one page made to the list it had (`from`), on the list as it is stored now: what the page added, removed or
 * changed. An area another DM added meanwhile stays, one they removed stays gone.
 */
export function changedShelteredAreas(stored: readonly ShelteredArea[], from: readonly ShelteredArea[], sent: readonly ShelteredArea[]): ShelteredArea[] {
  const before = new Map(from.map((a) => [a.id, a]));
  const after = new Map(sent.map((a) => [a.id, a]));
  const untouched = (a: ShelteredArea, b: ShelteredArea) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
  const kept = stored.flatMap((area) => {
    const [was, is] = [before.get(area.id), after.get(area.id)];
    if (was && !is) return [];
    return [is && !(was && untouched(was, is)) ? is : area];
  });
  const held = new Set(stored.map((a) => a.id));
  return [...kept, ...sent.filter((a) => !before.has(a.id) && !held.has(a.id))];
}

/** The boxes after the picture they lie on was scaled. */
export const scaledShelteredAreas = (areas: readonly ShelteredArea[], kx: number, ky: number): ShelteredArea[] =>
  areas.map((a) => ({ ...a, x: a.x * kx, y: a.y * ky, width: a.width * kx, height: a.height * ky }));

// ── What a player is sent of them ──

/**
 * A scene's squares halved on both sides: how finely what a player saw of a sheltered area is told apart. Cell (0, 0) starts at (x, y),
 * on the grid's own lines, so that no cell lies in two squares of the fog or on both sides of a wall along a line; with an offset
 * grid that is up to half a square before the frame's corner.
 */
export interface ShelterRaster { cols: number; rows: number; size: number; x: number; y: number }
type SquareFrame = Pick<GridFrame, 'width' | 'height' | 'gridSize' | 'gridOffsetX' | 'gridOffsetY'>;
export function shelterRaster(map: SquareFrame): ShelterRaster {
  const size = map.gridSize / 2;
  const from = squareOrigin(map);
  const [x, y] = [from.x > 0 ? from.x - size : from.x, from.y > 0 ? from.y - size : from.y];
  return { cols: map.width * 2 + (x < 0 ? 1 : 0), rows: map.height * 2 + (y < 0 ? 1 : 0), size, x, y };
}

/** The square of the map's painted fog a cell lies in, the nearest for a cell past the last one, as for a token (utils/tokenFog.ts). */
export function fogSquareOf(map: SquareFrame, { size, x, y }: ShelterRaster): (col: number, row: number) => number {
  const from = squareOrigin(map);
  const square = (px: number, count: number) => Math.min(Math.max(Math.floor(px / map.gridSize), 0), count - 1);
  return (col, row) => square(y + (row + 0.5) * size - from.y, map.height) * map.width + square(x + (col + 0.5) * size - from.x, map.width);
}

/** Map pixels below this are rounding. */
const HAIR = 0.01;

/** The cells any of the boxes lies on, and `open` lets through, as a raster of bits (utils/exploredParts.ts). */
export function shelteredCells(boxes: readonly Box[], raster: ShelterRaster, open: (col: number, row: number) => boolean = () => true): Uint8Array {
  const { cols, rows, size, x, y } = raster;
  const cells = emptyParts(raster);
  for (let row = 0; row < rows; row++) {
    const inRow = boxes.filter((b) => b.y < y + (row + 1) * size && b.y + b.height > y + row * size);
    if (inRow.length === 0) continue;
    // How many boxes more, or fewer, lie on a cell than on the one to its left.
    const steps = new Int32Array(cols + 1);
    for (const b of inRow) {
      steps[Math.min(cols, Math.max(0, Math.floor((b.x - x) / size)))]++;
      steps[Math.min(cols, Math.max(0, Math.ceil((b.x + b.width - x) / size)))]--;
    }
    for (let col = 0, on = 0; col < cols; col++) {
      on += steps[col];
      if (on > 0 && open(col, row)) cells[(row * cols + col) >> 3] |= 1 << ((row * cols + col) & 7);
    }
  }
  return cells;
}

/**
 * The boxes cut down to these cells, as plain rectangles in reading order: no id, no count and no outline of a box survives, only
 * which ground in the cells is sheltered. Worked out as the ground of all boxes together, band by band between two sides of a box or
 * of a row of cells, so the time goes by the map's size and not by how many boxes lie on each cell.
 */
export function shelterInside(boxes: readonly Box[], cells: Uint8Array, { cols, rows, size, x: startX, y: startY }: ShelterRaster): Box[] {
  const out: Box[] = [];
  const fromLeft = [...boxes].sort((a, b) => a.x - b.x);
  const sides = [...new Set(boxes.flatMap((b) => [b.y, b.y + b.height]))].sort((a, b) => a - b);
  /** The rectangles of the band before, by their left and right: one the next band has too goes on. */
  let above = new Map<string, Box>();
  for (let row = 0; row < rows; row++) {
    const top = startY + row * size;
    const inRow = fromLeft.filter((b) => b.y < top + size && b.y + b.height > top);
    const runs = inRow.length > 0 ? runsInRow(cells, row, cols) : [];
    if (runs.length === 0) { above = new Map(); continue; }
    const cuts = [top, ...sides.filter((y) => y > top && y < top + size), top + size];
    for (let i = 1; i < cuts.length; i++) {
      const [from, to] = [cuts[i - 1], cuts[i]];
      if (to - from <= HAIR) continue;
      const now = new Map<string, Box>();
      for (const [left, right] of joined(inRow.filter((b) => b.y <= from + HAIR && b.y + b.height >= to - HAIR))) {
        for (const [first, end] of runs) {
          const x = Math.max(left, startX + first * size);
          const width = Math.min(right, startX + end * size) - x;
          if (width <= HAIR) continue;
          const key = `${x} ${width}`;
          let part = above.get(key);
          if (part) part.height = to - part.y;
          else out.push(part = { x, y: from, width, height: to - from });
          now.set(key, part);
        }
      }
      above = now;
    }
  }
  return out;
}

/** The set cells of a row as [first, end), from the left. */
function runsInRow(cells: Uint8Array, row: number, cols: number): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (let col = 0; col < cols; col++) {
    if (!hasPart(cells, row * cols + col)) continue;
    const first = col;
    while (col < cols && hasPart(cells, row * cols + col)) col++;
    runs.push([first, col]);
  }
  return runs;
}

/** Where boxes in order of their left side lie, as [left, right], those that touch as one. */
function joined(boxes: readonly Box[]): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (const { x, width } of boxes) {
    const last = spans.at(-1);
    if (last && x <= last[1] + HAIR) last[1] = Math.max(last[1], x + width);
    else spans.push([x, x + width]);
  }
  return spans;
}
