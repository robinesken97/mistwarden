// Added for Mistwarden on 2026-12-26.
/**
 * Traps found, disarmed and sensed (SRD 5.1, "Traps"; the rules are utils/rules/traps.ts). A trap is a trigger
 * (services/areaTriggers.ts) with a DC to detect it, a DC to disable it, and, where it is magical, one to dispel it.
 *
 * - Who would notice (`trap.notice`): each character on the map, its passive Perception with the light on the trap's square
 *   as it sees it, whether it notices, how far it is and whether a wall lies between. Distance and walls decide nothing:
 *   they are told, and the DM decides.
 * - The same unasked (`trap.noticed`, to the DM alone): a character that ends a move within TRAP_REPORT_FT of an armed trap
 *   the players do not have, once for each trap and character, where it notices or nobody can say; once more where nobody
 *   could say and now it notices. Only what reached a DM counts as told. It runs beside the move and never delays it. Kept in memory: after a restart it may be told once more.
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
import { TRAP_NOT_FOUND, type TrapDisarm, type TrapNotice, type TrapSense, type TrapState } from '../validators/traps';
import type { AuthenticatedFields } from '../websocket/auth';
import type { Token } from '../websocket/shared';
import { campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { frameOf, isBurningSide, withAreaWalls } from './areaZones';
import { onTheGlyphsPlane, setOff } from './areaTriggers';
import { areaSentTo, resendAreas, tellAreaShown } from './mapAreas';
import { passivesAgainstPlaces } from './stealth';
import { onTokenMoved, type TokenMovedEvent } from './tokenMoved';
import type { EconomyActor, Outcome } from './turnEconomy';

/** How near a character passes for a trap to be reported unasked, in feet: a value of ours, the SRD names none. */
export const TRAP_REPORT_FT = 30;
/** The range of Find Traps (SRD 5.1). */
export const FIND_TRAPS_FT = 120;

