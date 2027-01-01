// Added for Mistwarden on 2027-01-01.
// What apply_map_plan reads and works out, with no request in it: the plan and
// undo file shapes, the map as a plan leaves it, and how two states differ.

import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { GuardError } from './guards.ts';

// ---- Shapes, with the server's own limits (backend validators/walls.ts) ------

const uuid = z.string().uuid();
const coordinate = z.number().min(-250_000).max(250_000);
const dc = z.number().int().min(1).max(30);
const ends = { x1: coordinate, y1: coordinate, x2: coordinate, y2: coordinate };
const radii = { brightRadius: z.number().min(0).max(100), dimRadius: z.number().min(0.5).max(100), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) };
const dimAtLeastBright = [(l: { brightRadius: number; dimRadius: number }) => l.dimRadius >= l.brightRadius, { message: 'dimRadius must be >= brightRadius' }] as const;

export const wallType = z.enum(['wall', 'door-closed', 'door-open', 'door-locked', 'window']);
export const doorFields = {
  secret: z.literal(true).optional().describe('Doors only: a secret door, a plain wall to the players while it is shut.'),
  findDc: dc.optional().describe('Doors only: the DC to find a secret door.'),
  lockDc: dc.optional().describe('Doors only: the DC to pick the lock or force the door.'),
};

const FlagsSchema = z.strictObject({ lightingEnabled: z.boolean(), globalIllumination: z.boolean(), fogEnabled: z.boolean(), explorationEnabled: z.boolean() });

const PlanSchema = z.strictObject({
  mapId: uuid,
  mapName: z.string(),
  expect: z.strictObject({ walls: z.number().int().min(0), lights: z.number().int().min(0) }),
  removeWalls: z.array(z.strictObject({ id: uuid, ...ends, type: wallType })).default([]),
  retype: z.array(z.strictObject({ id: uuid, from: wallType, to: wallType, ...doorFields })).default([]),
  addWalls: z.array(z.strictObject({ ...ends, type: wallType, ...doorFields })).default([]),
  removeLights: z.array(z.strictObject({ id: uuid, x: coordinate, y: coordinate })).default([]),
  addLights: z.array(z.strictObject({ x: coordinate, y: coordinate, ...radii }).refine(...dimAtLeastBright)).default([]),
  settings: FlagsSchema.partial().default({}),
});
export type MapPlan = z.infer<typeof PlanSchema>;

// A whole list is saved through the server's schema, which drops a field it does not know without a word and refuses
// the list for one value out of range. Strict here, so either is found before anything is written.
const SAVABLE = {
  wallSegments: z.array(z.strictObject({
    id: uuid, ...ends, type: wallType, ...doorFields,
    arcaneLock: z.boolean().optional(), lockPasses: z.array(z.string().min(1).max(100)).max(20).optional(),
    lockSuppressedRounds: z.number().int().min(1).max(100).optional(), breakDc: dc.optional(), stuck: z.literal(true).optional(),
  })).max(5000, 'a map holds at most 5000 walls'),
  lights: z.array(z.strictObject({ id: uuid, x: coordinate, y: coordinate, ...radii, enabled: z.boolean(), flicker: z.boolean().optional() }).refine(...dimAtLeastBright))
    .max(200, 'a map holds at most 200 lights'),
};
/** Just under the server's 1 MB request limit. */
const MAX_BODY_BYTES = 1_000_000;

const StateSchema = z.strictObject({
  wallSegments: z.array(z.looseObject({ id: uuid })),
  lights: z.array(z.looseObject({ id: uuid })),
  settings: FlagsSchema,
});
/** What a plan may change of a map, as the server sends it. */
export type MapState = z.infer<typeof StateSchema>;
export const PARTS = ['wallSegments', 'lights', 'settings'] as const;
export type Part = (typeof PARTS)[number];

const UndoSchema = z.strictObject({
  kind: z.literal('mistwarden-map-undo'),
  campaignId: uuid, mapId: uuid, mapName: z.string(), savedAt: z.string(),
  before: StateSchema,
  after: StateSchema,
  /** The removed walls and lights that were in the manifest, to be listed there again. */
  owned: z.strictObject({ wall: z.array(uuid), light: z.array(uuid) }),
});
export type MapUndo = z.infer<typeof UndoSchema>;

const problemsOf = (error: z.ZodError) => error.issues.slice(0, 10).map((i) => `${i.path.join('.') || 'file'}: ${i.message}`).join('; ') + (error.issues.length > 10 ? `; and ${error.issues.length - 10} more` : '');

