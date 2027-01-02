// Modified for Mistwarden on 2026-11-24: messages name Mistwarden.
/**
 * What a campaign archive's maps, tokens, walls and lights become on import.
 *
 * An archive is held to what the app itself stores, so everything imported
 * can be opened, edited and saved again. Text or a list over its limit is
 * cut down to it, and the import says so. Something the app cannot store at
 * all, a token with no position or a wall of a kind it does not know, is
 * left out on its own, and the import lists it. A whole map is left out only
 * when the map itself is not one the app could hold, such as one wider than
 * 500 squares.
 *
 * Everything said is collected in an ImportReport, which the import's answer
 * carries, so the person importing learns what changed on the way in.
 */

import { withoutBoons, withoutGrowthOwner } from '../utils/companionGrowth';
import { withItemFields } from '../utils/rules/effects/itemFields';
import { randomUUID } from 'crypto';
import type { z } from 'zod';
import { Prisma } from '@prisma/client';
import {
  ImportMapSchema,
  ImportTokenSchema,
  ImportFogSchema,
  ImportGameSystemSchema,
  CreatureTemplateSchema,
  TokenTemplateImportSchema,
  SpellTemplateImportSchema,
  ItemTemplateImportSchema,
  ClassTemplateImportSchema,
  CHARACTER_OPTION_IMPORT_SCHEMAS,
  SubclassTemplateImportSchema,
  type ImportToken,
  ImportTableSchema,
  ImportNoteSchema,
} from '../validators/campaignImport';
import { mapTableIds, prepareRows } from './randomTables';
import { withAssetAddresses } from './sharedDocumentPictures';
import { MAP_LIMITS, GEOMETRY_MARGIN_SQUARES, wallWithinMap, lightWithinMap } from '../validators/maps';
import { WallSegmentSchema, LightSourceSchema, MAX_WALL_SEGMENTS, MAX_LIGHT_SOURCES } from '../validators/walls';
import { NewAreaSchema, areaOutsideMap, AREA_LIMITS, type NewArea } from '../validators/areas';
import { NewDrawingSchema, drawingOutsideMap, markupLimitReached, archiveShare, DRAWING_LIMITS, MARKUP_SHARES, type MarkupShare } from '../validators/drawings';
import { clampTokenPosition, roundTokenPosition } from '../utils/mapTokens';
import { readCreatureState } from '../utils/creatureState';
import { isHexGrid, type GridFrame } from '../utils/tokenCentre';
import { cutText } from '../utils/cutText';
import { toJson, withEffectsColumn } from '../utils/prisma-json';
import { fromZero } from '../utils/sceneConditions';
import { RETIRED_GAME_SYSTEM } from '../legacy/retiredGameSystem';
import { spellAreaJson } from './spellSeed';
import { withSpellMechanics } from './spellMechanics';
import { importedTravel, importedTravelFrom, type ArchiveIds } from './travelArchive';

// ── The report ──────────────────────────────────────────────────────────────

export type SkippedKind = 'map' | 'token' | 'creature' | 'tokenTemplate' | 'spell' | 'asset';

/** Something the archive held that the import left out, and why. */
export interface SkippedItem {
  kind: SkippedKind;
  name: string;
  reason: string;
}

/**
 * How many changes and how many left-out items an answer lists. An archive
 * from the app has none or a few; a crafted one could have thousands, and
 * the rest are counted.
 */
const MAX_LISTED = 200;

export class ImportReport {
  private readonly warnings: string[] = [];
  private readonly skipped: SkippedItem[] = [];
  private unlisted = 0;

  /** Something imported in a changed form. */
  warn(message: string): void {
    if (this.warnings.length < MAX_LISTED) this.warnings.push(message);
    else this.unlisted++;
  }

  /** Something left out of the import. */
  skip(kind: SkippedKind, name: string, reason: string): void {
    if (this.skipped.length < MAX_LISTED) this.skipped.push({ kind, name, reason });
    else this.unlisted++;
  }

  result(): { warnings: string[]; skipped: SkippedItem[] } {
    const warnings = [...this.warnings];
    if (this.unlisted > 0) warnings.push(`${this.unlisted.toLocaleString('en-US')} more changes and left-out items are not listed here.`);
    return { warnings, skipped: [...this.skipped] };
  }
}

// ── Cutting values down to their limits ─────────────────────────────────────

/** A name to show in the report: trimmed, and cut short when it is long. */
export function label(value: unknown, fallback: string): string {
  if (typeof value !== 'string' || value.trim() === '') return fallback;
  const name = value.trim();
  return name.length > 80 ? `${cutText(name, 80)}…` : name;
}

type Fitted<T> = { ok: true; value: T; cut: PropertyKey[][] } | { ok: false; issue: z.core.$ZodIssue };

/** Replace the value at `path` in `root` by `change` of it, in place. */
function changeAt(root: unknown, path: PropertyKey[], change: (value: unknown) => unknown): void {
  if (path.length === 0) return;
  let holder: unknown = root;
  for (const key of path.slice(0, -1)) {
    if (holder === null || typeof holder !== 'object') return;
    holder = (holder as Record<PropertyKey, unknown>)[key];
  }
  if (holder === null || typeof holder !== 'object') return;
  const last = path[path.length - 1];
  const record = holder as Record<PropertyKey, unknown>;
  record[last] = change(record[last]);
}

/**
 * Parse `value` with `schema`, first cutting any text or list the schema
 * finds too long down to the length it allows. Gives the parsed value and
 * the paths that were cut, or the first problem that cutting cannot fix.
 * `value` itself is never changed.
 */
