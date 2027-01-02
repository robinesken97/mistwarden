// Added for Mistwarden on 2026-12-26.
/**
 * Traps found, disarmed and sensed (SRD 5.1, "Traps"; the rules are utils/rules/traps.ts). A trap is a trigger
 * (services/areaTriggers.ts) with a DC to detect it, a DC to disable it, and, where it is magical, one to dispel it.
 *
 * - Who would notice (`trap.notice`): each character on the map, its passive Perception with the light on the trap's square
 *   as it sees it, whether it notices, how far it is and whether a wall lies between. Distance and walls decide nothing:
 *   they are told, and the DM decides.
 * - The same unasked (`trap.noticed`, to the DM alone): a character that ends a move within TRAP_REPORT_FT of an armed trap
 *   the players do not have, once for each trap and character, where it notices or nobody can say; once more, never a third time,
 *   as it first comes into sight, or in sight already where nobody could say and now it notices (tellsMore). Only what reached a DM counts as told. It runs beside the move and never delays it. Kept in memory: after a restart it may be told once more.
 * - Secret doors (types/walls.ts `secret`, the DC in `findDc`) are found by the same rule: who would notice one
 *   (`door.notice`), and unasked (`door.noticed`) near one that is shut. The door itself is no wall in between.
 * - Found or hidden, armed or disabled (`trap.state`): a trap is found while it is not `hiddenFromPlayers`.
 * - Disarmed or dispelled (`trap.disarm`): the total against the DC, a tie enough. A failure leaves it armed, or sets it off
 *   at the creature where the DM says so, under the one map lock the decision is made in (areaTriggers.ts setOff).
 * - Find Traps (`trap.sense`): the armed traps within 120 feet with no wall between, and a line to read out with their
 *   general nature alone.
 *
 * All of it is the DM's: a member who asks is refused before anything is read, so the refusal tells of no trap. A trap the
 * players do not have never sends them anything, whatever changes on it.
 */