function parseFile<T>(schema: z.ZodType<T>, what: string, content: string): T {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    throw new GuardError(`The ${what} is not valid JSON.`);
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new GuardError(`The ${what} is not as it must be: ${problemsOf(parsed.error)}`);
  return parsed.data;
}
export const parsePlan = (content: string): MapPlan => parseFile(PlanSchema, 'plan file', content);
export const parseUndo = (content: string): MapUndo => parseFile(UndoSchema, 'undo file', content);

// ---- States --------------------------------------------------------------------

/** The server stores JSON, so key order does not count. */
export const same = (a: unknown, b: unknown) => isDeepStrictEqual(a, b);

interface PlannedMap { name: string; width: number; height: number; gridSize: number; wallSegments?: object[]; lights?: object[]; lightingEnabled?: boolean; globalIllumination?: boolean; fogEnabled?: boolean; explorationEnabled?: boolean }

export function stateOf(map: PlannedMap): MapState {
  const parsed = StateSchema.safeParse({ wallSegments: map.wallSegments, lights: map.lights, settings: { lightingEnabled: map.lightingEnabled, globalIllumination: map.globalIllumination, fogEnabled: map.fogEnabled, explorationEnabled: map.explorationEnabled } });
  if (!parsed.success) throw new GuardError(`The server sent this map without all its walls, lights or settings: ${problemsOf(parsed.error)}`);
  return parsed.data;
}

export function countsOf(state: MapState) {
  const byType: Record<string, number> = {};
  for (const w of state.wallSegments) byType[String(w.type)] = (byType[String(w.type)] ?? 0) + 1;
  return { walls: state.wallSegments.length, wallsByType: byType, lights: state.lights.length, ...state.settings };
}

/** The map as the plan leaves it, and every way the map is not what the plan was made for. */
export function plannedState(map: PlannedMap, plan: MapPlan): { to: MapState; mismatches: string[] } {
  const from = stateOf(map);
  const mismatches: string[] = [];
  if (map.name !== plan.mapName) mismatches.push(`The map is named "${map.name}", the plan is for "${plan.mapName}".`);
  if (from.wallSegments.length !== plan.expect.walls) mismatches.push(`The map has ${from.wallSegments.length} walls, the plan expects ${plan.expect.walls}.`);
  if (from.lights.length !== plan.expect.lights) mismatches.push(`The map has ${from.lights.length} lights, the plan expects ${plan.expect.lights}.`);

  const finder = (kind: string, rows: MapState['lights']) => {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const named = new Set<string>();
    return (id: string, want: Record<string, unknown>) => {
      const row = byId.get(id);
      if (named.has(id)) mismatches.push(`${kind} ${id} is named twice in the plan.`);
      named.add(id);
      if (!row) mismatches.push(`${kind} ${id} is not on the map.`);
      else for (const [key, value] of Object.entries(want)) if (row[key] !== value) mismatches.push(`${kind} ${id}: ${key} is ${JSON.stringify(row[key])}, the plan says ${JSON.stringify(value)}.`);
      return row;
    };
  };

  const wall = finder('Wall', from.wallSegments);
  const noDoorFields = (what: string, w: { secret?: true; findDc?: number; lockDc?: number }, type: string) => {
    if (!type.startsWith('door-') && (w.secret ?? w.findDc ?? w.lockDc) !== undefined) mismatches.push(`${what}: secret, findDc and lockDc are for doors, not for a ${type}.`);
  };
  for (const { id, ...want } of plan.removeWalls) wall(id, want);
  const retyped = new Map<string, MapState['lights'][number]>();
  for (const { id, from: type, to, ...fields } of plan.retype) {
    noDoorFields(`Wall ${id}`, fields, to);
    const row = wall(id, { type });
    if (!row) continue;
    const next: typeof row = { ...row, type: to, ...fields };
    // As the server stores it: only a locked door is stuck.
    if (to !== 'door-locked') delete next.stuck;
    if (same(next, row)) mismatches.push(`Wall ${id} is already as the plan would make it.`);
    retyped.set(id, next);
  }
  const light = finder('Light', from.lights);
  for (const { id, ...want } of plan.removeLights) light(id, want);

  // The server's margin: 500 squares past each edge.
  const margin = 500 * map.gridSize;
  const near = (x: number, y: number) => x >= -margin && y >= -margin && x <= map.width * map.gridSize + margin && y <= map.height * map.gridSize + margin;
  plan.addWalls.forEach((w, i) => {
    noDoorFields(`addWalls.${i}`, w, w.type);
    if (!near(w.x1, w.y1) || !near(w.x2, w.y2)) mismatches.push(`addWalls.${i} lies more than 500 squares outside the map.`);
  });
  plan.addLights.forEach((l, i) => { if (!near(l.x, l.y)) mismatches.push(`addLights.${i} lies more than 500 squares outside the map.`); });

  const gone = new Set([...plan.removeWalls, ...plan.removeLights].map((r) => r.id));
  // Through JSON, as it will be stored (-0 is 0 there).
  const to = JSON.parse(JSON.stringify({
    wallSegments: [...from.wallSegments.filter((w) => !gone.has(w.id)).map((w) => retyped.get(w.id) ?? w), ...plan.addWalls.map((w) => ({ id: randomUUID(), ...w }))],
    lights: [...from.lights.filter((l) => !gone.has(l.id)), ...plan.addLights.map((l) => ({ id: randomUUID(), ...l, enabled: true }))],
    settings: { ...from.settings, ...plan.settings },
  })) as MapState;
  if (same(from, to)) mismatches.push('The plan changes nothing on this map.');
  return { to, mismatches };
}