export function fitToSchema<T>(schema: z.ZodType<T>, value: unknown): Fitted<T> {
  let current = value;
  const cut: PropertyKey[][] = [];
  // Cutting one field can bring the next problem to light; two rounds of
  // cuts cover a list of entries whose text is also too long.
  for (let round = 0; ; round++) {
    const parsed = schema.safeParse(current);
    if (parsed.success) return { ok: true, value: parsed.data, cut };
    const cuttable = parsed.error.issues.filter(
      (issue): issue is z.core.$ZodIssueTooBig =>
        issue.code === 'too_big' && (issue.origin === 'string' || issue.origin === 'array') && typeof issue.maximum === 'number'
    );
    if (cuttable.length === 0 || round === 2) return { ok: false, issue: parsed.error.issues[0] };
    if (current === value) current = structuredClone(value);
    for (const issue of cuttable) {
      const max = Number(issue.maximum);
      changeAt(current, issue.path, (found) =>
        typeof found === 'string' ? cutText(found, max) : Array.isArray(found) ? found.slice(0, max) : found
      );
      cut.push(issue.path);
    }
  }
}

/** A Zod problem in words, with where it was. */
export function describeIssue(issue: z.core.$ZodIssue): string {
  const where = issue.path.length ? ` (${issue.path.map(String).join('.')})` : '';
  return `${issue.message}${where}`;
}

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// ── Maps ────────────────────────────────────────────────────────────────────

export interface MapContext {
  /** The map's place in the archive, from 0. */
  index: number;
  importTokens: boolean;
  /** The new address of an asset the archive names, or null. */
  remapAsset: (ref: string | null | undefined) => string | null;
  /** Whether the asset the archive names `ref` was imported as a map picture. */
  isMapPicture: (ref: string) => boolean;
  /** Whether the asset the archive names `ref` was imported as a token picture. */
  isTokenPicture: (ref: string) => boolean;
  /** The id the scene in this file of the archive gets (`map-3`), or null for no scene of it. Left out, none is known. */
  sceneOf?: ArchiveIds['sceneOf'];
  report: ImportReport;
}

/** A map ready to be written, without its id and campaign. */
export interface PreparedMap {
  data: Omit<Prisma.MapUncheckedCreateInput, 'id' | 'campaignId'>;
  tokenCount: number;
  /** Its drawings, in the archive's order, written once the map is. */
  drawings: PreparedDrawing[];
  /** Its spell areas, in the archive's order, written once the map is. */
  areas: PreparedArea[];
}

interface PlacedToken extends Omit<ImportToken, 'position'> {
  id: string;
  imageUrl: string;
  position: { x: number; y: number };
  characterId: null;
  controlledBy: null;
}

/**
 * What the map in `raw` imports as, or null when the app could not hold it,
 * which is then listed with the reason. Everything said about it goes to
 * the context's report.
 */
