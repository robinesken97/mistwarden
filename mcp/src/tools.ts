// Added for Mistwarden on 2026-11-27.
// The tools. Their descriptions are what the assistant reads, so they carry
// the units, origins and limits.

import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { type Settings, writePrivateJson } from './config.ts';
import { assertPlaceable, calibrate, cellFromTop, fogCellsInRect, gridForPicture, isHexMap, sizeOnMap, topRowOf } from './coords.ts';
import { readTextFile, searchFiles, walkFiles } from './files.ts';
import {
  assertBackedUp, assertEditable, assertNewName, assertNotLive, assertPlayable, assertTableAction, assertUuid, GuardError, inMap, Manifest, resolveInRoot,
} from './guards.ts';
import { type Api, ApiError, callScope, newCallScope, SentTooLate } from './http.ts';
import { pictureInfo } from './image.ts';
import {
  countsOf, differences, doorFields, type MapState, type MapUndo, parsePlan, parseUndo, type Part, PARTS, plannedState, same, stateOf, touchedIds, undoMismatches, unsavable, wallType,
} from './mapPlan.ts';

// ---- Shapes the server answers with (only the fields used here) -----------

interface Member { userId: string; role: string; user?: { displayName?: string } }
interface Cell { x: number; y: number }
interface MapRow {
  id: string; name: string; width: number; height: number; gridSize: number; feetPerSquare?: number;
  gridType?: string; gridOffsetX?: number; gridOffsetY?: number; snapTokens?: boolean;
  lightingEnabled?: boolean; fogEnabled?: boolean; globalIllumination?: boolean; explorationEnabled?: boolean;
  gridColor?: string; gridOpacity?: number; gridLineWidth?: number; gridLinesHidden?: boolean; pictureWidth?: number | null; pictureHeight?: number | null; isTemplate?: boolean; folder?: string | null; pinnedAt?: string | null;
  nightImageUrl?: string | null; difficultCells?: Cell[] | null; fogData?: FogState | null;
  tokens?: TokenRow[]; wallSegments?: WallRow[]; lights?: LightRow[];
}
interface Campaign { id: string; name: string; userRole: string; currentMapId: string | null; useCreatureSize?: boolean; memberships: Member[]; maps: MapRow[] }
interface CarriedLight { brightRadius: number; dimRadius: number; color: string; enabled: boolean; flicker?: boolean }
interface TokenRow {
  id: string; name: string; position: { x: number; y: number }; size: { width: number; height: number };
  visible: boolean; controlledBy: string | null; sightRadius?: number; effectSightRadius?: number; formSight?: { darkvision: number }; type?: string; disposition?: string | null; layer?: string;
  mountedOn?: string | null; visionEnabled?: boolean;
  hp?: { current: number; max: number; temp: number } | null; conditions?: string[]; initiative?: number | null; rotation?: number;
  light?: CarriedLight | null; showHpBar?: boolean; displayMode?: string; creatureTemplateId?: string | null; characterId?: string | null;
  imageUrl?: string | null;
}

/** How a token picture sits in its circle (PATCH /api/assets/:id/framing). */
interface Framing { focusX: number; focusY: number; zoom: number }

/** The asset id a token's imageUrl names (a bare id or /api/assets/tokens/<id>), or null. */
function pictureAssetId(imageUrl: string | null | undefined): string | null {
  const last = imageUrl?.replace(/[?#].*$/, '').split('/').pop() ?? '';
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(last) ? last : null;
}
interface Creature {
  id: string; name: string; source: string; campaignId?: string | null; challengeRating: string | null; creatureType: string | null; imageUrl: string | null;
  size: { width: number; height: number } | null; disposition: string | null; displayMode: string | null; statBlock: { hpMax?: number } | null;
}
interface SpellArea { shape: string; sizeFt: number; widthFt?: number | null }
interface Spell { id: string; name: string; source: string; campaignId: string | null; level: number; school: string | null; area: SpellArea | null; element: string; concentration: boolean; castingTimeKind?: string | null; damage?: string | null; saveAbility?: string | null; attackType?: string | null; higherLevel?: string | null; healing?: string | null; projectiles?: number | null; projectilesPerSlot?: number | null; delayedDamage?: string | null; missEffect?: string | null; hpPool?: string | null; saveEffect?: string | null; noCastDamage?: boolean | null; damageAddsUp?: boolean | null; scaledDamage?: string | null; classes?: string[] }
interface WallRow { id: string; x1: number; y1: number; x2: number; y2: number; type: string; secret?: boolean }
interface LightRow { id: string; x: number; y: number; brightRadius: number; dimRadius: number; color: string; enabled: boolean }
interface FogState { fogCols: number; fogRows: number; revealed: boolean[] }

/** What the server answers for one player (GET .../player-view): its own projection of the map, areas and drawings. */
interface PlayerView {
  map: { tokens: Array<TokenRow & { obscured?: boolean }>; wallSegments: WallRow[] };
  areas: Array<{ id: string; label: string | null; shape: string; sizeFt: number; anchorX: number; anchorY: number; effect: string }>;
  drawings: Array<{ id: string; kind: string; text: string | null }>;
  globalLight: boolean;
}

/** The distinct entries of several players' lists; an entry not all of them are sent says who is (seenBy). */
function sentToWhom<T extends object>(lists: Array<{ who: string; items: T[] }>): Array<T & { seenBy?: string[] }> {
  const found = new Map<string, { item: T; who: string[] }>();
  for (const { who, items } of lists) {
    for (const item of items) {
      const key = JSON.stringify(item);
      const entry = found.get(key) ?? { item, who: [] };
      entry.who.push(who);
      found.set(key, entry);
    }
  }
  return [...found.values()].map(({ item, who }) => (who.length === lists.length ? item : { ...item, seenBy: who }));
}

export interface Context {
  api: Api;
  settings: Settings;
}

// ---- Helpers ----------------------------------------------------------------

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });

/** Runs a tool body; a refusal or a server error comes back as the tool's error text instead of a crash. */
function handler<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A) => {
    try {
      // Each call gets its own request budget and its own cache of reads.
      return text(await callScope.run(newCallScope(), () => fn(args)));
    } catch (err) {
      const message = err instanceof GuardError || err instanceof ApiError || err instanceof RangeError ? err.message : String(err instanceof Error ? err.message : err);
      return { ...text(message), isError: true };
    }
  };
}

const id = (what: string) => z.string().uuid().describe(what);
const campaignIdArg = id('Campaign id (from list_campaigns).');
const mapIdArg = id('Map id (from list_maps).');
const pixel = (what: string) => z.number().finite().describe(`${what}, in MAP PIXELS (origin top-left, y grows downward).`);

// Mistwarden, 2026-12-05: folders for scenes and notes (backend validators/folders.ts).
const folderArgs = {
  folder: z.string().max(200).nullable().optional().describe('Folder path, names joined by "/" as in "Act I/Arc C" (at most 4 deep, 200 characters); null or "" is the top level.'),
  position: z.number().int().min(0).max(100_000).optional().describe('Place in its folder, 0 first; past the end is the end. Default: where its name falls in natural order ("Room 2" before "Room 10").'),
};

// Mistwarden, 2026-12-11: the Notes panel's tabs (backend validators/personalNotes.ts); the server enforces who may share.
const noteKindArg = z.enum(['note', 'lore', 'session']).optional().describe('Notes panel tab: note (default), lore or session.');
const noteSharedArg = z.boolean().optional().describe('Lore only: true lets the campaign\'s players read it (read-only); false unshares. The server refuses it for any other kind.');

/** Each item's place within its group (folder), the list being in the server's order. */
function placesIn<T>(items: readonly T[], groupOf: (item: T) => string): number[] {
  const next = new Map<string, number>();
  return items.map((item) => {
    const at = next.get(groupOf(item)) ?? 0;
    next.set(groupOf(item), at + 1);
    return at;
  });
}

const BACKUP_FIRST = 'Before a batch of changes to a campaign, call create_backup once: there is no undo.';
const BACKUP_NEEDED = 'Refused unless create_backup succeeded for this campaign within the last hours (MISTWARDEN_MCP_BACKUP_MAX_AGE_HOURS, default 6).';

let lastInTurn: Promise<unknown> = Promise.resolve();
/** One after the other: two plans for a map side by side would each replace what the other wrote. */
function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const run = lastInTurn.then(fn);
  lastInTurn = run.catch(() => undefined);
  return run;
}

/** A read made once per tool call: later uses in the same call get the same answer. */
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  const memo = callScope.getStore()?.memo;
  if (!memo) return load();
  let hit = memo.get(key) as Promise<T> | undefined;
  if (!hit) {
    hit = load();
    memo.set(key, hit);
    hit.catch(() => memo.delete(key));
  }
  return hit;
}

async function campaignAsGm(ctx: Context, campaignId: string): Promise<{ campaign: Campaign; manifest: Manifest }> {
  assertUuid(campaignId, 'campaignId');
  const { campaign } = await once(`campaign:${campaignId}`, () => ctx.api.json<{ campaign: Campaign }>('GET', `/api/campaigns/${campaignId}`));
  if (campaign.userRole !== 'GM') throw new GuardError(`Refused: this account is not the GM of "${campaign.name}".`);
  return { campaign, manifest: await Manifest.load(ctx.settings.stateDir, campaignId) };
}

/** Read before any change in the call; a change made in the call is not in it. */
async function getMap(ctx: Context, campaignId: string, mapId: string): Promise<MapRow> {
  assertUuid(mapId, 'mapId');
  return (await once(`map:${campaignId}/${mapId}`, () => ctx.api.json<{ map: MapRow }>('GET', `/api/campaigns/${campaignId}/maps/${mapId}`))).map;
}

async function readLocal(ctx: Context, requested: string): Promise<{ file: string; bytes: Buffer }> {
  const file = await resolveInRoot(ctx.settings.fileRoot, requested);
  return { file, bytes: await readFile(file) };
}

/** Into the campaign's library; with campaignId null a global picture, which only a platform admin or asset manager may add. */
async function uploadPicture(ctx: Context, campaignId: string | null, type: 'MAP' | 'TOKEN', name: string, file: string, bytes: Buffer, mime: string) {
  const form = new FormData();
  // Fields before the file, which multipart parsers read in order.
  form.append('type', type);
  form.append('scope', campaignId ? 'CAMPAIGN' : 'GLOBAL');
  if (campaignId) form.append('campaignId', campaignId);
  form.append('name', name);
  form.append('file', new Blob([new Uint8Array(bytes)], { type: mime }), path.basename(file));
  return (await ctx.api.json<{ asset: { id: string } }>('POST', '/api/assets/upload', { form })).asset;
}

function tokenSummary(t: TokenRow, map: MapRow) {
  return {
    id: t.id, name: t.name, x: t.position.x, y: t.position.y,
    // Rows from the top are squares; a hex map's rows are not the map's height.
    topRow: isHexMap(map) ? null : topRowOf(t.position.y, t.size.height, map.height),
    size: t.size.width, visible: t.visible, controlledBy: t.controlledBy, // What holds now, as the map draws it: in a form the form's, and what an effect on the creature gives.
    darkvision: Math.max(t.formSight?.darkvision ?? t.sightRadius ?? 0, t.effectSightRadius ?? 0), type: t.type, layer: t.layer,
    mountedOn: t.mountedOn ?? null, visionEnabled: t.visionEnabled !== false,
  };
}

/** A token with its game state, for list_tokens and the token update tools. */
function tokenDetail(t: TokenRow, map: MapRow, manifest: Manifest) {
  return {
    ...tokenSummary(t, map), disposition: t.disposition ?? null, hp: t.hp ?? null, conditions: t.conditions ?? [], initiative: t.initiative ?? null,
    rotation: t.rotation ?? 0, light: t.light ?? null, showHpBar: t.showHpBar, displayMode: t.displayMode,
    creatureTemplateId: t.creatureTemplateId ?? null, characterId: t.characterId ?? null, createdByThisServer: manifest.has('token', inMap(map.id, t.id)),
  };
}

/** How the grid is drawn for everyone; older servers send none of it, which is the default look. */
const gridLookOf = (map: MapRow) => ({ gridColor: map.gridColor ?? '#000000', gridOpacity: map.gridOpacity ?? 0.4, gridLineWidth: map.gridLineWidth ?? 2, gridLinesHidden: map.gridLinesHidden ?? false });

function fogSummary(fog: FogState) {
  const revealed = fog.revealed.filter(Boolean).length;
  return { revealedCells: revealed, totalCells: fog.revealed.length, columns: fog.fogCols, rows: fog.fogRows };
}

const COORDS =
  'Coordinates: walls, doors, lights and fog rectangles use MAP PIXELS with the origin at the TOP-LEFT corner (y grows downward); ' +
  'the map-pixel frame is width*gridSize by height*gridSize. Tokens use GRID CELLS with the origin at the BOTTOM-LEFT (y grows upward): ' +
  'whole cells, unless the map\'s snapTokens is false, where x and y may lie between squares (kept to hundredths). ' +
  'gridOffsetX/Y move the grid (and fog squares) from the frame\'s corner. On a hex map (gridType hexPointy or hexFlat) a cell is a hex: ' +
  'x counts from the first column and y from the bottom row of hexes whose centres lie in the frame; origin "top-left" is refused there.';

// ---- Registration -------------------------------------------------------------