import type { Server } from 'socket.io';
import type { MapArea, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { inBackground } from '../utils/backgroundWork';
import { areaBounds, areaPath, hitCells } from '../utils/areaGeometry';
import { withMapsLocked } from '../utils/mapTokens';
import { readTokens } from '../utils/prisma-json';
import { shortOf, sightLineBlocked } from '../utils/raycasting';
import { tokenDistanceFt, type ContextMap, type ContextToken } from '../utils/rules/targetContext';
import { meetsDc, noticesTrap, sensedLine, trapChecks, trapNature, type TrapLight } from '../utils/rules/traps';
import { cellAt, cellCentre, tokenCentre } from '../utils/tokenCentre';
import type { WallSegment } from '../types/walls';
import { DOOR_NOT_SECRET, TRAP_NOT_FOUND, type DoorNotice, type TrapDisarm, type TrapNotice, type TrapSense, type TrapState } from '../validators/traps';
import type { AuthenticatedFields } from '../websocket/auth';
import type { Token } from '../websocket/shared';
import { campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { answeredOnce, type Repeated } from './answeredOnce';
import { frameOf, isBurningSide, withAreaWalls } from './areaZones';
import { onTheGlyphsPlane, setOff } from './areaTriggers';
import { isDoor, storedWalls } from './doorLocks';
import { areaSentTo, resendAreas, tellAreaShown } from './mapAreas';
import { passivesAgainstPlaces } from './stealth';
import { onTokenMoved, type TokenMovedEvent } from './tokenMoved';
import type { EconomyActor, Outcome } from './turnEconomy';

/** How near a character passes for a trap to be reported unasked, in feet: a value of ours, the SRD names none. */
export const TRAP_REPORT_FT = 30;
/** The range of Find Traps (SRD 5.1). */
export const FIND_TRAPS_FT = 120;

export const TRAP_DM_ONLY = 'Only the DM can do that with a trap';
export const DOOR_DM_ONLY = 'Only the DM can ask who notices a door';
const NOT_ON_MAP = 'That creature is not on this map';

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** One character against one trap. */
export interface TrapCharacter {
  tokenId: string;
  name: string;
  /** Null where nothing gives it. */
  passive: number | null;
  light: TrapLight;
  /** The conditions of the scene counted in `passive`, by their labels; left out for none. */
  reasons?: string[];
  /** True, false, or null where it cannot be told. */
  notices: boolean | null;
  distanceFt: number;
  /** No wall between it and the trap. */
  inSight: boolean;
}

/** `trap.noticed`: to the DM alone. */
export interface TrapNoticedEvent {
  areaId: string;
  mapId: string;
  characters: TrapCharacter[];
}

/** `door.noticed`: to the DM alone. */
export interface DoorNoticedEvent {
  mapId: string;
  wallId: string;
  characters: TrapCharacter[];
}

const MAP_SELECT = {
  id: true, tokens: true, width: true, height: true, gridSize: true, gridType: true, gridOffsetX: true, gridOffsetY: true, feetPerSquare: true, diagonalRule: true, wallSegments: true,
  campaign: { select: { gameSystem: true, rules: true } },
} as const satisfies Prisma.MapSelect;
type TrapMap = Prisma.MapGetPayload<{ select: typeof MAP_SELECT }>;

/** Whether the players have this area on their map. */
const playersHave = (area: Pick<MapArea, 'audience' | 'hiddenFromPlayers'>): boolean => areaSentTo('PLAYER', area);

/** A character: a player's token, or a creature a player controls, on the plane a trap is on. */
const isCharacter = (t: Token): boolean => t.type !== 'object' && onTheGlyphsPlane(t) && (t.type === 'player' || !!t.controlledBy);

/** The trap by its id, on a map of this campaign; null for anything else. */
export async function trapOf(db: Pick<Prisma.TransactionClient, 'mapArea'>, campaignId: string, areaId: string): Promise<MapArea | null> {
  const area = await db.mapArea.findFirst({ where: { id: areaId, kind: 'trigger', map: { campaignId } } });
  return area && !isBurningSide(area) ? area : null;
}

/** The feet from a token to the nearest square of a trap, as between two creatures (targetContext.ts tokenDistanceFt). */
function distanceTo(area: MapArea, token: Token, map: Omit<TrapMap, 'wallSegments'>): number {
  const frame = frameOf(map, map.campaign.gameSystem, map.campaign.rules);
  const box = areaBounds(areaPath(area, frame).outline);
  // Just inside the box, so an edge on a grid line counts for the square within. y counts from the bottom, so the low corner is the bottom left.
  const low = cellAt({ x: box.minX + 0.5, y: box.maxY - 0.5 }, frame);
  const high = cellAt({ x: box.maxX - 0.5, y: box.minY + 0.5 }, frame);
  const square = { id: area.id, position: low, size: { width: Math.max(1, high.x - low.x + 1), height: Math.max(1, high.y - low.y + 1) }, conditions: [] };
  return tokenDistanceFt(token as unknown as ContextToken, square, { ...map, tokens: [], feetPerSquare: map.feetPerSquare || 5 } as unknown as ContextMap);
}

/** A trap or a secret door, as a character finds it. */
interface ToFind {
  id: string;
  /** A secret door, not a trap. */
  door?: boolean;
  /** The passive Perception that notices it; null where the DM set none. */
  dc: number | null;
  /** The point whose light and square are asked. */
  at: { x: number; y: number };
  distanceFt(token: Token): number;
  /** Whether a wall lies between it and a token, on the map with its wall areas (withAreaWalls). */
  walled(token: Token, map: TrapMap): boolean;
}

/** The most squares of one trap a look at it tries, the nearest first. */
// shortcut: a trap of more squares than this, all of the nearest behind a wall, counts as behind it; raise it if one ever is.
const SQUARES_TRIED = 64;

/** Whether a wall, a closed door or a wall area hides every square of a trap, and the point it is anchored on, from a token. `map` with its wall areas (withAreaWalls). */
function wallBetween(area: MapArea, token: Token, map: TrapMap): boolean {
  const walls = (Array.isArray(map.wallSegments) ? map.wallSegments : []) as unknown as WallSegment[];
  if (walls.length === 0) return false;
  const frame = frameOf(map, map.campaign.gameSystem, map.campaign.rules);
  const eye = tokenCentre(token, map);
  const away = (p: { x: number; y: number }) => Math.hypot(p.x - eye.x, p.y - eye.y);
  const squares = hitCells(areaPath(area, frame).outline, frame, area.shape, 'touch').map((c) => cellCentre(c, frame))
    .sort((a, b) => away(a) - away(b)).slice(0, SQUARES_TRIED);
  return [{ x: area.anchorX, y: area.anchorY }, ...squares].every((p) => sightLineBlocked(eye, shortOf(eye, p), walls));
}

const trapToFind = (area: MapArea, map: Omit<TrapMap, 'wallSegments'>): ToFind => ({
  id: area.id, dc: area.detectDc, at: { x: area.anchorX, y: area.anchorY },
  distanceFt: (t) => distanceTo(area, t, map), walled: (t, walls) => wallBetween(area, t, walls),
});

/** How far along a door a look at it tries, from one end to the other. */
const ALONG = [0.1, 0.3, 0.5, 0.7, 0.9];

/** A secret door: as far as the square beside its nearest point, on the token's side; seen where any part of it is, the door itself no wall in between. */
function doorToFind(door: WallSegment, map: Omit<TrapMap, 'wallSegments'>): ToFind {
  const [dx, dy] = [door.x2 - door.x1, door.y2 - door.y1];
  const along = (f: number) => ({ x: door.x1 + dx * f, y: door.y1 + dy * f });
  const nearest = (p: { x: number; y: number }) => along(Math.min(1, Math.max(0, ((p.x - door.x1) * dx + (p.y - door.y1) * dy) / (dx * dx + dy * dy || 1))));
  return {
    id: door.id, door: true, dc: door.findDc ?? null, at: along(0.5),
    distanceFt(token) {
      const eye = tokenCentre(token, map);
      const square = { id: door.id, position: cellAt(shortOf(eye, nearest(eye)), frameOf(map, map.campaign.gameSystem, map.campaign.rules)), size: { width: 1, height: 1 }, conditions: [] };
      return tokenDistanceFt(token as unknown as ContextToken, square, { ...map, tokens: [], feetPerSquare: map.feetPerSquare || 5 } as unknown as ContextMap);
    },
    walled(token, walled) {
      const walls = storedWalls(walled.wallSegments).filter((w) => w.id !== door.id);
      const eye = tokenCentre(token, map);
      return [nearest(eye), ...ALONG.map(along)].every((p) => sightLineBlocked(eye, shortOf(eye, p), walls));
    },
  };
}

/** These characters against these traps and doors, by id. Everything is read once, however many there are. */
async function against(campaignId: string, things: readonly ToFind[], characters: readonly Token[], map: TrapMap): Promise<Map<string, TrapCharacter[]>> {
  const passiveOf = await passivesAgainstPlaces(campaignId, map.id, characters, things.map(({ id, at, door }) => ({ id, ...at, ...(door && { door }) })));
  const walled = await withAreaWalls(map);
  return new Map(things.map((thing) => [thing.id, characters.map((t) => {
    const { score, light, unaware, reasons } = passiveOf(t.id, thing.id);
    return {
      tokenId: t.id, name: t.name, passive: score, light, ...(reasons && { reasons }), notices: noticesTrap({ passive: score, light, unaware }, thing.dc),
      distanceFt: thing.distanceFt(t), inSight: !thing.walled(t, walled),
    };
  })]));
}

/** `trap.notice`: who would notice this trap. */
export async function noticeTrap(actor: EconomyActor, data: TrapNotice): Promise<Outcome<{ areaId: string; mapId: string; detectDc: number | null; characters: TrapCharacter[]; checks: string[] }>> {
  if (actor.role !== 'GM') return refuse(TRAP_DM_ONLY);
  const area = await trapOf(prisma, actor.campaignId, data.areaId);
  const map = area && await prisma.map.findUnique({ where: { id: area.mapId }, select: MAP_SELECT });
  if (!area || !map) return refuse(TRAP_NOT_FOUND);
  return {
    ok: true, areaId: area.id, mapId: area.mapId, detectDc: area.detectDc,
    characters: (await against(actor.campaignId, [trapToFind(area, map)], readTokens(map.tokens).filter(isCharacter), map)).get(area.id)!, checks: trapChecks(area.magical),
  };
}

/** `door.notice`: who would notice this secret door. Any other wall, a door that is not secret among them, is refused. */
export async function noticeDoor(actor: EconomyActor, data: DoorNotice): Promise<Outcome<{ mapId: string; wallId: string; findDc: number | null; characters: TrapCharacter[] }>> {
  if (actor.role !== 'GM') return refuse(DOOR_DM_ONLY);
  const map = await prisma.map.findFirst({ where: { id: data.mapId, campaignId: actor.campaignId }, select: MAP_SELECT });
  const door = map && storedWalls(map.wallSegments).find((w) => w.id === data.wallId && isDoor(w) && w.secret);
  if (!map || !door) return refuse(DOOR_NOT_SECRET);
  return {
    ok: true, mapId: map.id, wallId: door.id, findDc: door.findDc ?? null,
    characters: (await against(actor.campaignId, [doorToFind(door, map)], readTokens(map.tokens).filter(isCharacter), map)).get(door.id)!,
  };
}

// ── The report as a character passes ──

/** Trap id, or a secret door's (doorKey) → the characters it was reported for (a sheet's id, else the token's), and what was said last. */
const reported = new Map<string, Map<string, Told>>();

/** What the DM was told of one character: whether it notices, whether the thing was in sight, and whether that was the second time. */
interface Told { says: 'notices' | 'unknown'; inSight: boolean; again: boolean }

/** Whether what holds now is worth telling after what was told: anything the first time, and once more as this file's head says. */
function tellsMore(told: Told | undefined, now: Pick<Told, 'says' | 'inSight'>): boolean {
  if (!told) return true;
  if (told.again) return false;
  if (told.inSight) return told.says === 'unknown' && now.says === 'notices';
  // One noticed through a wall, then in sight but in the dark, waits for light.
  return now.inSight && !(told.says === 'notices' && now.says === 'unknown');
}

/** A door in `reported`: a copied map keeps its walls' ids. */
const doorKey = (mapId: string, wallId: string) => `${mapId}:${wallId}`;

/** Whether a wall is a shut secret door with a DC to find it. */
const isToFind = (w: WallSegment): boolean => isDoor(w) && w.type !== 'door-open' && !!w.secret && w.findDc !== undefined;

/** A map's shut secret doors with a DC to find them: they alone leave the database, not the thousands of walls of a large map. */
async function doorsToFind(mapId: string): Promise<WallSegment[]> {
  const found = await prisma.$queryRaw<Array<{ doors: unknown }>>`
    SELECT jsonb_path_query_array("wallSegments", '$[*] ? (@.secret == true && exists(@.findDc) && @.type != "door-open")') AS doors
    FROM "Map" WHERE "id" = ${mapId} AND jsonb_typeof("wallSegments") = 'array'`;
  return storedWalls(found[0]?.doors).filter(isToFind);
}

/** Forget what was reported of a trap, or of every one (tests). */
export function forgetReported(areaId?: string): void {
  if (areaId === undefined) reported.clear();
  else reported.delete(areaId);
}

/** After a move: the traps and shut secret doors near where it ended that this character notices, or may, are told to the DM. */
export async function trapsAfterMove(io: Server, event: Pick<TokenMovedEvent, 'campaignId' | 'mapId' | 'tokenId'>): Promise<void> {
  const where = { mapId: event.mapId, kind: 'trigger', disabled: false, detectDc: { not: null }, OR: [{ hiddenFromPlayers: true }, { audience: 'GM' as const }] };
  // Most maps hold neither: a move there costs these two questions.
  const [traps, doors] = await Promise.all([prisma.mapArea.count({ where }), doorsToFind(event.mapId)]);
  if (!traps && doors.length === 0) return;
  const map = await prisma.map.findFirst({ where: { id: event.mapId, campaignId: event.campaignId }, select: { ...MAP_SELECT, wallSegments: false } });
  const token = map && readTokens(map.tokens).find((t) => t.id === event.tokenId);
  if (!map || !token || !isCharacter(token)) return;
  const who = token.characterId ?? token.id;
  const areas = traps ? await prisma.mapArea.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }) : [];
  const close = [
    ...areas.filter((a) => !isBurningSide(a)).map((a) => ({ ...trapToFind(a, map), key: a.id, door: false })),
    ...doors.map((d) => ({ ...doorToFind(d, map), key: doorKey(map.id, d.id), door: true })),
  ].filter((thing) => tellsMore(reported.get(thing.key)?.get(who), { says: 'notices', inSight: true }) && thing.distanceFt(token) <= TRAP_REPORT_FT);
  if (close.length === 0) return;
  // The walls in between are read only for what is close, and a door opened or shown meanwhile is no longer to find.
  const { wallSegments } = await prisma.map.findUniqueOrThrow({ where: { id: map.id }, select: { wallSegments: true } });
  const still = new Set(storedWalls(wallSegments).filter(isToFind).map((w) => w.id));
  const near = close.filter((thing) => !thing.door || still.has(thing.id));
  if (near.length === 0) return;
  const found = await against(event.campaignId, near, [token], { ...map, wallSegments });
  const dms = stillInCampaign(await campaignSockets(io, event.campaignId), event.campaignId).filter((s) => (s as unknown as AuthenticatedFields).role === 'GM');
  // With no DM there it is told to nobody, and stays to be told.
  if (dms.length === 0) return;
  for (const { id, key, door } of near) {
    const characters = found.get(id)!;
    const says = characters[0].notices === true ? 'notices' : characters[0].notices === null ? 'unknown' : null;
    const told = reported.get(key) ?? new Map<string, Told>();
    const before = told.get(who);
    const { inSight } = characters[0];
    // Two moves in a row may both have got here: what was said already is not said again.
    if (!says || !tellsMore(before, { says, inSight })) continue;
    reported.set(key, told.set(who, { says, inSight, again: !!before }));
    for (const s of dms) {
      if (door) s.emit('door.noticed', { mapId: map.id, wallId: id, characters } satisfies DoorNoticedEvent);
      else s.emit('trap.noticed', { areaId: id, mapId: map.id, characters } satisfies TrapNoticedEvent);
    }
  }
}