export function prepareMap(raw: unknown, ctx: MapContext): PreparedMap | null {
  const { report } = ctx;
  const fallbackName = `Map ${ctx.index + 1}`;
  const rawName = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>).name : undefined;

  const parsed = ImportMapSchema.safeParse(raw);
  if (!parsed.success) {
    report.skip('map', label(rawName, fallbackName), parsed.error.issues[0]?.message ?? 'It is not a map Mistwarden can read.');
    return null;
  }
  const map = parsed.data;

  // The name, as the map routes take it: trimmed, not blank, 200 at most.
  let name = typeof map.name === 'string' ? map.name.trim() : '';
  if (name === '') {
    name = fallbackName;
    report.warn(`${fallbackName} had no name, so it was named "${fallbackName}".`);
  } else if (name.length > MAP_LIMITS.maxNameLength) {
    report.warn(`Map "${label(name, fallbackName)}": shortened its name to ${MAP_LIMITS.maxNameLength} characters.`);
    name = cutText(name, MAP_LIMITS.maxNameLength);
  }
  const say = (what: string) => report.warn(`Map "${label(name, fallbackName)}": ${what}`);

  const grid: GridFrame = {
    width: map.width, height: map.height, gridSize: map.gridSize,
    gridType: map.gridType ?? 'square', gridOffsetX: map.gridOffsetX ?? 0, gridOffsetY: map.gridOffsetY ?? 0,
  };
  // Absent in archives from before snapping could be turned off: snapped, as those maps were.
  const snapTokens = map.snapTokens !== false || isHexGrid(grid);
  // The ids the tokens had in the archive: a journey names the place it has reached by one.
  const tokenIds = new Map<string, string>();
  const tokens = ctx.importTokens ? prepareTokens(map.tokens, grid, snapTokens, name, ctx, tokenIds) : [];
  const ids: ArchiveIds = { sceneOf: ctx.sceneOf ?? (() => null), tokenOf: (id) => tokenIds.get(id) };
  const travel = importedTravel(map.travel, tokens.find((t) => t.party)?.position, grid, ids);
  const travelFrom = importedTravelFrom(map.travelFrom, ids);
  // Walls get new ids: a glyph on a door follows its door to the new one.
  const wallIds = new Map<string, string>();
  const wallSegments = prepareWalls(map.wallSegments, map, say, wallIds);
  const lights = prepareLights(map.lights, map, say);

  // Fog whose grid is not the map's would be rebuilt fully hidden the first
  // time it is used, so it is left behind without a word; fog that cannot be
  // read at all is worth mentioning.
  let fogData: Prisma.InputJsonValue | typeof Prisma.JsonNull = Prisma.JsonNull;
  if (map.fogData !== undefined && map.fogData !== null) {
    const fog = ImportFogSchema.safeParse(map.fogData);
    if (!fog.success) say('reset its fog, which could not be read; every square starts hidden.');
    else if (fog.data.fogCols === map.width && fog.data.fogRows === map.height && fog.data.cellPx === map.gridSize) fogData = fog.data;
  }

  const drawings = prepareDrawings([[map.drawings, 'drawings'], [map.annotations, 'annotations']], map, say);
  const areas = prepareAreas(map.areas, map, say, wallIds);

  // A map's picture and spirit layer can only be map pictures, as on Create
  // Map. One the archive names that came in as a token picture or a sound
  // stays in the campaign's library as that, and the map arrives without it.
  const picture = (ref: string | null | undefined, what: string): string | null => {
    const address = ctx.remapAsset(ref);
    if (address && ref && !ctx.isMapPicture(ref)) {
      say(`left out its ${what}, which was not uploaded as a map picture.`);
      return null;
    }
    return address;
  };
  const imageUrl = picture(map.imageAssetRef, 'picture') || '';
  const spiritLayerUrl = picture(map.spiritLayerAssetRef, 'spirit layer picture');
  // A night picture goes with the map's picture, drawn in its place: none without one.
  const nightImageUrl = imageUrl ? picture(map.nightPictureAssetRef, 'night picture') : null;
  return {
    tokenCount: tokens.length,
    drawings,
    areas,
    data: {
      name,
      imageUrl,
      baseLayerUrl: imageUrl,
      spiritLayerUrl,
      nightImageUrl,
      width: map.width,
      height: map.height,
      gridSize: map.gridSize,
      gridType: grid.gridType,
      gridOffsetX: grid.gridOffsetX,
      gridOffsetY: grid.gridOffsetY,
      // Both sides or neither: one alone is no size.
      pictureWidth: typeof map.pictureWidth === 'number' && typeof map.pictureHeight === 'number' ? map.pictureWidth : null,
      pictureHeight: typeof map.pictureWidth === 'number' && typeof map.pictureHeight === 'number' ? map.pictureHeight : null,
      feetPerSquare: map.feetPerSquare,
      diagonalRule: map.diagonalRule ?? 'flat',
      snapTokens,
      drawnBackground: map.drawnBackground ?? null,
      // Absent in older archives: leave the column defaults, the look they had.
      ...(map.gridColor !== undefined ? { gridColor: map.gridColor } : {}),
      ...(map.gridOpacity !== undefined ? { gridOpacity: map.gridOpacity } : {}),
      ...(map.gridLineWidth !== undefined ? { gridLineWidth: map.gridLineWidth } : {}),
      ...(map.gridLinesHidden !== undefined ? { gridLinesHidden: map.gridLinesHidden } : {}),
      // Absent in archives from before scene templates: an ordinary scene.
      isTemplate: map.isTemplate ?? false,
      folder: map.folder ?? null,
      sortIndex: map.sortIndex ?? null,
      // Never a template's; the importer keeps at most MAX_PINNED_SCENES.
      pinnedAt: map.isTemplate ? null : map.pinnedAt ?? null,
      tokens: tokens as unknown as Prisma.InputJsonValue,
      // Unused: a map's drawings are rows of MapDrawing.
      annotations: [],
      wallSegments: wallSegments as unknown as Prisma.InputJsonValue,
      fogData,
      lightingEnabled: map.lightingEnabled ?? false,
      // Absent in archives from before 1.5.0: leave the column default, which
      // keeps fog on, as those maps always had it.
      ...(map.fogEnabled !== undefined ? { fogEnabled: map.fogEnabled } : {}),
      ...(map.globalIllumination !== undefined ? { globalIllumination: map.globalIllumination } : {}),
      ...(map.explorationEnabled !== undefined ? { explorationEnabled: map.explorationEnabled } : {}),
      // Absent in archives from before C-p08: none.
      ...(map.difficultCells !== undefined ? { difficultCells: map.difficultCells as unknown as Prisma.InputJsonValue } : {}),
      ...(map.sceneConditions !== undefined ? { sceneConditions: fromZero(map.sceneConditions) as unknown as Prisma.InputJsonValue } : {}),
      ...(map.weather ? { weather: map.weather } : {}),
      ...(map.shelteredAreas ? { shelteredAreas: map.shelteredAreas } : {}),
      ...(travel && { travel: toJson(travel) }),
      ...(travelFrom && { travelFrom: toJson(travelFrom) }),
      lights: lights as unknown as Prisma.InputJsonValue,
    },
  };
}