/** Why the map is not as the plan left it. A part still, or again, as it was before the plan (a run that failed half way) is fine. */
export function undoMismatches(map: PlannedMap, undo: MapUndo): string[] {
  const now = stateOf(map);
  const mismatches = map.name === undo.mapName ? [] : [`The map is named "${map.name}", the undo file is for "${undo.mapName}".`];
  const changed = PARTS.filter((p) => !same(now[p], undo.after[p]) && !same(now[p], undo.before[p]));
  if (changed.length > 0) mismatches.push('The map was changed since the plan was applied.', ...differences(undo.after, now, changed));
  if (same(now, undo.before)) mismatches.push('The map is already as it was before the plan.');
  return mismatches;
}

/** Why a part this change saves, or its undo would, could not be stored whole with every field. */
export function unsavable(map: PlannedMap, from: MapState, to: MapState): string[] {
  // The server lets no map over 500 x 500 squares turn either on, so one turned off there could not be undone.
  const fog = map.width * map.height > 250_000 ? (['fogEnabled', 'explorationEnabled'] as const).filter((k) => from.settings[k] !== to.settings[k]) : [];
  return [...fog.map((k) => `${k} cannot be changed: the map has more than 250000 squares, and the server would not turn it on.`), ...(['wallSegments', 'lights'] as const).filter((p) => !same(from[p], to[p])).flatMap((p) => [['as it is now', from[p]], ['as planned', to[p]]].flatMap(([when, rows]) => {
    const parsed = SAVABLE[p].safeParse(rows);
    if (!parsed.success) return [`The server would not keep the ${p} ${when as string} whole: ${problemsOf(parsed.error)}`];
    return Buffer.byteLength(JSON.stringify(rows)) > MAX_BODY_BYTES ? [`The ${p} ${when as string} are more than one request to the server may hold (1 MB).`] : [];
  }))];
}

/** The ids of walls and lights on the map in `from` that are gone or changed in `to`. */
export function touchedIds(from: MapState, to: MapState): { wall: string[]; light: string[] } {
  const ids = (p: 'wallSegments' | 'lights') => {
    const after = new Map(to[p].map((r) => [r.id, r]));
    return from[p].filter((r) => !same(after.get(r.id), r)).map((r) => r.id);
  };
  return { wall: ids('wallSegments'), light: ids('lights') };
}

export function differences(want: MapState, have: MapState, parts: readonly Part[] = PARTS): string[] {
  return parts.flatMap((part) => {
    if (same(want[part], have[part])) return [];
    if (part === 'settings') return [`settings are ${JSON.stringify(have.settings)}, not ${JSON.stringify(want.settings)}`];
    const wanted = new Map(want[part].map((r) => [r.id, r]));
    const found = new Map(have[part].map((r) => [r.id, r]));
    const list = [
      ...want[part].filter((r) => !found.has(r.id)).map((r) => `${part} ${r.id} is not on the map`),
      ...have[part].filter((r) => !wanted.has(r.id)).map((r) => `${part} ${r.id} is on the map and should not be`),
      ...want[part].filter((r) => found.has(r.id) && !same(found.get(r.id), r)).map((r) => `${part} ${r.id} is ${JSON.stringify(found.get(r.id))}, not ${JSON.stringify(r)}`),
    ];
    return list.length > 0 ? list : [`${part} are in another order`];
  });
}