let unhook: (() => void) | null = null;

/** Hook the report onto token moves, once per process; after the triggers' own hook, so a trap the move set off is judged as it is then. */
export function registerTrapHooks(): void {
  if (unhook) return;
  unhook = onTokenMoved((event) => { if (event.kind !== 'undo') inBackground('the traps a move came near', () => trapsAfterMove(getSocketInstance(), event)); });
}

// ── Found, armed ──

/** `trap.state`: the players are told only where the trap comes onto their map or leaves it; anything else is the DMs'. */
export async function setTrapState(actor: EconomyActor, data: TrapState): Promise<Outcome<{ areaId: string; hidden: boolean; disabled: boolean }>> {
  if (actor.role !== 'GM') return refuse(TRAP_DM_ONLY);
  const mapId = (await trapOf(prisma, actor.campaignId, data.areaId))?.mapId;
  if (!mapId) return refuse(TRAP_NOT_FOUND);
  const change = await withMapsLocked([mapId], async (tx) => {
    const before = await trapOf(tx, actor.campaignId, data.areaId);
    if (!before) return null;
    const after = await tx.mapArea.update({
      where: { id: before.id },
      data: {
        ...(data.disabled !== undefined && { disabled: data.disabled }),
        // Found is for everyone, also where it was placed for the DM alone.
        ...(data.hidden !== undefined && { hiddenFromPlayers: data.hidden, ...(!data.hidden && { audience: 'ALL' as const }) }),
      },
    });
    if (playersHave(before) !== playersHave(after)) await tellAreaShown(tx, actor.campaignId, after, playersHave(after));
    return { before, after };
  });
  if (!change) return refuse(TRAP_NOT_FOUND);
  const { before, after } = change;
  // Hidden or armed again, it is new to whoever passes it next.
  if ((playersHave(before) && !playersHave(after)) || (before.disabled && !after.disabled)) forgetReported(after.id);
  await resendAreas(actor.campaignId, mapId, 'gm');
  return { ok: true, areaId: after.id, hidden: !playersHave(after), disabled: after.disabled };
}