/** A map's tokens, each held to what the token routes store. */
function prepareTokens(
  raw: unknown,
  map: GridFrame,
  snap: boolean,
  mapName: string,
  ctx: MapContext,
  /** Filled with archive id → new id. */
  newIds: Map<string, string>
): PlacedToken[] {
  const { report } = ctx;
  const say = (what: string) => report.warn(`Map "${label(mapName, `Map ${ctx.index + 1}`)}": ${what}`);
  const where = `"${label(mapName, `Map ${ctx.index + 1}`)}"`;
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    say('left out its tokens, which could not be read.');
    return [];
  }

  // A map holds as many tokens as the app lets one hold, the first in its list.
  const listed = raw.slice(0, MAP_LIMITS.maxTokens);
  if (raw.length > listed.length) {
    report.skip(
      'token',
      `${count(raw.length - listed.length, 'token')} on ${where}`,
      `A map can hold ${MAP_LIMITS.maxTokens.toLocaleString('en-US')} tokens. These were the last in its list.`
    );
  }

  const tally = { names: 0, notes: 0, statBlocks: 0, statBlocksDropped: 0, moved: 0, pictures: 0 };
  const tokens: PlacedToken[] = [];
  for (const entry of listed) {
    let fitted = fitToSchema(ImportTokenSchema, entry);
    // A stat block that cannot be made to fit costs the token only it.
    if (!fitted.ok && fitted.issue.path[0] === 'statBlock' && entry !== null && typeof entry === 'object') {
      fitted = fitToSchema(ImportTokenSchema, { ...entry, statBlock: null });
      if (fitted.ok) tally.statBlocksDropped++;
    }
    if (!fitted.ok) {
      const name = entry !== null && typeof entry === 'object' ? (entry as Record<string, unknown>).name : undefined;
      report.skip('token', `"${label(name, 'Unnamed token')}" on ${where}`, describeIssue(fitted.issue));
      continue;
    }
    const cutFields = new Set(fitted.cut.map((path) => path[0]));
    if (cutFields.has('name')) tally.names++;
    if (cutFields.has('notes')) tally.notes++;
    if (cutFields.has('statBlock')) tally.statBlocks++;

    // What a creature spent is not carried over, nor its form (utils/creatureState.ts): it arrives at its true size.
    const { characterId, creatureState } = entry as { characterId?: unknown; creatureState?: unknown };
    const trueSize = characterId ? undefined : readCreatureState(creatureState).form?.size;
    const token = trueSize ? { ...fitted.value, size: trueSize } : fitted.value;
    // Whole squares where the map's tokens snap, hundredths where they do
    // not, as the token routes store them, with the whole footprint on the map.
    const square = snap ? { x: Math.round(token.position.x), y: Math.round(token.position.y) } : roundTokenPosition(token.position);
    const position = clampTokenPosition(square, token.size, map);
    if (position.x !== token.position.x || position.y !== token.position.y) tally.moved++;

    // A token's picture can only be a token picture, as on the token routes.
    // One the archive names that came in as a map picture or a sound stays
    // in the campaign's library as that, and the token arrives without it.
    let imageUrl = ctx.remapAsset(token.imageUrl) || '';
    if (imageUrl && token.imageUrl && !ctx.isTokenPicture(token.imageUrl)) {
      imageUrl = '';
      tally.pictures++;
    }

    const id = randomUUID();
    const had = (entry as { id?: unknown }).id;
    if (typeof had === 'string') newIds.set(had, id);
    // Nor are the features of its summoner.
    const without = withoutBoons(token);
    tokens.push({
      ...without,
      // One party a map: a second one of the archive is a plain token.
      party: token.party && !tokens.some((t) => t.party) ? true : undefined,
      sceneId: token.sceneId ? ctx.sceneOf?.(token.sceneId) ?? null : undefined,
      // A substance is an object's alone, as the token routes hold it.
      object: token.type === 'object' ? token.object : undefined,
      siege: token.type === 'object' ? token.siege : undefined,
      id,
      imageUrl,
      position,
      // Whom a companion grows with is a character of the campaign it came from, as its sheet is.
      ...(without.statBlock && { statBlock: withoutGrowthOwner(without.statBlock) }),
      characterId: null,
      controlledBy: null,
    });
  }

  if (tally.names) say(`shortened the names of ${count(tally.names, 'token')} to 200 characters.`);
  if (tally.notes) say(`shortened the notes of ${count(tally.notes, 'token')} to 5,000 characters.`);
  if (tally.statBlocks) say(`shortened text or lists in the stat blocks of ${count(tally.statBlocks, 'token')} to what the app keeps.`);
  if (tally.statBlocksDropped) {
    say(`left the stat block off ${count(tally.statBlocksDropped, 'token')}, which the app cannot store; ${tally.statBlocksDropped === 1 ? 'the token was' : 'the tokens were'} kept.`);
  }
  if (tally.moved) say(`moved ${count(tally.moved, 'token')} onto whole squares inside the map.`);
  if (tally.pictures) {
    const one = tally.pictures === 1;
    say(`left out the ${one ? 'picture' : 'pictures'} of ${count(tally.pictures, 'token')}, which ${one ? 'was' : 'were'} not uploaded as ${one ? 'a token picture' : 'token pictures'}.`);
  }
  return tokens;
}

type MapGeometry = { width: number; height: number; gridSize: number };

/**
 * A map's walls and doors, each as the wall routes store one, with a new
 * id: ids from an archive were never checked, and two walls sharing one
 * were each edited and deleted as the other.
 */
function prepareWalls(raw: unknown, map: MapGeometry, say: (what: string) => void, newIds?: Map<string, string>): unknown[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    say('left out its walls, which could not be read.');
    return [];
  }
  const walls: z.infer<typeof WallSegmentSchema>[] = [];
  let invalid = 0;
  let outside = 0;
  for (const entry of raw) {
    const parsed = WallSegmentSchema.safeParse({ ...(entry !== null && typeof entry === 'object' ? entry : {}), id: randomUUID() });
    if (!parsed.success) invalid++;
    else if (!wallWithinMap(parsed.data, map)) outside++;
    else {
      walls.push(parsed.data);
      // The id it had in the archive, for a glyph on this door (prepareAreas).
      const was = (entry as { id?: unknown }).id;
      if (newIds && typeof was === 'string') newIds.set(was, parsed.data.id);
    }
  }
  const kept = walls.slice(0, MAX_WALL_SEGMENTS);
  if (invalid) say(`left out ${count(invalid, 'wall or door', 'walls or doors')} the app cannot store.`);
  if (outside) say(`left out ${count(outside, 'wall or door', 'walls or doors')} more than ${GEOMETRY_MARGIN_SQUARES} squares outside the map.`);
  if (walls.length > kept.length) {
    say(`left out the last ${count(walls.length - kept.length, 'wall or door', 'walls or doors')}: a map can hold ${MAX_WALL_SEGMENTS.toLocaleString('en-US')}.`);
  }
  return kept;
}