export const TRAP_DM_ONLY = 'Only the DM can do that with a trap';
const NOT_ON_MAP = 'That creature is not on this map';

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** One character against one trap. */
export interface TrapCharacter {
  tokenId: string;
  name: string;
  /** Null where nothing gives it. */
  passive: number | null;
  light: TrapLight;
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
async function trapOf(db: Pick<Prisma.TransactionClient, 'mapArea'>, campaignId: string, areaId: string): Promise<MapArea | null> {
  const area = await db.mapArea.findFirst({ where: { id: areaId, kind: 'trigger', map: { campaignId } } });
  return area && !isBurningSide(area) ? area : null;
}

/** The feet from a token to the nearest square of a trap, as between two creatures (targetContext.ts tokenDistanceFt). */
function distanceTo(area: MapArea, token: Token, map: TrapMap): number {
  const frame = frameOf(map, map.campaign.gameSystem, map.campaign.rules);
  const box = areaBounds(areaPath(area, frame).outline);
  // Just inside the box, so an edge on a grid line counts for the square within. y counts from the bottom, so the low corner is the bottom left.
  const low = cellAt({ x: box.minX + 0.5, y: box.maxY - 0.5 }, frame);
  const high = cellAt({ x: box.maxX - 0.5, y: box.minY + 0.5 }, frame);
  const square = { id: area.id, position: low, size: { width: Math.max(1, high.x - low.x + 1), height: Math.max(1, high.y - low.y + 1) }, conditions: [] };
  return tokenDistanceFt(token as unknown as ContextToken, square, { ...map, tokens: [], feetPerSquare: map.feetPerSquare || 5 } as unknown as ContextMap);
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

/** These characters against these traps, by trap. Everything is read once, however many there are. */
async function against(campaignId: string, areas: readonly MapArea[], characters: readonly Token[], map: TrapMap): Promise<Map<string, TrapCharacter[]>> {
  const passiveOf = await passivesAgainstPlaces(campaignId, map.id, characters, areas.map((a) => ({ id: a.id, x: a.anchorX, y: a.anchorY })));
  const walled = await withAreaWalls(map);
  return new Map(areas.map((area) => [area.id, characters.map((t) => {
    const { score, light, unaware } = passiveOf(t.id, area.id);
    return {
      tokenId: t.id, name: t.name, passive: score, light, notices: noticesTrap({ passive: score, light, unaware }, area.detectDc),
      distanceFt: distanceTo(area, t, map), inSight: !wallBetween(area, t, walled),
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
    characters: (await against(actor.campaignId, [area], readTokens(map.tokens).filter(isCharacter), map)).get(area.id)!, checks: trapChecks(area.magical),
  };
}

// ── The report as a character passes ──

/** Trap id → the characters it was reported for (a sheet's id, else the token's), and what was said. */
const reported = new Map<string, Map<string, 'notices' | 'unknown'>>();

/** Forget what was reported of a trap, or of every one (tests). */
export function forgetReported(areaId?: string): void {
  if (areaId === undefined) reported.clear();
  else reported.delete(areaId);
}

/** After a move: the traps near where it ended that this character notices, or may, are told to the DM. */
export async function trapsAfterMove(io: Server, event: Pick<TokenMovedEvent, 'campaignId' | 'mapId' | 'tokenId'>): Promise<void> {
  const where = { mapId: event.mapId, kind: 'trigger', disabled: false, detectDc: { not: null }, OR: [{ hiddenFromPlayers: true }, { audience: 'GM' as const }] };
  // Most maps hold no such trap: a move there costs one count.
  if ((await prisma.mapArea.count({ where })) === 0) return;
  const map = await prisma.map.findFirst({ where: { id: event.mapId, campaignId: event.campaignId }, select: MAP_SELECT });
  const token = map && readTokens(map.tokens).find((t) => t.id === event.tokenId);
  if (!map || !token || !isCharacter(token)) return;
  const who = token.characterId ?? token.id;
  const near = (await prisma.mapArea.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }))
    .filter((a) => !isBurningSide(a) && reported.get(a.id)?.get(who) !== 'notices' && distanceTo(a, token, map) <= TRAP_REPORT_FT);
  if (near.length === 0) return;
  const found = await against(event.campaignId, near, [token], map);
  const dms = stillInCampaign(await campaignSockets(io, event.campaignId), event.campaignId).filter((s) => (s as unknown as AuthenticatedFields).role === 'GM');
  // With no DM there it is told to nobody, and stays to be told.
  if (dms.length === 0) return;
  for (const area of near) {
    const characters = found.get(area.id)!;
    const says = characters[0].notices === true ? 'notices' : characters[0].notices === null ? 'unknown' : null;
    const told = reported.get(area.id) ?? new Map<string, 'notices' | 'unknown'>();
    // Two moves in a row may both have got here: what was said already is not said again.
    if (!says || told.get(who) === says || told.get(who) === 'notices') continue;
    reported.set(area.id, told.set(who, says));
    for (const s of dms) s.emit('trap.noticed', { areaId: area.id, mapId: area.mapId, characters } satisfies TrapNoticedEvent);
  }
}

let unhook: (() => void) | null = null;

/** Hook the report onto token moves, once per process; after the triggers' own hook, so a trap the move set off is judged as it is then. */
export function registerTrapHooks(): void {
  if (unhook) return;
  unhook = onTokenMoved((event) => { inBackground('the traps a move came near', () => trapsAfterMove(getSocketInstance(), event)); });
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

/** `trap.disarm`: the outcome of a check against the trap. */
export async function disarmTrap(io: Server, actor: EconomyActor, data: TrapDisarm): Promise<Outcome<{ areaId: string; disabled: boolean; setOff: boolean; checks: string[] }>> {
  if (actor.role !== 'GM') return refuse(TRAP_DM_ONLY);
  const mapId = (await trapOf(prisma, actor.campaignId, data.areaId))?.mapId;
  if (!mapId) return refuse(TRAP_NOT_FOUND);
  let refused: string | null = TRAP_NOT_FOUND;
  let disabled = false;
  let checks: string[] = [];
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
  });
  if (refused) return refuse(refused);
  if (disabled) await resendAreas(actor.campaignId, mapId, 'gm');
  return { ok: true, areaId: data.areaId, disabled, setOff: fired > 0, checks };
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