// ── Disarmed ──

const NO_DC = { disable: 'This trap has no DC to disarm it: mark it disabled instead', dispel: 'This trap has no DC to dispel it: mark it disabled instead' } as const;

type Disarmed = Outcome<{ areaId: string; disabled: boolean; setOff: boolean; checks: string[] }>;
const once = answeredOnce<Disarmed>();

/** `trap.disarm`: the outcome of a check against the trap. With a `requestId` it is done once in the campaign, whichever DM sends it again. */
export async function disarmTrap(io: Server, actor: EconomyActor, data: TrapDisarm): Promise<Disarmed & Repeated> {
  if (actor.role !== 'GM') return refuse(TRAP_DM_ONLY);
  return once({ campaignId: actor.campaignId, userId: '' }, data.requestId, () => disarmNow(io, actor, data));
}

async function disarmNow(io: Server, actor: EconomyActor, data: TrapDisarm): Promise<Disarmed> {
  const mapId = (await trapOf(prisma, actor.campaignId, data.areaId))?.mapId;
  if (!mapId) return refuse(TRAP_NOT_FOUND);
  let refused: string | null = TRAP_NOT_FOUND;
  let disabled = false;
  let checks: string[] = [];
  const answer = (count: number) => ({ ok: true as const, areaId: data.areaId, disabled, setOff: count > 0, checks });
  // Decided under the lock the trap is set off in, so of two answers at once the second reads what the first left.
  const fired = await setOff(io, actor.campaignId, mapId, async (triggers, tokens, _frame, tx) => {
    const area = triggers.find((a) => a.id === data.areaId && !isBurningSide(a));
    if (!area) return [];
    const setter = tokens.find((t) => t.id === data.tokenId);
    const dc = data.how === 'dispel' ? area.dispelDc : area.disableDc;
    refused = !setter ? NOT_ON_MAP
      : area.disabled ? 'This trap is disabled already'
        : data.how === 'arcana' && !area.magical ? 'Intelligence (Arcana) disarms a magic trap only'
          : dc === null ? NO_DC[data.how === 'dispel' ? 'dispel' : 'disable'] : null;
    if (refused || !setter || dc === null) return [];
    checks = trapChecks(area.magical);
    disabled = meetsDc(data.total, dc);
    if (disabled) await tx.mapArea.update({ where: { id: area.id }, data: { disabled: true } });
    return !disabled && data.setsOff ? [{ area, setter }] : [];
  }, (count) => { if (!refused) once.acted(answer(count)); });
  if (refused) return refuse(refused);
  if (disabled) await resendAreas(actor.campaignId, mapId, 'gm');
  return answer(fired);
}