/**
 * A drawing ready to be written, without its map, id, author and time, and
 * the share of the markup layer it goes back to: the GM's is written as the
 * importing GM's, the players' with no author.
 */
export type PreparedDrawing = Omit<Prisma.MapDrawingCreateManyInput, 'id' | 'mapId' | 'authorId' | 'createdAt' | 'pattern' | 'stamp'> & {
  share: MarkupShare;
};

/** A share by the name an import's warnings give it. */
const SHARE_NAMES: Record<MarkupShare, string> = { GM: "the DM's share", PLAYERS: "the players' share" };

/**
 * A map's drawings, from its file's `drawings`, where an export writes
 * them, and its `annotations`, which an export writes empty: releases up
 * to 1.5.4 store an archive's annotations and send them to every member,
 * so a drawing for the GM alone must never be there. Each entry of either
 * is held to what `drawing:add` stores and to the region the map's walls
 * may reach, and goes back to the share of the markup layer it names
 * (archiveShare), each share held to its room (markupLimitReached).
 * Archives from before drawings existed carry `[]` in `annotations`, and
 * some carried records of another shape, which nothing drew; what is not a
 * drawing is left out and counted.
 */
function prepareDrawings(sources: Array<[unknown, string]>, map: MapGeometry, say: (what: string) => void): PreparedDrawing[] {
  const entries: unknown[] = [];
  for (const [raw, what] of sources) {
    if (raw === undefined || raw === null) continue;
    if (Array.isArray(raw)) entries.push(...raw);
    else say(`left out its ${what}, which could not be read.`);
  }
  const drawings: PreparedDrawing[] = [];
  const left = { invalid: 0, outside: 0 };
  const shares = {
    GM: { drawings: 0, points: 0, overCount: 0, overPoints: 0 },
    PLAYERS: { drawings: 0, points: 0, overCount: 0, overPoints: 0 },
  };
  for (const entry of entries) {
    const parsed = NewDrawingSchema.safeParse(entry);
    if (!parsed.success) {
      left.invalid++;
      continue;
    }
    if (drawingOutsideMap(parsed.data.points, map)) {
      left.outside++;
      continue;
    }
    const share = archiveShare(entry, parsed.data.audience);
    const held = shares[share];
    const limit = markupLimitReached({ share, drawings: held.drawings, points: held.points }, parsed.data.points.length);
    if (limit === 'drawings') held.overCount++;
    else if (limit === 'points') held.overPoints++;
    else {
      held.drawings++;
      held.points += parsed.data.points.length;
      drawings.push({ ...parsed.data, share });
    }
  }
  if (left.invalid) say(`left out ${count(left.invalid, 'drawing')} the app cannot store.`);
  if (left.outside) say(`left out ${count(left.outside, 'drawing')} more than ${GEOMETRY_MARGIN_SQUARES} squares outside the map.`);
  for (const share of [...MARKUP_SHARES].reverse()) {
    const { overCount, overPoints } = shares[share];
    const room = DRAWING_LIMITS.markupShares[share];
    if (overCount) {
      say(`left out the last ${count(overCount, 'drawing')} of ${SHARE_NAMES[share]}: each share of a map's markup layer holds ${room.drawings.toLocaleString('en-US')}.`);
    }
    if (overPoints) {
      say(`left out ${count(overPoints, 'drawing')} of ${SHARE_NAMES[share]} past the ${room.points.toLocaleString('en-US')} points each share of a map's markup layer holds.`);
    }
  }
  return drawings;
}

/** An area ready to be written, without its map, id, author and time, and the share it goes back to. */
export type PreparedArea = NewArea & { share: MarkupShare };

/**
 * A map's spell areas, from its file's `areas`: each held to what `area:add`
 * stores, placed on the map, and each share to its room (AREA_LIMITS); the
 * rest are left out and counted.
 */
function prepareAreas(raw: unknown, map: MapGeometry, say: (what: string) => void, wallIds: ReadonlyMap<string, string> = new Map()): PreparedArea[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    say('left out its spell areas, which could not be read.');
    return [];
  }
  const areas: PreparedArea[] = [];
  const held: Record<MarkupShare, number> = { GM: 0, PLAYERS: 0 };
  let left = 0;
  for (const entry of raw) {
    const parsed = NewAreaSchema.safeParse(entry);
    const share = parsed.success ? archiveShare(entry, parsed.data.audience) : 'PLAYERS';
    if (!parsed.success || areaOutsideMap(parsed.data, map) || held[share] >= AREA_LIMITS.perShare) {
      left++;
      continue;
    }
    held[share]++;
    // A glyph on a door names the door by the id it had there; one whose door was left out goes off at the GM's word.
    const door = parsed.data.triggerDoorId ? wallIds.get(parsed.data.triggerDoorId) ?? null : null;
    const warded = parsed.data.triggerOn === 'door' ? { triggerDoorId: door, triggerOn: door ? 'door' as const : 'manual' as const } : {};
    // A concentration names a character of the campaign it came from: the imported area lasts until ended, by hand or its clock.
    areas.push({ ...parsed.data, ...warded, concentrationOf: null, casterCharacterId: null, share });
  }
  if (left) say(`left out ${count(left, 'spell area')} the app cannot store.`);
  return areas;
}