export function registerTools(server: McpServer, ctx: Context): string[] {
  const names: string[] = [];
  const tool = <S extends z.ZodRawShape>(name: string, description: string, shape: S, fn: (args: z.infer<z.ZodObject<S>>) => Promise<unknown>, readOnly = false) => {
    names.push(name);
    server.registerTool(name, { description, inputSchema: shape, annotations: { readOnlyHint: readOnly, destructiveHint: !readOnly } }, handler(fn) as never);
  };

  // ---- Read ----

  tool('list_campaigns', 'List the campaigns this account belongs to, with its role in each (only GM campaigns can be changed).', {}, async () => {
    const { campaigns } = await ctx.api.json<{ campaigns: Array<Campaign & { userRole: string }> }>('GET', '/api/campaigns');
    return campaigns.map((c) => ({ id: c.id, name: c.name, role: c.userRole, currentMapId: c.currentMapId }));
  }, true);

  tool('get_campaign', 'One campaign: its members (user ids for controlledBy and show_gallery_picture), its maps, and which map the players currently see.', { campaignId: campaignIdArg }, async ({ campaignId }) => {
    assertUuid(campaignId, 'campaignId');
    const { campaign } = await ctx.api.json<{ campaign: Campaign }>('GET', `/api/campaigns/${campaignId}`);
    return {
      id: campaign.id, name: campaign.name, role: campaign.userRole, currentMapId: campaign.currentMapId, useCreatureSize: campaign.useCreatureSize ?? false,
      members: campaign.memberships.map((m) => ({ userId: m.userId, role: m.role, name: m.user?.displayName })),
      maps: campaign.maps.map((m) => ({ id: m.id, name: m.name, isTemplate: m.isTemplate ?? false })),
    };
  }, true);

  tool('list_maps', 'List the maps of a campaign in the order of the Scenes panel (scenes, then templates; the top level, then each folder) with size (squares), grid size (map pixels per square), whether players see it now, whether it is a scene template (isTemplate; never shown to players), its folder (null at the top level) and position there (0 first), whether it is pinned to the top of the Scenes panel (pinned), whether it has a night picture (hasNightPicture), and whether this server created it.', { campaignId: campaignIdArg }, async ({ campaignId }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    const { maps } = await ctx.api.json<{ maps: MapRow[] }>('GET', `/api/campaigns/${campaignId}/maps`);
    const positions = placesIn(maps, (m) => `${m.isTemplate ?? false}/${m.folder ?? ''}`);
    return maps.map((m, i) => ({
      id: m.id, name: m.name, width: m.width, height: m.height, gridSize: m.gridSize,
      gridType: m.gridType ?? 'square', gridOffsetX: m.gridOffsetX ?? 0, gridOffsetY: m.gridOffsetY ?? 0, snapTokens: m.snapTokens ?? true,
      pixelWidth: m.width * m.gridSize, pixelHeight: m.height * m.gridSize, pictureWidth: m.pictureWidth ?? null, pictureHeight: m.pictureHeight ?? null,
      current: m.id === campaign.currentMapId, isTemplate: m.isTemplate ?? false, folder: m.folder ?? null, position: positions[i], pinned: m.pinnedAt != null, hasNightPicture: m.nightImageUrl != null, createdByThisServer: manifest.has('map', m.id),
    }));
  }, true);

  tool('get_map', `One map: size, settings, tokens, walls/doors and lights. ${COORDS} Each token also gets topRow (its top row counted from the top, 0-based).`, {
    campaignId: campaignIdArg, mapId: mapIdArg,
    includeWalls: z.boolean().optional().describe('List every wall segment (default: counts only, plus the doors).'),
  }, async ({ campaignId, mapId, includeWalls }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    const map = await getMap(ctx, campaignId, mapId);
    const walls = map.wallSegments ?? [];
    const byType: Record<string, number> = {};
    for (const w of walls) byType[w.type] = (byType[w.type] ?? 0) + 1;
    return {
      id: map.id, name: map.name, width: map.width, height: map.height, gridSize: map.gridSize, feetPerSquare: map.feetPerSquare,
      gridType: map.gridType ?? 'square', gridOffsetX: map.gridOffsetX ?? 0, gridOffsetY: map.gridOffsetY ?? 0, snapTokens: map.snapTokens ?? true,
      pixelWidth: map.width * map.gridSize, pixelHeight: map.height * map.gridSize, pictureWidth: map.pictureWidth ?? null, pictureHeight: map.pictureHeight ?? null,
      current: map.id === campaign.currentMapId, isTemplate: map.isTemplate ?? false, hasNightPicture: map.nightImageUrl != null, createdByThisServer: manifest.has('map', map.id),
      settings: { lightingEnabled: map.lightingEnabled, fogEnabled: map.fogEnabled, globalIllumination: map.globalIllumination, explorationEnabled: map.explorationEnabled },
      gridLook: gridLookOf(map),
      tokens: (map.tokens ?? []).map((t) => tokenSummary(t, map)),
      wallCounts: byType,
      walls: includeWalls ? walls : walls.filter((w) => w.type !== 'wall' && w.type !== 'window'),
      lights: map.lights ?? [],
    };
  }, true);

  tool('get_player_view', `What the players are sent of a map, shown or not: the server's own answer for one player (userId) or, without userId, for every player of the campaign (seenBy names who, where they differ). Tokens with the name and hit points sent (an empty name is kept from them; no hp field: not sent), areas, drawings with their texts, doors, secret doors that show, whether the map is lit and fogged and the share revealed, and warnings to read before showing it. Text only, no picture. Tokens are in grid cells (bottom-left origin), areas in map pixels.`, {
    campaignId: campaignIdArg, mapId: mapIdArg,
    userId: z.string().optional().describe('One player or spectator of the campaign (user id from get_campaign).'),
  }, async ({ campaignId, mapId, userId }) => {
    if (userId !== undefined) assertUuid(userId, 'userId');
    const { campaign } = await campaignAsGm(ctx, campaignId);
    const map = await getMap(ctx, campaignId, mapId);
    const nameOf = (id: string) => campaign.memberships.find((m) => m.userId === id)?.user?.displayName ?? id;
    const ids = userId ? [userId] : campaign.memberships.filter((m) => m.role === 'PLAYER').map((m) => m.userId);
    const views: Array<PlayerView & { who: string }> = [];
    for (const id of ids.length ? ids : [undefined]) {
      const view = await ctx.api.json<PlayerView>('GET', `/api/campaigns/${campaignId}/maps/${mapId}/player-view${id ? `?userId=${id}` : ''}`);
      views.push({ ...view, who: id ? nameOf(id) : 'a player with no token' });
    }
    const each = <T extends object>(pick: (v: PlayerView) => T[]) => sentToWhom(views.map((v) => ({ who: v.who, items: pick(v) })));

    const tokens = each((v) => v.map.tokens.map((t) => ({
      tokenId: t.id, name: t.name, x: t.position.x, y: t.position.y, ...(t.hp ? { hp: t.hp } : {}), ...(t.obscured ? { obscured: true } : {}),
    })));
    const doors = each((v) => v.map.wallSegments.filter((w) => w.type.startsWith('door')).map((w) => ({ wallId: w.id, type: w.type })));
    const secret = (map.wallSegments ?? []).filter((w) => w.secret).map((w) => w.id);
    const shownSecret = secret.filter((id) => doors.some((d) => d.wallId === id));
    const fog = map.fogEnabled ? (map.fogData?.revealed.filter(Boolean).length ?? 0) / (map.fogData?.revealed.length || 1) : null;
    const globalLight = views[0].globalLight;
    const lightsOn = (map.lights ?? []).filter((l) => l.enabled).length + (map.tokens ?? []).filter((t) => t.light?.enabled).length;

    const warnings: string[] = [];
    if (!ids.length) warnings.push('No player has joined this campaign: this is what a player with no token is sent.');
    if (fog === 0) warnings.push('Nothing is revealed under the fog: players see no part of the map.');
    if (map.lightingEnabled && !globalLight && lightsOn === 0) {
      warnings.push('Dynamic lighting is on, Global light does not apply now and no light is switched on (map or token): players see only what their tokens\' own sight reaches.');
    }
    const unnamed = (map.tokens ?? []).filter((t) => (t as TokenRow & { nameHidden?: boolean }).nameHidden && tokens.some((s) => s.tokenId === t.id));
    if (unnamed.length) warnings.push(`Sent to players with the name kept from them: ${unnamed.map((t) => `${t.name} (${t.id})`).join(', ')}.`);

    return {
      mapId, players: views.map((v) => v.who), shownNow: map.id === campaign.currentMapId,
      lighting: { dynamicLighting: map.lightingEnabled ?? false, globalLightNow: globalLight, lightsOn },
      fog: fog === null ? { enabled: false } : { enabled: true, revealedPercent: Math.round(fog * 1000) / 10 },
      tokens,
      areas: each((v) => v.areas.map((a) => ({ areaId: a.id, label: a.label, shape: a.shape, sizeFt: a.sizeFt, x: a.anchorX, y: a.anchorY, ...(a.effect !== 'none' ? { effect: a.effect } : {}) }))),
      texts: each((v) => v.drawings.filter((d) => d.text).map((d) => ({ drawingId: d.id, text: d.text }))),
      otherDrawings: each((v) => v.drawings.filter((d) => !d.text).map((d) => ({ drawingId: d.id, kind: d.kind }))).length,
      doors,
      secretDoors: { showing: shownSecret, hidden: secret.length - shownSecret.length },
      warnings,
    };
  }, true);

  tool('list_notes', "List this account's own notes in a campaign (titles only; notes are private to their author), in the order of the Notes panel: the top level, then each folder, with the note's folder (null at the top level) and position there (0 first), its kind (note, lore or session) and, for lore, whether it is shared with the players. Optional kind returns only that tab (positions stay those in the full folder).", { campaignId: campaignIdArg, kind: noteKindArg }, async ({ campaignId, kind }) => {
    const { manifest } = await campaignAsGm(ctx, campaignId);
    const { notes } = await ctx.api.json<{ notes: Array<{ id: string; title: string; updatedAt: string; folder?: string | null; sortIndex?: number | null; kind?: string; shared?: boolean }> }>('GET', `/api/campaigns/${campaignId}/notes`);
    const positions = placesIn(notes, (n) => n.folder ?? '');
    return notes.map(({ sortIndex: _stored, ...n }, i) => ({ ...n, folder: n.folder ?? null, position: positions[i], createdByThisServer: manifest.has('note', n.id) })).filter((n) => !kind || (n.kind ?? 'note') === kind);
  }, true);

  tool('get_note', 'Read one of your notes in full (title and Markdown content).', { campaignId: campaignIdArg, noteId: id('Note id (from list_notes).') }, async ({ campaignId, noteId }) => {
    assertUuid(campaignId, 'campaignId');
    assertUuid(noteId, 'noteId');
    return (await ctx.api.json<{ note: unknown }>('GET', `/api/campaigns/${campaignId}/notes/${noteId}`)).note;
  }, true);

  tool('list_gallery', 'List the pictures in the campaign gallery, with folder and whom each is shown to.', { campaignId: campaignIdArg }, async ({ campaignId }) => {
    await campaignAsGm(ctx, campaignId);
    return (await ctx.api.json<{ pictures: unknown[] }>('GET', `/api/campaigns/${campaignId}/gallery`)).pictures;
  }, true);

  // ---- Backup ----

  tool('create_backup', `Download an export of the campaign (maps with their pictures, tokens, notes) to a local folder. The gallery is not in it: a picture shown only in the gallery is lost with its file, and a map picture keeps its file but not its gallery name, folder or sharing. Nor are the instance's imported creatures, spells and items (undo an import with delete_imported_creatures / delete_imported_spells / delete_imported_items). ${BACKUP_FIRST} The delete tools refuse without a recent one. The server allows only a few exports per hour.`, { campaignId: campaignIdArg }, async ({ campaignId }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    const started = Date.now();
    const res = await ctx.api.request('GET', `/api/campaigns/${campaignId}/export`);
    if (!res.ok || !res.body) throw new ApiError(res.status, `Export failed (${res.status}): ${await res.text()}`, null);
    await mkdir(ctx.settings.backupDir, { recursive: true, mode: 0o700 });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(ctx.settings.backupDir, `campaign-${campaignId}-${stamp}.zip`);
    await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), createWriteStream(file, { mode: 0o600 }));
    const { size } = await stat(file);
    await manifest.recordBackup();
    return { campaign: campaign.name, file, bytes: size, seconds: (Date.now() - started) / 1000 };
  });

  // ---- Maps ----

  tool('create_map_from_image', `Create a map (GM-only until shown) from a local picture under MISTWARDEN_MCP_FILE_ROOT (PNG, JPEG, WebP).
Give the grid as gridPx (pixels of the ORIGINAL picture per square) or squaresAcross (number of squares across the picture). The map size in squares is computed from the original picture, so the map-pixel frame equals the original picture's pixels when the picture divides evenly: wall and light coordinates can be read straight off the source file, even though the server shrinks pictures larger than its MAP_PICTURE_MAX_SIDE setting (4096 px by default) on a side for storage.
A night picture (nightPath) is shown instead of the picture while the time of day is a night period; it must have exactly the picture's pixel width and height.
Limits: 1-500 squares per side, 10-500 pixels per square. Refuses a name already used by a map in this campaign unless allowDuplicate is true. ${BACKUP_FIRST}`, {
    campaignId: campaignIdArg,
    path: z.string().describe('Picture path, relative to MISTWARDEN_MCP_FILE_ROOT or absolute inside it.'),
    nightPath: z.string().optional().describe('Night picture path, as path; the same pixel size as the picture.'),
    name: z.string().min(1).max(200),
    gridPx: z.number().positive().optional().describe('Source-picture pixels per square.'),
    squaresAcross: z.number().int().positive().optional().describe('Squares across the picture (used when gridPx is not given).'),
    feetPerSquare: z.number().int().min(1).max(100).optional().describe('Default 5.'),
    allowDuplicate: z.boolean().optional(),
    ...folderArgs,
  }, async (a) => {
    const { campaign, manifest } = await campaignAsGm(ctx, a.campaignId);
    assertNewName('map', a.name, campaign.maps.map((m) => m.name), a.allowDuplicate);
    const { file, bytes } = await readLocal(ctx, a.path);
    const info = pictureInfo(bytes);
    const grid = gridForPicture(info.width, info.height, { gridPx: a.gridPx, squaresAcross: a.squaresAcross });
    // Read and compared before anything is uploaded, so a mismatch leaves nothing behind.
    const night = a.nightPath === undefined ? null : await readLocal(ctx, a.nightPath);
    const nightInfo = night && pictureInfo(night.bytes);
    if (nightInfo && (nightInfo.width !== info.width || nightInfo.height !== info.height)) {
      throw new Error(`The night picture is ${nightInfo.width} x ${nightInfo.height} pixels, the picture ${info.width} x ${info.height}: they must be the same size.`);
    }
    const asset = await uploadPicture(ctx, a.campaignId, 'MAP', a.name, file, bytes, info.mime);
    await manifest.add('asset', [asset.id]);
    const nightAsset = night && nightInfo ? await uploadPicture(ctx, a.campaignId, 'MAP', `${a.name} (night)`, night.file, night.bytes, nightInfo.mime) : null;
    if (nightAsset) await manifest.add('asset', [nightAsset.id]);
    const { mapPictureMaxSide } = await ctx.api.json<{ mapPictureMaxSide: number }>('GET', '/api/config');
    const { map } = await ctx.api.json<{ map: MapRow }>('POST', `/api/campaigns/${a.campaignId}/maps`, {
      json: { name: a.name, imageUrl: asset.id, ...(nightAsset ? { nightImageUrl: nightAsset.id } : {}), width: grid.width, height: grid.height, gridSize: grid.gridSize, feetPerSquare: a.feetPerSquare, folder: a.folder, position: a.position },
    });
    await manifest.add('map', [map.id]);
    return {
      mapId: map.id, name: map.name, width: map.width, height: map.height, gridSize: map.gridSize,
      pixelWidth: map.width * map.gridSize, pixelHeight: map.height * map.gridSize,
      originalPicture: { width: info.width, height: info.height }, hasNightPicture: nightAsset !== null,
      storedPictureShrunk: Math.max(info.width, info.height) > mapPictureMaxSide,
      note: grid.exact ? 'Map pixels equal the original picture pixels.' : 'The picture does not divide evenly into squares: map pixels differ slightly from picture pixels (the picture is stretched to the map).',
    };
  });

  tool('import_uvtt', `Create a map from a local Universal VTT file (.uvtt, .dd2vtt, .df2vtt) under MISTWARDEN_MCP_FILE_ROOT, with its walls, doors and lights. If the server asks for a decision (geometry outside the map, or furniture walls on offer), the answer says so; call again with confirm: true (and includeObjectWalls if wanted). ${BACKUP_FIRST}`, {
    campaignId: campaignIdArg,
    path: z.string(),
    name: z.string().min(1).max(200).optional().describe('Default: the file name without extension.'),
    gridSize: z.number().int().min(10).max(500).optional().describe('Map pixels per square in Mistwarden (default 70); the file geometry is scaled to it.'),
    confirm: z.boolean().optional(),
    includeObjectWalls: z.boolean().optional(),
    allowDuplicate: z.boolean().optional(),
    ...folderArgs,
  }, async (a) => {
    const { campaign, manifest } = await campaignAsGm(ctx, a.campaignId);
    const { file, bytes } = await readLocal(ctx, a.path);
    const name = a.name ?? path.basename(file, path.extname(file)).slice(0, 200);
    assertNewName('map', name, campaign.maps.map((m) => m.name), a.allowDuplicate);
    const form = new FormData();
    form.append('name', name);
    if (a.gridSize !== undefined) form.append('gridSize', String(a.gridSize));
    if (a.confirm) form.append('confirm', 'true');
    if (a.includeObjectWalls) form.append('includeObjectWalls', 'true');
    // A form has no null: an empty folder is the top level, as for the server.
    if (a.folder !== undefined) form.append('folder', a.folder ?? '');
    if (a.position !== undefined) form.append('position', String(a.position));
    form.append('file', new Blob([new Uint8Array(bytes)], { type: 'application/json' }), path.basename(file));
    const res = await ctx.api.request('POST', `/api/campaigns/${a.campaignId}/maps/import-uvtt`, { form });
    const body = (await res.json()) as { map?: MapRow; message?: string; code?: string; [k: string]: unknown };
    if (res.status === 409 && body.code === 'UVTT_IMPORT_NEEDS_CONFIRMATION') return { needsConfirmation: true, ...body };
    if (!res.ok || !body.map) throw new ApiError(res.status, `UVTT import failed (${res.status}): ${body.message ?? JSON.stringify(body)}`, body);
    const map = body.map;
    await manifest.add('map', [map.id]);
    const full = await getMap(ctx, a.campaignId, map.id);
    await manifest.add('wall', (full.wallSegments ?? []).map((w) => inMap(map.id, w.id)));
    await manifest.add('light', (full.lights ?? []).map((l) => inMap(map.id, l.id)));
    return { mapId: map.id, name: map.name, width: map.width, height: map.height, gridSize: map.gridSize, walls: body.wallCount, doors: body.portalCount, lights: body.lightCount };
  });

  const GRID_KEYS = ['gridType', 'width', 'height', 'gridSize', 'gridOffsetX', 'gridOffsetY', 'pictureWidth', 'pictureHeight'] as const;
  const keepTerrain = z.boolean().optional().describe('Change the grid although difficult terrain is painted; its squares are not moved along.');
  /** The server never moves painted squares with the grid, so a change of it takes the caller's word while any are painted. */
  const assertTerrainStays = async (campaignId: string, mapId: string, next: Partial<Pick<MapRow, (typeof GRID_KEYS)[number]>>) => {
    if (!GRID_KEYS.some((k) => next[k] !== undefined)) return;
    const map = await getMap(ctx, campaignId, mapId);
    const now = { gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, pictureWidth: null, pictureHeight: null, ...map };
    const painted = map.difficultCells?.length ?? 0;
    if (!painted || !GRID_KEYS.some((k) => next[k] !== undefined && next[k] !== now[k])) return;
    throw new GuardError(`Refused: ${painted} squares of difficult terrain are painted, and they are not moved along with the grid, so they would lie on other ground or off the map. Clear them (clear_difficult_terrain, all: true) and paint anew afterwards, or pass keepTerrain: true.`);
  };

  tool('update_map_settings', `Change a map's name, size, grid or settings, or pin it to the top of the Scenes panel. Only maps this server created (unless MISTWARDEN_MCP_ALLOW_ANY_EDIT=1), and not the map the players currently see (unless MISTWARDEN_MCP_PLAYER_VISIBLE=1). Turning fog on starts with everything hidden. Changing width, height or gridSize changes the map-pixel frame that walls, lights and fog use. While difficult terrain is painted, a change of the grid, the size or the picture size is refused unless keepTerrain: true, as the painted squares are not moved along.`, {
    campaignId: campaignIdArg, mapId: mapIdArg,
    name: z.string().min(1).max(200).optional(),
    feetPerSquare: z.number().int().min(1).max(100).optional(),
    diagonalRule: z.enum(['flat', 'alternating']).optional(),
    lightingEnabled: z.boolean().optional().describe('Dynamic lighting with walls blocking sight.'),
    fogEnabled: z.boolean().optional().describe('Fog of war; needed before the fog tools work.'),
    globalIllumination: z.boolean().optional().describe('Everything lit, as by daylight.'),
    explorationEnabled: z.boolean().optional().describe('Remember what player tokens have seen.'),
    snapTokens: z.boolean().optional().describe('Tokens stand on whole squares (default). Off lets tokens stop between squares; turning it on moves every token to its nearest square. A hex map always snaps.'),
    gridType: z.enum(['square', 'hexPointy', 'hexFlat']).optional(),
    gridOffsetX: z.number().finite().optional().describe('Moves the grid (and fog squares) right, in map pixels.'),
    gridOffsetY: z.number().finite().optional().describe('Moves the grid (and fog squares) down, in map pixels.'),
    width: z.number().int().min(1).max(500).optional().describe('Map width in squares.'),
    height: z.number().int().min(1).max(500).optional().describe('Map height in squares.'),
    gridSize: z.number().min(10).max(500).optional().describe('Map pixels per square (may have decimals).'),
    pictureWidth: z.number().min(1).max(250_000).nullable().optional().describe('The picture\'s own width on the map, in map pixels from the top-left, with pictureHeight (both or neither); null (both) stretches it over the frame.'),
    pictureHeight: z.number().min(1).max(250_000).nullable().optional().describe('The picture\'s own height on the map, in map pixels; see pictureWidth.'),
    gridColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('Grid colour for everyone, as #rrggbb (default #000000; #ffffff for white).'),
    gridOpacity: z.number().min(0.1).max(1).optional().describe('How opaque the grid is, 0.1 to 1 (default 0.4).'),
    gridLineWidth: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional().describe('Grid line width on screen: 1 thin, 2 medium (default), 3 thick.'),
    gridLinesHidden: z.boolean().optional().describe('Hide the drawn grid lines for everyone, for a picture that has its own grid. Snapping, measuring and fog squares keep using the grid.'),
    pinned: z.boolean().optional().describe('Pin the scene to the top of the GM\'s Scenes panel (true) or unpin it (false). At most 6 pinned per campaign; a template cannot be pinned.'),
    nightPicturePath: z.string().nullable().optional().describe('A local picture under MISTWARDEN_MCP_FILE_ROOT to show instead of the map\'s picture while the time of day is a night period, exactly as many pixels wide and high as the map\'s stored picture; null removes the night picture.'),
    keepTerrain,
    ...folderArgs,
  }, async ({ campaignId, mapId, nightPicturePath, keepTerrain: kept, ...changes }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    assertEditable(manifest, 'map', mapId, ctx.settings.allowAnyEdit);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId);
    // number, null and undefined each have their own typeof.
    if (typeof changes.pictureWidth !== typeof changes.pictureHeight) throw new GuardError('Give pictureWidth and pictureHeight together: both numbers, or both null.');
    if (!kept) await assertTerrainStays(campaignId, mapId, changes);
    let nightImageUrl: string | null | undefined = nightPicturePath === null ? null : undefined;
    if (nightPicturePath) {
      const { file, bytes } = await readLocal(ctx, nightPicturePath);
      const asset = await uploadPicture(ctx, campaignId, 'MAP', `${path.basename(file, path.extname(file))} (night)`.slice(0, 200), file, bytes, pictureInfo(bytes).mime);
      await manifest.add('asset', [asset.id]);
      nightImageUrl = asset.id;
    }
    const { map } = await ctx.api.json<{ map: MapRow }>('PUT', `/api/campaigns/${campaignId}/maps/${mapId}`, { json: { ...changes, ...(nightImageUrl !== undefined ? { nightImageUrl } : {}) } });
    return {
      id: map.id, name: map.name, width: map.width, height: map.height, gridSize: map.gridSize, gridType: map.gridType ?? 'square',
      gridOffsetX: map.gridOffsetX ?? 0, gridOffsetY: map.gridOffsetY ?? 0, pictureWidth: map.pictureWidth ?? null, pictureHeight: map.pictureHeight ?? null,
      lightingEnabled: map.lightingEnabled, fogEnabled: map.fogEnabled, globalIllumination: map.globalIllumination, explorationEnabled: map.explorationEnabled, snapTokens: map.snapTokens ?? true,
      gridLook: gridLookOf(map), folder: map.folder ?? null, pinned: map.pinnedAt != null, hasNightPicture: map.nightImageUrl != null,
    };
  });

  const picturePoint = (what: string) => z.object({ x: z.number().finite(), y: z.number().finite() }).describe(`${what}, in pixels of the picture (origin top-left).`);

  tool('align_grid', `Fit a map's grid to the grid printed on its picture, as the app's own alignment does: give the centres of two cells on the picture, in a straight line of cells, and how many cells lie between them. Sets gridType, width, height, gridSize, the grid offset and the picture's own size; walls, lights, areas, tokens and fog follow the picture. The farther apart the two cells, the better the fit. Refused while difficult terrain is painted unless keepTerrain: true, as the painted squares are not moved along. Same guards as update_map_settings.`, {
    campaignId: campaignIdArg, mapId: mapIdArg,
    gridType: z.enum(['square', 'hexPointy', 'hexFlat']),
    imageWidth: z.number().positive().describe('Width of the picture the two points are measured on, in its pixels (any copy of the map\'s picture; only ratios matter).'),
    imageHeight: z.number().positive().describe('Its height.'),
    first: picturePoint('Centre of one cell'),
    second: picturePoint('Centre of another cell along the same row (or other line of cells)'),
    cells: z.number().int().min(1).max(500).describe('Cells from the first centre to the second: neighbours are 1 apart.'),
    keepTerrain,
  }, async ({ campaignId, mapId, keepTerrain: kept, ...line }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    assertEditable(manifest, 'map', mapId, ctx.settings.allowAnyEdit);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId);
    const fit = calibrate(line);
    if (!fit) throw new RangeError('The two points are the same: give the centres of two different cells.');
    const { pitch, offAxis, ...fields } = fit;
    // The app warns from 5 degrees on (map editor, grid alignment).
    if (offAxis > 5) throw new RangeError(`The second point is ${Math.round(offAxis * 10) / 10} degrees off a line of cells of a ${line.gridType} grid: pick a cell straight along a row, or check gridType.`);
    if (!kept) await assertTerrainStays(campaignId, mapId, { gridType: line.gridType, ...fields });
    await ctx.api.json('PUT', `/api/campaigns/${campaignId}/maps/${mapId}`, { json: { gridType: line.gridType, ...fields } });
    return { mapId, gridType: line.gridType, ...fields, pixelsPerCellOnPicture: Math.round(pitch * 100) / 100, offAxisDegrees: Math.round(offAxis * 10) / 10 };
  });

  const copyOptions = {
    campaignId: campaignIdArg, mapId: mapIdArg,
    name: z.string().min(1).max(200).optional(),
    tokens: z.boolean().optional().describe('Copy the tokens (default true).'),
    fog: z.boolean().optional().describe('Copy the revealed fog squares (default true); without, the copy starts all hidden.'),
    drawings: z.boolean().optional().describe('Copy the drawings (default true).'),
    allowDuplicate: z.boolean().optional().describe('Allow a name already used by a map in this campaign.'),
    ...folderArgs,
  };
  /** A copy by one of the map copy routes; it owns on the copy what it owned on the original, nothing else. */
  const copyScene = async ({ campaignId, mapId, allowDuplicate, ...options }: z.infer<z.ZodObject<typeof copyOptions>>, route: 'duplicate' | 'save-as-template' | 'create-from-template') => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    if (options.name !== undefined) assertNewName('map', options.name, campaign.maps.map((m) => m.name), allowDuplicate);
    const source = await getMap(ctx, campaignId, mapId);
    const { map } = await ctx.api.json<{ map: MapRow }>('POST', `/api/campaigns/${campaignId}/maps/${mapId}/${route}`, { json: options });
    await manifest.add('map', [map.id]);
    const mine = (kind: 'wall' | 'light', ids: string[]) => ids.filter((i) => manifest.has(kind, inMap(mapId, i))).map((i) => inMap(map.id, i));
    await manifest.add('wall', mine('wall', (source.wallSegments ?? []).map((w) => w.id)));
    await manifest.add('light', mine('light', (source.lights ?? []).map((l) => l.id)));
    const before = source.tokens ?? [];
    const after = map.tokens ?? [];
    if (before.length === after.length) {
      await manifest.add('token', after.filter((_, i) => manifest.has('token', inMap(mapId, before[i].id))).map((t) => inMap(map.id, t.id)));
    }
    return { mapId: map.id, name: map.name, isTemplate: map.isTemplate ?? false, folder: map.folder ?? null, tokens: after.length, walls: (map.wallSegments ?? []).length, lights: (map.lights ?? []).length, current: false };
  };

  // Mistwarden, 2026-11-28: a copy is new and seen by nobody, so it needs no backup and may be made from any map, the one players see too.
  tool('duplicate_scene', `Copy a map (a scene) within its campaign, GM-only until shown: the same picture, grid and grid look, settings, walls and doors, lights and spell areas, and unless set false its tokens (new ids, everything else kept, riders on their mounts), fog and drawings. Not copied: what players explored, initiative. The copy is not shown to players; the copy of a scene template is a template. Default name "<name> (copy)", or "(copy 2)" and on. Works on any map of the campaign, the one players see too, and changes nothing on it. The copy counts as created by this server; its tokens, walls and lights only where the original's were.`,
    copyOptions, (a) => copyScene(a, 'duplicate'));

  tool('save_scene_as_template', `Save a map as a scene template: a copy, as duplicate_scene makes it and with its options, kept as a template (isTemplate in list_maps). A template is never shown to players and cannot be made the current map; make scenes from it with create_scene_from_template. Default name: the map's, with " (copy)" only when another template has it. The source is left as it was.`,
    copyOptions, (a) => copyScene(a, 'save-as-template'));

  tool('create_scene_from_template', `Make an ordinary scene from a scene template (a map with isTemplate in list_maps): a copy, as duplicate_scene makes it and with its options. Not shown to players; the template stays a template. Default name: the template's, with " (copy)" only when another scene has it. A map that is not a template is refused.`,
    copyOptions, (a) => copyScene(a, 'create-from-template'));

  tool('delete_map', `Delete a map with its tokens, walls and lights. Only maps this server created (unless MISTWARDEN_MCP_ALLOW_ANY_EDIT=1); never the map players currently see without MISTWARDEN_MCP_PLAYER_VISIBLE=1. Cannot be undone. ${BACKUP_NEEDED}`, {
    campaignId: campaignIdArg, mapId: mapIdArg,
  }, async ({ campaignId, mapId }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    assertEditable(manifest, 'map', mapId, ctx.settings.allowAnyEdit);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId);
    assertBackedUp(manifest, ctx.settings.backupMaxAgeHours);
    await ctx.api.json('DELETE', `/api/campaigns/${campaignId}/maps/${mapId}`);
    await manifest.remove('map', [mapId]);
    return { deleted: mapId };
  });

  // ---- Tokens ----

  const tokenPosition = {
    x: z.number().min(0).describe('Column of the token\'s left square, 0 = left edge. Whole squares unless the map\'s snapTokens is false.'),
    y: z.number().min(0).describe('Row of the token\'s BOTTOM square counted from the BOTTOM edge (0 = bottom row), unless origin is "top-left". Whole squares unless the map\'s snapTokens is false.'),
    origin: z.enum(['bottom-left', 'top-left']).optional().describe('"top-left": y is the row of the token\'s TOP square counted from the top (0 = top row), as when reading a picture. Default "bottom-left", Mistwarden\'s own frame.'),
  };
  const toCell = (map: MapRow, x: number, y: number, origin: string | undefined, size: number) => {
    const cell = origin === 'top-left' ? cellFromTop(x, y, size, map.height, map) : { x, y };
    assertPlaceable(map, cell);
    return cell;
  };

  // Mistwarden, 2026-11-27: the symbols the server allows (backend/src/utils/tokenIcons.ts), and a name kept from players.
  const tokenLook = {
    icon: z.enum([
      'aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental', 'fey', 'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'undead',
      'barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard', 'person',
    ]).nullable().optional().describe('Symbol drawn while the token has no picture; null or absent works it out from the stat block, the character\'s class, else person.'),
    nameHidden: z.boolean().optional().describe('Keep the name from players: they see no name plate and an unknown creature.'),
  };

  const uploadTokenPicture = async (manifest: Manifest, campaignId: string, name: string, imagePath: string): Promise<string> => {
    const { file, bytes } = await readLocal(ctx, imagePath);
    const asset = await uploadPicture(ctx, campaignId, 'TOKEN', name, file, bytes, pictureInfo(bytes).mime);
    await manifest.add('asset', [asset.id]);
    return asset.id;
  };

  tool('add_token', `Add a token to a map. Hidden from players by default (visible: false). ${COORDS} Size is in squares (1 = medium, 2 = large, 3 = huge, 0.5 = tiny) of the map's feetPerSquare: a creature's footprint in feet divided by it, so on a 10 ft map a large creature is 1. Not on the map players currently see unless MISTWARDEN_MCP_COGM=1 or MISTWARDEN_MCP_PLAYER_VISIBLE=1.`, {
    campaignId: campaignIdArg, mapId: mapIdArg,
    name: z.string().min(1).max(200),
    ...tokenPosition,
    size: z.number().min(0.25).max(10).multipleOf(0.25).optional().describe('Squares per side, default 1; 0.5 for a Tiny creature (four share a square and snap to half squares).'),
    imagePath: z.string().optional().describe('Token picture under MISTWARDEN_MCP_FILE_ROOT (PNG, JPEG, WebP). Without it the token shows its symbol (see icon).'),
    visible: z.boolean().optional().describe('Seen by players. Default false (GM only).'),
    darkvision: z.number().min(0).max(200).optional().describe('Darkvision radius in squares.'),
    type: z.enum(['player', 'npc', 'object']).optional().describe('Default npc.'),
    disposition: z.enum(['friendly', 'neutral', 'hostile']).optional(),
    controlledBy: z.string().uuid().optional().describe('User id of a player who may move it (from get_campaign).'),
    notes: z.string().max(5000).optional().describe('GM notes kept on the token.'),
    ...tokenLook,
  }, async (a) => {
    const { campaign, manifest } = await campaignAsGm(ctx, a.campaignId);
    // Placing a token is part of running the game: co-GM mode may do it on the map the players see.
    assertNotLive(ctx.settings, campaign.currentMapId, a.mapId, true);
    const map = await getMap(ctx, a.campaignId, a.mapId);
    const size = a.size ?? 1;
    const position = toCell(map, a.x, a.y, a.origin, size);
    const imageUrl = a.imagePath ? await uploadTokenPicture(manifest, a.campaignId, a.name, a.imagePath) : undefined;
    const { token } = await ctx.api.json<{ token: TokenRow }>('POST', `/api/campaigns/${a.campaignId}/maps/${a.mapId}/tokens`, {
      json: {
        name: a.name, position, size: { width: size, height: size }, imageUrl, visible: a.visible ?? false,
        sightRadius: a.darkvision, type: a.type, disposition: a.disposition, controlledBy: a.controlledBy, notes: a.notes,
        icon: a.icon, nameHidden: a.nameHidden,
      },
    });
    await manifest.add('token', [inMap(a.mapId, token.id)]);
    return tokenSummary(token, map);
  });

  const tokenChange = {
    tokenId: z.string().min(1).max(100).describe('Token id (from get_map or list_tokens).'),
    name: z.string().min(1).max(200).optional(),
    x: tokenPosition.x.optional(), y: tokenPosition.y.optional(), origin: tokenPosition.origin,
    size: z.number().min(0.25).max(10).multipleOf(0.25).optional(),
    visible: z.boolean().optional(),
    darkvision: z.number().min(0).max(200).optional(),
    visionEnabled: z.boolean().optional().describe('false: the token gives its controller no sight (a familiar, a mount, someone unconscious); it is still drawn.'),
    type: z.enum(['player', 'npc', 'object']).optional(),
    disposition: z.enum(['friendly', 'neutral', 'hostile']).nullable().optional(),
    controlledBy: z.string().uuid().nullable().optional(),
    notes: z.string().max(5000).optional(),
    mountedOn: z.string().min(1).max(100).nullable().optional()
      .describe('Id of a token on the same map and plane for this one to ride (they then move as one); null gets off.'),
    ...tokenLook,
    hp: z.object({ current: z.number().int().min(0).max(99999).optional(), max: z.number().int().min(1).max(99999).optional(), temp: z.number().int().min(0).optional() })
      .nullable().optional().describe('Hit points; fields left out keep their value (a token without hit points needs max). null removes them.'),
    conditions: z.array(z.string().min(1).max(100)).max(50).optional().describe('REPLACES the whole list of conditions. On a token linked to a 5E or Horror d100 character, the listed conditions (Exhausted is the exhaustion level) are written to its sheet and show on its other tokens.'),
    initiative: z.number().nullable().optional().describe('The initiative value kept on the token.'),
    rotation: z.number().min(0).max(360).optional().describe('Facing in degrees.'),
    light: z.object({
      brightRadius: z.number().min(0).max(100), dimRadius: z.number().min(0.5).max(100),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), enabled: z.boolean().optional(),
      flicker: z.boolean().optional().describe('The glow flickers like fire; left out, a light the token already carries keeps its setting, else fire colours flicker.'),
    }).nullable().optional().describe('A light the token carries (radii in squares, default colour #ffd9a0); null takes it away.'),
    lightEnabled: z.boolean().optional().describe('Light the carried light, or put it out (game state).'),
    showHpBar: z.boolean().optional(),
    layer: z.enum(['token', 'spirit']).optional(),
    displayMode: z.enum(['pog', 'top-down', 'full-art']).optional(),
    imagePath: z.string().optional().describe('A new picture under MISTWARDEN_MCP_FILE_ROOT.'),
    imageUrl: z.string().max(500).nullable().optional().describe('A token picture already on the server (for example a creature\'s imageUrl); null removes the picture.'),
    creatureTemplateId: z.string().uuid().nullable().optional(),
    characterId: z.string().uuid().nullable().optional().describe('Bind the token to a character of this campaign.'),
  };
  type TokenChange = z.infer<z.ZodObject<typeof tokenChange>>;
  // Running the game; every other field changes what the token is.
  const TOKEN_GAME_STATE = new Set(['tokenId', 'x', 'y', 'origin', 'visible', 'hp', 'conditions', 'initiative', 'rotation', 'lightEnabled']);
  const TOKEN_RULES = `Changing only game state (x/y, visible, hp, conditions, initiative, rotation, lightEnabled) needs a token this server created, or MISTWARDEN_MCP_COGM=1 (then also on the map the players see). Any other field needs a token this server created (or MISTWARDEN_MCP_ALLOW_ANY_EDIT=1), not on the map the players see (unless MISTWARDEN_MCP_PLAYER_VISIBLE=1).`;

  /** Refuses the change before anything is sent; answers the token as it is now. */
  const checkTokenChange = (campaign: Campaign, manifest: Manifest, map: MapRow, c: TokenChange): TokenRow => {
    const key = inMap(map.id, c.tokenId);
    const gameState = Object.entries(c).every(([k, v]) => v === undefined || TOKEN_GAME_STATE.has(k));
    if (gameState) assertPlayable(manifest, 'token', key, ctx.settings);
    else assertEditable(manifest, 'token', key, ctx.settings.allowAnyEdit);
    // A rider moves its mount, so the mount must be this server's to change too.
    if (c.mountedOn) assertEditable(manifest, 'token', inMap(map.id, c.mountedOn), ctx.settings.allowAnyEdit);
    assertNotLive(ctx.settings, campaign.currentMapId, map.id, gameState);
    const current = (map.tokens ?? []).find((t) => t.id === c.tokenId);
    if (!current) throw new GuardError(`No token ${c.tokenId} on this map.`);
    if ((c.x === undefined) !== (c.y === undefined)) throw new GuardError('Give x and y together.');
    if (c.lightEnabled !== undefined && !c.light && !current.light) throw new GuardError(`Token ${c.tokenId} carries no light: give light to add one.`);
    if (c.imagePath && c.imageUrl !== undefined) throw new GuardError('Give imagePath or imageUrl, not both.');
    if (c.x !== undefined && c.y !== undefined) toCell(map, c.x, c.y, c.origin, c.size ?? current.size.width);
    return current;
  };

  const applyTokenChange = async (campaignId: string, manifest: Manifest, map: MapRow, current: TokenRow, c: TokenChange): Promise<TokenRow> => {
    const size = c.size ?? current.size.width;
    const imageUrl = c.imagePath ? await uploadTokenPicture(manifest, campaignId, c.name ?? current.name, c.imagePath) : c.imageUrl;
    const baseLight = c.light ? { color: '#ffd9a0', enabled: true, flicker: current.light?.flicker, ...c.light } : c.light === null ? null : current.light;
    const body: Record<string, unknown> = {
      name: c.name, visible: c.visible, sightRadius: c.darkvision, visionEnabled: c.visionEnabled, type: c.type, disposition: c.disposition, controlledBy: c.controlledBy, notes: c.notes, mountedOn: c.mountedOn,
      icon: c.icon, nameHidden: c.nameHidden,
      size: c.size !== undefined ? { width: size, height: size } : undefined,
      position: c.x !== undefined && c.y !== undefined ? toCell(map, c.x, c.y, c.origin, size) : undefined,
      hp: c.hp === null ? null : c.hp ? { temp: 0, ...(current.hp ?? {}), ...c.hp } : undefined,
      conditions: c.conditions, initiative: c.initiative, rotation: c.rotation,
      light: c.lightEnabled !== undefined && baseLight ? { ...baseLight, enabled: c.lightEnabled } : c.light !== undefined ? baseLight : undefined,
      showHpBar: c.showHpBar, layer: c.layer, displayMode: c.displayMode, imageUrl, creatureTemplateId: c.creatureTemplateId, characterId: c.characterId,
    };
    const { token } = await ctx.api.json<{ token: TokenRow }>('PUT', `/api/campaigns/${campaignId}/maps/${map.id}/tokens/${encodeURIComponent(c.tokenId)}`, { json: body });
    return token;
  };

  tool('update_token', `Move or change a token. ${COORDS} Give x and y together to move it. ${TOKEN_RULES}`, {
    campaignId: campaignIdArg, mapId: mapIdArg, ...tokenChange,
  }, async ({ campaignId, mapId, ...change }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    const map = await getMap(ctx, campaignId, mapId);
    const current = checkTokenChange(campaign, manifest, map, change);
    return tokenDetail(await applyTokenChange(campaignId, manifest, map, current, change), map, manifest);
  });

  tool('update_tokens', `Change several tokens of one map in one call (up to 90), each as update_token takes it. Every change is checked before any is sent; if the server refuses one part-way, the answer says which were changed. ${TOKEN_RULES}`, {
    campaignId: campaignIdArg, mapId: mapIdArg, changes: z.array(z.object(tokenChange)).min(1).max(90),
  }, async ({ campaignId, mapId, changes }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    const map = await getMap(ctx, campaignId, mapId);
    const currents = changes.map((c) => checkTokenChange(campaign, manifest, map, c));
    const changed: unknown[] = [];
    for (const [i, c] of changes.entries()) {
      try {
        changed.push(tokenDetail(await applyTokenChange(campaignId, manifest, map, currents[i], c), map, manifest));
      } catch (err) {
        throw new GuardError(`Changed ${i} of ${changes.length} tokens, then token ${c.tokenId} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return { changed };
  });

  tool('delete_token', `Remove a token this server created from a map. Cannot be undone. ${BACKUP_NEEDED}`, {
    campaignId: campaignIdArg, mapId: mapIdArg, tokenId: id('Token id.'),
  }, async ({ campaignId, mapId, tokenId }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    assertEditable(manifest, 'token', inMap(mapId, tokenId), ctx.settings.allowAnyEdit);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId);
    assertBackedUp(manifest, ctx.settings.backupMaxAgeHours);
    await ctx.api.json('DELETE', `/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`);
    await manifest.remove('token', [inMap(mapId, tokenId)]);
    return { deleted: tokenId };
  });

  // ---- Walls, doors, lights ----

  tool('add_walls', `Add wall segments, doors and windows to a map in one batch (up to 5000 per map). ${COORDS} Each segment runs from (x1,y1) to (x2,y2) in map pixels; a door is a segment of type door-closed/door-open/door-locked across the doorway, and may be secret (secret, findDc) or have a lock DC (lockDc). Segments may reach up to 500 squares past the map edge; ones further out are skipped and reported. ${BACKUP_FIRST}`, {
    campaignId: campaignIdArg, mapId: mapIdArg,
    walls: z.array(z.object({ x1: pixel('Start x'), y1: pixel('Start y'), x2: pixel('End x'), y2: pixel('End y'), type: wallType.optional().describe('Default wall.'), ...doorFields })).min(1).max(5000),
  }, async ({ campaignId, mapId, walls }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId);
    const segments = walls.map((w) => ({ id: randomUUID(), ...w, type: w.type ?? 'wall' }));
    const answer = await ctx.api.json<{ added: WallRow[]; skipped: Array<{ index: number; reason: string }>; total: number }>(
      'POST', `/api/campaigns/${campaignId}/maps/${mapId}/walls/batch`, { json: { segments } });
    await manifest.add('wall', answer.added.map((w) => inMap(mapId, w.id)));
    return { added: answer.added.map((w) => ({ id: w.id, type: w.type })), skipped: answer.skipped, totalOnMap: answer.total };
  });

  tool('update_wall', 'Change the type of a wall segment (for example open, close or lock a door). Its position cannot be changed: delete it and add a new one. Opening, closing or locking a door is game state: with MISTWARDEN_MCP_COGM=1 any door, also on the map the players see. Any other change needs a segment this server created (or MISTWARDEN_MCP_ALLOW_ANY_EDIT=1), not on the map the players see.', {
    campaignId: campaignIdArg, mapId: mapIdArg, wallId: id('Wall segment id.'), type: wallType,
  }, async ({ campaignId, mapId, wallId, type }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    const wall = ((await getMap(ctx, campaignId, mapId)).wallSegments ?? []).find((w) => w.id === wallId);
    if (!wall) throw new GuardError('No such wall segment on this map.');
    const doorState = wall.type.startsWith('door-') && type.startsWith('door-');
    if (doorState) assertPlayable(manifest, 'wall', inMap(mapId, wallId), ctx.settings);
    else assertEditable(manifest, 'wall', inMap(mapId, wallId), ctx.settings.allowAnyEdit);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId, doorState);
    return (await ctx.api.json<{ segment: WallRow }>('PATCH', `/api/campaigns/${campaignId}/maps/${mapId}/walls/${wallId}`, { json: { type } })).segment;
  });

  tool('delete_walls', `Delete wall segments this server created, by id, up to 95 per call (one request each). Each is checked before any is deleted. Cannot be undone. ${BACKUP_NEEDED}`, {
    campaignId: campaignIdArg, mapId: mapIdArg, wallIds: z.array(z.string().uuid()).min(1).max(95),
  }, async ({ campaignId, mapId, wallIds }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    for (const w of wallIds) assertEditable(manifest, 'wall', inMap(mapId, w), ctx.settings.allowAnyEdit);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId);
    assertBackedUp(manifest, ctx.settings.backupMaxAgeHours);
    const deleted: string[] = [];
    for (const w of wallIds) {
      await ctx.api.json('DELETE', `/api/campaigns/${campaignId}/maps/${mapId}/walls/${w}`);
      deleted.push(w);
      await manifest.remove('wall', [inMap(mapId, w)]);
    }
    return { deleted };
  });

  const lightShape = {
    x: pixel('Light x'), y: pixel('Light y'),
    brightRadius: z.number().min(0).max(100).describe('Bright light radius in SQUARES.'),
    dimRadius: z.number().min(0.5).max(100).describe('Dim light radius in SQUARES, at least brightRadius.'),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('Hex colour, default #ffd9a0 (warm candle light).'),
    enabled: z.boolean().optional().describe('Default true.'),
  };

  tool('add_light', `Add a light source to a map (up to 200 per map). Position in MAP PIXELS (origin top-left); radii in SQUARES. Lighting only shows when the map has lightingEnabled.`, {
    campaignId: campaignIdArg, mapId: mapIdArg, ...lightShape,
  }, async ({ campaignId, mapId, ...l }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId);
    const { light } = await ctx.api.json<{ light: LightRow }>('POST', `/api/campaigns/${campaignId}/maps/${mapId}/lights`, {
      json: { id: randomUUID(), x: l.x, y: l.y, brightRadius: l.brightRadius, dimRadius: l.dimRadius, color: l.color ?? '#ffd9a0', enabled: l.enabled ?? true },
    });
    await manifest.add('light', [inMap(mapId, light.id)]);
    return light;
  });

  tool('update_light', 'Change a light. Position in MAP PIXELS (origin top-left), radii in SQUARES. Turning it on or off (enabled alone) is game state: with MISTWARDEN_MCP_COGM=1 any light, also on the map the players see. Any other change needs a light this server created (or MISTWARDEN_MCP_ALLOW_ANY_EDIT=1), not on the map the players see.', {
    campaignId: campaignIdArg, mapId: mapIdArg, lightId: id('Light id.'),
    x: lightShape.x.optional(), y: lightShape.y.optional(), brightRadius: lightShape.brightRadius.optional(), dimRadius: lightShape.dimRadius.optional(),
    color: lightShape.color, enabled: lightShape.enabled,
  }, async ({ campaignId, mapId, lightId, ...changes }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    const onOff = Object.entries(changes).every(([k, v]) => v === undefined || k === 'enabled');
    if (onOff) assertPlayable(manifest, 'light', inMap(mapId, lightId), ctx.settings);
    else assertEditable(manifest, 'light', inMap(mapId, lightId), ctx.settings.allowAnyEdit);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId, onOff);
    return (await ctx.api.json<{ light: LightRow }>('PATCH', `/api/campaigns/${campaignId}/maps/${mapId}/lights/${lightId}`, { json: changes })).light;
  });

  tool('delete_light', `Delete a light this server created. Cannot be undone. ${BACKUP_NEEDED}`, {
    campaignId: campaignIdArg, mapId: mapIdArg, lightId: id('Light id.'),
  }, async ({ campaignId, mapId, lightId }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    assertEditable(manifest, 'light', inMap(mapId, lightId), ctx.settings.allowAnyEdit);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId);
    assertBackedUp(manifest, ctx.settings.backupMaxAgeHours);
    await ctx.api.json('DELETE', `/api/campaigns/${campaignId}/maps/${mapId}/lights/${lightId}`);
    await manifest.remove('light', [inMap(mapId, lightId)]);
    return { deleted: lightId };
  });

  tool('apply_map_plan', `Apply a local plan file (.json) to ONE map in one go: remove, retype and add walls, doors and windows, remove and add lights, and set lightingEnabled, globalIllumination, fogEnabled and explorationEnabled. A dry run unless dryRun: false: it answers with the counts before and after, every mismatch between plan and map, and every guard that would refuse, and writes nothing. Any mismatch or refusal: nothing is written at all. Everything else about untouched walls and lights stays as it is.
The plan: {"mapId", "mapName", "expect": {"walls": n, "lights": n}, "removeWalls": [{id,x1,y1,x2,y2,type}], "retype": [{id,from,to,secret?,findDc?,lockDc?}], "addWalls": [{x1,y1,x2,y2,type,secret?,findDc?,lockDc?}], "removeLights": [{id,x,y}], "addLights": [{x,y,brightRadius,dimRadius,color}], "settings": {lightingEnabled?,globalIllumination?,fogEnabled?,explorationEnabled?}}. Positions in MAP PIXELS (origin top-left), radii in SQUARES; expect is how many walls (doors and windows counted) and lights the map has now; unknown keys are refused. Switching the fog leaves the revealed squares as they are.
Never the map the players see now, whatever the switches. Walls and lights to remove or retype must be this server's own, and for settings the map too (unless MISTWARDEN_MCP_ALLOW_ANY_EDIT=1). ${BACKUP_NEEDED}
Before writing it saves an undo file beside the backups and names it in the answer. undo: true with that file as path puts walls, lights and settings back, under the same guards (also a dry run unless dryRun: false), only while the map is as the plan left it. A door retyped to door-open sets off a trigger tied to it, as opening it does.`, {
    campaignId: campaignIdArg,
    path: z.string().describe('The plan file, relative to MISTWARDEN_MCP_FILE_ROOT or absolute inside it; with undo: true, the undo file an earlier answer named (undoFile).'),
    dryRun: z.boolean().optional().describe('Default true: check and count, write nothing.'),
    undo: z.boolean().optional().describe('Put the map back as it was before a plan; path is then its undo file.'),
  }, ({ campaignId, path: requested, dryRun = true, undo = false }) => inTurn(async () => {
    const source = undo ? await resolveInRoot(ctx.settings.backupDir, requested, 'the backup folder') : await resolveInRoot(ctx.settings.fileRoot, requested);
    if (path.extname(source).toLowerCase() !== '.json') throw new GuardError('Refused: a plan or undo file is a .json file.');
    const content = await readFile(source, 'utf8');
    const plan = undo ? null : parsePlan(content);
    const undoing = undo ? parseUndo(content) : null;
    if (undoing && undoing.campaignId !== campaignId) throw new GuardError('Refused: this undo file belongs to another campaign.');
    const mapId = (plan ?? undoing)!.mapId;

    let readAt = 0;
    /** Campaign and map as they are now, not as read earlier in the call. */
    const read = async () => {
      callScope.getStore()?.memo.clear();
      const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
      readAt = Date.now();
      return { shown: campaign.currentMapId === mapId, manifest, map: await getMap(ctx, campaignId, mapId) };
    };
    const SHOWN = 'Refused: this is the map the players currently see. apply_map_plan never changes it, whatever the switches.';

    const { shown, manifest, map } = await read();
    if (map.id !== mapId) throw new GuardError(`Refused: the server answered with map ${map.id}, not ${mapId}.`);
    const from = stateOf(map);
    const { to, mismatches } = plan ? plannedState(map, plan) : { to: undoing!.before, mismatches: undoMismatches(map, undoing!) };
    mismatches.push(...unsavable(map, from, to));

    const refusals: string[] = shown ? [SHOWN] : [];
    const guard = (check: () => void) => {
      try { check(); } catch (err) { refusals.push((err as Error).message); }
    };
    const touched = touchedIds(from, to);
    for (const kind of ['wall', 'light'] as const) {
      const foreign = touched[kind].filter((one) => !manifest.has(kind, inMap(mapId, one)));
      if (foreign.length > 1 && !ctx.settings.allowAnyEdit) refusals.push(`${foreign.length} ${kind}s to remove or change were not created by this MCP server.`);
      if (foreign.length > 0) guard(() => assertEditable(manifest, kind, inMap(mapId, foreign[0]), ctx.settings.allowAnyEdit));
    }
    if (!same(from.settings, to.settings)) guard(() => assertEditable(manifest, 'map', mapId, ctx.settings.allowAnyEdit));
    guard(() => assertBackedUp(manifest, ctx.settings.backupMaxAgeHours));

    if (dryRun) {
      return {
        dryRun: true, undo, map: { id: mapId, name: map.name }, before: countsOf(from), after: countsOf(to), mismatches, refusals,
        result: mismatches.length + refusals.length === 0 ? 'Ready: dryRun: false would write this.' : 'dryRun: false would write nothing.',
      };
    }
    if (mismatches.length + refusals.length > 0) {
      throw new GuardError([`Nothing was written to "${map.name}" (${mapId}):`, ...refusals, ...mismatches].join('\n- '));
    }

    let undoFile = source;
    const record: MapUndo = undoing ?? {
      kind: 'mistwarden-map-undo', campaignId, mapId, mapName: map.name, savedAt: new Date().toISOString(), before: from, after: to,
      owned: { wall: touched.wall.filter((w) => manifest.has('wall', inMap(mapId, w))), light: touched.light.filter((l) => manifest.has('light', inMap(mapId, l))) },
    };
    if (plan) {
      undoFile = path.join(ctx.settings.backupDir, `map-${mapId}-${record.savedAt.replace(/[:.]/g, '-')}.json`);
      try {
        await writePrivateJson(undoFile, record);
      } catch (err) {
        throw new GuardError(`Nothing was written to "${map.name}": its undo file could not be saved (${(err as Error).message}).`);
      }
    }

    const route = `/api/campaigns/${campaignId}/maps/${mapId}`;
    const sent = new Set<Part>();
    const accepted = new Set<Part>();
    /** One whole list, or the changed settings. The server replaces a list with no check of its version, so it goes out only right after a read. */
    const put = async (part: Part): Promise<MapState[Part]> => {
      const send = async () => {
        const options = { notAfter: readAt + 10_000 };
        if (part === 'wallSegments') return (await ctx.api.json<{ segments: MapState['wallSegments'] }>('PUT', `${route}/walls`, { json: { segments: to.wallSegments }, ...options })).segments;
        if (part === 'lights') return (await ctx.api.json<{ lights: MapState['lights'] }>('PUT', `${route}/lights`, { json: { lights: to.lights }, ...options })).lights;
        const changed = Object.fromEntries(Object.entries(to.settings).filter(([k, v]) => v !== from.settings[k as keyof MapState['settings']]));
        await ctx.api.json('PUT', route, { json: changed, ...options });
        return to.settings;
      };
      try {
        return await send();
      } catch (err) {
        if (!(err instanceof SentTooLate)) throw err;
        // The read waits out the rate limit; then the part must still be as it was.
        const again = await read();
        if (again.shown) throw new GuardError(SHOWN);
        if (!same(stateOf(again.map)[part], from[part])) throw new GuardError(`The ${part} were changed by someone else while this waited for the rate limit, so they were not written.`);
        return send();
      }
    };

    const problems: string[] = [];
    try {
      for (const part of PARTS) {
        if (same(from[part], to[part])) continue;
        sent.add(part);
        let stored = await put(part);
        // A door put back with an Arcane Lock is locked by the server as it goes on, once; sent again it stays as it was.
        if (undo && !same(stored, to[part])) stored = await put(part);
        accepted.add(part);
        if (plan && !same(stored, to[part])) {
          // Undo compares with what the server made of it.
          record.after = { ...record.after, [part]: stored };
          await writePrivateJson(undoFile, record);
        }
      }
    } catch (err) {
      problems.push((err as Error).message);
    }

    // What the map holds now decides what is reported and what the manifest keeps, whatever the requests answered.
    let now: MapState | null = null;
    try {
      callScope.getStore()?.memo.clear();
      const again = await getMap(ctx, campaignId, mapId);
      now = stateOf(again);
      if (!same(again.fogData, map.fogData)) problems.push('The revealed squares of the fog (fogData) are not as they were. This tool never writes them.');
    } catch (err) {
      problems.push(`The map could not be read again: ${(err as Error).message}`);
    }
    const parts = Object.fromEntries(PARTS.map((p) => {
      if (same(from[p], to[p])) return [p, 'not part of this change'];
      if (!now) return [p, accepted.has(p) ? 'written (the server said so; not read again)' : sent.has(p) ? 'UNKNOWN: sent, with no clear answer' : 'not written'];
      return [p, same(now[p], to[p]) ? 'written' : same(now[p], from[p]) ? 'not written' : 'differs from both the map before and the plan'];
    }));
    if (now) {
      const here = now;
      problems.push(...differences(to, here, PARTS.filter((p) => !same(here[p], from[p]) || problems.length === 0)));
    }
    try {
      for (const [kind, list] of [['wall', 'wallSegments'], ['light', 'lights']] as const) {
        const before = new Set(from[list].map((r) => r.id));
        const mine = undoing ? undoing.owned[kind] : to[list].map((r) => r.id).filter((one) => !before.has(one));
        const present = now && new Set(now[list].map((r) => r.id));
        await manifest.add(kind, mine.filter((one) => !present || present.has(one)).map((one) => inMap(mapId, one)));
        if (present) await manifest.remove(kind, [...before].filter((one) => !present.has(one)).map((one) => inMap(mapId, one)));
      }
    } catch (err) {
      problems.push(`The manifest could not be saved: ${(err as Error).message}`);
    }

    const report = { undo, map: { id: mapId, name: map.name }, before: countsOf(from), after: now && countsOf(now), parts, undoFile };
    if (problems.length === 0) return report;
    const back = undo
      ? 'Run the same undo again: parts already put back are left alone.'
      : `To go back to the map as it was: apply_map_plan with undo: true, path: "${undoFile}", dryRun: false. It leaves parts that were not written alone.`;
    throw new Error(`"${map.name}" is not as intended. ${back}\n${JSON.stringify({ ...report, problems }, null, 2)}`);
  }));

  // ---- Fog ----

  // Fog, explored areas and spell areas are game state.
  const mapStateGuard = async (campaignId: string, mapId: string) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    assertPlayable(manifest, 'map', mapId, ctx.settings);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId, true);
    return { campaign, manifest };
  };
  const fogOp = async (campaignId: string, mapId: string, body: unknown) =>
    fogSummary((await ctx.api.json<{ fogState: FogState }>('POST', `/api/campaigns/${campaignId}/maps/${mapId}/fog/operation`, { json: body })).fogState);
  const rect = {
    x: pixel('Left edge'), y: pixel('Top edge'),
    width: z.number().positive().describe('Width in map pixels.'), height: z.number().positive().describe('Height in map pixels.'),
  };
  const FOG = 'Needs fogEnabled on the map (update_map_settings). Only maps this server created, not the map players currently see; with MISTWARDEN_MCP_COGM=1 any map, that one too.';

  for (const [name, op, verb] of [['fog_reveal_rect', 'reveal', 'Reveal'], ['fog_hide_rect', 'hide', 'Hide']] as const) {
    tool(name, `${verb} the fog over every square a rectangle touches. Rectangle in MAP PIXELS, origin top-left. ${FOG}`, {
      campaignId: campaignIdArg, mapId: mapIdArg, ...rect,
    }, async ({ campaignId, mapId, ...r }) => {
      await mapStateGuard(campaignId, mapId);
      const map = await getMap(ctx, campaignId, mapId);
      const cells = fogCellsInRect(map, r);
      if (cells.length === 0) throw new GuardError('The rectangle does not touch the map.');
      return { cellsChanged: cells.length, ...(await fogOp(campaignId, mapId, { op, cells })) };
    });
  }
  for (const [name, op, verb] of [['fog_reveal_all', 'reveal_all', 'Reveal'], ['fog_hide_all', 'hide_all', 'Hide']] as const) {
    tool(name, `${verb} the whole map under fog. ${FOG}`, { campaignId: campaignIdArg, mapId: mapIdArg }, async ({ campaignId, mapId }) => {
      await mapStateGuard(campaignId, mapId);
      return fogOp(campaignId, mapId, { op });
    });
  }

  // ---- Notes ----

  tool('create_note', 'Create a private note (only this account sees it) in Markdown: GM notes, NPC descriptions, read-aloud texts. Up to 120 characters of title, 100000 of content, 1000 notes per campaign. kind is the Notes panel tab: note (default), lore or session; shared=true makes a lore note readable by the players (read-only), the server refuses it on any other kind. Refuses a title already used by one of your notes unless allowDuplicate is true.', {
    campaignId: campaignIdArg, title: z.string().min(1).max(120), markdown: z.string().max(100_000), allowDuplicate: z.boolean().optional(), kind: noteKindArg, shared: noteSharedArg, ...folderArgs,
  }, async ({ campaignId, title, markdown, allowDuplicate, kind, shared, folder, position }) => {
    const { manifest } = await campaignAsGm(ctx, campaignId);
    const { notes } = await ctx.api.json<{ notes: Array<{ title: string }> }>('GET', `/api/campaigns/${campaignId}/notes`);
    assertNewName('note', title, notes.map((n) => n.title), allowDuplicate);
    const { note } = await ctx.api.json<{ note: { id: string; title: string; folder?: string | null; kind?: string; shared?: boolean } }>('POST', `/api/campaigns/${campaignId}/notes`, { json: { title, content: markdown, kind, shared, folder, position } });
    await manifest.add('note', [note.id]);
    return { noteId: note.id, title: note.title, folder: note.folder ?? null, kind: note.kind, shared: note.shared };
  });

  tool('update_note', 'Change the title, content, kind, sharing, folder or place of a note this server created (moving it off lore unshares it). markdown REPLACES the whole content (read it first with get_note to append).', {
    campaignId: campaignIdArg, noteId: id('Note id.'), title: z.string().min(1).max(120).optional(), markdown: z.string().max(100_000).optional(), kind: noteKindArg, shared: noteSharedArg, ...folderArgs,
  }, async ({ campaignId, noteId, title, markdown, kind, shared, folder, position }) => {
    const { manifest } = await campaignAsGm(ctx, campaignId);
    assertEditable(manifest, 'note', noteId, ctx.settings.allowAnyEdit);
    const { note } = await ctx.api.json<{ note: { id: string; title: string; updatedAt: string; folder?: string | null; kind?: string; shared?: boolean } }>('PUT', `/api/campaigns/${campaignId}/notes/${noteId}`, { json: { title, content: markdown, kind, shared, folder, position } });
    return { noteId: note.id, title: note.title, updatedAt: note.updatedAt, folder: note.folder ?? null, kind: note.kind, shared: note.shared };
  });

  // ---- Gallery ----

  tool('add_gallery_picture', 'Add a local picture (under MISTWARDEN_MCP_FILE_ROOT) to the campaign gallery, NOT shown to players. Pictures larger than the MAP_PICTURE_MAX_SIDE setting of the server (4096 px by default) on a side are shrunk by it. Refuses a name already in the gallery unless allowDuplicate is true.', {
    campaignId: campaignIdArg, path: z.string(), name: z.string().min(1).max(120), folder: z.string().max(80).optional(), allowDuplicate: z.boolean().optional(),
  }, async (a) => {
    const { manifest } = await campaignAsGm(ctx, a.campaignId);
    const { pictures } = await ctx.api.json<{ pictures: Array<{ name: string }> }>('GET', `/api/campaigns/${a.campaignId}/gallery`);
    assertNewName('gallery picture', a.name, pictures.map((p) => p.name), a.allowDuplicate);
    const { file, bytes } = await readLocal(ctx, a.path);
    const asset = await uploadPicture(ctx, a.campaignId, 'MAP', a.name, file, bytes, pictureInfo(bytes).mime);
    await manifest.add('asset', [asset.id]);
    const { picture } = await ctx.api.json<{ picture: { id: string; name: string; folder: string } }>('POST', `/api/campaigns/${a.campaignId}/gallery`, {
      json: { assetId: asset.id, name: a.name, folder: a.folder },
    });
    await manifest.add('gallery', [picture.id]);
    return { pictureId: picture.id, name: picture.name, folder: picture.folder, shown: false };
  });

  // ---- Map at a glance ----

  tool('get_map_summary', 'One map in brief: size, grid, settings, whether players see it now, and counts of tokens (visible and hidden), walls by type, doors, lights and spell areas. Use get_map or list_tokens for the objects themselves.', {
    campaignId: campaignIdArg, mapId: mapIdArg,
  }, async ({ campaignId, mapId }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    const map = await getMap(ctx, campaignId, mapId);
    const { areas } = await ctx.api.json<{ areas: unknown[] }>('GET', `/api/campaigns/${campaignId}/maps/${mapId}/areas`);
    const tokens = map.tokens ?? [];
    const walls: Record<string, number> = {};
    for (const w of map.wallSegments ?? []) walls[w.type] = (walls[w.type] ?? 0) + 1;
    return {
      id: map.id, name: map.name, width: map.width, height: map.height, gridSize: map.gridSize, gridType: map.gridType ?? 'square',
      current: map.id === campaign.currentMapId, isTemplate: map.isTemplate ?? false, createdByThisServer: manifest.has('map', map.id),
      settings: { lightingEnabled: map.lightingEnabled, fogEnabled: map.fogEnabled, globalIllumination: map.globalIllumination, explorationEnabled: map.explorationEnabled, snapTokens: map.snapTokens ?? true },
      tokens: { total: tokens.length, visible: tokens.filter((t) => t.visible).length, hidden: tokens.filter((t) => !t.visible).length },
      wallCounts: walls, lights: (map.lights ?? []).length, areas: areas.length,
    };
  }, true);

  tool('list_tokens', `The tokens of a map with their game state: hit points, conditions, initiative, light, layer, and whether this server created each. ${COORDS}`, {
    campaignId: campaignIdArg, mapId: mapIdArg,
    name: z.string().max(200).optional().describe('Only tokens whose name contains this (any letter case).'),
  }, async ({ campaignId, mapId, name }) => {
    const { manifest } = await campaignAsGm(ctx, campaignId);
    const map = await getMap(ctx, campaignId, mapId);
    const needle = name?.toLocaleLowerCase();
    const tokens = (map.tokens ?? []).filter((t) => !needle || t.name.toLocaleLowerCase().includes(needle));
    // Each picture's framing, 100 ids a request as the server takes them.
    const ids = [...new Set(tokens.map((t) => pictureAssetId(t.imageUrl)).filter((i): i is string => i !== null))];
    const framings: Record<string, Framing> = {};
    for (let i = 0; i < ids.length; i += 100) {
      const q = new URLSearchParams({ ids: ids.slice(i, i + 100).join(',') });
      Object.assign(framings, (await ctx.api.json<{ framings: Record<string, Framing> }>('GET', `/api/assets/framing?${q}`)).framings);
    }
    return tokens.map((t) => {
      const assetId = pictureAssetId(t.imageUrl);
      return { ...tokenDetail(t, map, manifest), picture: assetId ? { assetId, ...(framings[assetId] ?? { focusX: 0.5, focusY: 0.5, zoom: 1 }) } : null };
    });
  }, true);

  tool('set_token_framing', 'Set how a token picture sits in its circle wherever it is drawn (the map, the token card, the party and initiative lists, the libraries), for every token using the picture: focusX and focusY (0 to 1) are the point of the picture kept in place (0.5, 0.5 centres it; 0 is the left or top edge), zoom is 1 (the whole picture) to 4. focusX/focusY change nothing at zoom 1. Open tables redraw it at once. The server allows the picture\'s owner, its campaign\'s GM or an admin. The assetId is picture.assetId from list_tokens.', {
    assetId: id('The token picture\'s asset id (picture.assetId from list_tokens).'),
    focusX: z.number().min(0).max(1).describe('0 (left edge) to 1 (right edge).'),
    focusY: z.number().min(0).max(1).describe('0 (top edge) to 1 (bottom edge).'),
    zoom: z.number().min(1).max(4).describe('1 shows the whole picture; 2 shows half its width.'),
  }, async ({ assetId, focusX, focusY, zoom }) => {
    const { asset } = await ctx.api.json<{ asset: { id: string; name: string } & Framing }>('PATCH', `/api/assets/${assetId}/framing`, { json: { focusX, focusY, zoom } });
    return { assetId: asset.id, name: asset.name, focusX: asset.focusX, focusY: asset.focusY, zoom: asset.zoom };
  });

  // ---- Creatures and spells ----

  tool('search_creatures', 'Search the creatures this campaign may use (the SRD, the instance\'s imported ones, the campaign\'s own) by name, challenge rating or source. Answers the first page (limit, offset) and the total.', {
    campaignId: campaignIdArg,
    query: z.string().max(200).optional().describe('Part of the name.'),
    challengeRating: z.string().max(10).optional().describe('Exactly, for example "1/4" or "5".'),
    source: z.string().max(100).optional().describe('"srd", "custom", or "custom:<tag>" for an import.'),
    limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).optional(),
  }, async (a) => {
    await campaignAsGm(ctx, a.campaignId);
    const q = new URLSearchParams();
    if (a.query) q.set('search', a.query);
    if (a.challengeRating) q.set('cr', a.challengeRating);
    if (a.source) q.set('source', a.source);
    q.set('limit', String(a.limit ?? 25));
    q.set('offset', String(a.offset ?? 0));
    const page = await ctx.api.json<{ creatures: Creature[]; total: number }>('GET', `/api/campaigns/${a.campaignId}/creatures?${q}`);
    return {
      total: page.total,
      creatures: page.creatures.map((c) => ({
        id: c.id, name: c.name, source: c.source, challengeRating: c.challengeRating, creatureType: c.creatureType,
        size: c.size?.width ?? 1, hpMax: c.statBlock?.hpMax ?? null, hasPicture: !!c.imageUrl,
      })),
    };
  }, true);

  tool('get_creature', 'One creature in full, with its stat block.', { campaignId: campaignIdArg, creatureId: id('Creature id (from search_creatures).') }, async ({ campaignId, creatureId }) => {
    await campaignAsGm(ctx, campaignId);
    return ctx.api.json('GET', `/api/campaigns/${campaignId}/creatures/${creatureId}`);
  }, true);

  tool('place_creature', `Put a creature on a map as a token, as the creature library does: its picture, stat block, full hit points and hit point bar, and its size when the campaign's useCreatureSize is on (its footprint in feet over the map's feetPerSquare; else 1x1, the default); the symbol comes from the stat block. Hidden from players by default. ${COORDS} Not on the map players currently see unless MISTWARDEN_MCP_COGM=1 or MISTWARDEN_MCP_PLAYER_VISIBLE=1.`, {
    campaignId: campaignIdArg, mapId: mapIdArg, creatureId: id('Creature id (from search_creatures).'),
    ...tokenPosition,
    name: z.string().min(1).max(200).optional().describe('Default: the creature\'s name.'),
    visible: z.boolean().optional().describe('Seen by players. Default false (GM only).'),
    disposition: z.enum(['friendly', 'neutral', 'hostile']).optional().describe('Default: the creature\'s.'),
    nameHidden: tokenLook.nameHidden,
  }, async (a) => {
    const { campaign, manifest } = await campaignAsGm(ctx, a.campaignId);
    assertNotLive(ctx.settings, campaign.currentMapId, a.mapId, true);
    const map = await getMap(ctx, a.campaignId, a.mapId);
    const c = await ctx.api.json<Creature>('GET', `/api/campaigns/${a.campaignId}/creatures/${a.creatureId}`);
    // The campaign's "Use creature size from stat block", as the creature library follows it.
    // A footprint in feet, so a Large creature is one square on a 10 ft map and a Tiny one half a square.
    const size = campaign.useCreatureSize && c.size ? sizeOnMap(c.size, map.feetPerSquare ?? 5) : { width: 1, height: 1 };
    const position = toCell(map, a.x, a.y, a.origin, size.height);
    const hpMax = c.statBlock?.hpMax ?? 10;
    const { token } = await ctx.api.json<{ token: TokenRow }>('POST', `/api/campaigns/${a.campaignId}/maps/${a.mapId}/tokens`, {
      json: {
        name: a.name ?? c.name, imageUrl: c.imageUrl || undefined, position, size, type: 'npc', displayMode: c.displayMode ?? 'pog',
        disposition: a.disposition ?? c.disposition, hp: { current: hpMax, max: hpMax, temp: 0 },
        // Players see the HP of friendly and neutral NPCs, not of enemies or monsters.
        showHpBar: ['friendly', 'neutral'].includes((a.disposition ?? c.disposition) ?? ''), visible: a.visible ?? false,
        conditions: [], statBlock: c.statBlock, creatureTemplateId: c.id, nameHidden: a.nameHidden,
      },
    });
    await manifest.add('token', [inMap(a.mapId, token.id)]);
    return tokenDetail(token, map, manifest);
  });

  tool('set_creature_picture', `Upload a picture under MISTWARDEN_MCP_FILE_ROOT (PNG, JPEG, WebP) and set it as a creature's token picture, which place_creature gives new tokens; tokens already on a map keep theirs (change those with update_token imagePath). For the campaign's own creatures and imported ones; SRD creatures take none. An imported creature is listed in every campaign, so its picture is uploaded as a global token picture the whole instance sees, which needs a platform admin account (checked before anything is uploaded). A creature that has a picture is only changed with replace: true.`, {
    campaignId: campaignIdArg, creatureId: id('Creature id (from search_creatures).'),
    imagePath: z.string().max(1000),
    replace: z.boolean().optional().describe('Default false.'),
  }, async (a) => {
    const { manifest } = await campaignAsGm(ctx, a.campaignId);
    const c = await ctx.api.json<Creature>('GET', `/api/campaigns/${a.campaignId}/creatures/${a.creatureId}`);
    const own = c.campaignId === a.campaignId;
    if (!own && !(c.campaignId === null && c.source.startsWith('custom:'))) {
      throw new GuardError(`Refused: ${c.name} is neither this campaign's own creature nor an imported one, so its picture stays. A token of it takes one with update_token imagePath.`);
    }
    if (c.imageUrl && !a.replace) throw new GuardError(`Refused: ${c.name} already has a picture (${c.imageUrl}). Pass replace: true to change it.`);
    if (!own) {
      const { user } = await once('me', () => ctx.api.json<{ user: { id: string; platformRole: string } }>('GET', '/api/auth/me'));
      if (user.platformRole !== 'ADMIN') throw new GuardError(`Refused: ${c.name} is an imported creature, listed in every campaign, so only a platform admin account may give it a picture.`);
    }
    let assetId: string;
    if (own) assetId = await uploadTokenPicture(manifest, a.campaignId, c.name, a.imagePath);
    else {
      const { file, bytes } = await readLocal(ctx, a.imagePath);
      assetId = (await uploadPicture(ctx, null, 'TOKEN', c.name, file, bytes, pictureInfo(bytes).mime)).id;
    }
    const saved = await (own
      ? ctx.api.json<{ imageUrl: string | null }>('PUT', `/api/campaigns/${a.campaignId}/creatures/${a.creatureId}`, { json: { imageUrl: assetId } })
      : ctx.api.json<{ imageUrl: string | null }>('PUT', `/api/creatures/imported/${a.creatureId}/picture`, { json: { assetId } })
    ).catch((err: unknown) => {
      throw new GuardError(`The picture was uploaded as ${own ? 'campaign' : 'global'} asset ${assetId}, but the creature did not take it: remove that asset in Mistwarden if it is not wanted. ${err instanceof Error ? err.message : String(err)}`);
    });
    return { creatureId: a.creatureId, name: c.name, imageUrl: saved.imageUrl, previousImageUrl: c.imageUrl ?? null };
  });

  const listSpells = async (campaignId: string) => (await ctx.api.json<{ spells: Spell[] }>('GET', `/api/campaigns/${campaignId}/spells`)).spells;
  const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

  tool('list_spells', 'The spells this campaign may use (the SRD, the instance\'s imported ones, the campaign\'s own), filtered here by name and level: id, name, source, level, school, area ({ shape, sizeFt, widthFt } or null), element, concentration, and the mechanics read from its text: castingTimeKind (action, bonus, reaction, other), damage ("8d6 fire"), saveAbility, attackType (melee, ranged) and higherLevel (dice per slot level above the base, "1d8/2" per two, "cantrip:1d10" for a cantrip), healing (the hit points a healing spell gives back: "1d8+mod" is 1d8 plus the spellcasting ability modifier, "4d8+15", "70"), projectiles and projectilesPerSlot (darts or rays at the spell\'s level and more per slot level above it; each its own spell attack where attackType is set), delayedDamage (on a hit, at the end of the target\'s next turn, "2d4 acid"), missEffect and saveEffect (what a miss or a successful save leaves of the damage: half or none; a null saveEffect means half), hpPool (hit points of creatures affected, lowest first, "5d8"), noCastDamage (casting rolls none of the damage or healing), damageAddsUp (the damage entries are one sum, not alternatives) and scaledDamage (which entries higherLevel grows: "all" or damage types; null the first), each null where unknown, and classes (the class spell lists it is on, empty where none is known).', {
    campaignId: campaignIdArg,
    query: z.string().max(200).optional().describe('Part of the name.'),
    level: z.number().int().min(0).max(9).optional().describe('0 for cantrips.'),
    limit: z.number().int().min(1).max(200).optional().describe('Default 50.'),
  }, async ({ campaignId, query, level, limit }) => {
    await campaignAsGm(ctx, campaignId);
    const needle = query?.toLocaleLowerCase();
    const found = (await listSpells(campaignId)).filter((s) => (!needle || s.name.toLocaleLowerCase().includes(needle)) && (level === undefined || s.level === level));
    return {
      total: found.length,
      spells: found.slice(0, limit ?? 50).map((s) => ({
        id: s.id, name: s.name, source: s.source, level: s.level, school: s.school, area: s.area, element: s.element, concentration: s.concentration,
        castingTimeKind: s.castingTimeKind ?? null, damage: s.damage ?? null, saveAbility: s.saveAbility ?? null, attackType: s.attackType ?? null, higherLevel: s.higherLevel ?? null, healing: s.healing ?? null,
        projectiles: s.projectiles ?? null, projectilesPerSlot: s.projectilesPerSlot ?? null, delayedDamage: s.delayedDamage ?? null, missEffect: s.missEffect ?? null, hpPool: s.hpPool ?? null, saveEffect: s.saveEffect ?? null, noCastDamage: s.noCastDamage ?? null, damageAddsUp: s.damageAddsUp ?? null, scaledDamage: s.scaledDamage ?? null, classes: s.classes ?? [],
      })),
    };
  }, true);

  tool('get_spell', 'One spell in full, with its description and the mechanics list_spells names.', { campaignId: campaignIdArg, spellId: id('Spell id (from list_spells).') }, async ({ campaignId, spellId }) => {
    await campaignAsGm(ctx, campaignId);
    return ctx.api.json('GET', `/api/campaigns/${campaignId}/spells/${spellId}`);
  }, true);

  interface Item { id: string; name: string; source: string; kind: string; subtype: string | null; rarity: string | null; costCp: number | null; weightLb: number | null; requiresAttunement: boolean; hidden: boolean; baseItemId: string | null }

  tool('search_items', 'Search the items this campaign may use (the instance\'s, imported ones included, and the campaign\'s own; a campaign\'s override listed in place of the item it changes), filtered here by name, kind and rarity: id, name, source, kind, subtype, rarity (null for a mundane item), cost in copper (costCp; a 5E sheet\'s value is costCp / 100 gp), weight, attunement, hidden.', {
    campaignId: campaignIdArg,
    query: z.string().max(200).optional().describe('Part of the name.'),
    kind: z.string().max(20).optional().describe('weapon, armor, shield, gear, tool, mount, vehicle, trade, wondrous, potion, ring, rod, scroll, staff or wand.'),
    rarity: z.string().max(20).optional().describe('common, uncommon, rare, very rare, legendary, artifact or varies.'),
    limit: z.number().int().min(1).max(200).optional().describe('Default 50.'),
  }, async ({ campaignId, query, kind, rarity, limit }) => {
    await campaignAsGm(ctx, campaignId);
    const needle = query?.toLocaleLowerCase();
    const { items } = await ctx.api.json<{ items: Item[] }>('GET', `/api/campaigns/${campaignId}/items`);
    const found = items.filter((i) => (!needle || i.name.toLocaleLowerCase().includes(needle)) && (!kind || i.kind === kind) && (!rarity || i.rarity === rarity));
    return {
      total: found.length,
      items: found.slice(0, limit ?? 50).map((i) => ({
        id: i.id, name: i.name, source: i.source, kind: i.kind, subtype: i.subtype, rarity: i.rarity, costCp: i.costCp, weightLb: i.weightLb,
        requiresAttunement: i.requiresAttunement, hidden: i.hidden, overrides: i.baseItemId,
      })),
    };
  }, true);

  tool('get_item', 'One item in full, with its description. An instance item the campaign overrides answers as its override.', { campaignId: campaignIdArg, itemId: id('Item id (from search_items).') }, async ({ campaignId, itemId }) => {
    await campaignAsGm(ctx, campaignId);
    return ctx.api.json('GET', `/api/campaigns/${campaignId}/items/${itemId}`);
  }, true);

  tool('give_item', 'Give a 5E character of the campaign an item from the library: a new inventory row copied from it, or more of one the character holds already. A hidden item becomes visible to that character\'s player. Players see the change at once; an editor open on the sheet must reload. Needs MISTWARDEN_MCP_COGM=1.', {
    campaignId: campaignIdArg, characterId: id('Character id (from list_characters).'), itemId: id('Item id (from search_items).'),
    quantity: z.number().int().min(1).max(10_000).optional().describe('Default 1.'),
    unidentified: z.object({
      name: z.string().min(1).max(200).describe('What the player sees instead of the item\'s name.'),
      notes: z.string().max(5_000).optional().describe('What the player reads about it.'),
      looksLike: id('Id of a non-magic library item whose values the sheet\'s row takes.').optional(),
      curse: z.union([z.object({
        text: z.string().min(1).max(5_000).optional(), bindsAttunement: z.boolean().optional(), bindsWearing: z.boolean().optional(),
        revealOn: z.enum(['attune', 'equip', 'dm']).optional().describe('When it shows itself: attuned (default), put on, or when the DM says so.'),
      }).strict(), z.literal(false)]).optional().describe('A curse its player does not know of; needs a text. Armor of Vulnerability, Berserker Axe, Demon Armor and Shield of Missile Attraction fill in their own; false: none.'),
    }).strict().optional().describe('Give it as an item the player does not know yet. Only the DM learns what it is. The four cursed SRD items can be given only so.'),
  }, async ({ campaignId, characterId, itemId, quantity, unidentified }) => {
    await campaignAsGm(ctx, campaignId);
    if (!ctx.settings.coGm) throw new GuardError('Refused: giving items changes a player\'s sheet at the table. Start the server with MISTWARDEN_MCP_COGM=1.');
    assertUuid(characterId, 'characterId');
    assertUuid(itemId, 'itemId');
    if (unidentified?.looksLike !== undefined) assertUuid(unidentified.looksLike, 'unidentified.looksLike');
    const { character: _sheet, ...given } = await ctx.api.json<Record<string, unknown>>('POST', `/api/campaigns/${campaignId}/characters/${characterId}/inventory`, {
      json: { itemId, quantity: quantity ?? 1, ...(unidentified && { unidentified }) },
    });
    return given;
  });

  // ---- Spell areas (game state) ----

  const areaLook = {
    anchorX: pixel('Anchor x: the centre of a sphere, cylinder or cube, the point a cone or line starts from'),
    anchorY: pixel('Anchor y'),
    towardX: pixel('Aim x: a cone or line points from the anchor toward this point').optional(),
    towardY: pixel('Aim y').optional(),
    angleDegrees: z.number().min(-360).max(360).optional().describe('Instead of toward: the direction in degrees, 0 = right, 90 = down (y grows downward).'),
    element: z.enum(['fire', 'cold', 'water', 'lightning', 'acid', 'poison', 'necrotic', 'radiant', 'thunder', 'force', 'psychic', 'none']).optional().describe('How it looks.'),
    label: z.string().max(60).optional(),
    audience: z.enum(['ALL', 'GM']).optional().describe('ALL (default): every reader of the map sees it. GM: only the GM.'),
  };
  const areaShape = {
    shape: z.enum(['sphere', 'cylinder', 'cone', 'line', 'cube']),
    sizeFt: z.number().int().min(5).max(500).describe('Radius (sphere, cylinder), length (cone, line) or side (cube), in feet.'),
    widthFt: z.number().int().min(5).max(100).optional().describe('A line\'s width in feet.'),
  };
  const AREAS = `Areas are game state: on maps this server created, or with MISTWARDEN_MCP_COGM=1 on any map, the one players see too. Anchor in MAP PIXELS (origin top-left).`;
  type AreaLook = { anchorX: number; anchorY: number; towardX?: number; towardY?: number; angleDegrees?: number; element?: string; label?: string; audience?: string };

  const placeArea = async (campaignId: string, mapId: string, look: AreaLook, shape: SpellArea, spellId: string | null, element: string | undefined, label: string | undefined) => {
    const { manifest } = await mapStateGuard(campaignId, mapId);
    if ((look.towardX === undefined) !== (look.towardY === undefined)) throw new GuardError('Give towardX and towardY together.');
    const angle = look.towardX !== undefined && look.towardY !== undefined
      ? Math.atan2(look.towardY - look.anchorY, look.towardX - look.anchorX)
      : ((look.angleDegrees ?? 0) * Math.PI) / 180;
    const area = {
      shape: shape.shape, anchorX: look.anchorX, anchorY: look.anchorY, angle, sizeFt: shape.sizeFt,
      widthFt: shape.shape === 'line' ? (shape.widthFt ?? 5) : null, element: element ?? 'none', label: label ?? null, spellId, audience: look.audience ?? 'ALL',
    };
    const { id: areaId } = await ctx.api.json<{ id: string }>('POST', `/api/campaigns/${campaignId}/maps/${mapId}/areas`, { json: { area } });
    await manifest.add('area', [inMap(mapId, areaId)]);
    return { areaId, ...area };
  };

  tool('place_area', `Place a spell-area template on a map. ${AREAS}`, {
    campaignId: campaignIdArg, mapId: mapIdArg, ...areaShape, ...areaLook,
  }, async ({ campaignId, mapId, shape, sizeFt, widthFt, ...look }) =>
    placeArea(campaignId, mapId, look, { shape, sizeFt, widthFt }, null, look.element, look.label));

  tool('place_spell_area', `Place the area of a spell, by spellId or spellName, as the server stores it; shape and sizeFt override it, and are needed for a spell with no area. A name used by more than one spell is refused with the candidates. ${AREAS}`, {
    campaignId: campaignIdArg, mapId: mapIdArg,
    spellId: id('Spell id (from list_spells).').optional(), spellName: z.string().min(1).max(200).optional(),
    shape: areaShape.shape.optional(), sizeFt: areaShape.sizeFt.optional(), widthFt: areaShape.widthFt,
    ...areaLook,
  }, async ({ campaignId, mapId, spellId, spellName, shape, sizeFt, widthFt, ...look }) => {
    await campaignAsGm(ctx, campaignId);
    let spell: Spell;
    if (spellId) {
      spell = await ctx.api.json<Spell>('GET', `/api/campaigns/${campaignId}/spells/${spellId}`);
    } else if (spellName) {
      const matches = (await listSpells(campaignId)).filter((s) => sameName(s.name, spellName));
      if (matches.length === 0) throw new GuardError(`No spell named "${spellName}". Find it with list_spells.`);
      if (matches.length > 1) {
        throw new GuardError(`More than one spell is named "${spellName}"; call again with spellId: ${JSON.stringify(matches.map((s) => ({ id: s.id, source: s.source, area: s.area })))}`);
      }
      spell = matches[0];
    } else {
      throw new GuardError('Give spellId or spellName.');
    }
    const stored = spell.area;
    const areaOf: SpellArea | null = shape && sizeFt ? { shape, sizeFt, widthFt } : stored ? { ...stored, ...(shape ? { shape } : {}), ...(sizeFt ? { sizeFt } : {}), ...(widthFt ? { widthFt } : {}) } : null;
    if (!areaOf) throw new GuardError(`"${spell.name}" has no area stored: give shape and sizeFt (and widthFt for a line).`);
    return placeArea(campaignId, mapId, look, areaOf, spell.id, look.element ?? spell.element, look.label ?? spell.name.slice(0, 60));
  });

  tool('list_areas', 'The spell areas on a map, with their ids.', { campaignId: campaignIdArg, mapId: mapIdArg }, async ({ campaignId, mapId }) => {
    const { manifest } = await campaignAsGm(ctx, campaignId);
    const { areas } = await ctx.api.json<{ areas: Array<{ id: string }> }>('GET', `/api/campaigns/${campaignId}/maps/${mapId}/areas`);
    return areas.map((a) => ({ ...a, createdByThisServer: manifest.has('area', inMap(mapId, a.id)) }));
  }, true);

  tool('remove_area', 'Erase one spell area: one this server placed, or with MISTWARDEN_MCP_COGM=1 any. An area held by a character\'s concentration (placed from the app) ends that character\'s concentration on the spell when erased.', {
    campaignId: campaignIdArg, mapId: mapIdArg, areaId: id('Area id (from list_areas).'),
  }, async ({ campaignId, mapId, areaId }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    assertPlayable(manifest, 'area', inMap(mapId, areaId), ctx.settings);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId, true);
    await ctx.api.json('DELETE', `/api/campaigns/${campaignId}/maps/${mapId}/areas/${areaId}`);
    await manifest.remove('area', [inMap(mapId, areaId)]);
    return { removed: areaId };
  });

  tool('clear_areas', 'Erase every spell area on a map, the players\' too. Areas held by a character\'s concentration end that character\'s concentration on the spell. Needs MISTWARDEN_MCP_COGM=1 or MISTWARDEN_MCP_ALLOW_ANY_EDIT=1.', {
    campaignId: campaignIdArg, mapId: mapIdArg,
  }, async ({ campaignId, mapId }) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    if (!ctx.settings.coGm && !ctx.settings.allowAnyEdit) throw new GuardError('Refused: clearing removes areas this server did not place. Use remove_area, or start the server with MISTWARDEN_MCP_COGM=1.');
    assertNotLive(ctx.settings, campaign.currentMapId, mapId, true);
    await ctx.api.json('DELETE', `/api/campaigns/${campaignId}/maps/${mapId}/areas`);
    await manifest.remove('area', manifest.ids('area').filter((k) => k.startsWith(`${mapId}/`)));
    return { cleared: mapId };
  });

  tool('reset_exploration', 'Forget what the players have explored on a map (their greyed-in memory). Game state: maps this server created, or with MISTWARDEN_MCP_COGM=1 any map, the one players see too.', {
    campaignId: campaignIdArg, mapId: mapIdArg,
  }, async ({ campaignId, mapId }) => {
    await mapStateGuard(campaignId, mapId);
    await ctx.api.json('POST', `/api/campaigns/${campaignId}/maps/${mapId}/exploration/reset`);
    return { reset: mapId };
  });

  // ---- Difficult terrain (Map.difficultCells: cells as tokens count them) ----

  const cellIndex = z.number().int().min(0).max(499);
  const terrainArgs = {
    campaignId: campaignIdArg, mapId: mapIdArg,
    rects: z.array(z.object({ x: cellIndex, y: cellIndex, width: z.number().int().min(1).max(500), height: z.number().int().min(1).max(500) })).max(200).optional()
      .describe('Rectangles of cells: x, y the bottom-left cell, width to the right, height upward.'),
    cells: z.array(z.object({ x: cellIndex, y: cellIndex })).max(2000).optional().describe('Single cells.'),
  };
  const CELLS = 'Cells count as token positions do: x from the left, y from the BOTTOM. Square maps only: a hex map counts no difficult terrain.';
  const WHOLE_LIST = 'The list is saved whole, so terrain painted in the app at the same moment can be lost.';
  /** The cells as runs along each row, bottom row first: short to read. */
  const terrainSummary = (mapId: string, cells: readonly Cell[]) => {
    const runs: Array<{ x: number; y: number; width: number }> = [];
    for (const c of [...cells].sort((a, b) => a.y - b.y || a.x - b.x)) {
      const last = runs.at(-1);
      if (last && last.y === c.y && last.x + last.width === c.x) last.width++;
      else runs.push({ x: c.x, y: c.y, width: 1 });
    }
    return { mapId, difficultCells: cells.length, runs };
  };

  const editTerrain = async ({ campaignId, mapId, rects = [], cells = [] }: { campaignId: string; mapId: string; rects?: Array<Cell & { width: number; height: number }>; cells?: Cell[] }, difficult: boolean, all = false) => {
    const { campaign, manifest } = await campaignAsGm(ctx, campaignId);
    assertEditable(manifest, 'map', mapId, ctx.settings.allowAnyEdit);
    assertNotLive(ctx.settings, campaign.currentMapId, mapId);
    if (!all && rects.length + cells.length === 0) throw new GuardError('Give rects or cells.');
    // One edit of a map after another: each reads the list the one before wrote.
    return oneAtATime(mapId, () => writeTerrain(campaignId, mapId, rects, cells, difficult, all));
  };

  const terrainQueue = new Map<string, Promise<unknown>>();
  const oneAtATime = <T>(key: string, work: () => Promise<T>): Promise<T> => {
    const run = (terrainQueue.get(key) ?? Promise.resolve()).then(work, work);
    terrainQueue.set(key, run);
    return run;
  };

  const writeTerrain = async (campaignId: string, mapId: string, rects: Array<Cell & { width: number; height: number }>, cells: Cell[], difficult: boolean, all: boolean) => {
    const map = await getMap(ctx, campaignId, mapId);
    if (difficult && isHexMap(map)) {
      throw new GuardError('Refused: a hex map counts no difficult terrain (a hex costs the feet per hex) and draws none, so painting would change nothing. Clearing still works.');
    }
    const boxes = [...rects, ...cells.map((c) => ({ ...c, width: 1, height: 1 }))];
    const outside = boxes.find((b) => b.x + b.width > map.width || b.y + b.height > map.height);
    if (outside) throw new GuardError(`Cells must be on the map: it is ${map.width} wide and ${map.height} high (x 0-${map.width - 1}, y 0-${map.height - 1}).`);
    // Cells a smaller grid left off the map are dropped: the server refuses a list that holds any.
    const next = new Map((all ? [] : (map.difficultCells ?? []).filter((c) => c.x < map.width && c.y < map.height)).map((c) => [`${c.x},${c.y}`, c]));
    for (const box of boxes) {
      for (let x = box.x; x < box.x + box.width; x++) {
        for (let y = box.y; y < box.y + box.height; y++) {
          if (difficult) next.set(`${x},${y}`, { x, y });
          else next.delete(`${x},${y}`);
        }
      }
    }
    // The server keeps the whole list and says how many it takes at most.
    await ctx.api.json('PUT', `/api/campaigns/${campaignId}/maps/${mapId}`, { json: { difficultCells: [...next.values()] } });
    return terrainSummary(mapId, [...next.values()]);
  };

  tool('get_difficult_terrain', `The map's painted difficult terrain, as runs of cells along each row. ${CELLS}`, { campaignId: campaignIdArg, mapId: mapIdArg }, async ({ campaignId, mapId }) => {
    await campaignAsGm(ctx, campaignId);
    return terrainSummary(mapId, (await getMap(ctx, campaignId, mapId)).difficultCells ?? []);
  }, true);

  tool('paint_difficult_terrain', `Paint cells of a map as difficult terrain (moving costs double). ${CELLS} ${WHOLE_LIST} Same guards as update_map_settings.`, terrainArgs,
    async (a) => editTerrain(a, true));

  tool('clear_difficult_terrain', `Clear difficult terrain from cells of a map, or from all of it (all: true). ${CELLS} ${WHOLE_LIST} Same guards as update_map_settings.`, {
    ...terrainArgs, all: z.boolean().optional().describe('Clear the whole map; rects and cells are then not needed.'),
  }, async ({ all, ...a }) => editTerrain(all ? { campaignId: a.campaignId, mapId: a.mapId } : a, false, all === true));

  // ---- Traps and triggers (map areas of kind 'trigger') ----

  const trapAbility = z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha']);
  const trapDamageType = z.enum(['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder']);
  const trapCondition = z.enum(['blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious']);
  const trapDice = z.string().regex(/^([1-9]\d?d(4|6|8|10|12|20)([+-]\d{1,2})?|[1-9]\d?)$/);
  const trapDc = z.number().int().min(1).max(30);
  const rounds = z.number().int().min(1).max(14_400);
  const feet = z.number().int().min(5).max(500);
  const onSave = z.enum(['half', 'none', 'full']);
  // Every field the app's trigger editor sets, with the server's limits (backend validators/areas.ts). null clears.
  const triggerArgs = {
    label: z.string().max(60).nullable().optional().describe('Name of the trap. Players see it only on a trigger that is shown to them.'),
    hiddenFromPlayers: z.boolean().optional().describe('Default true: players are sent nothing of it until it fires.'),
    onceOnly: z.boolean().optional().describe('Default true: it is gone once it fires. false: it stays, and players see it from then on.'),
    triggerFiresOn: z.enum(['any', 'kind']).optional().describe('Default any creature; kind: only triggerCreatureType.'),
    triggerCreatureType: z.string().nullable().optional().describe('aberration, beast, celestial, construct, dragon, elemental, fey, fiend, giant, humanoid, monstrosity, ooze, plant or undead.'),
    triggerOn: z.enum(['enter', 'door', 'manual']).optional().describe('What sets it off: a creature moving in (default), the door triggerDoorId opened, or the DM by hand.'),
    triggerDoorId: z.string().uuid().nullable().optional().describe('With triggerOn door only: the door\'s wall id (from get_map).'),
    damage: trapDice.nullable().optional().describe('Dice such as 3d8, or a whole number 1-99. Needs damageType.'),
    damageType: trapDamageType.nullable().optional(),
    saveAbility: trapAbility.nullable().optional(),
    saveDc: trapDc.nullable().optional().describe('Needed with saveAbility.'),
    damageOnSave: onSave.nullable().optional().describe('What a passed save leaves of the damage (default half).'),
    extraDamage: trapDice.nullable().optional(),
    extraDamageType: trapDamageType.nullable().optional(),
    extraDamageOnSave: onSave.nullable().optional(),
    condition: trapCondition.nullable().optional().describe('Given on a failed save (needs saveAbility and saveDc) together with conditionLasts.'),
    conditionLasts: z.enum(['inside', 'area', 'rounds', 'save', 'removed']).nullable().optional(),
    conditionRounds: rounds.nullable().optional().describe('With conditionLasts rounds (or save, as a cap).'),
    conditionSave: trapAbility.nullable().optional().describe('With conditionLasts save: the repeated save.'),
    conditionAlways: trapCondition.nullable().optional().describe('Given whether the save is passed or not.'),
    escapeDc: trapDc.nullable().optional().describe('DC to get free of the condition, with escapeAbility.'),
    escapeAbility: trapAbility.nullable().optional(),
    attack: z.object({
      bonus: z.number().int().min(-5).max(20), count: z.number().int().min(1).max(10),
      targets: z.enum(['trigger', 'random']).describe('The creature that set it off, or one at random within rangeFt for each roll.'),
      rangeFt: feet.optional(),
    }).nullable().optional().describe('Attack rolls against Armor Class before the damage.'),
    fallFt: z.number().int().min(10).max(200).nullable().optional().describe('A pit: feet fallen. Not with attack.'),
    burstFt: feet.nullable().optional().describe('Everyone in this radius is dealt it, round corners too (Glyph of Warding\'s explosive runes: 20).'),
    storedSpellName: z.string().max(60).nullable().optional().describe('A spell glyph: the spell it holds, cast by the DM when it fires.'),
    storedSpellId: z.string().max(64).nullable().optional(),
    storedSpellLevel: z.number().int().min(1).max(9).nullable().optional().describe('At most 3, or glyphSlotLevel.'),
    glyphSlotLevel: z.number().int().min(3).max(9).nullable().optional(),
    spellId: z.string().max(64).nullable().optional().describe('The spell the trigger came from (from list_spells).'),
    remainingRounds: rounds.nullable().optional().describe('How long it lasts; null until removed.'),
    detectDc: trapDc.nullable().optional().describe('Passive Perception that notices it (only the DM is told).'),
    disableDc: trapDc.nullable().optional(),
    magical: z.boolean().nullable().optional(),
    dispelDc: trapDc.nullable().optional().describe('With magical true only.'),
    disabled: z.boolean().optional().describe('true: it does not fire.'),
  };
  const TRIGGER_NOTICE = 'Hidden (the default) players are sent nothing of it until it fires. Shown, they are sent its square, label and look, never what it does, its DCs or conditions. A character passing near a hidden one with detectDc is reported to the DM alone. When it fires only the DM gets a card, to resolve or skip; players notice what resolving does to their tokens, and one that stays is shown to them from then on.';
  type TriggerRow = Record<string, unknown> & { id: string; kind: string };

  const triggersOn = async (campaignId: string, mapId: string) =>
    (await ctx.api.json<{ areas: TriggerRow[] }>('GET', `/api/campaigns/${campaignId}/maps/${mapId}/areas`)).areas.filter((a) => a.kind === 'trigger');

  /** What the app's editor refuses and the server takes (frontend SpellAreaCard.tsx triggerFields). */
  const checkTrigger = (t: Record<string, unknown>) => {
    if (t.damage && !t.damageType) throw new GuardError('Give damageType with damage.');
    if (t.extraDamage && !t.extraDamageType) throw new GuardError('Give extraDamageType with extraDamage.');
    if (t.saveAbility && !t.saveDc && (t.damage || t.extraDamage || t.condition)) throw new GuardError('Give saveDc with saveAbility.');
    if (t.condition && !t.conditionLasts) throw new GuardError('Give conditionLasts with condition.');
  };

  const postTrigger = async (manifest: Manifest, campaignId: string, mapId: string, area: Record<string, unknown>) => {
    checkTrigger(area);
    const { id: areaId } = await ctx.api.json<{ id: string }>('POST', `/api/campaigns/${campaignId}/maps/${mapId}/areas`, { json: { area } });
    await manifest.add('area', [inMap(mapId, areaId)]);
    return areaId;
  };

  tool('list_triggers', 'The traps and triggers on a map, as the DM has them, with their ids.', { campaignId: campaignIdArg, mapId: mapIdArg }, async ({ campaignId, mapId }) => {
    const { manifest } = await campaignAsGm(ctx, campaignId);
    return (await triggersOn(campaignId, mapId)).map((a) => ({ ...a, createdByThisServer: manifest.has('area', inMap(mapId, a.id)) }));
  }, true);

  tool('add_trigger', `Put a trap or trigger on a map: it covers the one square (or hex) at its anchor. ${TRIGGER_NOTICE} ${AREAS}`, {
    campaignId: campaignIdArg, mapId: mapIdArg,
    anchorX: pixel('x of the centre of the trap\'s square'), anchorY: pixel('y of it'),
    ...triggerArgs,
  }, async ({ campaignId, mapId, ...given }) => {
    const { manifest } = await mapStateGuard(campaignId, mapId);
    const map = await getMap(ctx, campaignId, mapId);
    // As the app places one (frontend MapCanvas.tsx): a cube of one square, hidden, once only.
    const area = {
      shape: 'cube', sizeFt: Math.max(5, map.feetPerSquare ?? 5), exact: isHexMap(map), kind: 'trigger', audience: 'ALL', element: 'none',
      hiddenFromPlayers: true, onceOnly: true, triggerFiresOn: 'any', ...given,
    };
    return { areaId: await postTrigger(manifest, campaignId, mapId, area), ...area };
  });

  tool('update_trigger', `Change a trap or trigger: only the fields given change, null clears one (clear what depends on it too, as saveDc with saveAbility). The server has no change in place, so the trigger is placed anew: it gets a new id, THE ANSWER'S areaId REPLACES THE OLD ONE, and this account becomes its maker. One another person made (a player's glyph) is therefore refused unless takeOver: true. ${TRIGGER_NOTICE} ${AREAS}`, {
    campaignId: campaignIdArg, mapId: mapIdArg, areaId: id('Trigger id (from list_triggers).'),
    anchorX: pixel('x of the centre of its square').optional(), anchorY: pixel('y of it').optional(),
    ...triggerArgs,
    takeOver: z.boolean().optional().describe('Change a trigger another person made, which then counts as this account\'s.'),
  }, async ({ campaignId, mapId, areaId, takeOver, ...changes }) => {
    const { manifest } = await mapStateGuard(campaignId, mapId);
    assertPlayable(manifest, 'area', inMap(mapId, areaId), ctx.settings);
    const old = (await triggersOn(campaignId, mapId)).find((a) => a.id === areaId);
    if (!old) throw new GuardError(`No trigger ${areaId} on this map. Find it with list_triggers.`);
    if (!takeOver && old.authorId) {
      const { user } = await once('me', () => ctx.api.json<{ user: { id: string } }>('GET', '/api/auth/me'));
      if (old.authorId !== user.id) throw new GuardError('Refused: another person made this trigger (a player\'s glyph, say), and changing it makes it yours, so they lose it. Pass takeOver: true if that is meant.');
    }
    // The server drops the keys it does not take (id, authorId, createdAt). New first: a refusal leaves the old one.
    const next = await postTrigger(manifest, campaignId, mapId, { ...old, ...changes });
    await ctx.api.json('DELETE', `/api/campaigns/${campaignId}/maps/${mapId}/areas/${areaId}`).catch((err: unknown) => {
      throw new GuardError(`The changed trigger is ${next}, but the old one (${areaId}) could not be removed: remove one with delete_trigger. ${err instanceof Error ? err.message : String(err)}`);
    });
    await manifest.remove('area', [inMap(mapId, areaId)]);
    return { areaId: next, replaced: areaId };
  });

  tool('delete_trigger', `Delete a trap or trigger. Cannot be undone. ${BACKUP_NEEDED} ${AREAS}`, {
    campaignId: campaignIdArg, mapId: mapIdArg, areaId: id('Trigger id (from list_triggers).'),
  }, async ({ campaignId, mapId, areaId }) => {
    const { manifest } = await mapStateGuard(campaignId, mapId);
    assertPlayable(manifest, 'area', inMap(mapId, areaId), ctx.settings);
    assertBackedUp(manifest, ctx.settings.backupMaxAgeHours);
    if (!(await triggersOn(campaignId, mapId)).some((a) => a.id === areaId)) throw new GuardError(`No trigger ${areaId} on this map. An area that is no trigger goes with remove_area.`);
    await ctx.api.json('DELETE', `/api/campaigns/${campaignId}/maps/${mapId}/areas/${areaId}`);
    await manifest.remove('area', [inMap(mapId, areaId)]);
    return { deleted: areaId };
  });

  // ---- Playlists and moods: nothing here plays ----

  interface Playlist { id: string; name: string; shuffle: boolean; tracks: Array<{ assetId: string; name: string; durationSeconds: number | null }> }
  interface Mood { id: string; name: string; hue: string; effect: string | null; playlistId: string | null }
  interface AudioAsset { id: string; name: string; scope: string; campaignId: string | null }
  const playlistsOf = async (campaignId: string) => (await ctx.api.json<{ playlists: Playlist[] }>('GET', `/api/campaigns/${campaignId}/playlists`)).playlists;
  const moodsOf = async (campaignId: string) => (await ctx.api.json<{ moods: Mood[] }>('GET', `/api/campaigns/${campaignId}/moods`)).moods;

  /** The audio the GM may put in this campaign's playlists: the campaign's, their own and the instance's. */
  const audioOf = async (campaignId: string, search?: string) => {
    const { assets, pagination } = await ctx.api.json<{ assets: AudioAsset[]; pagination?: { total: number } }>(
      'GET', `/api/assets?type=AUDIO&usable=true&sort=name&limit=100${search ? `&search=${encodeURIComponent(search)}` : ''}`);
    return { assets: assets.filter((a) => a.scope !== 'CAMPAIGN' || a.campaignId === campaignId), more: (pagination?.total ?? 0) > assets.length };
  };

  /** Tracks given by asset id or by file name, as the server takes them. */
  const tracksFor = async (campaignId: string, given: string[]) => {
    const tracks: Array<{ assetId: string }> = [];
    for (const track of given) {
      if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(track)) { tracks.push({ assetId: track }); continue; }
      const found = (await audioOf(campaignId, track)).assets.filter((a) => a.name.trim().toLowerCase() === track.trim().toLowerCase());
      if (found.length !== 1) {
        throw new GuardError(found.length
          ? `Several audio files are named "${track}": ${found.map((a) => `${a.id} (${a.scope})`).join(', ')}. Give the id.`
          : `No audio file named "${track}" in this campaign's or your own library (see list_audio).`);
      }
      tracks.push({ assetId: found[0].id });
    }
    return tracks;
  };

  /** A change to the playlist the table hears or the mood in force is seen by everyone. */
  const assertNotPlaying = async (campaignId: string, kind: 'playlist' | 'mood', id: string) => {
    const { state } = await ctx.api.json<{ state: { source: string | null; playlistId: string | null; mood: { id: string } | null; resume: { playlistId: string } | null } }>(
      'GET', `/api/campaigns/${campaignId}/atmosphere/queue`);
    const inUse = kind === 'mood' ? state.mood?.id === id : (state.source === 'playlist' && state.playlistId === id) || state.resume?.playlistId === id;
    if (inUse) assertTableAction(ctx.settings, kind === 'mood' ? 'a change to the mood in force' : 'a change to the playlist playing now');
  };

  /** The one this server may change: of this campaign, created here (or any edit allowed), and not in use (or table tools on). */
  const ownOne = async <T extends { id: string; name: string }>(campaignId: string, kind: 'playlist' | 'mood', id: string, all: T[]) => {
    const { manifest } = await campaignAsGm(ctx, campaignId);
    assertUuid(id, `${kind}Id`);
    const found = all.find((x) => x.id === id);
    if (!found) throw new GuardError(`No ${kind} ${id} in this campaign.`);
    assertEditable(manifest, kind, id, ctx.settings.allowAnyEdit);
    await assertNotPlaying(campaignId, kind, id);
    return { found, manifest };
  };

  const trackArg = z.array(z.string().min(1).max(200)).max(200).describe('Audio asset ids or exact file names (list_audio), in playing order.');
  const playlistName = z.string().trim().min(1).max(80);

  tool('list_audio', 'Audio files that can go into this campaign\'s playlists: the campaign\'s, your own and the instance\'s, by name (up to 100; search narrows).', {
    campaignId: campaignIdArg, search: z.string().min(1).max(100).optional(),
  }, async ({ campaignId, search }) => {
    await campaignAsGm(ctx, campaignId);
    const { assets, more } = await audioOf(campaignId, search);
    return { audio: assets.map((a) => ({ assetId: a.id, name: a.name, scope: a.scope })), more };
  }, true);

  tool('list_playlists', 'The campaign\'s playlists with their tracks.', { campaignId: campaignIdArg }, async ({ campaignId }) => {
    await campaignAsGm(ctx, campaignId);
    return (await playlistsOf(campaignId)).map((p) => ({ playlistId: p.id, name: p.name, shuffle: p.shuffle, tracks: p.tracks.map((t) => ({ assetId: t.assetId, name: t.name })) }));
  }, true);

  tool('create_playlist', 'Create a playlist of the campaign (up to 200 tracks). Nothing starts playing: the DM does that in Mistwarden.', {
    campaignId: campaignIdArg, name: playlistName, shuffle: z.boolean().optional(), tracks: trackArg.optional(), allowDuplicate: z.boolean().optional(),
  }, async ({ campaignId, name, shuffle, tracks, allowDuplicate }) => {
    const { manifest } = await campaignAsGm(ctx, campaignId);
    assertNewName('playlist', name, (await playlistsOf(campaignId)).map((p) => p.name), allowDuplicate);
    const { playlist } = await ctx.api.json<{ playlist: Playlist }>('POST', `/api/campaigns/${campaignId}/playlists`, { json: { name, shuffle, tracks: await tracksFor(campaignId, tracks ?? []) } });
    await manifest.add('playlist', [playlist.id]);
    return { playlistId: playlist.id, name: playlist.name, tracks: playlist.tracks.length };
  });

  tool('update_playlist', 'Rename a playlist, turn shuffle on or off, replace its tracks (tracks) or append to them (addTracks). Only playlists this server created (unless MISTWARDEN_MCP_ALLOW_ANY_EDIT=1); the one playing now needs MISTWARDEN_MCP_COGM=1 or MISTWARDEN_MCP_PLAYER_VISIBLE=1.', {
    campaignId: campaignIdArg, playlistId: id('Playlist id (list_playlists).'), name: playlistName.optional(), shuffle: z.boolean().optional(), tracks: trackArg.optional(), addTracks: trackArg.optional(),
  }, async ({ campaignId, playlistId, name, shuffle, tracks, addTracks }) => {
    if (tracks && addTracks) throw new GuardError('Give tracks (replaces) or addTracks (appends), one of them.');
    if (name === undefined && shuffle === undefined && !tracks && !addTracks) throw new GuardError('Nothing to change.');
    const { found } = await ownOne(campaignId, 'playlist', playlistId, await playlistsOf(campaignId));
    const kept = found.tracks.map((t) => ({ assetId: t.assetId, durationSeconds: t.durationSeconds }));
    const next = addTracks ? [...kept, ...await tracksFor(campaignId, addTracks)] : tracks && await tracksFor(campaignId, tracks);
    const { playlist } = await ctx.api.json<{ playlist: Playlist }>('PATCH', `/api/campaigns/${campaignId}/playlists/${playlistId}`, { json: { name, shuffle, tracks: next } });
    return { playlistId, name: playlist.name, shuffle: playlist.shuffle, tracks: playlist.tracks.length };
  });

  tool('delete_playlist', `Delete a playlist this server created (its audio files stay). Cannot be undone. ${BACKUP_NEEDED}`, {
    campaignId: campaignIdArg, playlistId: id('Playlist id (list_playlists).'),
  }, async ({ campaignId, playlistId }) => {
    const { manifest } = await ownOne(campaignId, 'playlist', playlistId, await playlistsOf(campaignId));
    assertBackedUp(manifest, ctx.settings.backupMaxAgeHours);
    await ctx.api.json('DELETE', `/api/campaigns/${campaignId}/playlists/${playlistId}`);
    await manifest.remove('playlist', [playlistId]);
    return { deleted: playlistId };
  });

  const moodArgs = {
    hue: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a colour as #RRGGBB').describe('The tint, #RRGGBB.'),
    effect: z.string().max(50).nullable().describe('A weather effect (rain, mist, leaves, sparkles, snow, wind), or null for none.'),
    playlistId: z.string().uuid().nullable().describe('A playlist the mood plays when the DM switches to it, or null.'),
  };
  const moodName = z.string().trim().min(1).max(40);

  tool('list_moods', 'The campaign\'s moods (name, tint, weather, playlist), in their order.', { campaignId: campaignIdArg }, async ({ campaignId }) => {
    await campaignAsGm(ctx, campaignId);
    return (await moodsOf(campaignId)).map(({ id: moodId, ...m }) => ({ moodId, ...m }));
  }, true);

  tool('create_mood', 'Create a mood of the campaign. It does not switch to it: the DM does that in Mistwarden.', {
    campaignId: campaignIdArg, name: moodName, hue: moodArgs.hue, effect: moodArgs.effect.optional(), playlistId: moodArgs.playlistId.optional(), allowDuplicate: z.boolean().optional(),
  }, async ({ campaignId, allowDuplicate, ...mood }) => {
    const { manifest } = await campaignAsGm(ctx, campaignId);
    assertNewName('mood', mood.name, (await moodsOf(campaignId)).map((m) => m.name), allowDuplicate);
    const { mood: made } = await ctx.api.json<{ mood: Mood }>('POST', `/api/campaigns/${campaignId}/moods`, { json: mood });
    await manifest.add('mood', [made.id]);
    return { moodId: made.id, name: made.name };
  });

  tool('update_mood', 'Change a mood. Only moods this server created (unless MISTWARDEN_MCP_ALLOW_ANY_EDIT=1); the mood in force needs MISTWARDEN_MCP_COGM=1 or MISTWARDEN_MCP_PLAYER_VISIBLE=1.', {
    campaignId: campaignIdArg, moodId: id('Mood id (list_moods).'), name: moodName.optional(), hue: moodArgs.hue.optional(), effect: moodArgs.effect.optional(), playlistId: moodArgs.playlistId.optional(),
  }, async ({ campaignId, moodId, ...changes }) => {
    if (Object.values(changes).every((v) => v === undefined)) throw new GuardError('Nothing to change.');
    await ownOne(campaignId, 'mood', moodId, await moodsOf(campaignId));
    const { mood } = await ctx.api.json<{ mood: Mood }>('PATCH', `/api/campaigns/${campaignId}/moods/${moodId}`, { json: changes });
    return { moodId, name: mood.name, hue: mood.hue, effect: mood.effect, playlistId: mood.playlistId };
  });

  tool('delete_mood', `Delete a mood this server created. Cannot be undone. ${BACKUP_NEEDED}`, {
    campaignId: campaignIdArg, moodId: id('Mood id (list_moods).'),
  }, async ({ campaignId, moodId }) => {
    const { manifest } = await ownOne(campaignId, 'mood', moodId, await moodsOf(campaignId));
    assertBackedUp(manifest, ctx.settings.backupMaxAgeHours);
    await ctx.api.json('DELETE', `/api/campaigns/${campaignId}/moods/${moodId}`);
    await manifest.remove('mood', [moodId]);
    return { deleted: moodId };
  });

  // ---- Table: chat, dice, initiative, sessions, time of day ----

  const TABLE = 'Seen by the whole table: only with MISTWARDEN_MCP_COGM=1 or MISTWARDEN_MCP_PLAYER_VISIBLE=1.';
  const tableTools = ctx.settings.coGm || ctx.settings.playerVisible;

  tool('roll_dice', 'Roll dice as the GM, for example "1d20+5" or "4d6kh3". A secret roll (secret: true) goes to the GM alone and needs no switch; a public one is seen by the table and needs MISTWARDEN_MCP_COGM=1 or MISTWARDEN_MCP_PLAYER_VISIBLE=1.', {
    campaignId: campaignIdArg, expression: z.string().min(1).max(200),
    secret: z.boolean().optional().describe('Default false.'),
    purpose: z.string().max(200).optional().describe('What the roll is for, shown with it.'),
    characterName: z.string().max(200).optional().describe('Who rolls, shown with it.'),
    kind: z.enum(['attack', 'save', 'check', 'damage', 'initiative', 'hitdie', 'custom', 'heal']).optional().describe('What the roll is, for the dice log\'s colour and word.'),
    label: z.string().max(300).optional().describe('What it is for without the kind word, e.g. "Longsword".'),
  }, async ({ campaignId, ...roll }) => {
    await campaignAsGm(ctx, campaignId);
    if (!roll.secret) assertTableAction(ctx.settings, 'a public roll');
    return (await ctx.api.json<{ roll: unknown }>('POST', `/api/campaigns/${campaignId}/dice-rolls`, { json: roll })).roll;
  });

  tool('get_messages', 'The newest chat messages (whispers only where this account sent or received them), newest first; pass the answer\'s cursor for older ones.', {
    campaignId: campaignIdArg, limit: z.number().int().min(1).max(100).optional().describe('Default 30.'), cursor: z.string().max(500).optional(),
  }, async ({ campaignId, limit, cursor }) => {
    await campaignAsGm(ctx, campaignId);
    const q = new URLSearchParams({ limit: String(limit ?? 30) });
    if (cursor) q.set('cursor', cursor);
    return ctx.api.json('GET', `/api/campaigns/${campaignId}/messages?${q}`);
  }, true);

  tool('get_dice_rolls', 'The newest dice rolls, secret ones included (the GM sees all).', {
    campaignId: campaignIdArg, limit: z.number().int().min(1).max(100).optional().describe('Default 30.'), offset: z.number().int().min(0).optional(),
  }, async ({ campaignId, limit, offset }) => {
    await campaignAsGm(ctx, campaignId);
    return ctx.api.json('GET', `/api/campaigns/${campaignId}/dice-rolls?${new URLSearchParams({ limit: String(limit ?? 30), offset: String(offset ?? 0) })}`);
  }, true);

  tool('get_initiative', 'The initiative order as the GM sees it: round, whose turn, each combatant with its token.', { campaignId: campaignIdArg }, async ({ campaignId }) => {
    await campaignAsGm(ctx, campaignId);
    return (await ctx.api.json<{ state: unknown }>('GET', `/api/campaigns/${campaignId}/initiative`)).state;
  }, true);

  tool('get_music_queue', 'What the table\'s music plays now and the queue after it (titles, YouTube ids, who added each), the playlist it goes back to, and whether players may add.', { campaignId: campaignIdArg }, async ({ campaignId }) => {
    await campaignAsGm(ctx, campaignId);
    return (await ctx.api.json<{ state: unknown }>('GET', `/api/campaigns/${campaignId}/atmosphere/queue`)).state;
  }, true);

  tool('list_sessions', 'The campaign\'s sessions, newest first (up to 50), with their recaps; one without endedAt is still open (running or paused, see the campaign status).', { campaignId: campaignIdArg }, async ({ campaignId }) => {
    await campaignAsGm(ctx, campaignId);
    return (await ctx.api.json<{ sessions: unknown[] }>('GET', `/api/campaigns/${campaignId}/sessions`)).sessions;
  }, true);

  if (tableTools) {
    type WithCampaign<S extends z.ZodRawShape> = z.infer<z.ZodObject<S>> & { campaignId: string };
    const table = <S extends z.ZodRawShape>(name: string, description: string, shape: S, fn: (args: WithCampaign<S>) => Promise<unknown>) =>
      tool(name, `TABLE: ${description} ${TABLE}`, { campaignId: campaignIdArg, ...shape }, async (args) => {
        const a = args as unknown as WithCampaign<S>;
        await campaignAsGm(ctx, a.campaignId);
        return fn(a);
      });
    const post = async (route: string, json?: unknown) => ctx.api.json<Record<string, unknown>>('POST', route, { json });
    const put = async (route: string, json?: unknown) => ctx.api.json<Record<string, unknown>>('PUT', route, { json });
    const c = (args: { campaignId: string }) => `/api/campaigns/${args.campaignId}`;
    const openSession = async (campaignId: string) => {
      const { sessions } = await ctx.api.json<{ sessions: Array<{ id: string; endedAt: string | null }> }>('GET', `/api/campaigns/${campaignId}/sessions`);
      const open = sessions.find((s) => !s.endedAt);
      if (!open) throw new GuardError('No session is open: start one with start_session.');
      return open.id;
    };

    table('send_chat', 'Send a chat message as the GM to everyone in the campaign.', { content: z.string().min(1).max(2000) }, async (a) =>
      (await post(`${c(a)}/messages`, { content: a.content })).message);
    table('send_whisper', 'Whisper a chat message to one member (user id from get_campaign); only they and the GM see it.', {
      recipientId: z.string().uuid(), content: z.string().min(1).max(2000),
    }, async (a) => (await post(`${c(a)}/messages`, { content: a.content, recipientId: a.recipientId })).message);

    const tokenOnMap = { mapId: mapIdArg, tokenIds: z.array(z.string().min(1).max(100)).min(1).max(50).describe('Token ids (from list_tokens).') };
    table('start_combat', 'Begin combat with the combatants in the order: round 1, the first one acting.', {}, async (a) => (await post(`${c(a)}/initiative/start`)).state);
    table('next_turn', 'Pass the turn to the next combatant; after the last a new round begins. Refused while a reaction card of the turn is open, unless skipCards. Where a creature in its lair may act on initiative count 20 first, the turn is held: the state then has lairStop and the same creature acting, and the next call passes the turn.', {
      skipCards: z.boolean().optional().describe('Pass anyway: the open reaction cards of the turn close as Skip.'),
    }, async (a) => (await post(`${c(a)}/initiative/next`, a.skipCards ? { skipCards: true } : undefined)).state);
    table('end_combat', 'End combat and clear the order.', {}, async (a) => (await post(`${c(a)}/initiative/end`)).state);
    table('add_to_initiative', 'Add tokens of one map to the order, unrolled, at the bottom.', tokenOnMap, async (a) => {
      let state: unknown;
      for (const tokenId of a.tokenIds) state = (await post(`${c(a)}/initiative/combatants`, { tokenId, mapId: a.mapId })).state;
      return state;
    });
    table('roll_initiative', 'Roll initiative for tokens of one map, as the GM: the server works out the roll from the token\'s sheet or stat block (expression only where neither applies); a token not yet in the order joins it.', {
      ...tokenOnMap, expression: z.string().max(100).optional().describe('For example "1d20+2"; used only for a token without sheet or stat block.'),
    }, async (a) => {
      const rolled: unknown[] = [];
      let state: unknown;
      for (const tokenId of a.tokenIds) {
        const answer = await post(`${c(a)}/initiative/roll`, { tokenId, mapId: a.mapId, expression: a.expression });
        rolled.push({ tokenId, value: answer.value, rolled: answer.rolled });
        state = answer.state;
      }
      return { rolled, state };
    });
    table('remove_from_initiative', 'Take a combatant out of the order; the turn passes on if it was theirs.', { tokenId: z.string().min(1).max(100) }, async (a) =>
      (await ctx.api.json<{ state: unknown }>('DELETE', `${c(a)}/initiative/combatants/${encodeURIComponent(a.tokenId)}`)).state);
    table('set_initiative', 'Set a combatant\'s initiative by hand, or clear it with null.', { tokenId: z.string().min(1).max(100), value: z.number().nullable() }, async (a) =>
      (await put(`${c(a)}/initiative/combatants/${encodeURIComponent(a.tokenId)}`, { value: a.value })).state);
    table('set_initiative_order', 'Put the combatants in this order; those left out keep their places after the ones named.', {
      tokenIds: z.array(z.string().min(1).max(100)).min(1).max(200),
    }, async (a) => (await put(`${c(a)}/initiative/order`, { tokenIds: a.tokenIds })).state);

    table('set_vibe', 'Switch the time of day (vibe period) by name: its colour reaches every member and the chat gets a note. Music and a mood in force are left alone.', { period: z.string().min(1).max(100) }, async (a) =>
      put(`${c(a)}/vibe/current`, { period: a.period }));
    table('set_atmosphere', 'Set the weather over the map (effect, null clears it) and/or the ambient track (audioAssetId of an audio asset, null stops it).', {
      effect: z.string().max(50).nullable().optional().describe('A weather effect name; the server lists the allowed ones when refusing.'),
      audioAssetId: z.string().uuid().nullable().optional(), volume: z.number().min(0).max(1).optional(), loop: z.boolean().optional(),
    }, async (a) => {
      if (a.effect === undefined && a.audioAssetId === undefined) throw new GuardError('Give effect and/or audioAssetId.');
      const out: Record<string, unknown> = {};
      if (a.effect !== undefined) Object.assign(out, await put(`${c(a)}/atmosphere/effect`, { effect: a.effect }));
      if (a.audioAssetId !== undefined) Object.assign(out, await put(`${c(a)}/atmosphere/audio`, { assetId: a.audioAssetId, volume: a.volume, loop: a.loop }));
      return out;
    });
    table('queue_music', 'Add to the music queue, which plays before the playlist: an audio asset (audioAssetId) or a YouTube video id (videoId, with a title; only where the server has YouTube on). at "next" plays it after the current item, "end" (default) last; it never cuts what plays: with nothing playing it starts at once, else the queue follows the current track and the playlist goes on after the queue.', {
      audioAssetId: z.string().uuid().optional(), videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/).optional(), title: z.string().max(200).optional(),
      at: z.enum(['next', 'end']).optional(),
    }, async (a) => {
      if ((a.audioAssetId === undefined) === (a.videoId === undefined)) throw new GuardError('Give audioAssetId or videoId, one of them.');
      return (await post(`${c(a)}/atmosphere/queue`, { assetId: a.audioAssetId, videoId: a.videoId, title: a.title, at: a.at })).state;
    });
    table('update_campaign', 'Change the campaign\'s name, description, status (PREPARATION, COMPLETED or ARCHIVED, between sessions only), whether players may draw, whether a token placed from a creature takes the stat block\'s size (useCreatureSize; off means 1x1), the chat cooldown, or the time-of-day settings (vibeSettings REPLACES the periods: read them first; a period\'s audio is kept but never played).', {
      name: z.string().min(1).max(200).optional(), description: z.string().max(5000).nullable().optional(),
      status: z.enum(['PREPARATION', 'COMPLETED', 'ARCHIVED']).optional(), playersMayDraw: z.boolean().optional(), useCreatureSize: z.boolean().optional(),
      chatCooldownEnabled: z.boolean().optional(), chatCooldownSeconds: z.number().int().min(1).max(300).optional(),
      vibeSettings: z.object({ enabled: z.boolean().optional(), periods: z.array(z.object({ name: z.string(), hue: z.string(), filter: z.string(), audio: z.string().nullable().optional(), picture: z.enum(['day', 'night']).optional().describe('Which picture the period shows: a map\'s night picture (where it has one; else its picture under this period\'s tint) or its picture. Left out: night for a period named "night", day otherwise.'), lightsDecide: z.boolean().optional().describe('While this period is in force, Global light is off on every scene, so only lights and darkvision decide what players see (only on scenes with dynamic lighting). Left out: off, whatever the name.') })).min(1) }).passthrough().optional(),
    }, async ({ campaignId, name, description, status, playersMayDraw, useCreatureSize, chatCooldownEnabled, chatCooldownSeconds, vibeSettings }) => {
      // Only these fields: no game system, no spirit layer, nothing about members.
      const { campaign } = await put(`/api/campaigns/${campaignId}`, { name, description, status, playersMayDraw, useCreatureSize, chatCooldownEnabled, chatCooldownSeconds, vibeSettings });
      return campaign;
    });

    table('start_session', 'Start a new session (none may be open).', {}, async (a) => (await post(`${c(a)}/sessions`)).session);
    table('pause_session', 'Pause the open session.', {}, async (a) => put(`${c(a)}/sessions/${await openSession(a.campaignId)}/pause`));
    table('resume_session', 'Resume the paused session.', {}, async (a) => (await put(`${c(a)}/resume`)).session);
    table('end_session', 'End the open session, with an optional recap every member can read.', {
      notes: z.string().max(10_000).optional(), saveState: z.boolean().optional().describe('Default true: token positions are saved with it.'),
    }, async (a) => put(`${c(a)}/sessions/${await openSession(a.campaignId)}/end`, { notes: a.notes, saveState: a.saveState }));
    table('set_session_notes', 'Rewrite the recap of an ended session (empty clears it); every member can read it.', {
      sessionId: id('Session id (from list_sessions).'), notes: z.string().max(10_000),
    }, async (a) => (await put(`${c(a)}/sessions/${a.sessionId}/notes`, { notes: a.notes })).session);
  }

  // ---- Characters ----

  tool('list_characters', 'The campaign\'s members with their characters (id, name, hit points, picture); no sheets.', { campaignId: campaignIdArg }, async ({ campaignId }) => {
    await campaignAsGm(ctx, campaignId);
    return (await ctx.api.json<{ roster: unknown[] }>('GET', `/api/campaigns/${campaignId}/characters`)).roster;
  }, true);

  interface CharacterRow { id: string; userId: string; campaignId: string | null; name: string; updatedAt: string; data: unknown }
  const characterIn = async (campaignId: string, characterId: string) => {
    assertUuid(characterId, 'characterId');
    const { character } = await ctx.api.json<{ character: CharacterRow }>('GET', `/api/characters/${characterId}`);
    if (character.campaignId !== campaignId) throw new GuardError('That character is not in this campaign.');
    return character;
  };

  tool('get_character', 'One character of the campaign with its whole sheet (data) and updatedAt, which update_character needs. A 5E sheet keeps its spell slots by level in data.spellcasting.slots and a Warlock\'s pact slots apart in data.spellcasting.pactSlots ({ total, expended, level }): count both. What a feature does to numbers and rolls is its effects (data.featuresAndTraits[].effects: { name, source, modifiers[] }, with origin and blocksMode), an active effect\'s is data.activeEffects[].modifiers, and data.inventory[].effectsOff switches off an item\'s SRD effect (a Ring of Protection\'s +1).', {
    campaignId: campaignIdArg, characterId: id('Character id (from list_characters).'),
  }, async ({ campaignId, characterId }) => {
    await campaignAsGm(ctx, campaignId);
    return characterIn(campaignId, characterId);
  }, true);

  tool('update_character', `Change named top-level fields of a character's sheet (fields: { field: new value }), and/or its name, as the GM. Only the fields named change; the rest of the sheet is kept. An entry of a 5E sheet's classes may hold casting ({ casterKind: 'none' | 'full' | 'half' | 'half-up' | 'third' | 'pact', spellcastingAbility?, preparedSpells?: { ability, level: 'full' | 'half' } }), how a library class with its own numbers casts: send it back with the entry when you change classes. Pass the updatedAt that get_character gave: a character changed since is refused. Character sheets are NOT in create_backup, so the sheet as it was is first saved to a local file (named in the answer). Players see the change at once. A character of this account needs MISTWARDEN_MCP_COGM=1 or MISTWARDEN_MCP_ALLOW_ANY_EDIT=1; anyone else's (a player's) needs MISTWARDEN_MCP_ALLOW_ANY_EDIT=1.`, {
    campaignId: campaignIdArg, characterId: id('Character id.'),
    updatedAt: z.string().max(40).describe('updatedAt from get_character.'),
    name: z.string().min(1).max(200).optional(),
    fields: z.record(z.string().min(1).max(100), z.unknown()).optional().describe('Top-level sheet fields to set, each replaced whole.'),
  }, async ({ campaignId, characterId, updatedAt, name, fields }) => {
    await campaignAsGm(ctx, campaignId);
    if (name === undefined && (!fields || Object.keys(fields).length === 0)) throw new GuardError('Give name and/or fields.');
    const character = await characterIn(campaignId, characterId);
    const { user } = await once('me', () => ctx.api.json<{ user: { id: string } }>('GET', '/api/auth/me'));
    const own = character.userId === user.id;
    if (!ctx.settings.allowAnyEdit && !(own && ctx.settings.coGm)) {
      throw new GuardError(own
        ? 'Refused: changing characters needs MISTWARDEN_MCP_COGM=1 or MISTWARDEN_MCP_ALLOW_ANY_EDIT=1.'
        : "Refused: this is another member's character, and its sheet is not in create_backup. Change it in Mistwarden, or start the server with MISTWARDEN_MCP_ALLOW_ANY_EDIT=1.");
    }
    if (character.updatedAt !== updatedAt) throw new GuardError(`Refused: the character changed at ${character.updatedAt}, after the updatedAt given. Read it again with get_character.`);
    // Saved before the write: the export does not hold player sheets.
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const savedTo = path.join(ctx.settings.backupDir, 'characters', campaignId, `${characterId}-${stamp}.json`);
    await writePrivateJson(savedTo, character);
    const sheet = character.data && typeof character.data === 'object' && !Array.isArray(character.data) ? character.data as Record<string, unknown> : {};
    // An armorClass or speed named here is typed: a sheet whose number followed the sheet (acMode, speedMode computed) would otherwise ignore it.
    const typed = fields ? Object.fromEntries([['armorClass', 'acMode'], ['speed', 'speedMode']].filter(([n, m]) => n in fields && !(m in fields) && sheet[m] === 'computed').map(([, m]) => [m, 'manual'])) : {};
    // A preparedMax named here is typed too; a sheet without a mode follows its classes.
    const typedMax = fields && 'preparedMax' in fields && !('preparedMaxMode' in fields) && sheet.preparedMaxMode !== 'manual' ? { preparedMaxMode: 'manual' } : {};
    const data = fields ? { ...sheet, ...fields, ...typed, ...typedMax } : undefined;
    const { character: saved } = await ctx.api.json<{ character: unknown }>('PUT', `/api/characters/${characterId}`, { json: { name, data, updatedAt } });
    return { character: saved, changedFields: Object.keys(fields ?? {}), previousSheetSavedTo: savedTo };
  });

  // ---- Local files ----

  tool('list_files', 'List the text files (.md, .txt, .json, .csv) under MISTWARDEN_MCP_FILE_ROOT (or a folder in it), with sizes. Hidden files and folders are skipped; up to 500 entries.', {
    folder: z.string().max(500).optional().describe('A folder relative to the root; default the root.'),
  }, async ({ folder }) => walkFiles(ctx.settings.fileRoot, folder), true);

  tool('search_files', 'Find text files under MISTWARDEN_MCP_FILE_ROOT whose path or lines contain the query (any letter case): up to 50 files, 3 lines each.', {
    query: z.string().min(2).max(200), folder: z.string().max(500).optional(),
  }, async ({ query, folder }) => searchFiles(ctx.settings.fileRoot, query, folder), true);

  tool('read_file', 'Read a text file (.md, .txt, .json, .csv) under MISTWARDEN_MCP_FILE_ROOT, up to 100000 characters at a time; pass nextOffset for the rest.', {
    path: z.string().max(1000), offset: z.number().int().min(0).optional(), maxChars: z.number().int().min(1).max(100_000).optional(),
  }, async (a) => readTextFile(ctx.settings.fileRoot, a.path, a.offset, a.maxChars), true);

  // ---- Instance library (platform admins only) ----

  const sourceTag = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/).describe('1 to 32 lower-case letters, digits and dashes: the imports\' name, and the way to delete them again.');
  const INSTANCE = 'INSTANCE-WIDE (platform admins only): every campaign of the instance sees what is imported. create_backup does NOT cover it; the way back is the delete tool for the same sourceTag.';
  const edition = z.enum(['2014', '2024']).describe('The rules edition of the book: campaigns list a book of their own edition (and a 2024 campaign a 2014 book it allows).');
  const bookName = z.string().min(1).max(100).optional().describe('The book\'s display title, if it has none yet.');
  // Added for Mistwarden on 2026-12-18: an entry the tag already holds is kept as stored unless this is true.
  const replaceExisting = z.boolean().optional().describe('Overwrite entries already imported under this sourceTag (the same name). Default false: they are reported "kept" and left as stored, since an administrator may have corrected them by hand.');
  const importReport = (body: { rows?: unknown[] } & Record<string, unknown>) => ({ ...body, rows: body.rows?.slice(0, 100), rowsShown: Math.min(body.rows?.length ?? 0, 100) });
  const importBody = async (file: string) => {
    const read = await readTextFile(ctx.settings.fileRoot, file, 0, 900_000);
    if (read.truncated) throw new GuardError(`Refused: ${file} holds more than 900000 characters, the most one import takes. Split it.`);
    return read.text;
  };

  tool('import_creatures_markdown', `Import stat blocks from a Markdown file under MISTWARDEN_MCP_FILE_ROOT into the instance's creatures, under a sourceTag. DRY RUN by default (dryRun: true): answers what would be imported, updated, kept and skipped, and for each creature how many list items its lair actions (lairActionItems) and regional effects (regionalEffectItems) hold and how long its description is (descriptionLength); call again with dryRun: false to write. ${INSTANCE}`, {
    path: z.string().max(1000), sourceTag, edition, name: bookName, onlyUnderHeading: z.string().max(200).optional().describe('Only the blocks under this heading.'),
    dryRun: z.boolean().optional().describe('Default true.'), replaceExisting,
  }, async (a) => importReport(await ctx.api.json('POST', '/api/creatures/import-markdown', {
    json: { markdown: await importBody(a.path), sourceTag: a.sourceTag, edition: a.edition, name: a.name, onlyUnderHeading: a.onlyUnderHeading, dryRun: a.dryRun ?? true, replaceExisting: a.replaceExisting },
  })));

  tool('import_spells_markdown', `Import spells from a Markdown file under MISTWARDEN_MCP_FILE_ROOT into the instance's spells, under a sourceTag. DRY RUN by default (dryRun: true); call again with dryRun: false to write. ${INSTANCE}`, {
    path: z.string().max(1000), sourceTag, edition, name: bookName, dryRun: z.boolean().optional().describe('Default true.'), replaceExisting,
  }, async (a) => importReport(await ctx.api.json('POST', '/api/spells/import-markdown', {
    json: { markdown: await importBody(a.path), sourceTag: a.sourceTag, edition: a.edition, name: a.name, dryRun: a.dryRun ?? true, replaceExisting: a.replaceExisting },
  })));

  tool('import_items_markdown', `Import items from a Markdown file under MISTWARDEN_MCP_FILE_ROOT into the instance's items, under a sourceTag: equipment tables (a name and a Cost column) and magic item entries (a heading, then a type line such as "Wondrous item, rare (requires attunement)"). DRY RUN by default (dryRun: true): answers what would be imported, updated, left unchanged, kept, skipped and refused; call again with dryRun: false to write. ${INSTANCE}`, {
    path: z.string().max(1000), sourceTag, edition, name: bookName, dryRun: z.boolean().optional().describe('Default true.'), replaceExisting,
    stopAtHeadings: z.array(z.string().min(1).max(200)).max(50).optional()
      .describe('Headings (text, any case) where an item\'s text ends, e.g. the title of a section of rules that follows the last item of a list. Use it when the dry run warns that an item runs over headings.'),
  }, async (a) => importReport(await ctx.api.json('POST', '/api/items/import-markdown', {
    json: { markdown: await importBody(a.path), sourceTag: a.sourceTag, edition: a.edition, name: a.name, dryRun: a.dryRun ?? true, stopAtHeadings: a.stopAtHeadings, replaceExisting: a.replaceExisting },
  })));

  for (const [name, route, what, marker] of [
    ['import_species_markdown', '/api/character-options/species/import-markdown', 'species', 'a heading with a "<Name> Traits" heading below it, the traits as "**Name.** text" paragraphs or list items; a heading under the traits with traits of its own is a subspecies'],
    ['import_backgrounds_markdown', '/api/character-options/backgrounds/import-markdown', 'backgrounds', 'a heading whose text holds a bold "**Skill Proficiencies:**" field, with Tool Proficiencies, Languages, Equipment and a "Feature: Name" field or heading'],
    ['import_feats_markdown', '/api/character-options/feats/import-markdown', 'feats', 'each heading at the level most headings have (pass onlyUnderHeading for a chapter\'s feat section), an optional "*Prerequisite: …*" line first; a heading holding only "- **Name:** text" items is one feat per item'],
  ] as const) {
    tool(name, `Import ${what} from a Markdown file under MISTWARDEN_MCP_FILE_ROOT into the instance's character options, under a sourceTag: ${marker}. DRY RUN by default (dryRun: true): answers what would be imported, updated, left unchanged, kept, skipped and refused; call again with dryRun: false to write. ${INSTANCE}`, {
      path: z.string().max(1000), sourceTag, edition, name: bookName,
      onlyUnderHeading: z.string().max(200).optional().describe('Only the entries under this heading.'),
      dryRun: z.boolean().optional().describe('Default true.'), replaceExisting,
    }, async (a) => importReport(await ctx.api.json('POST', route, {
      json: { markdown: await importBody(a.path), sourceTag: a.sourceTag, edition: a.edition, name: a.name, onlyUnderHeading: a.onlyUnderHeading, dryRun: a.dryRun ?? true, replaceExisting: a.replaceExisting },
    })));
  }

  for (const [name, route, what, more] of [
    ['delete_imported_creatures', '/api/creatures/imported/', 'creatures', ''],
    ['delete_imported_spells', '/api/spells/imported/', 'spells', ''],
    ['delete_imported_items', '/api/items/imported/', 'items', ' Campaigns\' overrides of them stay, as items of their own.'],
    ['delete_imported_species', '/api/character-options/species/imported/', 'species', ''],
    ['delete_imported_backgrounds', '/api/character-options/backgrounds/imported/', 'backgrounds', ''],
    ['delete_imported_feats', '/api/character-options/feats/imported/', 'feats', ''],
  ] as const) {
    tool(name, `Delete every ${what} imported under a sourceTag. Cannot be undone; needs confirm: true.${more} ${INSTANCE}`, {
      sourceTag, confirm: z.literal(true).describe('Must be true.'),
    }, async (a) => ctx.api.json('DELETE', `${route}${a.sourceTag}`));
  }

  tool('delete_library_source', `Delete an imported book (a library source such as custom:abc) with every row it brought: its creatures, spells, items, classes, subclasses, species, backgrounds and feats, and the campaigns' choices for it. Not the SRD. Cannot be undone; needs confirm: true. ${INSTANCE}`, {
    tag: z.string().regex(/^custom:[a-z0-9][a-z0-9-]{0,31}$/).describe('The source as stored, custom:<sourceTag>.'),
    confirm: z.literal(true).describe('Must be true.'),
  }, async (a) => ctx.api.json('DELETE', `/api/admin/library/${encodeURIComponent(a.tag)}`));

  tool('list_feature_mappings', `List the instance's own feature and item mappings: what a library feature does (uses, pool, grant, reroll, rider, die, effects), keyed by kind, owner and name, and read before the SRD's own when a sheet's features are re-synced. ${INSTANCE}`, {}, async () => ctx.api.json('GET', '/api/admin/feature-mappings'), true);

  tool('set_feature_mapping', `Write what a library feature or item does on this instance, or delete it with mapping: null. Keyed by kind, owner (the class, subclass, species, background or feat it comes from, lower case, or "*" for any) and name (lower case, without a parenthesis), so it outlasts deleting and re-importing its book. mapping is the SRD table's shape: { uses?: { max: Formula, recharge }, pool?, grant?, reroll?, rider?, die?: { do: 'add' | 'reduce' | 'set20' | 'reroll' (the d20 test rolled again, the new roll counts; no die), on: ('attack' | 'check' | 'save' | 'damage')[], die?: 4 | 6 | 8 | 10 | 12 or a level formula, whose: 'own' | 'other', from?: name of another feature whose uses pay, amount?: pool points } (a die added to or taken off a roll, or a d20 that counts as 20; charged from the feature's pool, else its uses), cost?: { from: feature name or up to 4 names, amount?: number or level formula } (what using the feature costs, spent from another feature's pool, else its uses: sorcery points, luck points; a dice action without its own from pays this way), effects?: Effect[], learn?: { pick?: { count, level, list? }, cantrips?: string[] }, listSpells?: (string | { level, spells })[] (a group joins from that class level on; spells that join the spell list of the feature's class; of a species, background or feat, that of every class the character casts with), grants?: { what: 'skill' | 'save' | 'tool' | 'weapon' | 'armor' | 'language', give?: string[] (outright, by name), pick?: { count, from?: string[], fromClassList?: true } (the player's choice), level?: 'expertise' (a skill held, doubled) }[], level? }. Grants under the name "multiclass proficiencies" of a class come before the class row's own progression.multiclass.proficiencies. An effect's modifier of kind rest holds a rest hook: { do: 'heal', die: { count, sides } } (extra healing once for each creature that spends Hit Dice in a short rest), { do: 'regain', pool, amount } (points back in a short rest), { do: 'slots', budget: Formula or 'all', maxLevel, only?: 'pact' } (an action giving spent slots back, once until a long rest), { do: 'hitDie', minCon } (a Hit Die heals at least that many times the Constitution modifier). A modifier of kind bonusAttack opens a bonus action attack, shove or grapple by something done this turn: hook: { on: 'meleeCritOrZero' | 'attackAction' | 'hit' | 'dash' | 'cast' | 'cantrip' (a spell, a cantrip cast with the action, list?: of a class's list) | 'spend' (points of from: a feature's name, spent as part of the action), with?: up to 4 weapons { kind?: 'unarmed' | 'improvised', names?, properties?, hands?: 1, melee?: true } (any of them opens it), unlock: { do: 'attack', with?: weapons, dice?: { count, sides }, straight?: { damage } } | { do: 'shove', straight?: { push: 10 } } | { do: 'grapple' } } (straight: after 10 feet in a straight line, with on 'dash' only). A modifier of kind bonusAction { does: ('dash' | 'disengage' | 'hide')[] } lets its holder take those as a bonus action. A modifier weaponAs says what the holder's weapons count as: { names?: weapons, magic?: true (magic ones), onWeapon?: 'pactWeapon' | 'sacredWeapon' | 'chosenWeapon' (the one marked in the inventory), not?: weapon properties, ability?: one that may be used for its attack and damage rolls, monk: true and finesse: true (each optional) }. A modifier spell { spell or pick, noSlot: true, level?, minLevel?, concentration?, uses? or cost?: { from, amount? } (each cast takes from that feature: Ki, sorcery points), pactSlot?: true (each cast takes a pact slot too, at its level), slotsToo?, ability?, class? } is a spell the feature lets its holder cast. A modifier magicStrikes { onWeapon? or names?: attacks or weapons or of?: 'monkWeapon' (those a weaponAs makes Monk weapons) | 'beastForm' (attacks in a beast's form) } makes attacks count as magical, none of them: the unarmed strike. Stat targets a bonus or set may name include speed.fly/swim/climb/burrow (a set gives the base: value in feet, or asWalk: true for the walking speed), carry (sizes larger for carrying capacity, each doubling it), attunementMax, passive.perception/investigation/insight. A tempHp modifier with on: 'rest' | 'longRest' | 'rageStart' | 'turnStart' | 'reckless' (as Reckless Attack is put on; gone when the rage ends) is a feature's own temporary hit points on that trigger (the higher counts, never added); without on, stays: true lets them outlast the effect. A spellMod damage may say cantrip: true, dice: { count, sides } beside or in place of amount, and once: true (the first roll of a cast alone), as: a damage type (a part of its own beside the spell's damage); a spellMod heal takes amount (a Formula) beside flat, a maximize atZeroHp: true (only on a creature shown as down); a maximize on: 'damage' names types (a spell's dice of them count at their highest, for a feature that is switched on). A resist may say fromSpells: true (only a spell's damage). A bonus to damage.*, a critDice and a reroll on damage take damageType. An aura modifier's grants may hold attackedAdvantage: true (attacks of the holder's side against it) or { melee?: true, notOwn?: true } (melee attacks alone, not the holder's own), attackOthersDisadvantage: true (its attacks on others than the holder, with reach 'enemies'), onlyIf: a condition, or { condition: 'charmed' | 'frightened', ofHolder: true } for who has it from the holder (the whole aura acts only on who has it; what acts on all is an effect of its own name), spares: { immuneTo?: a condition (not on a creature immune to it just then), unaware?: true (not on one that can neither see nor hear) }, saveDisadvantage: 'all', abilities, or { abilities?, ofHolder?: true (only against the holder's own spells and features), spells?: true (only against spells), damage?: damage types (only against damage of these) }, initiative: Formula, speed: 0 or { turnStart: Formula }, save: { ability, dc: Formula or 'spellDC', class?, gives: condition, immuneRounds?, on?: 'enter' (as a creature moves into the aura, once a turn, in place of as its turn starts) or 'both' }, cover: 'half' (never added to other cover), and turns: up to 2 of { at: 'turnStart' | 'turnEnd', tempHp } or { at, damage: { count, sides }, type }. A zeroHpStay modifier leaves its holder at 1 hit point instead of 0, for a use of the feature or for cost: { from, amount? }; a zeroHpSave asks a save for it: { ability, dc, dcStep? (more for each save since the last rest), dcDamage?: true (the damage taken on the DC), notFrom?: damage types, notCritical?: true, spends?: true (a success takes a use) }; both take outright: true to act where the blow would kill outright. A reflect modifier deals damage back by itself, without a reaction: { on: 'hit' (an attack hits its holder) or 'damage' (any damage of an attack, a save, an area, an aura or a running effect), types? (only damage of these types counts), melee?: true, feet? (only from this near), able?: true (not while incapacitated), amount: a formula, 'same' or 'half' (of the damage taken), min?, type }; it may wait for a state. A modifier of kind reaction offers its holder a card: reaction: { on, do, feet?, sees?, attack?, weapon?, shield?, wields?, costs? (whose use pays), saves?: true (damage a save lets through too), marked?: true (only from the creature a state names) }, when?: ['state:<key>']. on 'hit' (its own) or 'allyHit' (another creature's, before the damage lands; self?: true for its own too): do 'ac' { amount or dice, orHalve?: true }, 'halve' { types? }, 'reduce' { dice?, amount?, die?, perSlotLevel?, types?, back?: { type, with: feature } }; 'miss' { die?: { sides, min } } for its own alone, 'instead' { whole?: true or half?: true } (takes the damage in its place) for another's alone. on 'damaged' or 'allyDamaged' (damage taken): 'save' { ability, dice or amount (a formula or 'same'), type, half?, dc?: ability }; on 'damaged' also 'damage' { amount, type } (no save). After the roll: on 'attackOver' (a foe attacked the holder, hit or miss; minSize?: a size) or 'foeHit' (somebody else hit a foe near it) do 'attack' (its own attack on that foe); on 'savePassed' (it or a creature within feet made a save against being charmed or frightened) do 'save' { ability, dc?: ability, gives: ['charmed', 'frightened'] } (one creature it picks saves or has that for a minute). on 'castSpell' do 'save' { ability, dc?: ability, alone?: true (only a spell at the holder alone) }: the caster saves or the spell fails. A feature may hold several: the card lists each. A heal, and a saveAttack on one creature, may say oncePerTarget: 'short' | 'long' (once per creature until it finishes that rest). An effect's trigger with on: 'natural1' falls on the holder of a weapon whose attack's d20 shows 1: action { damage: { count, sides }, type }, { modifiers } or { prompt }, with save?. A level formula's class may be '*' (the total level). A choice with imbue: { active: Formula } puts its options into items of the inventory, so many at once; an option's own mapping says what the item gains: imbue: { into?: item kinds, bonus?: 1-3, attunement?: true, effects? }. A rider's dice.sides may be a level formula with steps (the die steps up at those levels). A trigger on: 'hit' whose damage is dice may say die: a level formula with steps, the sides in place of the damage's own from the first step on. The when tag inSunlight waits on the roll popup's In direct sunlight switch. A sense modifier (darkvision, blindsight, truesight) reaches the character's tokens when the sheet is saved by the GM. learn is what a level-up lets the character learn from the feature: spells to pick (count, up to spell level, from a class's list) and cantrips given outright. grants are the proficiencies and expertise the level-up and the character builder write into the sheet once when the feature is gained (never later, never taken away); a class row named 'multiclass proficiencies' is what a first level in that class gives after another class. A sheet picks it up on its next feature re-sync (POST /api/characters/:id/feature-sync). Book data stays on the instance: never put it in the repository. ${INSTANCE} learn is what a level-up lets the character learn from the feature: spells to pick (count, up to spell level, from a class's list) and cantrips given outright. grants are the proficiencies and expertise the level-up and the character builder write into the sheet once when the feature is gained (never later, never taken away); a class row named 'multiclass proficiencies' is what a first level in that class gives after another class. A sheet picks it up on its next feature re-sync (POST /api/characters/:id/feature-sync). kind 'item' (owner "*") is an item by the name on its inventory row, its effects alone: stored on the row when the item is given or added, and by the re-sync where the row has none. kind 'spell' (no owner, key spell:<name>) is what a spell puts on its targets when the DM applies it from the map, read before the SRD's own table: mapping is { effects: [1 to 6 Effects with source { kind: 'spell', name }, each with a name of its own; of several the DM picks the one it is cast with] }; an effect may carry upcast: { base (the spell's level), every?, dice?, amount?, rounds?: [{ from, rounds }] } and onEnd (an effect put on the target as it ends). Book data stays on the instance: never put it in the repository. ${INSTANCE}`, {
    kind: z.enum(['class', 'subclass', 'species', 'background', 'feat', 'item', 'spell']),
    owner: z.string().min(1).max(100).optional().describe('Required except for kind spell, which has none.'),
    name: z.string().min(1).max(100),
    source: z.string().max(100).optional().describe('The library source it was written for, such as custom:abc; informational.'),
    mapping: z.record(z.string(), z.unknown()).nullable().describe('The mapping, checked by the server; null deletes it.'),
  }, async (a) => ctx.api.json('PUT', '/api/admin/feature-mappings', { json: a }));

  tool('match_token_pictures', `Give imported creatures without a picture the server's token picture of their name (all imports, or one sourceTag). ${INSTANCE}`, {
    sourceTag: sourceTag.optional(),
  }, async ({ sourceTag: tag }) => ctx.api.json('POST', '/api/creatures/match-token-pictures', { json: { sourceTag: tag } }));

  // ---- Player-visible (behind MISTWARDEN_MCP_PLAYER_VISIBLE=1) ----

  if (ctx.settings.playerVisible) {
    tool('set_current_map', 'PLAYER-VISIBLE: switch the whole table to this map now. A scene template cannot be the current map (the server refuses it).', { campaignId: campaignIdArg, mapId: mapIdArg }, async ({ campaignId, mapId }) => {
      await campaignAsGm(ctx, campaignId);
      assertUuid(mapId, 'mapId');
      await ctx.api.json('PUT', `/api/campaigns/${campaignId}/maps/${mapId}/set-current`);
      return { currentMapId: mapId };
    });

    tool('show_gallery_picture', 'PLAYER-VISIBLE: show a gallery picture to all players or to chosen players (user ids from get_campaign); an empty playerIds with toAll false hides it again. Only pictures this server added unless MISTWARDEN_MCP_ALLOW_ANY_EDIT=1.', {
      campaignId: campaignIdArg, pictureId: id('Gallery picture id.'), toAll: z.boolean().optional(), playerIds: z.array(z.string().uuid()).max(100).optional(),
    }, async ({ campaignId, pictureId, toAll, playerIds }) => {
      const { manifest } = await campaignAsGm(ctx, campaignId);
      assertEditable(manifest, 'gallery', pictureId, ctx.settings.allowAnyEdit);
      const { picture } = await ctx.api.json<{ picture: unknown }>('PATCH', `/api/campaigns/${campaignId}/gallery/${pictureId}`, {
        json: { shownToAll: toAll ?? false, shownTo: playerIds ?? [] },
      });
      return picture;
    });

    tool('share_document', 'PLAYER-VISIBLE: create a Markdown document and share it with every member of the campaign (a handout). Give markdown text or a .md/.txt path under MISTWARDEN_MCP_FILE_ROOT.', {
      campaignId: campaignIdArg, name: z.string().min(1).max(200), markdown: z.string().optional(), path: z.string().optional(), description: z.string().max(1000).optional(),
    }, async (a) => {
      const { manifest } = await campaignAsGm(ctx, a.campaignId);
      let content = a.markdown;
      if (content === undefined && a.path) {
        const { file, bytes } = await readLocal(ctx, a.path);
        if (!['.md', '.txt'].includes(path.extname(file).toLowerCase())) throw new GuardError('Refused: share_document reads only .md and .txt files.');
        content = bytes.toString('utf8');
      }
      if (content === undefined) throw new GuardError('Give markdown or path.');
      // USER scope, then a link: a CAMPAIGN-scope document is listed to members as soon as it exists.
      const { asset } = await ctx.api.json<{ asset: { id: string } }>('POST', '/api/assets/documents', {
        json: { name: a.name, description: a.description, format: 'md', content, scope: 'USER' },
      });
      await manifest.add('document', [asset.id]);
      await ctx.api.json('POST', `/api/campaigns/${a.campaignId}/documents`, { json: { assetId: asset.id } });
      return { documentId: asset.id, shared: true };
    });
  }

  return names;
}