// ── Find Traps ──

/** `trap.sense`: what Find Traps cast by this creature senses. `traps` is for the DM's own view, `line` to read out. */
export async function senseTraps(actor: EconomyActor, data: TrapSense): Promise<Outcome<{ line: string; traps: Array<{ areaId: string; nature: string; distanceFt: number }> }>> {
  if (actor.role !== 'GM') return refuse(TRAP_DM_ONLY);
  const campaign = await prisma.campaign.findUnique({ where: { id: actor.campaignId }, select: { currentMapId: true } });
  const stored = campaign?.currentMapId ? await prisma.map.findFirst({ where: { id: campaign.currentMapId, campaignId: actor.campaignId }, select: MAP_SELECT }) : null;
  const caster = stored && readTokens(stored.tokens).find((t) => t.id === data.tokenId);
  if (!stored || !caster) return refuse(NOT_ON_MAP);
  const map = await withAreaWalls(stored);
  const armed = await prisma.mapArea.findMany({ where: { mapId: map.id, kind: 'trigger', disabled: false }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const traps = (onTheGlyphsPlane(caster) ? armed : []).filter((a) => !isBurningSide(a) && !wallBetween(a, caster, map))
    .map((a) => ({ areaId: a.id, nature: trapNature(a), distanceFt: distanceTo(a, caster, map) }))
    .filter((t) => t.distanceFt <= FIND_TRAPS_FT);
  return { ok: true, line: sensedLine(traps.map((t) => t.nature)), traps };
}