/** A map's lights, each as the light routes store one, with a new id. */
function prepareLights(raw: unknown, map: MapGeometry, say: (what: string) => void): unknown[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    say('left out its lights, which could not be read.');
    return [];
  }
  const lights: z.infer<typeof LightSourceSchema>[] = [];
  let invalid = 0;
  let outside = 0;
  for (const entry of raw) {
    const parsed = LightSourceSchema.safeParse({ ...(entry !== null && typeof entry === 'object' ? entry : {}), id: randomUUID() });
    if (!parsed.success) invalid++;
    else if (!lightWithinMap(parsed.data, map)) outside++;
    else lights.push(parsed.data);
  }
  const kept = lights.slice(0, MAX_LIGHT_SOURCES);
  if (invalid) say(`left out ${count(invalid, 'light')} the app cannot store.`);
  if (outside) say(`left out ${count(outside, 'light')} more than ${GEOMETRY_MARGIN_SQUARES} squares outside the map.`);
  if (lights.length > kept.length) say(`left out the last ${count(lights.length - kept.length, 'light')}: a map can hold ${MAX_LIGHT_SOURCES}.`);
  return kept;
}

// ── Game systems ────────────────────────────────────────────────────────────

/**
 * The game system an archive names, or null with a word in the report when
 * it is not one this server supports. `whose` begins the report's sentence:
 * "The campaign's", or `Creature "Wolf": its`. A system's value from an
 * older version is read as its new one. The value of the unreleased system
 * the database enum held until 1.7.0, which an archive made from a row
 * stored with it names, is reported with `noLongerSupported` instead, which
 * does not repeat it.
 */
export function importedGameSystem(
  value: unknown,
  whose: string,
  noLongerSupported: string,
  report: ImportReport,
): z.infer<typeof ImportGameSystemSchema> | null {
  const parsed = ImportGameSystemSchema.safeParse(value);
  if (parsed.success) return parsed.data ?? null;
  if (value === RETIRED_GAME_SYSTEM) {
    report.warn(noLongerSupported);
    return null;
  }
  const named = typeof value === 'string' ? ` "${label(value, '')}"` : '';
  report.warn(`${whose} game system${named} is not one this server knows, so it was imported with none.`);
  return null;
}

// ── Creatures and token templates ───────────────────────────────────────────

export interface LibraryContext {
  remapAsset: (ref: string | null | undefined) => string | null;
  /** Whether the asset the archive names `ref` was imported as a token picture. */
  isTokenPicture: (ref: string) => boolean;
  report: ImportReport;
}

/**
 * A creature's or template's picture, as the routes take one: only a token
 * picture. Any other the archive names stays in the campaign's library as
 * what it was uploaded as, and the item arrives without it.
 */
function libraryPicture(ref: string | null | undefined, ctx: LibraryContext, whose: string): string | null {
  const address = ctx.remapAsset(ref);
  if (address && ref && !ctx.isTokenPicture(ref)) {
    ctx.report.warn(`${whose}: left out its picture, which was not uploaded as a token picture.`);
    return null;
  }
  return address;
}

/** The fields of a creature or template, in words, for the report. */
const FIELD_WORDS: Record<string, string> = {
  name: 'name',
  challengeRating: 'challenge rating',
  creatureType: 'creature type',
  alignment: 'alignment',
  notes: 'notes',
};

/** Say which of an item's fields were cut, apart from its stat block. */
function sayCut(cut: PropertyKey[][], say: (what: string) => void): void {
  const fields = [...new Set(cut.map((path) => String(path[0])))].filter((field) => field !== 'statBlock');
  if (fields.length > 0) say(`shortened its ${fields.map((f) => FIELD_WORDS[f] ?? f).join(', ')} to the length the app keeps.`);
  if (cut.some((path) => path[0] === 'statBlock')) say('shortened text or lists in its stat block to what the creature editor keeps.');
}

type CreatureRow = Omit<Prisma.CreatureTemplateCreateManyInput, 'id' | 'createdById' | 'campaignId'>;

/**
 * A custom creature from the archive, held to what the creature editor
 * saves, or null when it has no stat block the app can store; it is then
 * listed with the reason.
 */
export function prepareCreature(raw: unknown, ctx: LibraryContext): CreatureRow | null {
  const fallback = 'Unnamed creature';
  const rawName = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>).name : undefined;
  const fitted = fitToSchema(CreatureTemplateSchema, raw);
  if (!fitted.ok) {
    ctx.report.skip('creature', label(rawName, fallback), describeIssue(fitted.issue));
    return null;
  }
  const c = fitted.value;
  const whose = `Creature "${label(c.name, fallback)}"`;
  sayCut(fitted.cut, (what) => ctx.report.warn(`${whose}: ${what}`));
  return {
    name: c.name,
    gameSystem: importedGameSystem(
      c.gameSystem,
      `${whose}: its`,
      `${whose}: its game system is no longer supported, so it was imported with none.`,
      ctx.report,
    ),
    source: 'custom',
    challengeRating: c.challengeRating || null,
    creatureType: c.creatureType || null,
    alignment: c.alignment || null,
    imageUrl: libraryPicture(c.imageAssetRef, ctx, whose),
    statBlock: withoutGrowthOwner(c.statBlock) as Prisma.InputJsonValue,
    size: (c.size || { width: 1, height: 1 }) as Prisma.InputJsonValue,
    disposition: c.disposition || 'hostile',
    displayMode: c.displayMode || 'pog',
  };
}

type TokenTemplateRow = Omit<Prisma.TokenTemplateCreateManyInput, 'id' | 'createdById' | 'campaignId'>;

/**
 * A token template from the archive, held to what the template routes
 * save, or null when it cannot be stored; it is then listed with the
 * reason. A stat block that cannot be made to fit is left off on its own.
 */
export function prepareTokenTemplate(raw: unknown, ctx: LibraryContext): TokenTemplateRow | null {
  const fallback = 'Unnamed template';
  const rawName = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>).name : undefined;
  let fitted = fitToSchema(TokenTemplateImportSchema, raw);
  let droppedStatBlock = false;
  if (!fitted.ok && fitted.issue.path[0] === 'statBlock' && raw !== null && typeof raw === 'object') {
    fitted = fitToSchema(TokenTemplateImportSchema, { ...raw, statBlock: null });
    droppedStatBlock = fitted.ok;
  }
  if (!fitted.ok) {
    ctx.report.skip('tokenTemplate', label(rawName, fallback), describeIssue(fitted.issue));
    return null;
  }
  const t = fitted.value;
  const whose = `Token template "${label(t.name, fallback)}"`;
  sayCut(fitted.cut, (what) => ctx.report.warn(`${whose}: ${what}`));
  if (droppedStatBlock) ctx.report.warn(`${whose}: left off its stat block, which the app cannot store; the template was kept.`);
  return {
    name: t.name,
    imageUrl: libraryPicture(t.imageAssetRef, ctx, whose),
    type: t.type || 'object',
    disposition: t.disposition || null,
    displayMode: t.displayMode || 'pog',
    size: (t.size || { width: 1, height: 1 }) as Prisma.InputJsonValue,
    notes: t.notes || null,
    hp: t.hp ? (t.hp as Prisma.InputJsonValue) : Prisma.JsonNull,
    showHpBar: t.showHpBar ?? false,
    statBlock: t.statBlock ? (withoutGrowthOwner(t.statBlock) as Prisma.InputJsonValue) : Prisma.JsonNull,
    sightRadius: t.sightRadius ?? null,
    object: t.type === 'object' && t.object ? (t.object as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
    siege: t.type === 'object' && t.siege ? (t.siege as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
  };
}

type SpellRow = Omit<Prisma.SpellTemplateCreateManyInput, 'id' | 'createdById' | 'campaignId'>;

/**
 * A campaign's own spell from the archive, held to what the Spell Library
 * saves, or null when it cannot be stored; it is then listed with the reason.
 */
export function prepareSpell(raw: unknown, report: ImportReport): SpellRow | null {
  const fallback = 'Unnamed spell';
  const rawName = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>).name : undefined;
  const fitted = fitToSchema(SpellTemplateImportSchema, raw);
  if (!fitted.ok) {
    report.skip('spell', label(rawName, fallback), describeIssue(fitted.issue));
    return null;
  }
  const { area, gameSystem, ...spell } = fitted.value;
  const whose = `Spell "${label(spell.name, fallback)}"`;
  sayCut(fitted.cut, (what) => report.warn(`${whose}: ${what}`));
  return {
    ...withSpellMechanics(spell),
    gameSystem: importedGameSystem(gameSystem, `${whose}: its`, `${whose}: its game system is no longer supported, so it was imported with none.`, report),
    source: 'custom',
    area: spellAreaJson(area),
  };
}

type ClassRow = Omit<Prisma.ClassTemplateCreateManyInput, 'id' | 'createdById' | 'campaignId'>;
type SubclassRow = Omit<Prisma.SubclassTemplateCreateManyInput, 'id' | 'createdById' | 'campaignId'>;

/**
 * A campaign's own class or subclass from the archive, held to what the class
 * library stores, its source kept; or null, said among the warnings, when it
 * cannot be stored. Added for Mistwarden on 2026-12-06.
 */
export function prepareClass(raw: unknown, report: ImportReport, kind: 'class'): ClassRow | null;
export function prepareClass(raw: unknown, report: ImportReport, kind: 'subclass'): SubclassRow | null;
export function prepareClass(raw: unknown, report: ImportReport, kind: 'class' | 'subclass'): ClassRow | SubclassRow | null {
  const fallback = `Unnamed ${kind}`;
  const rawName = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>).name : undefined;
  const fitted = fitToSchema<z.infer<typeof ClassTemplateImportSchema> | z.infer<typeof SubclassTemplateImportSchema>>(
    kind === 'class' ? ClassTemplateImportSchema : SubclassTemplateImportSchema, raw);
  if (!fitted.ok) {
    report.warn(`Left out ${kind} "${label(rawName, fallback)}": ${describeIssue(fitted.issue)}`);
    return null;
  }
  const { gameSystem, ...row } = fitted.value;
  const whose = `${kind === 'class' ? 'Class' : 'Subclass'} "${label(row.name, fallback)}"`;
  sayCut(fitted.cut, (what) => report.warn(`${whose}: ${what}`));
  return {
    ...row,
    gameSystem: importedGameSystem(gameSystem, `${whose}: its`, `${whose}: its game system is no longer supported, so it was imported with none.`, report),
  } as ClassRow | SubclassRow;
}

/** A species', background's or feat's row; their columns are the same. */
type OptionRow = Omit<Prisma.FeatTemplateCreateManyInput, 'id' | 'createdById' | 'campaignId'>;

/**
 * A campaign's own species, background or feat from the archive, as
 * prepareClass does a class: its source kept, or null, said among the
 * warnings. Added for Mistwarden on 2026-12-06.
 */
export function prepareCharacterOption(raw: unknown, report: ImportReport, kind: keyof typeof CHARACTER_OPTION_IMPORT_SCHEMAS): OptionRow | null {
  const rawName = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>).name : undefined;
  const fitted = fitToSchema<{ name: string; gameSystem?: unknown } & Record<string, unknown>>(CHARACTER_OPTION_IMPORT_SCHEMAS[kind], raw);
  if (!fitted.ok) {
    report.warn(`Left out ${kind} "${label(rawName, `Unnamed ${kind}`)}": ${describeIssue(fitted.issue)}`);
    return null;
  }
  const { gameSystem, ...row } = fitted.value;
  const whose = `${kind.charAt(0).toUpperCase()}${kind.slice(1)} "${label(row.name, `Unnamed ${kind}`)}"`;
  sayCut(fitted.cut, (what) => report.warn(`${whose}: ${what}`));
  return {
    ...row,
    gameSystem: importedGameSystem(gameSystem, `${whose}: its`, `${whose}: its game system is no longer supported, so it was imported with none.`, report),
  } as OptionRow;
}

type ItemRow = Omit<Prisma.ItemTemplateCreateManyInput, 'id' | 'createdById' | 'campaignId' | 'baseItemId'>;

/**
 * A campaign's own item from the archive, held to what the Item Library
 * saves, with the instance item it overrides named by source and name; or
 * null when it cannot be stored, which is said among the warnings (the
 * import window lists left-out maps, tokens, creatures and spells by kind).
 */
export function prepareItem(raw: unknown, report: ImportReport): { row: ItemRow; base: { source: string; name: string } | null } | null {
  const fallback = 'Unnamed item';
  const rawName = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>).name : undefined;
  const fitted = fitToSchema(ItemTemplateImportSchema, raw);
  if (!fitted.ok) {
    report.warn(`Left out item "${label(rawName, fallback)}": ${describeIssue(fitted.issue)}`);
    return null;
  }
  const { gameSystem, base, ...fields } = fitted.value;
  const whose = `Item "${label(fields.name, fallback)}"`;
  // An archive made before the editor's structured fields carries only their text: read from it.
  const item = withItemFields(null, fields);
  if (typeof item === 'string') {
    report.warn(`Left out ${whose.charAt(0).toLowerCase()}${whose.slice(1)}: ${item}`);
    return null;
  }
  sayCut(fitted.cut, (what) => report.warn(`${whose}: ${what}`));
  return {
    row: {
      ...withEffectsColumn(item),
      gameSystem: importedGameSystem(gameSystem, `${whose}: its`, `${whose}: its game system is no longer supported, so it was imported with none.`, report),
    },
    base: base ?? null,
  };
}

/**
 * One of the archive's notes as a row to create: in its folder and place, shared with the players where it was, and its
 * text showing the import's own copies of the pictures. Null, and said, for one that cannot be read.
 */
export function prepareNote(raw: unknown, addressOf: (assetId: string) => string | undefined, importedAt: Date, report: ImportReport) {
  const parsed = ImportNoteSchema.safeParse(raw);
  if (!parsed.success) {
    const title = raw && typeof raw === 'object' ? (raw as { title?: unknown }).title : null;
    report.warn(`Note "${label(typeof title === 'string' ? title : null, 'unnamed')}" could not be read, so it was left out.`);
    return null;
  }
  const { createdAt, updatedAt, ...note } = parsed.data;
  let missing = false;
  const content = withAssetAddresses(note.content, (id) => {
    const address = addressOf(id);
    missing ||= !address;
    return address;
  });
  if (missing) report.warn(`Note "${label(note.title, 'unnamed')}": the archive does not hold every picture or file it names, so those links stay as they were.`);
  // Only lore is shared. The players of the new campaign are shown it from now on.
  const shared = note.shared && note.kind === 'lore';
  const made = createdAt ? new Date(createdAt) : importedAt;
  return { ...note, content, shared, sharedAt: shared ? importedAt : null, createdAt: made, updatedAt: updatedAt ? new Date(updatedAt) : made };
}

/**
 * The archive's random tables as rows to create, each under a new id, its
 * rows naming the import's own copies. A table that cannot be read, or whose
 * rows do not cover its die, is left out; a row that named it, or a table the
 * archive does not hold, keeps its text and rolls on nothing. A library table
 * a row names stays named: this instance may have it, or get it later.
 */
export function prepareTables(raws: readonly unknown[], report: ImportReport, campaignId: string, /** Filled with archive id → new id. */ newIds = new Map<string, string>()): Prisma.CampaignTableCreateManyInput[] {
  const importedAt = Date.now();
  const tables = raws.flatMap((raw, i) => {
    const parsed = ImportTableSchema.safeParse(raw);
    const prepared = parsed.success ? prepareRows(parsed.data.die, parsed.data.rows) : null;
    if (!parsed.success || !prepared?.ok) {
      report.warn(`Random table ${i + 1} of the archive could not be read, so it was left out.`);
      return [];
    }
    const id = randomUUID();
    if (parsed.data.id) newIds.set(parsed.data.id, id);
    // A creation time of its own each, so they are listed in the archive's order.
    return [{ id, name: parsed.data.name, die: parsed.data.die, rows: prepared.rows, createdAt: new Date(importedAt + i) }];
  });
  return tables.map((table) => ({
    ...table,
    campaignId,
    rows: toJson(mapTableIds(table.rows, (tableId) => {
      const named = newIds.get(tableId);
      return named !== table.id ? named : undefined;
    })),
  }));
}
